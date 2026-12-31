// node test/background.js : checks when our Texts tab opens by itself, with an imitation of Desk.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const wait = ms => new Promise(r => setTimeout(r, ms)), never = new Promise(() => {});
let ticket = null, editor = null, drawn = 0, bus = {}; const asks = [], opened = [], on = {};
const show = t => { ticket = t; drawn = Date.now() + 700; }; // Desk drops requests in the first 0.7 seconds
const ctx = vm.createContext({ console, setTimeout, setInterval, Promise, Date, Map, String, document: { hidden: false }, BroadcastChannel: function () { bus = this; },
  CONNECTED: true, CONNECTOR: 'https://c.example', Math,
  SDK: { read: async () => ({}), load: async () => ({ settings: {}, templates: [] }), org: async () => '1', channel: async () => 'Ours', desk: async p => { await wait(300); return p === '/tickets' ? { data: [{ id: '2', source: { extId: 'sms_1_2_1' } }] } : { source: { extId: p.endsWith('/9') ? '' : 'sms_1_2_1' } }; } },
  ZOHODESK: { extension: { onload: async () => ({ instance: { on: (n, f) => { on[n] = f; } } }) },
    get: w => (w === 'ticket' ? (ticket ? Promise.resolve({ ticket }) : never) : editor === null ? never : Promise.resolve({ [w]: editor })),
    invoke: () => { asks.push(Date.now()); if (Date.now() >= drawn) { if (bus.open !== ticket.id + '.' + editor) { opened.push([ticket.id, Date.now()]); editor = null; } setTimeout(() => bus.onmessage({}), 250); } return never; } } });
vm.runInContext(fs.readFileSync(path.join(__dirname, '../extension/app/background.js'), 'utf8'), ctx);
const step = async (name, act, n, ms = 1700) => { const before = opened.length, at = Date.now(); act(); await wait(ms); assert.equal(opened.length - before, n, name + ': opened ' + (opened.length - before)); console.log('ok  ', name, n ? `(${opened.at(-1)[1] - at} ms)` : ''); };
const shift = t => { on.pageChange({}); setTimeout(() => show(t), 150); setTimeout(() => on.ticket_Shift({}), 600); setTimeout(() => on.pageChange({}), 2000); };
(async () => {
  await wait(50);
  await step('a text ticket opens our tab', () => show({ id: '1', channel: 'Ours' }), 1, 3500);
  await step('it stays quiet afterwards', () => {}, 0);
  for (const i of [1, 2]) await step('Reply opens our tab, time ' + i, () => { editor = ''; }, 1);
  await step('an instant of open box is ignored', () => { editor = ''; setTimeout(() => { editor = null; }, 350); }, 0);
  await step('another text ticket, with late and double events', () => shift({ id: '2', channel: 'Ours' }), 1, 3500);
  await step('an email ticket is left alone', () => shift({ id: '3', channel: 'Email' }), 0, 2500);
  await step('Reply on an email ticket is left alone', () => { editor = ''; }, 0); editor = null;
  await step('our channel chosen by hand is left alone', () => shift({ id: '9', channel: 'Ours' }), 0, 2500);
  await step('back to the first ticket', () => shift({ id: '1', channel: 'Ours' }), 1, 3500);
  await step('the list, then the same ticket again', () => { ticket = null; setTimeout(() => shift({ id: '1', channel: 'Ours' }), 2600); }, 1, 5500);
  console.log('all passed'); process.exit(0);
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
