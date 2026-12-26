// Hammer Hill: climb conveyor stairs that run backwards, dodge swinging hammers,
// hop the stepping stones, launch off the pad and fight the sideways belts to the top.
import * as THREE from 'three';
import { Level, PALETTE, steer } from './kit.js';

const W = 14;

export class HammerHill extends Level {
  constructor(scene, seed) {
    super(scene, seed);
    const P = PALETTE, R = this.rand;
    this.type = 'race';
    this.killY = -12;
    this.theme = ['#36b1a6', '#c8f3ea', '#fff1b8'];
    this.cps = [{ z: 0, y: 0 }, { z: 36, y: 4 }, { z: 62, y: 4 }];
    this.finishZ = 116;
    const plank = (z0, z1, y, color = P.floor, extra = {}, w = W) =>
      this.box({ x: 0, y: y - 0.5, z: (z0 + z1) / 2, w, h: 1, d: z1 - z0, color, tex: 'checker', color2: '#dff7f1', ...extra });

    plank(-6, 14, 0);
    this.arch(0, 0, 10, W, P.teal, 'GO!');
    // A) five tall conveyor steps running backwards: hop up each one
    this.belts = [];
    this.steps = [];
    for (let i = 0; i < 5; i++) {
      const z0 = 14 + i * 4, y = (i + 1) * 0.8;
      const it = this.box({ x: 0, y: y / 2, z: z0 + 2, w: W, h: y, d: 4, color: i % 2 ? '#ffd93d' : '#ffc233', conveyor: { x: 0, z: -2.4 }, tex: 'stripe', texRepeat: [1, 4] });
      if (it.mesh) { it.mesh.material.map.rotation = Math.PI / 2; this.belts.push(it.mesh.material.map); }
      this.steps.push(z0);
    }
    this.decor.push((t) => { for (const m of this.belts) m.offset.x = (t * 0.45) % 1; });
    // B) hammer alley at y=4
    plank(34, 62, 4);
    for (const s of [-1, 1]) this.box({ x: s * (W / 2 + 0.4), y: 5, z: 48, w: 0.8, h: 2, d: 28, color: '#9fe3d6' });
    this.hammers = [40, 47, 54].map((z, i) => {
      const ph = i * 2.1 + R() * 1.2, sp = 1.35 + R() * 0.35;
      // frame
      for (const s of [-1, 1]) this.cyl({ x: s * (W / 2 - 0.2), y: 7, z, r: 0.35, h: 6, color: '#ffffff' });
      this.box({ x: 0, y: 10.1, z, w: W, h: 0.5, d: 0.5, color: P.teal });
      const head = this.box({ x: 0, y: 5.25, z, w: 2.6, h: 2.5, d: 1.6, color: P.red, tex: 'stripe', push: 15 });
      let rope = null;
      if (head.mesh) { rope = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 1, 8), this.mat('#5a4d7a')); this.add(rope); }
      this.movers.push((t) => {
        head.col.x = Math.sin(t * sp + ph) * (W / 2 - 1.6);
        if (rope) { const top = new THREE.Vector3(0, 10, z), bot = new THREE.Vector3(head.col.x, 6.5, z); rope.position.copy(top).add(bot).multiplyScalar(0.5); rope.scale.y = top.distanceTo(bot); rope.rotation.z = Math.atan2(top.x - bot.x, top.y - bot.y) * -1; }
      });
      return { z, head };
    });
    // C) stepping stones over the void (some bob)
    this.stones = [];
    let z = 64;
    for (let i = 0; i < 7; i++) {
      for (const x of [-4, 0, 4]) {
        const bob = (i + x) % 3 === 0;
        const it = this.box({ x: x + (R() - 0.5), y: 3.5, z: z + 1.5, w: 2.8, h: 1, d: 3, color: [P.blue, P.purple, P.pink][(i + x / 4 + 3) % 3] });
        if (bob) { const ph = R() * 6; this.movers.push((t) => { it.col.y = 3.5 + Math.sin(t * 1.3 + ph) * 0.35 - 0.2; }); }
        this.stones.push(it);
      }
      z += 3 + 1.35;
    }
    // launch pad up to the top deck
    const padZ = z + 0.2;
    plank(padZ, padZ + 2, 4, P.floor2);
    this.pad = this.box({ x: 0, y: 3.6, z: padZ + 3.5, w: 6, h: 0.8, d: 3, color: P.pink, bounce: 18 });
    this.padZ = padZ + 3.5;
    // D) top deck: sideways belts with gaps at the edges
    const top0 = padZ + 6.5;
    this.cps.push({ z: top0, y: 8 });
    this.topZ = top0;
    plank(top0, top0 + 3, 8);
    let bz = top0 + 3;
    for (let i = 0; i < 4; i++) {
      const dir = i % 2 ? -1 : 1;
      const it = plank(bz, bz + 4, 8, '#ffd93d', { conveyor: { x: 3.2 * dir, z: 0 }, tex: 'stripe', texRepeat: [W / 2, 1] }, W - 2);
      if (it.mesh) { const map = it.mesh.material.map; this.decor.push((t) => { map.offset.x = (-t * 0.45 * dir) % 1; }); }
      bz += 4;
      plank(bz, bz + 1.6, 8, P.floor, {}, W - 2);
      bz += 1.6;
    }
    this.finishZ = bz + 2;
    plank(bz, bz + 10, 8, P.yellow);
    this.arch(0, 8, this.finishZ, W - 2, P.yellow, 'FINISH');
  }
  spawn(i) {
    const cols = 5, row = Math.floor(i / cols), col = i % cols;
    return { x: (col - 2) * 2.4, y: 0.2, z: 1 + row * 2.4, ry: 0 };
  }
  respawnPoint(body, best) {
    const cp = this.cps.filter(c => c.z <= (best ?? body.pos.z) + 1).pop() ?? this.cps[0];
    return { x: (Math.random() - 0.5) * 6, y: cp.y + 1, z: cp.z + 1.5, ry: 0 };
  }
  isFinished(pos) { return pos.z > this.finishZ && pos.y > 6; }

  botThink(bot, t) {
    const b = bot.body, p = b.pos, m = bot.mem;
    m.lane ??= (Math.random() - 0.5) * 6;
    let tx = m.lane, tz = p.z + 8, jump = false;
    // hammers: wait if the head is about to cross our lane
    for (const h of this.hammers) {
      const dz = h.head.col.z - p.z, c = h.head.col;
      if (dz > 0.4 && dz < 3.2 && p.y > 3) {
        const next = c.x + (c.vx || 0) * (dz / 7);
        if (Math.abs(next - p.x) < 2.6 + (1 - bot.skill) * 0.5) tz = p.z - 0.5;
      }
    }
    // conveyor steps: hop up when the next riser is close
    if (b.onGround && p.z < 34.5 && this.steps.some(z0 => z0 - p.z > 0 && z0 - p.z < 1.1 + bot.skill * 0.3)) jump = true;
    // stepping stones: hop stone to stone in our lane
    if (p.z > 60 && p.z < this.padZ - 2) {
      const lane = [-4, 0, 4].reduce((a, c) => Math.abs(c - p.x) < Math.abs(a - p.x) ? c : a);
      if (b.onGround || !m.target) m.target = this.stones.filter(s => s.col.z - 1.5 > p.z + 0.2).sort((a, c) => a.col.z - c.col.z || Math.abs(a.col.x - lane) - Math.abs(c.col.x - lane))[0];
      const next = m.target;
      if (next) { tx = next.col.x; tz = next.col.z; }
      const g = b.ground;
      if (g && b.onGround && (g.z + g.hz) - p.z < 0.8) jump = true;
      if (!b.onGround && next) { const mv = steer(p, tx, tz, 1.6); return { x: mv.x, z: mv.z, jump: false, dive: false }; }
    }
    if (p.z >= this.padZ - 4 && p.y < 7) { tx = 0; tz = this.topZ + 4; }
    // top deck belts: lean against the belt
    if (p.y > 7 && b.ground?.conveyor) tx = -Math.sign(b.ground.conveyor.x) * 3;
    if (p.y > 7 && !b.ground?.conveyor) tx = 0;
    if (bot.stuck > 0.8 && b.onGround) { jump = true; bot.stuck = 0; m.lane = (Math.random() - 0.5) * 6; }
    const mv = steer(p, tx, tz, 0.4);
    const sp = 0.8 + bot.skill * 0.2;
    return { x: mv.x * sp, z: mv.z * sp, jump, dive: false };
  }
}
