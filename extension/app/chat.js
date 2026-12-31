// The text conversation: bubbles from all of a contact's tickets, with the reply box at the bottom.
// The same code runs in the tab on a ticket and in the full-screen inbox.
const INBOX = document.body.dataset.view === 'inbox';
const PAGE = 15, LIST = 25; // how many texts and tickets to read at a time
// How often to look for new texts. Desk offers our screen no push, and every look uses the account's daily API credits:
// 5 seconds while the chat is in use, 15 after two quiet minutes, 60 after ten. Nothing while the screen is hidden.
const pace = () => { const quiet = Date.now() - S.active; return quiet < 120000 ? 5000 : quiet < 600000 ? 15000 : 60000; };
const EMOJI = '😀 😁 😂 😊 😉 😍 😎 🤔 😅 😢 😮 😴 👍 👎 👋 🙏 👏 💪 🤝 ✌️ ✅ ❌ ❗ ❓ ⭐ 🎉 🎂 🎁 ❤️ 💙 📞 📱 💻 📧 📅 ⏰ 📍 🏠 🚗 ☕'.split(' ');
const app = document.getElementById('app');
const S = { settings: {}, templates: [], me: {}, tickets: [], conv: null, filter: 'all', line: '', find: '', texts: new Map(), active: Date.now(), listed: 0, checked: 0, more: false, listing: false, auto: 0, seen: { since: Date.now(), at: {} }, last: new Map() };

const asText = html => {
  const doc = new DOMParser().parseFromString(String(html).replace(/<br\s*\/?>|<\/(div|p)>/gi, '\n'), 'text/html');
  // Desk keeps some replies encoded twice, so their signs still look like &lt; here.
  return doc.body.textContent.replace(/&(lt|gt|quot|#0?39|amp);/g, (_, c) => ({ lt: '<', gt: '>', quot: '"', amp: '&' }[c] || "'")).trim();
};
const when = t => (t ? new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
// Someone without a name is stored under the phone number, which is then shown like every other number.
const person = p => { const n = p ? p.name || [p.firstName, p.lastName].filter(Boolean).join(' ') : ''; return /^\+?\d{7,}$/.test(n) ? pretty(n) : n; };
const time = t => new Date(t.customerResponseTime || t.createdTime);
const closed = t => t.statusType === 'Closed' || t.status === 'Closed';

// Our ticket IDs look like sms_<contact number>_<our number>_<count>.
function numbers(ticket) {
  const m = /^sms_(\d+)_(\d+)_\d+$/.exec((ticket.source && ticket.source.extId) || '');
  const lines = S.settings.lines || [];
  const line = m ? m[2] : lines.length === 1 ? lines[0].number : '';
  return { phone: m ? m[1] : digits(ticket.phone), line, cfg: lines.find(l => l.number === line) || {} };
}

// ---------- the list of conversations
async function loadList(more) {
  if (more && S.listing) return;
  if (more) { S.listing = true; drawList(); }
  try {
    const from = more ? S.tickets.length + 1 : 1;
    const page = (await SDK.desk('/tickets', { from, limit: LIST, channel: S.settings.channelName, sortBy: '-customerResponseTime', include: 'contacts,assignee' })).data || [];
    if (more || !S.tickets.length) S.more = page.length === LIST;
    const known = new Set(page.map(t => t.id));
    S.tickets = more ? S.tickets.concat(page.filter(t => !S.tickets.some(x => x.id === t.id))) : page.concat(S.tickets.filter(t => !known.has(t.id)));
  } finally { if (more) S.listing = false; }
  drawList();
}
const moreList = () => loadList(true).catch(e => { console.error(e); S.auto = 99; drawList(); });
function groups() {
  const map = new Map();
  for (const t of S.tickets) { const key = `${t.contactId}|${numbers(t).line}`; if (!map.has(key)) map.set(key, []); map.get(key).push(t); }
  const list = [...map.values()].map(ts => ts.sort((a, b) => time(b) - time(a))).sort((a, b) => time(b[0]) - time(a[0]));
  const find = S.find.toLowerCase(), num = S.find.replace(/\D/g, '');
  return list.filter(([t, ...rest]) => {
    if (S.line && numbers(t).line !== S.line) return false;
    if (S.filter === 'open' && closed(t)) return false;
    if (S.filter === 'unread' && !unread(t)) return false;
    if (S.filter === 'wait' && (closed(t) || !waiting(t))) return false;
    if (S.filter === 'mine' && t.assigneeId !== S.me.id) return false;
    if (S.filter === 'none' && (t.assigneeId || closed(t))) return false;
    return !find || person(t.contact).toLowerCase().includes(find) || (num && (numbers(t).phone.includes(num) || [t, ...rest].some(x => String(x.ticketNumber).includes(num))));
  });
}
function drawList() {
  const box = document.getElementById('list');
  if (!box) return;
  if (S.pressed) { S.redraw = true; return; } // redrawing in the middle of a click would lose the click
  const many = (S.settings.lines || []).length > 1;
  const rows = groups().map(ts => {
    const t = ts[0], n = numbers(t), name = person(t.contact) || pretty(n.phone), last = S.last.get(t.id), count = unread(t);
    const row = h('button', { type: 'button', class: 'row' + (count ? ' unread' : ''), 'aria-current': String(!!S.conv && S.conv.ticket.contactId === t.contactId && S.conv.line === n.line), onclick: () => open(row.ticket) },
      h('span', { class: 'who' }, face(name), h('span', { class: 'sms', 'aria-hidden': 'true' }, 'SMS')),
      h('span', { class: 'what' },
        h('span', { class: 'top1' }, h('b', { title: pretty(n.phone) }, name), many && h('span', { class: 'via', title: pretty(n.line) }, n.cfg.name || pretty(n.line) || 'Unknown number')),
        h('span', { class: 'last' }, last ? [last.out && h('span', { class: 'sent' }, 'Sent: '), last.text] : '\u00a0'),
        h('span', { class: 'top1 muted' }, h('span', { title: when(last && last.at || time(t)) }, `${shortTime(new Date(last && last.at || time(t)))} · #${t.ticketNumber} ${t.status} · ${person(t.assignee) || 'Unassigned'}`), count ? h('span', { class: 'fresh', 'aria-label': 'Unread texts' }, count) : null)));
    row.ticket = t;
    return row;
  });
  if (!rows.length) rows.push(h('p', { class: 'empty' }, S.tickets.length ? 'No conversations match.' : 'No texts yet.'));
  if (S.listing) rows.push(...ghostRows(3));
  else if (S.more) rows.push(h('button', { type: 'button', class: 'row link', onclick: () => { S.auto = 0; moreList(); } }, 'Show more'));
  // Rows that did not change stay where they are, so nothing flickers and the keyboard focus is kept.
  const old = [...box.children], look = r => r.className + r.getAttribute('aria-current') + r.textContent;
  if (old.length !== rows.length || rows.some((r, i) => look(r) !== look(old[i]) || (r.ticket || {}).id !== (old[i].ticket || {}).id)) {
    const at = box.scrollTop, focus = old.indexOf(document.activeElement), held = focus >= 0 && old[focus].ticket;
    box.replaceChildren(...rows);
    box.scrollTop = at;
    const again = held && rows.find(r => r.ticket && r.ticket.id === held.id); if (again) again.focus({ preventScroll: true });
  } else rows.forEach((r, i) => { old[i].ticket = r.ticket; });
  lasts(box);
  // Fill the screen by itself, but stop after a few tries when a search finds little.
  if (S.more && !S.listing && box.clientHeight && box.scrollHeight <= box.clientHeight + 40 && S.auto < 4) { S.auto++; moreList(); }
}

// ---------- unread texts and the last text of each conversation
const shortTime = d => { const now = new Date(); return d.toDateString() === now.toDateString() ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric', ...(d.getFullYear() !== now.getFullYear() && { year: 'numeric' }) }); };
const seenAt = t => { const n = numbers(t); return Math.max(S.seen.since, S.seen.at[`${n.phone}_${n.line}`] || 0); };
const version = t => `${t.threadCount || ''}|${t.customerResponseTime || ''}`;
// '' when everything was read, else how many ('•' until they are counted). Each agent has their own.
function unread(t) {
  if (!t.customerResponseTime || new Date(t.customerResponseTime) <= seenAt(t)) return '';
  const last = S.last.get(t.id);
  if (!last || !last.came) return '•';
  const n = last.came.filter(d => d > seenAt(t)).length;
  return n > 9 ? '9+' : n ? String(n) : '';
}
const waiting = t => { const last = S.last.get(t.id); return last && last.of === version(t) && last.text ? !last.out : t.lastThread ? t.lastThread.direction === 'in' : !!unread(t); };
// Reads the last text of the rows on screen only, and again only after something changed.
let reading = 0;
function lasts(box) {
  const todo = [...box.children].filter(r => r.ticket && r.offsetTop < box.scrollTop + box.clientHeight + 150 && r.offsetTop + r.offsetHeight > box.scrollTop - 150).map(r => r.ticket).filter(t => { const l = S.last.get(t.id); return !l || l.of !== version(t); });
  const next = async () => {
    for (let t; (t = todo.shift());) {
      const of = version(t), old = S.last.get(t.id) || {};
      if (old.busy === of) continue;
      S.last.set(t.id, { ...old, text: old.text || '', busy: of });
      let got = { text: old.text || '', came: old.came || [], out: old.out, at: old.at };
      try {
        const fresh = t.customerResponseTime && new Date(t.customerResponseTime) > seenAt(t);
        const list = fresh ? ((await SDK.desk(`/tickets/${t.id}/conversations`, { from: 1, limit: 10 })).data || []).filter(c => c.type === 'thread') : [await SDK.desk(`/tickets/${t.id}/latestThread`)];
        if (list[0]) got = { text: (list[0].direction === 'out' ? SDK.signed(asText(list[0].summary || list[0].content || '')).text : asText(list[0].summary || list[0].content || '')).replace(/\s+/g, ' '), out: list[0].direction === 'out', at: list[0].createdTime, came: list.filter(c => c.direction === 'in').map(c => +new Date(c.createdTime)) };
      } catch (e) { console.error(e); }
      S.last.set(t.id, { ...got, of });
      drawList();
    }
  };
  while (reading < 3 && todo.length) { reading++; next().finally(() => { reading--; }); }
}
// The open conversation counts as read while the agent has the page in front.
async function markSeen(conv) {
  if (!conv || document.hidden || !S.me.id) return;
  const key = `${conv.phone}_${conv.line}`, came = conv.items.filter(c => c.direction === 'in').map(c => +new Date(c.createdTime)), newest = Math.max(0, +new Date(conv.ticket.customerResponseTime || 0), ...came);
  if (newest <= Math.max(S.seen.since, S.seen.at[key] || 0)) return;
  S.seen.at[key] = newest;
  if (INBOX) drawList();
  await saveSeen();
}
async function saveSeen() {
  // The same agent may have another tab open, so keep the latest of both.
  const there = await SDK.read('rd_' + S.me.id), at = { ...S.seen.at };
  for (const [k, v] of Object.entries((there && there.at) || {})) at[k] = Math.max(v, at[k] || 0);
  let since = Math.max(S.seen.since, (there && there.since) || 0);
  if (!there || !there.since) since = S.seen.since;
  // Only the newest 90 are kept one by one: that is what fits in one Desk record. Anything older counts as read.
  const all = Object.entries(at).filter(([, v]) => v > since).sort((a, b) => b[1] - a[1]);
  if (all.length > 90) since = all[90][1];
  S.seen = { since, at: Object.fromEntries(all.slice(0, 90)) };
  await SDK.save('rd_' + S.me.id, 'rd', S.seen);
}

// ---------- one conversation
async function open(ticket) {
  const conv = S.conv = { ticket, ...numbers(ticket), items: [], left: [], files: [], consent: {}, who: new Map(), whoId: new Map(), dl: new Map(), nodes: new Map(), pager: { ticket, from: 1, done: false }, tickets: [ticket] };
  app.classList.add('open');
  if (INBOX) drawList();
  drawChat();
  try {
    // The newest texts show at once. The person's other tickets and opt-in follow.
    const rest = Promise.all([related(conv), SDK.read(`op_${conv.line}_${conv.phone}`)]);
    rest.catch(() => {});
    await older(conv, true);
    const [all, consent] = await rest;
    if (S.conv !== conv) return;
    // Older tickets are shown above this one. A newer one gets a link at the top instead.
    conv.past = all.filter(t => new Date(t.createdTime) < new Date(ticket.createdTime));
    conv.left = all.filter(t => new Date(t.createdTime) < new Date(ticket.createdTime));
    conv.newer = all.find(t => new Date(t.createdTime) > new Date(ticket.createdTime));
    conv.tickets = [ticket, ...conv.left];
    conv.consent = (!theirs(conv.cfg) && consent) || {};
    conv.ready = true;
    S.checked = Date.now();
    drawHead(); drawNewer(); drawNote(); drawLog();
    markSeen(conv).catch(e => console.error(e));
    if (conv.items.length < PAGE) await older(conv);
  } catch (e) { console.error(e); if (S.conv === conv) drawLog('Could not load the texts. Refresh the page to try again.'); }
}
// This person's other tickets on the same number, newest first. Also picks up a changed status or owner.
async function related(conv) {
  const { ticket } = conv, all = [];
  if (ticket.contactId) for (let from = 1; ; from += 50) {
    const page = (await SDK.desk(`/contacts/${ticket.contactId}/tickets`, { from, limit: 50, include: 'assignee' })).data || [];
    all.push(...page);
    if (page.length < 50) break;
  }
  const self = all.find(t => t.id === ticket.id);
  if (self) Object.assign(ticket, { status: self.status, statusType: self.statusType, assignee: self.assignee, assigneeId: self.assigneeId });
  return all.filter(t => t.id !== ticket.id && t.channel === ticket.channel && [conv.line, ''].includes(numbers(t).line)).sort((a, b) => new Date(b.createdTime) - new Date(a.createdTime));
}
// Reads one small page of a ticket, newest texts first. Returned oldest first, as they are shown.
async function threads(conv, pager) {
  const { ticket } = pager;
  const [page] = await Promise.all([SDK.desk(`/tickets/${ticket.id}/conversations`, { from: pager.from, limit: PAGE }).then(r => r.data || []), pager.from === 1 && names(conv, ticket)]);
  pager.from += page.length;
  pager.done = page.length < PAGE;
  const items = page.filter(c => c.type === 'thread').map(c => ({ ...c, ticket })); items.forEach(c => words(conv, c, c.summary));
  return items.reverse().sort((a, b) => new Date(a.createdTime) - new Date(b.createdTime));
}
async function names(conv, ticket) { for (const r of await SDK.rows({ queriableValue: 'by_' + ticket.id, from: 0, limit: 100 })) { if (r.value.name) conv.who.set(r.key.slice(3), r.value.name + (r.value.via ? ' via ' + SDK.app(r.value.via) : '')); if (r.value.dl) conv.dl.set(r.key.slice(3), r.value.dl); if (r.value.id) conv.whoId.set(r.key.slice(3), r.value.id); } }
// The words of a text. If it was sent from the provider's app, the name at the end becomes the sender. An agent's own text from Desk stays as it is.
function words(conv, c, raw) {
  const text = asText(raw || ''); if (c.direction !== 'out' || conv.whoId.has(c.id)) return text;
  const s = SDK.signed(text); if (s.name) conv.who.set(c.id, s.name); return s.text;
}
// The list only carries a summary without line breaks or files. The full text of each one is read after it is on screen, newest first.
async function fill(conv, items) {
  const todo = items.filter(c => !S.texts.has(c.id)).reverse();
  await Promise.all([0, 1, 2, 3].map(async () => {
    for (let c; S.conv === conv && (c = todo.shift());) {
      try { const full = await SDK.desk(`/tickets/${c.ticket.id}/threads/${c.id}`); const was = sender(conv, c); S.texts.set(c.id, { text: words(conv, c, full.content || c.summary), files: await Promise.all((full.attachments || []).map(attachment)) }); if (S.conv === conv && sender(conv, c) !== was) drawLog(); }
      catch (e) { S.texts.set(c.id, { text: words(conv, c, c.summary), files: [], partial: true }); }
      if (S.conv === conv) redraw(conv, c);
    }
  }));
}
// Desk may give several addresses for one file. They are tried in order when the file is shown.
async function attachment(a) {
  const org = await SDK.org(), kind = (/\.(jpe?g|png|gif|webp|bmp)$/i.test(a.name) && 'img') || (/\.(mp4|webm|mov|3gp)$/i.test(a.name) && 'video') || (/\.(mp3|wav|ogg|m4a|amr|aac)$/i.test(a.name) && 'audio') || '';
  const urls = [a.previewurl, a.previewUrl, a.href].filter(Boolean).flatMap(u => SDK.addresses(u, org));
  return { name: a.name || 'File', kind, urls: [...new Set(urls)] };
}
// Shows a picture, sound or video in the bubble. If none of its addresses work, its name is shown instead.
function showFile(f, ticketId) {
  const name = () => h('button', { type: 'button', class: 'file link', title: 'Open the ticket to see this file', onclick: () => goTicket(ticketId) }, '📎 ' + f.name);
  if (!f.kind || !f.urls.length) return name();
  const left = [...f.urls], box = h('span', { class: 'media' });
  const media = f.kind === 'img' ? h('img', { alt: f.name }) : h(f.kind, { controls: true, preload: 'metadata', 'aria-label': f.name });
  // Desk labels some sound files as text, which a player refuses. Then the content is asked for and labelled right.
  let asked = f.kind === 'img' || !f.urls.some(u => /^https:/.test(u));
  const next = async () => {
    if (left.length) { media.src = left.shift(); return; } if (asked) return box.replaceWith(name()); asked = true;
    const blob = await SDK.file(f.urls.at(-1)).catch(e => { console.error(e); }); if (blob) media.src = URL.createObjectURL(new Blob([blob], { type: { mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', aac: 'audio/aac', webm: 'video/webm', mov: 'video/mp4', mp4: 'video/mp4' }[f.name.split('.').pop().toLowerCase()] || '' })); else box.replaceWith(name());
  };
  const log = document.getElementById('log'), stay = () => { if (log && log.isConnected && log.dataset.end === '1') log.scrollTop = log.scrollHeight; };
  media.addEventListener('error', next);
  media.addEventListener('load', stay); media.addEventListener('loadedmetadata', stay);
  box.append(f.kind === 'img' ? h('button', { type: 'button', class: 'zoom', 'aria-label': 'Enlarge ' + f.name, onclick: () => enlarge(media.src, f.name) }, media) : media);
  next();
  return box;
}
function enlarge(src, name, video) {
  const d = h('dialog', { class: 'big', 'aria-label': name, onclick: () => d.close(), onclose: () => d.remove() }, video ? h('video', { src, controls: true, autoplay: true, 'aria-label': name, onclick: e => e.stopPropagation() }) : h('img', { src, alt: name }), h('button', { type: 'button', class: 'tool' }, 'Close'));
  document.body.append(d);
  d.showModal();
}
const earlier = conv => !conv.pager.done || conv.left.length > 0;
async function older(conv, first) {
  if (conv.loading || !earlier(conv)) return;
  conv.loading = true; conv.failed = false;
  drawLog();
  const got = [];
  try {
    while (got.length < PAGE && earlier(conv)) {
      if (conv.pager.done) conv.pager = { ticket: conv.left.shift(), from: 1, done: false };
      got.unshift(...await threads(conv, conv.pager));
      if (S.conv !== conv) return;
      if (first) break;
    }
  } catch (e) { conv.failed = true; if (first) throw e; console.error(e); }
  finally {
    conv.loading = false;
    const known = new Set(conv.items.map(c => c.id));
    conv.items.unshift(...got.filter(c => !known.has(c.id)));
    if (S.conv === conv && !(first && conv.failed)) { if (!conv.failed) conv.started = true; drawLog(); fill(conv, got); }
  }
}
async function refresh() {
  try {
    const conv = S.conv;
    if (!conv || !conv.started) return;
    const known = new Map(conv.items.map(c => [c.id, c])), now = [], pager = { ticket: conv.ticket, from: 1, done: false };
    // Usually one page. More only when many texts came in at once.
    do now.unshift(...await threads(conv, pager)); while (!pager.done && !now.some(c => known.has(c.id)));
    if (S.conv !== conv) return;
    const fresh = now.filter(c => !known.has(c.id) && (!conv.items.length || c.createdTime >= conv.items[0].createdTime || conv.items[0].ticket.id !== c.ticket.id)).filter(c => !(c.direction === 'out' && conv.items.some(x => x.local && !x.trial && /pending/i.test(x.status) && S.texts.get(x.id).text === asText(c.summary || ''))));
    const changed = now.filter(c => known.has(c.id) && known.get(c.id).status !== c.status);
    if (!fresh.length && !changed.length) return;
    changed.forEach(c => { known.get(c.id).status = c.status; });
    conv.items.push(...fresh);
    if (fresh.length) { S.active = Date.now(); S.checked = 0; S.listed = 0; markSeen(conv).catch(e => console.error(e)); } // a new text may have reopened the ticket
    drawLog();
    fill(conv, fresh);
    conv.consent = (!theirs(conv.cfg) && await SDK.read(`op_${conv.line}_${conv.phone}`)) || {};
    if (S.conv === conv) drawNote();
  } catch (e) { console.error(e); }
}
// One small question to Desk: is the newest text still the one we show? Everything else is read only when it is not.
async function peek() {
  try {
    if (INBOX && Date.now() - S.listed > Math.max(15000, pace()) - 500) { S.listed = Date.now(); await loadList(); if (S.listed - (S.read || 0) > 55000) { S.read = S.listed; const now = (await SDK.load()).settings; if (now) { (S.settings.lines || []).forEach(l => { const n = (now.lines || []).find(x => x.number === l.number); if (n) l.manual = n.manual; }); drawAuto(); } } }
    const conv = S.conv;
    if (!conv || !conv.started) return;
    whoTypes(conv).catch(e => console.error(e));
    markSeen(conv).catch(e => console.error(e));
    const top = await SDK.desk(`/tickets/${conv.ticket.id}/latestThread`).catch(() => null);
    const have = top && top.id && conv.items.find(c => c.id === top.id);
    const pending = conv.items.some(c => !c.local && /pending/i.test(c.status || ''));
    if (!top || pending || (top.id && (!have || (top.status && have.status !== top.status)))) await refresh();
    // A closed ticket is where the next text is likely to open a new one, so look there more often.
    if (S.conv === conv && Date.now() - S.checked > (closed(conv.ticket) ? Math.max(15000, pace()) : 60000) - 500) {
      S.checked = Date.now();
      const all = await related(conv);
      if (S.conv !== conv) return;
      conv.newer = all.find(t => new Date(t.createdTime) > new Date(conv.ticket.createdTime));
      drawHead(); drawNewer(); drawLog();
    }
  } catch (e) { console.error(e); }
}
let timer = 0;
async function watch(now) {
  clearTimeout(timer);
  if (now && S.watching) return;
  S.watching = true;
  if (!document.hidden) await peek();
  S.watching = false;
  clearTimeout(timer);
  timer = setTimeout(watch, pace());
}
// Using the screen brings the quick pace back at once.
function awake() { const slow = pace() > 5000; S.active = Date.now(); if (slow) watch(true); }

// ---------- drawing
const goTicket = id => ZOHODESK.invoke('ROUTE_TO', { entity: 'ticket', id });
const busy = text => h('p', { class: 'busy', role: 'status' }, h('span', { class: 'spin', 'aria-hidden': 'true' }), text);
// Grey shapes in the place of texts and rows that are still loading.
const ghosts = () => [['', 58], ['out', 40], ['', 30], ['out', 62], ['', 46]].map(([side, w]) => h('div', { class: 'msg ghost ' + side, style: `width:${w}%`, 'aria-hidden': 'true' }));
const ghostRows = n => Array.from({ length: n }, () => h('div', { class: 'row ghostrow', 'aria-hidden': 'true' }, h('span', { class: 'ghost' }), h('span', { class: 'ghost short' })));
const PICS = { info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8v.1"/>', emoji: '<circle cx="12" cy="12" r="9"/><path d="M8.500 14a4 4 0 007 0M9 9.500v.1M15 9.500v.1"/>', template: '<path d="M6 3h9l4 4v14H6zM9 11h7M9 15h5"/>', clip: '<path d="M19 11l-7.500 7.500a4 4 0 01-6-6L13 5a2.700 2.700 0 014 4l-7.500 7.500a1.300 1.300 0 01-2-2L14 8"/>', camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.500"/>', voice: '<path d="M4 10v4M8 6v12M12 3v18M16 7v10M20 10v4"/>', mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3"/>', send: '<path d="M4 12l16-8-6 16-3-6z"/>', dots: '<path d="M5 12v.1M12 12v.1M19 12v.1" stroke-width="3"/>', warn: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17v.1"/>', copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 00-2-2H6a2 2 0 00-2 2v8a2 2 0 002 2h2"/>', info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.6v.1"/>', sent: '<path d="M5 13l4 4L19 7"/>' };
function pic(name) { const s = document.createElement('span'); s.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PICS[name]}</svg>`; return s.firstChild; }
const sender = (conv, c) => (c.direction === 'out' ? conv.who.get(c.id) || person(c.author).replace(/^(Sent from )(SkySwitch)$/, (all, a, b) => a + SDK.app(b)) || 'Agent' : person(conv.ticket.contact) || pretty(conv.phone));
const initials = name => (/^[+(\d]/.test(name) ? '#' : name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => [...w][0]).join('').toUpperCase());
// Agents' photos from Desk, by ID and by name. Anyone without one keeps the initials.
const photos = new Map();
async function loadPhotos() {
  for (let from = 1; from < 1000; from += 100) {
    const page = (await SDK.desk('/agents', { from, limit: 100 })).data || [];
    for (const a of page) { const u = a.photoURL ? SDK.addresses(a.photoURL) : []; if (u.length) { photos.set(String(a.id), u); photos.set(a.name || person(a), u); } }
    if (page.length < 100) break;
  }
  if (S.conv) drawLog();
}
const photoOf = (conv, c) => (c.direction === 'out' ? photos.get(String(conv.whoId.get(c.id) || '')) || photos.get(sender(conv, c).replace(/ via (ChatServ|ConnectUC)$/, '')) || [] : []);
function face(name, photo = []) {
  const box = h('span', { class: 'face', 'aria-hidden': 'true' }, initials(name));
  const left = [...photo]; if (left.length) { const img = h('img', { alt: '' }); img.addEventListener('load', () => box.replaceChildren(img)); img.addEventListener('error', () => { if (left.length) img.src = left.shift(); }); img.src = left.shift(); }
  return box;
}
const clock = t => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const dayOf = t => { const d = new Date(t), today = new Date(), y = new Date(today - 864e5); return d.toDateString() === today.toDateString() ? 'Today' : d.toDateString() === y.toDateString() ? 'Yesterday' : d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }); };
// Web addresses in a text become links. Everything else stays plain text.
const linked = text => text.split(/(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]'])/).map((part, i) => (i % 2 ? h('a', { href: part, target: '_blank', rel: 'noopener noreferrer' }, part) : part));
function copyText(text, button) {
  const area = h('textarea', { class: 'offscreen', 'aria-hidden': 'true' }); area.value = text;
  (button.closest('dialog') || document.body).append(area); area.select();
  const ok = document.execCommand('copy'); area.remove(); button.focus();
  const say = button.dataset.tip ? t => { button.dataset.tip = t; } : button.classList.contains('tool') ? t => { button.textContent = t; } : null, was = button.dataset.tip || button.textContent;
  if (say) { say(ok ? 'Copied' : 'Could not copy'); setTimeout(() => say(was), 1500); }
  return ok;
}
function details(conv, c) {
  const mine = c.direction === 'out', ours = `${conv.cfg.name ? conv.cfg.name + ' ' : ''}${pretty(conv.line)}`, them = pretty(conv.phone), full = S.texts.get(c.id) || { files: [] };
  const rows = [['From', mine ? `${sender(conv, c)}, ${ours}` : `${sender(conv, c)}${sender(conv, c) === them ? '' : ', ' + them}`], ['To', mine ? them : ours], [mine ? 'Sent' : 'Received', new Date(c.createdTime).toLocaleString([], { dateStyle: 'medium', timeStyle: 'medium' })],
    ['Status', c.error || (c.status === 'TEST' && 'Test only, not sent') || (c.went ? 'Sent, although Desk shows an error' : /fail/i.test(c.status) ? 'Not sent' : /pending/i.test(c.status) ? 'Sending' : mine ? 'Sent' : 'Received')], ['Ticket', `#${c.ticket.ticketNumber}`], full.files.length && ['Files', full.files.map(f => f.name).join(', ')], !c.local && ['Message ID', c.id]].filter(Boolean);
  const d = h('dialog', { class: 'details', 'aria-label': 'Message details', onclose: () => d.remove(), onclick: e => { if (e.target === d) d.close(); } }, h('h2', {}, 'Message details'), h('dl', {}, rows.map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])),
    h('div', { class: 'bar' }, h('button', { type: 'button', class: 'tool', onclick: e => copyText(rows.map(r => r.join(': ')).join('\n'), e.currentTarget) }, 'Copy details'), h('button', { type: 'button', class: 'tool', onclick: () => d.close() }, 'Close')));
  document.body.append(d);
  d.showModal();
}
// Desk only says "failed". Our own log knows more: the reason, or that the text did go out, so that nobody sends it twice.
async function explain(conv, c) {
  try {
    const f = await SDK.failure(c.id, c.createdTime);
    if (f.what === 'wait') { setTimeout(() => explain(conv, c), 15000); return; }
    if (f.what === 'sent') c.went = true;
    else c.error = f.what === 'refused' ? `Not sent. ${f.why}`.trim() : f.what === 'never' ? 'Not sent. Desk did not pass this text on.' : f.what === 'unsure' ? 'Not clear if this was sent. Check before you send it again.' : '';
    if (S.conv === conv) drawLog();
  } catch (e) { console.error(e); }
}
// Texts from the same sender are grouped: the first (c.head) shows the name, the last (c.tail) the time and picture.
function bubble(conv, c) {
  const mine = c.direction === 'out', have = S.texts.get(c.id), full = have || { text: words(conv, c, c.summary), files: [] }, name = sender(conv, c), photo = photoOf(conv, c);
  const failed = /fail/i.test(c.status || '') && !c.went, wait = /pending/i.test(c.status || ''), dl = conv.dl.get(c.id), key = [c.id, c.status, dl, name, photo, !!have, c.head, c.tail, c.error, c.went].join('|'), old = conv.nodes.get(c.id);
  if (failed && !c.local && !c.asked) { c.asked = true; explain(conv, c); }
  if (old && old.key === key) return old.node; // kept, so pictures are not loaded again
  const expect = !have && Number(c.attachmentCount) > 0, text = (full.files.length || expect) && full.text === '(picture)' ? '' : full.text;
  const node = h('div', { class: 'msg' + (mine ? ' out' : '') + (failed ? ' failed' : '') + (c.tail ? ' tail' : '') },
    c.tail ? face(name, photo) : h('span', { class: 'face' }),
    h('div', { class: 'body' }, c.head && h('div', { class: 'by' }, name),
      h('div', { class: 'line' }, h('div', { class: 'bubble', title: when(c.createdTime) }, linked(text), expect && h('span', { class: 'ghost picture' }), full.files.map(f => showFile(f, c.ticket.id))),
        h('div', { class: 'acts' }, text && h('button', { type: 'button', 'aria-label': 'Copy text', 'data-tip': 'Copy text', onclick: e => copyText(text, e.currentTarget) }, pic('copy')), h('button', { type: 'button', 'aria-label': 'Details', 'data-tip': 'Details', onclick: () => details(conv, c) }, pic('info')))),
      (c.tail || failed || wait || c.trial || dl === 'unsure') && h('div', { class: 'meta' }, wait ? h('span', { class: 'sending', role: 'status' }, 'Sending', h('i', {}), h('i', {}), h('i', {})) : clock(c.createdTime), c.status === 'TEST' && h('b', { class: 'trial' }, 'Test only, not sent'), mine && !failed && !wait && c.status !== 'TEST' && (dl === 'unsure' ? h('span', { class: 'unsure', title: 'The phone company has not confirmed that this text arrived.' }, 'Sent, not confirmed') : h('span', { class: 'ok', title: dl === 'yes' ? 'Delivered' : 'Sent' }, dl === 'yes' && 'Delivered ', pic('sent'))),
        failed && h('b', { class: 'bad' }, c.error || 'Not sent'), failed && h('button', { type: 'button', class: 'link', onclick: () => again(conv, c) }, 'Try again'), failed && c.local && h('button', { type: 'button', class: 'link', onclick: () => { conv.items.splice(conv.items.indexOf(c), 1); drawLog(); } }, 'Remove'))));
  conv.nodes.set(c.id, { key, node });
  return node;
}
// One text became complete: swap only its bubble, without moving what the reader is looking at.
function redraw(conv, c) {
  const log = document.getElementById('log'), old = conv.nodes.get(c.id);
  if (!log || !old || !old.node.isConnected) return;
  const end = log.dataset.end === '1', above = old.node.getBoundingClientRect().bottom < log.getBoundingClientRect().top, before = log.scrollHeight, was = old.node;
  const node = bubble(conv, c);
  if (node !== was) was.replaceWith(node);
  if (end) log.scrollTop = log.scrollHeight; else if (above) log.scrollTop += log.scrollHeight - before;
}
function drawLog(message) {
  const conv = S.conv, log = document.getElementById('log');
  if (!log) return;
  if (message) return log.replaceChildren(h('p', { class: 'empty', role: 'status' }, message));
  if (!conv.items.length && (conv.loading || !conv.ready)) return log.replaceChildren(busy('Loading texts…'), ...ghosts());
  const atEnd = log.dataset.end === '1' || log.scrollHeight - log.scrollTop - log.clientHeight < 60, before = log.scrollHeight - log.scrollTop;
  log.dataset.end = atEnd || !log.dataset.seen ? '1' : '';
  const out = [];
  if (conv.loading) out.push(busy('Loading earlier texts…'), ...ghosts().slice(0, 2));
  else if (earlier(conv)) out.push(h('p', { class: 'empty' }, h('button', { type: 'button', class: 'link', onclick: () => older(conv) }, conv.failed ? 'Could not load earlier texts. Try again' : 'Show earlier texts')));
  let last = '', day = '';
  conv.items.forEach((c, i) => {
    c.head = !i || conv.items[i - 1].tail;
    const next = conv.items[i + 1], date = dayOf(c.createdTime);
    c.tail = !next || next.direction !== c.direction || next.ticket.id !== c.ticket.id || sender(conv, next) !== sender(conv, c) || new Date(next.createdTime) - new Date(c.createdTime) > 300000 || dayOf(next.createdTime) !== date;
    if (c.ticket.id !== last) {
      last = c.ticket.id;
      out.push(h('div', { class: 'cut' }, h('span', {}, h('button', { type: 'button', class: 'link', onclick: () => goTicket(c.ticket.id) }, `Ticket #${c.ticket.ticketNumber}`), ` · ${c.ticket.status || ''} · ${person(c.ticket.assignee) || 'Unassigned'}`)));
    }
    if (date !== day) { day = date; out.push(h('div', { class: 'date' }, date)); }
    out.push(bubble(conv, c));
  });
  if (!conv.items.length) out.push(h('p', { class: 'empty' }, 'No texts on this ticket.'));
  log.replaceChildren(...out);
  log.scrollTop = atEnd || !log.dataset.seen ? log.scrollHeight : log.scrollHeight - before;
  log.dataset.seen = '1';
}
function drawHead() {
  const conv = S.conv, t = conv.ticket, cfg = conv.cfg, head = document.getElementById('more');
  drawInfo();
  if (head) head.replaceChildren(h('span', { class: 'muted' }, person(t.assignee) || 'Unassigned'), ...(conv.tickets.length > 1 ? [h('span', { class: 'muted' }, `${conv.tickets.length} tickets`)] : []));
}
// The free space on a wide screen: who this is and what else there is about them.
function drawInfo() {
  const box = document.getElementById('info'), conv = S.conv; if (!box) return;
  box.hidden = !conv; if (!conv) return;
  const t = conv.ticket, name = person(t.contact) || pretty(conv.phone), consent = (conv.consent || {}).state, all = [...(conv.newer ? [conv.newer] : []), ...(conv.past || [])];
  const fact = (label, value) => value ? [h('dt', {}, label), h('dd', {}, value)] : [];
  box.replaceChildren(h('div', { class: 'card' }, face(name), h('b', {}, name), name !== pretty(conv.phone) && h('span', {}, pretty(conv.phone)), t.contactId && h('button', { type: 'button', class: 'link', onclick: () => ZOHODESK.invoke('ROUTE_TO', { entity: 'contact', id: t.contactId }) }, 'Open contact')),
    h('h3', {}, 'Conversation details'), h('dl', {}, fact('Texting with', conv.cfg.name ? `${conv.cfg.name} ${pretty(conv.line)}` : pretty(conv.line)), fact('Ticket', h('button', { type: 'button', class: 'link', onclick: () => goTicket(t.id) }, '#' + t.ticketNumber)), fact('Status', t.status), fact('Owner', person(t.assignee) || 'Unassigned'), fact('Started', when(t.createdTime)), fact('Permission', { in: 'Agreed to texts', out: 'Texted STOP', asked: 'Asked, no answer yet' }[consent] || (!theirs(conv.cfg) && conv.cfg.optIn === 'on' ? 'Not agreed yet' : ''))),
    h('h3', {}, 'Other text tickets'), ...(all.length ? all.map(x => h('button', { type: 'button', class: 'past', onclick: () => open(S.tickets.find(y => y.id === x.id) || { ...x, contact: t.contact }) }, h('b', {}, '#' + x.ticketNumber), ` ${x.status}`, h('span', { class: 'muted' }, shortTime(new Date(x.createdTime))))) : [h('p', { class: 'muted' }, conv.ready ? 'None.' : 'Loading…')]));
}
function toggleInfo() { const wide = matchMedia('(min-width: 1200px)').matches; app.classList.toggle(wide ? 'noinfo' : 'showinfo'); }
// Starts a conversation with someone who may never have texted us.
function newText() {
  const d = h('dialog', { class: 'details', 'aria-label': 'New text', onclose: () => d.remove() }, h('h2', {}, 'New text'));
  d.append(composeForm({ settings: S.settings, templates: S.templates, me: S.me, known: S.tickets.map(t => ({ id: t.contactId, name: person(t.contact), phone: numbers(t).phone })).filter(k => k.phone), oncancel: () => d.close(), onsent: async r => { d.close(); S.listed = 0; loadList().catch(e => console.error(e)); await open(r.ticket); setTimeout(refresh, 1500); } }));
  document.body.append(d); d.showModal();
}
function drawNewer() {
  const bar = document.getElementById('newer'), t = S.conv && S.conv.newer;
  if (!bar) return;
  bar.hidden = !t;
  bar.replaceChildren(...(t ? [h('span', {}, `This person has a newer ticket, #${t.ticketNumber} (${t.status}).`), h('button', { type: 'button', class: 'tool', onclick: () => (INBOX ? open(S.tickets.find(x => x.id === t.id) || { ...t, contact: S.conv.ticket.contact }) : goTicket(t.id)) }, 'Open it')] : []));
}
function drawNote() {
  const conv = S.conv, note = document.getElementById('note'), write = document.getElementById('write');
  if (!note) return;
  if (!conv.ready) { note.hidden = write.hidden = true; return; } // not before we know whether this person allows texts
  const state = conv.consent.state, cfg = conv.cfg, tag = document.getElementById('state');
  const need = !theirs(cfg) && cfg.optIn === 'on' && cfg.receiveOnly !== 'on' && state !== 'in';
  tag.hidden = !(state === 'out' || state === 'in' || need);
  tag.className = 'tag ' + (state === 'out' ? 'bad' : state === 'in' ? 'good' : '');
  tag.textContent = state === 'out' ? 'Opted out' : state === 'in' ? 'Opted in' : state === 'asked' ? 'Waiting for opt-in' : 'Not opted in';
  let text = '', button = null;
  if (!CONNECTED) text = 'Preview version: you can read texts here, but sending is not connected yet.';
  else if (cfg.receiveOnly === 'on') text = 'This number only receives texts. Sending is switched off in the settings.';
  else if (!cfg.number) text = 'This number is not in the extension settings, so you cannot reply here.';
  else if (state === 'out') text = 'This person texted STOP. They must text START before you can text them.';
  else if (need) {
    text = state === 'asked' ? `The agreement message was sent. You can text after they reply ${cfg.optKeyword || 'START'}.` : 'This person has not agreed to texts yet.';
    if (cfg.optAsk) button = h('button', { type: 'button', class: 'tool', onclick: e => { e.target.disabled = true; send(cfg.optAsk); } }, state === 'asked' ? 'Send it again' : 'Send agreement message');
  }
  note.hidden = !text;
  note.replaceChildren(pic('warn'), h('div', {}, h('b', {}, 'Cannot send a message'), h('span', {}, text)), ...(button ? [button] : []));
  write.hidden = !!text;
  if (!text && conv.grow) conv.grow(); // its height can only be measured while it is visible
}
// A trial of pictures and voice notes, only for a provider that cannot send files (ChatServ): everything works on screen, but nothing with a file leaves Desk.
const canMedia = cfg => !!(PROVIDERS[cfg.provider || 'chatserv'] || {}).media;
const mmsTest = cfg => !canMedia(cfg) && (cfg.mmsTest || S.settings.mmsTest) === 'on'; // the second one: settings saved before version 34
function drawChat() {
  const conv = S.conv, t = conv.ticket, old = document.getElementById('text'), draft = old && old.dataset.id === t.id ? old.value : '';
  const cfg = conv.cfg, media = mmsTest(cfg) || (cfg.mms === 'on' && canMedia(cfg));
  const pop = h('div', { class: 'pop', id: 'pop', hidden: true });
  const text = h('textarea', { id: 'text', rows: '1', 'data-id': t.id, 'aria-label': 'Text message', placeholder: `Type your reply to ${person(t.contact) || pretty(conv.phone)}`, oninput: () => { count(); grow(); if (text.value) typing(); }, onkeydown: e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); } } });
  const grow = conv.grow = () => { text.style.height = 'auto'; text.style.height = Math.min(text.scrollHeight + 2, 160) + 'px'; };
  const insert = (v, whole) => { if (whole && /\S$/.test(text.value.slice(0, text.selectionStart))) v = '\n' + v; text.setRangeText(v, text.selectionStart, text.selectionEnd, 'end'); text.focus(); count(); grow(); };
  const show = (...kids) => { pop.replaceChildren(...kids.flat()); pop.hidden = false; const first = pop.querySelector('button'); if (first) first.focus(); };
  const hide = () => { pop.hidden = true; tools.forEach(b => b && b.removeAttribute('aria-expanded')); };
  const first = /[a-z\u00c0-\uffff]/i.test(person(t.contact)) ? person(t.contact).split(' ')[0] : '';
  const words = v => v.replace(first ? /\{name\}/gi : / ?\{name\}/gi, () => first).replace(/\{agent\}/gi, () => S.me.name || '').replace(/\{number\}/gi, () => cfg.name || '');
  const add = get => async () => { hide(); try { const f = await get(); if (f) { conv.files.push(...[].concat(f)); drawFiles(); } } catch (e) { say('Could not use the camera or microphone: ' + e.message); } };
  const pick = h('input', { type: 'file', multiple: true, hidden: true, accept: 'image/*,audio/*,video/*,.pdf,.vcf', onchange: () => { conv.files.push(...pick.files); pick.value = ''; drawFiles(); } });
  const item = (label, onclick) => h('button', { type: 'button', class: 'tpl', onclick }, label);
  const tool = (name, label, onclick) => h('button', { type: 'button', class: 'round', 'aria-label': label, 'data-tip': label, onclick }, pic(name));
  // Opens its list above the box; a second click closes it.
  const list = (name, label, build) => { const b = tool(name, label, () => { const mine = b.getAttribute('aria-expanded') === 'true' && !pop.hidden; hide(); if (!mine) { show(build()); b.setAttribute('aria-expanded', 'true'); } }); return b; };
  const mic = S.settings.dictation === 'on' && window.webkitSpeechRecognition && tool('mic', 'Dictate', e => dictate(e.currentTarget, v => insert(v)));
  const left = [
    list('emoji', 'Emoji', () => [h('div', { class: 'emoji' }, EMOJI.map(x => h('button', { type: 'button', onclick: () => insert(x) }, x)))]),
    list('template', 'Templates', () => (S.templates.length ? S.templates.map(x => h('button', { type: 'button', class: 'tpl', onclick: () => { insert(words(x.text), true); hide(); } }, h('b', {}, x.name), h('span', { class: 'muted' }, x.text))) : [h('p', { class: 'muted' }, 'No templates yet. An admin can add them in the extension settings.')])),
    media && tool('clip', 'Attach a file', () => { hide(); pick.click(); }),
    media && list('camera', 'Camera', () => [item('Take a picture', add(() => Media.photo())), item('Record a video', add(() => Media.record(true)))])];
  const right = [mic, media && tool('voice', 'Voice note', add(() => Media.record(false)))], tools = left.concat(right);
  const chat = h('section', { class: 'chat', id: 'chat' },
    h('header', { class: 'head' }, INBOX && h('button', { type: 'button', class: 'tool back', onclick: () => app.classList.remove('open') }, 'Back'),
      h('span', { class: 'face', 'aria-hidden': 'true' }, initials(person(t.contact) || '#')), h('b', {}, person(t.contact) || pretty(conv.phone)), person(t.contact) && person(t.contact) !== pretty(conv.phone) && h('span', {}, pretty(conv.phone)), h('span', { class: 'tag', id: 'state', hidden: true }),
      h('span', { class: 'muted' }, cfg.name ? `to ${cfg.name} ${pretty(conv.line)}` : ''),
      INBOX && h('button', { type: 'button', class: 'link', onclick: () => goTicket(t.id) }, `Open ticket #${t.ticketNumber}`),
      h('span', { id: 'more' }), INBOX && h('button', { type: 'button', class: 'round plain', 'aria-label': 'Show or hide details', onclick: toggleInfo }, pic('info')), h('button', { type: 'button', class: 'round plain' + (INBOX ? ' next' : ''), 'aria-label': 'More actions', onclick: e => actions(conv, e.currentTarget) }, pic('dots'))),
    h('div', { class: 'note', id: 'newer', role: 'status', hidden: true }),
    h('div', { class: 'log', id: 'log', 'aria-live': 'polite', onscroll: e => { const l = e.target; l.dataset.end = l.scrollHeight - l.scrollTop - l.clientHeight < 60 ? '1' : ''; if (l.scrollTop < 160 && conv.ready && !conv.failed) older(conv); } }),
    h('div', { class: 'typing', id: 'typing', role: 'status', hidden: true }),
    h('div', { class: 'blocked', id: 'note', role: 'status', hidden: true }),
    h('form', { class: 'write', id: 'write', hidden: true, onsubmit: e => { e.preventDefault(); submit(); }, onkeydown: e => { if (e.key === 'Escape' && !pop.hidden) { hide(); text.focus(); } } }, pop, mmsTest(cfg) && h('p', { class: 'trial' }, 'MMS test mode: texts with a file stay on this screen and are not sent.'), h('div', { class: 'files', id: 'files' }), pick,
      h('div', { class: 'typebox' }, left, text, right, h('button', { class: 'send', id: 'send', type: 'submit' }, pic('send'), 'Send')),
      h('div', { class: 'count', id: 'count', role: 'status' })));
  document.getElementById('chat').replaceWith(chat);
  // Stay at the newest text when the typing box or a notice takes some of the height.
  const log = chat.querySelector('#log');
  new ResizeObserver(() => { if (log.dataset.end === '1') log.scrollTop = log.scrollHeight; }).observe(log);
  text.value = draft; grow(); count();
  drawFiles();
  drawHead(); drawNewer();
  drawNote(); // first, because it changes the height of the log
  drawLog();
}
// What will be sent: pictures, sound and video show as they are, other files by name.
const shown = new WeakMap(), urlOf = f => { if (!shown.has(f)) shown.set(f, URL.createObjectURL(f)); return shown.get(f); };
function drawFiles() {
  const box = document.getElementById('files'), files = S.conv.files, kb = f => `${Math.max(1, Math.round(f.size / 1024))} KB`;
  box.replaceChildren(...files.map((f, i) => {
    const k = Media.kind(f), url = k && urlOf(f), plain = () => h('span', { class: 'fname' }, h('b', {}, f.name), h('span', { class: 'muted' }, kb(f)));
    const view = k === 'audio' ? h('audio', { src: url, controls: true, preload: 'metadata', 'aria-label': f.name })
      : k ? h('button', { type: 'button', class: 'thumb', title: `${f.name}, ${kb(f)}`, 'aria-label': 'Enlarge ' + f.name, onclick: () => enlarge(url, f.name, k === 'video') }, k === 'video' ? [h('video', { src: url, muted: true, preload: 'metadata' }), h('span', { class: 'play', 'aria-hidden': 'true' }, '▶')] : h('img', { src: url, alt: '' })) : plain();
    const tile = h('div', { class: 'tile ' + (k || 'other') }, view, h('button', { type: 'button', class: 'drop', 'aria-label': 'Remove ' + f.name, onclick: () => { files.splice(files.indexOf(f), 1); if (shown.has(f)) { URL.revokeObjectURL(shown.get(f)); shown.delete(f); } drawFiles(); } }, '✕'));
    // Some pictures, such as HEIC from an iPhone, cannot be shown by the browser.
    if (k === 'img') view.firstChild.addEventListener('error', () => { view.replaceWith(plain()); tile.className = 'tile other'; });
    return tile;
  }));
}
const say = (text, bad = true) => { const c = document.getElementById('count'); if (c) { c.textContent = text; c.className = 'count' + (bad ? ' bad' : ''); } };
function count() {
  const v = document.getElementById('text').value;
  // Plain texts hold 160 characters, or 153 each when split; emojis and special letters cut that to 70 and 67.
  const plain = /^[\x20-\x7E\n£¥èéùìòÇØøÅåÆæßÉÄÖÑÜ§¿äöñüà€]*$/.test(v), [one, many] = plain ? [160, 153] : [70, 67];
  say(`Characters: ${v.length}   Texts: ${!v ? 0 : v.length <= one ? 1 : Math.ceil(v.length / many)}${plain ? '' : '   (emoji or special letters: 70 per text)'}`, false);
}
// What an agent often does next, without leaving the conversation.
function actions(conv, button) {
  const old = document.getElementById('actions'); if (old) return old.remove();
  const t = conv.ticket, box = h('div', { class: 'pop actions', id: 'actions' }), done = () => box.remove();
  const patch = async (body, what) => { done(); try { await SDK.desk('/tickets/' + t.id, {}, 'PATCH', body); await related(conv); drawHead(); drawLog(); if (INBOX) loadList().catch(e => console.error(e)); } catch (e) { console.error(e); tell(`${what} Desk said: ${String((e && e.message) || 'no reason given').slice(0, 160)}`); } };
  box.append(
    ...(t.assigneeId === S.me.id ? [] : [h('button', { type: 'button', class: 'tpl', onclick: () => patch({ assigneeId: S.me.id }, 'Could not assign the ticket.') }, 'Assign to me')]),
    closed(t) ? h('button', { type: 'button', class: 'tpl', onclick: () => patch({ status: 'Open' }, 'Could not reopen the ticket.') }, 'Reopen ticket') : h('button', { type: 'button', class: 'tpl', onclick: () => patch({ status: 'Closed' }, 'Could not close the ticket.') }, 'Close ticket'),
    CONNECTED && conv.cfg.number && conv.cfg.receiveOnly !== 'on' ? h('button', { type: 'button', class: 'tpl', onclick: () => { done(); autoDialog(conv.line); } }, manualOn(conv.cfg) ? 'Turn off automatic reply' : 'Turn on automatic reply') : '',
    h('button', { type: 'button', class: 'tpl', onclick: () => { const ok = copyText(conv.items.map(c => `[${new Date(c.createdTime).toLocaleString()}] ${sender(conv, c)}: ${(S.texts.get(c.id) || {}).text || words(conv, c, c.summary)}`).join('\n'), button); done(); tell(!ok ? 'Could not copy the conversation.' : earlier(conv) ? 'Copied the texts loaded so far. Scroll up first to include older ones.' : 'Conversation copied.'); } }, 'Copy conversation'));
  button.after(box);
  box.querySelector('button').focus();
  const away = e => { if (!box.contains(e.target) && !button.contains(e.target)) { done(); document.removeEventListener('pointerdown', away); } };
  document.addEventListener('pointerdown', away);
  box.addEventListener('keydown', e => { if (e.key === 'Escape') { done(); button.focus(); } });
}
// ---------- automatic reply by hand
const senders = () => (S.settings.lines || []).filter(l => l.receiveOnly !== 'on');
const until = l => (l.manual.until ? 'until ' + new Date(l.manual.until.replace(' ', 'T') + 'Z').toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'until someone turns it off');
// Always changes the newest saved settings, so nobody else's change is lost.
async function setManual(number, manual) {
  const all = await SDK.load(), now = all.settings, l = now && (now.lines || []).find(x => x.number === number);
  if (!l) throw new Error('This number is no longer in the settings.');
  l.manual = manual;
  await (all.old ? SDK.save('settings', 'settings', now) : SDK.save('line_' + l.id, 'settings', l));
  const mine = (S.settings.lines || []).find(x => x.number === number); if (mine) mine.manual = manual;
  drawAuto();
}
function drawAuto() {
  const box = document.getElementById('auto'); if (!box) return;
  const list = senders(); box.hidden = !list.length || !CONNECTED;
  const on = list.filter(manualOn), scheduled = list.some(l => l.autoMode && l.autoMode !== 'off');
  const text = on.length === 1 ? (list.length > 1 ? on[0].name + ' ' : '') + until(on[0]) : on.length ? `On for ${on.length} numbers` : scheduled ? 'By schedule' : 'Off';
  const toggle = h('input', { type: 'checkbox', role: 'switch', id: 'autoswitch', checked: on.length > 0, onclick: e => { e.preventDefault(); autoDialog(on.length === 1 ? on[0].number : list[0].number); } });
  box.replaceChildren(h('label', { for: 'autoswitch' }, h('b', {}, 'Automatic reply'), h('span', { class: 'muted' }, text)), toggle);
}
function autoDialog(number) {
  const list = senders(), pickLine = h('select', { id: 'aLine', onchange: () => body() }, list.map(l => h('option', { value: l.number }, `${l.name} ${pretty(l.number)}`))), main = h('div', {}), foot = h('p', { class: 'bad', role: 'status' });
  pickLine.value = number;
  const d = h('dialog', { class: 'details', 'aria-label': 'Automatic reply', onclose: () => d.remove() }, h('h2', {}, 'Automatic reply'), list.length > 1 && h('div', { class: 'ask' }, h('label', { for: 'aLine' }, 'Phone number'), pickLine), main, foot);
  const run = async (button, manual, done) => { button.disabled = true; foot.textContent = ''; try { await setManual(pickLine.value, manual); d.close(); tell(done); } catch (e) { console.error(e); foot.textContent = 'Could not save. ' + String((e && e.message) || '').slice(0, 160); button.disabled = false; } };
  const cancel = () => h('button', { type: 'button', class: 'tool', onclick: () => d.close() }, 'Cancel');
  function body() {
    const l = list.find(x => x.number === pickLine.value);
    if (manualOn(l)) {
      main.replaceChildren(h('p', {}, `It is on ${until(l)}.`), h('p', { class: 'quote' }, l.manual.text), h('div', { class: 'bar' }, h('button', { type: 'button', class: 'send', onclick: e => run(e.currentTarget, { on: 'off', until: '', text: l.manual.text }, l.autoMode && l.autoMode !== 'off' ? 'Turned off. The schedule from the settings continues.' : 'Automatic reply is off.') }, 'Turn off'), cancel()));
      return;
    }
    const choose = h('select', { id: 'aTpl', onchange: () => { const t = S.templates.find(x => x.id === choose.value); if (t) text.value = t.text; else text.focus(); } }, h('option', { value: '' }, 'Write my own message'), S.templates.map(t => h('option', { value: t.id }, t.name)));
    const text = h('textarea', { id: 'aText', rows: '4', maxlength: '600', oninput: () => { choose.value = ''; } }); text.value = (l.manual && l.manual.text) || l.autoText || '';
    const day = (add, hour) => { const x = new Date(); x.setDate(x.getDate() + add); x.setHours(hour, 0, 0, 0); return x; };
    const time = h('input', { type: 'datetime-local', id: 'aTime', 'aria-label': 'Turn off on' });
    const how = h('select', { id: 'aHow', onchange: () => { time.hidden = how.value !== 'time'; if (!time.hidden && !time.value) time.value = toLocal(toGmt(day(1, 9))); } }, [['', 'Until someone turns it off'], ['1', 'For 1 hour'], ['2', 'For 2 hours'], ['4', 'For 4 hours'], ['morning', 'Until 9:00 AM tomorrow'], ['time', 'Until a date and time…']].map(([v, n]) => h('option', { value: v }, n)));
    time.hidden = true;
    main.replaceChildren(h('div', { class: 'ask' }, h('label', { for: 'aTpl' }, 'Template'), choose), h('div', { class: 'ask' }, h('label', { for: 'aText' }, 'Message'), text, places(text), h('p', { class: 'muted' }, '{name} becomes the customer\'s first name, {number} the name of this phone number and {agent} "our team".')),
      h('div', { class: 'ask' }, h('label', { for: 'aHow' }, 'How long'), how, time), h('p', { class: 'muted' }, `Each person gets it at most once every ${l.autoGapHours || 12} hours.`),
      h('div', { class: 'bar' }, h('button', { type: 'button', class: 'send', onclick: e => {
        const v = how.value, end = v === '' ? '' : v === 'time' ? toGmt(time.value) : v === 'morning' ? toGmt(day(1, 9)) : toGmt(new Date(Date.now() + v * 36e5));
        if (!text.value.trim()) { foot.textContent = 'Write a message or choose a template.'; return; }
        if (v === 'time' && !(new Date(time.value) > new Date())) { foot.textContent = 'Choose a time in the future.'; return; }
        const manual = { on: 'on', until: end, text: text.value.trim(), by: S.me.name };
        run(e.currentTarget, manual, `Automatic reply is on ${until({ manual })}.`);
      } }, 'Turn on'), cancel()));
  }
  body();
  document.body.append(d);
  d.showModal();
}
function tell(text) { const old = document.querySelector('.toast'); if (old) old.remove(); const t = h('div', { class: 'toast', role: 'status' }, text); document.body.append(t); setTimeout(() => t.remove(), 5000); }
function dictate(button, insert) {
  if (S.listen) { S.listen.stop(); return; }
  // Back to the message box, so the agent can go on typing or press Enter. Not when they clicked somewhere else meanwhile.
  const back = () => { const box = document.getElementById('text'), at = document.activeElement; if (box && button.isConnected && (!at || at === button || at === document.body)) box.focus(); };
  Media.allow('microphone').then(() => {
    const r = S.listen = new webkitSpeechRecognition();
    r.continuous = true;
    r.lang = navigator.language;
    r.onresult = e => { for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) insert(e.results[i][0].transcript); };
    r.onerror = e => say('Dictation stopped: ' + e.error);
    r.onend = () => { S.listen = null; button.setAttribute('aria-pressed', 'false'); button.dataset.tip = 'Dictate'; back(); };
    r.start();
    button.setAttribute('aria-pressed', 'true');
    button.dataset.tip = 'Stop dictating';
    back();
  }).catch(e => say('Could not use the microphone: ' + e.message));
}

// ---------- sending
// The text leaves the box and joins the conversation at once. Several in a row are sent one after the other.
function submit() {
  const box = document.getElementById('text'), conv = S.conv, text = box.value.trim(), files = conv.files;
  if (!text && !files.length) return;
  box.value = ''; conv.files = [];
  drawFiles(); count(); if (conv.grow) conv.grow();
  // One file for each text: that is all the provider takes. The words go with the first one.
  if (files.length > 1 && canMedia(conv.cfg)) files.forEach((f, i) => send(i ? '' : text, [f])); else send(text, files);
  box.focus();
}
function send(text, files = [], conv = S.conv) {
  const c = { id: 'local' + Date.now() + Math.random().toString(36).slice(2, 6), local: true, type: 'thread', direction: 'out', status: 'PENDING', createdTime: new Date().toISOString(), ticket: conv.ticket, files };
  // The file shows from this computer until Desk has its own copy.
  S.texts.set(c.id, { text: text || '(picture)', files: files.map(f => ({ name: f.name, kind: /^image/.test(f.type) ? 'img' : /^video/.test(f.type) ? 'video' : /^audio/.test(f.type) ? 'audio' : '', urls: [URL.createObjectURL(f)] })) });
  if (files.length && mmsTest(conv.cfg)) { c.trial = true; setTimeout(() => { c.status = 'TEST'; if (S.conv === conv) drawLog(); }, 1500); }
  conv.who.set(c.id, S.me.name); conv.whoId.set(c.id, S.me.id);
  conv.items.push(c);
  S.active = Date.now();
  if (S.conv === conv) { const log = document.getElementById('log'); drawLog(); if (log) { log.scrollTop = log.scrollHeight; log.dataset.end = '1'; } }
  if (c.trial) return;
  return (conv.queue = (conv.queue || Promise.resolve()).then(() => deliver(conv, c, text, files)));
}
function again(conv, c) {
  const { text } = S.texts.get(c.id) || { text: '' };
  if (c.local) conv.items.splice(conv.items.indexOf(c), 1);
  send(text, c.files || [], conv);
}
async function deliver(conv, c, text, files) {
  const t = conv.ticket;
  let made;
  try {
    if (files.length && canMedia(conv.cfg)) { files = [await Files.put(files[0], t.id)]; Files.clear(files[0], t.id); }
    const own = CONNECTED && await SDK.send(t.id, text, S.me, files.length ? files[0].name : '');
    if (own) {
      c.status = 'SUCCESS'; S.listed = 0;
      if (own.added === false) { tell('The text was sent, but Desk did not add it to the ticket.'); if (S.conv === conv) drawLog(); return; }
      if (own.id) {
        S.texts.set(own.id, S.texts.get(c.id)); conv.who.set(own.id, S.me.name); conv.whoId.set(own.id, S.me.id);
        conv.items = conv.items.filter(x => x === c || x.id !== own.id); conv.nodes.delete(c.id); Object.assign(c, { id: own.id, local: false, attachmentCount: files.length });
      } else conv.items = conv.items.filter(x => x !== c); // Desk shows it with the next refresh
      if (S.conv === conv) drawLog();
      setTimeout(refresh, 1500); return;
    }
    // The function does not know our own way of sending yet, so this goes out as a reply in Desk.
    const attachmentIds = [];
    for (const file of files) attachmentIds.push((await SDK.desk('/uploads', {}, 'POST', {}, [{ key: 'file', file }])).id);
    const live = await SDK.desk('/tickets/' + t.id);
    const body = { channel: live.channelCode, contentType: 'plainText', content: text || (files.length ? '(picture)' : '') };
    if (attachmentIds.length) Object.assign(body, { attachmentIds, hasAttach: true });
    // Desk names whoever set up the connection as the sender (impersonatedUserId only gives an internal server error on this channel, tried 31 Dec 2026), so leave the real name for the Reply function to give ChatServ.
    conv.said = [...(conv.said || []), text || (files.length ? '(picture)' : '')].slice(-5);
    while (conv.said.length > 1 && JSON.stringify(conv.said).length > SDK.LIMIT - 300) conv.said.shift();
    await SDK.save(`wh_${conv.line}_${conv.phone}`, 'who', { name: S.me.name, texts: conv.said, at: Date.now() }).catch(e => console.error(e));
    made = await SDK.desk(`/tickets/${t.id}/sendReply`, {}, 'POST', body);
    if (!made.id) throw new Error('no message ID');
    // From here on it is the real message. If a refresh was faster, keep only one of the two.
    S.texts.set(made.id, S.texts.get(c.id)); conv.who.set(made.id, S.me.name); conv.whoId.set(made.id, S.me.id);
    conv.items = conv.items.filter(x => x === c || x.id !== made.id);
    conv.nodes.delete(c.id);
    Object.assign(c, { id: made.id, local: false, attachmentCount: files.length });
    // The file keeps showing from this computer. After a refresh it comes from Desk.
    if (S.conv === conv) drawLog();
    S.listed = 0; // shows the new text in the list
    const after = [SDK.save('by_' + made.id, 'by_' + t.id, { name: S.me.name, id: S.me.id })];
    const owner = live.assigneeId || S.me.id;
    if (owner) after.push(SDK.desk('/tickets/' + t.id, {}, 'PATCH', { assigneeId: owner }));
    await Promise.allSettled(after);
    setTimeout(refresh, 1500);
  } catch (e) {
    console.error(e);
    if (!made || !made.id) { const m = String((e && e.message) || 'Check your connection.').slice(0, 160); c.status = 'FAILED'; c.error = /not clear/.test(m) ? m : 'Not sent. ' + m; if (S.conv === conv) drawLog(); }
  }
}

// ---------- another agent is typing
// Costs one extra small question to Desk each time we look, so it can be switched off in the settings.
const typingOn = () => S.settings.typing !== 'off';
function typing() {
  if (!typingOn() || Date.now() - (S.told || 0) < 8000) return;
  S.told = Date.now();
  SDK.save(`ty_${S.conv.line}_${S.conv.phone}`, 'ty', { name: S.me.name, id: S.me.id, at: Date.now() }).catch(e => console.error(e));
}
async function whoTypes(conv) {
  const row = typingOn() && pace() === 5000 ? await SDK.read(`ty_${conv.line}_${conv.phone}`) : null, bar = document.getElementById('typing');
  if (S.conv !== conv || !bar) return;
  const other = row && row.id !== S.me.id && Math.abs(Date.now() - row.at) < 15000;
  bar.hidden = !other;
  if (other) bar.replaceChildren(h('span', { class: 'sending' }, `${row.name} is typing`, h('i', {}), h('i', {}), h('i', {})));
}

// ---------- start
const fail = e => { console.error(e); app.replaceChildren(h('p', { class: 'empty', role: 'status' }, 'Could not load the texts. Refresh the page to try again.')); };
const frame = () => h('section', { class: 'chat', id: 'chat' }, INBOX ? h('p', { class: 'empty' }, 'Choose a conversation.') : h('div', { class: 'log' }, busy('Loading texts…'), ...ghosts()));
// On an email or phone ticket there is no text conversation yet, so offer to start one.
async function otherTicket(ticket) {
  const contact = ticket.contactId ? await SDK.desk('/contacts/' + ticket.contactId) : { phone: ticket.phone };
  const done = r => { app.querySelector('.after').replaceChildren(h('button', { type: 'button', class: 'link', onclick: () => goTicket(r.ticket.id) }, `Open the text conversation, ticket #${r.ticket.ticketNumber}`)); };
  app.replaceChildren(h('div', { class: 'panel' }, h('h3', {}, 'Send a text to ' + (nameOf(contact) || 'this contact')), h('p', { class: 'muted' }, 'Texts have their own ticket. This one stays as it is.'), textContact({ settings: S.settings, templates: S.templates, me: S.me, contact, onsent: done }), h('p', { class: 'after' })));
}
async function start() {
  const [{ settings, templates }, { user }] = await Promise.all([SDK.load(), ZOHODESK.get('user')]);
  S.settings = settings || {};
  S.templates = templates;
  S.me = { id: user.id, name: user.fullName || person(user) };
  const seen = await SDK.read('rd_' + S.me.id);
  if (seen && seen.since) S.seen = { since: seen.since, at: seen.at || {} };
  else SDK.save('rd_' + S.me.id, 'rd', S.seen).catch(e => console.error(e)); // texts from before the first visit count as read
  const chat = frame();
  loadPhotos().catch(e => console.error('photos', e)); // the chat does not wait for them
  if (INBOX) {
    let why = '';
    S.settings.channelName = (await SDK.channel().catch(e => { console.error(e); why = SDK.refused(e); return ''; })) || S.settings.channelName;
    if (why || !S.settings.channelName) return app.replaceChildren(h('p', { class: 'empty' }, why || 'An admin must choose the channel in the extension settings, under General.'));
    app.replaceChildren(h('aside', { class: 'side' }, h('div', { class: 'top' },
      CONNECTED && canSend(S.settings).length > 0 && h('button', { type: 'button', class: 'send new', onclick: newText }, 'New text'),
      h('input', { type: 'search', 'aria-label': 'Search', placeholder: 'Name, phone or ticket number', oninput: e => { S.find = e.target.value.trim(); S.auto = 0; drawList(); } }),
      (S.settings.lines || []).length > 1 && h('select', { 'aria-label': 'Phone number', onchange: e => { S.line = e.target.value; S.auto = 0; drawList(); } }, h('option', { value: '' }, 'All numbers'), S.settings.lines.map(l => h('option', { value: l.number }, `${l.name} ${pretty(l.number)}`))),
      h('select', { 'aria-label': 'Show', onchange: e => { S.filter = e.target.value; S.auto = 0; drawList(); } }, [['all', 'All conversations'], ['unread', 'Unread'], ['wait', 'Waiting for our reply'], ['open', 'Open'], ['mine', 'Assigned to me'], ['none', 'Unassigned']].map(([v, n]) => h('option', { value: v }, n)))),
      h('div', { class: 'auto', id: 'auto', hidden: true }), h('div', { class: 'list', id: 'list', onscroll: e => { const l = e.target; lasts(l); if (S.more && !S.listing && l.scrollHeight - l.scrollTop - l.clientHeight < 200) moreList(); } }, ...ghostRows(6))), chat, h('aside', { class: 'info', id: 'info', 'aria-label': 'Details', hidden: true }));
    drawAuto();
    await loadList();
  } else {
    app.replaceChildren(chat);
    app.classList.add('open');
    const { ticket } = await ZOHODESK.get('ticket');
    const full = await SDK.desk('/tickets/' + ticket.id, { include: 'contacts,assignee' });
    if (!/^sms_/.test((full.source && full.source.extId) || '')) return otherTicket(full);
    await open(full);
  }
  for (const e of ['pointerdown', 'keydown', 'focusin']) document.addEventListener(e, awake);
  document.addEventListener('pointerdown', e => { S.pressed = !!e.target.closest('#list'); }, true);
  for (const e of ['pointerup', 'pointercancel']) window.addEventListener(e, () => setTimeout(() => { S.pressed = false; if (S.redraw) { S.redraw = false; drawList(); } }, 0), true);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { S.active = Date.now(); watch(true); } });
  S.listed = Date.now();
  timer = setTimeout(watch, pace());
}
app.replaceChildren(...(INBOX ? [h('aside', { class: 'side' }, h('div', { class: 'list' }, busy('Loading conversations…'), ...ghostRows(6)))] : []), frame());
if (!INBOX) app.classList.add('open');
ZOHODESK.extension.onload().then(start).catch(fail);
