// Spin Gauntlet: obstacle race down a long track.
import { Level, PALETTE, steer, timeToBar } from './kit.js';

const W = 16;  // track width

export class Gauntlet extends Level {
  constructor(scene, seed) {
    super(scene, seed);
    const P = PALETTE, R = this.rand;
    this.type = 'race';
    this.killY = -14;
    this.theme = ['#4f8dff', '#c7e6ff', '#ffd1ec'];
    this.checkpoints = [0, 24, 63, 104, 144, 176];
    this.finishZ = 208;
    // side rails (decor colour strips)
    const floor = (z0, z1, color = P.floor, extra = {}) =>
      this.box({ x: 0, y: -0.5, z: (z0 + z1) / 2, w: W, h: 1, d: z1 - z0, color, tex: 'checker', color2: '#ece6ff', ...extra });

    // start
    floor(-6, 22, P.floor);
    this.arch(0, 0, 18, W, P.blue, 'GO!');

    // --- section 1: sweepers (z 22-62) ---
    floor(22, 62, P.floor);
    const sweeperZ = [32, 52];
    this.sweepers = [];
    sweeperZ.forEach((z, i) => {
      this.cyl({ x: 0, y: 0.8, z, r: 0.7, h: 1.6, color: P.dark });
      const dir = i % 2 ? -1 : 1, speed = 1.3 + R() * 0.5;
      const bar = this.box({ x: 0, y: 0.55, z, w: W - 1, h: 0.5, d: 0.6, color: P.red, tex: 'stripe', push: 13 });
      this.movers.push((t) => { bar.col.ry = dir * t * speed; });
      this.sweepers.push({ z, dir, speed });
    });
    // low walls to weave around
    for (let i = 0; i < 4; i++) {
      this.box({ x: (i % 2 ? 1 : -1) * (3 + R() * 3), y: 0.6, z: 40 + i * 2.5 - 3, w: 3, h: 1.2, d: 0.8, color: P.purple });
    }

    // --- section 2: sliding platforms over the void (z 62-104) ---
    floor(62, 68, P.floor2);
    this.rows = [];
    for (let row = 0; row < 5; row++) {
      const z = 72 + row * 6.5;
      const plats = [];
      const n = 2;
      for (let k = 0; k < n; k++) {
        const ph = R() * Math.PI * 2, amp = 3.5 + R() * 1.2, sp = 0.6 + R() * 0.5;
        const it = this.box({ x: 0, y: -0.4, z, w: 5, h: 0.8, d: 4.2, color: [P.blue, P.teal, P.green][row % 3] });
        const off = (k - 0.5) * 7;
        this.movers.push((t) => { it.col.x = off * 0.6 + Math.sin(t * sp + ph) * amp; });
        plats.push(it.col);
      }
      this.rows.push({ z, plats });
    }
    floor(102, 110, P.floor2);

    // --- section 3: spinning discs (z 110-146) ---
    this.discs = [];
    for (let i = 0; i < 3; i++) {
      const z = 116 + i * 9;
      const x = (i % 2 ? 2 : -2);
      const d = this.cyl({ x, y: -0.4, z, r: 5, h: 0.8, color: [P.orange, P.yellow, P.pink][i], tex: 'stripe' });
      const s = (i % 2 ? -1 : 1) * (0.7 + R() * 0.5);
      this.movers.push((t) => { d.col.ry = t * s; });
      // pins on the disc that rotate with it
      for (let k = 0; k < 3; k++) {
        const a0 = k / 3 * Math.PI * 2;
        const pin = this.cyl({ x, y: 0.6, z, r: 0.45, h: 1.2, color: P.dark });
        this.movers.push((t) => { const a = a0 + t * s; pin.col.x = x + Math.sin(a) * 3; pin.col.z = z + Math.cos(a) * 3; });
      }
      this.discs.push({ x, z });
    }
    floor(140, 152, P.floor2);

    // --- section 4: bounce pads up to a high deck, then drop down (z 152-186) ---
    floor(152, 159);
    for (let i = 0; i < 3; i++) this.cyl({ x: -5 + i * 5, y: 0.15, z: 156, r: 1.5, h: 0.3, color: P.pink, bounce: 20 });
    this.box({ x: 0, y: 2, z: 158.6, w: W, h: 4, d: 0.8, color: P.purple });
    this.box({ x: 0, y: 4.5, z: 166, w: W, h: 1, d: 14, color: P.floor, tex: 'checker', color2: '#ffe6f2' });
    this.box({ x: 0, y: 2.0, z: 180, w: W, h: 1, d: 12, color: P.floor2 });
    this.box({ x: 0, y: -0.5, z: 196, w: W, h: 1, d: 20, color: P.floor, tex: 'checker', color2: '#e6f7ff' });

    // --- section 5: side pushers (z 186-204) ---
    for (let i = 0; i < 4; i++) {
      const z = 189 + i * 4;
      const side = i % 2 ? 1 : -1;
      const p = this.box({ x: side * 10, y: 1, z, w: 6, h: 2, d: 1.4, color: P.orange, tex: 'stripe', push: 10 });
      const ph = R() * Math.PI * 2;
      this.movers.push((t) => { p.col.x = side * (W / 2 + 2.5 - (Math.sin(t * 2 + ph) * 0.5 + 0.5) * 8); });
    }
    // finish
    this.box({ x: 0, y: -0.5, z: 214, w: W, h: 1, d: 16, color: P.yellow });
    this.arch(0, 0, this.finishZ, W, P.pink, 'FINISH');
    this.box({ x: 0, y: 2, z: 222.5, w: W, h: 4, d: 1, color: P.pink });
  }
  spawn(i, n) {
    const cols = 5, row = Math.floor(i / cols), col = i % cols;
    return { x: (col - (cols - 1) / 2) * 2.6, y: 0.2, z: 2 + row * 2.4, ry: 0 };
  }
  respawnPoint(body, best) {
    const z = this.checkpoints.filter(c => c <= (best ?? body.pos.z) + 1).pop() ?? 0;
    const y = z === 176 ? 2.5 : 0;
    return { x: (Math.random() - 0.5) * 8, y: y + 1, z: z + 2, ry: 0 };
  }
  isFinished(pos) { return pos.z > this.finishZ && pos.y > -2; }

  botThink(bot, t) {
    const p = bot.body.pos, b = bot.mem;
    b.lane ??= (Math.random() - 0.5) * 10;
    let tx = b.lane, tz = p.z + 8, jump = false;
    // sweepers: jump when the bar is about to pass under us
    for (const s of this.sweepers) {
      if (Math.abs(p.z - s.z) < 7.5 && bot.body.onGround) {
        const w = s.dir * s.speed;
        const tt = timeToBar(p.x, p.z, 0, s.z, w * t, w);
        if (tt > 0.02 && tt < 0.24 + (Math.random() - 0.5) * (1 - bot.skill) * 0.4 && Math.random() < 0.7 + bot.skill * 0.3) jump = true;
      }
    }
    // sliding platforms: wait at the front edge of whatever we're standing on until the next one lines up
    if (p.z > 62 && p.z < 102) {
      const next = this.rows.find(r => r.z - 2.1 > p.z + 0.3);
      let aligned = true;
      if (next) {
        const lead = 0.45;   // where will the platform be when we land?
        const fx = (c) => c.x + (c.vx || 0) * lead;
        const plat = next.plats.reduce((a, c) => Math.abs(fx(c) - p.x) < Math.abs(fx(a) - p.x) ? c : a);
        tx = fx(plat); tz = next.z;
        aligned = Math.abs(fx(plat) - p.x) < 1.2 + bot.skill * 0.6;
      } else { tx = p.x * 0.5; tz = 108; }
      const g = bot.body.ground;
      if (g && bot.body.onGround && g.kind === 'box') {
        const front = g.z + g.hz, riding = g.hx < 3;
        if (front - p.z < 0.9) {
          if (aligned) jump = true;
          else { tx = riding ? g.x : tx; tz = front - 1.3; }
        } else if (riding && !aligned) { tx = g.x; tz = front - 1; }
      }
    }
    // discs: aim for disc centres, hop across gaps
    if (p.z >= 106 && p.z < 150) {
      const d = this.discs.find(d => d.z > p.z - 1) || { x: 0, z: 150 };
      tx = d.x; tz = d.z + 2;
      if (bot.body.onGround && Math.random() < 0.04) jump = true;
      const onDisc = this.discs.some(dd => Math.hypot(p.x - dd.x, p.z - dd.z) < 5.2);
      if (onDisc && Math.hypot(p.x - d.x, p.z - d.z) > 4.2 && bot.body.onGround) jump = true;
      if (!onDisc && p.z > 108.5 && bot.body.onGround && Math.random() < 0.1) jump = true;
    }
    if (p.z >= 150 && p.z < 160) { tx = [-5, 0, 5].reduce((a, c) => Math.abs(c - p.x) < Math.abs(a - p.x) ? c : a); tz = 156.2; }
    if (p.y > 3 && p.z < 175) tz = 180;
    if (p.z > 184 && p.z < 206 && Math.random() < 0.03) jump = true;
    if (bot.stuck > 0.8 && bot.body.onGround) { jump = true; bot.stuck = 0; b.lane = (Math.random() - 0.5) * 10; }
    const mv = steer(p, tx, tz, 0.5);
    const sp = 0.75 + bot.skill * 0.25;
    return { x: mv.x * sp, z: mv.z * sp, jump, dive: false };
  }
}
