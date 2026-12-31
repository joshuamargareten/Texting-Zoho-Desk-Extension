// The panel on a contact's page: text any of their numbers and see their earlier text conversations.
const app = document.getElementById('app');
async function start() {
  const [{ settings: saved, templates }, { user }, { contact: page }] = await Promise.all([SDK.load(), ZOHODESK.get('user'), ZOHODESK.get('contact')]);
  const settings = saved || {}, me = { id: user.id, name: user.fullName || nameOf(user) }, list = h('div', {});
  const contact = await SDK.desk('/contacts/' + page.id);
  async function conversations() {
    const all = ((await SDK.desk(`/contacts/${contact.id}/tickets`, { from: 1, limit: 50, include: 'assignee' })).data || []).filter(t => /^sms_/.test((t.source && t.source.extId) || '') || (settings.channelName && t.channel === settings.channelName));
    list.replaceChildren(h('h3', {}, 'Text conversations'), ...(all.length ? all.sort((a, b) => new Date(b.createdTime) - new Date(a.createdTime)).map(t => h('a', { class: 'past', href: /^https:\/\/desk\.[\w.-]+\//.test(t.webUrl || '') ? t.webUrl : '#', target: '_blank', rel: 'noopener' }, h('b', {}, '#' + t.ticketNumber), ` ${t.status}`, h('span', { class: 'muted' }, new Date(t.createdTime).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })))) : [h('p', { class: 'muted' }, 'None yet.')]));
  }
  app.replaceChildren(h('h3', {}, 'Send a text'), textContact({ settings, templates, me, contact, onsent: () => conversations().catch(e => console.error(e)) }), list);
  // Desk gives the panel a fixed height, so ask for more when the form is open.
  let tall = 0;
  new ResizeObserver(() => { const need = Math.min(620, app.scrollHeight + 20); if (Math.abs(need - tall) > 8) { tall = need; try { Promise.resolve(ZOHODESK.invoke('RESIZE', { width: '100%', height: need + 'px' })).catch(() => {}); } catch (e) { /* the panel scrolls instead */ } } }).observe(app);
  await conversations();
}
ZOHODESK.extension.onload().then(start).catch(e => { console.error(e); app.replaceChildren(h('p', { class: 'empty' }, 'Could not load this contact. Refresh the page to try again.')); });
