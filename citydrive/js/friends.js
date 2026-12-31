// Live London friends, with no game server: everyone has a friend code; your friends list lives on this device and in
// your account. Every 45 seconds each player posts a small "I'm here, in city X" row to Appwrite (ll_signal, under
// their friend code), so friends can see who's online and where, join them, or send an invite.

const ALPHA = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';           // no 0/O, 1/I/L: easy to read out
export function codeOf(uid) {
  let h = 2166136261 >>> 0, g = 5381;
  for (const ch of String(uid)) { const c = ch.charCodeAt(0); h = Math.imul(h ^ c, 16777619) >>> 0; g = (Math.imul(g, 33) + c) >>> 0; }
  let s = '';
  for (let i = 0; i < 6; i++) { const v = (i < 3 ? h : g) >>> 0; s += ALPHA[v % ALPHA.length]; if (i < 3) h = Math.floor(h / ALPHA.length); else g = Math.floor(g / ALPHA.length); }
  return s;
}
export const cleanFriendCode = (s) => String(s || '').toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 6);
const q = (o) => JSON.stringify(o);

export class Friends {
  constructor(peers, auth) {
    this.peers = peers; this.auth = auth;
    this.list = [];                 // [{ code, name }]
    this.seen = new Map();          // code -> { name, city, at }
    this.invites = []; this.done = new Set();
    this.onchange = null; this.oninvite = null;
    try { this.list = JSON.parse(localStorage.getItem('ll-friends') || '[]').filter(f => f && f.code); } catch {}
  }
  get uid() { return (this.auth.user || this.auth.guestUser)?.$id; }
  get code() { return this.uid ? codeOf(this.uid) : ''; }
  api(method, params) {
    const c = this.auth.cfg;
    return this.auth.client.call(method, new URL(`${c.endpoint}/tablesdb/${c.db || 'partyverse'}/tables/ll_signal/rows`), { 'content-type': 'application/json', 'X-Appwrite-Project': c.project }, params);
  }
  save() {
    try { localStorage.setItem('ll-friends', JSON.stringify(this.list)); } catch {}
    // signed-in players keep their friends on every device (their own private row in ll_profiles)
    const cloud = globalThis.__llCloud, uid = this.auth.user?.$id;
    if (cloud && uid) { clearTimeout(this.saveT); this.saveT = setTimeout(() => cloud.put(uid, { friends: JSON.stringify(this.list) }).catch(() => {}), 1500); }
    this.onchange?.();
  }
  async load() {
    const cloud = globalThis.__llCloud, uid = this.auth.user?.$id; if (!cloud || !uid) return;
    try {
      const row = await cloud.get(uid), theirs = JSON.parse(row?.friends || '[]');
      let added = false; for (const f of theirs) if (f?.code && !this.has(f.code)) { this.list.push({ code: f.code, name: f.name || '' }); added = true; }
      if (added || theirs.length !== this.list.length) this.save();
    } catch {}
  }
  has(code) { return this.list.some(f => f.code === code); }
  isFriendName(name) { return this.list.some(f => (this.seen.get(f.code)?.name || f.name) === name); }
  add(code, name = '') {
    code = cleanFriendCode(code);
    if (code.length !== 6) return 'Friend codes are 6 letters and numbers';
    if (code === this.code) return "That's your own code";
    if (this.has(code)) return 'Already your friend';
    this.list.push({ code, name }); this.save(); this.poll();
    return null;
  }
  remove(code) { this.list = this.list.filter(f => f.code !== code); this.save(); }
  status(code) {
    const s = this.seen.get(code);
    if (!s || Date.now() - s.at > 150e3) return { online: false };
    return { online: true, city: s.city, name: s.name };
  }
  async post(room, kind, data) {
    const uid = this.uid; if (!uid) return;
    try {
      const row = await this.api('post', { rowId: 'unique()', data: { room, sender: this.peers.me, target: '', kind, data: JSON.stringify(data) }, permissions: ['read("users")', `delete("user:${uid}")`] });
      (this.peers.mine ||= []).push({ id: row.$id, at: Date.now() });     // tidied with the city rows
    } catch (e) { console.warn('[friends]', kind, e?.message); }
  }
  here() { if (this.code) this.post('F' + this.code, 'pres', { name: this.peers.myInfo?.name || 'Player', city: this.peers.city || '', code: this.code }); }
  invite(code) { return this.post('F' + code, 'invite', { name: this.peers.myInfo?.name || 'A friend', code: this.code, city: this.peers.city }); }
  async poll() {
    if (!this.code) return;
    const rooms = ['F' + this.code, ...this.list.map(f => 'F' + f.code)].slice(0, 100);
    let rows = [];
    try {
      const res = await this.api('get', { queries: [q({ method: 'equal', attribute: 'room', values: rooms }), q({ method: 'greaterThan', attribute: '$createdAt', values: [new Date(Date.now() - 150e3).toISOString()] }), q({ method: 'orderAsc', attribute: '$createdAt' }), q({ method: 'limit', values: [100] })] });
      rows = res.rows || [];
    } catch { return; }
    let changed = false;
    for (const r of rows) {
      let d = null; try { d = JSON.parse(r.data || 'null'); } catch {}
      if (!d) continue;
      const at = Date.parse(r.$createdAt) || Date.now();
      if (r.kind === 'pres' && r.room !== 'F' + this.code) {
        const code = r.room.slice(1), was = this.seen.get(code);
        if (!was || was.at < at) { this.seen.set(code, { name: String(d.name || '').slice(0, 16), city: String(d.city || '').slice(0, 6), at }); changed = true; }
        const f = this.list.find(x => x.code === code); if (f && d.name && f.name !== d.name) { f.name = String(d.name).slice(0, 16); this.save(); }
      } else if (r.kind === 'invite' && r.room === 'F' + this.code && !this.done.has(r.$id)) {
        this.done.add(r.$id);
        if (Date.now() - at < 120e3 && d.city) this.oninvite?.({ name: String(d.name || 'A friend').slice(0, 16), code: cleanFriendCode(d.code), city: String(d.city).slice(0, 6) });
      }
    }
    if (changed) this.onchange?.();
  }
  start() {
    if (this.started) return; this.started = true;
    this.load().then(() => this.poll());
    this.here(); this.poll();
    let n = 0;
    const loop = () => { n++; if (!document.hidden) { this.poll(); if (n % 3 === 0) this.here(); } this.timer = setTimeout(loop, 15000); };
    this.timer = setTimeout(loop, 15000);
  }
}
