// Door Dash: race through rows of identical doors. Real doors smash open when you run into them,
// fakes are solid. Sweepers, a backwards conveyor and sliding pushers wait between the rows.
import * as THREE from 'three';
import { Level, PALETTE, steer, timeToBar } from './kit.js';

const W = 18, DOORS = 6, DW = W / DOORS;
const ROWS = [24, 44, 64, 84, 104];
const REAL = [3, 3, 2, 2, 2];

export class DoorDash extends Level {
  constructor(scene, seed) {
    super(scene, seed);
    const P = PALETTE, R = this.rand;
    this.type = 'race';
    this.killY = -12;
    this.theme = ['#7b6cff', '#d9d2ff', '#ffd0e6'];
    this.checkpoints = [0, ...ROWS.map(z => z + 2)];
    this.finishZ = 122;
    const floor = (z0, z1, color = P.floor, extra = {}) =>
      this.box({ x: 0, y: -0.5, z: (z0 + z1) / 2, w: W, h: 1, d: z1 - z0, color, tex: 'checker', color2: '#e9e3ff', ...extra });

    floor(-6, 50);
    this.arch(0, 0, 14, W, P.blue, 'GO!');
    // side walls keep everyone on the track
    for (const s of [-1, 1]) this.box({ x: s * (W / 2 + 0.4), y: 1, z: 58, w: 0.8, h: 2, d: 128, color: '#d4c9ff' });

    // --- door rows ---
    const rowColors = [P.pink, P.orange, P.teal, P.purple, P.red];
    this.rows = ROWS.map((z, ri) => {
      const order = [...Array(DOORS).keys()].sort(() => R() - 0.5);
      const real = new Set(order.slice(0, REAL[ri]));
      const doors = [];
      for (let i = 0; i < DOORS; i++) {
        const x = -W / 2 + DW * (i + 0.5);
        const it = this.box({ x, y: 1.9, z, w: DW - 0.18, h: 3.8, d: 0.5, color: rowColors[ri], breakable: real.has(i) });
        if (it.mesh) {
          // door panel detail: a lighter inset and a knob, identical on real and fake doors
          const inset = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.7, 1.04), this.mat('#ffffff', { transparent: true, opacity: 0.35 }));
          inset.position.set(0, 0.12, 0); it.mesh.add(inset);
          const knob = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), this.mat('#ffd93d'));
          knob.position.set(0.32, -0.04, 0.55); knob.scale.set(0.13 / (DW - 0.18), 0.13 / 3.8, 0.13 / 0.5); it.mesh.add(knob);
        }
        doors.push({ x, it, real: real.has(i) });
      }
      // lintel so nobody hops over the doors
      this.box({ x: 0, y: 4.6, z, w: W + 1.6, h: 1.6, d: 0.9, color: '#ffffff' });
      return { z, doors };
    });
    // broken doors topple over (visual only)
    this.decor.push((t, dt) => {
      for (const r of this.rows) for (const d of r.doors) {
        const c = d.it.col, m = d.it.mesh;
        if (!m || c.active !== false) continue;
        c.keepVisible = true;
        d.fall = Math.min(1, (d.fall || 0) + dt * 2.2);
        m.rotation.x = d.fall * d.fall * 1.5;
        m.position.y = 1.9 - d.fall * 1.75; m.position.z = c.z + d.fall * 1.9;
      }
    });

    // --- between rows ---
    // 1) sweeper bar
    this.cyl({ x: 0, y: 0.8, z: 34, r: 0.7, h: 1.6, color: P.dark });
    const sw = { z: 34, dir: R() < 0.5 ? -1 : 1, speed: 1.4 + R() * 0.4 };
    const bar = this.box({ x: 0, y: 0.55, z: 34, w: W - 1.2, h: 0.5, d: 0.6, color: P.red, tex: 'stripe', push: 12 });
    this.movers.push((t) => { bar.col.ry = sw.dir * sw.speed * t; });
    this.sweepers = [sw];
    // 2) conveyor running backwards
    floor(50, 62, '#ffd93d', { conveyor: { x: 0, z: -3.2 }, tex: 'stripe', texRepeat: [1, 6] });
    const belt = this.items[this.items.length - 1];
    if (belt.mesh) { belt.mesh.material.map.rotation = Math.PI / 2; this.decor.push((t) => { belt.mesh.material.map.offset.x = (t * 0.55) % 1; }); }
    floor(62, 128);
    // 3) sliding pushers
    this.pushers = [70, 78].map((z, i) => {
      const ph = R() * 6, sp = 1.1 + R() * 0.5;
      const it = this.box({ x: 0, y: 0.6, z, w: 4, h: 1.2, d: 1.4, color: P.orange, tex: 'stripe', push: 10 });
      this.movers.push((t) => { it.col.x = Math.sin(t * sp + ph) * (W / 2 - 2.4); });
      return { z, it };
    });
    // 4) bumper pillars
    this.pillars = [];
    for (let i = 0; i < 5; i++) {
      const x = (i % 2 ? 1 : -1) * (1.5 + R() * 5), z = 90 + i * 2.4;
      this.cyl({ x, y: 1, z, r: 0.9, h: 2, color: P.blue, tex: 'stripe', push: 8 });
      this.pillars.push({ x, z });
    }
    this.arch(0, 0, this.finishZ, W, P.yellow, 'FINISH');
  }
  spawn(i) {
    const cols = 6, row = Math.floor(i / cols), col = i % cols;
    return { x: (col - 2.5) * 2.4, y: 0.2, z: 2 + row * 2.4, ry: 0 };
  }
  respawnPoint(body, best) {
    const z = this.checkpoints.filter(c => c <= (best ?? body.pos.z) + 1).pop() ?? 0;
    return { x: (Math.random() - 0.5) * 10, y: 1, z: z + 1.5, ry: 0 };
  }
  isFinished(pos) { return pos.z > this.finishZ && pos.y > -2; }

  botThink(bot, t) {
    const b = bot.body, p = b.pos, m = bot.mem;
    m.tried ??= {};
    let tx = m.lane ??= (Math.random() - 0.5) * 10, tz = p.z + 8, jump = false;
    // next door row ahead of us
    const ri = this.rows.findIndex(r => r.z > p.z - 0.3);
    if (ri >= 0 && this.rows[ri].z - p.z < 12) {
      const row = this.rows[ri], tried = (m.tried[ri] ??= new Set());
      if (m.row !== ri) { m.row = ri; m.pick = null; m.hug = 0; }
      const open = row.doors.map((d, i) => i).filter(i => row.doors[i].it.col.active === false);
      if (m.pick == null || tried.has(m.pick)) {
        let pool = row.doors.map((d, i) => i).filter(i => !tried.has(i));
        if (!pool.length) { tried.clear(); pool = row.doors.map((d, i) => i); }
        const near = (arr) => arr.sort((a, c) => Math.abs(row.doors[a].x - p.x) - Math.abs(row.doors[c].x - p.x))[0];
        m.pick = (open.length && Math.random() < 0.35 + bot.skill * 0.5) ? near(open) : (Math.random() < 0.6 ? near(pool) : pool[Math.floor(Math.random() * pool.length)]);
      }
      const d = row.doors[m.pick];
      tx = d.x; tz = row.z + 2;
      // pressed up against a door that won't budge: it's a fake
      if (row.z - p.z < 0.9 && Math.abs(p.x - d.x) < 0.8 && d.it.col.active !== false) {
        m.hug = (m.hug || 0) + 0.08;
        if (m.hug > 0.25 + (1 - bot.skill) * 0.5) { tried.add(m.pick); m.pick = null; m.hug = 0; }
      }
      if (Math.abs(p.x - d.x) > 0.9 && row.z - p.z < 2) tz = row.z - 1.6;    // line up first
    }
    for (const s of this.sweepers) {
      if (Math.abs(p.z - s.z) < 7.5 && b.onGround) {
        const w = s.dir * s.speed;
        const tt = timeToBar(p.x, p.z, 0, s.z, w * t, w);
        if (tt > 0.02 && tt < 0.24 + (Math.random() - 0.5) * (1 - bot.skill) * 0.4 && Math.random() < 0.7 + bot.skill * 0.3) jump = true;
      }
    }
    for (const ps of this.pushers) {
      const c = ps.it.col;
      if (b.onGround && Math.abs(p.z - ps.z) < 1.8 && Math.abs(c.x - p.x) < 2.9 + Math.abs(c.vx || 0) * 0.15 && Math.random() < 0.6 + bot.skill * 0.4) jump = true;
    }
    if (bot.stuck > 0.7 && b.onGround) { jump = true; bot.stuck = 0; m.lane = (Math.random() - 0.5) * 10; }
    const mv = steer(p, tx, tz, 0.4);
    const sp = 0.78 + bot.skill * 0.22;
    return { x: mv.x * sp, z: mv.z * sp, jump, dive: false };
  }
}
