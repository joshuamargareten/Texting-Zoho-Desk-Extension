// Does the extension recognize its own channel in Desk, also when an admin renamed it, and does it explain a refused connection?
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const code = fs.readFileSync(path.join(__dirname, '../extension/app/common.js'), 'utf8').replace('__APP_NAME__', 'SMS for Desk');
const env = v => JSON.stringify({ response: JSON.stringify({ statusMessage: v }) });
// Desk refuses the extension's own record, exactly as it does in a real Desk.
function sdk(channels, down) {
  const asked = [], context = vm.createContext({ console: { ...console, error() {} }, setTimeout, Blob, ZOHODESK: { get: async () => ({ 'portal.id': '1' }), request: async o => { asked.push(o.url); return env(down || (o.url.endsWith('/channels') ? { data: channels } : { errorCode: 'SCOPE_MISMATCH', message: 'The OAuth Token does not have this scope.' })); } } });
  return Object.assign(vm.runInContext(code + '\n;SDK', context), { asked });
}
const def = JSON.parse(fs.readFileSync(path.join(__dirname, '../extension/resources.json'), 'utf8')).channel;
const ours = (name, appName) => ({ name, code: 'SMS', type: 'INTEGRATION', appName, acceptsReplies: true, replyConfig: { updateRecords: def.updateRecords, acceptsAttachments: def.acceptAttachments, contentTypes: def.contentTypes, includeQuotedMessage: def.includeQuotedMessage } });
const others = [{ name: 'Email', type: 'SYSTEM', acceptsReplies: true }, { name: 'WhatsApp', appName: 'WhatsApp', type: 'INSTANT_MESSAGE', acceptsReplies: true, replyConfig: { contentTypes: ['text/plain'], acceptsAttachments: true, updateRecords: false, includeQuotedMessage: false } },
  { name: 'Knowledge Base comments', appName: 'KnowledgeBase Comment Ticket Conversion', type: 'INTEGRATION', acceptsReplies: true, replyConfig: { updateRecords: false, acceptsAttachments: true, contentTypes: ['text/plain', 'text/html'], includeQuotedMessage: false } }];
(async () => {
  assert.equal(await sdk([...others, ours('SMS', 'SMS for Desk')]).channel(), 'SMS'); console.log('ok   the usual name');
  const live = sdk([...others, ours('SMS', 'Our texts')]);
  assert.equal(await live.channel(), 'SMS'); assert.deepEqual(live.asked.map(u => u.split('/v1')[1]), ['/channels']); console.log('ok   renamed in Desk, nothing saved, own record refused (live Desk, 31 Dec 2026)');
  assert.equal(await sdk([...others, ours('Other', 'Another app'), ours('SMS', 'SMS for Desk')]).channel(), 'SMS'); console.log('ok   the name decides when two look alike');
  const two = sdk([...others, ours('Other', 'Another app'), ours('SMS', 'Our texts')]);
  assert.equal(await two.channel(), ''); assert.deepEqual([...two.channels], ['Other', 'SMS']); console.log('ok   renamed and two look alike: nothing is guessed, the admin chooses');
  assert.equal(await sdk(others).channel(), ''); console.log('ok   no channel of ours');
  const refused = sdk([], { errorCode: 'OAUTH_ORG_MISMATCH', message: 'The OAuthToken is not valid for specified organization.' }), e = await refused.channel().then(() => null, x => x);
  assert(e); assert.match(refused.refused(e), /different organization/); console.log('ok   approved for another organization');
  assert.match(refused.refused(new Error('UnAuthenticated Connection: textingfordesk')), /not approved/); assert.equal(refused.refused(new Error('Too many requests')), ''); console.log('ok   not approved, and other errors stay as they are');
})().catch(e => { console.error('FAILED', e); process.exit(1); });
