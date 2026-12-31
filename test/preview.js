// node test/preview.js : shows the screens on port 5055 with made-up data instead of Zoho.
//   /inbox.html  /conversation.html  /settings.html  /setup     add ?mms=1 to see the media buttons, ?optin=1 for opt-in
const http = require('http'), fs = require('fs'), path = require('path'), app = path.join(__dirname, '../extension/app');
function mock() {
  const ask = new URLSearchParams(location.search), now = Date.now(), ago = h => new Date(now - h * 36e5).toISOString(), LINE = '18455550100', id = 'aaaaaaaa-0000-4000-8000-000000000001';
  const pat = { firstName: 'Pat', lastName: 'Example' }, lee = { firstName: 'Lee', lastName: 'Sample' }, sam = { id: 'a1', firstName: 'Sam', lastName: 'Agent' };
  const tk = (id, n, c, contact, phone, count, status, h, assignee) => ({ id, ticketNumber: n, subject: 'Text', status, statusType: status === 'Closed' ? 'Closed' : 'Open', channel: 'SMS', channelCode: 'CHATSERVSMS', contactId: c, contact, phone, source: { extId: `sms_${phone}_${LINE}_${count}` }, createdTime: ago(h), customerResponseTime: ago(h - 1), assignee, assigneeId: assignee ? assignee.id : null });
  const T = [tk('3', '108', 'c1', pat, '12025550105', 2, 'Open', 3, sam), tk('2', '101', 'c1', pat, '12025550105', 1, 'Closed', 400, sam), tk('4', '107', 'c2', lee, '12025550106', 1, 'Open', 6, null), tk('5', '106', 'c3', { lastName: '+12025550107' }, '12025550107', 1, 'Open', 30, null)];
  let n = 100; const th = (dir, content, name, h, x) => ({ id: 'm' + n++, type: 'thread', direction: dir, content, summary: content.slice(0, 40), author: { name }, createdTime: ago(h), status: 'SUCCESS', ...x });
  const C = { 3: [th('in', 'Hi, is my line working again?<br>It dropped twice today.', 'Pat Example', 3), th('out', 'Yes, it is fixed now.', 'Installer Person', 2.8), th('out', 'From the other app (sent by Sam Agent in ChatServ)', 'Sent from ChatServ', 2.6), th('out', 'And from the phone (sent by extension 1001 in SkySwitch)', 'Sent from SkySwitch', 2.58), th('out', 'Nobody named', 'Sent from SkySwitch', 2.4), th('out', 'This one failed', 'Installer Person', 2.5, { status: 'FAILED' }), th('in', '&lt;b&gt;not bold&lt;/b&gt; (picture)', 'Pat Example', 2, { attachments: [{ name: 'router.jpg', previewurl: 'https://desk.zoho.com/broken.jpg', href: 'https://desk.zoho.com/good.jpg' }, { name: 'gone.jpg', href: 'https://desk.zoho.com/broken.jpg' }, { name: 'form.pdf', href: 'x' }] }), th('in', '(picture)', 'Pat Example', 1.9, { attachments: [{ name: 'photo.png', href: 'https://desk.zoho.com/good.jpg' }] })], 2: Array.from({ length: 40 }, (_, i) => th(i % 2 ? 'out' : 'in', 'Older text ' + (i + 1), i % 2 ? 'Installer Person' : 'Pat Example', 400 - i)), 4: [th('in', 'Can someone call me?', 'Lee Sample', 6)], 5: [th('in', 'STOP', '+12025550107', 30)] };
  const db = { settings: { queriableValue: 'settings', value: { channelName: 'SMS', testNumbers: '', dictation: 'on', typing: 'on', mmsTest: ask.has('trial') ? 'on' : 'off', accounts: ask.has('old') ? undefined : [{ id: '1', name: 'Main account', saved: true }], hours: [{ id: 'h1', name: 'Office', zone: 'America/New_York', days: { Sunday: '', Monday: '09:00-12:00,13:00-17:30', Tuesday: '09:00-17:30', Wednesday: '09:00-17:30', Thursday: '09:00-17:30', Friday: '09:00-13:00', Saturday: '' } }], lines: [{ id: 'l1', name: 'Support line', number: LINE, provider: ask.has('sky') ? 'skyswitch' : 'chatserv', channelId: id, account: '1', receiveOnly: ask.has('in') ? 'on' : 'off', mms: ask.has('mms') || ask.has('sky') ? 'on' : 'off', optIn: ask.has('optin') ? 'on' : 'off', optKeyword: 'YES', optAsk: 'Reply YES to get texts from us.', ticketRule: 'new', reopenHours: '24', autoMode: 'off', autoGapHours: '12', footer: 'none', footerText: 'Reply STOP to opt out.' }] } }, templates: { queriableValue: 'settings', value: { items: [{ id: 't1', name: 'Greeting', text: 'Hi {name}, this is {agent} from support.' }] } }, [`op_${LINE}_12025550107`]: { queriableValue: 'op', value: { state: 'out' } }, ['by_' + C[3][1].id]: { queriableValue: 'by_3', value: { name: 'Sam Agent' } } };
  if (ask.has('two')) { db.settings.value.lines.push({ ...db.settings.value.lines[0], id: 'l2', name: 'Sales line', number: '18455550200' }); C[7] = [th('in', 'Same person, other number', 'Pat Example', 1)]; T.unshift({ ...tk('7', '113', 'c1', pat, '12025550105', 1, 'Open', 1, null), source: { extId: 'sms_12025550105_18455550200_1' } }); }
  if (ask.has('many')) for (let i = 0; i < 90; i++) { T.push(tk('9' + i, String(900 + i), 'k' + i, { lastName: 'Person ' + i }, '1202556' + String(1000 + i), 1, 'Open', 50 + i, null)); }
  if (ask.has('email')) T.push({ ...tk('8', '90', 'c1', pat, '12025550105', 1, 'Open', 9, null), channel: 'Email', source: {} });
  { const at = m => now - m * 60000, put = (m, v) => { const d = new Date(at(m)); db['log_' + at(m)] = { queriableValue: 'log_' + d.toISOString().slice(0, 10).replace(/-/g, '') + Math.floor(d.getUTCHours() / 4), value: { at: at(m), line: LINE, phone: '12025550105', ...v } }; };
    put(1, { dir: 'in', what: 'added', way: 'portal', text: 'Hi, is my line working again?' }); put(2, { dir: 'out', what: 'sent', dl: 'yes', text: 'Yes, it is fixed now.' }); put(3, { dir: 'out', what: 'copy', text: 'Yes, it is fixed now.' }); put(4, { dir: 'out', what: 'refused', why: 'This person texted STOP. They must text START before you can text them.', text: 'Are you there?', phone: '12025550107' }); put(5, { dir: 'out', what: 'sent', dl: 'unsure', text: 'Call us back please' }); put(6, { dir: 'in', what: 'added', way: 'late', text: 'Did you get my text?' }); put(7, { dir: 'in', what: 'skipped', why: 'test mode: number not on the test list', phone: '12025550199', text: 'Hello' }); put(8, { dir: 'in', what: 'problem', why: 'Desk did not accept the text (500)', text: '', files: 1 }); }
  db['by_' + C[3][1].id].value.dl = 'yes';
  if (ask.has('empty')) { delete db.settings; delete db.templates; }
  const env = v => JSON.stringify({ response: JSON.stringify({ statusMessage: v, status: 'true' }) });
  window.__log = [];
  window.__text = (t, text) => C[t].push(th('in', text, 'Pat Example', 0, { createdTime: new Date().toISOString() }));
  window.__ticket = () => { C[6] = [th('in', 'On a new ticket', 'Pat Example', 0)]; T.unshift(tk('6', '112', 'c1', pat, '12025550105', 3, 'Open', 0, null)); };
  window.ZOHODESK = {
    extension: { onload: async () => ({}) }, invoke: (...a) => window.__log.push(a),
    get: async (k, p) => { if (k === 'portal.id') return { 'portal.id': '1' }; if (k === 'user') return { user: { id: 'a1', fullName: 'Sam Agent' } }; if (k === 'user.isAdmin') return { [k]: !ask.has('agent') }; if (k === 'ticket') return { ticket: { id: ask.has('email') ? '8' : '3' } }; if (k === 'contact') return { contact: { id: 'c1' } }; if (k.startsWith('device.')) return { [k]: { status: 'granted' } };
      const rows = Object.entries(db).filter(([key, r]) => p.key ? key === p.key : r.queriableValue === p.queriableValue).map(([key, r]) => ({ key, value: JSON.stringify(r.value) })); if (!rows.length) throw Error('not found'); return { 'database.get': { data: rows } }; },
    set: async (k, r) => { if (k === 'extension.config') { (window.__tokens ||= []).push(r); return {}; } if (ask.has('sky') && JSON.stringify(r.value).length > 4000) throw Error('too large'); db[r.key] = JSON.parse(JSON.stringify(r)); window.__db = db; window.__saved = r; return {}; },
    request: async o => {
      await new Promise(r => setTimeout(r, Number(ask.get('slow')) || 60)); window.__log.push([o.type, o.url, o.data, o.postBody, (o.fileObj || []).length]);
      const p = o.url.replace('https://desk.zoho.com/api/v1', ''); let m;
      if (/\/send$/.test(o.url)) { const b = o.postBody; (window.__sends ||= []).push(b); if (window.__old) return env({ message: 'not found' }); if (window.__refuse) return env({ sent: false, message: window.__refuse }); const t = th('out', b.text || '(picture)', b.agent.name, 0, { status: 'SUCCESS' }); t.createdTime = new Date().toISOString(); C[b.ticketId].push(t); db['by_' + t.id] = { queriableValue: 'by_' + b.ticketId, value: { name: b.agent.name, id: b.agent.id } }; return env({ sent: true, added: true, id: t.id }); }
      if (/invokefunction|SETUP/.test(o.url)) return env({ webhookUrl: 'https://made-up.example/hook' });
      if (window.__down) throw Error('down');
      if (o.url.startsWith('https://developers.theteklink.com/v1')) { const q = o.url.split('/v1')[1], S = window.__hooks ||= [], say = (statusCode, b) => JSON.stringify({ response: JSON.stringify({ statusCode, response: JSON.stringify(b) }) });
        if (ask.has('badkey')) return say(401, { error: { code: 'key_unknown', message: 'That API key is not recognised.' } });
        if (q.startsWith('/messaging/numbers')) return say(200, { data: [{ number: '+18455550100' }, { number: '+18455550200' }], pagination: {} });
        if (/\/enable$/.test(q)) { S.find(x => q.includes(x.id)).enabled = true; return say(200, {}); }
        if (o.type === 'DELETE') { window.__hooks = S.filter(x => !q.includes(x.id)); return say(204, {}); }
        if (o.type === 'POST') { const x = { id: 'sub_' + (S.length + 1), ...o.postBody, enabled: true }; S.push(x); return say(200, { ...x, secret: 'whsec_x' }); }
        return say(200, { data: S, pagination: {} }); }
      if (p === '/departments') return env({ data: [{ id: 'd1', name: 'Default' }, { id: 'd2', name: 'Support' }] });
      if (p === '/businessHours') return env({ data: [{ name: 'Desk hours', status: 'ACTIVE', timeZone: { id: 'America/New_York' }, businessTimes: ['MONDAY', 'TUESDAY', 'FRIDAY'].map(day => ({ day, startTime: '09:00', endTime: '17:30', timeSlots: day === 'FRIDAY' ? [{ startTime: '09:00', endTime: '12:00' }, { startTime: '13:00', endTime: '00:00' }] : [{ startTime: '09:00', endTime: '17:30' }] })) }, { name: 'Always', status: 'ACTIVE', timeZone: { id: 'Europe/London' } }] });
      if (p === '/agents') return env({ data: [{ id: 'a1', name: 'Sam Agent', photoURL: 'https://desk.zoho.com/good.jpg' }, { id: 'a2', name: 'Installer Person', photoURL: null }] });
      if (p === '/channels') return env({ data: [{ name: 'Email', type: 'SYSTEM' }, { name: 'SMS', type: 'INTEGRATION', appName: 'SMS for Desk' }] });
      const people = [{ id: 'c1', ...pat, phone: '202-555-0105', mobile: '(202) 555-0177' }, { id: 'c2', ...lee, phone: '+1 202 555 0106' }];
      if (p === '/contacts/search') { const q = o.data._all.replace('*', '').toLowerCase(); return env({ data: people.filter(c => JSON.stringify(c).toLowerCase().includes(q)) }); }
      if (m = p.match(/^\/contacts\/(\w+)$/)) return env(people.find(c => c.id === m[1]));
      if (/\/import$/.test(p)) { const x = o.postBody.data.tickets[0]; let t = T.find(y => y.source.extId === x.extId); if (!t) { const id = '1'; t = { ...tk(id, '120', 'c9', { lastName: x.actor.name }, x.phone.slice(1), 1, 'Open', 0, null), source: { extId: x.extId } }; T.unshift(t); C[id] = []; } return env(ask.has('noid') ? { status: 'ok' } : { tickets: [{ extId: x.extId, id: t.id }] }); }
      if ((m = p.match(/^\/tickets\/(\d)$/)) && o.type === 'PATCH') { Object.assign(T.find(t => t.id === m[1]), o.postBody, o.postBody.contactId ? { contact: pat } : {}); return env({}); }
      if (p === '/uploads') return env({ id: 'u1' });
      if (/^\/tickets\/\d+\/attachments$/.test(p)) { const f = o.fileObj[0].file; (window.__copies ||= []).push({ name: f.name, text: await f.text() }); return env({ id: '70' + window.__copies.length, name: f.name, size: String(f.size) }); }
      if (/^\/tickets\/\d+\/attachments\/\d+$/.test(p) && o.type === 'DELETE') { (window.__cleared ||= []).push(p); return env({}); }
      if (p === '/tickets') return env({ data: T.slice(o.data.from - 1, o.data.from - 1 + o.data.limit).map(t => ({ ...t, threadCount: String((C[t.id] || []).length), customerResponseTime: ((C[t.id] || []).filter(c => c.direction === 'in').at(-1) || t).createdTime })) });
      if (m = p.match(/^\/contacts\/(\w+)\/tickets/)) return env({ data: T.filter(t => t.contactId === m[1]) });
      if (m = p.match(/^\/tickets\/(\d)$/)) return env(T.find(t => t.id === m[1]));
      if (m = p.match(/^\/tickets\/(\d)\/sendReply/)) { const t = th('out', o.postBody.content, 'Installer Person', 0, { status: 'PENDING' }); C[m[1]].push(t); setTimeout(() => { t.status = 'SUCCESS'; }, 2000); return env({ id: t.id }); }
      if (m = p.match(/^\/tickets\/(\d)\/latestThread/)) return env(C[m[1]].at(-1));
      if (m = p.match(/^\/tickets\/(\d)\/conversations/)) return env({ data: C[m[1]].map(({ content, attachments, ...c }) => ({ ...c, attachmentCount: String((attachments || []).length) })).reverse().concat([{ id: 'z', type: 'comment' }]).slice(o.data.from - 1, o.data.from - 1 + o.data.limit) });
      if (m = p.match(/^\/tickets\/(\d)\/threads\/(\w+)/)) return env(C[m[1]].find(c => c.id === m[2]));
      throw Error(p);
    },
  };
}
http.createServer((q, s) => {
  const n = path.basename(q.url.split('?')[0]) || 'inbox.html';
  const send = (type, body) => { s.setHeader('Content-Type', type + '; charset=utf-8'); s.end(body); };
  if (n === 'setup') return send('text/html', fs.readFileSync(path.join(__dirname, '../dist/Texting-for-Desk-setup.html'), 'utf8')); // the customer's setup page
  if (n === 'mock.js') return send('text/javascript', `(${mock})();`);
  if (n === 'good.svg') return send('image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="420"><rect width="640" height="420" fill="#4a7fb5"/><circle cx="320" cy="200" r="110" fill="#f4c95d"/></svg>');
  const f = path.join(app, /^\/lib\/[\w.]+$/.test(q.url) ? 'lib/' + n : n);
  if (!fs.existsSync(f)) { s.statusCode = 404; return s.end(); }
  let t = fs.readFileSync(f, 'utf8').replace('https://js.zohostatic.com/support/developer_sdk/v1/js/ZohoDeskClientSDK.min.js', 'mock.js');
  if (n === 'common.js') t = t.replace('__APP_NAME__', 'SMS for Desk');
  if (n === 'common.js' && /mms/.test(q.headers.referer || '')) t = t.replace('media: false', 'media: true');
  if (n === 'common.js' && /screens/.test(q.headers.referer || '')) t = t.replace('__REPLY_URL__', 'https://x.invalid');
  // Made-up pictures: Desk's addresses are swapped for a local good one and a broken one.
  if (n === 'chat.js') t = t.replaceAll('img.src = left.shift()', "img.src = (u => u.includes('good') ? '/good.svg' : '/broken.jpg')(left.shift())").replace("media.src = left.shift()", "media.src = (u => u.startsWith('blob:') ? u : u.includes('good') ? '/good.svg' : '/broken.jpg')(left.shift())");
  send(n.endsWith('.js') ? 'text/javascript' : n.endsWith('.css') ? 'text/css' : 'text/html', t);
}).listen(5055, '127.0.0.1');
