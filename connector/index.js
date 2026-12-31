// The connector: the web address that ChatServ, SkySwitch and Zoho Desk call. No logins or data are stored here.
//   POST /setup          our settings screen asks for a number's webhook address
//   POST /reply          Desk hands over every agent reply (channel sync.push)
//   POST /send           our own screens send a text, in the name of the agent
//   POST /check          our unseen screen in Desk asks every few minutes: did any text get lost?
//   POST /hook/<sealed>  the texting provider hands over every text
// All work in Desk goes through Desk's Invoke API with the approval the extension already has.
const crypto = require('crypto'), fs = require('fs'), path = require('path');
const { run } = require('./runtime');
const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'secret.json'), 'utf8'));
const DESK = process.env.TEST_DESK || 'https://desk.zoho.com', PUBLIC = 'https://desk.zoho.com', LINK = cfg.link || 'zohodesk2'; // the extension's connection to Desk
const BASE = '/server/chatserv_connector'; // Catalyst leaves this part out of the address the function sees
const source = n => fs.readFileSync(path.join(__dirname, n + '.deluge'), 'utf8');
const incoming = source('chatserv_incoming'), replying = source('chatserv_reply');
const key = crypto.createHash('sha256').update('hook:' + cfg.secret).digest();

// The webhook address carries the installation's key, locked so only this connector can open it.
const seal = o => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv); const b = Buffer.concat([c.update(JSON.stringify(o)), c.final()]); return Buffer.concat([iv, c.getAuthTag(), b]).toString('base64url'); };
const open = s => { const b = Buffer.from(s, 'base64url'), d = crypto.createDecipheriv('aes-256-gcm', key, b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()])); };
// SkySwitch takes addresses of up to 255 characters. Desk's key is "edbsn" and hexadecimal digits, so it is packed as bytes behind the
// organization number (5 bytes). Any other kind of key gets the long address, and long addresses already in use keep working.
const SHORT = Buffer.from('hook2');
function sealHook(o, s) {
  const m = /^edbsn((?:[0-9a-f]{2})+)$/.exec(s), n = Number(o); if (!m || !(n < 2 ** 40)) return seal({ o, s });
  const org = Buffer.alloc(5); org.writeUIntBE(n, 0, 5);
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv); c.setAAD(SHORT);
  const b = Buffer.concat([c.update(Buffer.concat([org, Buffer.from(m[1], 'hex')])), c.final()]); return Buffer.concat([iv, c.getAuthTag(), b]).toString('base64url');
}
function openHook(t) {
  try {
    const b = Buffer.from(t, 'base64url'), d = crypto.createDecipheriv('aes-256-gcm', key, b.subarray(0, 12), { authTagLength: 16 }); d.setAAD(SHORT); d.setAuthTag(b.subarray(12, 28));
    const p = Buffer.concat([d.update(b.subarray(28)), d.final()]); return { o: String(p.readUIntBE(0, 5)), s: 'edbsn' + p.subarray(5).toString('hex') };
  } catch (e) { return open(t); }
}

async function post(url, form, hash) {
  const r = await fetch(url.replace(PUBLIC, DESK), { method: 'POST', headers: { HASH: hash, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form), signal: AbortSignal.timeout(12000) });
  return { responseCode: r.status, responseText: await r.text() };
}
// Turns one call from the functions into a signed call through the extension.
const caller = (orgId, securityContext, seen = {}) => async o => {
  if (!o.connection) { // the Reply function signs its own call to the texting provider
    // SkySwitch takes one text a second per account and says 429 without sending. Its repeat protection makes trying again safe.
    for (let i = 0; ; i++) {
      const out = await post(o.url, o.parameters, o.headers.HASH); let code; try { code = Number(JSON.parse(out.responseText).statusCode); } catch (e) { /* not readable */ }
      if (code !== 429 || i === 3 || !String(o.parameters.headers).includes('Idempotency-Key')) {
        if (code === 200 || code === 201) try { seen.ref = String(JSON.parse(JSON.parse(out.responseText).response).id || ''); } catch (e) { /* no ID in the answer */ }
        return out;
      }
      await new Promise(r => setTimeout(r, 1100 + Math.random() * 500));
    }
  }
  const f = { requestURL: o.url, requestType: o.type };
  if (o.type !== 'GET' && o.type !== 'DELETE') f.postBody = typeof o.parameters === 'string' ? o.parameters : JSON.stringify(o.parameters || {});
  f.headers = JSON.stringify({ ...o.headers, 'Content-Type': 'application/json' });
  f.connectionLinkName = LINK;
  const hash = crypto.createHmac('sha256', cfg.secret).update(Object.entries(f).map(([k, v]) => `${k}=${v}`).join('&')).digest('hex');
  const out = await post(`${PUBLIC}/api/v1/invoke?orgId=${orgId}`, { securityContext, ...f }, hash);
  if (out.responseCode !== 200) { console.log('invoke', o.type, o.url.split('?')[0].split('/').slice(5).join('/'), out.responseCode, out.responseText.slice(0, 300)); return out; }
  let a; try { a = JSON.parse(out.responseText); } catch (e) { return { responseCode: 502, responseText: '' }; }
  const got = unwrap(a);
  // Without a working connection Desk says 200 with a sentence like "Connection ..." or "UnAuthenticated ...". That is not an answer.
  if (got.responseCode < 400 && got.responseText.length < 300 && /^\s*"?(connection|un-?authenti)/i.test(got.responseText)) { console.log('no connection to Desk:', got.responseText.slice(0, 120)); return { responseCode: 401, responseText: '' }; }
  // For "nothing found" Desk says 200 with an empty answer here, where its own API says 204.
  if (o.type === 'GET' && got.responseCode === 200 && ['', '{}', '[]'].includes(got.responseText.trim())) Object.assign(got, { responseCode: 204, responseText: '' });
  console.log('desk', o.type, new URL(o.url).pathname.split('/').slice(3).join('/').replace(/\d{6,}/g, 'N'), got.responseCode, shape(a));
  return got;
};
// Desk puts the real answer inside one or more layers, each as text or as an object. The innermost status counts.
function unwrap(v) {
  let code = 0;
  for (let i = 0; i < 6; i++) {
    if (typeof v === 'string') { if (!v.trim()) break; try { v = JSON.parse(v); } catch (e) { break; } }
    else if (v && typeof v === 'object' && !Array.isArray(v) && (v.response !== undefined || v.statusMessage !== undefined)) { code = Number(v.statusCode) || code; v = v.response !== undefined ? v.response : v.statusMessage; }
    else break;
  }
  if (v && typeof v === 'object' && v.errorCode) { console.log('desk error', v.errorCode, String(v.message || '').slice(0, 200)); if (code < 400) code = v.errorCode === 'URL_NOT_FOUND' ? 404 : 422; }
  return { responseCode: code || 502, responseText: v === null || v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v) };
}
// Field names only, never the contents: for finding problems in the logs.
function shape(v, d = 0) {
  if (typeof v === 'string') { try { const p = JSON.parse(v); if (p && typeof p === 'object') return 'text:' + shape(p, d); } catch (e) { /* plain text */ } return 'text'; }
  if (Array.isArray(v)) return '[' + v.length + (v.length && d < 4 ? ' ' + shape(v[0], d + 1) : '') + ']';
  if (v && typeof v === 'object') return d > 3 ? '{}' : '{' + Object.keys(v).slice(0, 12).map(k => k + ':' + (k === 'statusCode' || k === 'status' && d < 2 ? String(v[k]).slice(0, 20) : shape(v[k], d + 1))).join(' ') + '}';
  return typeof v;
}
const store = q => ({ url: `${PUBLIC}/api/v1/installedExtensions/{{installationId}}/storage${q ? '?' + q : ''}`, connection: LINK });
const keep = require('./keep')({ store });
// Runs one function. It asks for one settings record; we give it the separate records put together.
const work = (src, orgId, securityContext, payload, seen) => {
  const desk = caller(orgId, securityContext, seen);
  return run(src, { integ_scope_id: String(orgId), service_app_id: '{{installationId}}', payload, parameters: { securityContext, orgId: String(orgId) } }, async o => {
    if (o.type !== 'GET' || !o.url.endsWith('/storage?key=settings')) return desk(o);
    try { const all = await keep.settings(desk, orgId); return all ? { responseCode: 200, responseText: JSON.stringify({ data: [{ key: 'settings', value: JSON.stringify(all.settings) }] }) } : { responseCode: 204, responseText: '' }; }
    catch (e) { console.log('settings problem', e.message); return { responseCode: 503, responseText: '' }; }
  }, t => console.log(t));
};
async function receive(orgId, context, data) {
  const desk = caller(orgId, context), first = keep.incoming(data, { status: 200, body: {} });
  if (data.refid !== undefined && !data.late && await keep.already(desk, orgId, first).catch(() => false)) return { status: 200, body: { skipped: 'already added' } };
  const r = await work(incoming, orgId, context, data), e = keep.incoming(data, r);
  if (e) await keep.note(desk, orgId, e);
  return r;
}
// Reads from a texting provider through Desk, which fills in the hidden key.
const askSky = (orgId, context) => async (account, where) => {
  const f = { requestURL: 'https://developers.theteklink.com/v1' + where, requestType: 'GET', headers: JSON.stringify({ Authorization: `Bearer {{chatservtoken${account === '1' ? '' : account.replace(/\D/g, '')}}}`, Accept: 'application/json' }) };
  const r = await post(`${PUBLIC}/api/v1/invoke?orgId=${orgId}`, { securityContext: context, ...f }, crypto.createHmac('sha256', cfg.secret).update(Object.entries(f).map(([k, v]) => `${k}=${v}`).join('&')).digest('hex'));
  try { const a = JSON.parse(r.responseText); if (Number(a.statusCode) === 200) return typeof a.response === 'string' ? JSON.parse(a.response) : a.response; console.log('list', r.responseCode, a.statusCode, String(a.response).slice(0, 200)); } catch (e) { console.log('list', r.responseCode, 'not readable'); }
  return null;
};

// ChatServ's picture links carry no file type, so Desk would save every picture as .txt.
// We look at the file and give Desk a sealed link, good for one day, that ends in the right type.
const MEDIA = new RegExp(process.env.TEST_MEDIA || '^https://([a-z0-9-]+\\.)*(chatsrv\\.net|theteklink\\.com)/'), MAX = 10e6;
const TYPES = [['jpg', 'image/jpeg', b => b[0] === 0xff && b[1] === 0xd8], ['png', 'image/png', b => b.toString('latin1', 1, 4) === 'PNG'], ['gif', 'image/gif', b => b.toString('latin1', 0, 4) === 'GIF8'],
  ['webp', 'image/webp', b => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP'], ['wav', 'audio/wav', b => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WAVE'],
  ['heic', 'image/heic', b => /^ftyp(hei|mif)/.test(b.toString('latin1', 4, 12))], ['m4a', 'audio/mp4', b => /^ftypM4A/.test(b.toString('latin1', 4, 12))], ['3gp', 'video/3gpp', b => /^ftyp3g/.test(b.toString('latin1', 4, 12))], ['mp4', 'video/mp4', b => b.toString('latin1', 4, 8) === 'ftyp'],
  ['amr', 'audio/amr', b => b.toString('latin1', 0, 5) === '#!AMR'], ['ogg', 'audio/ogg', b => b.toString('latin1', 0, 4) === 'OggS'], ['mp3', 'audio/mpeg', b => b.toString('latin1', 0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)],
  ['pdf', 'application/pdf', b => b.toString('latin1', 0, 4) === '%PDF'], ['vcf', 'text/vcard', b => /^BEGIN:VCARD/i.test(b.toString('latin1', 0, 11))]];
async function download(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (!r.ok || Number(r.headers.get('content-length')) > MAX) throw Error('file answered ' + r.status);
  const parts = []; let size = 0; for await (const c of r.body) { parts.push(c); if ((size += c.length) > MAX) throw Error('file too large'); }
  const data = Buffer.concat(parts), type = TYPES.find(t => t[2](data));
  console.log('file', r.headers.get('content-type'), size, type ? type[0] : 'unknown type');
  return { data, type };
}
const named = (list, host) => Promise.all(list.map(async (u, i) => {
  if (typeof u !== 'string' || !MEDIA.test(u)) return u;
  try { const { type } = await download(u); return type ? `https://${host}${BASE}/media/${seal({ u, t: Date.now() })}/file${i + 1}.${type[0]}` : u; }
  catch (e) { console.log('file problem', e.message); return u; }
}));

// Files that agents send. Desk's Invoke API returns files as text, which ruins pictures, so our screen leaves a copy written as
// base64 text on the ticket. The record mm_<ID> says where it is, and the ID is in the name of the file on the reply (see media.js).
async function rows(call, orgId, q) {
  const r = await call({ ...store(q), type: 'GET', headers: { orgId } }); if (r.responseCode === 204) return []; if (r.responseCode !== 200) throw Error('storage answered ' + r.responseCode);
  return (JSON.parse(r.responseText).data || []).map(x => ({ key: x.key, value: typeof x.value === 'string' ? JSON.parse(x.value) : x.value }));
}
async function stored(orgId, context, id) {
  const call = caller(orgId, context), [head] = await rows(call, orgId, 'key=mm_' + id); if (!head) throw Error('file not found');
  const { t, a } = head.value; if (!/^\d+$/.test(t) || !/^\d+$/.test(a)) throw Error('file record is wrong');
  const r = await call({ url: `${PUBLIC}/api/v1/tickets/${t}/attachments/${a}/content`, type: 'GET', headers: { orgId }, connection: LINK }); if (r.responseCode !== 200) throw Error('copy answered ' + r.responseCode);
  const data = Buffer.from(r.responseText, 'base64'); console.log('copy', r.responseText.length, 'characters,', data.length, 'of', head.value.size, 'bytes');
  if (data.length !== head.value.size || crypto.createHash('sha256').update(data).digest('hex') !== head.value.sha) throw Error('file is not whole');
  return { data, type: TYPES.find(t => t[2](data)), ext: head.value.e };
}
// Gives the provider a link that works for one hour. Its fields have other names than a webhook address, so it cannot be used as one. Only a file that arrives whole gets one.
async function fileLink(orgId, context, resource, host) {
  const names = (Array.isArray(resource.attachments) ? resource.attachments : []).map(a => /^file-([0-9a-f]{24})\.(\w+)$/.exec((a && a.name) || '')).filter(Boolean);
  let id = names.length === 1 && resource.attachments.length === 1 ? names[0][1] : '';
  // If Desk does not say which files the reply has, take the one our screen just prepared for this ticket.
  if (!id && !(resource.attachments || []).length) { const near = (await rows(caller(orgId, context), orgId, 'queriableValue=mm&from=0&limit=50')).filter(r => String(r.value.t) === String(resource.ticketId) && Date.now() - r.value.at < 120000).sort((a, b) => b.value.at - a.value.at)[0]; if (near) id = near.key.slice(3); console.log('file found by ticket', !!near); }
  if (!/^[0-9a-f]{24}$/.test(id)) { console.log('files on the reply', (resource.attachments || []).length, 'from our screen', names.length); return ''; }
  let { data, type, ext } = await stored(orgId, context, id); if (type && type[0] === 'mp4' && ext === 'm4a') type = TYPES.find(t => t[0] === 'm4a');
  if (!type) { console.log('unknown kind of file'); return ''; }
  console.log('file to send', type[0], data.length); return `https://${host}${BASE}/media/${seal({ fo: orgId, fs: context, f: id, t: Date.now() })}/file.${type[0]}`;
}
// Clears what is left of files older than one hour, a few at a time.
async function tidy(orgId, context) {
  const call = caller(orgId, context), old = (await rows(call, orgId, 'queriableValue=mm&from=0&limit=50')).filter(r => Date.now() - r.value.at > 3600000).slice(0, 2);
  for (const r of old) {
    if (/^\d+$/.test(r.value.t) && /^\d+$/.test(r.value.a)) await call({ url: `${PUBLIC}/api/v1/tickets/${r.value.t}/attachments/${r.value.a}`, type: 'DELETE', headers: { orgId }, connection: LINK });
    await call({ ...store('key=' + r.key), type: 'DELETE', headers: { orgId } });
  }
}

// A text from our own screens. Desk's own reply always carries the name of whoever set up the connection, so we send the text ourselves,
// with the same rules as a reply, and then add it to the ticket in the agent's name. Desk keeps one contact for each agent who texts.
async function send(orgId, context, d, host) {
  const a = d.agent || {}, id = String(d.key || ''), ticketId = String(d.ticketId || ''), who = { id: String(a.id || ''), name: String(a.name || '').trim().slice(0, 100) }, file = String(d.file || ''), text = String(d.text || '').trim(), no = message => [200, { sent: false, message }];
  if (!/^[0-9a-f]{24}$/.test(id) || !/^\d+$/.test(ticketId) || !/^\d+$/.test(who.id) || !who.name || text.length > 5000 || (file && !/^file-[0-9a-f]{24}\.\w{1,5}$/.test(file)) || !(text || file)) return [400, { message: 'incomplete text' }];
  const desk = caller(orgId, context), headers = { orgId }, api = (path, type, parameters) => desk({ url: `${PUBLIC}/api/v1${path}`, type, headers, connection: LINK, ...(parameters && { parameters }) });
  let got, person, before; try { [got, person, before] = await Promise.all([api('/tickets/' + ticketId, 'GET'), api('/agents/' + who.id, 'GET').catch(() => ({})), rows(desk, orgId, 'key=echo_' + id)]); } catch (e) { console.log('send problem', e.message); return no('Desk did not answer. Try again.'); }
  if (got.responseCode !== 200) return no('Desk did not find the ticket.');
  if (before.length) return no('This text was already handled.');
  if (person.responseCode === 200) who.name = String(JSON.parse(person.responseText).name || who.name).trim(); // Desk's own spelling
  const ticket = JSON.parse(got.responseText), ext = String((ticket.source || {}).extId || ''); if (!/^sms_\d+_\d+_\d+$/.test(ext)) return no('This ticket has no phone number to text.');
  // The rules expect the words the way Desk hands them over.
  const resource = { id, ticketId, extParentId: ext, content: text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') || '(picture)', hasAttach: !!file, agentName: who.name, author: { name: who.name } };
  if (file) try { resource.attachments = [{ name: file }]; resource.fileLink = await fileLink(orgId, context, resource, host); } catch (e) { console.log('file problem', e.message); return no('The file could not be prepared. Attach it again.'); }
  const seen = {}, r = await work(replying, orgId, context, { resource, configParams: {} }, seen), log = more => keep.note(desk, orgId, { ...keep.outgoing(resource, r, seen.ref), id: undefined, k: id, ...more });
  if (r.status >= 300) { await log(); return no((r.body || {}).message || 'The text was not sent.'); }
  // From here on the text is out. Desk knows a repeat by its extId, so trying again never adds it twice.
  const thread = { extId: 'own_' + id, extParentId: ext, contentType: 'text/plain', canReply: true, direction: 'out', actor: { extId: 'agent_' + who.id, name: who.name }, content: text || '(picture)', ...(file && { attachmentUrls: [resource.fileLink] }) };
  let made = null, added = false;
  for (let i = 0; i < 3 && !added; i++) {
    if (i) await new Promise(ok => setTimeout(ok, 700 * i));
    try { const o = await api('/channels/{{installationId}}/import?isExtIdMapNeeded=true', 'POST', { data: { tickets: [], threads: [thread] } }); added = o.responseCode === 200 || o.responseCode === 202; if (added) made = ((JSON.parse(o.responseText || '{}').threads || [])[0] || {}).id; } catch (e) { console.log('add problem', e.message); }
  }
  const at = made ? String(made) : '', patch = { assigneeId: ticket.assigneeId || who.id };
  // Adding a text makes Desk give the ticket to whoever set up the connection, so put the owner back, or give it to this agent.
  await Promise.allSettled([api('/tickets/' + ticketId, 'PATCH', patch), at && keep.put(desk, orgId, 'by_' + at, 'by_' + ticketId, { name: who.name, id: who.id }), log({ id: at || undefined, ...(!added && { why: 'Sent, but Desk did not add it to the ticket' }) })]);
  if (file) await tidy(orgId, context).catch(e => console.log('tidy', e.message));
  return [200, { sent: true, added, id: at }];
}
async function handle(method, url, body, host) {
  const u = new URL(url, 'https://x'), route = u.pathname.replace(/\/+$/, '');
  const media = /\/media\/([\w-]+)\/[\w.]+$/.exec(route);
  if (media && (method === 'GET' || method === 'HEAD')) {
    let m; try { m = open(media[1]); } catch (e) { return [404, { message: 'unknown address' }]; }
    if (m.f) { if (!(Date.now() - m.t < 3600000)) return [404, { message: 'unknown address' }]; const { data, type } = await stored(m.fo, m.fs, m.f); return type ? [200, data, type[0] === 'mp4' && route.endsWith('.m4a') ? 'audio/mp4' : type[1]] : [404, { message: 'unknown file' }]; }
    if (!m.u || !MEDIA.test(m.u) || !(Date.now() - m.t < 86400000)) return [404, { message: 'unknown address' }];
    const { data, type } = await download(m.u);
    return type ? [200, data, type[1]] : [404, { message: 'unknown file' }];
  }
  if (method === 'GET') return [200, { ok: true, service: 'SMS for Desk connector' }];
  if (method !== 'POST') return [405, { message: 'POST only' }];
  // SkySwitch's documentation shows stray signs after its picture links.
  let data; try { data = JSON.parse((body || '{}').replace(/";+\s*\]/g, '"]')); } catch (e) { return [400, { message: 'not JSON' }]; }
  const hook = /\/hook\/([\w-]+)$/.exec(route);
  if (hook) {
    let who; try { who = openHook(hook[1]); } catch (e) { return [404, { message: 'unknown address' }]; }
    if (!who.o || !who.s) return [404, { message: 'unknown address' }];
    delete data.late;
    if (Array.isArray(data.media_urls) && data.media_urls.length) data.media_urls = await named(data.media_urls.slice(0, 10), host);
    const r = await receive(who.o, who.s, data);
    return [r.status, r.body];
  }
  const orgId = String(u.searchParams.get('orgId') || data.orgId || ''), context = u.searchParams.get('securityContext') || data.securityContext;
  if (!/^\d+$/.test(orgId) || typeof context !== 'string' || !context) return [400, { message: 'missing Desk details' }];
  if (route.endsWith('/reply')) {
    const files = data.resource && String(data.resource.hasAttach) === 'true'; if (data.resource) { delete data.resource.fileLink; delete data.resource.agentName; }
    if (files) { try { data.resource.fileLink = await fileLink(orgId, context, data.resource, host); } catch (e) { console.log('file problem', e.message); } }
    const seen = {}, r = await work(replying, orgId, context, data, seen);
    if (data.resource) await keep.note(caller(orgId, context), orgId, keep.outgoing(data.resource, r, seen.ref));
    if (files) await tidy(orgId, context).catch(e => console.log('tidy', e.message));
    return [r.status, r.body];
  }
  if (route.endsWith('/send')) return send(orgId, context, data, host);
  if (route.endsWith('/check')) {
    try { return [200, await keep.check(caller(orgId, context), orgId, askSky(orgId, context), d => receive(orgId, context, d))]; }
    catch (e) { console.log('check problem', e.message); return [502, { message: 'could not check' }]; }
  }
  if (route.endsWith('/setup')) {
    // Only a real installation can read its own storage, so this also proves who is asking.
    const seen = await caller(orgId, context)({ url: `${PUBLIC}/api/v1/installedExtensions/{{installationId}}/storage?key=settings`, type: 'GET', headers: { orgId }, connection: LINK });
    if (![200, 204].includes(seen.responseCode)) return [403, { message: 'Desk did not confirm this installation', code: seen.responseCode }];
    return [200, { webhookUrl: `https://${host}${BASE}/hook/${sealHook(orgId, context)}` }];
  }
  return [404, { message: 'not found' }];
}
// The function's own address, for the links it hands out. Development and Production run the same files at two addresses, so the one
// being called counts, but only if it is one of our own two. Anything else gets the address from the setup.
function address(host) {
  const h = String(host || '').toLowerCase().split(':')[0], bare = x => x.replace('.development.', '.');
  if (/^[a-z0-9-]+(\.development)?\.catalystserverless\.com$/.test(h) && (!cfg.host || bare(h) === bare(cfg.host))) return h;
  if (cfg.host) console.log('called at another address:', h.slice(0, 80)); return cfg.host || host;
}
module.exports = async (req, res) => {
  let code = 500, out = { message: 'unexpected' }, type;
  try {
    const parts = []; let size = 0; for await (const c of req) { parts.push(Buffer.from(c)); if ((size += c.length) > 1e6) throw Error('too large'); }
    const body = Buffer.concat(parts).toString('utf8');
    [code, out, type] = await handle(req.method, req.url, body, address(req.headers.host));
  } catch (e) { console.log('problem', e.message); }
  res.writeHead(code, { 'Content-Type': type || 'application/json', 'X-Content-Type-Options': 'nosniff' }); res.end(type ? out : JSON.stringify(out));
};
