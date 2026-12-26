// Block Party: walls slide across a floating stage. Jump the low ones, find the gap in the tall ones,
// or get shoved off the edge. The schedule comes from the seed, so every client sees the same walls.
import * as THREE from 'three';
import { Level, PALETTE, steer } from './kit.js';

const HALF = 11, TRAVEL = HALF + 3, LOW = 0.9, TALL = 3.2, THICK = 0.8, GAP = 3.4;

export class BlockParty extends Level {
  constructor(scene, seed) {
    super(scene, seed);
    const P = PALETTE, R = this.rand;
    this.type = 'survival';
    this.killY = -10;
    this.theme = ['#ff9a5c', '#ffe3c7', '#ffb7d5'];
    this.box({ x: 0, y: -0.75, z: 0, w: HALF * 2, h: 1.5, d: HALF * 2, color: '#fff4e8', tex: 'checker', color2: '#ffe0c4' });
    // dance-floor lights under the stage edge (decor)
    const rimColors = [P.pink, P.yellow, P.teal, P.purple];
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2;
      const strip = new THREE.Mesh(new THREE.BoxGeometry(HALF * 2 + 0.6, 0.35, 0.35), new THREE.MeshBasicMaterial({ color: rimColors[i] }));
      strip.position.set(Math.sin(a) * (HALF + 0.15), -0.1, Math.cos(a) * (HALF + 0.15)); strip.rotation.y = a; this.add(strip);
    }
    // build the whole wave schedule up front
    const colors = [P.pink, P.blue, P.orange, P.green, P.purple, P.red, P.teal];
    this.waves = [];
    let at = 4;
    for (let k = 0; at < 160; k++) {
      const lvl = Math.min(1, at / 90);
      const speed = 5.2 + lvl * 5.5 + R() * 0.8;
      const axis = R() < 0.5 ? 'x' : 'z';          // axis the wall travels along
      const dir = R() < 0.5 ? -1 : 1;
      const style = k < 2 ? 'low' : ['low', 'gap', 'gap', 'mixed'][Math.floor(R() * 4)];
      // segments along the wall: [from, to, height]
      let segs;
      if (style === 'low') segs = [[-HALF - 1, HALF + 1, LOW]];
      else {
        const nGaps = lvl < 0.5 ? 2 : 1;
        const centers = [];
        while (centers.length < nGaps) { const c = -HALF + 2.5 + R() * (HALF * 2 - 5); if (centers.every(o => Math.abs(o - c) > GAP + 2)) centers.push(c); }
        centers.sort((a, b) => a - b);
        segs = []; let from = -HALF - 1;
        for (const c of centers) { segs.push([from, c - GAP / 2, TALL]); if (style === 'mixed') segs.push([c - GAP / 2, c + GAP / 2, LOW]); from = c + GAP / 2; }
        segs.push([from, HALF + 1, TALL]);
      }
      const color = colors[k % colors.length];
      const parts = segs.map(([a, b, h]) => {
        const len = b - a, mid = (a + b) / 2;
        const it = axis === 'z'
          ? this.box({ x: mid, y: h / 2, z: 0, w: len, h, d: THICK, color, tex: h === LOW ? 'stripe' : null, push: h === LOW ? 0 : 9 })
          : this.box({ x: 0, y: h / 2, z: mid, w: THICK, h, d: len, color, tex: h === LOW ? 'stripe' : null, push: h === LOW ? 0 : 9 });
        it.col.active = false;
        return { it, a, b, h, mid };
      });
      const dur = TRAVEL * 2 / speed;
      this.waves.push({ at, dur, speed, axis, dir, parts, gaps: style === 'low' ? [] : segs.filter(s => s[2] === LOW || true) });
      at += Math.max(1.5, 4.2 - lvl * 2.6) + R() * 0.8;
    }
    this.movers.push((t) => {
      for (const w of this.waves) {
        const u = (t - w.at) / w.dur, on = u >= 0 && u <= 1;
        const pos = -w.dir * TRAVEL + w.dir * TRAVEL * 2 * Math.max(0, Math.min(1, u));
        w.pos = pos; w.on = on;
        for (const p of w.parts) {
          p.it.col.active = on;
          if (w.axis === 'z') p.it.col.z = pos; else p.it.col.x = pos;
        }
      }
    });
  }
  spawn(i, n) {
    const a = i / n * Math.PI * 2, r = 2.5 + (i % 3);
    return { x: Math.cos(a) * r, y: 0.2, z: Math.sin(a) * r, ry: 0 };
  }

  botThink(bot, t) {
    const b = bot.body, p = b.pos, m = bot.mem;
    m.home ??= { x: (Math.random() - 0.5) * 8, z: (Math.random() - 0.5) * 8 };
    let tx = m.home.x, tz = m.home.z, jump = false, urgent = 0;
    for (const w of this.waves) {
      if (!w.on) continue;
      const along = w.axis === 'z' ? p.z : p.x, side = w.axis === 'z' ? p.x : p.z;
      const dist = (along - w.pos) * w.dir;              // >0: wall still coming at us
      if (dist < -0.6 || dist > 9) continue;
      const tArrive = dist / w.speed;
      const seg = w.parts.find(s => side >= s.a - 0.4 && side <= s.b + 0.4);
      // find the safe spot along this wall: a gap, or a low segment
      const safe = [];
      if (!w.parts.some(s => s.h === TALL)) safe.push(side);
      else {
        let prev = -HALF - 1;
        for (const s of w.parts.filter(s => s.h === TALL)) { if (s.a - prev > 1) safe.push((prev + s.a) / 2); prev = s.b; }
        if (HALF + 1 - prev > 1) safe.push((prev + HALF + 1) / 2);
        for (const s of w.parts.filter(s => s.h === LOW)) safe.push(s.mid);
      }
      const goal = safe.reduce((a, c) => Math.abs(c - side) < Math.abs(a - side) ? c : a, safe[0] ?? 0);
      const gapHere = w.parts.find(s => s.h === TALL && side > s.a + 0.2 && side < s.b - 0.2) == null;
      if (tArrive < 2.6 && (!gapHere || Math.abs(goal - side) > 0.6) && tArrive > urgent - 10) {
        urgent = tArrive;
        if (w.axis === 'z') { tx = goal; tz = Math.max(-HALF + 2, Math.min(HALF - 2, p.z - w.dir * 0.6)); }
        else { tz = goal; tx = Math.max(-HALF + 2, Math.min(HALF - 2, p.x - w.dir * 0.6)); }
      }
      if (seg && seg.h === LOW && b.onGround && tArrive < 0.2 + 0.18 * bot.skill && tArrive > 0.02 && Math.random() < 0.55 + bot.skill * 0.45) jump = true;
    }
    // keep away from the edge
    tx = Math.max(-HALF + 2, Math.min(HALF - 2, tx)); tz = Math.max(-HALF + 2, Math.min(HALF - 2, tz));
    if (Math.random() < 0.004) m.home = { x: (Math.random() - 0.5) * 10, z: (Math.random() - 0.5) * 10 };
    const mv = steer(p, tx, tz, 0.6);
    const sp = 0.8 + bot.skill * 0.2;
    return { x: mv.x * sp, z: mv.z * sp, jump, dive: false };
  }
}
