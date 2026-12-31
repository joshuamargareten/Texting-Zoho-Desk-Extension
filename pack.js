// Makes the two files to upload: connector.zip for Zoho Catalyst and extension.zip for Zoho Sigma.
// Works in Node (build.js) and in a browser (the customer's setup page), so both give the same files.
(function (root) {
  const enc = new TextEncoder(), dec = new TextDecoder();
  const NAME = 'chatserv_connector';
  // What the new kind of Zoho Desk connection must be allowed to do.
  const SCOPES = ['Desk.tickets.ALL', 'Desk.contacts.READ', 'Desk.contacts.UPDATE', 'Desk.search.READ', 'Desk.settings.READ', 'Desk.basic.READ', 'Desk.basic.CREATE', 'Desk.extensions.ALL', 'Desk.automations.READ'];
  const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
  const crc = b => { let c = ~0; for (const x of b) c = TABLE[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
  // A plain zip without compression. files: { name: bytes }
  function zip(files) {
    const parts = [], index = []; let at = 0;
    const head = (sign, size, set) => { const b = new Uint8Array(size), v = new DataView(b.buffer); v.setUint32(0, sign, true); set((o, n) => v.setUint16(o, n, true), (o, n) => v.setUint32(o, n, true)); return b; };
    for (const [name, data] of Object.entries(files)) {
      const n = enc.encode(name), sum = crc(data), DATE = 0x5c21; // a fixed date (1 Jan 2026): the same input gives the same file
      const local = head(0x04034b50, 30, (s, l) => { s(4, 20); s(6, 0x800); s(12, DATE); l(14, sum); l(18, data.length); l(22, data.length); s(26, n.length); });
      index.push(head(0x02014b50, 46, (s, l) => { s(4, 20); s(6, 20); s(8, 0x800); s(14, DATE); l(16, sum); l(20, data.length); l(24, data.length); s(28, n.length); l(42, at); }), n);
      parts.push(local, n, data); at += 30 + n.length + data.length;
    }
    const size = index.reduce((t, b) => t + b.length, 0), count = index.length / 2;
    const all = [...parts, ...index, head(0x06054b50, 22, (s, l) => { s(8, count); s(10, count); l(12, size); l(16, at); })];
    const out = new Uint8Array(all.reduce((t, b) => t + b.length, 0)); let o = 0; for (const b of all) { out.set(b, o); o += b.length; } return out;
  }
  const fill = (bytes, words) => { let s = dec.decode(bytes); for (const [k, v] of Object.entries(words)) s = s.split(k).join(v); return enc.encode(s); };
  const json = o => enc.encode(JSON.stringify(o, null, 2));
  // The address of the function, as Catalyst shows it, in any form people paste it.
  function hostOf(text) {
    const m = /^(?:https:\/\/)?([\w-]+(?:\.development)?\.catalystserverless\.com)(?:\/|$)/i.exec(String(text || '').trim());
    if (!m) throw Error('This is not a Catalyst function address. It ends in catalystserverless.com.');
    return m[1].toLowerCase();
  }
  // Sigma's JSON sample is not always valid JSON, so only the two values we need are read from it.
  function connectionOf(text) {
    const get = k => (new RegExp('"?' + k + '"?\\s*:?\\s*"([^"]+)"').exec(text) || [])[1], link = get('connectionLinkName'), by = get('sharedBy');
    if (!link || !/^\d+$/.test(by || '')) throw Error('Paste the whole sample from the JSON tab of the connection.');
    return { connectionLinkName: link, connectionName: 'Zoho Desk', serviceName: 'zoho_desk', userAccess: false, isUserDefinedService: false, sharedBy: by };
  }
  // o: { secret, link } - link is the connection's link name
  function connector(files, o) {
    const out = {};
    for (const f of ['index.js', 'runtime.js', 'keep.js']) out[f] = files['connector/' + f];
    for (const f of ['chatserv_incoming.deluge', 'chatserv_reply.deluge']) out[f] = fill(files['functions/' + f], { __EXTENSION_SECRET__: o.secret });
    out['secret.json'] = json({ secret: o.secret, host: o.host || '', link: o.link });
    out['package.json'] = json({ name: NAME, version: '1.0.0', main: 'index.js', private: true });
    out['catalyst-config.json'] = json({ deployment: { name: NAME, stack: 'node24', type: 'advancedio', env_variables: {} }, execution: { main: 'index.js' } });
    return out;
  }
  // o: { secret, host, name, connection } - "old" is the retired kind of connection, only for our own extension until it is replaced
  function extension(files, o) {
    const base = `https://${o.host}/server/${NAME}`, out = {};
    const words = { __EXTENSION_SECRET__: o.secret, __CONNECTOR_HOST__: o.host, __REPLY_URL__: base + '/reply', __SETUP_URL__: base + '/setup', __LINK__: (o.connection || o.old).connectionLinkName, __APP_NAME__: (o.name || 'ChatServ SMS for Desk').replace(/['\\\n<]/g, '') };
    for (const [n, b] of Object.entries(files)) if (n.startsWith('extension/')) { const f = n.slice(10); out[f] = /^(plugin-manifest\.json|resources\.json|app\/(common|settings)\.js)$/.test(f) ? fill(b, words) : b; }
    const m = JSON.parse(dec.decode(out['plugin-manifest.json'])); if (o.connection) m.connectors = [{ ...o.connection, scope: SCOPES }]; else m.zohoAuthorisation = o.old; // without the list of permissions Desk silently leaves the connection out
    out['plugin-manifest.json'] = json(m);
    return out;
  }
  const api = { zip, connector, extension, hostOf, connectionOf, SCOPES, NAME };
  if (typeof module === 'object') module.exports = api; else root.PACK = api;
})(this);
