// Spin Cycle: jump-rope survival. Low bars sweep the disc and speed up over time.
import * as THREE from 'three';
import { Level, PALETTE, timeToBar, steer } from './kit.js';

export class Spin extends Level {
  constructor(scene, seed) {
    super(scene, seed);
    const P = PALETTE;
    this.type = 'survival';
    this.killY = -12;
    this.theme = ['#1fb6a6', '#c6fff4', '#fff3b0'];
    this.R = 11;
    this.cyl({ x: 0, y: -0.5, z: 0, r: this.R, h: 1, color: P.teal, tex: 'stripe', segments: 48 });
    this.cyl({ x: 0, y: 1.2, z: 0, r: 1, h: 2.4, color: P.dark });
    this.bar1 = this.box({ x: 0, y: 0.55, z: 0, w: this.R * 2 + 1, h: 0.45, d: 0.5, color: P.yellow, tex: 'stripe', push: 15 });
    this.bar2 = this.box({ x: 0, y: -2, z: 0, w: this.R * 2 + 1, h: 0.45, d: 0.5, color: P.pink, tex: 'stripe', push: 15 });
    // fun light ring
    const ring = new THREE.Mesh(new THREE.TorusGeometry(this.R, 0.12, 8, 80), this.mat('#ffffff', { emissive: '#fff3b0', emissiveIntensity: 1 }));
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.02; this.add(ring);
    this.movers.push((t) => {
      const tt = Math.max(0, t);
      this.w1 = 1.1 + tt * 0.028;
      this.a1 = 1.1 * tt + 0.014 * tt * tt;
      this.bar1.col.ry = this.a1;
      const t2 = Math.max(0, tt - 25);
      this.w2 = -(0.9 + t2 * 0.025);
      this.a2 = Math.PI / 2 - (0.9 * t2 + 0.0125 * t2 * t2);
      this.bar2.col.ry = this.a2;
      this.bar2.col.y = tt < 25 ? -2 : Math.min(0.55, -2 + (tt - 25) * 1.4);
      this.bar2.col.active = tt > 26.5;
      this.bar2.keep = true;
    });
    this.decor.push(() => { this.bar2.mesh.visible = this.bar2.col.y > -1.5; });
  }
  spawn(i, n) {
    const a = (i + 0.25) / n * Math.PI * 2;   // never on the bar's starting line
    return { x: Math.cos(a) * 6.5, y: 0.2, z: Math.sin(a) * 6.5, ry: Math.atan2(-Math.cos(a), -Math.sin(a)) };
  }
  botThink(bot, t) {
    const b = bot.body, p = b.pos, m = bot.mem;
    let jump = false;
    if (!m.spot) {   // drift around the ring, never through the middle
      const a = Math.atan2(p.z, p.x) + (Math.random() - 0.5) * 1.2, d = 4 + Math.random() * 4;
      m.spot = { x: Math.cos(a) * d, z: Math.sin(a) * d };
    }
    if (b.onGround) {
      const err = (1 - bot.skill) * 0.22;
      const t1 = timeToBar(p.x, p.z, 0, 0, this.a1 ?? 0, this.w1 ?? 1);
      const t2 = this.bar2.col.active ? timeToBar(p.x, p.z, 0, 0, this.a2, this.w2) : Infinity;
      const tn = Math.min(t1, t2);
      if (tn > 0.02 && tn < 0.24 + (Math.random() - 0.5) * err * 2) jump = Math.random() < 0.8 + bot.skill * 0.2;
    }
    if (Math.random() < 0.004) m.spot = null;
    const mv = steer(p, m.spot?.x ?? 0, m.spot?.z ?? 0, 1);
    return { x: mv.x * 0.6, z: mv.z * 0.6, jump, dive: false };
  }
}
