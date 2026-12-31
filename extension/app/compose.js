// Starting a new text to any contact or number. Used by the Text Inbox, the ticket page and the contact page.
// Sending itself goes through Desk's reply on our channel, so the Reply function checks every rule again.
const canSend = settings => (settings.lines || []).filter(l => l.number && l.receiveOnly !== 'on');
const fullPhone = v => { const d = digits(v); return /^1\d{10}$/.test(d) || (/^\s*\+/.test(v) && d.length > 7 && d.length < 16) ? d : ''; };
// A contact without a name is saved under its number. That is not a name to greet or show.
const nameOf = c => { const n = [c.firstName, c.lastName].filter(Boolean).join(' '); return /^\+?[\d\s().-]+$/.test(n) ? '' : n; };
const pause = ms => new Promise(r => setTimeout(r, ms));

// May we text this person from this number? The answer decides what the form shows.
async function mayText(settings, cfg, phone) {
  const only = String(settings.testNumbers || '').replace(/[^\d,]/g, '').split(',').filter(Boolean);
  if (only.length && !only.includes(phone)) return { stop: 'Test mode is on and this number is not on the test list.' };
  if (theirs(cfg)) return {};
  const row = (await SDK.rows({ key: `op_${cfg.number}_${phone}` }))[0], state = (row && row.value.state) || 'none';
  if (state === 'out') return { stop: 'This person texted STOP. They must text START before you can text them.' };
  if (cfg.optIn === 'on' && state !== 'in') return cfg.optAsk ? { ask: cfg.optAsk } : { stop: 'This person has not agreed to texts, and no agreement message is set.' };
  return {};
}
// The ticket this conversation is on now, by the same rules as an incoming text. Makes one when needed.
async function ticketFor(cfg, phone, name, contactId) {
  const key = `st_${cfg.number}_${phone}`, state = (await SDK.read(key)) || {};
  let ticket = null, count = Number(state.count) || 0;
  if (state.ticketId) {
    try { ticket = await SDK.desk('/tickets/' + state.ticketId, { include: 'contacts,assignee' }); } catch (e) { if (!/not.?found|not available|no longer|does not exist|invalid/i.test(String(e.message))) throw e; }
    if (ticket && (!ticket.id || String(ticket.isTrashed) === 'true')) ticket = null;
    if (ticket && ticket.statusType === 'Closed') {
      const rule = cfg.ticketRule || 'new';
      if (rule === 'new' || (rule === 'duration' && !(Date.now() - new Date(ticket.closedTime) < (Number(cfg.reopenHours) || 24) * 36e5))) ticket = null;
    }
  }
  if (ticket) return ticket;
  count++;
  const shown = name || '+' + phone;
  const extId = `sms_${phone}_${cfg.number}_${count}`;
  const made = await SDK.desk('/channels/{{installationId}}/import', { isExtIdMapNeeded: true }, 'POST', { data: { tickets: [{ extId, subject: ('Text with ' + shown).slice(0, 200), phone: '+' + phone, actor: { extId: phone, name: shown, phone: '+' + phone } }], threads: [] } });
  // Desk does not always answer with the new ticket's ID. Its list has it a moment later.
  let id = made.tickets && made.tickets[0] && made.tickets[0].id;
  for (let i = 0; i < 6 && !id; i++) {
    if (i) await pause(1000);
    const same = ((await SDK.desk('/tickets', { from: 1, limit: 25, sortBy: '-createdTime' })).data || []).find(t => t.source && t.source.extId === extId);
    if (same) id = same.id;
  }
  if (!id) throw new Error('Desk did not make the ticket.');
  await SDK.save(key, 'state', { count, ticketId: String(id) });
  ticket = await SDK.desk('/tickets/' + id);
  if (contactId && String(ticket.contactId) !== String(contactId)) await SDK.desk('/tickets/' + id, {}, 'PATCH', { contactId }).catch(e => console.error('contact', e));
  if (cfg.departmentId && String(ticket.departmentId) !== String(cfg.departmentId)) await SDK.desk(`/tickets/${id}/move`, {}, 'POST', { departmentId: cfg.departmentId }).catch(e => console.error('move', e));
  return SDK.desk('/tickets/' + id, { include: 'contacts,assignee' });
}
async function sendNew({ cfg, me, phone, name, contactId, text, wait }) {
  const ticket = await ticketFor(cfg, phone, name, contactId);
  if (CONNECTED && await SDK.send(ticket.id, text, me)) { if (!ticket.assigneeId) Object.assign(ticket, { assigneeId: me.id, assignee: { id: me.id, name: me.name } }); return { ticket }; }
  await SDK.save(`wh_${cfg.number}_${phone}`, 'who', { name: me.name, texts: [text], at: Date.now() }).catch(e => console.error(e));
  const made = await SDK.desk(`/tickets/${ticket.id}/sendReply`, {}, 'POST', { channel: ticket.channelCode, contentType: 'plainText', content: text });
  if (!made.id) throw new Error('no message ID');
  const after = Promise.allSettled([SDK.save('by_' + made.id, 'by_' + ticket.id, { name: me.name, id: me.id }), SDK.desk('/tickets/' + ticket.id, {}, 'PATCH', { assigneeId: ticket.assigneeId || me.id })]);
  if (!ticket.assigneeId) Object.assign(ticket, { assigneeId: me.id, assignee: { id: me.id, name: me.name } });
  if (!wait) return { ticket }; // the conversation shows by itself whether it was delivered
  await after;
  let status = made.status || 'PENDING';
  for (let i = 0; i < 6 && /pending/i.test(status); i++) { await pause(1200); const now = await SDK.desk(`/tickets/${ticket.id}/threads/${made.id}`).catch(() => null); status = (now && now.status) || status; }
  return { ticket, failed: /fail/i.test(status) };
}
// The form. to = { phone, name, contactId } when it is known who gets the text.
function composeForm({ settings, templates, me, to, known = [], wait, onsent, oncancel }) {
  const lines = canSend(settings);
  if (!CONNECTED || !lines.length) return h('p', { class: 'empty' }, 'No phone number is set up for sending.');
  let who = to ? { ...to } : null, rule = {}, turn = 0;
  const foot = h('p', { class: 'bad', role: 'status' }), found = h('div', { class: 'found' });
  const line = h('select', { id: 'nLine', onchange: check }, lines.map(l => h('option', { value: l.number }, `${l.name} ${pretty(l.number)}`)));
  const cfg = () => lines.find(l => l.number === line.value) || lines[0];
  const fill = t => { const first = who && /[a-z\u00c0-\uffff]/i.test(who.name || '') ? who.name.split(' ')[0] : ''; return t.replace(first ? /\{name\}/gi : / ?\{name\}/gi, () => first).replace(/\{agent\}/gi, () => me.name || '').replace(/\{number\}/gi, () => cfg().name || ''); };
  const text = h('textarea', { id: 'nText', rows: '4', maxlength: '1000' });
  const tpl = h('select', { id: 'nTpl', onchange: () => { const t = templates.find(x => x.id === tpl.value); if (t) text.value = fill(t.text); text.focus(); } }, h('option', { value: '' }, 'No template'), templates.map(t => h('option', { value: t.id }, t.name)));
  const note = h('p', { class: 'notice', hidden: true }), body = h('div', {}, templates.length > 0 && h('div', { class: 'ask' }, h('label', { for: 'nTpl' }, 'Template'), tpl), h('div', { class: 'ask' }, h('label', { for: 'nText' }, 'Message'), text));
  const go = h('button', { type: 'submit', class: 'send' }, 'Send');
  const box = h('input', { id: 'nTo', type: 'text', autocomplete: 'off', placeholder: 'Name or phone number', oninput: () => { who = null; clearTimeout(box.wait); box.wait = setTimeout(look, 350); check(); } });
  const choose = (phone, name, contactId) => { who = { phone, name, contactId }; box.value = name ? `${name}  ${pretty(phone)}` : pretty(phone); found.replaceChildren(); check(); text.focus(); };
  async function look() {
    const v = box.value.trim(), mine = ++turn, typed = fullPhone(v), rows = [];
    if (v.length < 2) return found.replaceChildren();
    const row = ({ c, p, kind }) => h('button', { type: 'button', class: 'tpl', onclick: () => choose(p, named(c), c.id) }, h('b', {}, named(c) || pretty(p)), h('span', { class: 'muted' }, `${pretty(p)} · ${kind}`));
    const named = c => nameOf(c);
    const add = (c, n, kind) => { const p = fullPhone(n || ''); if (p && (!typed || p === typed) && rows.length < 8 && !rows.some(r => r.p === p && (r.c.id === c.id || !named(c)))) rows.push({ c, p, kind }); };
    const show = busy => found.replaceChildren(...rows.map(row),
      ...(typed && !rows.length ? [h('button', { type: 'button', class: 'tpl', onclick: () => choose(typed, '', '') }, h('b', {}, 'Text ' + pretty(typed)), h('span', { class: 'muted' }, busy ? 'Looking for a contact with this number…' : 'New number, not in your contacts'))] : []),
      ...(!typed && busy ? [h('p', { class: 'muted' }, 'Searching contacts…')] : []),
      ...(!typed && !busy && !rows.length ? [h('p', { class: 'muted' }, 'No contact with a phone number matches. You can also type a full phone number.')] : []));
    // People already in the list show at once. Desk's search takes a few seconds.
    known.filter(k => (typed ? k.phone === typed : k.name.toLowerCase().includes(v.toLowerCase()))).forEach(k => add({ id: k.id, lastName: k.name }, '+' + k.phone, 'texted before'));
    show(true);
    // Desk searches whole words, and numbers are saved in many ways, so a full number is tried in the usual ones.
    const ten = typed.slice(-10), terms = !typed ? [v + '*'] : ['+' + typed, typed, ten, `${ten.slice(0, 3)}-${ten.slice(3, 6)}-${ten.slice(6)}`, `(${ten.slice(0, 3)}) ${ten.slice(3, 6)}-${ten.slice(6)}`];
    const lists = await Promise.all(terms.map(t => SDK.desk('/contacts/search', { _all: t, limit: 20 }).then(r => r.data || [], e => { console.error(e); return []; })));
    if (mine !== turn || who) return;
    for (const c of lists.flat()) { add(c, c.phone, 'phone'); add(c, c.mobile, 'mobile'); }
    show(false);
  }
  async function check() {
    const mine = ++turn, asked = who; foot.textContent = ''; note.hidden = true; rule = {}; body.hidden = false; go.textContent = 'Send';
    if (!who) return;
    go.disabled = true;
    const r = await mayText(settings, cfg(), who.phone).catch(() => ({}));
    if (mine !== turn || who !== asked) return;
    rule = r; go.disabled = !!r.stop; body.hidden = !!(r.stop || r.ask); note.hidden = !(r.stop || r.ask);
    note.textContent = r.stop || (r.ask ? `This person has not agreed to texts yet, so this agreement message goes first:\n\n${r.ask}` : '');
    if (r.ask) go.textContent = 'Send agreement message';
  }
  const form = h('form', { class: 'compose', onsubmit: async e => {
    e.preventDefault(); foot.textContent = '';
    const typed = !who && fullPhone(box.value); if (typed) { who = { phone: typed, name: '', contactId: '' }; await check(); }
    if (!who) { foot.textContent = 'Choose a contact or type a full phone number.'; return; }
    if (rule.stop) return;
    const message = (rule.ask || text.value).trim();
    if (!message) { foot.textContent = 'Write a message.'; text.focus(); return; }
    go.disabled = true; const label = go.textContent; go.textContent = 'Sending…';
    try { const r = await sendNew({ cfg: cfg(), me, ...who, text: message, wait }); await onsent(r, form); }
    catch (err) { console.error(err); const m = String((err && err.message) || 'Check your connection.').slice(0, 160); foot.textContent = /not clear/.test(m) ? m : 'Not sent. ' + m; }
    go.disabled = false; go.textContent = label;
  } },
    h('div', { class: 'ask' }, h('label', { for: 'nTo' }, 'To'), to ? h('p', { class: 'fixed' }, `${to.name ? to.name + '  ' : ''}${pretty(to.phone)}`) : [box, found]),
    lines.length > 1 ? h('div', { class: 'ask' }, h('label', { for: 'nLine' }, 'From'), line) : h('p', { class: 'muted' }, `From ${lines[0].name} ${pretty(lines[0].number)}`),
    note, body, h('div', { class: 'bar' }, go, oncancel && h('button', { type: 'button', class: 'tool', onclick: oncancel }, 'Cancel')), foot);
  if (to) check();
  return form;
}
// Every number a contact has, each with its own button. The form opens under the one that was clicked.
function textContact({ settings, templates, me, contact, onsent }) {
  const numbers = [...new Map([['Phone', contact.phone], ['Mobile', contact.mobile]].map(([k, v]) => [fullPhone(v || ''), k]).filter(([p]) => p)).entries()], spot = h('div', {});
  if (!numbers.length) return h('p', { class: 'muted' }, 'This contact has no full phone number.');
  const show = phone => spot.replaceChildren(composeForm({ settings, templates, me, wait: true, to: { phone, name: nameOf(contact), contactId: contact.id }, onsent: async r => { spot.replaceChildren(h('p', { class: r.failed ? 'bad' : 'fine', role: 'status' }, r.failed ? 'The text was not sent. The ticket shows it in red.' : 'Sent.')); await onsent(r); }, oncancel: () => spot.replaceChildren() }));
  return h('div', {}, numbers.map(([p, kind]) => h('div', { class: 'numline' }, h('span', {}, pretty(p), h('span', { class: 'muted' }, ' ' + kind)), h('button', { type: 'button', class: 'tool', onclick: () => show(p) }, 'Send text'))), spot);
}
