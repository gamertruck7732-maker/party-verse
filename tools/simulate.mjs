// Headless bot simulation using the game's real level + physics code. Handy for balancing.
// Usage: node tools/simulate.mjs <gauntlet|skyhop|tiledrop|bumper|spin> [bots=10] [seconds=90] [seed=12345]
// Env: FALLS=1 logs race falls, DBG=1 logs knockback hits, HIST=1 dumps a bot's recent states before it goes out.
const noop = () => {};
const ctx2d = new Proxy({}, { get: (t, k) => k === 'measureText' ? () => ({ width: 50 }) : noop, set: () => true });
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }) };
import { fileURLToPath } from 'node:url';
const ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const { LEVELS } = await import(ROOT + '/public/js/levels/index.js');
const { Body, step, separate } = await import(ROOT + '/public/js/physics.js');
const THREE = await import('three');
const game = process.argv[2] || 'gauntlet', N = +(process.argv[3] || 10), DUR = +(process.argv[4] || 90), seed = +(process.argv[5] || 12345);
const scene = new THREE.Scene();
const L = new LEVELS[game](scene, seed);
let simMs = 0; L.now = () => simMs;
const bots = [];
for (let i = 0; i < N; i++) {
  const b = new Body(); const sp = L.spawn(i, N); b.teleport(sp.x, sp.y, sp.z, sp.ry); b.bestZ = sp.z; b.bestNode = 0;
  bots.push({ id: 'b' + i, body: b, skill: 0.6 + (i / N) * 0.4, mem: {}, stuck: 0, status: 'alive', think: 0, act: { x: 0, z: 0, jump: false, dive: false }, t: null, falls: 0 });
}
const tiles = new Set();
// mini server for the new games
const { COIN_SPOTS } = await import(ROOT + '/public/js/levels/coinspots.js');
const scores = new Map(bots.map(b => [b.id, 0]));
let coinId = 0, tags = 0, booms = 0;
const spawnCoin = () => { const used = new Set([...(L.coins?.values() || [])].map(c => c.spot)); let s; do { s = Math.floor(Math.random() * COIN_SPOTS.length); } while (used.has(s)); L.addCoin(++coinId, s, Math.random() < 0.12 ? 5 : 1); };
if (game === 'coinrush') for (let i = 0; i < 14; i++) spawnCoin();
let fuseAt = 0;
const pickHolders = () => { const alive = bots.filter(b => b.status === 'alive'); L.bomb.holders = new Set(alive.sort(() => Math.random() - 0.5).slice(0, Math.max(1, Math.floor(alive.length / 4))).map(b => b.id)); };
if (game === 'bombtag') { pickHolders(); fuseAt = 18; }
const lastPass = new Map();
const timers = new Map(); let tid = 0, simT = 0;
const setTimeout0 = (fn, secs) => timers.set(++tid, { at: simT + secs, fn });
const h = 1 / 60;
const log = [];
for (let f = 0; f < DUR * 60; f++) {
  const t = f * h; simMs = t * 1000; simT = t;
  L.update(t, h);
  const ents = bots.filter(b => b.status === 'alive').map(b => ({ id: b.id, x: b.body.pos.x, y: b.body.pos.y, z: b.body.pos.z, body: b.body }));
  for (const [i, tm] of [...timers.entries()]) if (t >= tm.at) { timers.delete(i); tm.fn(); }
  if (game === 'bombtag' && fuseAt && t >= fuseAt) {
    for (const id of L.bomb.holders) { const b = bots.find(x => x.id === id); if (b && b.status === 'alive') { b.status = 'out'; b.t = t; booms++; log.push(`${t.toFixed(1)}s ${b.id} BOOM`); } }
    const left = bots.filter(b => b.status === 'alive').length;
    if (left > 1) { pickHolders(); fuseAt = t + 15; } else fuseAt = 0;
  }
  for (const b of bots) {
    if (b.status !== 'alive') continue;
    b.think -= h;
    if (b.think <= 0) { b.act = L.botThink(b, t, { players: ents }) || b.act; b.think = 0.06 + Math.random() * 0.04; }
    const want = Math.hypot(b.act.x, b.act.z), got = Math.hypot(b.body.vel.x, b.body.vel.z);
    b.stuck = want > 0.3 && got < 1 && b.body.onGround ? b.stuck + h : 0;
    step(b.body, b.act, b.act, L.collidersFor ? L.collidersFor(b.body) : L.colliders, h);
    b.act.jump = false; b.act.dive = false;
    for (const e of ents) if (e.id !== b.id) separate(b.body, e.x, e.y, e.z);
    if (b.body.diving) { for (const e of ents) { if (e.id === b.id) continue; const dx = e.x - b.body.pos.x, dz = e.z - b.body.pos.z; if (Math.hypot(dx, dz) < 1.15 && Math.abs(e.y - b.body.pos.y) < 1.3 && !(b.hit ||= new Set()).has(e.id)) { b.hit.add(e.id); e.body.knock(dx, dz, 11, 6); } } } else b.hit = null;
    const g = b.body.ground;
    if (game === 'coinrush') for (const [c, k] of L.coins) { const [x, y, z] = COIN_SPOTS[k.spot]; if (Math.hypot(x - b.body.pos.x, z - b.body.pos.z) < 1.1 && Math.abs(y - 0.9 - b.body.pos.y) < 1.6) { L.removeCoin(c); scores.set(b.id, scores.get(b.id) + k.value); setTimeout0(spawnCoin, 1.2); } }
    if (game === 'bombtag' && L.bomb.holders.has(b.id)) for (const e of ents) { if (e.id === b.id || L.bomb.holders.has(e.id) || (lastPass.get(b.id) || -9) > t - 0.6) continue; if (Math.hypot(e.x - b.body.pos.x, e.z - b.body.pos.z) < 1.2 && Math.abs(e.y - b.body.pos.y) < 1.5) { L.bomb.holders.delete(b.id); L.bomb.holders.add(e.id); lastPass.set(e.id, t); tags++; break; } }
    if (process.env.HIST && f % 6 === 0) { (b.hist ||= []).push(`${t.toFixed(1)} p(${b.body.pos.x.toFixed(1)},${b.body.pos.y.toFixed(1)},${b.body.pos.z.toFixed(1)}) v(${b.body.vel.x.toFixed(1)},${b.body.vel.z.toFixed(1)}) g=${g ? g.kind + '@' + g.z.toFixed(0) + 'x' + g.x.toFixed(1) : '-'} stun=${b.body.stun.toFixed(2)} act(${b.act.x.toFixed(1)},${b.act.z.toFixed(1)})`); if (b.hist.length > +(process.env.HN||14)) b.hist.shift(); }
    if (g && g.tile !== undefined && !tiles.has(g.tile)) { tiles.add(g.tile); L.setFall(g.tile, simMs + 900); }
    if (g && g.node !== undefined) b.body.bestNode = Math.max(b.body.bestNode, g.node);
    if (b.body.onGround) b.body.bestZ = Math.max(b.body.bestZ, b.body.pos.z);
    if (process.env.DBG && b.body.events.includes('hit')) log.push(`${t.toFixed(2)}s ${b.id} HIT at r=${Math.hypot(b.body.pos.x,b.body.pos.z).toFixed(1)} y=${b.body.pos.y.toFixed(2)} ground=${b.body.onGround} lastJump=${b.lastJump?.toFixed(2)}`);
    if (b.body.events.includes('jump')) b.lastJump = t;
    b.body.events.length = 0;
    if (L.type === 'race' && L.isFinished(b.body.pos, b.body)) { b.status = 'finished'; b.t = t; log.push(`${t.toFixed(1)}s ${b.id} (skill ${b.skill.toFixed(2)}) finished, falls=${b.falls}`); continue; }
    if (b.body.pos.y < L.killY) {
      if (L.type === 'race') { if (process.env.HIST && b.body.pos.z > 70 && b.body.pos.z < 100 && (globalThis.shown = (globalThis.shown||0) + 1) <= 2) log.push('---\n' + b.hist.join('\n')); if (process.env.FALLS) log.push(`fall ${b.id} at z=${b.body.pos.z.toFixed(1)} x=${b.body.pos.x.toFixed(1)} t=${t.toFixed(1)}`); const sp = L.respawnPoint(b.body, b.body.bestZ); b.body.teleport(sp.x, sp.y, sp.z, sp.ry); b.mem = {}; b.falls++; }
      else { b.status = 'out'; b.t = t; log.push(`${t.toFixed(1)}s ${b.id} (skill ${b.skill.toFixed(2)}) OUT`); if (process.env.HIST && (globalThis.sh2 = (globalThis.sh2||0)+1) <= 1) log.push(b.hist.join('\n')); }
    }
  }
}
console.log(log.join('\n'));
const alive = bots.filter(b => b.status === 'alive');
console.log(`== ${game}: after ${DUR}s alive=${alive.length} finished=${bots.filter(b => b.status === 'finished').length} out=${bots.filter(b => b.status === 'out').length}`);
if (game === 'coinrush') console.log('scores:', [...scores.values()].sort((a, b) => b - a).join(' '));
if (game === 'bombtag') console.log('passes:', tags, 'booms:', booms);
if (game === 'lava') console.log('heights of survivors:', bots.filter(b => b.status === 'alive').map(b => b.body.pos.y.toFixed(0)).join(' '), '| lava at', L.killY.toFixed(1));
if (L.type === 'race') console.log('progress of unfinished:', alive.map(b => game === 'skyhop' ? 'node' + b.body.bestNode + '/' + L.finishNode : 'z' + b.body.bestZ.toFixed(0) + ' falls' + b.falls).join(' '));
