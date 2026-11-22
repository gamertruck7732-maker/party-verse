// Tile Drop: hex tiles fall shortly after anyone steps on them. Three layers. Last ones standing win.
import * as THREE from 'three';
import { Level, PALETTE, steer } from './kit.js';

const S = 1.55;           // hex size (centre to corner)
const RINGS = 6;
const LAYERS = [0, -7, -14, -21];
const LAYER_COLORS = [['#ffd93d', '#ff9f43'], ['#6bdb7b', '#36d1c4'], ['#4ea8ff', '#9b7bff'], ['#ff6fa8', '#ff5470']];

export class TileDrop extends Level {
  constructor(scene, seed) {
    super(scene, seed);
    this.type = 'survival';
    this.killY = -31;
    this.theme = ['#2b2d6e', '#6b5bd6', '#ff9ccf'];
    this.tiles = [];      // {item, layer, q, r, fallAt, x, z, falling}
    this.lookup = new Map();
    const geo = new THREE.CylinderGeometry(S * 0.96, S * 0.96, 0.6, 6);
    LAYERS.forEach((ly, L) => {
      for (let q = -RINGS; q <= RINGS; q++) {
        for (let r = Math.max(-RINGS, -q - RINGS); r <= Math.min(RINGS, -q + RINGS); r++) {
          const x = S * Math.sqrt(3) * (q + r / 2), z = S * 1.5 * r;
          const idx = this.tiles.length;
          const item = this.cyl({ x, y: ly - 0.3, z, r: S * 0.86, h: 0.6, noMesh: true, tile: idx });
          const c = LAYER_COLORS[L][(q + r + 100) % 2];
          const mesh = new THREE.Mesh(geo, this.mat(c, { emissive: new THREE.Color(c).multiplyScalar(0.15) }));
          mesh.position.set(x, ly - 0.3, z);
          mesh.castShadow = true; mesh.receiveShadow = true;
          this.group.add(mesh);
          const tile = { item, mesh, layer: L, q, r, x, z, y: ly - 0.3, fallAt: 0, baseColor: new THREE.Color(c) };
          this.tiles.push(tile);
          this.lookup.set(`${L},${q},${r}`, tile);
        }
      }
    });
    const dirs = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
    for (const t of this.tiles) t.nb = dirs.map(([dq, dr]) => this.lookup.get(`${t.layer},${t.q + dq},${t.r + dr}`)).filter(Boolean);
    this.edgeTiles = LAYERS.map((_, L) => this.tiles.filter(t => t.layer === L && t.nb.length < 6));
    // decorative rim rings per layer
    LAYERS.forEach((ly, L) => {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(RINGS * S * 1.75 + 1, 0.25, 8, 64), this.mat(LAYER_COLORS[L][1], { emissive: LAYER_COLORS[L][1], emissiveIntensity: 0.5 }));
      ring.rotation.x = Math.PI / 2; ring.position.y = ly - 0.3;
      this.add(ring);
    });
    this.decor.push(() => this.animateTiles());
  }
  // server says tile i will fall at server time `at`
  setFall(i, at) {
    const t = this.tiles[i];
    if (t && !t.fallAt) t.fallAt = at;
  }
  animateTiles() {
    const now = this.now ? this.now() : Date.now();
    for (const t of this.tiles) {
      if (!t.fallAt) continue;
      const left = t.fallAt - now;
      if (left > 0) {
        // warning: shake + flash white
        const k = Math.max(0, 1 - left / 900);
        t.mesh.material.color.copy(t.baseColor).lerp(new THREE.Color('#ffffff'), k);
        t.mesh.position.x = t.x + Math.sin(now * 0.08) * 0.06 * k;
      } else {
        if (t.item.col.active) t.item.col.active = false;
        const fall = -left / 1000;
        t.mesh.position.y = t.y - fall * fall * 15;
        t.mesh.visible = fall < 1.5;
      }
    }
  }
  tileAt(x, z, layer) {
    const q = (Math.sqrt(3) / 3 * x - 1 / 3 * z) / S, r = (2 / 3 * z) / S;
    // cube round
    let rx = Math.round(q), rz = Math.round(r), ry = Math.round(-q - r);
    const dx = Math.abs(rx - q), dz = Math.abs(rz - r), dy = Math.abs(ry + q + r);
    if (dx > dy && dx > dz) rx = -ry - rz; else if (dy <= dz) rz = -rx - ry;
    return this.lookup.get(`${layer},${rx},${rz}`);
  }
  spawn(i, n) {
    const a = i / n * Math.PI * 2, d = 4 + (i % 2) * 3;
    return { x: Math.cos(a) * d, y: 0.5, z: Math.sin(a) * d, ry: -a - Math.PI / 2 };
  }
  layerOf(y) { return y > -3.5 ? 0 : y > -10.5 ? 1 : y > -17.5 ? 2 : 3; }
  // Broadphase: only the tiles around a body can touch it.
  collidersFor(body) {
    const out = [];
    for (let L = 0; L < LAYERS.length; L++) {
      const y = LAYERS[L];
      if (body.pos.y < y - 2 || body.pos.y > y + 6) continue;
      const c = this.tileAt(body.pos.x, body.pos.z, L);
      if (c) { out.push(c.item.col); for (const n of c.nb) out.push(n.item.col); }
      else for (const t of this.edgeTiles[L]) if (Math.hypot(t.x - body.pos.x, t.z - body.pos.z) < 3.5) out.push(t.item.col);
    }
    return out;
  }
  botThink(bot, t) {
    const b = bot.body, p = b.pos, m = bot.mem;
    const L = this.layerOf(p.y);
    const ok = (tile) => tile && tile.layer === L && !tile.fallAt;
    const free = (tile) => tile.nb.filter(ok).length;
    const here = this.tileAt(p.x, p.z, L);
    const reached = m.target && Math.hypot(m.target.x - p.x, m.target.z - p.z) < 0.7;
    if (!m.target || !ok(m.target) || reached || m.target.layer !== L) {
      // hop to a neighbouring tile that still has escape routes
      let cands = here ? here.nb.filter(ok) : [];
      if (!cands.length) cands = this.tiles.filter(tl => ok(tl) && Math.hypot(tl.x - p.x, tl.z - p.z) < 6);
      const noise = (1 - bot.skill) * 4;
      let best = null, bs = -1e9;
      for (const c of cands) {
        const sc = free(c) * 1.5 - Math.hypot(c.x, c.z) * 0.08 + Math.random() * noise - Math.hypot(c.x - p.x, c.z - p.z) * 0.3;
        if (sc > bs) { bs = sc; best = c; }
      }
      m.target = best;
    }
    if (!m.target) return { x: 0, z: 0, jump: Math.random() < 0.02, dive: false };
    const mv = steer(p, m.target.x, m.target.z, 0.4);
    let jump = false;
    if (b.onGround) {
      // jump if the tile right in front of us is gone or going
      const ahead = this.tileAt(p.x + mv.x * 1.3, p.z + mv.z * 1.3, L);
      if (ahead !== m.target && ahead !== here && !ok(ahead)) jump = Math.random() < 0.6 + bot.skill * 0.4;
    }
    // skilled bots bunny-hop: fewer tiles touched per second
    if (b.onGround && !jump && Math.random() < bot.skill * 0.35) jump = true;
    const sp = 0.55 + bot.skill * 0.25;
    return { x: mv.x * sp, z: mv.z * sp, jump, dive: false };
  }
}
