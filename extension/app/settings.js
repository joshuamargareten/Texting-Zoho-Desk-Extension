// Settings for all numbers, laid out like Desk's own WhatsApp setup. Tokens go to Desk's hidden settings, never into the extension's own storage.
const el = id => document.getElementById(id);
const SETUP_URL = '__SETUP_URL__';
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
let D = { settings: { lines: [], hours: [], accounts: [] }, templates: [], tokens: {} }, kept = '';
const LISTS = { departments: [], hours: [] };
const V = { tab: 'numbers', line: '', open: '', changed: false, busy: false };
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const copy = v => JSON.parse(JSON.stringify(v));
let count = 0, message = ['', ''];

// Each control writes straight into the object it belongs to.
function changed() { message = ['', '']; if (!V.changed) { V.changed = true; } drawState(); }
function field(obj, key, label, kind, extra = {}) {
  const id = 'f' + ++count, set = v => { obj[key] = v; if (extra.then) extra.then(); changed(); if (extra.redraw) draw(); };
  if (kind === 'check') return h('div', { class: 'switch' }, h('input', { type: 'checkbox', role: 'switch', id, checked: obj[key] === 'on', onchange: e => set(e.target.checked ? 'on' : 'off') }), h('div', {}, h('label', { for: id }, label), extra.help && h('p', { class: 'muted' }, extra.help)));
  let c;
  if (Array.isArray(kind)) { c = h('select', { id, onchange: e => set(e.target.value) }, kind.map(([v, n]) => h('option', { value: v }, n))); if (obj[key] && !kind.some(k => k[0] === obj[key])) c.append(h('option', { value: obj[key] }, obj[key] + ' (not found)')); c.value = obj[key] || ''; }
  else if (kind === 'area') { c = h('textarea', { id, maxlength: '600', oninput: e => set(e.target.value) }); c.value = obj[key] || ''; }
  else { c = h('input', { id, type: kind || 'text', autocomplete: kind === 'password' ? 'new-password' : 'off', placeholder: extra.hint, min: extra.min, max: extra.max, oninput: e => set(e.target.value) }); c.value = obj[key] || ''; }
  if (extra.places) return h('div', { class: 'field' + (extra.must ? ' must' : '') }, h('label', { for: id }, label), extra.help && h('p', { class: 'muted' }, extra.help), c, places(c));
  return h('div', { class: 'field' + (extra.must ? ' must' : '') }, h('label', { for: id }, label), extra.help && h('p', { class: 'muted' }, extra.help), c);
}
const ICONS = {
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.1"/>', link: '<path d="M9 15l6-6M10 6l2-2a5 5 0 017 7l-2 2M14 18l-2 2a5 5 0 01-7-7l2-2"/>', ticket: '<path d="M4 7h16v3a2 2 0 000 4v3H4v-3a2 2 0 000-4z"/>', reply: '<path d="M10 8L5 12l5 4v-3c5 0 7 1 9 4 0-6-4-9-9-9z"/>',
  hand: '<path d="M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>', image: '<rect x="4" y="5" width="16" height="14" rx="1"/><path d="M4 16l5-5 4 4 2-2 5 5"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', text: '<path d="M5 5h14v11H10l-5 4z"/>', gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.2 2.2M16.200 16.200l2.200 2.200M18.400 5.600l-2.200 2.200M7.800 16.200l-2.200 2.200"/>', go: '<path d="M9 5l7 7-7 7"/>', back: '<path d="M15 5l-7 7 7 7"/>',
};
function icon(name) { const s = document.createElement('span'); s.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`; return s.firstChild; }
const act = (label, cls, onclick) => h('button', { type: 'button', class: 'do ' + cls, onclick }, label);
const state = () => h('span', { class: 'said', role: 'status' });
function buttons(remove) { return h('div', { class: 'acts' }, h('button', { type: 'button', class: 'do main save', onclick: save }, 'Save'), act('Close', '', () => { V.open = ''; discard(); }), state(), remove && h('button', { type: 'button', class: 'remove', onclick: remove }, 'Remove')); }
// One expandable row, as on Desk's "Edit Channel" page.
function card(key, pic, title, about, chip, body, remove) {
  const open = V.open === key;
  return h('section', { class: 'card' }, h('button', { type: 'button', 'aria-expanded': String(open), onclick: () => { V.open = open ? '' : key; message = ['', '']; draw(); } }, icon(pic), h('span', { class: 'text' }, h('b', {}, title), about && h('span', {}, about)), chip && h('span', { class: 'chip' + (chip === 'On' ? ' on' : '') }, chip), h('span', { class: 'square' }, icon('go'))),
    open && h('div', { class: 'body' }, ...body().flat(), buttons(remove)));
}
function drawState() {
  document.querySelectorAll('.save').forEach(b => { b.disabled = !V.changed || V.busy; });
  document.querySelectorAll('.said').forEach(s => { s.textContent = message[0]; s.className = 'said ' + (message[1] || 'muted'); });
  // Changes made in a card that is no longer on screen must not be forgotten.
  const bar = el('unsaved'), show = V.changed && !document.querySelector('.body .save');
  bar.hidden = !show;
  if (show) bar.replaceChildren(h('span', {}, 'You have changes that are not saved.'), h('button', { type: 'button', class: 'do main save', onclick: save }, 'Save'), act('Discard', '', discard), h('span', { class: 'said ' + message[1], role: 'status' }, message[0]));
}
function discard() { if (V.changed) { D = JSON.parse(kept); D.tokens = {}; V.changed = false; } message = ['', '']; if (V.line && V.line !== 'new' && !D.settings.lines.some(l => l.id === V.line)) V.line = ''; draw(); }
const drop = (list, item) => () => { list.splice(list.indexOf(item), 1); V.line = ''; V.open = ''; changed(); draw(); };



// The address the texting provider calls for every text. It holds a key, so it is fetched only when asked for.
let address = '';
async function getAddress() {
  if (address) return address;
  const orgId = await SDK.org();
  // Desk fills in the installation's key; the connector uses it to check who is asking.
  const body = { orgId, securityContext: '{{securityContext}}' };
  const answer = SDK.unwrap(await ZOHODESK.request({ url: SETUP_URL, type: 'POST', headers: { 'Content-Type': 'application/json' }, data: {}, postBody: body }));
  if (!answer.webhookUrl) throw new Error(answer.message ? answer.message + (answer.code ? ` (${answer.code})` : '') : 'no address in the answer');
  return (address = answer.webhookUrl);
}
// One address for texts in both directions. It is the same for every SkySwitch channel.
function portal(l) {
  const step = (...text) => h('li', {}, ...text), quote = t => h('b', {}, t);
  return [webhook(l, 'Treat it like a password. All your SkySwitch channels use this same address.'),
    h('div', { class: 'field steps' }, h('p', {}, 'Add this address in SkySwitch, for texts in both directions:'), h('ol', {},
      step('In the SkySwitch Phone Numbers portal, open the SMS Routing of ', quote(pretty(l.number) || 'this number'), '.'),
      step('Under ', quote('Send Copies of INBOUND Messages To'), ', add a URL and paste the address. This brings in the texts you receive.'),
      step('Under ', quote('Send Copies of OUTBOUND Messages To'), ', add a URL and paste the same address. This brings in texts sent from ConnectUC.'),
      step('Save it there, and save this channel here.')))];
}
function problem(a, r) {
  const p = PROVIDERS[a.provider], said = (r.data.error || {}).message;
  return r.code === 401 ? `${p.name} refused the ${p.key} (401). Enter it again.` : `${p.name} answered with code ${r.code || 'unknown'}.` + (typeof said === 'string' && said ? ' ' + said : '');
}
function webhook(l, own) {
  const id = 'f' + ++count, who = (PROVIDERS[l.provider] || {}).name || 'your provider';
  const box = h('input', { id, type: 'text', readOnly: true, placeholder: 'Click Show and copy' }), note = h('p', { class: 'muted', role: 'status' }, own || `Paste it into ${who} as this number's Message Activity Webhook: POST, JSON, all messages. Treat it like a password.`);
  const button = h('button', { type: 'button', class: 'do line', disabled: !CONNECTED, onclick: async () => {
    const tell = (text, kind) => { note.textContent = text; note.className = kind; };
    tell('Getting the address…', 'muted');
    try { box.value = await getAddress(); } catch (e) { console.error(e); const why = await SDK.channel().then(() => '', SDK.refused); if (why) return tell(why, 'bad'); return tell('Could not get the address. ' + String((e && (e.message || e.errMsg)) || '').slice(0, 160), 'bad'); }
    box.select();
    if (document.execCommand('copy')) tell(own ? 'Copied. ' + own : `Copied. Paste it into ${who}.`, 'good'); else tell('Select the address above and copy it. ' + (own || ''), 'muted');
  } }, 'Show and copy');
  if (!CONNECTED) note.textContent = 'Preview version: the address appears here once sending and receiving are connected.';
  return h('div', { class: 'field' }, h('label', { for: id }, 'Webhook address'), h('div', { class: 'hook' }, box, button), note);
}

// ---------- open hours: a switch for each day, then "from" and "to" dropdowns. A break splits the day in two.
const mins = t => +t.slice(0, 2) * 60 + +t.slice(3), stamp = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const clock = m => (m === 1440 ? 'Midnight' : new Date(2000, 0, 1, 0, m).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
const slots = v => String(v || '').split(',').filter(Boolean).map(p => p.split('-').map(mins));
function week(x) {
  const box = h('div', { class: 'week' });
  const put = (d, list) => { x.days[d] = list.map(([a, b]) => `${stamp(a)}-${stamp(b)}`).join(','); changed(); paint(); };
  const time = (from, to, value, label, set) => { const s = h('select', { 'aria-label': label, onchange: e => set(+e.target.value) }), all = new Set([value]); for (let m = Math.ceil(from / 15) * 15; m <= to; m += 15) all.add(m); s.append(...[...all].sort((p, q) => p - q).map(m => h('option', { value: String(m) }, clock(m)))); s.value = String(value); return s; };
  const small = (label, onclick, name) => h('button', { type: 'button', class: 'small', 'aria-label': name || label, onclick }, label);
  function row(d) {
    const list = slots(x.days[d]), open = list.length > 0;
    const toggle = h('input', { type: 'checkbox', role: 'switch', 'aria-label': d + ' open', checked: open, onchange: e => put(d, e.target.checked ? [[540, 1020]] : []) });
    const parts = list.map((slot, i) => {
      const low = i ? list[i - 1][1] : 0, high = list[i + 1] ? list[i + 1][0] : 1440, last = i === list.length - 1;
      return h('div', { class: 'slot' }, time(low, slot[1] - 15, slot[0], d + ' from', v => { slot[0] = v; put(d, list); }), h('span', { class: 'muted' }, 'to'), time(slot[0] + 15, high, slot[1], d + ' to', v => { slot[1] = v; put(d, list); }),
        list.length > 1 && small('Remove', () => { list.splice(i, 1); put(d, list); }, `Remove ${clock(slot[0])} to ${clock(slot[1])} on ${d}`),
        last && slot[1] - slot[0] >= 90 && small('Add a break', () => { const mid = Math.round((slot[0] + slot[1]) / 30) * 15; list.splice(i, 1, [slot[0], mid - 30], [mid + 30, slot[1]]); put(d, list); }, 'Add a break on ' + d),
        last && small('Copy to all open days', () => { for (const o of DAYS) if (x.days[o]) x.days[o] = x.days[d]; changed(); paint(); }, `Copy ${d} to all open days`));
    });
    return h('div', { class: 'wrow' }, h('label', { class: 'switch dayname' }, toggle, h('span', {}, d)), h('div', {}, open ? parts : h('p', { class: 'muted shut' }, 'Closed')));
  }
  function paint() {
    const at = document.activeElement && document.activeElement.getAttribute('aria-label');
    box.replaceChildren(...[1, 2, 3, 4, 5, 6, 0].map(n => row(DAYS[n])));
    const again = at && [...box.querySelectorAll('[aria-label]')].find(e => e.getAttribute('aria-label') === at); if (again) again.focus();
  }
  paint();
  return h('div', { class: 'field' }, h('p', {}, 'Open hours'), box);
}
const TABS = { numbers: 'Channels', connection: 'Accounts', hours: 'Business hours', templates: 'Templates', general: 'General', log: 'Log' };
function draw() {
  const focus = document.activeElement && document.activeElement.id, line = V.line === 'new' ? { id: 'new', isNew: true } : D.settings.lines.find(l => l.id === V.line);
  count = 0;
  el('head').replaceChildren(line
    ? h('div', { class: 'title' }, h('button', { type: 'button', class: 'square', 'aria-label': 'Back to all channels', onclick: () => { V.line = ''; V.open = ''; draw(); } }, icon('back')), h('span', {}, line.isNew ? 'Add Channel' : 'Edit Channel'), h('span', { class: 'muted' }, [line.name, pretty(line.number)].filter(Boolean).join(' · ')))
    : h('div', { class: 'band' }, h('div', { class: 'top' }, h('div', {}, h('h2', {}, 'Text messages'), h('p', {}, 'Connect your phone numbers and choose how texts become tickets.')), ADD[V.tab] && act(ADD[V.tab][0], 'main', ADD[V.tab][1])),
      h('div', { class: 'tabs', role: 'tablist' }, Object.entries(TABS).map(([k, n]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(V.tab === k), onclick: () => { V.tab = k; V.open = ''; message = ['', '']; draw(); } }, n)))));
  el('view').replaceChildren(...(LISTS.refused ? [h('p', { class: 'bad', role: 'alert' }, LISTS.refused)] : []), ...(line ? (line.isNew ? drawNew() : drawLine(line)) : VIEWS[V.tab]()).flat().filter(Boolean));
  if (focus && el(focus)) el(focus).focus();
  drawState();
}
// A new channel starts with the account it belongs to. Everything else follows from that.
function start(a) {
  const media = !!PROVIDERS[a.provider].media, sky = a.provider === 'skyswitch';
  const l = { id: newId(), name: '', number: '', provider: a.provider, account: a.id, receiveOnly: 'off', departmentId: '', ticketRule: 'new', reopenHours: '24', outbound: sky ? 'on' : 'off', mms: media ? 'on' : 'off', autoMode: 'off', autoGapHours: '12', optIn: 'off', optKeyword: 'START', footer: 'none', footerText: 'Reply STOP to opt out.' };
  D.settings.lines.push(l); V.line = l.id; V.open = 'info'; changed(); draw();
}
function drawNew() {
  const list = D.settings.accounts.filter(a => a.saved);
  if (!list.length) return [empty('Add an account first.', 'A channel sends and receives through an account of ChatServ or SkySwitch.', ['Go to Accounts', () => { V.line = ''; V.tab = 'connection'; draw(); }])];
  return [h('h2', { class: 'ask1' }, 'Which account does this channel use?'), h('div', { class: 'picks' }, list.map(a => h('button', { type: 'button', class: 'pick1', onclick: () => start(a) }, icon('link'), h('span', { class: 'text' }, h('b', {}, a.name), h('span', {}, PROVIDERS[a.provider].name)), h('span', { class: 'square' }, icon('go'))))),
    h('p', { class: 'muted' }, 'Another provider or account? Add it on the Accounts tab first.')];
}
const empty = (title, text, add) => h('div', { class: 'none' }, h('b', {}, title), h('p', {}, text), act(add[0], 'main', add[1]));
const ADD = {
  numbers: ['Add Channel', () => { V.line = 'new'; V.open = ''; draw(); }],
  connection: ['Add Account', () => { const ids = D.settings.accounts.map(a => a.id); let n = 1; while (ids.includes(String(n))) n++; if (n > 20) { message = ['Up to 20 accounts can be connected.', 'bad']; return drawState(); } const a = { id: String(n), name: '', provider: 'chatserv', saved: false }; D.settings.accounts.push(a); V.open = a.id; changed(); draw(); }],
  hours: ['Add Business Hours', () => { const x = { id: newId(), name: '', zone: Intl.DateTimeFormat().resolvedOptions().timeZone, days: {} }; for (const d of DAYS) x.days[d] = /^S/.test(d) ? '' : '09:00-17:00'; D.settings.hours.push(x); V.open = x.id; changed(); draw(); }],
  templates: ['Create Template', () => { const t = { id: newId(), name: '', text: '' }; D.templates.push(t); V.open = t.id; changed(); draw(); }],
};
// Desk's own business hours can be copied. The rules read our copy, so a later change in Desk has to be copied again.
function fromDesk() {
  if (!LISTS.hours.length) return [];
  const take = b => { const x = { id: newId(), name: b.name, zone: (b.timeZone || {}).id || Intl.DateTimeFormat().resolvedOptions().timeZone, days: {} }, times = b.businessTimes || [];
    for (const d of DAYS) { const t = times.find(y => y.day === d.toUpperCase()); x.days[d] = !times.length ? '00:00-24:00' : !t ? '' : (t.timeSlots && t.timeSlots.length ? t.timeSlots : [t]).map(s => `${s.startTime}-${/^00:00/.test(s.endTime) ? '24:00' : s.endTime}`).join(','); }
    D.settings.hours.push(x); V.open = x.id; changed(); draw(); };
  return [h('div', { class: 'field copies' }, h('p', {}, 'Copy business hours from Zoho Desk'), h('p', { class: 'muted' }, 'If you change them in Desk later, copy them again.'), h('div', { class: 'acts' }, LISTS.hours.map(b => act(b.name, 'line', () => take(b)))))];
}
const TEMPLATE_HELP = '{name} becomes the customer\'s first name, {number} the name of the phone number and {agent} the agent\'s name ("our team" in automatic replies).';
const AUTO = [['off', 'Never'], ['always', 'Always'], ['closed', 'Outside business hours'], ['open', 'During business hours']];
const RULES = [['new', 'Always open a new ticket'], ['duration', 'Reopen the old ticket for a limited time'], ['always', 'Always reopen the old ticket']];
const VIEWS = {
  numbers: () => !D.settings.lines.length ? [empty('No channel set up yet.', 'Add a channel for each phone number that receives or sends texts in Desk.', ADD.numbers)] : [h('div', { class: 'wide' }, h('table', {}, h('thead', {}, h('tr', {}, ['Name', 'Phone number', 'Communication', 'Provider', 'Department', 'Automatic reply', 'Opt-in'].map(n => h('th', { scope: 'col' }, n)))),
    h('tbody', {}, D.settings.lines.map(l => h('tr', {}, h('td', {}, h('button', { type: 'button', class: 'name', onclick: () => { V.line = l.id; V.open = ''; draw(); } }, l.name || 'New channel')), h('td', {}, pretty(l.number)), h('td', {}, h('span', { class: 'chip' }, l.receiveOnly === 'on' ? 'Only receive' : 'Receive and send')), h('td', {}, (PROVIDERS[l.provider] || {}).name || l.provider), h('td', {}, (LISTS.departments.find(d => d.id === l.departmentId) || {}).name || 'Channel default'), h('td', {}, l.receiveOnly === 'on' ? 'Off' : manualOn(l) ? 'On, by hand' : l.autoMode === 'off' ? 'Off' : 'By schedule'), h('td', {}, theirs(l) ? 'By ' + PROVIDERS[l.provider].name : l.receiveOnly !== 'on' && l.optIn === 'on' ? 'Required' : 'Not required'))))))],
  connection: () => { const list = D.settings.accounts, used = a => D.settings.lines.filter(l => l.account === a.id && (l.receiveOnly !== 'on' || l.provider !== 'chatserv')); return !list.length ? [empty('No texting account connected yet.', 'Add an account to send texts. Numbers that only receive do not need one.', ADD.connection)] : list.map(a => card(a.id, 'link', a.name || 'New account', PROVIDERS[a.provider].name + '. ' + (used(a).length ? 'Used by ' + used(a).map(l => l.name || pretty(l.number)).join(', ') : 'Not used by any number yet.'), a.saved ? 'Key saved' : 'No key', () => [
    !a.saved && field(a, 'provider', 'Text provider', Object.entries(PROVIDERS).map(([k, p]) => [k, p.name]), { redraw: true }),
    field(a, 'name', 'Account name', 'text', { must: true }), field(D.tokens, a.id, PROVIDERS[a.provider].key, 'password', { must: !a.saved, hint: a.saved ? '•••••••••••• saved and hidden' : '', help: a.saved ? 'Type a new one only to replace the saved one.' : PROVIDERS[a.provider].where + ' It is hidden after you save it.' }),
    a.saved && h('div', { class: 'acts tested' }, act('Test Connection', 'line', e => test(e.currentTarget, a)), h('span', { role: 'status', class: 'muted' }))],
    used(a).length ? null : drop(D.settings.accounts, a))); },
  hours: () => !D.settings.hours.length ? [empty('No business hours here.', 'Create a set, then use it for a number\'s automatic reply.', ADD.hours), ...fromDesk()] : D.settings.hours.map(x => card(x.id, 'clock', x.name || 'New business hours', x.zone.replace(/_/g, ' '), '', () => [field(x, 'name', 'Name', 'text', { must: true }), field(x, 'zone', 'Time zone', Intl.supportedValuesOf('timeZone').map(z => [z, z.replace(/_/g, ' ')])),
week(x)], drop(D.settings.hours, x))).concat(fromDesk()),
  templates: () => !D.templates.length ? [empty('No templates here.', 'Templates are ready-made texts that every agent can insert.', ADD.templates)] : D.templates.map(t => card(t.id, 'text', t.name || 'New template', (t.text || '').slice(0, 110), '', () => [field(t, 'name', 'Name', 'text', { must: true }), field(t, 'text', 'Message', 'area', { must: true, help: TEMPLATE_HELP, places: true })], drop(D.templates, t))),
  general: () => { const s = D.settings; return [
    !LISTS.channel && LISTS.loaded && (SDK.channels || []).length > 0 && card('channel', 'gear', 'Channel in Desk', 'Desk did not say which of its channels belongs to this extension.', s.channelName || 'Choose one', () => [field(s, 'channelName', 'Channel', [['', 'Choose one'], ...SDK.channels.map(n => [n, n])], { help: 'It is the channel of a ticket that came in as a text. Without it the Text Inbox stays empty.' })]),
    !LISTS.channel && LISTS.loaded && !(SDK.channels || []).length && h('p', { class: 'bad' }, 'Desk did not list this extension\'s channel. The Text Inbox stays empty until it is installed again.'),
    card('test', 'gear', 'Test mode', 'Use only a few numbers while you are trying things out.', s.testNumbers ? 'On' : 'Off', () => [field(s, 'testNumbers', 'Only use these numbers', 'text', { hint: '845-555-0100, 845-555-0101', help: 'Texts with all other numbers are ignored. Leave this empty to go live with everyone.' })]),
    card('contact', 'hand', 'Opt-in on contacts', 'Show in the contact\'s own field whether they agreed to texts.', s.optField ? 'On' : 'Off', () => [field(s, 'optField', 'Contact field', 'text', { hint: 'cf_sms_opt_in', help: 'API name of a single-line contact field. It is kept up to date with "Asked", "Opted in" or "Opted out". Changing the field by hand does not change the opt-in.' })]),
    card('openTexts', 'ticket', 'Text tickets', 'Choose what agents see when they open a text ticket.', s.openTexts === 'off' ? 'Conversation tab' : 'Texts tab', () => [field(s, 'openTexts', 'Open the Texts tab first', 'check', { help: 'Reply opens it too. Agents can still go to the Conversation tab. A change shows after Desk is refreshed.' })]),
    card('typing', 'text', 'Typing', 'Show agents when another agent is typing to the same person.', s.typing === 'off' ? 'Off' : 'On', () => [field(s, 'typing', 'Show when another agent is typing', 'check', { help: 'Uses more of your daily Desk API credits while a conversation is open.' })]),
    card('dictate', 'text', 'Dictation', 'Let agents speak their texts instead of typing.', s.dictation === 'on' ? 'On' : 'Off', () => [field(s, 'dictation', 'Show the Dictate button', 'check', { help: 'Chrome sends the spoken audio to Google to turn it into text.' })])]; },
};
// ---------- the log: what came in, what went out and why something did not work. The connector writes it (keep.js).
const L = { day: '', find: '', show: 'main', rows: [], state: '' }, PART = 4 * 36e5;
const bucket = ms => { const d = new Date(ms); return 'log_' + d.toISOString().slice(0, 10).replace(/-/g, '') + Math.floor(d.getUTCHours() / 4); };
const bad = v => v.what === 'problem' || v.what === 'refused' || v.dl === 'unsure';
function said(v) {
  const why = v.why ? ': ' + v.why.replace(/^\w/, c => (v.what === 'skipped' ? c : c.toUpperCase())) : '';
  if (v.what === 'sent') return v.dl === 'yes' ? ['Delivered', 'good'] : v.dl === 'unsure' ? ['Sent, but delivery was not confirmed', 'bad'] : ['Sent', ''];
  if (v.what === 'refused') return ['Not sent' + why, 'bad']; if (v.what === 'problem') return ['Problem' + why, 'bad'];
  if (v.what === 'skipped') return ['Not added' + why, 'muted']; if (v.what === 'copy') return ['Copy of a text sent from Desk', 'muted'];
  return [v.way === 'late' ? 'Added late: it was found by the check for missed texts' : v.dir === 'out' ? 'Sent outside Desk, added to Desk' : 'Added to Desk', 'good'];
}
async function readLog() {
  const start = new Date(L.day + 'T00:00').getTime(), names = new Set(), mine = L.day; for (let t = start; t < start + 864e5 + PART; t += PART) names.add(bucket(Math.min(t, start + 864e5 - 1)));
  L.state = 'Loading…'; paintLog();
  try { const rows = (await Promise.all([...names].map(n => SDK.all(n)))).flat().map(r => r.value).filter(v => v.at >= start && v.at < start + 864e5).sort((a, b) => b.at - a.at); if (mine === L.day) { L.rows = rows; L.state = ''; } } catch (e) { console.error(e); L.state = 'Could not load the log. Try again.'; }
  paintLog();
}
function paintLog() {
  const box = el('log'); if (!box) return;
  const find = L.find.replace(/\D/g, ''), name = n => (D.settings.lines.find(l => l.number === n) || {}).name || pretty(n);
  const rows = L.rows.filter(v => (L.show === 'all' || (L.show === 'bad' ? bad(v) : v.what !== 'copy')) && (!find || (v.phone || '').includes(find)));
  if (L.state || !rows.length) return box.replaceChildren(h('p', { class: 'muted', role: 'status' }, L.state || (L.rows.length ? 'Nothing matches.' : 'Nothing was logged on this day.')));
  box.replaceChildren(h('div', { class: 'wide logs' }, h('table', {}, h('thead', {}, h('tr', {}, ['Time', 'Customer', 'Channel', 'Text', 'Result'].map(n => h('th', { scope: 'col' }, n)))),
    h('tbody', {}, rows.slice(0, 500).map(v => { const [text, kind] = said(v); return h('tr', {}, h('td', {}, new Date(v.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })), h('td', {}, h('span', { class: 'way' }, v.dir === 'in' ? 'From' : 'To'), pretty(v.phone) || 'Unknown'), h('td', {}, name(v.line)), h('td', { class: 'what' }, v.files && v.text === '(picture)' ? '' : v.text || '', v.files ? h('span', { class: 'muted' }, v.text && v.text !== '(picture)' ? ' + file' : 'File') : ''), h('td', { class: kind }, text)); })))),
    rows.length > 500 ? h('p', { class: 'muted' }, 'Only the newest 500 are shown. Search for a phone number to find others.') : '');
}
VIEWS.log = () => {
  if (!L.day) { const d = new Date(); L.day = new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
  setTimeout(readLog);
  return [h('div', { class: 'logbar' }, h('label', {}, 'Day', h('input', { type: 'date', value: L.day, onchange: e => { if (e.target.value) { L.day = e.target.value; readLog(); } } })), h('label', {}, 'Phone number', h('input', { type: 'search', value: L.find, placeholder: '845-555-0100', oninput: e => { L.find = e.target.value; paintLog(); } })),
    h('label', {}, 'Show', h('select', { onchange: e => { L.show = e.target.value; paintLog(); } }, [['main', 'All texts'], ['bad', 'Problems only'], ['all', 'Everything, with copies']].map(([v, n]) => h('option', { value: v, selected: L.show === v }, n)))), act('Refresh', 'line', readLog)),
    h('p', { class: 'muted' }, 'Kept for 14 days. Only the start of each text is shown. The Desk ticket has the whole text.'), h('div', { id: 'log' })];
};
function drawLine(l) {
  const provider = PROVIDERS[l.provider] || {}, who = provider.name || 'this provider', sends = l.receiveOnly !== 'on';
  return [
    card('info', 'info', 'Channel Info', 'Set the name, phone number and department.', '', () => [
      field(l, 'name', 'Friendly name', 'text', { must: true, hint: 'Support line' }), field(l, 'number', 'Phone number', 'tel', { must: true, hint: '845-555-0100' }), field(l, 'departmentId', 'Department', [['', 'Channel default'], ...LISTS.departments.map(d => [d.id, d.name])])], drop(D.settings.lines, l)),
    card('modes', 'gear', 'Communication Modes', 'Choose whether agents can answer from this number.', sends ? 'Receive and send' : 'Only receive', () => [
      field(l, 'receiveOnly', 'This number can', [['off', 'Receive and send'], ['on', 'Only receive']], { redraw: true, help: sends ? '' : 'Replies, automatic replies and opt-in messages are all blocked.' }),
      sends && l.provider && provider.media && field(l, 'mms', 'Allow agents to send pictures and files', 'check', { help: 'From the Texts tab and the Text Inbox. One file for each text, up to 600 KB. Larger photos are made smaller.' }),
      sends && l.provider && !provider.media && field(l, 'mmsTest', 'MMS test mode', 'check', { help: `${who} cannot send files yet. With this on, agents can try the attach, camera and voice note buttons. A text with a file is marked "Test only, not sent", stays on their screen until they leave the page, and never reaches the customer.` })]),
    card('link', 'link', 'Connection', `Connect this number to ${who}.`, provider.name, () => [
      field(l, 'account', 'Account', [...(D.settings.accounts.some(a => a.id === l.account && a.provider === l.provider) ? [] : [['', 'Choose…']]), ...D.settings.accounts.map(a => [a.id, `${a.name || 'New account'} (${PROVIDERS[a.provider].name})`])], { must: true, redraw: true, help: 'Accounts and their keys are on the Accounts tab.', then: () => { const a = D.settings.accounts.find(x => x.id === l.account); if (!a || a.provider === l.provider) return; l.provider = a.provider; l.mms = PROVIDERS[a.provider].media ? 'on' : 'off'; } }),
      sends && l.provider === 'chatserv' && field(l, 'channelId', 'Channel ID', 'text', { must: true, help: 'The long ID with dashes, not the short channel number.' }),
      l.provider === 'chatserv' ? webhook(l) : portal(l)]),
    card('tickets', 'ticket', 'Tickets', 'Choose when a text opens a new ticket.', (RULES.find(r => r[0] === l.ticketRule) || [])[1], () => [
      field(l, 'ticketRule', 'When someone texts after their ticket was closed', RULES, { redraw: true, help: 'A reopened ticket keeps its old owner. A new one starts unassigned.' }), l.ticketRule === 'duration' && field(l, 'reopenHours', 'Hours after closing', 'number', { min: '1', max: '8760' }),
      field(l, 'outbound', `Open a ticket when we text someone from ${who} and they have no open ticket`, 'check', { help: 'When they already have an open ticket, the text is always added to it.' })]),
    ...(!sends ? [] : [
      card('auto', 'reply', 'Automatic reply', 'Answer incoming texts with a ready message.', manualOn(l) || l.autoMode !== 'off' ? 'On' : 'Off', () => [
        manualOn(l) && h('div', { class: 'field' }, h('p', {}, `Switched on by hand${l.manual.by ? ' by ' + l.manual.by : ''}${l.manual.until ? ' until ' + new Date(toLocal(l.manual.until)).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : ''}.`), h('p', { class: 'muted' }, 'Turn it off in the Text Inbox. Until then it is used instead of the schedule below.')),
        field(l, 'autoMode', 'Schedule', AUTO, { redraw: true, help: 'Agents can also switch an automatic reply on or off by hand in the Text Inbox.' }),
        ['open', 'closed'].includes(l.autoMode) && field(l, 'hoursId', 'Business hours', [['', 'Choose…'], ...D.settings.hours.map(x => [x.id, x.name || 'Unnamed'])], { must: true }),
        ...(l.autoMode === 'off' ? [] : [field(l, 'autoTemplate', 'Template', [['', 'Write a message'], ...D.templates.map(t => [t.id, t.name || 'Unnamed'])], { redraw: true, help: l.autoTemplate ? 'Changing the template on the Templates tab changes this reply too.' : '' }), l.autoTemplate ? h('div', { class: 'field' }, h('p', { class: 'muted' }, (D.templates.find(t => t.id === l.autoTemplate) || {}).text || 'This template was removed. Choose another one.')) : field(l, 'autoText', 'Message', 'area', { must: true, help: TEMPLATE_HELP, places: true }), field(l, 'autoGapHours', 'Hours before the same person gets it again', 'number', { min: '0', max: '720' })])]),
      card('consent', 'hand', theirs(l) ? 'Footer' : 'Opt-in and opt-out', theirs(l) ? `Add a line under your texts. ${who} looks after opt-in and opt-out itself.` : 'Follow your 10DLC campaign. STOP always blocks texting and START allows it again.', (theirs(l) ? l.footer !== 'none' : l.optIn === 'on') ? 'On' : 'Off', () => [
        ...(theirs(l) ? [] : [field(l, 'optIn', 'Require opt-in before texting', 'check', { redraw: true, help: 'Until the person texts the keyword, agents can only send the agreement message. Someone who texts first gets it automatically.' }),
          ...(l.optIn !== 'on' ? [] : [field(l, 'optKeyword', 'Keyword', 'text', { hint: 'START', help: 'START always works too.' }), field(l, 'optAsk', 'Agreement message', 'area', { must: true, help: 'Use the wording approved in your 10DLC campaign.' }), field(l, 'optDone', 'Confirmation after they agree', 'area', { places: true })]),
          field(l, 'helpText', 'Answer to HELP', 'area', { help: 'Sent when someone texts HELP or INFO, also after STOP. Say who you are and how to reach you. Leave it empty if your provider already answers HELP.' })]),
        field(l, 'footer', 'Opt-out footer', [['none', 'None'], ['first', 'First text to each person'], ['auto', 'All automatic texts'], ['always', 'Every text']], { redraw: true }), l.footer !== 'none' && field(l, 'footerText', 'Footer text', 'text', { must: true })])]),
  ];
}

// Checks everything and returns a clean copy to save.
function clean() {
  const s = JSON.parse(JSON.stringify(D.settings)), need = (ok, msg, at) => { if (!ok) throw Object.assign(new Error(msg), { at }); };
  delete s.found;
  for (const x of s.hours) {
    need((x.name || '').trim(), 'Give every business hours set a name.');
    for (const d of DAYS) {
      const parts = String(x.days[d] || '').split(',').map(p => p.replace(/\s/g, '')).filter(Boolean).map(p => {
        const m = /^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/.exec(p), a = m && +m[1] * 60 + +m[2], b = m && +m[3] * 60 + +m[4];
        need(m && +m[2] < 60 && +m[4] < 60 && a < b && b <= 1440, `"${p}" on ${d} in ${x.name} is not a valid time range.`);
        return `${m[1].padStart(2, '0')}:${m[2]}-${m[3].padStart(2, '0')}:${m[4]}`;
      });
      x.days[d] = parts.join(',');
    }
  }
  for (const a of s.accounts) { a.name = (a.name || '').trim(); need(a.name, 'Give every account a name.'); need(a.saved || (D.tokens[a.id] || '').trim(), `Enter the ${PROVIDERS[a.provider].key} of ${a.name}.`); }
  const seen = new Set();
  for (const l of s.lines) {
    l.name = (l.name || '').trim(); l.number = digits(l.number); l.channelId = (l.channelId || '').trim().toLowerCase();
    need(PROVIDERS[l.provider], `Choose the account of ${l.name || 'the new channel'}.`, [l.id, 'link']);
    need(l.name, 'Give every channel a friendly name.', [l.id, 'info']);
    need(l.number.length === 11, `Enter the full phone number for ${l.name}.`, [l.id, 'info']);
    need(!seen.has(l.number), `${pretty(l.number)} is listed twice.`, [l.id, 'info']); seen.add(l.number);
    const sends = l.receiveOnly !== 'on';
    if (l.provider !== 'chatserv') l.channelId = '';
    need(l.provider !== 'chatserv' || (!sends && !l.channelId) || /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(l.channelId), `Enter the long ChatServ channel ID for ${l.name}.`, [l.id, 'link']);
    const whole = (k, low, high, what) => { const n = Number(l[k]); need(Number.isInteger(n) && n >= low && n <= high && l[k] !== '', `Enter a whole number for "${what}" on ${l.name}.`); l[k] = String(n); };
    if (l.ticketRule === 'duration') whole('reopenHours', 1, 8760, 'Hours after closing'); else l.reopenHours = '24';
    l.outboundNew = l.outbound === 'on' ? 'yes' : 'no'; delete l.outbound;
    need(!sends && l.provider === 'chatserv' || s.accounts.some(a => a.id === l.account && a.provider === l.provider), `Choose the account of ${l.name}.`, [l.id, 'link']);
    if (!sends) continue; // the sending settings are hidden and unused
    if (l.autoMode !== 'off' && l.autoTemplate) { const t = D.templates.find(x => x.id === l.autoTemplate); need(t, `Choose another template for the automatic reply of ${l.name}. The old one was removed.`); l.autoText = t.text; }
    if (l.autoMode !== 'off') { need((l.autoText || '').trim(), `Write the automatic reply for ${l.name}.`); whole('autoGapHours', 0, 720, 'Hours before the same person gets it again'); } else l.autoGapHours = '12';
    if (['open', 'closed'].includes(l.autoMode)) need(s.hours.some(x => x.id === l.hoursId), `Choose business hours for ${l.name}.`);
    if (theirs(l)) { l.optIn = 'off'; l.helpText = ''; }
    if (l.optIn === 'on') { need((l.optAsk || '').trim(), `Write the agreement message for ${l.name}.`); l.optKeyword = (l.optKeyword || 'START').trim(); need(/^[a-z0-9 ]{2,20}$/i.test(l.optKeyword), `The keyword for ${l.name} can only have letters and numbers.`); need(!/^(STOP|STOPALL|UNSUBSCRIBE|CANCEL|END|QUIT|REVOKE|OPTOUT)$/i.test(l.optKeyword), 'The opt-in keyword cannot be a stop word.'); l.optAsk = l.optAsk.trim(); }
    l.helpText = (l.helpText || '').trim();
    if (l.footer !== 'none') need((l.footerText || '').trim(), `Write the opt-out footer for ${l.name}.`);
  }
  s.optField = (s.optField || '').trim();
  need(!s.optField || /^cf_\w+$/.test(s.optField), 'The contact field must be its API name, starting with cf_.');
  const list = String(s.testNumbers || '').split(/[,;\n]+/).map(n => n.trim()).filter(Boolean), wrong = list.find(n => digits(n).length < 11);
  need(!wrong, `"${wrong}" is not a full phone number.`);
  s.testNumbers = list.map(digits).join(',');
  for (const t of D.templates) need((t.name || '').trim() && (t.text || '').trim(), 'Every template needs a name and a message.');
  return s;
}


async function save() {
  let value;
  try { value = clean(); } catch (e) { message = [e.message, 'bad']; if (e.at) { V.tab = 'numbers'; [V.line, V.open] = e.at; draw(); } return drawState(); }
  V.busy = true; message = ['Saving…', '']; drawState();
  try {
    for (const a of value.accounts) {
      const token = (D.tokens[a.id] || '').trim();
      if (token) { await ZOHODESK.set('extension.config', { name: 'chatservtoken' + (a.id === '1' ? '' : a.id), value: token }); a.saved = true; }
    }
    // Versions 32 to 34 could subscribe to the Teklink API's events. Texts now come through the SkySwitch portal, so a leftover subscription is removed.
    for (const old of JSON.parse(kept).settings.accounts.filter(a => a.hookId)) {
      const now = value.accounts.find(a => a.id === old.id), r = await SDK.provider(old.provider, '/webhooks/' + old.hookId, old.id, 'DELETE');
      if (r.code > 299 && r.code !== 404) console.error('webhook not removed', r.code); else if (now) delete now.hookId;
    }
    // Agents switch automatic replies on and off meanwhile. Keep what they chose last.
    const live = (await SDK.load()).settings;
    value.lines.forEach(l => { const n = live && (live.lines || []).find(x => x.number === l.number); if (n) l.manual = n.manual; });
    await SDK.saveAll(value, D.templates);
    D.settings = ready(value); D.tokens = {}; kept = JSON.stringify(D); V.changed = false; V.busy = false;
    message = [!value.lines.length ? 'Saved. Next, add ' + (value.accounts.length ? 'a channel.' : 'an account.') : value.testNumbers ? 'Saved. Test mode is on.' : 'Saved. Test mode is off, so texts with everyone are used.', 'good'];
    draw();
    if (!document.querySelector('.said')) { const b = el('unsaved'); b.hidden = false; b.replaceChildren(h('span', { class: 'good', role: 'status' }, message[0])); }
  } catch (e) { console.error(e); V.busy = false; message = [e && e.tooBig ? `Not saved: ${e.tooBig} is too long for Desk. Shorten its messages.` : 'Could not save. Try again.', 'bad']; drawState(); }
}
async function test(button, a) {
  const out = button.nextElementSibling, tell = (t, c) => { out.textContent = t; out.className = c; };
  tell('Testing…', 'muted');
  try {
    const p = PROVIDERS[a.provider], r = await SDK.provider(a.provider, p.check, a.id);
    if (r.code !== 200) return tell(problem(a, r), 'bad');
    const list = a.provider === 'skyswitch' ? (r.data.data || []).map(n => pretty(n.number)) : [];
    tell(`${p.name} accepted the ${p.key}.` + (a.provider !== 'skyswitch' ? '' : list.length ? ' Texting numbers: ' + list.join(', ') + '.' : ' It lists no texting numbers.'), 'good');
  } catch (e) { console.error(e); tell(`Could not reach ${PROVIDERS[a.provider].name}. ` + String((e && e.message) || '').slice(0, 160), 'bad'); }
}
// What the functions read and what the page shows differ slightly.
function ready(s) {
  s = Object.assign({ lines: [], hours: [] }, copy(s));
  // Before accounts had names there were two fixed ones.
  if (!s.accounts) s.accounts = [...new Set(s.lines.map(l => l.account || '1'))].sort().map(id => ({ id, name: id === '1' ? 'ChatServ' : 'ChatServ ' + id, saved: true }));
  s.accounts.forEach(a => { a.provider = a.provider || 'chatserv'; });
  s.typing = s.typing || 'on';
  s.openTexts = s.openTexts || 'on';
  s.lines.concat(s.hours).forEach(x => { x.id = x.id || newId(); }); // each has its own record, named by its ID
  s.lines.forEach(l => { if (l.autoMode === 'until') { l.manual = { on: 'on', until: l.autoUntil, text: l.autoText }; l.autoMode = 'off'; } l.outbound = l.outboundNew === 'no' ? 'off' : 'on'; l.receiveOnly = l.receiveOnly || 'off'; l.provider = l.provider || 'chatserv'; delete l.incoming;
    // MMS test mode used to be one switch for everything. It belongs to the providers that cannot send files.
    if (s.mmsTest !== undefined && l.mmsTest === undefined && !(PROVIDERS[l.provider] || {}).media) l.mmsTest = s.mmsTest; });
  delete s.mmsTest;
  return s;
}
const stop = text => { el('view').replaceChildren(h('p', { role: 'status' }, text)); };
ZOHODESK.extension.onload().then(async () => {
  const admin = (await ZOHODESK.get('user.isAdmin'))['user.isAdmin'];
  if (admin !== true && admin !== 'true') return stop('Only Desk administrators can change these settings.');
  const quiet = p => p.catch(e => { console.error(e); return {}; });
  const [{ settings: saved, templates }, departments, hours, channel] = await Promise.all([SDK.load(), quiet(SDK.desk('/departments', { isEnabled: true, limit: 200 })), quiet(SDK.desk('/businessHours')), SDK.channel().catch(e => { console.error(e); LISTS.refused = SDK.refused(e); })]);
  D.settings = ready(saved || {});
  D.templates = templates;
  LISTS.departments = departments.data || []; LISTS.hours = (hours.data || []).filter(b => b.status !== 'INACTIVE' && b.name); LISTS.channel = channel; LISTS.loaded = channel !== undefined;
  if (channel) D.settings.channelName = channel;
  kept = JSON.stringify(D);
  draw();
}).catch(e => { console.error(e); stop('Could not load the settings. Refresh the page.'); });
