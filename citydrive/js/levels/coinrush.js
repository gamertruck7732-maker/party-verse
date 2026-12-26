// Coin Rush: grab coins for 70 seconds. Gold coins are worth 1, rare purple gems 5.
// Diving into someone steals 2 of their coins. Lowest scores are eliminated.
import * as THREE from 'three';
import { Level, PALETTE, steer } from './kit.js';
import { COIN_SPOTS, CORNER, CORNER_TOP, TOWER_TOP } from './coinspots.js';

export class CoinRush extends Level {
  constructor(scene, seed) {
    super(scene, seed);
    const P = PALETTE;
    this.type = 'score';
    this.theme = ['#2f7cff', '#c9f0ff', '#fff1b8'];
    this.killY = -14;
    this.box({ x: 0, y: -0.5, z: 0, w: 40, h: 1, d: 40, color: '#e8fff0', tex: 'checker', color2: '#c9f7d8' });
    this.pads = [];
    // corner plateaus with bounce pads in front of them
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      this.box({ x: sx * CORNER, y: CORNER_TOP / 2, z: sz * CORNER, w: 8, h: CORNER_TOP, d: 8, color: sx * sz > 0 ? P.blue : P.orange });
      const pad = this.cyl({ x: sx * 6.8, y: 0.15, z: sz * 6.8, r: 1.3, h: 0.3, color: P.pink, bounce: 16.5 });
      this.pads.push({ x: pad.col.x, z: pad.col.z, to: CORNER_TOP, tx: sx * CORNER, tz: sz * CORNER });
    }
    // central tower with high pads
    this.cyl({ x: 0, y: TOWER_TOP / 2, z: 0, r: 3.4, h: TOWER_TOP, color: P.purple, tex: 'stripe' });
    for (let i = 0; i < 4; i++) {
      const a = i / 4 * Math.PI * 2 + Math.PI / 4, x = Math.cos(a) * 5.4, z = Math.sin(a) * 5.4;
      this.cyl({ x, y: 0.15, z, r: 1.1, h: 0.3, color: P.yellow, bounce: 21 });
      this.pads.push({ x, z, to: TOWER_TOP, tx: 0, tz: 0 });
    }
    // two platforms circling the arena
    for (let k = 0; k < 2; k++) {
      const it = this.box({ x: 0, y: 1.7, z: 0, w: 3.2, h: 0.6, d: 3.2, color: P.teal });
      this.movers.push((t) => { const a = t * 0.35 + k * Math.PI; it.col.x = Math.cos(a) * 12.5; it.col.z = Math.sin(a) * 12.5; });
    }
    this.coins = new Map();   // c -> { mesh, spot, value }
    this.coinGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.12, 20);
    this.gemGeo = new THREE.OctahedronGeometry(0.5);
    this.goldMat = new THREE.MeshStandardMaterial({ color: '#ffd23f', metalness: 0.7, roughness: 0.25, emissive: '#6b4a00' });
    this.gemMat = new THREE.MeshStandardMaterial({ color: '#c06bff', metalness: 0.4, roughness: 0.2, emissive: '#4a0f7a' });
    this.decor.push((t) => {
      for (const c of this.coins.values()) { c.mesh.rotation.y = t * 3 + c.spot; c.mesh.position.y = COIN_SPOTS[c.spot][1] + Math.sin(t * 3 + c.spot) * 0.12; }
    });
  }
  addCoin(c, spot, value) {
    if (this.coins.has(c)) return;
    const gem = value > 1;
    const inner = new THREE.Mesh(gem ? this.gemGeo : this.coinGeo, gem ? this.gemMat : this.goldMat);
    if (!gem) inner.rotation.x = Math.PI / 2;
    inner.castShadow = true;
    const g = new THREE.Group(); g.add(inner);
    const [x, y, z] = COIN_SPOTS[spot];
    g.position.set(x, y, z);
    this.add(g);
    this.coins.set(c, { mesh: g, spot, value });
  }
  removeCoin(c) {
    const k = this.coins.get(c);
    if (!k) return null;
    k.mesh.removeFromParent();
    this.coins.delete(c);
    return COIN_SPOTS[k.spot];
  }
  spawn(i, n) {
    const a = (i + 0.5) / n * Math.PI * 2;   // between the bounce pads
    return { x: Math.cos(a) * 8, y: 0.2, z: Math.sin(a) * 8, ry: Math.atan2(Math.cos(a), Math.sin(a)) };
  }
  respawnPoint() { const a = Math.random() * Math.PI * 2; return { x: Math.cos(a) * 9, y: 1, z: Math.sin(a) * 9, ry: 0 }; }
  botThink(bot, t) {
    const b = bot.body, p = b.pos, m = bot.mem;
    if (!m.coin || !this.coins.has(m.coin) || t > (m.until || 0)) {
      let best = null, bs = Infinity;
      for (const [c, k] of this.coins) {
        const [x, y, z] = COIN_SPOTS[k.spot];
        const climb = y - p.y > 1.5 ? 6 : 0;               // high coins need a detour via a pad
        const sc = Math.hypot(x - p.x, z - p.z) + climb - k.value * 2 + Math.random() * (1 - bot.skill) * 8;
        if (sc < bs) { bs = sc; best = c; }
      }
      m.coin = best; m.until = t + 4;
    }
    let tx = 0, tz = 0, jump = false;
    if (m.coin) {
      const [x, y, z] = COIN_SPOTS[this.coins.get(m.coin).spot];
      tx = x; tz = z;
      if (y - p.y > 1.5 && b.onGround) {                    // go via the right bounce pad
        const pad = this.pads.filter(pd => Math.abs(pd.to - (y - 0.9)) < 0.5).sort((a, c) => Math.hypot(a.tx - x, a.tz - z) - Math.hypot(c.tx - x, c.tz - z))[0];
        if (pad) { tx = pad.x; tz = pad.z; }
      } else if (!b.onGround && b.vel.y > 0) { tx = x; tz = z; }
      if (Math.hypot(x - p.x, z - p.z) < 1.6 && y - p.y > 0.4 && y - p.y < 1.8 && b.onGround) jump = true;
    }
    if (bot.stuck > 0.5 && b.onGround) { jump = true; bot.stuck = 0; m.coin = null; }
    const mv = steer(p, tx, tz, 0.2);
    const sp = 0.75 + bot.skill * 0.25;
    return { x: mv.x * sp, z: mv.z * sp, jump, dive: false };
  }
}
