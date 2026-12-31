// What the connector keeps in the extension's own storage in Desk: reading the settings, the log, and the check for missed texts.
// One record holds about 4,000 characters, so each channel, business hours set and template has its own.
const crypto = require('crypto');
const MIN = 60000, DAY = 86400000, KEEP = 14; // the log is kept for 14 days
// The log is kept in blocks of four hours, so a busy day still reads fast. The settings screen uses the same names.
const PART = 4 * 60 * MIN, block = ms => { const d = new Date(ms); return 'log_' + d.toISOString().slice(0, 10).replace(/-/g, '') + Math.floor(d.getUTCHours() / 4); };
const mark = t => crypto.createHash('sha256').update(String(t || '').replace(/\s+/g, ' ').trim()).digest('hex').slice(0, 12);
const tel = v => { const d = String(v || '').replace(/\D/g, ''); return d.length === 10 ? '1' + d : d; };

// Puts the records together the way the functions and screens use them. The same rules are in common.js (SDK.join).
function join(rows) {
  const by = new Map(rows.map(r => [r.key, r.value])), s = by.get('settings');
  if (!s) return null;
  if (s.v !== 2) return { settings: s, unused: [] };
  const pick = (ids, name) => (ids || []).map(id => { if (!by.has(name + id)) throw Error('part of the settings is missing'); return by.get(name + id); });
  const { v, lineIds, hourIds, templateIds, savedAt, ...rest } = s, used = new Set(['settings', ...(lineIds || []).map(i => 'line_' + i), ...(hourIds || []).map(i => 'hrs_' + i), ...(templateIds || []).map(i => 'tpl_' + i)]);
  return { settings: { ...rest, lines: pick(lineIds, 'line_'), hours: pick(hourIds, 'hrs_') }, unused: Date.now() - (savedAt || 0) > 60 * MIN ? rows.map(r => r.key).filter(k => /^(line|hrs|tpl)_|^templates$/.test(k) && !used.has(k)) : [] };
}

// "desk" is one signed call to Desk, "store" builds the address of the storage.
module.exports = ({ store }) => {
  async function page(desk, orgId, value, most = 2000) {
    const all = new Map();
    for (let from = 0; from < most; from += 100) {
      const r = await desk({ ...store(`queriableValue=${value}&from=${from}&limit=100`), type: 'GET', headers: { orgId } });
      if (r.responseCode === 204 || r.responseCode === 404) break;
      if (r.responseCode !== 200) throw Error('storage answered ' + r.responseCode);
      const rows = JSON.parse(r.responseText).data || [], before = all.size;
      rows.forEach(x => all.set(x.key, { key: x.key, value: typeof x.value === 'string' ? JSON.parse(x.value) : x.value }));
      if (rows.length < 100 || all.size === before) break;
    }
    return [...all.values()];
  }
  const settings = async (desk, orgId) => join(await page(desk, orgId, 'settings'));
  const put = async (desk, orgId, key, queriableValue, value) => { const r = await desk({ ...store(''), type: 'POST', headers: { orgId }, parameters: { key, queriableValue, value } }); if (r.responseCode >= 300) throw Error('could not save ' + key.split('_')[0] + ' ' + r.responseCode); };
  const drop = (desk, orgId, key) => desk({ ...store('key=' + key), type: 'DELETE', headers: { orgId } });
  const one = async (desk, orgId, key) => { const r = await desk({ ...store('key=' + key), type: 'GET', headers: { orgId } }); if (r.responseCode === 204 || r.responseCode === 404) return null; if (r.responseCode !== 200) throw Error('storage answered ' + r.responseCode); const [x] = JSON.parse(r.responseText).data || []; return x ? (typeof x.value === 'string' ? JSON.parse(x.value) : x.value) : null; };

  // A line in the log. The log must never stop a text, so its own problems only go to Catalyst's log.
  async function note(desk, orgId, e) {
    const at = Date.now(), v = { at, ...e };
    if (v.text !== undefined) { v.mark = mark(v.text); v.text = String(v.text).slice(0, 80); }
    for (const k in v) if (v[k] === undefined || v[k] === '') delete v[k];
    try { await put(desk, orgId, `log_${at}_${crypto.randomBytes(3).toString('hex')}`, block(at), v); } catch (x) { console.log('log problem', x.message); }
  }
  // What happened to a text from a provider, in words for the log.
  function incoming(data, r) {
    const sky = data.refid !== undefined, out = data.direction === 'outbound', b = r.body || {};
    if (b.skipped === 'not a text message') return null;
    const from = sky && out ? data.externalsource : sky ? data.source : data.from, to = sky && out ? data.externaldestination : sky ? data.destination : data.to;
    const when = Date.parse(sky ? data.received : String(data.date_time || '').replace(' ', 'T') + 'Z');
    return { dir: out ? 'out' : 'in', phone: tel(out ? to : from), line: tel(out ? from : to), text: sky ? data.message || '' : data.text || '', sent: when || undefined, way: data.late ? 'late' : sky ? 'portal' : 'chatserv',
      what: b.problem || r.status >= 500 ? 'problem' : b.skipped === 'sent from Desk' ? 'copy' : b.skipped ? 'skipped' : 'added', why: b.problem || (b.skipped === 'sent from Desk' ? '' : b.skipped) || undefined, files: ((sky ? data.urls : data.media_urls) || []).length || undefined };
  }
  function outgoing(resource, r, ref) {
    const m = /^sms_(\d+)_(\d+)_\d+$/.exec(resource.extParentId || '') || [], plain = String(resource.content || '').replace(/<br ?\/?>/gi, ' ').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, '&');
    return { dir: 'out', way: 'desk', phone: m[1], line: m[2], text: plain, what: r.status < 300 ? 'sent' : 'refused', why: r.status < 300 ? undefined : (r.body || {}).message, ref: ref || undefined, id: String(resource.id || ''), ticket: String(resource.ticketId || ''), files: String(resource.hasAttach) === 'true' ? 1 : undefined };
  }
  const near = (a, b, wide = 15 * MIN) => Math.abs(a - b) <= wide;
  // A text that arrives late may already be on the ticket, because the check below found it first.
  async function already(desk, orgId, e) {
    if (!e || !e.sent || Date.now() - e.sent < 3 * MIN) return false;
    const rows = []; for (let t = Date.now(), n = 0; t > e.sent - PART && n < 7; t -= PART, n++) rows.push(...await page(desk, orgId, block(t)));
    return rows.some(({ value: v }) => v.way === 'late' && v.what === 'added' && v.dir === e.dir && v.phone === e.phone && v.line === e.line && v.mark === mark(e.text) && near(v.sent, e.sent));
  }

  // Compares SkySwitch's own list with our log: adds texts that never reached us, and notes which of ours were delivered.
  // "ask" reads from the provider, "add" gives a text to the incoming function.
  async function check(desk, orgId, ask, add) {
    const now = Date.now(), ck = await one(desk, orgId, 'ck') || { from: now };
    if (now - (ck.at || 0) < 4 * MIN) return { wait: true };
    await put(desk, orgId, 'ck', 'ck', { ...ck, at: now });
    const all = await settings(desk, orgId), out = { added: 0, delivered: 0, unsure: 0 };
    if (!all) return out;
    const lines = (all.settings.lines || []).filter(l => l.provider === 'skyswitch'), start = Math.max(ck.from, (ck.done || ck.from) - 30 * MIN, now - 3 * DAY), end = now - 3 * MIN; let whole = true;
    if (lines.length && end > start) {
      const parts = new Set(); for (let t = start - 20 * MIN; t < now + PART; t += PART) parts.add(block(Math.min(t, now)));
      const log = []; for (const b of parts) { const rows = await page(desk, orgId, b); if (rows.length >= 2000) throw Error('too many texts to compare'); log.push(...rows); }
      const pool = log.filter(r => ['added', 'skipped', 'sent'].includes(r.value.what)), used = new Set();
      for (const account of new Set(lines.map(l => String(l.account || '1')))) {
        const mine = new Set(lines.filter(l => String(l.account || '1') === account).map(l => l.number)), list = [];
        for (let cursor = '', n = 0; n < 5; n++) {
          const r = await ask(account, `/messages?start=${new Date(start).toISOString()}&end=${new Date(end).toISOString()}&limit=200${cursor ? '&cursor=' + cursor : ''}`);
          if (!r) { whole = false; out.problem = 'SkySwitch did not give its list'; break; }
          list.push(...(r.data || [])); cursor = ((r.pagination || {}).has_more && r.pagination.next_cursor) || ''; if (!cursor) break; if (n === 4) whole = false;
        }
        const todo = list.map(m => { const o = m.direction === 'outbound'; return { m, dir: o ? 'out' : 'in', phone: tel(o ? m.to : m.from), line: tel(o ? m.from : m.to), at: Date.parse(m.sent_at), mark: mark(m.body) }; }).filter(x => mine.has(x.line) && x.at && x.phone).sort((a, b) => a.at - b.at);
        const take = test => todo.filter(x => !x.row).forEach(x => { const r = pool.find(r => !used.has(r.key) && r.value.dir === x.dir && r.value.phone === x.phone && r.value.line === x.line && test(x, r.value)); if (r) { used.add(r.key); x.row = r; } });
        take((x, v) => v.ref === x.m.id); take((x, v) => !v.ref && v.mark === x.mark && near(v.sent || v.at, x.at)); take((x, v) => ['portal', 'late'].includes(v.way) && near(v.sent || v.at, x.at)); // the same text written a little differently
        for (const x of todo) {
          if (Date.now() - now > 18000) { whole = false; break; } // the rest comes with the next check
          if (!x.row) {
            const t = 'tel:' + x.phone, l = 'tel:' + x.line, o = x.dir === 'out';
            const r = await add({ refid: 'api_' + x.m.id, late: true, type: 'message', direction: x.m.direction, source: o ? l : t, destination: o ? t : l, externalsource: l, externaldestination: t, message: x.m.body || '', received: new Date(x.at).toISOString(), urls: (x.m.media || []).map(f => f.url).filter(Boolean) });
            if (r.status >= 500) whole = false; else if (r.body.added) out.added++;
          } else if (x.row.value.ref && x.row.value.id) {
            const v = x.row.value, dl = x.m.status === 'delivered' ? 'yes' : !v.files && now - v.at > 15 * MIN ? 'unsure' : '';
            if (!dl || v.dl === dl) continue;
            await put(desk, orgId, x.row.key, block(v.at), { ...v, dl });
            if (v.ticket) await put(desk, orgId, 'by_' + v.id, 'by_' + v.ticket, { ...(await one(desk, orgId, 'by_' + v.id) || {}), dl });
            out[dl === 'yes' ? 'delivered' : 'unsure']++;
          }
        }
      }
    }
    const next = { from: ck.from, at: now, done: whole ? end : ck.done, tidy: ck.tidy };
    if (now - (ck.tidy || 0) > 6 * 60 * MIN && Date.now() - now < 15000) { // old log lines and settings that are no longer used
      const old = [...all.unused]; for (let t = now - (KEEP + 1) * DAY, n = 0; n < 12 && old.length < 60; t -= PART, n++) old.push(...(await page(desk, orgId, block(t), 100)).map(r => r.key));
      for (const k of old.slice(0, 60)) { if (Date.now() - now > 22000) break; await drop(desk, orgId, k); }
      if (old.length < 60) next.tidy = now;
    }
    await put(desk, orgId, 'ck', 'ck', next);
    return out;
  }
  return { settings, note, incoming, outgoing, already, check, page, put };
};
module.exports.join = join;
