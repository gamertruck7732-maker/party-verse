// Bumper Brawl: a shrinking arena with sweeping arms. Dive into rivals to knock them off.
import * as THREE from 'three';
import { Level, PALETTE, steer, timeToBar } from './kit.js';

export class Bumper extends Level {
  constructor(scene, seed) {
    super(scene, seed);
    const P = PALETTE;
    this.type = 'survival';
    this.killY = -12;
    this.theme = ['#ff7b54', '#ffd6a5', '#ff9ccf'];
    this.R0 = 14;
    this.arena = this.cyl({ x: 0, y: -0.5, z: 0, r: this.R0, h: 1, color: P.orange, tex: 'stripe', segments: 48 });
    this.edge = new THREE.Mesh(new THREE.TorusGeometry(1, 0.03, 8, 64), this.mat('#ffffff', { emissive: '#ffffff', emissiveIntensity: 0.6 }));
    this.edge.rotation.x = Math.PI / 2;
    this.add(this.edge);
    this.hub = this.cyl({ x: 0, y: 0.6, z: 0, r: 1.2, h: 1.2, color: P.dark });
    this.arms = [0, 1].map(k => this.box({ x: 0, y: 0.55, z: 0, w: 2, h: 0.5, d: 0.6, color: P.red, tex: 'stripe', push: 14 }));
    this.pillars = [0, 1, 2, 3].map(k => this.cyl({ x: 0, y: 0.9, z: 0, r: 0.9, h: 1.8, color: P.teal, push: 9 }));
    this.w = 0.9;
    this.movers.push((t) => {
      const tt = Math.max(0, t);
      const r = Math.max(5, this.R0 - Math.max(0, tt - 8) * 0.12);
      this.radius = r;
      this.arena.col.r = r;
      this.edge.scale.set(r, r, 1);
      this.w = 0.8 + tt * 0.006;
      this.armAngle = tt * this.w + 0.5 * 0;
      this.arms.forEach((a, k) => {
        a.col.hx = r; a.col.ry = this.armAngle + k * Math.PI / 2;
        a.col.active = tt > 0 && (k === 0 || tt > 20);
      });
      this.pillars.forEach((p, k) => {
        const ang = k / 4 * Math.PI * 2 + Math.PI / 4 - tt * 0.3;
        p.col.x = Math.cos(ang) * r * 0.55; p.col.z = Math.sin(ang) * r * 0.55;
      });
    });
    this.decor.push(() => this.arms.forEach(a => { a.mesh.scale.x = a.col.hx * 2; a.mesh.visible = a.col.active; }));
  }
  spawn(i, n) {
    const a = i / n * Math.PI * 2;
    return { x: Math.cos(a) * 9, y: 0.2, z: Math.sin(a) * 9, ry: Math.atan2(-Math.cos(a), -Math.sin(a)) };
  }
  botThink(bot, t, ctx) {
    const b = bot.body, p = b.pos, m = bot.mem;
    const r = this.radius || this.R0;
    let tx, tz, dive = false, jump = false;
    // pick a victim sometimes
    let victim = null, best = 5;
    for (const o of ctx.players) {
      if (o.id === bot.id) continue;
      const d = Math.hypot(o.x - p.x, o.z - p.z);
      if (d < best) { best = d; victim = o; }
    }
    m.wander ??= { x: 0, z: 0, until: 0 };
    if (t > m.wander.until) {
      const a = Math.random() * Math.PI * 2, d = Math.random() * r * 0.5;
      m.wander = { x: Math.cos(a) * d, z: Math.sin(a) * d, until: t + 1.5 + Math.random() * 2 };
    }
    if (victim && t > 4 && bot.skill > 0.5) {
      tx = victim.x; tz = victim.z;
      if (best < 2.2 && b.onGround && Math.random() < 0.03 * bot.skill) dive = true;
    } else { tx = m.wander.x; tz = m.wander.z; }
    // stay away from the edge
    if (Math.hypot(p.x, p.z) > r - 2.5) { tx = 0; tz = 0; dive = false; }
    if (b.onGround) {
      for (let k = 0; k < this.arms.length; k++) {
        if (!this.arms[k].col.active) continue;
        const tt = timeToBar(p.x, p.z, 0, 0, this.armAngle + k * Math.PI / 2, this.w);
        if (tt > 0.02 && tt < 0.24 + (Math.random() - 0.5) * (1 - bot.skill) * 0.4) jump = Math.random() < 0.6 + bot.skill * 0.4;
      }
    }
    const mv = steer(p, tx, tz, 0.6);
    return { x: mv.x * 0.9, z: mv.z * 0.9, jump, dive };
  }
}
