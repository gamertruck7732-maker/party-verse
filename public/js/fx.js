// Lightweight pooled particle + ring effects (dust, sparks, confetti, shockwaves, blinks).
import * as THREE from 'three';

function dotTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.4, 'rgba(255,255,255,0.8)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

class Pool {
  constructor(scene, max, size, tex, blending) {
    this.max = max; this.n = 0;
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3); this.life = new Float32Array(max); this.maxLife = new Float32Array(max);
    this.base = new Float32Array(max * 3); this.grav = new Float32Array(max);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo = geo;
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({ size, map: tex, vertexColors: true, transparent: true, depthWrite: false, blending, sizeAttenuation: true }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);
    this.cursor = 0;
  }
  spawn(x, y, z, vx, vy, vz, color, life, grav) {
    const i = this.cursor; this.cursor = (this.cursor + 1) % this.max;
    this.pos.set([x, y, z], i * 3); this.vel.set([vx, vy, vz], i * 3);
    this.base.set([color.r, color.g, color.b], i * 3);
    this.life[i] = life; this.maxLife[i] = life; this.grav[i] = grav;
  }
  update(dt) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { this.col[i * 3] = this.col[i * 3 + 1] = this.col[i * 3 + 2] = 0; this.pos[i * 3 + 1] = -9999; continue; }
      this.life[i] -= dt;
      const k = Math.max(0, this.life[i] / this.maxLife[i]);
      this.vel[i * 3 + 1] -= this.grav[i] * dt;
      const drag = Math.exp(-1.5 * dt);
      this.vel[i * 3] *= drag; this.vel[i * 3 + 2] *= drag;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.col[i * 3] = this.base[i * 3] * k; this.col[i * 3 + 1] = this.base[i * 3 + 1] * k; this.col[i * 3 + 2] = this.base[i * 3 + 2] * k;
    }
    this.geo.attributes.position.needsUpdate = true; this.geo.attributes.color.needsUpdate = true;
  }
}

export class FX {
  constructor(scene, mobile = false) {
    const tex = dotTexture();
    this.scene = scene;
    this.small = new Pool(scene, mobile ? 300 : 600, 0.22, tex, THREE.AdditiveBlending);
    this.big = new Pool(scene, mobile ? 120 : 240, 0.9, tex, THREE.NormalBlending);
    this.rings = [];
    this.ringGeo = new THREE.TorusGeometry(1, 0.08, 6, 40);
    this.c = new THREE.Color();
  }
  burst(p, { count = 16, color = '#ffffff', speed = 5, up = 3, life = 0.6, big = false, grav = 9, spread = 1 } = {}) {
    const pool = big ? this.big : this.small;
    const col = this.c.set(color);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2, s = speed * (0.4 + Math.random() * 0.6);
      pool.spawn(p.x + (Math.random() - 0.5) * 0.3 * spread, p.y + 0.2, p.z + (Math.random() - 0.5) * 0.3 * spread,
        Math.cos(a) * s * spread, up * (0.5 + Math.random()), Math.sin(a) * s * spread, col, life * (0.6 + Math.random() * 0.6), grav);
    }
  }
  ring(p, radius = 4, color = '#ffffff', dur = 0.45) {
    const m = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }));
    m.rotation.x = Math.PI / 2; m.position.set(p.x, p.y + 0.25, p.z); m.scale.setScalar(0.3);
    this.scene.add(m);
    this.rings.push({ m, t: 0, dur, radius });
  }
  // named effects
  dust(p) { this.burst(p, { count: 6, color: '#d8d2e6', speed: 2.2, up: 0.8, life: 0.45, big: true, grav: 0 }); }
  sparks(p) { this.burst({ x: p.x, y: p.y + 0.8, z: p.z }, { count: 18, color: '#ffd23f', speed: 6, up: 4, life: 0.45 }); }
  confetti(p, n = 60) {
    for (const col of ['#ff5d73', '#ffd93d', '#4ea8ff', '#6bdb7b', '#9b7bff']) this.burst({ x: p.x, y: p.y + 1.6, z: p.z }, { count: n / 5, color: col, speed: 4, up: 9, life: 1.6, grav: 9 });
  }
  shock(p, radius, color) { this.ring(p, radius, color); this.burst(p, { count: 20, color, speed: radius * 2, up: 1.5, life: 0.5, grav: 2 }); }
  blink(a, b) {
    this.burst({ x: a.x, y: a.y + 0.8, z: a.z }, { count: 22, color: '#b388ff', speed: 3, up: 2, life: 0.5, grav: 0 });
    this.burst({ x: b.x, y: b.y + 0.8, z: b.z }, { count: 22, color: '#e1bee7', speed: 3, up: 2, life: 0.5, grav: 0 });
  }
  trail(p, color = '#ffffff') { this.burst({ x: p.x, y: p.y + 0.6, z: p.z }, { count: 2, color, speed: 0.6, up: 0.4, life: 0.35, grav: 0 }); }
  coin(p) { this.burst({ x: p.x, y: p.y + 0.5, z: p.z }, { count: 14, color: '#ffd23f', speed: 3, up: 5, life: 0.5, grav: 12 }); }
  embers(x, y, z) { this.small.spawn(x, y, z, (Math.random() - 0.5) * 0.6, 1.5 + Math.random() * 2, (Math.random() - 0.5) * 0.6, this.c.set(Math.random() < 0.5 ? '#ff6a00' : '#ffb020'), 1.4, -0.2); }
  boom(p) {
    this.ring(p, 6, '#ff6a00', 0.6);
    this.burst({ x: p.x, y: p.y + 1, z: p.z }, { count: 40, color: '#ff8a00', speed: 8, up: 6, life: 0.7, grav: 6 });
    this.burst({ x: p.x, y: p.y + 1, z: p.z }, { count: 14, color: '#555566', speed: 3, up: 2, life: 1.1, big: true, grav: -1 });
  }
  update(dt) {
    this.small.update(dt); this.big.update(dt);
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i]; r.t += dt;
      const k = r.t / r.dur;
      r.m.scale.setScalar(0.3 + k * r.radius);
      r.m.material.opacity = 0.9 * (1 - k);
      if (k >= 1) { r.m.removeFromParent(); r.m.material.dispose(); this.rings.splice(i, 1); }
    }
  }
}
