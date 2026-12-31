// Live London: playing together browser to browser, with no game server.
// Each player's own page runs the game (core/localserver.js). Players in the same city connect directly over WebRTC;
// Appwrite only introduces them (a small table, ll_signal, holds "I'm here", offers and answers for a minute or two).
// Over the connection each player sends where they are, chat, emotes and car requests; this file mixes the other
// players into what the page's own game sends it, so the rest of the game sees them like any other player.

const ICE = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }];
export const MAX_PEERS = 8;
const rid = () => Math.random().toString(36).slice(2, 12);
const q = (method, attribute, values) => JSON.stringify(values === undefined ? { method, attribute } : { method, attribute, values });

export class Peers {
  // net: the page's Net. auth: its Auth (signed in, or a guest's anonymous session)
  constructor(net, auth) {
    this.net = net; this.auth = auth;
    this.me = rid();                 // this page's id in the city (a new one every visit)
    this.peers = new Map();          // their id -> { pc, dc, id (as the game sees it), info, st, open, at }
    this.seen = new Set();
    this.city = null; this.room = null; this.myInfo = null; this.stAt = 0;
    this.onchange = null;            // called when someone joins or leaves
  }
  get count() { let n = 0; for (const p of this.peers.values()) if (p.open) n++; return n; }
  list() { return [...this.peers.values()].filter(p => p.open && p.info).map(p => ({ id: p.id, name: p.info.name, code: p.info.code })); }

  // ---------- Appwrite: the introductions table ----------
  url(path) { const c = this.auth.cfg; return new URL(`${c.endpoint}/tablesdb/${c.db || 'partyverse'}/tables/ll_signal${path}`); }
  api(method, path, params) { return this.auth.client.call(method, this.url(path), { 'content-type': 'application/json', 'X-Appwrite-Project': this.auth.cfg.project }, params); }
  async post(kind, target, data) {
    const uid = (this.auth.user || this.auth.guestUser)?.$id;
    try {
      const row = await this.api('post', '/rows', { rowId: 'unique()', data: { room: this.city, sender: this.me, target: target || '', kind, data: data ? JSON.stringify(data) : '' },
        permissions: ['read("users")', ...(uid ? [`delete("user:${uid}")`] : [])] });
      (this.mine ||= []).push({ id: row.$id, at: Date.now() });
    } catch (e) { console.warn('[live] signal', kind, e?.message); }
  }
  async tidy(all) {      // remove this page's own old rows
    const keep = [];
    for (const r of this.mine || []) { if (all || Date.now() - r.at > 90e3) this.api('delete', `/rows/${r.id}`).catch(() => {}); else keep.push(r); }
    this.mine = keep;
  }
  async poll() {
    if (!this.city) return;
    let rows = [];
    try {
      const res = await this.api('get', '/rows', { queries: [q('equal', 'room', [this.city]), q('greaterThan', '$createdAt', [this.since]), q('orderAsc', '$createdAt'), JSON.stringify({ method: 'limit', values: [100] })] });
      rows = res.rows || [];
    } catch (e) { this.pollFails = (this.pollFails || 0) + 1; if (this.pollFails === 3) console.warn('[live] cannot read the city', e?.message); return; }
    this.pollFails = 0;
    for (const r of rows) {
      if (r.$createdAt > this.since) this.since = r.$createdAt;
      if (this.seen.has(r.$id) || r.sender === this.me) continue;
      this.seen.add(r.$id);
      if (r.target && r.target !== this.me) continue;
      let data = null; try { data = r.data ? JSON.parse(r.data) : null; } catch {}
      this.signal(r.sender, r.kind, data).catch(e => console.warn('[live] connect', e?.message));
    }
  }
  async signal(from, kind, data) {
    const p = this.peers.get(from);
    if (kind === 'here') {
      if (p || this.peers.size >= MAX_PEERS - 1) return;
      if (this.me < from) return this.offer(from);        // the smaller id calls; the other waits for the call
      this.post('here');                                   // make sure they see us too
    } else if (kind === 'offer') {
      if (p || this.peers.size >= MAX_PEERS - 1) return;
      const peer = this.make(from);
      peer.pc.ondatachannel = (e) => this.wire(peer, e.channel);
      await peer.pc.setRemoteDescription(data);
      await peer.pc.setLocalDescription(await peer.pc.createAnswer());
      this.post('answer', from, await this.gathered(peer.pc));
    } else if (kind === 'answer') {
      if (p && !p.answered) { p.answered = true; await p.pc.setRemoteDescription(data); }
    } else if (kind === 'bye') this.drop(from);
  }
  make(id) {
    const pc = new RTCPeerConnection({ iceServers: ICE });
    const peer = { key: id, pc, dc: null, id: 'R' + id.slice(0, 6), info: null, st: null, open: false, at: Date.now() };
    pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState)) this.drop(id); };
    this.peers.set(id, peer);
    setTimeout(() => { if (this.peers.get(id) === peer && !peer.open) this.drop(id); }, 50e3);   // couldn't connect: try again later
    return peer;
  }
  async offer(to) {
    const peer = this.make(to);
    this.wire(peer, peer.pc.createDataChannel('live', { ordered: true }));
    await peer.pc.setLocalDescription(await peer.pc.createOffer());
    this.post('offer', to, await this.gathered(peer.pc));
  }
  // send the whole description once the network addresses are known (simpler than sending them one at a time)
  gathered(pc) {
    return new Promise((res) => {
      const done = () => res({ type: pc.localDescription.type, sdp: pc.localDescription.sdp });
      if (pc.iceGatheringState === 'complete') return done();
      const t = setTimeout(done, 3000);
      pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); done(); } });
    });
  }
  wire(peer, dc) {
    peer.dc = dc;
    dc.onopen = () => { peer.open = true; this.sendTo(peer, { t: 'hi', ...this.myInfo }); };
    dc.onclose = () => this.drop(peer.key);
    dc.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } this.from(peer, m); };
  }
  drop(id) {
    const p = this.peers.get(id); if (!p) return;
    this.peers.delete(id);
    try { p.dc?.close(); } catch {} try { p.pc.close(); } catch {}
    if (p.info) { this.emit({ t: 'chat', sys: true, text: `${p.info.name} left the city` }); this.remix(); }
  }
  sendTo(p, m) { if (p.open && p.dc?.readyState === 'open') try { p.dc.send(JSON.stringify(m)); } catch {} }
  all(m) { for (const p of this.peers.values()) this.sendTo(p, m); }

  // ---------- joining a city ----------
  async join(city) {
    if (!this.auth.client || !(this.auth.user || this.auth.guestUser)) return false;
    if (city === this.city) return true;
    this.leave();
    this.city = city; this.since = new Date(Date.now() - 70e3).toISOString(); this.seen.clear();
    await this.post('here');
    this.poll();
    let n = 0;
    const loop = () => {
      if (this.city !== city) return;
      n++;
      this.poll();
      // keep saying we're here, for players who arrive later (about every 45 seconds)
      if (n < 24 ? n % 18 === 0 : n % 6 === 0) { this.post('here'); this.tidy(); }
      // quick at first, then gently (Appwrite's free plan counts every read); slow when the tab is hidden or the city is full
      this.timer = setTimeout(loop, document.hidden ? 30000 : this.peers.size >= MAX_PEERS - 1 ? 20000 : n < 24 ? 2500 : 7500);
    };
    this.timer = setTimeout(loop, 2500);
    return true;
  }
  leave() {
    if (!this.city) return;
    clearTimeout(this.timer);
    this.all({ t: 'bye' });
    for (const id of [...this.peers.keys()]) this.drop(id);
    this.tidy(true); this.city = null;
  }

  // ---------- mixing other players into the game ----------
  emit(m) { (this.net.handlers[m.t] || []).forEach(fn => fn(m)); }
  remix() { if (this.room) this.emit(this.mixRoom(this.room)); this.onchange?.(); }
  mixRoom(m) {
    const extra = [];
    for (const p of this.peers.values()) if (p.open && p.info) extra.push({ id: p.id, name: p.info.name, avatar: p.info.avatar, bot: false, wins: 0, level: p.info.level || 0, verified: !!p.info.verified, live: true });
    return extra.length ? { ...m, players: [...m.players, ...extra] } : m;
  }
  // what the page's own game sends, before the page sees it
  in(m) {
    if (m.t === 'room') {
      this.room = m;
      const meP = m.players.find(p => p.id === this.net.id);
      if (meP) {
        const info = { name: meP.name, avatar: meP.avatar, level: meP.level, verified: meP.verified, code: this.friendCode || '' };
        if (JSON.stringify(info) !== JSON.stringify(this.myInfo)) { this.myInfo = info; this.all({ t: 'hi', ...info }); }
      }
      return this.mixRoom(m);
    }
    if (m.t === 's') {
      const mine = m.l.find(e => e[0] === this.net.id);
      if (mine && performance.now() - this.stAt > 90) { this.stAt = performance.now(); this.all({ t: 'st', s: mine.slice(1) }); }
      const extra = [];
      for (const p of this.peers.values()) if (p.open && p.st && performance.now() - p.stAt < 5000) extra.push([p.id, ...p.st]);
      return extra.length ? { ...m, l: [...m.l, ...extra] } : m;
    }
    if (m.t === 'chat' && m.id === this.net.id) this.all({ t: 'chat', text: m.text, quick: m.quick, color: m.color });
    if (m.t === 'emote' && m.id === this.net.id) this.all({ t: 'emote', e: m.e });
    return m;
  }
  // what the page sends; returns true if it was for another player's browser
  out(m) {
    if (m.t !== 'car' || typeof m.to !== 'string' || m.to[0] !== 'R') return false;
    for (const p of this.peers.values()) if (p.id === m.to) this.sendTo(p, { t: 'car', k: m.k, why: m.why });
    return true;
  }
  // a message from another player's browser
  from(p, m) {
    switch (m.t) {
      case 'hi': {
        const first = !p.info;
        p.info = { name: String(m.name || 'Player').replace(/[<>]/g, '').slice(0, 16), avatar: m.avatar, level: m.level | 0, verified: !!m.verified, code: String(m.code || '').toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 6) };
        if (first) this.emit({ t: 'chat', sys: true, text: `${p.info.name} joined the city` });
        this.remix(); break;
      }
      case 'st': if (Array.isArray(m.s) && m.s.length <= 8 && m.s.slice(0, 5).every(Number.isFinite)) { p.st = m.s; p.stAt = performance.now(); } break;
      case 'chat': if (p.info && typeof m.text === 'string') this.emit({ t: 'chat', id: p.id, name: p.info.name, color: typeof m.color === 'string' ? m.color.slice(0, 9) : '#fff', text: m.text.replace(/[<>]/g, '').slice(0, 120), quick: !!m.quick }); break;
      case 'emote': if (p.info) this.emit({ t: 'emote', id: p.id, e: m.e | 0 }); break;
      case 'car': if (p.info) this.emit({ t: 'car', k: String(m.k), from: p.id, name: p.info.name, why: typeof m.why === 'string' ? m.why.slice(0, 80) : undefined }); break;
      case 'bye': this.drop(p.key); break;
    }
  }
}
