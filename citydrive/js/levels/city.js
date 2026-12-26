// City Drive: a London-style city, about 7.5 km across, streamed in around you in 4 x 4-block chunks.
// Buildings, roads, pavements, trees, lamps and parked cars are merged into a few meshes per chunk
// (one per material), so a whole neighbourhood draws in a few dozen calls. Pedestrians walk the
// pavements, traffic keeps left, and the landmarks are always there on the skyline.
import * as THREE from 'three';
import { Level } from './kit.js';
import * as C from './citylayout.js';
import * as T from './citytex.js';
import { buildCar, animateCar } from '../vehicle.js';

const CH = 4;                         // blocks per chunk side
const NCH = Math.ceil(C.N / CH);
const SLAB = 0.15;                    // pavement height
const { N, PAVE, LANE } = C;
const col = (hex, k = 1) => { const c = new THREE.Color(hex); return [c.r * k, c.g * k, c.b * k]; };
const WHITE = [1, 1, 1];

// ---------- a bucket of triangles for one material ----------
class Bucket {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; }
  quad(a, b, c, d, n, uv, cl = WHITE) {
    const o = this.p.length / 3;
    this.p.push(...a, ...b, ...c, ...d);
    for (let k = 0; k < 4; k++) { this.n.push(n[0], n[1], n[2]); this.c.push(cl[0], cl[1], cl[2]); }
    this.u.push(uv[0], uv[1], uv[2], uv[1], uv[2], uv[3], uv[0], uv[3]);
    this.i.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  tri(a, b, c, uvs, cl = WHITE) {
    const o = this.p.length / 3, e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], l = Math.hypot(...n) || 1;
    this.p.push(...a, ...b, ...c);
    for (let k = 0; k < 3; k++) { this.n.push(n[0] / l, n[1] / l, n[2] / l); this.c.push(cl[0], cl[1], cl[2]); }
    this.u.push(...uvs); this.i.push(o, o + 1, o + 2);
  }
  // append any geometry with a transform
  geo(g, m, cl = WHITE) {
    const P = g.attributes.position, Nn = g.attributes.normal, U = g.attributes.uv, o = this.p.length / 3;
    const v = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(m);
    for (let k = 0; k < P.count; k++) {
      v.fromBufferAttribute(P, k).applyMatrix4(m); this.p.push(v.x, v.y, v.z);
      v.fromBufferAttribute(Nn, k).applyMatrix3(nm).normalize(); this.n.push(v.x, v.y, v.z);
      this.u.push(U ? U.getX(k) : 0, U ? U.getY(k) : 0); this.c.push(cl[0], cl[1], cl[2]);
    }
    if (g.index) for (let k = 0; k < g.index.count; k++) this.i.push(o + g.index.getX(k));
    else for (let k = 0; k < P.count; k++) this.i.push(o + k);
  }
  get empty() { return this.i.length === 0; }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.p.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1));
    g.computeBoundingSphere();
    return g;
  }
}
class Builder {
  constructor() { this.b = new Map(); }
  get(name) { let b = this.b.get(name); if (!b) { b = new Bucket(); this.b.set(name, b); } return b; }
  // a horizontal rectangle; tile = metres per texture repeat
  top(name, x0, z0, x1, z1, y, tile = 4, cl = WHITE) { this.get(name).quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [0, 1, 0], [x0 / tile, -z1 / tile, x1 / tile, -z0 / tile], cl); }
  // a vertical wall facing 'n' | 'e' | 's' | 'w' (north = -z)
  wall(name, face, a0, a1, c, y0, y1, uv, cl = WHITE) {
    const B = this.get(name);
    if (face === 's') B.quad([a0, y0, c], [a1, y0, c], [a1, y1, c], [a0, y1, c], [0, 0, 1], uv, cl);
    else if (face === 'n') B.quad([a1, y0, c], [a0, y0, c], [a0, y1, c], [a1, y1, c], [0, 0, -1], uv, cl);
    else if (face === 'e') B.quad([c, y0, a1], [c, y0, a0], [c, y1, a0], [c, y1, a1], [1, 0, 0], uv, cl);
    else B.quad([c, y0, a0], [c, y0, a1], [c, y1, a1], [c, y1, a0], [-1, 0, 0], uv, cl);
  }
  // a facade wall whose texture tiles in whole window bays and storeys
  facade(name, face, a0, a1, c, y0, y1, tx, cl, base = SLAB) {
    const len = Math.abs(a1 - a0), bays = Math.max(1, Math.round(len / tx.bay));
    this.wall(name, face, a0, a1, c, y0, y1, [0, (y0 - base) / tx.floor, bays, (y1 - base) / tx.floor], cl);
  }
  // an axis-aligned building: four facades and a flat roof. skip = faces to leave out
  block(fac, roof, x0, z0, x1, z1, y0, y1, tx, cl = WHITE, skip = '') {
    if (!skip.includes('n')) this.facade(fac, 'n', x0, x1, z0, y0, y1, tx, cl);
    if (!skip.includes('s')) this.facade(fac, 's', x0, x1, z1, y0, y1, tx, cl);
    if (!skip.includes('e')) this.facade(fac, 'e', z0, z1, x1, y0, y1, tx, cl);
    if (!skip.includes('w')) this.facade(fac, 'w', z0, z1, x0, y0, y1, tx, cl);
    if (roof) this.top(roof, x0, z0, x1, z1, y1, 6);
  }
  // a plain box (no tiling texture), e.g. kerbs, posts, pedestals
  box(name, cx, y0, cz, w, h, d, cl = WHITE, tile = 2) {
    const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2, y1 = y0 + h;
    this.wall(name, 'n', x0, x1, z0, y0, y1, [0, 0, w / tile, h / tile], cl); this.wall(name, 's', x0, x1, z1, y0, y1, [0, 0, w / tile, h / tile], cl);
    this.wall(name, 'e', z0, z1, x1, y0, y1, [0, 0, d / tile, h / tile], cl); this.wall(name, 'w', z0, z1, x0, y0, y1, [0, 0, d / tile, h / tile], cl);
    this.top(name, x0, z0, x1, z1, y1, tile, cl);
  }
}

// ---------- materials (shared by every chunk) ----------
let MATS = null;
function materials() {
  if (MATS) return MATS;
  const std = (t, o = {}) => new THREE.MeshStandardMaterial({ map: t.map || null, normalMap: t.normalMap || null, roughnessMap: t.roughnessMap || null, vertexColors: true, roughness: 1, metalness: 0, ...o });
  const plain = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0, vertexColors: true, ...o });
  const paint = (o = {}) => plain('#ffffff', { roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, ...o });
  MATS = {
    asphalt: std(T.asphalt(), { normalScale: new THREE.Vector2(0.5, 0.5) }),
    paving: std(T.paving(), { normalScale: new THREE.Vector2(0.7, 0.7) }),
    kerb: plain('#a7a39b', { roughness: 0.92 }),
    grass: std(T.grass(), { normalScale: new THREE.Vector2(0.6, 0.6) }),
    paint: paint(),
    water: new THREE.MeshStandardMaterial({ color: '#33505c', roughness: 0.06, metalness: 0.15, normalMap: T.water().normalMap, normalScale: new THREE.Vector2(0.35, 0.35), envMapIntensity: 1.3 }),
    pond: new THREE.MeshStandardMaterial({ color: '#3d5e62', roughness: 0.05, metalness: 0.1, normalMap: T.water().normalMap, normalScale: new THREE.Vector2(0.2, 0.2), polygonOffset: true, polygonOffsetFactor: -1 }),
    brickStock: std(T.brickStock()), brickRed: std(T.brickRed()), stucco: std(T.stucco()), stone: std(T.stone()), concrete: std(T.concrete()),
    modern: std(T.modernBand(), { metalness: 0.15, envMapIntensity: 1.1 }),
    glass: std(T.glassWall(), { metalness: 0.6, envMapIntensity: 1.5 }),
    gravel: std(T.gravelRoof(), { roughness: 0.95 }), slate: std(T.slate(), { roughness: 0.75 }),
    shopfront: std(T.shopfront(), { envMapIntensity: 1.2 }),
    metal: plain('#202326', { roughness: 0.45, metalness: 0.6 }),
    steel: plain('#9aa1a8', { roughness: 0.35, metalness: 0.8 }),
    lamp: plain('#fff4d6', { emissive: '#ffe9b8', emissiveIntensity: 0.5, roughness: 0.3 }),
    trunk: plain('#76695a', { roughness: 1 }), leaf: plain('#ffffff', { roughness: 0.9 }),
    white: plain('#ecedee', { roughness: 0.45, metalness: 0.1 }), red: plain('#c8102e', { roughness: 0.4, metalness: 0.1 }),
    redGlow: plain('#ff3344', { emissive: '#ff1f33', emissiveIntensity: 1.4 }), amber: plain('#ffb020', { emissive: '#ff9a00', emissiveIntensity: 1.2 }),
    solar: plain('#1a2740', { roughness: 0.15, metalness: 0.7 }),
    camYellow: plain('#f2c12e', { roughness: 0.45, metalness: 0.1 }), signalBox: plain('#15171a', { roughness: 0.5, metalness: 0.3 }),
    carBody: plain('#ffffff', { roughness: 0.3, metalness: 0.55, envMapIntensity: 1.2 }), carGlass: plain('#151b22', { roughness: 0.08, metalness: 0.5 }), tyre: plain('#141414', { roughness: 0.9 }),
    wood: plain('#8a6440', { roughness: 0.85 }), bronze: plain('#5a4a35', { roughness: 0.4, metalness: 0.8 }),
    lead: plain('#7d858c', { roughness: 0.5, metalness: 0.6 }), gold: plain('#c9a548', { roughness: 0.3, metalness: 1, emissive: '#3a2a00', emissiveIntensity: 0.3 }),
  };
  for (let v = 0; v < 6; v++) MATS['house' + v] = std(T.houseFront(v));
  return MATS;
}
const GROUND = new Set(['asphalt', 'paving', 'kerb', 'grass', 'paint', 'water', 'pond']);
const TX = () => ({ brickStock: T.brickStock(), brickRed: T.brickRed(), stucco: T.stucco(), stone: T.stone(), concrete: T.concrete(), modern: T.modernBand(), glass: T.glassWall() });
const PASTEL = ['#f6d4d9', '#d8e7f3', '#e3f0dc', '#f7ecc8', '#efe6f5', '#ffffff', '#fde2c8'];
const CAR_PAINT = ['#e9ecef', '#1b1d21', '#8e959c', '#2b4a7a', '#7a1f24', '#f2f2f0', '#3a3f46', '#5b6b5a', '#b8bcc0', '#0f2c4a'];

// shared primitive geometries for trees, posts and the like
const ICO = new THREE.IcosahedronGeometry(1, 1), CYL = new THREE.CylinderGeometry(1, 1, 1, 10), CYL6 = new THREE.CylinderGeometry(1, 1, 1, 6), SPH = new THREE.SphereGeometry(1, 16, 10);
const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S3 = new THREE.Vector3();
const mat = (x, y, z, sx, sy, sz, ry = 0) => M4.compose(V.set(x, y, z), Q.setFromAxisAngle(S3.set(0, 1, 0), ry), new THREE.Vector3(sx, sy, sz));

function tree(B, x, z, s, R) {
  const h = 3.2 * s;
  B.get('trunk').geo(CYL6, mat(x, SLAB + h / 2, z, 0.22 * s, h, 0.22 * s));
  const g = 0.75 + R() * 0.3, base = [0.28 * g, 0.42 * g, 0.18 * g];
  for (let k = 0; k < 5; k++) {
    const a = R() * Math.PI * 2, r = (k ? 1.4 : 0) * s, cs = (1.5 + R() * 0.8) * s;
    const t = 0.85 + R() * 0.3;
    B.get('leaf').geo(ICO, mat(x + Math.cos(a) * r, SLAB + h + 1.2 * s + (k ? R() * 1.4 * s : 1.2 * s), z + Math.sin(a) * r, cs, cs * 0.85, cs, R() * 3), [base[0] * t, base[1] * t, base[2] * t]);
  }
}
// London street lamp
function lamp(B, x, z) {
  B.get('metal').geo(CYL6, mat(x, SLAB + 2.6, z, 0.07, 5.2, 0.07));
  B.get('metal').geo(CYL6, mat(x, SLAB + 0.3, z, 0.16, 0.6, 0.16));
  B.get('lamp').geo(CYL6, mat(x, SLAB + 5.45, z, 0.26, 0.5, 0.26));
  B.get('metal').geo(CYL6, mat(x, SLAB + 5.78, z, 0.3, 0.12, 0.3));
}
function parkedCar(B, x, z, ry, paint, boxes) {
  const along = Math.abs(Math.sin(ry)) > 0.5;
  const w = 1.8, l = 4.4;
  const bw = along ? l : w, bd = along ? w : l;
  B.box('carBody', x, 0.32, z, bw, 0.72, bd, paint);
  const cw = along ? 2.4 : 1.6, cd = along ? 1.6 : 2.4;
  B.box('carGlass', x, 1.04, z, cw, 0.5, cd);
  B.box('carBody', x, 1.53, z, cw * 0.92, 0.06, cd * 0.92, paint);
  const rot = along ? new THREE.Matrix4().makeRotationX(Math.PI / 2) : new THREE.Matrix4().makeRotationZ(Math.PI / 2), sc = new THREE.Matrix4().makeScale(0.34, 0.24, 0.34);
  for (const a of [-1, 1]) for (const b of [-1, 1]) B.get('tyre').geo(CYL, new THREE.Matrix4().makeTranslation(x + (along ? a * 1.35 : b * 0.82), 0.34, z + (along ? b * 0.82 : a * 1.35)).multiply(rot).multiply(sc));
  boxes.push({ x, z, hx: bw / 2, hz: bd / 2, top: 1.6 });
}

// ---------- one chunk ----------
function buildChunk(ci, cj, home) {
  const B = new Builder(), boxes = [], tx = TX();
  const i0 = ci * CH, i1 = Math.min(N, i0 + CH), j0 = cj * CH, j1 = Math.min(N, j0 + CH);
  const kEnd = i1 === N ? N : i1 - 1, mEnd = j1 === N ? N : j1 - 1;
  const X0 = C.roadAt(i0) - C.roadW(i0) / 2, Z0 = C.roadAt(j0) - C.roadW(j0) / 2;
  const X1 = i1 === N ? C.roadAt(N) + C.roadW(N) / 2 : C.roadAt(i1) - C.roadW(i1) / 2, Z1 = j1 === N ? C.roadAt(N) + C.roadW(N) / 2 : C.roadAt(j1) - C.roadW(j1) / 2;
  let wet = false;
  // walls where a road or pavement meets the river: an embankment face and a parapet
  const embank = (face, a0, a1, c) => {
    const s = face === 's' || face === 'e' ? 1 : -1;
    B.wall('kerb', face, a0, a1, c, -1.6, 0.02, [0, 0, Math.abs(a1 - a0) / 2, 1]);
    const t = 0.45, h = 1.05;
    if (face === 'n' || face === 's') B.box('stone', (a0 + a1) / 2, 0, c - s * t / 2, Math.abs(a1 - a0), h, t, WHITE, 1.2);
    else B.box('stone', c - s * t / 2, 0, (a0 + a1) / 2, t, h, Math.abs(a1 - a0), WHITE, 1.2);
    wet = true;
  };
  // ---- roads ----
  for (let k = i0; k <= kEnd; k++) for (let j = j0; j < j1; j++) {
    if (!C.vSeg(k, j)) { wet = true; continue; }
    const w = C.roadW(k), x = C.roadAt(k), za = C.blockLo(j), zb = C.blockHi(j);
    B.top('asphalt', x - w / 2, za, x + w / 2, zb, 0, 6);
    const bridge = C.isBridge(k, j);
    if (bridge) {
      for (const s of [-1, 1]) { B.box('stone', x + s * (w / 2 - 0.25), 0, (za + zb) / 2, 0.5, 1.15, zb - za, WHITE, 1.2); B.wall('stone', s > 0 ? 'e' : 'w', za, zb, x + s * w / 2, -1.2, 0, [0, 0, (zb - za) / 2, 1]); }
      B.box('stone', x, -1.8, (za + zb) / 2, w * 0.5, 0.7, 5, WHITE, 1.2);
      wet = true;
    } else {
      if (C.isWater(k - 1, j)) embank('w', za, zb, x - w / 2);
      if (C.isWater(k, j)) embank('e', za, zb, x + w / 2);
    }
    markings(B, 'ns', x, za, zb, w, k, j, bridge);
    // parked cars on side streets
    if (!C.isAve(k) && !bridge) for (const s of [-1, 1]) {
      const n = Math.floor(C.hash(k, j, s + 40) * 3.2);
      for (let q = 0; q < n; q++) { const z = za + 7 + (q + C.hash(k, j, q + s * 9)) * ((zb - za - 14) / Math.max(1, n)); parkedCar(B, x + s * (w / 2 - 1.15), z, 0, col(CAR_PAINT[Math.floor(C.hash(k, j, q * 3 + s) * CAR_PAINT.length)]), boxes); }
    }
  }
  for (let m = j0; m <= mEnd; m++) for (let i = i0; i < i1; i++) {
    if (!C.hSeg(m, i)) { wet = true; continue; }
    const w = C.roadW(m), z = C.roadAt(m), xa = C.blockLo(i), xb = C.blockHi(i);
    B.top('asphalt', xa, z - w / 2, xb, z + w / 2, 0, 6);
    if (C.isWater(i, m - 1)) embank('n', xa, xb, z - w / 2);
    if (C.isWater(i, m)) embank('s', xa, xb, z + w / 2);
    markings(B, 'ew', z, xa, xb, w, m, i, false);
    if (!C.isAve(m)) for (const s of [-1, 1]) {
      const n = Math.floor(C.hash(i, m, s + 70) * 3.2);
      for (let q = 0; q < n; q++) { const x = xa + 7 + (q + C.hash(i, m, q + s * 5)) * ((xb - xa - 14) / Math.max(1, n)); parkedCar(B, x, z + s * (w / 2 - 1.15), Math.PI / 2, col(CAR_PAINT[Math.floor(C.hash(i, m, q * 7 + s) * CAR_PAINT.length)]), boxes); }
    }
  }
  for (let k = i0; k <= kEnd; k++) for (let m = j0; m <= mEnd; m++) {
    const arms = [C.hSeg(m, k - 1), C.hSeg(m, k), C.vSeg(k, m - 1), C.vSeg(k, m)];
    if (!arms.some(Boolean)) { wet = true; continue; }
    const x = C.roadAt(k), z = C.roadAt(m), wk = C.roadW(k) / 2, wm = C.roadW(m) / 2;
    B.top('asphalt', x - wk, z - wm, x + wk, z + wm, 0, 6);
    // dead ends at the river get a wall
    if (!arms[0] && C.overWater(x - wk - 3, z)) embank('w', z - wm, z + wm, x - wk);
    if (!arms[1] && C.overWater(x + wk + 3, z)) embank('e', z - wm, z + wm, x + wk);
    if (!arms[2] && C.overWater(x, z - wm - 3)) embank('n', x - wk, x + wk, z - wm);
    if (!arms[3] && C.overWater(x, z + wm + 3)) embank('s', x - wk, x + wk, z + wm);
    // zebra crossings with Belisha beacons on some side-street crossings
    if (!C.isAve(k) && !C.isAve(m) && C.hash(k, m, 3) < 0.22 && arms[2] && arms[3]) {
      for (const sz of [-1, 1]) {
        for (let q = -3; q <= 3; q++) B.top('paint', x + q * 1.7 - 0.4, z + sz * (wm + 1.3) - 1.2, x + q * 1.7 + 0.4, z + sz * (wm + 1.3) + 1.2, 0.012, 1);
        for (const sx of [-1, 1]) { const px = x + sx * (wk + 0.6), pz = z + sz * (wm + 1.3); B.get('metal').geo(CYL6, mat(px, SLAB + 1.4, pz, 0.06, 2.8, 0.06)); B.get('amber').geo(SPH, mat(px, SLAB + 2.95, pz, 0.2, 0.2, 0.2)); }
      }
    }
  }
  // ---- blocks ----
  for (let i = i0; i < i1; i++) for (let j = j0; j < j1; j++) {
    const kind = C.kindAt(i, j);
    if (kind === C.K.WATER) { wet = true; continue; }
    const x0 = C.blockLo(i), x1 = C.blockHi(i), z0 = C.blockLo(j), z1 = C.blockHi(j);
    const R = C.rng(Math.floor(C.hash(i, j, 99) * 4294967295));
    // the pavement slab and its kerbs (deep embankment walls where it meets the river)
    const park = kind === C.K.PARK;
    if (park) { B.top('paving', x0, z0, x1, z0 + PAVE, SLAB, 3.6); B.top('paving', x0, z1 - PAVE, x1, z1, SLAB, 3.6); B.top('paving', x0, z0 + PAVE, x0 + PAVE, z1 - PAVE, SLAB, 3.6); B.top('paving', x1 - PAVE, z0 + PAVE, x1, z1 - PAVE, SLAB, 3.6); B.top('grass', x0 + PAVE, z0 + PAVE, x1 - PAVE, z1 - PAVE, SLAB, 8); }
    else B.top(kind === C.K.CHARGE ? 'asphalt' : 'paving', x0, z0, x1, z1, SLAB, kind === C.K.CHARGE ? 6 : 3.6);
    if (kind === C.K.CHARGE) { B.top('paving', x0, z0, x1, z0 + 3, SLAB + 0.005, 3.6); B.top('paving', x0, z0 + 3, x0 + 3, z1, SLAB + 0.005, 3.6); B.top('paving', x1 - 3, z0 + 3, x1, z1, SLAB + 0.005, 3.6); }
    const deep = (px, pz) => C.overWater(px, pz) ? -1.6 : 0;
    B.wall('kerb', 'n', x0, x1, z0, deep((x0 + x1) / 2, z0 - 2), SLAB, [0, 0, (x1 - x0) / 2, 0.3]);
    B.wall('kerb', 's', x0, x1, z1, deep((x0 + x1) / 2, z1 + 2), SLAB, [0, 0, (x1 - x0) / 2, 0.3]);
    B.wall('kerb', 'w', z0, z1, x0, deep(x0 - 2, (z0 + z1) / 2), SLAB, [0, 0, (z1 - z0) / 2, 0.3]);
    B.wall('kerb', 'e', z0, z1, x1, deep(x1 + 2, (z0 + z1) / 2), SLAB, [0, 0, (z1 - z0) / 2, 0.3]);
    if (kind === C.K.LANDMARK) continue;       // landmarks are built separately and always shown
    const ix0 = x0 + PAVE, ix1 = x1 - PAVE, iz0 = z0 + PAVE, iz1 = z1 - PAVE;
    if (kind === C.K.TOWER) towers(B, boxes, R, i, j, ix0, iz0, ix1, iz1, tx);
    else if (kind === C.K.FLATS) flats(B, boxes, R, i, j, ix0, iz0, ix1, iz1, tx);
    else if (kind === C.K.SHOPS) shops(B, boxes, R, i, j, ix0, iz0, ix1, iz1, tx);
    else if (kind === C.K.HOUSES) houses(B, boxes, R, i, j, x0, z0, x1, z1, tx, home);
    else if (kind === C.K.PARK) parkBlock(B, boxes, R, i, j, ix0, iz0, ix1, iz1);
    else if (kind === C.K.PLAZA) plaza(B, boxes, R, i, j, x0, z0, x1, z1);
    else if (kind === C.K.CHARGE) charger(B, boxes, i, j);
    // street furniture along the pavement: lamps, and plane trees facing avenues
    for (const [side, along0, along1, c] of [['n', x0, x1, z0 + 0.7], ['s', x0, x1, z1 - 0.7], ['w', z0, z1, x0 + 0.7], ['e', z0, z1, x1 - 0.7]]) {
      const ave = side === 'n' ? C.isAve(j) : side === 's' ? C.isAve(j + 1) : side === 'w' ? C.isAve(i) : C.isAve(i + 1);
      for (let a = along0 + 6; a < along1 - 4; a += 20) { if (side === 'n' || side === 's') lamp(B, a, c); else lamp(B, c, a); }
      if ((ave || park) && kind !== C.K.CHARGE) for (let a = along0 + 12; a < along1 - 8; a += 13) { const tc = side === 'n' ? z0 + 1.9 : side === 's' ? z1 - 1.9 : side === 'w' ? x0 + 1.9 : x1 - 1.9; if (side === 'n' || side === 's') tree(B, a, tc, 1.05, R); else tree(B, tc, a, 1.05, R); }
    }
    // a red post box or phone box on some corners
    const rc = C.hash(i, j, 55);
    if (rc < 0.18 && !park) { B.get('red').geo(CYL, mat(x0 + 1.4, SLAB + 0.75, z0 + 1.4, 0.28, 1.5, 0.28)); B.get('red').geo(SPH, mat(x0 + 1.4, SLAB + 1.5, z0 + 1.4, 0.29, 0.18, 0.29)); boxes.push({ x: x0 + 1.4, z: z0 + 1.4, hx: 0.3, hz: 0.3, top: 1.7 }); }
    else if (rc > 0.9 && !park) { B.box('red', x1 - 1.6, SLAB, z1 - 1.6, 1, 2.5, 1); B.box('carGlass', x1 - 1.6, SLAB + 0.9, z1 - 1.6, 1.02, 1.3, 0.8); B.box('carGlass', x1 - 1.6, SLAB + 0.9, z1 - 1.6, 0.8, 1.3, 1.02); B.box('red', x1 - 1.6, SLAB + 2.5, z1 - 1.6, 1.08, 0.25, 1.08); boxes.push({ x: x1 - 1.6, z: z1 - 1.6, hx: 0.55, hz: 0.55, top: 2.8 }); }
  }
  if (wet) B.top('water', X0, Z0, X1, Z1, -1.1, 30);
  // Underground entrances: steps going down, railings and the roundel
  const group = new THREE.Group(), M = materials();
  for (const s of C.TUBE) {
    if (s.i < i0 || s.i >= i1 || s.j < j0 || s.j >= j1) continue;
    const x0 = C.blockLo(s.i) + 0.6, z0 = C.blockLo(s.j) + 0.6, x1 = x0 + 2.6, z1 = z0 + 4;
    B.top('carGlass', x0 + 0.2, z0 + 0.2, x1 - 0.2, z1, SLAB + 0.01, 1);
    for (let k = 0; k < 6; k++) B.top('kerb', x0 + 0.2, z1 - (k + 1) * 0.6, x1 - 0.2, z1 - k * 0.6 - 0.05, SLAB + 0.02 - k * 0.0, 1, col('#cfcac0', 1 - k * 0.12));
    for (const [a, b, c, d] of [[x0, z0, x0 + 0.25, z1], [x1 - 0.25, z0, x1, z1], [x0, z0, x1, z0 + 0.25]]) { B.box('stone', (a + c) / 2, SLAB, (b + d) / 2, c - a, 1.05, d - b, WHITE, 1); boxes.push({ x: (a + c) / 2, z: (b + d) / 2, hx: (c - a) / 2, hz: (d - b) / 2, top: 1.2 }); }
    for (let z = z0; z <= z1; z += 0.5) { B.box('metal', x0 + 0.12, SLAB + 1.05, z, 0.05, 0.5, 0.05); B.box('metal', x1 - 0.12, SLAB + 1.05, z, 0.05, 0.5, 0.05); }
    const rx = x1 + 0.6, rz = z1 + 0.3;
    B.get('metal').geo(CYL6, mat(rx, SLAB + 1.7, rz, 0.07, 3.4, 0.07));
    const rg = new THREE.Group(); rg.position.set(rx, SLAB + 3.55, rz);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.17, 10, 40), new THREE.MeshStandardMaterial({ color: '#dc241f', roughness: 0.35, emissive: '#dc241f', emissiveIntensity: 0.25 }));
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.46, 32), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.4, side: THREE.DoubleSide }));
    const bar = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.36, 0.06), new THREE.MeshStandardMaterial({ map: roundelTex(s.name), roughness: 0.4, emissive: '#ffffff', emissiveMap: roundelTex(s.name), emissiveIntensity: 0.2 }));
    rg.add(ring, disc, bar); rg.rotation.y = Math.PI / 4; group.add(rg);
  }
  // ---- traffic lights: poles and housings merged with the street, lamps as one recoloured mesh ----
  const signals = [], lampPos = [], lampCol = [];
  const lampBox = new THREE.BoxGeometry(0.3, 0.3, 0.14).toNonIndexed();
  for (let k = i0; k <= kEnd; k++) for (let m = j0; m <= mEnd; m++) {
    if (!C.lightAt(k, m) || !(C.hSeg(m, k) || C.hSeg(m, k - 1)) || !(C.vSeg(k, m) || C.vSeg(k, m - 1))) continue;
    const x = C.roadAt(k), z = C.roadAt(m), hw = C.roadW(k) / 2 + 0.9, hd = C.roadW(m) / 2 + 0.9;
    // one pole on the left of each approach (traffic keeps left), its lamps facing the oncoming cars
    const heads = [[x + hw, z - hd, 0, -1, 'z'], [x - hw, z + hd, 0, 1, 'z'], [x - hw, z - hd, -1, 0, 'x'], [x + hw, z + hd, 1, 0, 'x']];
    const sig = { k, m, ranges: [] };
    for (const [px, pz, fx, fz, axis] of heads) {
      B.get('metal').geo(CYL6, mat(px, SLAB + 1.7, pz, 0.1, 3.4, 0.1));
      B.box('signalBox', px, SLAB + 2.35, pz, fx ? 0.34 : 0.5, 1.35, fx ? 0.5 : 0.34, WHITE, 1);
      ['r', 'a', 'g'].forEach((col, n) => {
        const start = lampPos.length / 3, g = lampBox.clone();
        if (fx) g.rotateY(Math.PI / 2);
        g.translate(px + fx * 0.2, SLAB + 3.4 - n * 0.42, pz + fz * 0.2);
        const a = g.attributes.position.array; for (let q = 0; q < a.length; q++) lampPos.push(a[q]);
        for (let q = 0; q < a.length / 3; q++) lampCol.push(0.1, 0.1, 0.1);
        sig.ranges.push({ start, count: a.length / 3, axis, col });
      });
    }
    signals.push(sig);
  }
  let lampMesh = null;
  if (lampPos.length) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(lampPos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(lampCol, 3));
    lampMesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
    lampMesh.matrixAutoUpdate = false; group.add(lampMesh);
  }
  // ---- speed cameras: a yellow box on a grey pole, at the side of the A-road ----
  for (const sc of C.SPEED_CAMS) {
    if (sc.px < X0 - 2 || sc.px > X1 + 2 || sc.pz < Z0 - 2 || sc.pz > Z1 + 2) continue;
    B.get('steel').geo(CYL6, mat(sc.px, SLAB + 1.6, sc.pz, 0.11, 3.2, 0.11));
    B.box('camYellow', sc.px, SLAB + 2.75, sc.pz, sc.axis === 'ns' ? 0.55 : 0.7, 0.6, sc.axis === 'ns' ? 0.7 : 0.55, WHITE, 1);
    B.box('metal', sc.px, SLAB + 2.92, sc.pz, sc.axis === 'ns' ? 0.75 : 0.32, 0.26, sc.axis === 'ns' ? 0.32 : 0.75, WHITE, 1);
    boxes.push({ x: sc.px, z: sc.pz, hx: 0.25, hz: 0.25, top: 3.4 });
  }
  // turn buckets into meshes
  for (const [name, bk] of B.b) {
    if (bk.empty || !M[name]) continue;
    const mesh = new THREE.Mesh(bk.build(), M[name]);
    mesh.receiveShadow = true; mesh.castShadow = !GROUND.has(name);
    mesh.matrixAutoUpdate = false; mesh.updateMatrix();
    group.add(mesh);
  }
  return { group, boxes, ci, cj, cx: (X0 + X1) / 2, cz: (Z0 + Z1) / 2, signals, lampMesh };
}

// road paint: London side streets have a dashed centre line and double yellow lines at the kerb;
// avenues get lane lines and a red bus lane.
function markings(B, axis, c, a0, a1, w, k, b, bridge) {
  const line = (off, from, to, wid, cl, y = 0.01) => axis === 'ns' ? B.top('paint', c + off - wid / 2, from, c + off + wid / 2, to, y, 1, cl) : B.top('paint', from, c + off - wid / 2, to, c + off + wid / 2, y, 1, cl);
  const Y = col('#e8b923'), Wt = col('#f2f2ee', 0.95), RED = col('#6b2a26', 0.85);
  const start = Math.ceil((a0 + C.HALF) / 9) * 9 - C.HALF;
  if (C.isAve(k)) {
    line(-0.18, a0, a1, 0.12, Wt); line(0.18, a0, a1, 0.12, Wt);
    for (let a = start; a < a1 - 3; a += 9) { line(-5.4, a, a + 4, 0.14, Wt); line(5.4, a, a + 4, 0.14, Wt); }
    if (!bridge) { line(-(w / 2 - 1.5), a0, a1, 2.9, RED, 0.008); line(w / 2 - 1.5, a0, a1, 2.9, RED, 0.008); }
  } else {
    for (let a = start; a < a1 - 3; a += 9) line(0, a, a + 3, 0.12, Wt);
    for (const s of [-1, 1]) { line(s * (w / 2 - 0.35), a0, a1, 0.1, Y); line(s * (w / 2 - 0.55), a0, a1, 0.1, Y); }
  }
  void b;
}

function towers(B, boxes, R, i, j, x0, z0, x1, z1, tx) {
  const hs = C.heightOf(i, j), r = R();
  const lots = r < 0.3 ? [[x0, z0, x1, z1]] : r < 0.62 ? (R() < 0.5 ? [[x0, z0, (x0 + x1) / 2 - 1.5, z1], [(x0 + x1) / 2 + 1.5, z0, x1, z1]] : [[x0, z0, x1, (z0 + z1) / 2 - 1.5], [x0, (z0 + z1) / 2 + 1.5, x1, z1]])
    : [[x0, z0, (x0 + x1) / 2 - 1.5, (z0 + z1) / 2 - 1.5], [(x0 + x1) / 2 + 1.5, z0, x1, (z0 + z1) / 2 - 1.5], [x0, (z0 + z1) / 2 + 1.5, (x0 + x1) / 2 - 1.5, z1], [(x0 + x1) / 2 + 1.5, (z0 + z1) / 2 + 1.5, x1, z1]];
  for (const [a0, b0, a1, b1] of lots) {
    const h = SLAB + 14 + Math.pow(R(), 1.7) * hs * 175 + hs * 18;
    const t = R(), fac = h < 34 ? (t < 0.5 ? 'brickRed' : 'stone') : t < 0.45 ? 'glass' : t < 0.8 ? 'modern' : 'stone';
    const tint = fac === 'glass' ? [[0.9, 0.97, 1.05], [0.85, 1, 0.95], [1.05, 0.95, 0.85], [1, 1, 1]][Math.floor(R() * 4)] : [0.92 + R() * 0.1, 0.92 + R() * 0.1, 0.92 + R() * 0.1];
    if (h > 60 && (a1 - a0) > 18 && (b1 - b0) > 18) {
      const ph = SLAB + 10 + R() * 5, ins = 3 + R() * 4;
      B.block(R() < 0.5 ? 'stone' : 'modern', 'gravel', a0, b0, a1, b1, SLAB, ph, R() < 0.5 ? tx.stone : tx.modern);
      B.block(fac, 'gravel', a0 + ins, b0 + ins, a1 - ins, b1 - ins, ph, h, tx[fac], tint);
      boxes.push({ x: (a0 + a1) / 2, z: (b0 + b1) / 2, hx: (a1 - a0) / 2, hz: (b1 - b0) / 2, top: ph });
      boxes.push({ x: (a0 + a1) / 2, z: (b0 + b1) / 2, hx: (a1 - a0) / 2 - ins, hz: (b1 - b0) / 2 - ins, top: h });
    } else {
      B.block(fac, 'gravel', a0, b0, a1, b1, SLAB, h, tx[fac], tint);
      boxes.push({ x: (a0 + a1) / 2, z: (b0 + b1) / 2, hx: (a1 - a0) / 2, hz: (b1 - b0) / 2, top: h });
    }
    if (R() < 0.7) { const pw = (a1 - a0) * 0.35, pd = (b1 - b0) * 0.35; B.box('concrete' in tx ? 'kerb' : 'kerb', (a0 + a1) / 2 + (R() - 0.5) * 4, h, (b0 + b1) / 2 + (R() - 0.5) * 4, pw, 3, pd); }
  }
}
// mansion blocks around a courtyard, with shops on the ground floor facing the street
function flats(B, boxes, R, i, j, x0, z0, x1, z1, tx) {
  const hs = C.heightOf(i, j), h = SLAB + 13 + R() * 10 * (1 + hs), d = 12;
  const fac = ['brickRed', 'brickStock', 'concrete', 'brickRed'][Math.floor(R() * 4)], T0 = tx[fac], tint = [0.94 + R() * 0.08, 0.94 + R() * 0.08, 0.94 + R() * 0.08];
  const shops = C.shopsOf(i, j), ground = SLAB + 4.4;
  const front = (face, zc) => {
    B.facade(fac, face, x0, x1, zc, ground, h, T0, tint);
    const side = face === 'n' ? 0 : 2, w = (x1 - x0) / 4;
    for (let n = 0; n < 4; n++) {
      const a = x0 + n * w, b = a + w, sh = shops.find(s => s.side === side && s.slot === n);
      if (sh) shopfrontQuad(B, face, a, b, zc, sh.cat);
      else B.wall(fac, face, a, b, zc, SLAB, ground, [0, 0, Math.max(1, Math.round(w / T0.bay)), (ground - SLAB) / T0.floor], tint);
    }
  };
  front('n', z0); front('s', z1);
  B.block(fac, 'gravel', x0, z0, x1, z0 + d, SLAB, h, T0, tint, 'n');
  B.block(fac, 'gravel', x0, z1 - d, x1, z1, SLAB, h, T0, tint, 's');
  B.block(fac, 'gravel', x0, z0 + d, x0 + d, z1 - d, SLAB, h, T0, tint, 'ns');
  B.block(fac, 'gravel', x1 - d, z0 + d, x1, z1 - d, SLAB, h, T0, tint, 'ns');
  B.top('grass', x0 + d, z0 + d, x1 - d, z1 - d, SLAB + 0.01, 8);
  boxes.push({ x: (x0 + x1) / 2, z: z0 + d / 2, hx: (x1 - x0) / 2, hz: d / 2, top: h }, { x: (x0 + x1) / 2, z: z1 - d / 2, hx: (x1 - x0) / 2, hz: d / 2, top: h },
    { x: x0 + d / 2, z: (z0 + z1) / 2, hx: d / 2, hz: (z1 - z0) / 2 - d, top: h }, { x: x1 - d / 2, z: (z0 + z1) / 2, hx: d / 2, hz: (z1 - z0) / 2 - d, top: h });
}
function shopfrontQuad(B, face, a, b, c, cat) {
  const off = face === 'n' ? -0.04 : 0.04;
  B.wall('shopfront', face, a, b, c + off, SLAB, SLAB + 4.4, [0, 0, 1, 1], col(T.FASCIA[cat] || '#333333'));
  // a canopy over the door: a thin box sticking out from the fascia
  const s = face === 'n' ? -1 : 1;
  B.box('metal', (a + b) / 2, SLAB + 3.5, c + s * 0.6, b - a - 0.6, 0.08, 1.2);
}
// a terrace of shops with flats above: four units on the north and south streets
function shops(B, boxes, R, i, j, x0, z0, x1, z1, tx) {
  const hs = C.heightOf(i, j), d = 14, w = (x1 - x0) / 4, sh = C.shopsOf(i, j);
  for (const side of [0, 2]) {
    const zf = side === 0 ? z0 : z1, zb = side === 0 ? z0 + d : z1 - d, face = side === 0 ? 'n' : 's';
    for (let n = 0; n < 4; n++) {
      const a = x0 + n * w, b = a + w, h = SLAB + 9 + R() * 6 * (hs > 0.5 ? 2.2 : 1);
      const fac = ['brickStock', 'brickRed', 'stucco', 'stone', 'brickStock'][Math.floor(R() * 5)], T0 = tx[fac];
      const tint = fac === 'stucco' ? col(PASTEL[Math.floor(R() * PASTEL.length)]) : [0.93 + R() * 0.1, 0.93 + R() * 0.1, 0.93 + R() * 0.1];
      const za = Math.min(zf, zb), zz = Math.max(zf, zb);
      B.block(fac, 'gravel', a, za, b, zz, SLAB, h, T0, tint, face);
      B.facade(fac, face, a, b, zf, SLAB + 4.4, h, T0, tint);
      const s = sh.find(q => q.side === side && q.slot === n);
      shopfrontQuad(B, face, a, b, zf, s ? s.cat : 'cafe');
      // a cornice line and chimney pots on older buildings
      if (fac !== 'stone' && R() < 0.6) B.box('kerb', (a + b) / 2, h, (za + zz) / 2, 1.2, 1.6, 0.8);
    }
    boxes.push({ x: (x0 + x1) / 2, z: (zf + zb) / 2, hx: (x1 - x0) / 2, hz: d / 2, top: SLAB + 9 });
  }
  // the end buildings on the east and west streets
  for (const [a, b] of [[x0, x0 + 12], [x1 - 12, x1]]) {
    const h = SLAB + 10 + R() * 5, fac = R() < 0.5 ? 'brickStock' : 'brickRed';
    B.block(fac, 'gravel', a, z0 + d, b, z1 - d, SLAB, h, tx[fac]);
    boxes.push({ x: (a + b) / 2, z: (z0 + z1) / 2, hx: 6, hz: (z1 - z0) / 2 - d, top: h });
  }
}
// Victorian terraced houses on all four sides, back gardens in the middle
function houses(B, boxes, R, i, j, x0, z0, x1, z1, tx, home) {
  const hs = C.housesOf(i, j), depth = 9, eave = SLAB + 6.9, ridge = eave + 2.9;
  const rowFac = R() < 0.5 ? 'brickStock' : 'brickRed', T0 = tx[rowFac];
  const variant = Math.floor(R() * 6), pastel = R() < 0.5;
  for (const h of hs) {
    const n = h.slot, side = h.side, along = side === 0 || side === 2;
    const L = along ? (x1 - x0) * 0.8 / 6 : (z1 - z0) * 0.8 / 6;
    const v = (variant + (C.hash(i, j, side * 6 + n) < 0.35 ? 1 + n % 3 : 0)) % 6;
    const tint = v % 3 === 2 ? (pastel ? col(PASTEL[(n + side) % PASTEL.length]) : WHITE) : [0.95 + R() * 0.07, 0.95 + R() * 0.07, 0.95 + R() * 0.07];
    let ax, az, bx, bz, face;
    if (side === 0) { ax = h.x - L / 2; bx = h.x + L / 2; az = z0 + PAVE; bz = az + depth; face = 'n'; }
    else if (side === 2) { ax = h.x - L / 2; bx = h.x + L / 2; bz = z1 - PAVE; az = bz - depth; face = 's'; }
    else if (side === 1) { az = h.z - L / 2; bz = h.z + L / 2; bx = x1 - PAVE; ax = bx - depth; face = 'e'; }
    else { az = h.z - L / 2; bz = h.z + L / 2; ax = x0 + PAVE; bx = ax + depth; face = 'w'; }
    // body: brick on the back and party walls, the decorated house front on the street
    B.block(rowFac, null, ax, az, bx, bz, SLAB, eave, T0, WHITE, face);
    const fc = face === 'n' ? az : face === 's' ? bz : face === 'e' ? bx : ax;
    if (along) B.wall('house' + v, face, ax, bx, fc, SLAB, eave, [0, 0, 1, 1], tint); else B.wall('house' + v, face, az, bz, fc, SLAB, eave, [0, 0, 1, 1], tint);
    // pitched slate roof, ridge parallel to the street
    const S = B.get('slate');
    if (along) {
      const zm = (az + bz) / 2;
      S.quad([ax, eave, az], [bx, eave, az], [bx, ridge, zm], [ax, ridge, zm], norm(0, depth / 2, -2.9), [0, 0, L / 2, 2.4]);
      S.quad([bx, eave, bz], [ax, eave, bz], [ax, ridge, zm], [bx, ridge, zm], norm(0, depth / 2, 2.9), [0, 0, L / 2, 2.4]);
      B.get(rowFac).tri([ax, eave, bz], [ax, eave, az], [ax, ridge, zm], [0, 0, 1, 0, 0.5, 0.8]); B.get(rowFac).tri([bx, eave, az], [bx, eave, bz], [bx, ridge, zm], [0, 0, 1, 0, 0.5, 0.8]);
      if (n % 2 === 0) B.box('brickStock', ax + 0.5, ridge - 0.6, zm, 0.9, 1.9, 1.4, WHITE, 1);
    } else {
      const xm = (ax + bx) / 2;
      S.quad([ax, eave, bz], [ax, eave, az], [xm, ridge, az], [xm, ridge, bz], norm(-2.9, depth / 2, 0), [0, 0, L / 2, 2.4]);
      S.quad([bx, eave, az], [bx, eave, bz], [xm, ridge, bz], [xm, ridge, az], norm(2.9, depth / 2, 0), [0, 0, L / 2, 2.4]);
      B.get(rowFac).tri([ax, eave, az], [bx, eave, az], [xm, ridge, az], [0, 0, 1, 0, 0.5, 0.8]); B.get(rowFac).tri([bx, eave, bz], [ax, eave, bz], [xm, ridge, bz], [0, 0, 1, 0, 0.5, 0.8]);
      if (n % 2 === 0) B.box('brickStock', xm, ridge - 0.6, az + 0.5, 1.4, 1.9, 0.9, WHITE, 1);
    }
    // your house: a glowing door step so you can spot it
    if (home && home.id === h.id) { const s = face === 'n' ? -1 : face === 's' ? 1 : 0, e = face === 'e' ? 1 : face === 'w' ? -1 : 0; B.box('amber', h.x + e * 0.8 - (along ? 0 : 0), SLAB, h.z + s * 0.8, along ? 2.2 : 1.2, 0.06, along ? 1.2 : 2.2); }
  }
  // back gardens
  B.top('grass', x0 + PAVE + depth, z0 + PAVE + depth, x1 - PAVE - depth, z1 - PAVE - depth, SLAB + 0.01, 8);
  tree(B, (x0 + x1) / 2 + (R() - 0.5) * 10, (z0 + z1) / 2 + (R() - 0.5) * 10, 0.9 + R() * 0.3, R);
  boxes.push({ x: (x0 + x1) / 2, z: z0 + PAVE + depth / 2, hx: (x1 - x0) * 0.4, hz: depth / 2, top: eave },
    { x: (x0 + x1) / 2, z: z1 - PAVE - depth / 2, hx: (x1 - x0) * 0.4, hz: depth / 2, top: eave },
    { x: x0 + PAVE + depth / 2, z: (z0 + z1) / 2, hx: depth / 2, hz: (z1 - z0) * 0.4, top: eave },
    { x: x1 - PAVE - depth / 2, z: (z0 + z1) / 2, hx: depth / 2, hz: (z1 - z0) * 0.4, top: eave });
}
const norm = (x, y, z) => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; };
function parkBlock(B, boxes, R, i, j, x0, z0, x1, z1) {
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  B.top('paving', cx - 1.6, z0, cx + 1.6, z1, SLAB + 0.012, 3.6); B.top('paving', x0, cz - 1.6, x1, cz + 1.6, SLAB + 0.013, 3.6);
  for (let n = 0; n < 14; n++) {
    const x = x0 + 3 + R() * (x1 - x0 - 6), z = z0 + 3 + R() * (z1 - z0 - 6);
    if (Math.abs(x - cx) < 4 || Math.abs(z - cz) < 4) continue;
    const s = 0.9 + R() * 0.7; tree(B, x, z, s, R); boxes.push({ x, z, hx: 0.4, hz: 0.4, top: 6 * s });
  }
  if (R() < 0.35) {
    const px = cx + (R() < 0.5 ? -1 : 1) * 10, pz = cz + (R() < 0.5 ? -1 : 1) * 10, r = 6 + R() * 3, P = B.get('pond');
    for (let k = 0; k < 20; k++) { const a = k / 20 * Math.PI * 2, b = (k + 1) / 20 * Math.PI * 2; P.tri([px, SLAB + 0.03, pz], [px + Math.cos(b) * r, SLAB + 0.03, pz + Math.sin(b) * r * 0.7], [px + Math.cos(a) * r, SLAB + 0.03, pz + Math.sin(a) * r * 0.7], [0, 0, 1, 0, 0, 1]); }
  }
  for (const [x, z, ry] of [[cx + 3, cz - 8, 0], [cx - 3, cz + 8, 0], [cx - 8, cz + 3, 1], [cx + 8, cz - 3, 1]]) B.box('wood', x, SLAB + 0.42, z, ry ? 0.5 : 1.8, 0.1, ry ? 1.8 : 0.5);
  void boxes;
}
function plaza(B, boxes, R, i, j, x0, z0, x1, z1) {
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  if (R() < 0.5) {   // fountain
    for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2; B.box('stone', cx + Math.cos(a) * 6, SLAB, cz + Math.sin(a) * 6, 3.3, 0.6, 0.6, WHITE, 1); }
    const P = B.get('pond'); for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2, b = (k + 1) / 16 * Math.PI * 2; P.tri([cx, SLAB + 0.4, cz], [cx + Math.cos(b) * 5.8, SLAB + 0.4, cz + Math.sin(b) * 5.8], [cx + Math.cos(a) * 5.8, SLAB + 0.4, cz + Math.sin(a) * 5.8], [0, 0, 1, 0, 0, 1]); }
    B.box('stone', cx, SLAB, cz, 1.2, 2.6, 1.2, WHITE, 1); B.get('stone').geo(SPH, mat(cx, SLAB + 3, cz, 1.4, 0.4, 1.4));
    boxes.push({ x: cx, z: cz, hx: 6, hz: 6, top: 0.8 });
  } else {           // a statue on a plinth
    B.box('stone', cx, SLAB, cz, 4, 3.2, 4, WHITE, 1); B.box('bronze', cx, SLAB + 3.2, cz, 1.2, 3.4, 1.2); B.get('bronze').geo(SPH, mat(cx, SLAB + 7, cz, 0.6, 0.6, 0.6));
    boxes.push({ x: cx, z: cz, hx: 2, hz: 2, top: 7.6 });
  }
  for (const [x, z] of [[x0 + 6, z0 + 6], [x1 - 6, z0 + 6], [x0 + 6, z1 - 6], [x1 - 6, z1 - 6]]) { tree(B, x, z, 1.1, R); boxes.push({ x, z, hx: 0.4, hz: 0.4, top: 6 }); }
}
// a Supercharger: two rows of 8 stalls under solar canopies, open to every street
function charger(B, boxes, i, j) {
  const cx = C.blockAt(i), cz = C.blockAt(j);
  for (const st of C.stallsOf(i, j)) {
    const r = st.z > cz ? 1 : -1, pz = cz + r * 3.2;
    B.box('white', st.x, SLAB, pz, 0.42, 1.5, 0.3); B.box('carGlass', st.x, SLAB + 0.8, pz - r * 0.16, 0.3, 0.45, 0.02);
    B.box('redGlow', st.x, SLAB + 1.5, pz, 0.44, 0.08, 0.32);
    boxes.push({ x: st.x, z: pz, hx: 0.3, hz: 0.25, top: 1.7 });
    // bay lines
    B.top('paint', st.x - 2.4 - 0.06, cz + r * 3.6 - (r > 0 ? 0 : 5.5), st.x - 2.4 + 0.06, cz + r * 3.6 + (r > 0 ? 5.5 : 0), SLAB + 0.008, 1, col('#ffffff', 0.9));
  }
  for (const r of [-1, 1]) {
    const z0 = cz + r * 2.4, z1 = cz + r * 11.5;
    B.box('solar', cx, SLAB + 4.4, (z0 + z1) / 2, 40, 0.18, Math.abs(z1 - z0));
    B.box('white', cx, SLAB + 4.2, (z0 + z1) / 2, 40.4, 0.2, Math.abs(z1 - z0) + 0.4);
    for (const x of [cx - 18, cx - 6, cx + 6, cx + 18]) { B.box('steel', x, SLAB, cz + r * 3, 0.25, 4.2, 0.25); boxes.push({ x, z: cz + r * 3, hx: 0.2, hz: 0.2, top: 4.6 }); }
  }
  const tx = C.blockHi(i) - 3.5, tz = C.blockHi(j) - 3.5;
  B.box('red', tx, SLAB, tz, 1, 6.5, 0.5); B.box('redGlow', tx, SLAB + 5.2, tz, 1.04, 0.9, 0.54);
  boxes.push({ x: tx, z: tz, hx: 0.6, hz: 0.3, top: 6.7 });
}

// ---------- landmarks (always built, so they stand on the skyline) ----------
function buildLandmarks(level) {
  const B = new Builder(), boxes = [], tx = TX(), extra = new THREE.Group(), anim = [];
  const lmat = materials();
  for (const L of C.LANDMARKS) {
    const x0 = C.blockLo(L.i), x1 = C.blockHi(L.i), z0 = C.blockLo(L.j), z1 = C.blockHi(L.j), cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const ix0 = x0 + PAVE, ix1 = x1 - PAVE, iz0 = z0 + PAVE, iz1 = z1 - PAVE;
    const bx = (a0, b0, a1, b1, h, fac = 'stone', y0 = SLAB, roof = 'lead') => { B.block(fac, roof, a0, b0, a1, b1, y0, h, tx[fac] || tx.stone); boxes.push({ x: (a0 + a1) / 2, z: (b0 + b1) / 2, hx: (a1 - a0) / 2, hz: (b1 - b0) / 2, top: h }); };
    const sign = (text, x, y, z, w, fg = '#ffffff', bg = '#14181e', ry = 0) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.16), new THREE.MeshStandardMaterial({ map: T.signTex(text, fg, bg), emissive: '#ffffff', emissiveMap: T.signTex(text, fg, bg), emissiveIntensity: 0.25, roughness: 0.6 })); m.position.set(x, y, z); m.rotation.y = ry; extra.add(m); };
    switch (L.id) {
      case 'clock': {
        bx(ix0, iz0 + 6, ix1 - 14, iz1, SLAB + 22);                               // the palace hall
        for (let x = ix0 + 2; x < ix1 - 14; x += 4) B.box('stone', x, SLAB + 22, iz1 - 0.5, 0.6, 3.5, 0.6, WHITE, 1);   // pinnacles
        const tx0 = ix1 - 12, tz0 = iz0, s = 11, top = SLAB + 66;
        bx(tx0, tz0, tx0 + s, tz0 + s, top);
        B.block('stone', 'lead', tx0 - 0.8, tz0 - 0.8, tx0 + s + 0.8, tz0 + s + 0.8, top, top + 12, tx.stone);
        const spire = new THREE.Mesh(new THREE.ConeGeometry(8.6, 22, 4), lmat.lead); spire.position.set(tx0 + s / 2, top + 23, tz0 + s / 2); spire.rotation.y = Math.PI / 4; extra.add(spire);
        const fin = new THREE.Mesh(new THREE.ConeGeometry(0.5, 5, 6), lmat.gold); fin.position.set(tx0 + s / 2, top + 36, tz0 + s / 2); extra.add(fin);
        const face = new THREE.MeshStandardMaterial({ map: T.clockFace(), roughness: 0.4, emissive: '#fff6d8', emissiveMap: T.clockFace(), emissiveIntensity: 0.25 });
        const hands = [];
        for (let k = 0; k < 4; k++) {
          const a = k * Math.PI / 2, ox = Math.sin(a) * (s / 2 + 0.85), oz = Math.cos(a) * (s / 2 + 0.85);
          const f = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), face); f.position.set(tx0 + s / 2 + ox, top + 6, tz0 + s / 2 + oz); f.rotation.y = a; extra.add(f);
          for (const [len, w] of [[3, 0.35], [4, 0.22]]) { const hnd = new THREE.Mesh(new THREE.BoxGeometry(w, len, 0.1).translate(0, len / 2, 0), lmat.metal); hnd.position.copy(f.position).add(new THREE.Vector3(Math.sin(a) * 0.08, 0, Math.cos(a) * 0.08)); hnd.rotation.y = a; extra.add(hnd); hands.push({ m: hnd, len }); }
        }
        anim.push(() => { const d = new Date(), hr = (d.getHours() % 12 + d.getMinutes() / 60) / 12, mn = d.getMinutes() / 60; for (const h of hands) h.m.rotation.z = -(h.len === 3 ? hr : mn) * Math.PI * 2; });
        break;
      }
      case 'wheel': {
        const wcx = cx, wcz = cz, R0 = 48, hub = SLAB + R0 + 8;
        const g = new THREE.Group(); g.position.set(wcx, hub, wcz); extra.add(g);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(R0, 0.7, 10, 96), lmat.white); g.add(rim);
        const rim2 = new THREE.Mesh(new THREE.TorusGeometry(R0 - 3, 0.3, 8, 96), lmat.white); g.add(rim2);
        for (let k = 0; k < 32; k++) { const a = k / 32 * Math.PI * 2; const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, R0, 4), lmat.steel); sp.position.set(Math.cos(a) * R0 / 2, Math.sin(a) * R0 / 2, 0); sp.rotation.z = a + Math.PI / 2; g.add(sp); }
        const caps = [];
        const capM = new THREE.MeshStandardMaterial({ color: '#cfe3f1', roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.75, envMapIntensity: 1.5 });
        for (let k = 0; k < 32; k++) { const c = new THREE.Mesh(new THREE.SphereGeometry(1.6, 14, 10).scale(1.6, 1, 1), capM); extra.add(c); caps.push({ c, a: k / 32 * Math.PI * 2 }); }
        for (const s of [-1, 1]) { const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.2, hub * 1.15, 8), lmat.white); leg.position.set(wcx + s * 0, hub / 2, wcz + 14); leg.rotation.x = -0.28; leg.rotation.z = s * 0.06; extra.add(leg); }
        boxes.push({ x: wcx, z: wcz + 12, hx: 3, hz: 3, top: hub });
        anim.push((t) => { const r = t * 0.012; g.rotation.z = r; for (const k of caps) { const a = k.a + r; k.c.position.set(wcx + Math.cos(a) * (R0 + 1.8), hub + Math.sin(a) * (R0 + 1.8), wcz); } });
        bx(ix0, iz1 - 8, ix0 + 16, iz1, SLAB + 5, 'modern', SLAB, 'gravel');   // ticket hall
        break;
      }
      case 'spire': {
        const h = 230, base = 40, shape = new THREE.CylinderGeometry(1.5, base / Math.SQRT2, h, 4, 8, true);
        const glass = new THREE.MeshStandardMaterial({ color: '#c3d4e2', roughness: 0.04, metalness: 0.85, envMapIntensity: 1.6 });
        const sp = new THREE.Mesh(shape, glass); sp.position.set(cx, SLAB + h / 2, cz); sp.rotation.y = Math.PI / 4; sp.castShadow = true; extra.add(sp);
        const ribs = new THREE.Mesh(new THREE.CylinderGeometry(1.6, base / Math.SQRT2 + 0.05, h, 4, 40, true), new THREE.MeshStandardMaterial({ color: '#6c7884', wireframe: true })); ribs.position.copy(sp.position); ribs.rotation.y = Math.PI / 4; extra.add(ribs);
        boxes.push({ x: cx, z: cz, hx: base / 2, hz: base / 2, top: 40 }, { x: cx, z: cz, hx: base / 3, hz: base / 3, top: 110 }, { x: cx, z: cz, hx: base / 6, hz: base / 6, top: h });
        break;
      }
      case 'cathedral': {
        bx(ix0 + 8, iz0 + 14, ix1 - 8, iz1 - 14, SLAB + 26);                       // nave
        bx(cx - 9, iz0 + 2, cx + 9, iz1 - 2, SLAB + 24);                           // transepts
        const drum = new THREE.Mesh(new THREE.CylinderGeometry(11, 11, 12, 32), lmat.stone); drum.position.set(cx, SLAB + 32, cz); extra.add(drum);
        for (let k = 0; k < 24; k++) { const a = k / 24 * Math.PI * 2; const c = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 11, 8), lmat.white); c.position.set(cx + Math.cos(a) * 11.6, SLAB + 32, cz + Math.sin(a) * 11.6); extra.add(c); }
        const dome = new THREE.Mesh(new THREE.SphereGeometry(11.5, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), lmat.lead); dome.position.set(cx, SLAB + 38, cz); dome.castShadow = true; extra.add(dome);
        const lan = new THREE.Mesh(new THREE.CylinderGeometry(2, 2.4, 6, 12), lmat.stone); lan.position.set(cx, SLAB + 52, cz); extra.add(lan);
        const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), lmat.gold); ball.position.set(cx, SLAB + 56, cz); extra.add(ball);
        for (const s of [-1, 1]) { bx(ix0, cz + s * 8 - 4, ix0 + 8, cz + s * 8 + 4, SLAB + 34); const cap = new THREE.Mesh(new THREE.ConeGeometry(3.5, 8, 8), lmat.lead); cap.position.set(ix0 + 4, SLAB + 38, cz + s * 8); extra.add(cap); }
        boxes.push({ x: cx, z: cz, hx: 11, hz: 11, top: SLAB + 50 });
        break;
      }
      case 'palace': {
        bx(ix0, iz0, ix1, iz0 + 18, SLAB + 22);
        for (let x = ix0 + 4; x < ix1 - 2; x += 3.2) { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.55, 14, 10), lmat.white); c.position.set(x, SLAB + 9, iz0 + 18.8); extra.add(c); }
        B.box('stone', cx, SLAB + 16, iz0 + 19.2, ix1 - ix0, 2.2, 2.2);
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 10, 6), lmat.metal); pole.position.set(cx, SLAB + 27, iz0 + 9); extra.add(pole);
        const flag = new THREE.Mesh(new THREE.PlaneGeometry(4, 2.4), new THREE.MeshStandardMaterial({ color: '#c8102e', side: THREE.DoubleSide, roughness: 0.9 })); flag.position.set(cx + 2, SLAB + 30.5, iz0 + 9); extra.add(flag);
        anim.push((t) => { flag.rotation.y = Math.sin(t * 1.7) * 0.25; });
        // gold memorial in the forecourt
        B.box('stone', cx, SLAB, cz + 10, 7, 4, 7); const st = new THREE.Mesh(new THREE.ConeGeometry(1.4, 4, 10), lmat.gold); st.position.set(cx, SLAB + 6, cz + 10); extra.add(st);
        boxes.push({ x: cx, z: cz + 10, hx: 3.5, hz: 3.5, top: 8 });
        for (let x = ix0; x <= ix1; x += 1.2) B.box('metal', x, SLAB, iz1 - 0.5, 0.08, 2.2, 0.08);   // railings
        break;
      }
      case 'museum': {
        bx(ix0, iz0, ix1, iz1 - 8, SLAB + 20, 'brickRed');
        for (const s of [-1, 1]) { bx(cx + s * 12 - 4, iz1 - 14, cx + s * 12 + 4, iz1 - 6, SLAB + 38, 'brickRed'); const cap = new THREE.Mesh(new THREE.ConeGeometry(5.6, 10, 4), lmat.slate); cap.rotation.y = Math.PI / 4; cap.position.set(cx + s * 12, SLAB + 43, iz1 - 10); extra.add(cap); }
        sign('NATURAL HISTORY MUSEUM', cx, SLAB + 13, iz1 - 7.9, 16, '#2a2218', '#e8dcc2');
        break;
      }
      case 'station': {
        bx(ix0, iz1 - 14, ix1, iz1, SLAB + 20, 'brickRed', SLAB, 'slate');
        bx(ix1 - 10, iz1 - 14, ix1, iz1 - 4, SLAB + 52, 'brickRed', SLAB, 'slate');
        const sp = new THREE.Mesh(new THREE.ConeGeometry(5.5, 14, 4), lmat.slate); sp.rotation.y = Math.PI / 4; sp.position.set(ix1 - 5, SLAB + 59, iz1 - 9); extra.add(sp);
        const shed = new THREE.Mesh(new THREE.CylinderGeometry(20, 20, 30, 24, 1, true, -Math.PI / 2, Math.PI), new THREE.MeshStandardMaterial({ color: '#a9bccb', roughness: 0.1, metalness: 0.6, side: THREE.DoubleSide, envMapIntensity: 1.4 }));
        shed.rotation.x = Math.PI / 2; shed.rotation.z = Math.PI / 2; shed.position.set(cx, SLAB + 2, iz0 + 15); shed.scale.set(1, 1, 0.9); extra.add(shed);
        boxes.push({ x: cx, z: iz0 + 15, hx: 20, hz: 15, top: 20 });
        sign('ST PANCRAS', cx, SLAB + 6, iz1 + 0.05, 14);
        break;
      }
      case 'stadium': {
        const bowl = new THREE.Mesh(new THREE.CylinderGeometry(25, 21, 22, 48, 1, true), new THREE.MeshStandardMaterial({ color: '#d8dde2', roughness: 0.5, metalness: 0.3, side: THREE.DoubleSide }));
        bowl.position.set(cx, SLAB + 11, cz); extra.add(bowl);
        const pitch = new THREE.Mesh(new THREE.CircleGeometry(21, 40), lmat.grass); pitch.rotation.x = -Math.PI / 2; pitch.position.set(cx, SLAB + 0.05, cz); extra.add(pitch);
        const arch = new THREE.Mesh(new THREE.TorusGeometry(34, 0.9, 10, 60, Math.PI), lmat.white); arch.position.set(cx, SLAB, cz); arch.rotation.y = 0.6; extra.add(arch);
        boxes.push({ x: cx, z: cz, hx: 23, hz: 23, top: 22 });
        break;
      }
      case 'power': {
        bx(ix0 + 4, iz0 + 6, ix1 - 4, iz1 - 6, SLAB + 30, 'brickRed', SLAB, 'gravel');
        for (const [a, b] of [[ix0 + 4, iz0 + 6], [ix1 - 4, iz0 + 6], [ix0 + 4, iz1 - 6], [ix1 - 4, iz1 - 6]]) {
          const ch = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 3, 34, 24), lmat.white); ch.position.set(a, SLAB + 30 + 17, b); ch.castShadow = true; extra.add(ch);
          const plinth = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.4, 4, 4), lmat.white); plinth.rotation.y = Math.PI / 4; plinth.position.set(a, SLAB + 32, b); extra.add(plinth);
        }
        break;
      }
      case 'bridgeT': {
        // the twin towers of the bridge, on the avenue crossing just south of this block
        const k = Math.round(L.i / 8) * 8, rx = C.roadAt(k), w = C.roadW(k) / 2, r0 = C.riverRow(k);
        for (const jj of [r0, r0 + 1]) {
          const tz = C.blockAt(jj);
          for (const s of [-1, 1]) { B.block('stone', 'lead', rx + s * (w + 0.2) - (s > 0 ? 0 : 6), tz - 4, rx + s * (w + 0.2) + (s > 0 ? 6 : 0), tz + 4, -1.6, 34, tx.stone); boxes.push({ x: rx + s * (w + 3.2), z: tz, hx: 3, hz: 4, top: 34 }); const sp = new THREE.Mesh(new THREE.ConeGeometry(3.4, 9, 4), lmat.slate); sp.rotation.y = Math.PI / 4; sp.position.set(rx + s * (w + 3.2), 38.5, tz); extra.add(sp); }
          B.block('stone', 'lead', rx - w - 0.2, tz - 2.5, rx + w + 0.2, tz + 2.5, 22, 25, tx.stone);
        }
        // the White Tower, inside its curtain walls
        bx(cx - 10, cz - 9, cx + 10, cz + 9, SLAB + 24);
        for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const t = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 30, 12), lmat.stone); t.position.set(cx + a * 10, SLAB + 15, cz + b * 9); extra.add(t); const cap = new THREE.Mesh(new THREE.SphereGeometry(2.4, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), lmat.lead); cap.position.set(cx + a * 10, SLAB + 30, cz + b * 9); extra.add(cap); }
        for (const [x0, z0, x1, z1] of [[ix0, iz0, ix1, iz0 + 1.5], [ix0, iz1 - 1.5, ix1, iz1], [ix0, iz0, ix0 + 1.5, iz1], [ix1 - 1.5, iz0, ix1, iz1]]) bx(x0, z0, x1, z1, SLAB + 7);
        const walk = new THREE.Mesh(new THREE.BoxGeometry(5, 3, C.blockAt(r0 + 1) - C.blockAt(r0)), new THREE.MeshStandardMaterial({ color: '#5c8fc4', roughness: 0.5, metalness: 0.4 }));
        walk.position.set(rx, 30, (C.blockAt(r0) + C.blockAt(r0 + 1)) / 2); extra.add(walk);
        break;
      }
      case 'abbey': {
        bx(ix0 + 6, iz0 + 10, ix1 - 4, iz1 - 10, SLAB + 30);                         // nave
        for (const s of [-1, 1]) { bx(ix0, cz + s * 6 - 4, ix0 + 8, cz + s * 6 + 4, SLAB + 64); for (const d of [-1, 1]) { const p = new THREE.Mesh(new THREE.ConeGeometry(0.9, 6, 4), lmat.stone); p.position.set(ix0 + 4 + d * 3.4, SLAB + 67, cz + s * 6 + d * 3.4); extra.add(p); } }
        for (let x = ix0 + 10; x < ix1 - 4; x += 4) for (const s of [-1, 1]) B.box('stone', x, SLAB + 28, cz + s * ((iz1 - iz0) / 2 - 10), 0.8, 6, 0.8, WHITE, 1);   // flying buttress pinnacles
        const rose = new THREE.Mesh(new THREE.CircleGeometry(3.2, 24), new THREE.MeshStandardMaterial({ color: '#3a4d7a', roughness: 0.1, metalness: 0.5, emissive: '#2a3b6a', emissiveIntensity: 0.4 })); rose.position.set(ix1 - 3.95, SLAB + 20, cz); rose.rotation.y = Math.PI / 2; extra.add(rose);
        break;
      }
      case 'gherkin': {
        const pts = []; for (let k = 0; k <= 24; k++) { const t = k / 24, h = t * 165; const r = 14 * Math.sin(Math.PI * (0.18 + t * 0.82)) * (1 - t * 0.15) + 0.5; pts.push(new THREE.Vector2(Math.max(0.4, r), h)); }
        const g = new THREE.LatheGeometry(pts, 40);
        const glass = new THREE.MeshStandardMaterial({ color: '#4f6f78', roughness: 0.08, metalness: 0.75, envMapIntensity: 1.6 });
        const m = new THREE.Mesh(g, glass); m.position.set(cx, SLAB, cz); m.castShadow = true; extra.add(m);
        const lat = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: '#d8dde0', wireframe: true })); lat.position.copy(m.position); lat.scale.setScalar(1.005); extra.add(lat);
        boxes.push({ x: cx, z: cz, hx: 12, hz: 12, top: 110 }, { x: cx, z: cz, hx: 7, hz: 7, top: 160 });
        break;
      }
      case 'trafalgar': {
        // Nelson's Column, four lions, two fountains and the National Gallery
        const col = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.7, 46, 16), lmat.stone); col.position.set(cx, SLAB + 30, cz); extra.add(col);
        B.box('stone', cx, SLAB, cz, 8, 7, 8, WHITE, 1); B.box('bronze', cx, SLAB + 53, cz, 1.4, 4, 1.4);
        for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { B.box('stone', cx + a * 6.5, SLAB, cz + b * 6.5, 4, 1.8, 2.2); B.box('bronze', cx + a * 6.5, SLAB + 1.8, cz + b * 6.5, 1.4, 1.5, 3.2); }
        boxes.push({ x: cx, z: cz, hx: 8.5, hz: 8.5, top: 7 });
        for (const s of [-1, 1]) { const P = B.get('pond'), fx = cx + s * 14, fz = cz + 6; for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2, b2 = (k + 1) / 16 * Math.PI * 2; P.tri([fx, SLAB + 0.5, fz], [fx + Math.cos(b2) * 5, SLAB + 0.5, fz + Math.sin(b2) * 5], [fx + Math.cos(a) * 5, SLAB + 0.5, fz + Math.sin(a) * 5], [0, 0, 1, 0, 0, 1]); } for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2; B.box('stone', fx + Math.cos(a) * 5.2, SLAB, fz + Math.sin(a) * 5.2, 3.4, 0.7, 0.6, WHITE, 1); } B.box('stone', fx, SLAB, fz, 1.2, 3, 1.2); boxes.push({ x: fx, z: fz, hx: 5.4, hz: 5.4, top: 0.8 }); }
        bx(ix0, iz0, ix1, iz0 + 10, SLAB + 16);
        const dome = new THREE.Mesh(new THREE.SphereGeometry(4.5, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), lmat.lead); dome.position.set(cx, SLAB + 16, iz0 + 5); extra.add(dome);
        for (let x = cx - 9; x <= cx + 9; x += 3) { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.5, 11, 10), lmat.white); c.position.set(x, SLAB + 5.5, iz0 + 11.2); extra.add(c); }
        sign('NATIONAL GALLERY', cx, SLAB + 12.5, iz0 + 10.05, 12, '#2a2218', '#e8dcc2');
        break;
      }
      case 'piccadilly': {
        // the big screens on the corner and Eros on his fountain
        bx(ix0, iz0, ix1, iz0 + 16, SLAB + 22, 'stone');
        const scr = document.createElement('canvas'); scr.width = 1024; scr.height = 256; const g2 = scr.getContext('2d');
        const ads = [['#e4002b', 'PARTYVERSE'], ['#0057b8', 'CITY DRIVE'], ['#ffcd00', 'PLAY TODAY'], ['#00a650', 'ICE CREAM'], ['#6a1b9a', 'NEW FILM']];
        ads.forEach(([c, t], k) => { g2.fillStyle = c; g2.fillRect(k * 205, 0, 203, 256); g2.fillStyle = '#fff'; g2.font = '800 42px "Chakra Petch", sans-serif'; g2.textAlign = 'center'; g2.fillText(t, k * 205 + 102, 140); });
        const st = new THREE.CanvasTexture(scr); st.colorSpace = THREE.SRGBColorSpace;
        const screen = new THREE.Mesh(new THREE.PlaneGeometry(40, 10), new THREE.MeshStandardMaterial({ map: st, emissive: '#ffffff', emissiveMap: st, emissiveIntensity: 1.2, roughness: 0.3 }));
        screen.position.set(cx, SLAB + 14, iz0 + 16.05); extra.add(screen);
        anim.push((t) => { st.offset.x = Math.floor(t / 3) * 0.2; st.wrapS = THREE.RepeatWrapping; });
        B.box('stone', cx, SLAB, cz + 8, 6, 2.4, 6); const eros = new THREE.Mesh(new THREE.ConeGeometry(0.6, 3, 8), lmat.bronze); eros.position.set(cx, SLAB + 4, cz + 8); extra.add(eros);
        boxes.push({ x: cx, z: cz + 8, hx: 3, hz: 3, top: 2.6 });
        break;
      }
      case 'britmus': {
        bx(ix0, iz0, ix1, iz1 - 12, SLAB + 20);
        for (let x = ix0 + 4; x <= ix1 - 4; x += 2.8) { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.6, 15, 12), lmat.white); c.position.set(x, SLAB + 7.5, iz1 - 11); extra.add(c); }
        const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 25, 5, 3, 1).rotateX(Math.PI / 2).rotateZ(Math.PI / 2), lmat.stone); ped.position.set(cx, SLAB + 17.5, iz1 - 11); ped.scale.set(1, 1, 0.12); extra.add(ped);
        const roof = new THREE.Mesh(new THREE.SphereGeometry(16, 24, 8, 0, Math.PI * 2, 0, 0.6), new THREE.MeshStandardMaterial({ color: '#cfe0ec', roughness: 0.05, metalness: 0.5, transparent: true, opacity: 0.8 })); roof.position.set(cx, SLAB + 8, cz - 4); extra.add(roof);
        break;
      }
      case 'camden': {
        const COLS = ['#e94f8a', '#ffb020', '#36b37e', '#2f6fd8', '#8f45c7', '#e8432e'];
        for (let r = 0; r < 4; r++) for (let n = 0; n < 6; n++) { const x = ix0 + 4 + n * 7, z = iz0 + 6 + r * 10; B.box('wood', x, SLAB, z, 0.15, 2.4, 0.15); B.box('wood', x + 4.5, SLAB, z, 0.15, 2.4, 0.15); B.box('carBody', x + 2.25, SLAB + 2.4, z, 5.2, 0.12, 3.4, col(COLS[(r + n) % COLS.length])); B.box('wood', x + 2.25, SLAB, z + 1, 4.6, 0.9, 0.8); boxes.push({ x: x + 2.25, z: z + 1, hx: 2.4, hz: 0.5, top: 1 }); }
        sign('CAMDEN MARKET', cx, SLAB + 6, iz1 - 0.5, 14, '#111111', '#ffcc00');
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.3, 6, 0.3), lmat.metal); post.position.set(cx - 6, SLAB + 3, iz1 - 0.6); extra.add(post); const post2 = post.clone(); post2.position.x = cx + 6; extra.add(post2);
        break;
      }
      case 'canary': {
        // One Canada Square with its pyramid top, and two neighbours
        const T0 = SLAB + 210;
        B.block('modern', 'gravel', cx - 13, cz - 13, cx + 13, cz + 13, SLAB, T0, tx.modern, [0.95, 0.97, 1]);
        const pyr = new THREE.Mesh(new THREE.ConeGeometry(18.4, 20, 4), lmat.steel); pyr.rotation.y = Math.PI / 4; pyr.position.set(cx, T0 + 10, cz); extra.add(pyr);
        const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.8, 12, 8), lmat.redGlow); beacon.position.set(cx, T0 + 20.5, cz); extra.add(beacon);
        anim.push((t) => { beacon.visible = Math.floor(t * 1.2) % 2 === 0; });
        boxes.push({ x: cx, z: cz, hx: 13, hz: 13, top: T0 });
        break;
      }
      case 'observatory': {
        bx(cx - 10, cz - 6, cx + 10, cz + 6, SLAB + 9, 'brickRed', SLAB, 'lead');
        for (const s of [-1, 1]) { const d = new THREE.Mesh(new THREE.SphereGeometry(3.4, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), lmat.lead); d.position.set(cx + s * 6, SLAB + 9, cz); extra.add(d); }
        const ball = new THREE.Mesh(new THREE.SphereGeometry(0.9, 14, 10), new THREE.MeshStandardMaterial({ color: '#c8102e', roughness: 0.4 })); ball.position.set(cx, SLAB + 13, cz); extra.add(ball);
        const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 5, 6), lmat.metal); mast.position.set(cx, SLAB + 11.5, cz); extra.add(mast);
        B.top('grass', ix0, iz0, ix1, iz1, SLAB + 0.01, 8);
        B.top('paint', -0.05 + cx, iz0, 0.05 + cx, iz1, SLAB + 0.02, 1, col('#c8a14a'));   // the Prime Meridian, sort of
        break;
      }
      case 'jobs': { bx(ix0, iz0, ix1, iz1 - 6, SLAB + 16, 'modern', SLAB, 'gravel'); sign('JOB CENTRE', cx, SLAB + 12, iz1 - 5.95, 14, '#ffffff', '#1b5fae'); break; }
      default: {
        if (L.cat === 'depot') { bx(ix0, iz0, ix1, iz1 - 14, SLAB + 11, 'concrete', SLAB, 'gravel'); sign('PARCEL DEPOT', cx, SLAB + 8.5, iz1 - 13.95, 16, '#ffffff', '#4a2c8f'); for (let n = 0; n < 4; n++) B.box('white', ix0 + 6 + n * 9, SLAB, iz1 - 8, 2.2, 2.6, 5.5); }
        else if (L.cat === 'taxi') { B.box('steel', cx, SLAB + 3.8, iz1 - 6, ix1 - ix0, 0.25, 8); for (const x of [ix0 + 1, cx, ix1 - 1]) B.box('steel', x, SLAB, iz1 - 6, 0.25, 3.8, 0.25); sign('TAXIS', cx, SLAB + 4.6, iz1 - 1.9, 8, '#111111', '#ffcc00'); bx(ix0, iz0, ix1, iz0 + 20, SLAB + 14, 'brickStock'); for (let n = 0; n < 4; n++) parkedCar(B, ix0 + 6 + n * 9, iz1 - 6, Math.PI / 2, col('#121314'), boxes); }
        else if (L.cat === 'bus') {
          bx(ix0, iz0, ix1, iz0 + 22, SLAB + 12, 'brickRed', SLAB, 'slate'); sign('BUS GARAGE', cx, SLAB + 9, iz0 + 22.05, 14, '#ffffff', '#c8102e');
          for (let n = 0; n < 3; n++) { const bus = busMesh(); bus.position.set(ix0 + 8 + n * 14, 0.15, iz1 - 8); bus.traverse(o => { if (o.isMesh) o.castShadow = true; }); extra.add(bus); boxes.push({ x: ix0 + 8 + n * 14, z: iz1 - 8, hx: 1.3, hz: 5.4, top: 4.4 }); }
        }
        else if (L.cat === 'post') { bx(ix0, iz0, ix1, iz1 - 6, SLAB + 13, 'brickRed', SLAB, 'slate'); sign('POST OFFICE', cx, SLAB + 5, iz1 - 5.95, 13, '#ffffff', '#c8102e'); B.get('red').geo(CYL, mat(cx + 6, SLAB + 0.75, iz1 - 2, 0.3, 1.5, 0.3)); }
      }
    }
  }
  const group = new THREE.Group(), M = materials();
  for (const [name, bk] of B.b) { if (bk.empty || !M[name]) continue; const m = new THREE.Mesh(bk.build(), M[name]); m.castShadow = !GROUND.has(name); m.receiveShadow = true; group.add(m); }
  extra.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  group.add(extra);
  level.add(group);
  return { boxes, anim };
}

// ---------- the level ----------
export class CityDrive extends Level {
  constructor(scene, seed) {
    super(scene, seed);
    this.type = 'score'; this.drive = true; this.city = true; this.killY = -60;
    this.theme = ['#5d8fd0', '#c6d3e0', '#e7e1d6'];
    this.spots = C.CITY_SPOTS; this.pickR = 3.2; this.dropFrom = C.DROP_FROM; this.ringFrom = C.RING_FROM;
    this.world = { boxes: [], movers: [], ramps: C.RAMPS, half: C.HALF };
    this.chunks = new Map(); this.radius = 520; this.home = null;
    materials();
    const lm = buildLandmarks(this); this.lmBoxes = lm.boxes;
    this.decor.push((t) => { for (const f of lm.anim) f(t); });
    // the ground far below everything, so the edge of the loaded city never shows the void
    this.under = new THREE.Mesh(new THREE.PlaneGeometry(5000, 5000), new THREE.MeshStandardMaterial({ color: '#8f99a6', roughness: 1 }));
    this.under.rotation.x = -Math.PI / 2; this.under.position.y = -1.7; this.add(this.under);
    this.buildRamps();
    this.initPeds(); this.initTraffic(); this.initPickups();
    this.decor.push((t, dt) => { const w = MATS.water.normalMap; if (w) { w.offset.x = t * 0.012; w.offset.y = t * 0.008; } this.stepPeds(dt || 0.016); this.drawTraffic(dt || 0.016); });
    this.movers.push((t, dt) => this.stepTraffic(dt || 0.016));
    this.focus = { x: C.CITY_SPAWN.x, z: C.CITY_SPAWN.z };
    this.player = { x: 0, z: 0, speed: 0, car: true };
  }
  setHome(h) { if (this.home?.id === h?.id) return; this.home = h; for (const [k, ch] of this.chunks) if (h && Math.abs(ch.cx - h.x) < 200 && Math.abs(ch.cz - h.z) < 200) { this.drop(k); } }
  // load chunks around (x, z) and drop far ones; at most `budget` builds per call
  stream(x, z, budget = 1) {
    this.focus.x = x; this.focus.z = z; this.under.position.x = x; this.under.position.z = z;
    const R = this.radius, want = [];
    for (let ci = 0; ci < NCH; ci++) for (let cj = 0; cj < NCH; cj++) {
      const k = ci * NCH + cj;
      const x0 = C.roadAt(ci * CH), x1 = C.roadAt(Math.min(N, ci * CH + CH)), z0 = C.roadAt(cj * CH), z1 = C.roadAt(Math.min(N, cj * CH + CH));
      const dx = Math.max(x0 - x, 0, x - x1), dz = Math.max(z0 - z, 0, z - z1), d = Math.hypot(dx, dz);
      // a second place to keep loaded (your car on its way to you, or watched from your phone)
      const f2 = this.focus2, d2 = f2 ? Math.hypot(Math.max(x0 - f2.x, 0, f2.x - x1), Math.max(z0 - f2.z, 0, f2.z - z1)) : 1e9;
      if (d < R || d2 < 200) { if (!this.chunks.has(k)) want.push([Math.min(d, d2 + 40), ci, cj, k]); }
      else if (d > R + 160 && d2 > 360 && this.chunks.has(k)) this.drop(k);
    }
    want.sort((a, b) => a[0] - b[0]);
    let built = 0;
    for (const [, ci, cj, k] of want) { if (built >= budget) break; const ch = buildChunk(ci, cj, this.home); this.chunks.set(k, ch); this.add(ch.group); built++; this.boxesAt = null; }
    // collision boxes near the player
    if (!this.boxesAt || Math.hypot(this.boxesAt.x - x, this.boxesAt.z - z) > 30) {
      const near = [];
      for (const ch of this.chunks.values()) if (Math.abs(ch.cx - x) < 330 && Math.abs(ch.cz - z) < 330) for (const b of ch.boxes) if (Math.abs(b.x - x) < 170 && Math.abs(b.z - z) < 170) near.push(b);
      for (const b of this.lmBoxes) if (Math.abs(b.x - x) < 300 && Math.abs(b.z - z) < 300) near.push(b);
      if (this.extra) near.push(...this.extra);
      this.world.boxes = near; this.boxesAt = { x, z };
    }
    return want.length - built;
  }
  drop(k) { const ch = this.chunks.get(k); if (!ch) return; ch.group.removeFromParent(); ch.group.traverse(o => { if (o.isMesh) o.geometry.dispose(); }); this.chunks.delete(k); this.boxesAt = null; }
  dispose() { for (const k of [...this.chunks.keys()]) this.drop(k); this.peds?.meshes.forEach(m => m.geometry.dispose()); super.dispose(); }
  buildRamps() {
    const rampM = new THREE.MeshStandardMaterial({ color: '#d08c1a', roughness: 0.6 }), rampS = new THREE.MeshStandardMaterial({ color: '#222' });
    const s = new THREE.Shape(); s.moveTo(-2.6, 0); s.lineTo(2.6, 0); s.lineTo(2.6, 1.3); s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: 6, bevelEnabled: false }); g.translate(0, 0, -3); g.rotateY(-Math.PI / 2);
    for (const r of C.RAMPS) { const m = new THREE.Mesh(g, [rampM, rampS]); m.position.set(r.x, 0, r.z); m.rotation.y = r.ry; m.castShadow = true; m.receiveShadow = true; this.add(m); }
  }

  // ---------- pedestrians: instanced, walking loops round the pavements near you ----------
  initPeds() {
    const n = 150;
    const mk = (geo, count) => { const m = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.8 }), count); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.castShadow = true; m.frustumCulled = false; this.add(m); return m; };
    const torso = mk(new THREE.BoxGeometry(0.46, 0.62, 0.26), n), head = mk(new THREE.BoxGeometry(0.26, 0.28, 0.26), n), hair = mk(new THREE.BoxGeometry(0.28, 0.1, 0.28), n);
    const legs = mk(new THREE.BoxGeometry(0.17, 0.82, 0.19).translate(0, -0.41, 0), n * 2), arms = mk(new THREE.BoxGeometry(0.13, 0.62, 0.15).translate(0, -0.3, 0), n * 2);
    const R = C.rng(4242), CLOTH = ['#2b3442', '#7a2430', '#3c5a3e', '#d9d4c7', '#1f2124', '#5a6f8f', '#b06d2c', '#8f8f94', '#c9b78f', '#24344f', '#ae3d64', '#e6e6e3'];
    const SKIN = ['#f1cfb3', '#e0b08e', '#c68d64', '#8d5a3b', '#5e3a24', '#f6dcc6'], HAIR = ['#1b1612', '#3b2a1e', '#6b4a2c', '#b68a4e', '#d9c08a', '#8a8a8a', '#2a1f1a'], TROUS = ['#1d2630', '#2e3d5a', '#4b4b4f', '#6a5a46', '#1a1a1a'];
    const c = new THREE.Color();
    this.peds = { n, list: [], meshes: [torso, head, hair, legs, arms], torso, head, hair, legs, arms, M: new THREE.Matrix4(), L: new THREE.Matrix4() };
    for (let k = 0; k < n; k++) {
      torso.setColorAt(k, c.set(CLOTH[Math.floor(R() * CLOTH.length)])); arms.setColorAt(k * 2, c); arms.setColorAt(k * 2 + 1, c);
      head.setColorAt(k, c.set(SKIN[Math.floor(R() * SKIN.length)])); hair.setColorAt(k, c.set(HAIR[Math.floor(R() * HAIR.length)]));
      const tc = c.set(TROUS[Math.floor(R() * TROUS.length)]); legs.setColorAt(k * 2, tc); legs.setColorAt(k * 2 + 1, tc);
      this.peds.list.push({ i: -1, j: -1, s: 0, dir: R() < 0.5 ? 1 : -1, speed: 1.05 + R() * 0.6, inset: 1.6 + R() * 1.2, phase: R() * 6, dodge: 0, hop: 0, h: 0.92 + R() * 0.16, x: 0, z: 0, ry: 0, wait: 0 });
    }
    for (const m of this.peds.meshes) m.instanceColor.needsUpdate = true;
  }
  placePed(p) {
    const ci = C.cellOf(this.focus.x), cj = C.cellOf(this.focus.z);
    for (let t = 0; t < 20; t++) {
      const i = ci + Math.round((Math.random() - 0.5) * 12), j = cj + Math.round((Math.random() - 0.5) * 12), k = C.kindAt(i, j);
      if (k < 0 || k === C.K.WATER) continue;
      p.i = i; p.j = j; p.s = Math.random() * 200; return;
    }
  }
  stepPeds(dt) {
    const P = this.peds; if (!P) return;
    const ci = C.cellOf(this.focus.x), cj = C.cellOf(this.focus.z), pl = this.player;
    const active = Math.round(P.n * (this.pedFrac ?? 1));
    for (let k = 0; k < P.n; k++) {
      const p = P.list[k];
      if (k >= active) { P.torso.setMatrixAt(k, P.M.makeScale(0, 0, 0)); P.head.setMatrixAt(k, P.M); P.hair.setMatrixAt(k, P.M); P.legs.setMatrixAt(k * 2, P.M); P.legs.setMatrixAt(k * 2 + 1, P.M); P.arms.setMatrixAt(k * 2, P.M); P.arms.setMatrixAt(k * 2 + 1, P.M); continue; }
      if (p.i < 0 || Math.abs(p.i - ci) > 7 || Math.abs(p.j - cj) > 7) this.placePed(p);
      const x0 = C.blockLo(p.i) + p.inset + p.dodge * 1.8, x1 = C.blockHi(p.i) - p.inset - p.dodge * 1.8, z0 = C.blockLo(p.j) + p.inset + p.dodge * 1.8, z1 = C.blockHi(p.j) - p.inset - p.dodge * 1.8;
      const W = x1 - x0, H = z1 - z0, per = 2 * (W + H);
      if (p.wait > 0) p.wait -= dt; else p.s = (((p.s + p.dir * p.speed * dt) % per) + per) % per;
      if (Math.random() < dt * 0.02) p.wait = 2 + Math.random() * 5;    // stop to look at a shop window
      let s = p.s, x, z, ry;
      if (s < W) { x = x0 + s; z = z0; ry = Math.PI / 2; } else if ((s -= W) < H) { x = x1; z = z0 + s; ry = 0; } else if ((s -= H) < W) { x = x1 - s; z = z1; ry = -Math.PI / 2; } else { s -= W; x = x0; z = z1 - s; ry = Math.PI; }
      if (p.dir < 0) ry += Math.PI;
      // someone driving or running at you: step back and hop out of the way
      const d = Math.hypot(pl.x - x, pl.z - z);
      if (d < 4.5 && pl.speed > 2.5) { p.dodge = Math.min(1, p.dodge + dt * 6); if (p.hop <= 0 && pl.car) p.hop = 0.5; }
      else p.dodge = Math.max(0, p.dodge - dt * 0.8);
      p.hop = Math.max(0, p.hop - dt);
      const hopY = p.hop > 0 ? Math.sin(p.hop / 0.5 * Math.PI) * 0.45 : 0;
      p.x = x; p.z = z; p.ry = ry;
      const walk = p.wait > 0 ? 0 : 1; p.phase += dt * p.speed * 5.2 * walk;
      const sw = Math.sin(p.phase) * 0.55 * walk, y = SLAB + hopY, h = p.h;
      P.M.makeRotationY(ry).setPosition(x, y, z);
      const put = (mesh, idx, ox, oy, oz, rx = 0, sc = h) => { P.L.makeRotationX(rx); P.L.scale(S3.set(sc, sc, sc)); P.L.setPosition(ox, oy, oz); mesh.setMatrixAt(idx, M4.multiplyMatrices(P.M, P.L)); };
      put(P.torso, k, 0, 1.27 * h, 0); put(P.head, k, 0, 1.74 * h, 0); put(P.hair, k, 0, 1.92 * h, -0.01);
      put(P.legs, k * 2, -0.1 * h, 0.96 * h, 0, sw); put(P.legs, k * 2 + 1, 0.1 * h, 0.96 * h, 0, -sw);
      put(P.arms, k * 2, -0.3 * h, 1.55 * h, 0, -sw * 0.8); put(P.arms, k * 2 + 1, 0.3 * h, 1.55 * h, 0, sw * 0.8);
    }
    for (const m of P.meshes) m.instanceMatrix.needsUpdate = true;
  }

  // ---------- traffic: keeps left, turns at junctions, waits for you ----------
  initTraffic() {
    this.traffic = [];
    const kinds = ['car', 'car', 'cab', 'car', 'bus', 'van', 'car', 'cab', 'car', 'bus', 'car', 'cab', 'van', 'car', 'car', 'cab'];
    for (let n = 0; n < kinds.length; n++) {
      const kind = kinds[n];
      const mesh = kind === 'bus' ? busMesh() : buildCar(kind === 'cab' ? 1 : kind === 'van' ? 3 : n % 3, kind === 'cab' ? '#111214' : kind === 'van' ? '#f1f1ef' : CAR_PAINT[n % CAR_PAINT.length]);
      mesh.traverse(o => { if (o.isMesh) o.castShadow = true; });
      this.add(mesh);
      const colb = { x: 1e5, z: 1e5, hx: kind === 'bus' ? 1.3 : 1, hz: kind === 'bus' ? 5.4 : 2.4, ry: 0, top: kind === 'bus' ? 4.4 : 1.7 };
      this.world.movers.push(colb);
      this.traffic.push({ kind, mesh, col: colb, wp: [], node: null, dir: null, speed: 0, cruise: kind === 'bus' ? 9 : 10 + Math.random() * 4, state: { vx: 0, vz: 0, ry: 0, steer: 0, speed: 0, y: 0, vy: 0 }, x: 1e5, z: 1e5, ry: 0, active: false });
    }
  }
  spawnTraffic(v, near) {
    const fx = this.focus.x, fz = this.focus.z;
    for (let t = 0; t < 30; t++) {
      const a = Math.random() * Math.PI * 2, r = near ? 40 + Math.random() * 200 : 220 + Math.random() * 160;
      const k = C.nearestRoad(fx + Math.cos(a) * r), m = C.nearestRoad(fz + Math.sin(a) * r);
      const dirs = this.exits(k, m); if (!dirs.length) continue;
      const d = dirs[Math.floor(Math.random() * dirs.length)];
      v.node = [k, m]; v.dir = d; v.wp = [];
      const ln = this.laneOf(k, m, d), px = C.roadAt(k) + d[1] * ln, pz = C.roadAt(m) - d[0] * ln;
      v.x = px; v.z = pz; v.ry = Math.atan2(d[0], d[1]); v.speed = v.cruise; v.active = true;
      this.extend(v); return;
    }
  }
  exits(k, m) { const out = []; if (C.hSeg(m, k)) out.push([1, 0]); if (C.hSeg(m, k - 1)) out.push([-1, 0]); if (C.vSeg(k, m)) out.push([0, 1]); if (C.vSeg(k, m - 1)) out.push([0, -1]); return out; }
  laneOf(k, m, d) { return LANE + (d[0] !== 0 ? (C.isAve(m) ? 2 : 0) : (C.isAve(k) ? 2 : 0)); }
  // queue waypoints: along the current road to the next junction, then a curve into the next road
  extend(v) {
    const [k, m] = v.node, d = v.dir, nk = k + d[0], nm = m + d[1];
    const opts = this.exits(nk, nm).filter(o => !(o[0] === -d[0] && o[1] === -d[1]));
    const out = opts.length ? (opts.find(o => o[0] === d[0] && o[1] === d[1]) && Math.random() < 0.55 ? d : opts[Math.floor(Math.random() * opts.length)]) : [-d[0], -d[1]];
    const P = [C.roadAt(nk), C.roadAt(nm)], li = this.laneOf(k, m, d), lo = this.laneOf(nk, nm, out);
    const rIn = (d[0] !== 0 ? C.roadW(nk) : C.roadW(nm)) / 2 + 1.5, rOut = (out[0] !== 0 ? C.roadW(nk) : C.roadW(nm)) / 2 + 1.5;
    const left = (q, l) => [q[1] * l, -q[0] * l];
    const L1 = left(d, li), L2 = left(out, lo);
    const E = [P[0] - d[0] * rIn + L1[0], P[1] - d[1] * rIn + L1[1]], X = [P[0] + out[0] * rOut + L2[0], P[1] + out[1] * rOut + L2[1]];
    const straight = out[0] === d[0] && out[1] === d[1];
    const Qc = straight ? [(E[0] + X[0]) / 2, (E[1] + X[1]) / 2] : (out[0] === -d[0] && out[1] === -d[1]) ? [P[0] + d[0] * 3, P[1] + d[1] * 3] : [P[0] + L1[0] + L2[0], P[1] + L1[1] + L2[1]];
    if (C.lightAt(nk, nm)) E.light = { k: nk, m: nm, axis: d[0] !== 0 ? 'x' : 'z' };
    v.wp.push(E);
    for (let s = 1; s <= 6; s++) { const t = s / 6, a = (1 - t) * (1 - t), b = 2 * (1 - t) * t, c2 = t * t; v.wp.push([a * E[0] + b * Qc[0] + c2 * X[0], a * E[1] + b * Qc[1] + c2 * X[1]]); }
    v.node = [nk, nm]; v.dir = out;
  }
  // traffic lights: recolour the lamps of nearby junctions a few times a second
  stepSignals(x, z) {
    const t = Date.now() / 1000;
    if (this.sigT && t - this.sigT < 0.25) return; this.sigT = t;
    const ON = { r: [1, 0.12, 0.1], a: [1, 0.62, 0.05], g: [0.15, 1, 0.45] };
    for (const ch of this.chunks.values()) {
      if (!ch.lampMesh || Math.abs(ch.cx - x) > 320 || Math.abs(ch.cz - z) > 320) continue;
      const col = ch.lampMesh.geometry.attributes.color, a = col.array;
      for (const sg of ch.signals) {
        const st = { x: C.lightState(sg.k, sg.m, 'x', t), z: C.lightState(sg.k, sg.m, 'z', t) };
        for (const r of sg.ranges) { const on = st[r.axis] === r.col, c = on ? ON[r.col] : [0.09, 0.09, 0.09]; for (let q = 0; q < r.count; q++) { a[(r.start + q) * 3] = c[0]; a[(r.start + q) * 3 + 1] = c[1]; a[(r.start + q) * 3 + 2] = c[2]; } }
      }
      col.needsUpdate = true;
    }
  }
  stepTraffic(dt) {
    this.stepSignals(this.focus.x, this.focus.z);
    const fx = this.focus.x, fz = this.focus.z, pl = this.player;
    const live = Math.round(this.traffic.length * (this.trafficFrac ?? 1));
    this.traffic.forEach((v, n) => {
      if (n >= live) { if (v.active) { v.active = false; v.mesh.visible = false; v.col.x = 1e5; } return; }
      if (!v.active || Math.hypot(v.x - fx, v.z - fz) > 460) { this.spawnTraffic(v, !v.active); v.mesh.visible = true; }
      if (v.wp.length < 3) this.extend(v);
      // brake for you, and for traffic ahead
      const fwx = Math.sin(v.ry), fwz = Math.cos(v.ry);
      let block = false;
      const ahead = (x, z, r) => { const dx = x - v.x, dz = z - v.z, along = dx * fwx + dz * fwz, side = Math.abs(dx * fwz - dz * fwx); return along > 0 && along < r && side < 2.6; };
      if (ahead(pl.x, pl.z, v.kind === 'bus' ? 13 : 10)) block = true;
      if (!block) for (const o of this.traffic) if (o !== v && o.active && ahead(o.x, o.z, v.kind === 'bus' ? 14 : 9)) { block = true; break; }
      // red (or amber, when there's room to stop) at the next traffic light: wait at the line
      const lw = v.wp[0]?.light ? v.wp[0] : v.wp[1]?.light ? v.wp[1] : null;
      if (!block && lw) { const st = C.lightState(lw.light.k, lw.light.m, lw.light.axis), dl = Math.hypot(lw[0] - v.x, lw[1] - v.z); if ((st === 'r' || (st === 'a' && dl > 7)) && dl < 4 + v.speed * 1.1) block = true; }
      const target = block ? 0 : v.cruise;
      v.speed += Math.max(-9 * dt, Math.min(3 * dt, target - v.speed));
      let move = v.speed * dt;
      while (move > 0 && v.wp.length) {
        const [tx, tz] = v.wp[0], dx = tx - v.x, dz = tz - v.z, d = Math.hypot(dx, dz);
        if (d <= move) { v.x = tx; v.z = tz; v.wp.shift(); move -= d; if (d > 0.01) v.ry = Math.atan2(dx, dz); }
        else { v.x += dx / d * move; v.z += dz / d * move; v.ry = Math.atan2(dx, dz); move = 0; }
      }
      v.col.x = v.x; v.col.z = v.z; v.col.ry = v.ry;
    });
  }
  drawTraffic(dt) {
    for (const v of this.traffic) {
      if (!v.active) continue;
      const m = v.mesh; m.position.set(v.x, 0, v.z);
      let d = v.ry - m.rotation.y; d = ((d % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
      m.rotation.y += d * Math.min(1, dt * 8);
      if (m.wheels) { const s = v.state; s.vx = Math.sin(v.ry) * v.speed; s.vz = Math.cos(v.ry) * v.speed; s.ry = v.ry; s.speed = v.speed; s.steer = Math.max(-1, Math.min(1, d * 2)); animateCar(m, s, dt); }
    }
  }

  // ---------- coins and sky rings (the server says which are out) ----------
  initPickups() {
    this.coins = new Map();
    this.coinGeo = new THREE.CylinderGeometry(0.75, 0.75, 0.16, 24); this.coinGeo.rotateX(Math.PI / 2);
    this.goldMat = new THREE.MeshStandardMaterial({ color: '#ffd23f', metalness: 0.85, roughness: 0.2, emissive: '#7a5200', emissiveIntensity: 0.5 });
    this.ringMat = new THREE.MeshStandardMaterial({ color: '#c58bff', emissive: '#a46bff', emissiveIntensity: 2.2, metalness: 0.3, roughness: 0.3 });
    this.ringDisc = new THREE.MeshBasicMaterial({ color: '#c58bff', transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false });
    this.decor.push((t) => { for (const c of this.coins.values()) { c.mesh.rotation.y = c.ring ? t * 0.5 + c.spot : t * 2.4 + c.spot; } });
  }
  addCoin(c, spot, value) {
    if (this.coins.has(c)) return;
    const p = C.spotPos(spot); if (!p) return;
    const [x, y, z] = p, g = new THREE.Group();
    if (spot >= C.RING_FROM) { g.add(new THREE.Mesh(new THREE.TorusGeometry(3.2, 0.32, 12, 48), this.ringMat)); g.add(new THREE.Mesh(new THREE.CircleGeometry(3, 32), this.ringDisc)); }
    else { const m = new THREE.Mesh(this.coinGeo, this.goldMat); m.castShadow = true; g.add(m); }
    g.position.set(x, y, z); this.add(g);
    this.coins.set(c, { mesh: g, spot, value, ring: spot >= C.RING_FROM });
  }
  removeCoin(c) { const k = this.coins.get(c); if (!k) return null; k.mesh.removeFromParent(); k.mesh.traverse(o => { if (o.isMesh && o.geometry !== this.coinGeo) o.geometry.dispose(); }); this.coins.delete(c); return C.spotPos(k.spot); }
  inHub() { return false; }
  // the Supercharger block you are standing in, if any
  chargerAt(x, z) { const i = C.cellOf(x), j = C.cellOf(z); if (C.kindAt(i, j) !== C.K.CHARGE) return null; if (x < C.blockLo(i) + 2 || x > C.blockHi(i) - 2 || z < C.blockLo(j) + 2 || z > C.blockHi(j) - 2) return null; return { i, j }; }
  spawn(i) {
    const s = C.CITY_SPAWN, lane = (i % 2 ? -1 : 1) * 0, row = Math.floor(i / 2);
    return { x: s.x + lane, y: 0, z: s.z + (i % 2) * 9 - row * 9, ry: 0 };
  }
  respawnPoint(body) { return { x: body.pos.x, y: 0, z: body.pos.z, ry: body.ry }; }
  isFinished() { return false; }
  // bots drive to coins near them along the road graph
  botThink(bot, t) {
    const c = bot.car, m = bot.mem;
    if (!c) return { throttle: 0, steer: 0 };
    if (!m.goal || !this.coins.has(m.goal) || t > (m.until || 0)) {
      let best = null, bs = Infinity;
      for (const [id, k] of this.coins) { const p = C.spotPos(k.spot); if (!p || k.ring) continue; const sc = Math.abs(p[0] - c.x) + Math.abs(p[2] - c.z) + Math.random() * 80; if (sc < bs) { bs = sc; best = id; } }
      m.goal = best; m.until = t + 12; m.path = null;
    }
    if (!m.goal) return { throttle: 0.4, steer: 0 };
    const p = C.spotPos(this.coins.get(m.goal).spot);
    if (!m.path) { m.path = C.route(c.x, c.z, p[0], p[2]); m.path.push([p[0], p[2]]); }
    while (m.path.length > 1 && Math.hypot(m.path[0][0] - c.x, m.path[0][1] - c.z) < 8) m.path.shift();
    const [tx, tz] = m.path[0];
    let d = Math.atan2(tx - c.x, tz - c.z) - c.ry; d = ((d % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
    m.stuck = c.speed < 1.5 ? (m.stuck || 0) + 0.08 : 0;
    if (m.stuck > 1.2) { m.rev = t + 0.9; m.stuck = 0; m.path = null; }
    if (m.rev && t < m.rev) return { throttle: -1, steer: d > 0 ? 1 : -1 };
    const sharp = Math.abs(d) > 0.6;
    return { throttle: sharp && c.speed > 10 ? -0.3 : 0.65 + bot.skill * 0.25, steer: Math.max(-1, Math.min(1, -d * 2.2)), brake: Math.abs(d) > 1.2 && c.speed > 9 };
  }
}

// the blue bar across a roundel, with the station's name
const ROUNDELS = new Map();
function roundelTex(name) {
  if (ROUNDELS.has(name)) return ROUNDELS.get(name);
  const c = document.createElement('canvas'); c.width = 512; c.height = 96; const x = c.getContext('2d');
  x.fillStyle = '#0019a8'; x.fillRect(0, 0, 512, 96); x.fillStyle = '#ffffff'; x.textAlign = 'center'; x.textBaseline = 'middle';
  let size = 54; x.font = `600 ${size}px "Barlow Condensed", "Arial Narrow", sans-serif`;
  const t = name.toUpperCase(); while (x.measureText(t).width > 480 && size > 18) { size -= 2; x.font = `600 ${size}px "Barlow Condensed", "Arial Narrow", sans-serif`; }
  x.fillText(t, 256, 50);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; ROUNDELS.set(name, tex); return tex;
}
// a red London double-decker bus
function busMesh() {
  const g = new THREE.Group(), red = new THREE.MeshStandardMaterial({ color: '#c8102e', roughness: 0.35, metalness: 0.2 }), glass = new THREE.MeshStandardMaterial({ color: '#1a2230', roughness: 0.05, metalness: 0.5 });
  const add = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); g.add(o); return o; };
  add(new THREE.BoxGeometry(2.5, 3.9, 10.6), red, 0, 2.35, 0);
  for (const y of [1.75, 3.45]) add(new THREE.BoxGeometry(2.54, 0.9, 9.8), glass, 0, y, 0);
  add(new THREE.BoxGeometry(2.2, 0.5, 0.05), new THREE.MeshStandardMaterial({ color: '#111', emissive: '#ffb000', emissiveIntensity: 0.8 }), 0, 4.0, 5.31);
  add(new THREE.BoxGeometry(2.56, 0.12, 10.62), new THREE.MeshStandardMaterial({ color: '#e8e8e8' }), 0, 4.32, 0);
  const wheel = new THREE.CylinderGeometry(0.5, 0.5, 0.3, 16).rotateZ(Math.PI / 2), tm = new THREE.MeshStandardMaterial({ color: '#111', roughness: 0.9 });
  for (const z of [-3.6, 3.4]) for (const x of [-1.15, 1.15]) add(wheel, tm, x, 0.5, z);
  return g;
}
