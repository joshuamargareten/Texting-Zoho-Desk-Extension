// Runs unseen on every Desk page. On a text ticket it opens our Texts tab instead of Desk's Conversation tab,
// once when the ticket opens and again when Reply is clicked. After that the agent is free to look at any tab.
// Everything here stays inside the page and costs no API credits, except one list of text tickets at the start.
let channel = '', last = '', ours = false, since = 0, misses = 0, busy = false;
let asking = false, asked = 0, openedAt = 0, editing = false, arrived = 0, opening = 0, moves = 0;

// Chrome slows the clock of an unseen page to one tick a second. The clock of a worker keeps its pace.
const waiting = new Map();
let clock = null, count = 0;
try {
  clock = new Worker('ticker.js');
  clock.onmessage = e => { const go = waiting.get(e.data); waiting.delete(e.data); if (go) go(null); };
  clock.onerror = () => { clock = null; waiting.forEach(go => go(null)); waiting.clear(); };
} catch (e) { clock = null; }
const rest = ms => new Promise(go => { if (!clock) { setTimeout(go, ms, null); return; } const id = ++count; waiting.set(id, go); clock.postMessage({ id, ms }); });
const every = async (ms, act) => { for (;;) { await rest(ms); act(); } };
// Desk leaves some questions without any answer (a closed reply box, a page without a ticket), so nothing waits for long.
const get = (what, wait) => Promise.race([ZOHODESK.get(what).then(r => r[what], () => null), rest(wait)]);

// Desk drops the request while it is still drawing the ticket, so it is repeated until our tab says it has started.
try { new BroadcastChannel('texts').onmessage = () => { arrived = Date.now(); }; } catch (e) { /* then it simply asks a few times */ }
async function openTexts() {
  const id = last, mine = ++opening, start = Date.now();
  for (let i = 0; i < 25 && mine === opening && id === last && arrived < start; i++) {
    ZOHODESK.invoke('ROUTE_TO', { entity: 'extension', location: 'desk.ticket.detail.subtab', name: 'Texts' }).catch(e => console.error(e));
    await rest(400);
  }
}

// Someone can also choose our channel by hand on an ordinary ticket. Only tickets made by a text have our own ID on them.
const texts = new Map(), real = t => /^sms_/.test((t.source && t.source.extId) || '');
// The newest text tickets are learned ahead, so opening one of them needs no question to Desk first.
async function learn() { for (const t of (await SDK.desk('/tickets', { from: 1, limit: 100, channel, sortBy: '-createdTime' })).data || []) texts.set(String(t.id), real(t)); }
async function isText(t) {
  const id = String(t.id);
  if (!channel || t.channel !== channel) return false;
  if (!texts.has(id)) try { texts.set(id, real(await SDK.desk('/tickets/' + id))); } catch (e) { console.error(e); texts.set(id, false); setTimeout(() => texts.delete(id), 30000); } // ask again later, not every second
  return texts.get(id);
}
// Which ticket is open now? Our tab opens when that changes.
async function look() {
  if (busy || document.hidden) return;
  busy = true;
  try {
    const t = await get('ticket', 300), id = t && t.id ? String(t.id) : '';
    // No ticket on the page. One missing answer can also be a busy moment, so it takes two.
    if (!id) { if (++misses > 1) { last = ''; ours = false; } return; }
    misses = 0;
    if (id === last) return;
    const text = await isText(t);
    last = id; ours = text; since = Date.now(); editing = false; openedAt = 0;
    if (ours) openTexts();
  } finally { busy = false; }
}
// Right after Desk says the agent moved, look many times a second instead of waiting for the next round.
async function moved() { const mine = ++moves, was = last; for (let i = 0; i < 25 && mine === moves; i++) { await look(); if (last && last !== was) return; await rest(60); } }
// Desk tells nobody that Reply was clicked on a custom channel, but the reply box answers at once while it is open.
// Asked about four times a second in the first two minutes on a ticket, then once a second.
async function reply() {
  if (asking || !ours || document.hidden || (Date.now() - since > 120000 && Date.now() - asked < 1000)) return;
  asking = true; asked = Date.now();
  const id = last, open = typeof (await get('ticket.replyEditorContent', 200)) === 'string';
  asking = false;
  if (id !== last) return;
  // Going to the Conversation tab makes Desk report an open box for an instant, so it must stay open for a moment.
  if (!open) { editing = false; openedAt = 0; return; }
  if (!openedAt) openedAt = Date.now();
  if (!editing && Date.now() - openedAt >= 450) { editing = true; openTexts(); }
}
async function check() {
  try {
    const ck = await SDK.read('ck'); if (ck && Date.now() - (ck.at || 0) < 270000) return; // someone else's page just asked
    await ZOHODESK.request({ url: CONNECTOR + '/check', type: 'POST', headers: { 'Content-Type': 'application/json' }, data: {}, postBody: { orgId: await SDK.org(), securityContext: '{{securityContext}}' } });
  } catch (e) { console.error(e); }
}
ZOHODESK.extension.onload().then(async App => {
  App.instance.on('ticket_Shift', moved);
  App.instance.on('pageChange', moved);
  // The channel name and the setting are remembered in this browser, so after a refresh there is nothing to wait for.
  const store = act => { try { return act(localStorage); } catch (e) { return null; } };
  channel = store(l => l.getItem('texts.channel')) || '';
  every(1000, look); every(250, reply); look();
  const [{ settings }, name] = await Promise.all([SDK.load().catch(() => ({})), SDK.channel().catch(() => '')]);
  const now = (settings || {}).openTexts === 'off' ? '' : name || (settings || {}).channelName || '';
  store(l => (now ? l.setItem('texts.channel', now) : l.removeItem('texts.channel')));
  if (now !== channel) { channel = now; last = ''; }
  if (channel) { look(); learn().catch(e => console.error(e)); }
  // Every few minutes one of the open Desk pages asks the connector to look for SkySwitch texts that never arrived.
  if (CONNECTED && ((settings || {}).lines || []).some(l => l.provider === 'skyswitch')) { await rest(5000 + Math.random() * 40000); check(); every(300000 + Math.random() * 60000, check); }
}).catch(e => console.error(e));
