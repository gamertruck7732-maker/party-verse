// Lava Climb: three spiral paths up a tower while the lava rises faster and faster.
import * as THREE from 'three';
import { Level, PALETTE, steer } from './kit.js';

export const lavaHeight = (t) => { const s = Math.max(0, t); return -3 + s * 0.4 + s * s * 0.0038; };

export class Lava extends Level {
  constructor(scene, seed) {
    super(scene, seed);
    const P = PALETTE, R = this.rand;
    this.type = 'survival';
    this.theme = ['#2a1033', '#ff7b54', '#3a0d12'];
    this.killY = -3;
    this.plats = [];
    const base = this.cyl({ x: 0, y: -0.5, z: 0, r: 11, h: 1, color: '#6b5b73', segments: 40 });
    this.plats.push({ col: base.col, path: -1, idx: 0 });
    // central obsidian spire (decor + wall)
    this.cyl({ x: 0, y: 28, z: 0, r: 3, h: 56, color: '#2d2238', segments: 12 });
    const colors = [P.orange, P.yellow, P.teal];
    for (let k = 0; k < 3; k++) {
      // paths wind around the OUTSIDE of the base disc, so no step ever hangs low over another
      let a = k / 3 * Math.PI * 2, rr = 13, y = 0;
      for (let i = 1; i <= 40; i++) {
        rr = Math.max(12.4, Math.min(14.6, rr + (R() - 0.5) * 1.4));
        a += (2.75 + R() * 0.5) / rr;
        y += 1.0 + R() * 0.45;
        const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
        const top = i === 40;
        const it = top
          ? this.cyl({ x, y: y - 0.4, z, r: 2.8, h: 0.8, color: P.pink, tex: 'stripe' })
          : (R() < 0.5 ? this.box({ x, y: y - 0.3, z, w: 2.7, h: 0.6, d: 2.7, ry: -a, color: colors[k] })
                       : this.cyl({ x, y: y - 0.3, z, r: 1.55, h: 0.6, color: colors[k] }));
        if (!top && i > 2 && R() < 0.14) {                // a few platforms sway along the path
          const bx = x, bz = z, ph = R() * 6, tx = -Math.sin(a), tz = Math.cos(a);
          this.movers.push((t) => { const s = Math.sin(t * 1.1 + ph) * 0.9; it.col.x = bx + tx * s; it.col.z = bz + tz * s; });
        }
        this.plats.push({ col: it.col, path: k, idx: i });
      }
    }
    // lava surface
    const lavaMat = new THREE.ShaderMaterial({
      uniforms: { t: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `uniform float t; varying vec2 vUv;
        float n(vec2 p){ return sin(p.x*9.+t*1.3)*sin(p.y*8.-t*1.1) + sin((p.x+p.y)*14.+t*2.)*.5; }
        void main(){ float v = n(vUv*3.) * .5 + .5; vec3 c = mix(vec3(.85,.18,.02), vec3(1.,.72,.12), smoothstep(.45,.95,v));
          gl_FragColor = vec4(c, 1.); }`,
    });
    this.lava = new THREE.Mesh(new THREE.CircleGeometry(80, 48), lavaMat);
    this.lava.rotation.x = -Math.PI / 2;
    this.add(this.lava);
    this.lavaLight = new THREE.PointLight('#ff6a00', 60, 40, 1.6);
    this.add(this.lavaLight);
    this.decor.push((t, dt) => {
      const y = lavaHeight(t);
      this.lava.position.y = y; this.lavaLight.position.set(0, y + 3, 0);
      lavaMat.uniforms.t.value = t;
      this.killY = y + 0.15;
      if (this.fx && Math.random() < dt * 30) { const a = Math.random() * 6.3, r = 3 + Math.random() * 12; this.fx.embers(Math.cos(a) * r, y + 0.2, Math.sin(a) * r); }
    });
  }
  spawn(i, n) {
    const a = i / n * Math.PI * 2;
    return { x: Math.cos(a) * 8, y: 0.2, z: Math.sin(a) * 8, ry: Math.atan2(Math.cos(a), Math.sin(a)) };
  }
  botThink(bot, t) {
    const b = bot.body, p = b.pos, m = bot.mem;
    const top = (c) => c.y + (c.hy || 0);
    // pick the next reachable step up: higher, close, ideally on the same path
    if (!m.target || top(m.target.col) <= p.y + 0.2 || (b.onGround && b.ground === m.target.col)) {
      let best = null, bs = Infinity;
      for (const pl of this.plats) {
        const dy = top(pl.col) - p.y, d = Math.hypot(pl.col.x - p.x, pl.col.z - p.z);
        if (dy < 0.4 || dy > 1.9 || d > 6.5) continue;
        const score = d + (m.path !== undefined && pl.path !== m.path ? 1.5 : 0) + Math.random() * (1 - bot.skill) * 3;
        if (score < bs) { bs = score; best = pl; }
      }
      if (best) { m.target = best; m.path = best.path; }
      else if (!m.target) {   // on the base: head for the nearest first step
        m.target = this.plats.filter(pl => pl.idx === 1).sort((a, c) => Math.hypot(a.col.x - p.x, a.col.z - p.z) - Math.hypot(c.col.x - p.x, c.col.z - p.z))[0];
      }
    }
    const c = m.target.col;
    const d = Math.hypot(c.x - p.x, c.z - p.z);
    let jump = false;
    const reach = (c.r || Math.max(c.hx, c.hz)) + 1.6;
    if (b.onGround && d < reach + 0.4 * bot.skill) jump = Math.random() < 0.55 + bot.skill * 0.45;
    if (bot.stuck > 0.6 && b.onGround) { jump = true; m.target = null; bot.stuck = 0; }
    const mv = steer(p, c.x, c.z, 0.25);
    const sp = 0.7 + bot.skill * 0.3;
    return { x: mv.x * sp, z: mv.z * sp, jump, dive: false };
  }
}
