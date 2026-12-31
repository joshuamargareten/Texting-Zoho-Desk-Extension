// Runs the texting rules (the .deluge files) in Node. They are written in Deluge, so they could also run in Zoho Sigma.
// The build puts the rules next to this file.
const vm = require('vm'), crypto = require('crypto');
const wrap = v => Array.isArray(v) ? new DList(v.map(wrap)) : v && typeof v === 'object' ? new DMap(Object.entries(v).map(([k, x]) => [k, wrap(x)])) : v;
class DMap { constructor(e = []) { this.m = new Map(e); } get(k) { const v = this.m.get(k); return v === undefined ? null : v; } put(k, v) { this.m.set(k, v); }
  toJSON() { return Object.fromEntries(this.m); } toString() { return JSON.stringify(this); } toMap() { return this; } }
class DList { constructor(a = []) { this.a = a; } get(i) { return i < this.a.length ? this.a[i] : null; } add(v) { this.a.push(v); } size() { return this.a.length; } contains(v) { return this.a.includes(v); }
  toJSON() { return this.a; } toString() { return JSON.stringify(this.a); } [Symbol.iterator]() { return this.a[Symbol.iterator](); } }
function translate(src) {
  return src
    .replace(/(\w+) = invokeurl\s*\[([\s\S]*?)\n\s*\];/gi, (_, name, body) => `${name} = __wrap(await __invoke({${body.trim().split('\n').map(l => {
      const m = l.trim().match(/^([\w-]+)\s*:([\s\S]*)$/); return `"${m[1]}":${m[1] === 'type' ? JSON.stringify(m[2].trim()) : `(${m[2]})`}`; }).join(',')}}));`)
    .replace(/for each\s+(\w+) in (.*)\n/g, 'for ($1 of __each($2))\n')
    .replace(/\binfo (.*);/g, '__info($1);').replace(/\.length\(\)/g, '.__len()').replace(/\.replaceAll\(/g, '.__rep(')
    .replace(/^return result;/m, '__result = result;');
}
// Only the date patterns the functions use.
function fmt(ms, pattern, zone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', weekday: 'long', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  const known = { 'EEEE': p.weekday, 'HHmm': p.hour + p.minute, 'yyyy-MM-dd HH:mm:ss': `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}` };
  if (!(pattern in known)) throw Error('date pattern ' + pattern); return known[pattern];
}
exports.run = async (src, data, invoke, log = () => {}) => {
  const ctx = vm.createContext({ __invoke: async o => { const c = JSON.parse(JSON.stringify(o)); return invoke(c); }, __info: x => log(String(x).slice(0, 300)), __each: x => { if (x == null) throw Error('for each on null'); return x; }, __wrap: wrap,
    Map: () => new DMap(), List: () => new DList(), DList, ifnull: (a, b) => a == null ? b : a, data: wrap(data), __now: Date.now(), __fmt: fmt,
    zoho: { encryption: { hmacsha256: (k, t, f) => crypto.createHmac('sha256', k).update(t).digest(f), urlEncode: encodeURIComponent } } });
  vm.runInContext(`
    Object.assign(String.prototype, { __len(){return this.length}, __rep(a,b){return this.replace(new RegExp(a,'g'),b)}, contains(x){return this.includes(x)}, subString(a,b){return this.slice(a,b)},
      toMap(){return __wrap(JSON.parse(this))}, toList(s){return new DList(this.split(s))}, toLong(){ if(!/^-?\\d+$/.test(this)) throw Error('not a number: '+this); return Number(this)},
      toTime(){ const t=Date.parse(this.replace(' ','T')+'Z'); if(isNaN(t)) throw Error('bad time '+this); return { toLong:()=>t } } });
    zoho.currenttime = { toLong:()=>__now, toString:(f,z)=>__fmt(__now,f,z) };`, ctx);
  await vm.runInContext(`(async () => {\n${translate(src)}\n})()`, ctx);
  const r = JSON.parse(JSON.stringify(ctx.__result));
  return { status: Number(r.statusCode), body: r.message };
};
exports.translate = translate;
