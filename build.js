// node build.js own <Catalyst address>   -> dist/connector.zip and dist/extension.zip, with the secret and connection in private.json
// node build.js customer                 -> dist/Texting-for-Desk-setup.html: one page that makes both files for a customer
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), { execSync } = require('child_process'), PACK = require('./pack.js');
const p = f => path.join(__dirname, f), stop = m => { console.error('STOPPED: ' + m); process.exit(1); };
const files = {};
(function read(dir) { for (const e of fs.readdirSync(p(dir), { withFileTypes: true })) { const f = dir + '/' + e.name; if (e.isDirectory()) { if (!/^(dist|server|node_modules)$/.test(e.name)) read(f); } else if (!/\.(log|map)$/.test(e.name)) files[f] = new Uint8Array(fs.readFileSync(p(f))); } return read; })('extension');
for (const d of ['connector', 'functions']) for (const f of fs.readdirSync(p(d))) if (/\.(js|deluge)$/.test(f)) files[d + '/' + f] = new Uint8Array(fs.readFileSync(p(d + '/' + f)));
const save = (name, data) => { fs.mkdirSync(p('dist'), { recursive: true }); fs.writeFileSync(p('dist/' + name), data); console.log('Built dist/' + name, data.length, 'bytes'); };
const [mode, address] = process.argv.slice(2);
if (mode === 'own') {
  if (!fs.existsSync(p('private.json'))) { fs.writeFileSync(p('private.json'), JSON.stringify({ secret: crypto.randomBytes(32).toString('hex') })); console.log('Made private.json with a new secret. Keep it, and never share it.'); }
  const cfg = JSON.parse(fs.readFileSync(p('private.json'), 'utf8')); let host; try { host = PACK.hostOf(address); } catch (e) { stop(e.message); }
  if (cfg.host !== host) { cfg.host = host; fs.writeFileSync(p('private.json'), JSON.stringify(cfg, null, 2)); } // the tests check that a customer's files do not have it
  if (!cfg.connection && !cfg.oldConnection) stop('add "connection" to private.json: { connectionLinkName, connectionName, serviceName, userAccess, isUserDefinedService, sharedBy }, from the JSON tab of the connection in Sigma.');
  const con = PACK.connector(files, { secret: cfg.secret, host, link: cfg.connection && cfg.connection.connectionLinkName }), ext = PACK.extension(files, { secret: cfg.secret, host, name: cfg.name, connection: cfg.connection, old: cfg.oldConnection });
  const put = (root, list) => { fs.rmSync(root, { recursive: true, force: true }); for (const [n, b] of Object.entries(list)) { fs.mkdirSync(path.dirname(path.join(root, n)), { recursive: true }); fs.writeFileSync(path.join(root, n), b); } };
  put(p('dist/connector'), con); // the tests run this copy
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-')); let bad; // Zoho's own check; it cannot work in a path with spaces
  try { put(path.join(tmp, 'e'), ext); execSync('zet validate', { cwd: path.join(tmp, 'e'), stdio: 'inherit' }); } catch (e) { bad = 'Zoho\'s check (zet validate) did not pass. Is zoho-extension-toolkit installed?'; } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  if (bad) stop(bad);
  save('connector.zip', PACK.zip(con)); save('extension.zip', PACK.zip(ext));
} else if (mode === 'customer') {
  // Written backwards, because some internet filters replace pictures they find inside a page.
  const all = Object.fromEntries(Object.entries(files).map(([n, b]) => [n, [...Buffer.from(b).toString('base64')].reverse().join('')]));
  save('Texting-for-Desk-setup.html', Buffer.from(fs.readFileSync(p('customer/setup.html'), 'utf8').replace('/*PACK*/', () => fs.readFileSync(p('pack.js'), 'utf8')).replace('/*FILES*/null', () => JSON.stringify(all)).replace('__MADE__', new Date().toISOString().slice(0, 10))));
} else stop('use "own <Catalyst address>" or "customer".');
