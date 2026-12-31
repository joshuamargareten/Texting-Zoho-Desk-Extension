// node test/pack.js : checks the files a customer gets from the setup page.
const assert = require('assert'), fs = require('fs'), path = require('path'), crypto = require('crypto'), PACK = require('../pack.js');
const page = fs.readFileSync(path.join(__dirname, '../dist/Texting-for-Desk-setup.html'), 'utf8'), start = page.indexOf('Object.entries({') + 15, all = JSON.parse(page.slice(start, page.indexOf('}).map(', start) + 1));
const files = Object.fromEntries(Object.entries(all).map(([n, b]) => [n, new Uint8Array(Buffer.from([...b].reverse().join(''), 'base64'))])), text = b => Buffer.from(b).toString();
const secret = 'ab'.repeat(32), sample = '{\n  "connectionLinkName" "textingfordesk",\n  "connectionName": Texting for Desk,\n  "serviceName": "zoho_desk",\n  "userAccess":  false,\n  "sharedBy":  "123456789",\n}', connection = PACK.connectionOf(sample);
assert.deepEqual([connection.connectionLinkName, connection.sharedBy], ['textingfordesk', '123456789']);
for (const bad of ['', '{}', 'connectionLinkName']) assert.throws(() => PACK.connectionOf(bad));
assert.equal(PACK.hostOf(' https://Texting-123.development.catalystserverless.com/server/chatserv_connector/ '), 'texting-123.development.catalystserverless.com'); assert.equal(PACK.hostOf('texting-123.catalystserverless.com'), 'texting-123.catalystserverless.com');
for (const bad of ['', 'https://evil.example/catalystserverless.com', 'https://catalystserverless.com.evil.example']) assert.throws(() => PACK.hostOf(bad));
const con = PACK.connector(files, { secret, link: connection.connectionLinkName }), ext = PACK.extension(files, { secret, host: 'texting-123.development.catalystserverless.com', name: 'Texting for Desk', connection });
for (const [n, b] of [...Object.entries(con), ...Object.entries(ext)]) if (!n.includes('/lib/') && !/png$/.test(n)) assert(!/__[A-Z][A-Z_]+__/.test(text(b)), 'blank left in ' + n);
const m = JSON.parse(text(ext['plugin-manifest.json'])); assert.deepEqual(m.zohoAuthorisation, {}); assert.deepEqual(m.connectors, [{ ...connection, scope: PACK.SCOPES }]); assert.equal(m.secret, secret); assert(m.whiteListedDomains.includes('https://texting-123.development.catalystserverless.com'));
assert.equal(JSON.parse(text(con['secret.json'])).link, 'textingfordesk'); assert(text(ext['app/common.js']).includes("const APP_NAME = 'Texting for Desk'")); assert(text(ext['app/common.js']).includes("LINK = 'textingfordesk'"));
// Nothing of ours may reach a customer.
const mine = fs.existsSync(path.join(__dirname, '../private.json')) ? JSON.parse(fs.readFileSync(path.join(__dirname, '../private.json'), 'utf8')) : {}, own = [mine.secret, (mine.connection || {}).sharedBy, String(mine.host || '').split('.')[0]].filter(x => x && x.length > 5);
for (const s of own) for (const [n, b] of [...Object.entries(con), ...Object.entries(ext), ['page', Buffer.from(page)]]) assert(!text(b).includes(s), n + ' holds something of ours');
console.log('ok', Object.keys(ext).length, 'files,', crypto.createHash('sha256').update(PACK.zip(ext)).digest('hex').slice(0, 16), crypto.createHash('sha256').update(PACK.zip(con)).digest('hex').slice(0, 16));
