// PARTYVERSE server: static files + WebSocket rooms, matchmaking and show logic.
import 'dotenv/config';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { GAMES, MODES, planRound } from './games.js';
import { createSocial } from './social.js';
import QRCode from 'qrcode';
let social = null;     // created once the websocket server exists
import * as acct from './accounts.js';
import { sanitizeAvatar, randomAvatar, abilitiesOf, POWERS, powerOf, REWARDS, GIFT, GUEST_BANK_MAX, QUICK_CHAT } from '../public/js/catalog.js';
import { COIN_SPOTS } from '../public/js/levels/coinspots.js';
import { CITY_SPOTS, RING_FROM, RING_COUNT, CITY_SPAWN, spotNear, spotPos } from '../public/js/levels/citylayout.js';
// City Drive is the real map now: jobs pick real houses, shops and workplaces from OpenStreetMap tiles
import * as RW from '../public/js/real/compat.js';
const { JOBS, SHOP_ITEMS, OFFICE_TASKS } = RW;
// games with server-placed pickups: where they can appear, how many at once, how close you must be
const PICKUPS = {
  coinrush: { spots: COIN_SPOTS, n: 14, near: 4, value: () => Math.random() < 0.12 ? 5 : 1 },
  // City Drive is far too big to fill: coins and sky rings appear around wherever players are
  citydrive: { spots: CITY_SPOTS, n: 0, near: 9, value: (s) => s >= RING_FROM ? 3 : 1, kinds: {}, nearPlayers: true },   // no floating coins on the real map: you earn by working
};

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const THREE_DIR = path.join(ROOT, 'node_modules', 'three', 'build');
const ADDONS_DIR = path.join(ROOT, 'node_modules', 'three', 'examples', 'jsm');
const PORT = Number(process.env.PORT) || 3000;

const MAX_PLAYERS = 16;
const SHOW_SIZE = 10;            // fill with bots up to this many contestants
const QUICKPLAY_WAIT = 15000;    // public lobby countdown once a human is present
const TICK_MS = 66;              // state broadcast rate (~15 Hz)
const BOT_NAMES = ['Wobbles', 'Jellybean', 'Sprocket', 'Noodle', 'Pickles', 'Bubbles', 'Zippy', 'Gumdrop',
  'Tofu', 'Dumpling', 'Biscuit', 'Waffles', 'Sir Bonk', 'Marbles', 'Pudding', 'Kazoo'];

// ---------------- static file server ----------------
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.mp4': 'video/mp4', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };

const server = http.createServer((req, res) => {
  let url = decodeURIComponent(req.url.split('?')[0]);
  if (url === '/healthz') { res.writeHead(200); return res.end('ok'); }
  if (url === '/api/config') return json(res, acct.publicConfig());
  { const q = /^\/api\/qr\/([A-Z0-9]{6})\.svg$/.exec(url);   // QR code for a friend link (only our own links, so it can't be used as a general QR service)
    if (q) {
      const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0], host = String(req.headers.host || 'localhost').replace(/[^\w.:-]/g, '');
      QRCode.toString(`${proto}://${host}/play?friend=${q[1]}`, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0a0f1aff', light: '#ffffffff' } })
        .then(svg => { res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=86400' }); res.end(svg); }, () => { res.writeHead(500); res.end(); });
      return;
    } }
  if (url === '/api/stats') return json(res, { online: wss.clients.size, rooms: rooms.size });
  if (url === '/api/leaderboard') return acct.leaderboard().then(d => json(res, d), (e) => json(res, { error: e.message }, 500));
  let base = PUBLIC;
  if (url.startsWith('/lib/three/')) { base = THREE_DIR; url = url.slice('/lib/three'.length); }
  else if (url.startsWith('/lib/addons/')) { base = ADDONS_DIR; url = url.slice('/lib/addons'.length); }
  if (url === '/' && /[?&]room=/.test(req.url)) { res.writeHead(302, { Location: '/play' + req.url.slice(1) }); return res.end(); }   // old invite links
  if (url === '/play/') { res.writeHead(301, { Location: '/play' + (req.url.split('?')[1] ? '?' + req.url.split('?')[1] : '') }); return res.end(); }
  if (url === '/') url = '/index.html';
  if (url === '/play') url = '/play.html';
  const file = path.normalize(path.join(base, url));
  if (!file.startsWith(base)) { res.writeHead(403); return res.end(); }
  if (file.endsWith('.mp4')) {
    // videos stream with range requests, so they can seek and play on iPhone
    return fs.stat(file, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(404); return res.end('Not found'); }
      const head = { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Cache-Control': 'public, max-age=86400', 'Access-Control-Allow-Origin': '*', 'Cross-Origin-Resource-Policy': 'cross-origin' };
      const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
      if (!m) { res.writeHead(200, { ...head, 'Content-Length': st.size }); return fs.createReadStream(file).pipe(res); }
      let start = m[1] === '' ? Math.max(0, st.size - +m[2]) : +m[1], end = m[1] !== '' && m[2] !== '' ? Math.min(+m[2], st.size - 1) : st.size - 1;
      if (start > end || start >= st.size) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
      res.writeHead(206, { ...head, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': end - start + 1 });
      fs.createReadStream(file, { start, end }).pipe(res);
    });
  }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    const cache = file.endsWith('.woff2') ? 'public, max-age=31536000, immutable' : /\.(webp|jpg)$/.test(file) ? 'public, max-age=86400' : 'no-cache';   // fonts never change
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': cache });
    res.end(data);
  });
});

function json(res, data, code = 200) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' });
  res.end(JSON.stringify(data));
}

// ---------------- rooms ----------------
const rooms = new Map();   // code -> Room
let nextId = 1;

const now = () => Date.now();
const genCode = () => {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c;
  do { c = Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join(''); } while (rooms.has(c));
  return c;
};

class Room {
  constructor(isPublic) {
    this.code = genCode();
    this.isPublic = isPublic;
    this.players = new Map();     // id -> player (humans + bots)
    this.hostId = null;
    this.state = 'lobby';         // lobby | intro | playing | results | podium
    this.playlist = 'show';
    this.fillBots = true;
    this.autoStartAt = 0;
    this.round = null;
    this.show = null;
    this.timers = [];
    this.tick = setInterval(() => this.broadcastStates(), TICK_MS);
    rooms.set(this.code, this);
  }
  humans() { return [...this.players.values()].filter(p => !p.bot); }
  send(p, msg) { if (p.ws && p.ws.readyState === 1) p.ws.send(JSON.stringify(msg)); }
  broadcast(msg) { const s = JSON.stringify(msg); for (const p of this.humans()) if (p.ws.readyState === 1) p.ws.send(s); }
  later(ms, fn) { const t = setTimeout(fn, ms); this.timers.push(t); return t; }
  clearTimers() { this.timers.forEach(clearTimeout); this.timers = []; }

  info() {
    return {
      t: 'room', code: this.code, public: this.isPublic, hostId: this.hostId, state: this.state,
      playlist: this.playlist, fillBots: this.fillBots, autoStartAt: this.autoStartAt,
      players: [...this.players.values()].map(p => ({ id: p.id, name: p.name, avatar: p.avatar, bot: !!p.bot, wins: p.wins || 0, level: p.user ? acct.levelOf(p.user) : 0, verified: !!p.user })),
    };
  }
  sync() { this.broadcast(this.info()); }

  add(p) {
    p.room = this;
    p.state = null;
    this.players.set(p.id, p);
    if (!this.hostId) this.hostId = p.id;
    this.send(p, this.info());
    this.broadcast({ t: 'chat', sys: true, text: `${p.name} joined` });
    if (this.state === 'lobby') this.maybeAutoStart();
    else if (this.round && GAMES[this.round.game]?.free && !this.round.ended) {
      // free roam: drop straight into the city
      const r = this.round;
      if (!r.participants.includes(p.id)) r.participants.push(p.id);
      r.status.set(p.id, 'alive'); r.scores.set(p.id, r.scores.get(p.id) || 0); this.show?.alive.add(p.id);
      this.send(p, this.roundIntroMsg());
      for (const q of this.players.values()) if (q !== p) this.send(q, { t: 'joinRound', id: p.id });
    }
    else if (this.round) this.send(p, this.roundIntroMsg()); // late joiner spectates
    this.sync();
    social?.roomChanged(p);
  }

  remove(p) {
    this.players.delete(p.id);
    if (p.room === this) p.room = null;
    social?.roomChanged(p);
    for (const q of this.players.values()) if (!q.bot) social?.roomChanged(q);
    if (this.round) {
      const r = this.round.status.get(p.id);
      if (r === 'alive') this.round.status.set(p.id, 'left');
    }
    if (this.humans().length === 0) return this.destroy();
    if (this.hostId === p.id) {
      this.hostId = this.humans()[0].id;
      // bots follow the host
      for (const b of this.players.values()) if (b.bot) b.owner = this.hostId;
    }
    this.broadcast({ t: 'chat', sys: true, text: `${p.name} left` });
    this.sync();
    if (this.round) this.checkRoundEnd();
  }

  destroy() {
    this.clearTimers();
    clearInterval(this.tick);
    rooms.delete(this.code);
  }

  maybeAutoStart() {
    if (!this.isPublic || this.state !== 'lobby') return;
    const h = this.humans().length;
    if (h === 0) return;
    if (!this.autoStartAt) {
      this.autoStartAt = now() + QUICKPLAY_WAIT;
      this.later(QUICKPLAY_WAIT, () => { if (this.state === 'lobby') this.startShow(); });
    }
    if (h >= SHOW_SIZE && this.autoStartAt - now() > 4000) {
      this.clearTimers();
      this.autoStartAt = now() + 4000;
      this.later(4000, () => { if (this.state === 'lobby') this.startShow(); });
    }
  }

  // ---------- show flow ----------
  startShow() {
    if (this.state !== 'lobby') return;
    this.clearTimers();
    this.autoStartAt = 0;
    // remove stale bots, add fresh ones
    for (const [id, p] of this.players) if (p.bot) this.players.delete(id);
    const humans = this.humans();
    if (this.fillBots) {
      const need = Math.max(0, (this.playlist === 'citydrive' ? 3 : SHOW_SIZE) - humans.length);
      const names = [...BOT_NAMES].sort(() => Math.random() - 0.5);
      for (let i = 0; i < need; i++) {
        const id = 'b' + (nextId++);
        this.players.set(id, {
          id, bot: true, owner: this.hostId, name: names[i % names.length],
          avatar: randomAvatar(), skill: 0.6 + Math.random() * 0.4,
        });
      }
    }
    this.show = { alive: new Set(this.players.keys()), roundIndex: 0, played: [], maxRounds: 5 };
    for (const p of humans) if (p.user) { p.user.shows++; acct.save(p.user); }
    this.sync();
    this.nextRound();
  }

  nextRound() {
    const s = this.show;
    // drop anyone who disconnected
    for (const id of s.alive) if (!this.players.has(id)) s.alive.delete(id);
    if (s.alive.size <= 1 && s.roundIndex > 0) return this.podium([...s.alive][0]);
    if (s.alive.size === 0) return this.toLobby();
    const plan = planRound({ roundIndex: s.roundIndex, aliveCount: s.alive.size, maxRounds: s.maxRounds, played: s.played, playlist: this.playlist });
    const g = GAMES[plan.game];
    s.played.push(plan.game);
    const startAt = now() + 6500;
    this.round = {
      index: s.roundIndex, game: plan.game, type: g.type, final: plan.final, qualify: plan.qualify, twist: plan.twist,
      seed: Math.floor(Math.random() * 1e9), startAt, endAt: startAt + g.duration * 1000,
      participants: [...s.alive], status: new Map([...s.alive].map(id => [id, 'alive'])),
      finishOrder: [], outOrder: [], tiles: new Map(), ended: false,
      scores: new Map([...s.alive].map(id => [id, 0])), coins: new Map(), coinSeq: 0,
      bomb: { holders: new Set(), fuseAt: 0, wave: 0, gotAt: new Map(), lastFrom: new Map() },
    };
    this.state = 'intro';
    this.broadcast(this.roundIntroMsg());
    this.sync();
    this.later(startAt - now(), () => { this.state = 'playing'; this.sync(); this.startGameLogic(); });
    this.later(this.round.endAt - now(), () => this.endRound('time'));
  }

  roundIntroMsg() {
    const r = this.round;
    return {
      t: 'roundIntro', game: r.game, type: r.type, final: r.final, qualify: r.qualify, seed: r.seed,
      round: r.index + 1, startAt: r.startAt, endAt: r.endAt, participants: r.participants,
      playlist: this.playlist, twist: r.twist, mode: MODES[this.playlist]?.name || null,
      bots: r.participants.filter(id => this.players.get(id)?.bot).map(id => ({ id, skill: this.players.get(id).skill })),
      tiles: [...r.tiles.entries()],
      status: [...r.status.entries()],
      coins: [...r.coins.entries()].map(([c, k]) => [c, k.spot, k.value]),
      scores: [...r.scores.entries()],
      bomb: { holders: [...r.bomb.holders], fuseAt: r.bomb.fuseAt },
    };
  }

  // ---------- per-game server logic ----------
  startGameLogic() {
    const r = this.round;
    if (!r) return;
    const P = PICKUPS[r.game];
    if (P) { if (P.kinds) { for (const [k, [, , n]] of Object.entries(P.kinds)) for (let i = 0; i < n; i++) this.spawnCoin(k); } else for (let i = 0; i < P.n; i++) this.spawnCoin(); }
    if (r.game === 'bombtag') this.startBombWave(18);
    if (P?.nearPlayers) this.recycleCoins();
  }
  // City Drive: coins left far behind everyone move to where people are now
  recycleCoins() {
    const r = this.round, P = r && PICKUPS[r.game];
    if (!P || r.ended) return;
    const ps = [...this.players.values()].filter(p => p.state && !p.bot).map(p => p.state);
    if (ps.length) for (const [c, k] of r.coins) {
      const sp = spotPos(k.spot); if (!sp) continue;
      if (ps.every(s => Math.hypot(s[0] - sp[0], s[2] - sp[2]) > 650)) { r.coins.delete(c); this.broadcast({ t: 'coinGone', c }); this.spawnCoin(k.spot >= RING_FROM ? 'ring' : 'coin'); }
    }
    for (const [kind, [, , n]] of Object.entries(P.kinds)) { const have = [...r.coins.values()].filter(k => (k.spot >= RING_FROM) === (kind === 'ring')).length; for (let i = have; i < n; i++) this.spawnCoin(kind); }
    this.later(8000, () => this.recycleCoins());
  }
  // pay a player for work in the city
  pay(p, coins, label) {
    if (!p || p.bot || coins <= 0) return;
    if (p.user) { acct.bank(p.user, coins); this.send(p, { t: 'reward', coins, xp: 0, labels: [label], levelUp: 0, profile: acct.publicProfile(p.user), quiet: true }); }
    else { p.pending = Math.min(GUEST_BANK_MAX, (p.pending || 0) + coins); this.send(p, { t: 'reward', guest: true, coins, xp: 0, labels: [label], levelUp: 0, pending: p.pending, quiet: true }); }
  }
  spawnCoin(kind = 'coin') {
    const r = this.round, P = r && PICKUPS[r.game];
    if (!P || r.ended) return;
    if (P.nearPlayers) {
      const used = new Set([...r.coins.values()].map(k => k.spot));
      const ps = [...this.players.values()].filter(p => p.state && !p.bot), anchor = ps.length ? ps[Math.floor(Math.random() * ps.length)].state : [CITY_SPAWN.x, 0, CITY_SPAWN.z];
      const spot = spotNear(kind, anchor[0], anchor[2], kind === 'ring' ? 7 : 5);
      if (spot == null || used.has(spot)) return;
      const c = ++r.coinSeq, value = P.value(spot);
      r.coins.set(c, { spot, value });
      this.broadcast({ t: 'coinSpawn', c, s: spot, v: value });
      return;
    }
    const used = new Set([...r.coins.values()].map(k => k.spot));
    const [lo, hi] = P.kinds ? P.kinds[kind] : [0, P.spots.length];
    const free = []; for (let i = lo; i < hi; i++) if (!used.has(i)) free.push(i);
    if (!free.length) return;
    const spot = free[Math.floor(Math.random() * free.length)];
    const c = ++r.coinSeq, value = P.value(spot);
    r.coins.set(c, { spot, value });
    this.broadcast({ t: 'coinSpawn', c, s: spot, v: value });
  }
  startBombWave(fuseSecs) {
    const r = this.round;
    if (!r || r.ended) return;
    const alive = this.aliveIds();
    if (alive.length <= r.qualify) return;
    const n = Math.max(1, Math.floor(alive.length / 4));
    const b = r.bomb;
    b.holders = new Set(alive.sort(() => Math.random() - 0.5).slice(0, n));
    b.fuseAt = now() + fuseSecs * 1000;
    b.wave++;
    const wave = b.wave;
    for (const id of b.holders) b.gotAt.set(id, now());
    this.broadcast({ t: 'bomb', holders: [...b.holders], fuseAt: b.fuseAt, wave });
    this.later(fuseSecs * 1000, () => this.bombExplode(wave));
  }
  bombExplode(wave) {
    const r = this.round;
    if (!r || r.ended || r.bomb.wave !== wave) return;
    const boom = [...r.bomb.holders].filter(id => r.status.get(id) === 'alive');
    r.bomb.holders.clear(); r.bomb.fuseAt = 0;
    this.broadcast({ t: 'bomb', holders: [], fuseAt: 0, boom });
    for (const id of boom) this.onOut(id);
    if (!r.ended) this.later(2500, () => { if (this.round === r) this.startBombWave(Math.max(10, 18 - r.bomb.wave * 2)); });
  }
  quest(p, key, n = 1) {
    if (!p || p.bot || !p.user) return;
    const done = acct.questProgress(p.user, key, n);
    this.send(p, { t: 'quests', quests: p.user.quests, done, profile: acct.publicProfile(p.user) });
  }

  aliveIds() { return [...this.round.status].filter(([, s]) => s === 'alive').map(([id]) => id); }

  onFinish(id) {
    const r = this.round;
    if (!r || r.ended || this.state !== 'playing' || r.type !== 'race' || r.status.get(id) !== 'alive') return;
    r.status.set(id, 'finished');
    r.finishOrder.push(id);
    this.broadcast({ t: 'finished', id, place: r.finishOrder.length });
    this.checkRoundEnd();
  }

  onOut(id) {
    const r = this.round;
    if (!r || r.ended || this.state !== 'playing' || r.type !== 'survival' || r.status.get(id) !== 'alive') return;
    r.status.set(id, 'out');
    r.outOrder.push(id);
    this.broadcast({ t: 'out', id, alive: this.aliveIds().length });
    if (r.game === 'bombtag' && r.bomb.holders.delete(id) && r.bomb.holders.size === 0 && r.bomb.fuseAt) {
      // the last bomb carrier fell off: hand the bomb to someone else so the wave keeps going
      const alive = this.aliveIds();
      if (alive.length > r.qualify) {
        const nid = alive[Math.floor(Math.random() * alive.length)];
        r.bomb.holders.add(nid); r.bomb.gotAt.set(nid, now());
        this.broadcast({ t: 'bomb', holders: [nid], fuseAt: r.bomb.fuseAt });
      }
    }
    this.checkRoundEnd();
  }

  checkRoundEnd() {
    const r = this.round;
    if (!r || r.ended) return;
    if (r.type === 'race') {
      const stillRacing = this.aliveIds().length;
      if (r.finishOrder.length >= r.qualify || stillRacing === 0) this.endRound('done');
    } else if (r.type === 'score') {
      // score games end on the timer
    } else {
      if (this.aliveIds().length <= r.qualify) this.endRound('done');
    }
  }

  endRound(reason) {
    const r = this.round;
    if (!r || r.ended) return;
    r.ended = true;
    this.clearTimers();
    let qualified;
    if (r.type === 'race') qualified = r.finishOrder.slice(0, r.qualify);
    else if (r.type === 'score') {
      qualified = r.participants.filter(id => this.players.has(id))
        .sort((a, b) => (r.scores.get(b) || 0) - (r.scores.get(a) || 0) || Math.random() - 0.5).slice(0, r.qualify);
    } else {
      qualified = this.aliveIds();
      // everyone fell at once: the ones who lasted longest go through
      if (!qualified.length && r.outOrder.length) qualified = r.outOrder.slice(-r.qualify).reverse();
    }
    qualified = qualified.filter(id => this.players.has(id));
    const eliminated = r.participants.filter(id => !qualified.includes(id));
    this.show.alive = new Set(qualified);
    this.show.roundIndex++;
    this.state = 'results';
    this.broadcast({ t: 'roundEnd', reason, qualified, eliminated, game: r.game, scores: r.type === 'score' ? [...r.scores.entries()] : null });
    for (const id of r.participants) {
      const p = this.players.get(id);
      if (!p || p.bot) continue;
      if (!p.user) { this.guestReward(p, qualified.includes(id) ? ['playRound', 'qualify'] : ['playRound']); continue; }
      p.user.rounds++;
      const keys = ['playRound'];
      if (qualified.includes(id)) { keys.push('qualify'); p.user.qualified++; }
      this.reward(p, keys);
      this.quest(p, 'play3');
      if (qualified.includes(id)) {
        this.quest(p, 'qualify2');
        if (r.type === 'race') this.quest(p, 'race1');
        if (r.game === 'lava') this.quest(p, 'lava1');
      }
    }
    this.sync();
    this.later(5500, () => {
      if (r.final || qualified.length <= 1) {
        // race finals crown the first finisher; survival finals the last standing
        this.podium(qualified[0]);
      } else this.nextRound();
    });
  }

  podium(winnerId) {
    this.clearTimers();
    this.round = null;
    this.state = 'podium';
    const w = this.players.get(winnerId);
    if (w) w.wins = (w.wins || 0) + 1;
    if (w && w.user) { w.user.wins++; this.reward(w, ['winShow']); this.quest(w, 'win1'); }
    else if (w && !w.bot) this.guestReward(w, ['winShow']);
    this.broadcast({ t: 'podium', winner: winnerId || null, name: w ? w.name : null });
    this.sync();
    this.later(7000, () => this.toLobby());
  }

  toLobby() {
    this.clearTimers();
    this.round = null;
    this.show = null;
    this.state = 'lobby';
    for (const [id, p] of this.players) if (p.bot) this.players.delete(id);
    this.broadcast({ t: 'lobby' });
    this.sync();
    this.maybeAutoStart();
  }

  // Guests earn coins too; they're held on the connection and banked when they sign in.
  guestReward(p, keys) {
    const coins = keys.reduce((a, k) => a + (REWARDS[k]?.coins || 0), 0);
    p.pending = Math.min(GUEST_BANK_MAX, (p.pending || 0) + coins);
    this.send(p, { t: 'reward', guest: true, coins, xp: 0, labels: keys.map(k => REWARDS[k].label), levelUp: 0, pending: p.pending });
  }
  reward(p, keys) {
    const r = acct.award(p.user, keys, abilitiesOf(p.avatar));
    this.send(p, { t: 'reward', ...r, profile: acct.publicProfile(p.user) });
    if (r.levelUp) this.sync();
  }

  // ---------- realtime ----------
  broadcastStates() {
    if (this.players.size === 0) return;
    const list = [];
    for (const p of this.players.values()) if (p.state) list.push(p.car || p.home ? [p.id, ...p.state, p.car || 0, p.home || 0] : [p.id, ...p.state]);
    if (list.length) this.broadcast({ t: 's', l: list, n: now() });
  }
}

// ---------------- connections ----------------
const wss = new WebSocketServer({ server, path: '/ws' });
const clean = (s, n) => String(s || '').replace(/[<>]/g, '').trim().slice(0, n);
// Chat filter: masks swear words (also with symbols swapped in, like sh1t) and links.
const BAD = ['fuck', 'shit', 'bitch', 'cunt', 'pussy', 'asshole', 'slut', 'whore', 'nigg', 'retard', 'wank', 'twat', 'porn'];   // caught inside words
const BAD_WORD = ['sex', 'dick', 'cock', 'fag', 'kys', 'prick', 'bastard', 'tits'];                                               // whole words only
const LEET = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's', '!': 'i' };
function filterChat(text) {
  if (!text) return '';
  text = text.replace(/\b(?:https?:\/\/|www\.)\S+/gi, '***').replace(/\S+\.(?:com|net|org|gg|io|xyz|ru)\b\S*/gi, '***');
  return text.split(/(\s+)/).map(w => {
    const n = w.toLowerCase().replace(/[013457@$!]/g, c => LEET[c]).replace(/[^a-z]/g, '');
    const c = n.replace(/(.)\1+/g, '$1'), hit = (x) => BAD.some(b => x.includes(b) || x.includes(b.replace(/(.)\1+/g, '$1'))) || BAD_WORD.some(b => x === b || x === b + 's');
    return n && (hit(n) || hit(c)) ? '*'.repeat(Math.min(w.length, 8)) : w;
  }).join('');
}

social = createSocial({ wss, acct, GAMES, clean });
wss.on('connection', (ws) => {
  const p = { id: 'p' + (nextId++), ws, name: 'Player', avatar: randomAvatar(), room: null, wins: 0, user: null };
  const sendMe = (m) => ws.readyState === 1 && ws.send(JSON.stringify(m));
  const sendProfile = () => sendMe({ t: 'profile', profile: acct.publicProfile(p.user), avatar: p.avatar });
  ws.send(JSON.stringify({ t: 'welcome', id: p.id }));

  const owns = (id) => {
    if (id === p.id) return true;
    const b = p.room?.players.get(id);
    return !!(b && b.bot && b.owner === p.id);
  };

  ws.player = p;
  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    const room = p.room;
    if (social.handle(p, m)) return;
    switch (m.t) {
      case 'ping': ws.send(JSON.stringify({ t: 'pong', c: m.c, s: now() })); break;
      case 'hello':
        if (!p.user) p.name = clean(m.name, 16) || 'Player';          // signed-in players use their account name
        if (m.avatar) p.avatar = sanitizeAvatar(m.avatar, acct.access(p.user));
        if (room) room.sync();
        social.hello(p, m);
        break;
      case 'auth': {
        if (!acct.enabled) return sendMe({ t: 'error', text: 'Accounts are not configured on this server' });
        acct.verifyJWT(m.jwt).then(async (user) => {
          const { profile, rewards } = await acct.loadProfile(user);
          // one live connection per account keeps coin/xp writes consistent
          for (const c of wss.clients) if (c !== ws && c.player?.user?.id === user.$id) { c.player.user = null; c.send(JSON.stringify({ t: 'signedOutElsewhere' })); }
          p.user = profile;
          p.name = profile.username;
          p.avatar = profile.avatar;
          sendProfile();
          social.authed(p);
          if (p.pending > 0) { acct.bank(profile, p.pending); rewards.push({ ...REWARDS.guest, coins: p.pending }); p.pending = 0; }
          if (rewards.length) sendMe({ t: 'reward', coins: rewards.reduce((a, r) => a + r.coins, 0), xp: 0, labels: rewards.map(r => r.label), levelUp: 0, profile: acct.publicProfile(profile) });
          if (p.room) p.room.sync();
        }).catch((e) => { console.error('[auth]', e.message); sendMe({ t: 'authFailed', text: 'Sign-in could not be verified' }); });
        break;
      }
      case 'logout':
        p.user = null;
        p.avatar = sanitizeAvatar(m.avatar || p.avatar, acct.access(null));
        sendProfile();
        if (room) room.sync();
        social.loggedOut(p, m);
        break;
      case 'saveAvatar':
        p.avatar = sanitizeAvatar(m.avatar, acct.access(p.user));
        if (p.user) { p.user.avatar = p.avatar; acct.save(p.user); }
        sendProfile();
        if (room) room.sync();
        break;
      case 'buy': {
        if (!p.user) return sendMe({ t: 'error', text: 'Sign in to buy items' });
        const err = acct.buy(p.user, String(m.slot), String(m.id));
        if (err) return sendMe({ t: 'error', text: err });
        sendMe({ t: 'bought', slot: m.slot, id: m.id });
        sendProfile();
        break;
      }
      case 'rename':
        if (!p.user) break;
        p.user.username = clean(m.name, 16) || p.user.username;
        p.name = p.user.username;
        acct.save(p.user);
        sendProfile();
        if (room) room.sync();
        break;
      case 'quick': {
        const no = social.canQuick(p);
        if (no) return sendMe({ t: 'error', text: no });
        if (room) room.remove(p);
        const mode = m.mode === 'drive' ? 'citydrive' : MODES[m.mode] ? m.mode : 'show';
        let r = [...rooms.values()].find(r => r.isPublic && r.playlist === mode && r.state === 'lobby' && r.humans().length < MAX_PLAYERS);
        if (!r) { r = new Room(true); r.playlist = mode; }
        r.add(p);
        break;
      }
      case 'create': {
        if (social.overLimit(p)) return sendMe({ t: 'error', text: "Today's play time is used up. Ask a parent for more time." });
        if (room) room.remove(p);
        { const nr = new Room(false); if (MODES[m.playlist] || GAMES[m.playlist]) nr.playlist = m.playlist; nr.add(p); }
        break;
      }
      case 'join': {
        const r = rooms.get(clean(m.code, 4).toUpperCase());
        if (!r) return ws.send(JSON.stringify({ t: 'error', text: 'Room not found' }));
        if (r.humans().length >= MAX_PLAYERS) return ws.send(JSON.stringify({ t: 'error', text: 'Room is full' }));
        const no = social.canJoin(p, r);
        if (no) return sendMe({ t: 'error', text: no });
        if (room) room.remove(p);
        r.add(p);
        break;
      }
      case 'leave':
        if (room) room.remove(p);
        p.room = null;
        ws.send(JSON.stringify({ t: 'left' }));
        break;
      case 'settings':
        if (room && room.hostId === p.id && room.state === 'lobby') {
          if (MODES[m.playlist] || GAMES[m.playlist]) room.playlist = m.playlist;
          if (typeof m.fillBots === 'boolean') room.fillBots = m.fillBots;
          room.sync();
        }
        break;
      case 'start':
        if (room && room.hostId === p.id && room.state === 'lobby') room.startShow();
        break;
      case 'st': {
        if (!room) return;
        if (Array.isArray(m.p)) {
          p.state = [...m.p.slice(0, 3).map(Number), Number(m.r) || 0, m.a | 0];
          // City Drive: your car, when you're out of it (parked, sent somewhere, summoned or driven remotely)
          p.car = Array.isArray(m.c) && m.c.length === 5 && m.c.every(Number.isFinite) ? m.c.map(Number) : null;
          // and which house is your home (so friends can knock on your door)
          p.home = typeof m.hm === 'string' && /^h-?\d{1,6}_-?\d{1,6}$/.test(m.hm) ? m.hm : null;
        }
        if (Array.isArray(m.b)) for (const b of m.b) {
          if (owns(b[0]) && b[0] !== p.id) {
            const bot = room.players.get(b[0]);
            if (bot) bot.state = b.slice(1, 6).map(Number);
          }
        }
        break;
      }
      case 'finish': if (room && owns(m.id)) room.onFinish(m.id); break;
      case 'out': if (room && owns(m.id)) room.onOut(m.id); break;
      case 'tile': {
        const r = room?.round;
        if (!r || room.state !== 'playing' || r.game !== 'tiledrop') return;
        const i = m.i | 0;
        if (!r.tiles.has(i)) {
          const at = now() + 900;
          r.tiles.set(i, at);
          room.broadcast({ t: 'tile', i, at });
        }
        break;
      }
      case 'hit': {
        if (!room || !owns(m.from)) return;
        const target = room.players.get(m.id);
        if (!target) return;
        const dest = target.bot ? room.players.get(target.owner) : target;
        const attacker = room.players.get(m.from);
        const power = attacker && !attacker.bot ? abilitiesOf(attacker.avatar).hitPower : 1;   // from real items, not the client
        if (dest) room.send(dest, { t: 'hit', id: m.id, from: m.from, d: m.d, p: power });
        const r = room.round;
        if (r && r.game === 'coinrush' && room.state === 'playing') {        // dive hits steal coins
          const n = Math.min(2, r.scores.get(m.id) || 0);
          if (n > 0) {
            r.scores.set(m.id, r.scores.get(m.id) - n); r.scores.set(m.from, (r.scores.get(m.from) || 0) + n);
            room.broadcast({ t: 'scores', s: [[m.id, r.scores.get(m.id)], [m.from, r.scores.get(m.from)]], steal: { from: m.from, to: m.id, n } });
          }
        }
        break;
      }
      case 'power': {
        if (!room || !owns(m.id) || !POWERS[m.kind]) return;
        const who = room.players.get(m.id);
        if (!who) return;
        const allowed = who.bot ? 'dash' : powerOf(who.avatar);
        if (m.kind !== allowed) return;                     // you can only use the power your items give you
        who.powerAt ??= 0;
        if (!m.impact) {
          if (now() - who.powerAt < POWERS[m.kind].cd * 1000 * 0.75) return;   // cooldown (with lag slack)
          who.powerAt = now();
          room.quest(who, 'power5');
        }
        if (POWERS[m.kind].targets && Array.isArray(m.targets)) {
          for (const tg of m.targets.slice(0, 16)) {
            const target = room.players.get(tg.id);
            if (!target || (room.round && room.round.status.get(tg.id) !== 'alive' && room.state !== 'lobby')) continue;
            const dest = target.bot ? room.players.get(target.owner) : target;
            if (dest) room.send(dest, { t: 'fx', kind: m.kind, id: tg.id, from: m.id, d: tg.d });
          }
        }
        const vfx = JSON.stringify({ t: 'power', id: m.id, kind: m.kind, p: m.p, to: m.to, impact: !!m.impact });
        for (const h of room.humans()) if (h !== p && h.ws.readyState === 1) h.ws.send(vfx);
        break;
      }
      case 'tag': {
        const r = room?.round;
        if (!r || r.game !== 'bombtag' || room.state !== 'playing' || !owns(m.from)) return;
        const b = r.bomb, t = now();
        if (!b.holders.has(m.from) || b.holders.has(m.to) || r.status.get(m.to) !== 'alive') return;
        if ((b.gotAt.get(m.from) || 0) > t - 600) return;                                   // just caught it
        if (b.lastFrom.get(m.from) === m.to && (b.gotAt.get(m.from) || 0) > t - 3000) return;  // no instant tag-backs
        const A = room.players.get(m.from)?.state, B = room.players.get(m.to)?.state;
        if (A && B && Math.hypot(A[0] - B[0], A[2] - B[2]) > 3.5) return;                     // must actually be close
        b.holders.delete(m.from); b.holders.add(m.to); b.gotAt.set(m.to, t); b.lastFrom.set(m.to, m.from);
        room.broadcast({ t: 'bomb', holders: [...b.holders], fuseAt: b.fuseAt, pass: [m.from, m.to] });
        room.quest(room.players.get(m.from), 'tag3');
        break;
      }
      case 'coin': {
        const r = room?.round;
        const P = r && PICKUPS[r.game];
        if (!P || room.state !== 'playing' || !owns(m.id) || r.status.get(m.id) !== 'alive') return;
        const k = r.coins.get(m.c);
        if (!k) return;
        const st = room.players.get(m.id)?.state, [x, , z] = P.spots[k.spot];
        if (st && Math.hypot(st[0] - x, st[2] - z) > P.near) return;                          // must be near the pickup
        r.coins.delete(m.c);
        r.scores.set(m.id, (r.scores.get(m.id) || 0) + k.value);
        room.broadcast({ t: 'coinTaken', c: m.c, by: m.id, score: r.scores.get(m.id), v: k.value });
        room.quest(room.players.get(m.id), 'coins10', k.value);
        const kind = P.kinds ? Object.entries(P.kinds).find(([, [lo, hi]]) => k.spot >= lo && k.spot < hi)[0] : 'coin';
        room.later(kind === 'coin' ? 1200 : 2500, () => room.spawnCoin(kind));
        break;
      }
      case 'job': {
        // City Drive shifts: the server picks the stops and checks you actually got there
        const r = room?.round, st = p.state;
        if (!r || r.game !== 'citydrive' || room.state !== 'playing' || !st) return;
        const near = (s, R) => Math.min(Math.hypot(st[0] - s.x, st[2] - s.z), Math.hypot(st[0] - s.kx, st[2] - s.kz)) < R;
        const state = (extra = {}) => ({ t: 'jobState', active: !!p.shift, ...(p.shift ? { job: p.shift.job, stops: p.shift.stops, i: p.shift.i, earned: p.shift.earned } : {}), ...extra });
        if (m.a === 'quit') { p.shift = null; return sendMe(state()); }
        if (m.a === 'start') {
          const J = JOBS[m.job]; if (!J || p.jobLoading) return;
          p.jobLoading = true;
          (async () => { try { await RW.ready; await RW.map.around(st[0], st[2], 1700);
          const { workplaceOf, kerbOf, placesNear, LANDMARK_PLACES, randomHouseNear, randomShopNear } = RW;
          const wp = workplaceOf(J.id, st[0], st[2]);
          if (!wp || Math.min(Math.hypot(st[0] - wp.x, st[2] - wp.z), Math.hypot(st[0] - kerbOf(wp).x, st[2] - kerbOf(wp).z)) > 35) return sendMe({ t: 'jobState', err: `Go to ${wp?.name || 'your workplace'} to start a shift` });
          const stops = []; let at = { x: wp.x, z: wp.z };
          const stop = (h, kind, label, icon, base, per) => { const k = kerbOf(h), d = Math.hypot(h.x - at.x, h.z - at.z); at = h; return { x: h.x, z: h.z, kx: k.x, kz: k.z, side: 0, kind, label, icon, address: h.address, district: h.district, pay: kind === 'pickup' ? 0 : Math.round(base + d / per) }; };
          if (J.id === 'delivery') for (let n = 0; n < J.stops; n++) { const h = randomHouseNear(at.x, at.z, 300, 1500); if (h) stops.push(stop(h, 'drop', `Parcel for ${h.address}`, '📦', 16, 110)); }
          else if (J.id === 'postie') for (let n = 0; n < J.stops; n++) { const h = randomHouseNear(at.x, at.z, 60, 380); if (h) stops.push(stop(h, 'drop', `Letters for ${h.address}`, '✉️', 12, 45)); }
          else if (J.id === 'taxi') for (let n = 0; n < J.stops; n++) {
            const a = randomShopNear(at.x, at.z, 200, 900); if (!a) continue; const who = ['Amara', 'Oliver', 'Priya', 'George', 'Mei', 'Kwame', 'Sophie', 'Ravi', 'Isla', 'Zara'][Math.floor(Math.random() * 10)];
            stops.push(stop(a, 'pickup', `Pick up ${who} outside ${a.name}`, '🙋', 0, 1));
            const b = randomShopNear(a.x, a.z, 700, 1600); if (b) stops.push(stop(b, 'drop', `Drop ${who} at ${b.name}`, '🚕', 18, 85));
          }
          else if (J.id === 'bus') for (let n = 0; n < J.stops; n++) { const s2 = randomShopNear(at.x, at.z, 300, 700); if (s2) stops.push(stop(s2, 'drop', `Bus stop outside ${s2.name}`, '🚏', 10, 100)); }
          else if (J.id === 'pizza') for (let n = 0; n < J.stops; n++) { const h = randomHouseNear(wp.x, wp.z, 200, 900); if (h) stops.push(stop(h, 'drop', `Pizza for ${h.address}`, '🍕', 14, 90)); }
          else if (J.id === 'barista') for (let n = 0, t = 0; n < J.stops && t < 30; t++) { const s2 = randomShopNear(wp.x, wp.z, 60, 300); if (s2 && s2.id !== wp.id && !stops.some(q => q.label.endsWith(s2.name))) { stops.push(stop(s2, 'drop', `Coffee order for ${s2.name}`, '☕', 10, 40)); at = { x: wp.x, z: wp.z }; n++; } }
          else if (J.id === 'tour') { const sights = LANDMARK_PLACES.filter(q => q.id !== wp.id && Math.hypot(q.x - wp.x, q.z - wp.z) < 9000).sort(() => Math.random() - 0.5); for (const s2 of sights.slice(0, J.stops)) stops.push(stop(s2, 'drop', `Show your tourists ${s2.name}`, '📸', 22, 120)); }
          else if (J.id === 'tech') { const cs = placesNear(wp.x, wp.z, 'supercharger', 7, 14).slice(1).sort(() => Math.random() - 0.5); for (const s2 of cs.slice(0, J.stops)) stops.push(stop(s2, 'drop', `Fix the stalls at ${s2.name}`, '🔧', 20, 110)); }
          else if (J.id === 'dogs') {
            const h = randomHouseNear(wp.x, wp.z, 60, 380), dog = ['Biscuit', 'Pepper', 'Luna', 'Max', 'Bramble', 'Rocket', 'Daisy', 'Teddy'][Math.floor(Math.random() * 8)];
            if (h) { stops.push(stop(h, 'pickup', `Collect ${dog} from ${h.address}`, '🐕', 0, 1)); stops.push(stop(wp, 'drop', `Walk ${dog} to ${wp.name}`, '🌳', 16, 40)); stops.push(stop(h, 'drop', `Take ${dog} home to ${h.address}`, '🏠', 14, 40)); }
          }
          else if (J.id === 'office') {
            // tasks at your desk in the office tower: each one is a stop at the building, and takes a while
            const k = kerbOf(wp), tasks = OFFICE_TASKS.slice().sort(() => Math.random() - 0.5).slice(0, J.stops);
            for (const [task, icon, label] of tasks) stops.push({ x: wp.x, z: wp.z, kx: k.x, kz: k.z, side: 0, kind: 'task', task, label, icon, address: wp.address, district: '', pay: 18 + Math.floor(Math.random() * 10), office: wp.id });
          }
          if (!stops.length) return sendMe({ t: 'jobState', err: 'No work right now. Try again in a moment' });
          p.shift = { job: J.id, stops, i: 0, earned: 0, at: now(), from: [st[0], st[2]] };
          return sendMe(state());
          } catch (e) { console.error('job start', e); sendMe({ t: 'jobState', err: 'Could not load the map for this job. Try again' }); } finally { p.jobLoading = false; if (RW.map.tiles.size > 80) RW.map.prune([...room.players.values()].filter(q => q.state).map(q => ({ x: q.state[0], z: q.state[2] })), 6000); } })();
          return;
        }
        if (m.a === 'arrive') {
          const s = p.shift; if (!s) return;
          const cur = s.stops[s.i]; if (!cur || !near(cur, 16)) return;
          if (JOBS[s.job].foot && (st[4] & 64)) return sendMe({ t: 'jobState', err: `${JOBS[s.job].name}s work on foot. Get out of the car (E)`, active: true, job: s.job, stops: s.stops, i: s.i, earned: s.earned });
          const far = Math.hypot(cur.x - s.from[0], cur.z - s.from[1]);
          if (now() - s.at < far / 48 * 1000) return;                                       // faster than any car could get there
          if (cur.kind === 'task' && now() - s.at < 18000) return sendMe(state({ wait: Math.ceil((18000 - (now() - s.at)) / 1000), err: 'Your manager is checking your work…' }));
          s.i++; s.at = now(); s.from = [st[0], st[2]]; s.earned += cur.pay;
          if (cur.pay) room.pay(p, cur.pay, `${JOBS[s.job].name}: ${cur.label}`);
          if (s.i >= s.stops.length) {
            const bonus = 30; s.earned += bonus; room.pay(p, bonus, 'Shift bonus');
            const earned = s.earned; p.shift = null;
            return sendMe({ t: 'jobState', active: false, done: true, earned, paid: cur.pay + bonus, label: 'with the shift bonus' });
          }
          return sendMe(state({ paid: cur.pay, label: cur.pay ? cur.label.replace(/^(Parcel|Letters|Pizza) for /, 'Delivered to ').replace(/^Drop /, 'Dropped off ').replace(/^Coffee order for /, 'Coffee for ').replace(/^Show your tourists /, 'Tour of ') : '' }));
        }
        break;
      }
      case 'spend': {
        // buying things in City Drive shops: prices are checked here, not trusted from the client
        const it = SHOP_ITEMS[m.cat]?.find(x => x[0] === m.item);
        if (!it) return;
        const [id, name, price, fx] = it;
        if (p.user) {
          if (p.user.coins < price) return sendMe({ t: 'spent', err: id === 'tow' ? `The tow costs ${price} 🪙 and you don't have enough. Crawl to a Supercharger, or do a shift on foot to earn some` : `Not enough coins: ${name} costs ${price} 🪙` });
          p.user.coins -= price; acct.save(p.user);
          sendMe({ t: 'spent', item: id, name, fx, price, profile: acct.publicProfile(p.user) });
        } else {
          if ((p.pending || 0) < price) return sendMe({ t: 'spent', err: id === 'tow' ? `The tow costs ${price} 🪙 and you don't have enough. Crawl to a Supercharger, or do a shift on foot to earn some` : `Not enough coins: ${name} costs ${price} 🪙. Do a shift to earn some` });
          p.pending -= price;
          sendMe({ t: 'spent', item: id, name, fx, price, pending: p.pending });
        }
        break;
      }
      case 'gift': {
        if (p.user) {
          const r = acct.claimGift(p.user);
          if (r.wait) return sendMe({ t: 'giftWait', wait: r.wait });
          sendMe({ t: 'reward', ...r, profile: acct.publicProfile(p.user) });
        } else {
          const wait = (p.giftAt || 0) + GIFT.hours * 3600e3 - now();
          if (wait > 0) return sendMe({ t: 'giftWait', wait });
          p.giftAt = now(); p.pending = Math.min(GUEST_BANK_MAX, (p.pending || 0) + GIFT.coins);
          sendMe({ t: 'reward', guest: true, coins: GIFT.coins, xp: 0, labels: ['Free gift'], levelUp: 0, pending: p.pending });
        }
        break;
      }
      case 'chat': {
        if (!room) break;
        // spam guard: at most 1 message per 0.8s and 6 per 10s
        const t = now(); p.chatTimes = (p.chatTimes || []).filter(x => t - x < 10000);
        if (t - (p.chatTimes.at(-1) || 0) < 800 || p.chatTimes.length >= 6) return sendMe({ t: 'chatSlow' });
        let text, quick = false;
        if (Number.isInteger(m.q) && QUICK_CHAT[m.q]) { text = QUICK_CHAT[m.q]; quick = true; }
        else text = filterChat(clean(m.text, 120));
        if (!text) break;
        const no = social.canSend(p, quick);
        if (no) return sendMe({ t: 'chatSlow', text: no });
        p.chatTimes.push(t);
        // each player only sees what their parental settings and block list allow
        const msg = JSON.stringify({ t: 'chat', id: p.id, name: p.name, color: p.avatar?.shirtColor || '#ffffff', text, quick });
        for (const q of room.players.values()) if (!q.bot && social.chatTo(p, q, quick) && q.ws?.readyState === 1) q.ws.send(msg);
        break;
      }
      // getting in each other's cars: ask / ok / no / leave / out (driver got out) / kick. Only to someone in your
      // City Drive session; the driver's own game decides who's allowed in (friends, ask first, or locked).
      case 'car': {
        const K = ['ask', 'ok', 'no', 'leave', 'out', 'kick', 'visit', 'visitok', 'visitno'];
        if (!room || !K.includes(m.k)) break;
        const to = room.players.get(m.to); if (!to || to === p || !to.ws) break;
        if (now() - (p.carAt || 0) < 250) break; p.carAt = now();
        try { to.ws.send(JSON.stringify({ t: 'car', k: m.k, from: p.id, name: p.name, why: typeof m.why === 'string' ? m.why.slice(0, 80) : undefined })); } catch {}
        break;
      }
      case 'emote': {
        const e = m.e | 0;
        if (room && e >= 0 && e < 8 && now() - (p.emoteAt || 0) > 800) { p.emoteAt = now(); room.broadcast({ t: 'emote', id: p.id, e }); }
        break;
      }
    }
  });

  ws.on('close', () => { if (p.room) p.room.remove(p); social.closed(p); });
});

server.listen(PORT, () => console.log(`PARTYVERSE running at http://localhost:${PORT}  (accounts: ${acct.enabled ? 'Appwrite enabled' : 'off, guest play only'})`));
