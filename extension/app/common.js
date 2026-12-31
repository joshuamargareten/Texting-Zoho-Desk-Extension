// Shared helpers for all screens.
// False in a build that has only the screens, without the functions that send and receive.
const CONNECTED = !'__REPLY_URL__'.includes('.invalid');
const LINK = '__LINK__'; // the extension's connection to Desk
const CONNECTOR = '__SETUP_URL__'.replace(/\/setup$/, ''); // where the functions run
const APP_NAME = '__APP_NAME__'; // the name it is published under in Sigma; Desk uses it to say whose channel it is
const SDK = {
  async org() { return SDK.orgId || (SDK.orgId = (await ZOHODESK.get('portal.id'))['portal.id']); },
  // Calls the Desk API through the extension's own connection.
  async desk(path, params, type = 'GET', body, files) {
    const orgId = await SDK.org();
    const req = {
      url: 'https://desk.zoho.com/api/v1' + path, type, headers: { 'Content-Type': files ? 'multipart/form-data' : 'application/json' },
      data: Object.assign({ orgId }, params), postBody: body || {}, connectionLinkName: LINK,
    };
    if (files) req.fileObj = files;
    return SDK.unwrap(await ZOHODESK.request(req));
  },
  // Desk wraps answers in one or two layers of JSON text.
  unwrap(raw) {
    let v = raw;
    for (let i = 0; i < 4; i++) {
      if (typeof v === 'string') { if (!v.trim()) return {}; v = JSON.parse(v); }
      else if (v && typeof v === 'object' && v.response !== undefined) v = v.response;
      else if (v && typeof v === 'object' && v.statusMessage !== undefined) v = v.statusMessage;
      else break;
    }
    if (v && v.errorCode) throw new Error(v.message || v.errorCode);
    return v || {};
  },
  // A file's content, for players that cannot read it from Desk's address. Undefined when Desk does not hand it over.
  async file(url) {
    const r = await ZOHODESK.request({ url, type: 'GET', headers: {}, data: {}, postBody: {}, connectionLinkName: LINK, responseType: 'blob' }), v = r && r.response !== undefined ? r.response : r;
    if (v instanceof Blob && v.size > 100) return v; if (v instanceof ArrayBuffer && v.byteLength > 100) return new Blob([v]);
    console.warn('file came as', Object.prototype.toString.call(v), typeof v === 'string' ? v.length : '');
  },
  // The extension's own storage. A missing record is an empty list, not an error.
  async rows(query) {
    let res;
    try { res = await ZOHODESK.get('database', query); } catch (e) { return []; }
    return ((res['database.get'] && res['database.get'].data) || []).map(r => ({ key: r.key, value: typeof r.value === 'string' ? JSON.parse(r.value) : r.value }));
  },
  // All rows with one mark, also when there are more than Desk gives at a time.
  async all(queriableValue) {
    const seen = new Map();
    for (let from = 0; from < 2000; from += 100) { const rows = await SDK.rows({ queriableValue, from, limit: 100 }), n = seen.size; rows.forEach(r => seen.set(r.key, r)); if (rows.length < 100 || seen.size === n) break; }
    return [...seen.values()];
  },
  // The settings are kept in one record for each channel, business hours set and template, with a list of them in "settings".
  // The connector puts them together by the same rules (keep.js).
  join(rows) {
    const by = new Map(rows.map(r => [r.key, r.value])), s = by.get('settings');
    if (!s) return { settings: null, templates: (by.get('templates') || {}).items || [] };
    if (s.v !== 2) return { settings: s, templates: (by.get('templates') || {}).items || [], old: true };
    const pick = (ids, name) => (ids || []).map(id => { if (!by.has(name + id)) throw new Error('Part of the settings did not load.'); return by.get(name + id); });
    const { v, lineIds, hourIds, templateIds, savedAt, ...rest } = s;
    return { settings: { ...rest, lines: pick(lineIds, 'line_'), hours: pick(hourIds, 'hrs_') }, templates: pick(templateIds, 'tpl_') };
  },
  async load() { return SDK.join(await SDK.all('settings')); },
  // Saves the parts first and the list last, then reads everything back, because Desk can say "OK" without storing.
  async saveAll(settings, templates) {
    const { lines, hours, ...rest } = settings, ids = l => l.map(x => x.id), parts = [...lines.map(x => ['line_' + x.id, x]), ...hours.map(x => ['hrs_' + x.id, x]), ...templates.map(x => ['tpl_' + x.id, x])];
    const head = { ...rest, v: 2, lineIds: ids(lines), hourIds: ids(hours), templateIds: ids(templates), savedAt: Date.now() };
    for (const [key, value] of [...parts, ['settings', head]]) if (JSON.stringify(value).length > SDK.LIMIT) throw Object.assign(new Error('Too much for one Desk record.'), { tooBig: value.name || 'The list of channels' });
    const now = new Map((await SDK.all('settings')).map(r => [r.key, r.value])), order = v => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
    for (const [key, value] of parts) if (!now.has(key) || order(now.get(key)) !== order(value)) await SDK.save(key, 'settings', value);
    await SDK.save('settings', 'settings', head);
    for (let i = 0; ; i++) {
      const back = new Map((await SDK.all('settings')).map(r => [r.key, r.value]));
      if ([...parts, ['settings', head]].every(([key, value]) => back.has(key) && order(back.get(key)) === order(value))) return;
      if (i === 2) throw new Error('Desk did not keep the settings.');
      await new Promise(r => setTimeout(r, 1000));
    }
  },
  async read(key) { const r = await SDK.rows({ key }); return r.length ? r[0].value : null; },
  // The name of this extension's own channel in Desk, or '' when that is not certain. Desk names the app a channel belongs to, but an admin
  // can rename the app, and Desk does not let the extension read its own record (SCOPE_MISMATCH, 31 Dec 2026). So then the channel is
  // recognized by the way resources.json defines it. Ours is always in the list, so if only one fits, it is ours. Otherwise an admin chooses.
  async channel() {
    const all = ((await SDK.desk('/channels')).data || []).filter(c => c.type === 'INTEGRATION'), named = all.find(c => c.appName === APP_NAME);
    const alike = all.filter(c => { const r = c.replyConfig || {}; return c.acceptsReplies && r.acceptsAttachments && !r.includeQuotedMessage && !r.updateRecords && String(r.contentTypes) === 'text/plain'; });
    SDK.channels = (alike.length ? alike : all).map(c => c.name); // for the settings
    return named ? named.name : alike.length === 1 ? alike[0].name : '';
  },
  // Why Desk refuses the extension's connection, in words an admin can act on. '' when the error is about something else.
  refused(e) {
    const text = String((e && (e.message || e.errMsg)) || e || '');
    if (/not valid for specified organi[sz]ation|ORG_MISMATCH/i.test(text)) return 'The connection to Desk was approved for a different organization. An admin must open the extension\'s Connections tab, revoke the connection, connect it again and choose this organization.';
    if (/un-?authenti|invalid.{0,10}oauth|^\s*"?connection/i.test(text)) return 'The connection to Desk is not approved. An admin must open the extension\'s Connections tab and connect it.';
    return '';
  },
  // Calls a texting provider through Desk, which fills in the hidden key. Nobody using the page can read it.
  async provider(name, path, account, type = 'GET', body) {
    const raw = await ZOHODESK.request({ url: PROVIDERS[name].api + path, type, headers: { Authorization: `Bearer {{chatservtoken${/^\d+$/.test(account) && account !== '1' ? account : ''}}}`, Accept: 'application/json', 'Content-Type': 'application/json' }, data: {}, postBody: body || {} });
    let v = raw;
    for (let i = 0; i < 3 && typeof v === 'string'; i++) v = JSON.parse(v);
    let answer = v && v.response !== undefined ? v.response : v;
    try { answer = JSON.parse(answer); } catch (e) { /* already an object, or not JSON */ }
    // "data" is the provider's own answer, without Desk's layers around it.
    let data = answer;
    for (let i = 0; i < 4; i++) {
      if (typeof data === 'string') { try { data = JSON.parse(data); } catch (e) { break; } }
      else if (data && data.response !== undefined) data = data.response;
      else if (data && data.statusMessage !== undefined) data = data.statusMessage;
      else break;
    }
    return { code: Number((answer && answer.statusCode) || (v && v.statusCode)) || 0, data: data && typeof data === 'object' ? data : {} };
  },
  // Desk keeps about 4,000 characters in one record. It says "OK" to more, but stores nothing (measured 30 Dec 2026).
  LIMIT: 4000,
  save(key, queriableValue, value) {
    if (JSON.stringify(value).length > SDK.LIMIT) return Promise.reject(Object.assign(new Error('Too much for one Desk record.'), { tooBig: true }));
    return ZOHODESK.set('database', { key, queriableValue, value });
  },
};
// What each texting provider can do. A new provider is added here and in the Reply and Incoming functions.
// "ownWords": it looks after opt-in and opt-out itself, so we do nothing about them.
// "key" is what the provider calls its API key, and "check" is a harmless request that proves the key works.
const PROVIDERS = {
  chatserv: { name: 'ChatServ', media: false, api: 'https://sms.theteklink.com/api/v1', key: 'API token', check: '/token/abilities', where: 'A token with permission to send messages, from ChatServ under Account Settings > API Tokens.' },
  skyswitch: { name: 'SkySwitch', media: true, ownWords: true, api: 'https://developers.theteklink.com/v1', key: 'API key', check: '/messaging/numbers?limit=200', where: 'The production key that starts with tk_live_. A key that starts with tk_test_ only reaches practice data.' },
};
const theirs = cfg => !!(PROVIDERS[(cfg || {}).provider] || {}).ownWords;
const digits = v => { const d = String(v || '').replace(/\D/g, ''); return d.length === 10 ? '1' + d : d; };
const pretty = v => { const d = digits(v); return /^1\d{10}$/.test(d) ? `(${d.slice(1, 4)}) ${d.slice(4, 7)}-${d.slice(7)}` : (d ? '+' + d : ''); };
// "until" times are stored in GMT, because the function that reads them runs on a server.
const toLocal = gmt => { if (!gmt) return ''; const d = new Date(gmt.replace(' ', 'T') + 'Z'); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const toGmt = local => (local ? new Date(local).toISOString().slice(0, 19).replace('T', ' ') : '');
const manualOn = l => !!l.manual && l.manual.on === 'on' && (!l.manual.until || new Date(l.manual.until.replace(' ', 'T') + 'Z') > new Date());
// Buttons that put a placeholder where the cursor is.
const PLACES = [['{name}', 'Customer name'], ['{number}', 'Phone number name'], ['{agent}', 'Agent name']];
function places(area) {
  return h('div', { class: 'places' }, h('span', { class: 'muted' }, 'Insert'), PLACES.map(([code, label]) => h('button', { type: 'button', title: code, onmousedown: e => e.preventDefault(), onclick: () => { area.setRangeText(code, area.selectionStart, area.selectionEnd, 'end'); area.focus(); area.dispatchEvent(new Event('input', { bubbles: true })); } }, label)));
}
// Builds an element; text is always inserted as text, never as HTML.
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k in e && typeof v !== 'string') e[k] = v;
    else if (v !== undefined && v !== null) e.setAttribute(k, v);
  }
  e.append(...kids.flat(Infinity).filter(x => x !== null && x !== undefined && x !== false));
  return e;
}
