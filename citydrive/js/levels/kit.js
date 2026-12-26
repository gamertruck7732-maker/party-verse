// Level-building kit: colliders paired with meshes, movers, decorations.
import * as THREE from 'three';
import { rng } from '../util.js';
import { snapshot } from '../physics.js';
import { font } from '../fonts.js';

const geoCache = new Map();
const boxGeo = new THREE.BoxGeometry(1, 1, 1);

function stripeTexture(a, b, n = 8) {
  const key = `s${a}${b}${n}`;
  if (geoCache.has(key)) return geoCache.get(key);
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d');
  for (let i = 0; i < n; i++) { x.fillStyle = i % 2 ? a : b; x.fillRect(i * 64 / n, 0, 64 / n, 64); }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  geoCache.set(key, t);
  return t;
}
function checkerTexture(a, b) {
  const key = `c${a}${b}`;
  if (geoCache.has(key)) return geoCache.get(key);
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d');
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { x.fillStyle = (i + j) % 2 ? a : b; x.fillRect(i * 32, j * 32, 32, 32); }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  geoCache.set(key, t);
  return t;
}

export const PALETTE = {
  floor: '#f7f3ff', floor2: '#e6dcff', pink: '#ff6fa8', orange: '#ff9f43', yellow: '#ffd93d',
  green: '#6bdb7b', blue: '#4ea8ff', purple: '#9b7bff', red: '#ff5470', teal: '#36d1c4', dark: '#3b3560',
};

export class Level {
  constructor(scene, seed = 1) {
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.colliders = [];
    this.items = [];          // {col, mesh}
    this.movers = [];         // (t, dt) => void
    this.decor = [];          // (t, dt) => void for visuals only
    this.rand = rng(seed);
    this.seed = seed;
    this.killY = -25;
    this.type = 'survival';
    this.theme = ['#1d2c66', '#8a7cc8', '#ffb59a'];   // dusk: deep blue to violet to a warm horizon
  }

  mat(color, opts = {}) {
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.05, ...opts });
    return m;
  }

  // Axis/yaw aligned box. w,h,d are full sizes; y is the box centre.
  box({ x = 0, y = 0, z = 0, w = 1, h = 1, d = 1, ry = 0, color = PALETTE.floor, tex = null, texRepeat = null, noMesh = false, ...flags }) {
    const col = { kind: 'box', x, y, z, hx: w / 2, hy: h / 2, hz: d / 2, ry, active: true, ...flags };
    snapshot(col);
    this.colliders.push(col);
    let mesh = null;
    if (!noMesh) {
      const m = this.mat(color);
      if (tex === 'stripe') { m.map = stripeTexture(color, '#ffffff').clone(); m.map.needsUpdate = true; m.color.set('#fff'); m.map.repeat.set(texRepeat?.[0] ?? w / 2, texRepeat?.[1] ?? 1); }
      if (tex === 'checker') { m.map = checkerTexture(color, flags.color2 || '#ffffff').clone(); m.map.needsUpdate = true; m.color.set('#fff'); m.map.repeat.set(w / 4, d / 4); }
      mesh = new THREE.Mesh(boxGeo, m);
      mesh.scale.set(w, h, d);
      mesh.castShadow = true; mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    const item = { col, mesh };
    this.items.push(item);
    this.sync(item);
    return item;
  }

  cyl({ x = 0, y = 0, z = 0, r = 2, h = 1, ry = 0, color = PALETTE.floor, segments = 32, tex = null, noMesh = false, ...flags }) {
    const col = { kind: 'cyl', x, y, z, r, hy: h / 2, ry, active: true, ...flags };
    snapshot(col);
    this.colliders.push(col);
    let mesh = null;
    if (!noMesh) {
      const m = this.mat(color);
      if (tex === 'stripe') { m.map = stripeTexture(color, '#ffffff', 16).clone(); m.map.needsUpdate = true; m.color.set('#fff'); m.map.repeat.set(1, 1); }
      const geo = new THREE.CylinderGeometry(1, 1, 1, segments);
      mesh = new THREE.Mesh(geo, m);
      mesh.scale.set(r, h, r);
      mesh.castShadow = true; mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    const item = { col, mesh };
    this.items.push(item);
    this.sync(item);
    return item;
  }

  sync({ col, mesh }) {
    if (!mesh) return;
    mesh.position.set(col.x, col.y, col.z);
    mesh.rotation.y = col.ry || 0;
    if (col.kind === 'cyl') mesh.scale.set(col.r, col.hy * 2, col.r);
    mesh.visible = col.active !== false || col.keepVisible === true;
  }

  // Decorative mesh (no collision)
  add(obj) { this.group.add(obj); return obj; }

  // Finish arch / gate decoration
  arch(x, y, z, w, color = PALETTE.pink, label = null) {
    const g = new THREE.Group();
    const m = this.mat(color);
    const postGeo = new THREE.CylinderGeometry(0.5, 0.5, 7, 16);
    for (const s of [-1, 1]) { const p = new THREE.Mesh(postGeo, m); p.position.set(s * w / 2, 3.5, 0); p.castShadow = true; g.add(p); }
    const top = new THREE.Mesh(new THREE.BoxGeometry(w + 1, 1.4, 1), this.mat('#ffffff'));
    top.position.y = 7.2; g.add(top);
    if (label) {
      const c = document.createElement('canvas'); c.width = 512; c.height = 64;
      const x2 = c.getContext('2d'); x2.fillStyle = color; x2.fillRect(0, 0, 512, 64);
      x2.fillStyle = '#fff'; x2.font = font(800, 42, true); x2.letterSpacing = '-0.5px'; x2.textAlign = 'center'; x2.textBaseline = 'middle';
      x2.fillText(label, 256, 34);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      for (const side of [0.51, -0.51]) {
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(w + 0.8, 1.2), new THREE.MeshBasicMaterial({ map: t }));
        sign.position.set(0, 7.2, side); if (side < 0) sign.rotation.y = Math.PI; g.add(sign);
      }
    }
    g.position.set(x, y, z);
    this.group.add(g);
    return g;
  }

  update(t, dt) {
    for (const it of this.items) snapshot(it.col);
    for (const m of this.movers) m(t, dt);
    for (const it of this.items) {
      const c = it.col;
      if (dt > 0) { c.vx = (c.x - c.px) / dt; c.vz = (c.z - c.pz) / dt; }
      this.sync(it);
    }
    for (const d of this.decor) d(t, dt);
  }

  // Hooks levels may override
  spawn(i, n) { const a = i / n * Math.PI * 2; return { x: Math.cos(a) * 4, y: 1, z: Math.sin(a) * 4, ry: 0 }; }
  respawnPoint(body) { return null; }   // races return a checkpoint
  isFinished(pos) { return false; }
  // 0..1 along a race course (races with a finishZ get this for free)
  progress(body) { return this.finishZ ? ((body.bestZ ?? body.pos.z) - (this.startZ ?? 0)) / (this.finishZ - (this.startZ ?? 0)) : null; }
  botThink(bot, t, ctx) { return { x: 0, z: 0, jump: false, dive: false }; }

  dispose() {
    this.group.traverse(o => {
      if (o.isMesh) { o.geometry !== boxGeo && o.geometry.dispose(); const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach(m => { m.map && m.map.dispose(); m.dispose(); }); }
    });
    this.group.removeFromParent();
  }
}

// Helper: direction from a to b with arrival steering, returns {x,z} length<=1
export function steer(from, tx, tz, slow = 1.5) {
  const dx = tx - from.x, dz = tz - from.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.05) return { x: 0, z: 0 };
  const s = Math.min(1, d / slow);
  return { x: dx / d * s, z: dz / d * s };
}

// Seconds until a bar rotating about (cx,cz) with angle `a` (three.js yaw) and angular speed `w`
// first touches a character standing at (px,pz). `margin` = bar half-thickness + character radius.
export function timeToBar(px, pz, cx, cz, a, w, margin = 0.75, half = false) {
  if (Math.abs(w) < 1e-4) return Infinity;
  const r = Math.max(0.5, Math.hypot(px - cx, pz - cz));
  const th = Math.atan2(-(pz - cz), px - cx);
  let d = w > 0 ? th - a : a - th;
  const period = half ? Math.PI * 2 : Math.PI;     // a half-arm only sweeps one side
  d = ((d % period) + period) % period;             // angle still to sweep before the bar centre arrives
  const arc = d * r;
  if (arc > period * r - margin) return 0;          // bar centre just passed but still overlapping
  return Math.max(0, (arc - margin) / (Math.abs(w) * r));
}
