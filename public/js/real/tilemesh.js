// Builds the 3D geometry for one real-map tile as plain typed arrays (no three.js), so it can run in a worker.
// Everything is in metres from the tile's north-west corner; y is up.
import earcut from './earcut.js';
import { TILE } from './geo.js';
import { ringAreaM } from './tiledata.js';

class Bucket {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; }
  get count() { return this.p.length / 3; }
  v(x, y, z, nx, ny, nz, u, w, r = 1, g = 1, b = 1) { this.p.push(x, y, z); this.n.push(nx, ny, nz); this.u.push(u, w); this.c.push(r, g, b); return this.count - 1; }
  tri(a, b, c) { this.i.push(a, b, c); }
  // add a flat triangle wound so it faces up
  up(a, b, c) { const P = this.p, ax = P[3 * a], az = P[3 * a + 2], bx = P[3 * b], bz = P[3 * b + 2], cx = P[3 * c], cz = P[3 * c + 2]; if ((bz - az) * (cx - ax) - (bx - ax) * (cz - az) > 0) this.i.push(a, b, c); else this.i.push(a, c, b); }
  out() {
    if (!this.i.length) return null;
    const N = this.count;
    return { p: new Float32Array(this.p), n: new Float32Array(this.n), u: new Float32Array(this.u), c: new Float32Array(this.c), i: N > 65535 ? new Uint32Array(this.i) : new Uint16Array(this.i) };
  }
}
// a quick deterministic random from a number, so the same tile always looks the same
const rnd = (s) => { let t = (s * 2654435761) >>> 0; return () => { t += 0x6D2B79F5; let r = Math.imul(t ^ (t >>> 15), 1 | t); r ^= r + Math.imul(r ^ (r >>> 7), 61 | r); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; }; };

const ROAD_Y = { motorway: 0.07, trunk: 0.066, primary: 0.062, secondary: 0.058, tertiary: 0.054, minor: 0.05, service: 0.046, path: 0.036, track: 0.036, pier: 0.04 };
const AREA_Y = { water: 0.012, farm: 0.016, sand: 0.018, grass: 0.022, wood: 0.024, pitch: 0.03, rail: 0.02 };
const AREA_UV = { water: 12, farm: 10, sand: 6, grass: 5, wood: 5, pitch: 5, rail: 4 };

// which facade a building gets, from its colour tag, height, size and how central it is
function styleOf(b, area, dist, R) {
  const c = (b.col || '').toLowerCase(), h = b.h;
  if (c) {
    if (/white|cream|ivory|beige/.test(c)) return 'stucco';
    if (/red|maroon|brown_red/.test(c)) return 'brickRed';
    if (/brown|tan|sand|yellow|light_brown/.test(c)) return h > 30 ? 'stone' : 'brickStock';
    if (/glass|blue|#[0-9a-f]{6}/.test(c) && h > 25) return 'glass';
    if (/grey|gray|silver/.test(c)) return h > 35 ? 'modern' : 'stone';
  }
  if (h >= 28 && area < 260) return 'stone';      // towers, spires and columns (Big Ben, Nelson's Column)
  if (h >= 55) return R() < 0.75 ? 'glass' : 'modern';
  if (h >= 30) return ['glass', 'modern', 'stone', 'concrete'][Math.floor(R() * 4)];
  if (dist < 4500) {            // central London: Portland stone, stucco terraces, Georgian brick
    if (h >= 16) return ['stone', 'stone', 'modern', 'brickStock', 'concrete'][Math.floor(R() * 5)];
    return ['brickStock', 'stucco', 'stone', 'brickStock', 'brickRed'][Math.floor(R() * 5)];
  }
  if (area < 260 && h <= 12) return R() < 0.7 ? (R() < 0.55 ? 'brickStock' : 'brickRed') : 'stucco';   // houses
  if (h >= 14) return ['concrete', 'modern', 'brickStock'][Math.floor(R() * 3)];
  return ['brickStock', 'brickRed', 'concrete', 'stucco'][Math.floor(R() * 4)];
}

function pointInRing(x, z, r) { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) { if ((r[i + 1] > z) !== (r[j + 1] > z) && x < (r[j] - r[i]) * (z - r[i + 1]) / (r[j + 1] - r[i + 1]) + r[i]) c = !c; } return c; }
export function pointInPoly(x, z, rings) { if (!pointInRing(x, z, rings[0])) return false; for (let k = 1; k < rings.length; k++) if (pointInRing(x, z, rings[k])) return false; return true; }
const onEdge = (a, b) => a < 0.05 && b < 0.05 || a > TILE - 0.05 && b > TILE - 0.05;   // a wall the tile clip made, not a real one

export function meshTile(T) {
  const B = {}; let Q = '';   // Q: which quarter of the tile the current road or area belongs to, so far-off quarters can be skipped
  const bk = (k) => { const key = k.includes('@') ? k : k + Q; return B[key] || (B[key] = new Bucket()); };
  const quarterOf = (x, z) => '@' + ((x >= TILE / 2 ? 1 : 0) + (z >= TILE / 2 ? 2 : 0));
  const quarterPts = (p) => { const n = p.length / 2, i = 2 * Math.floor(n / 2); return quarterOf(p[i], p[i + 1]); };
  const boxes = [], trees = [], lamps = [], postboxes = [], shelters = [];
  // where the carriageways are, on a 1.5 m grid, so nothing (lamps, trees, post boxes, bus stops) ends up standing in a road
  const G = 1.5, GN = Math.ceil(TILE / G) + 1, carriage = new Uint8Array(GN * GN);
  for (const r of T.roads) {
    if (!r.drive) continue;
    const h = (r.w || 6) / 2 + 0.5;
    for (let i = 0; i + 3 < r.pts.length; i += 2) {
      const ax = r.pts[i], az = r.pts[i + 1], bx = r.pts[i + 2], bz = r.pts[i + 3], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - h) / G)), i1 = Math.min(GN - 1, Math.floor((Math.max(ax, bx) + h) / G));
      const j0 = Math.max(0, Math.floor((Math.min(az, bz) - h) / G)), j1 = Math.min(GN - 1, Math.floor((Math.max(az, bz) + h) / G));
      for (let j = j0; j <= j1; j++) for (let k = i0; k <= i1; k++) {
        const x = (k + 0.5) * G, z = (j + 0.5) * G, u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
        if (Math.hypot(ax + dx * u - x, az + dz * u - z) < h) carriage[j * GN + k] = 1;
      }
    }
  }
  const onRoad = (x, z) => { const k = Math.floor(x / G), j = Math.floor(z / G); return k >= 0 && j >= 0 && k < GN && j < GN && carriage[j * GN + k] === 1; };
  const keep = (arr, stride) => { const out = []; for (let i = 0; i < arr.length; i += stride) if (!onRoad(arr[i], arr[i + 1])) for (let k = 0; k < stride; k++) out.push(arr[i + k]); return out; };
  const R = rnd(T.tx * 73856093 ^ T.ty * 19349663);
  const cx = T.x0 + TILE / 2, cz = T.z0 + TILE / 2, dist = Math.hypot(cx, cz);

  // flat polygon at height y, facing up; uv in metres / scale
  const flat = (bucket, rings, y, scale, col = [1, 1, 1]) => {
    const flatXY = [], holes = []; for (const r of rings) { if (flatXY.length) holes.push(flatXY.length / 2); for (const v of r) flatXY.push(v); }
    const idx = earcut(flatXY, holes); if (!idx.length) return;
    const b = bk(bucket), base = b.count;
    for (let i = 0; i < flatXY.length; i += 2) b.v(flatXY[i], y, flatXY[i + 1], 0, 1, 0, (T.x0 + flatXY[i]) / scale, -(T.z0 + flatXY[i + 1]) / scale, col[0], col[1], col[2]);
    for (let i = 0; i < idx.length; i += 3) b.up(base + idx[i], base + idx[i + 1], base + idx[i + 2]);
  };
  // vertical wall quad from (ax,az) to (bx,bz), y0..y1, facing (nx,nz)
  const wall = (bucket, ax, az, bx, bz, y0, y1, u0, u1, v0, v1, nx, nz, col) => {
    const b = bk(bucket), s = b.count;
    b.v(ax, y0, az, nx, 0, nz, u0, v0, ...col); b.v(bx, y0, bz, nx, 0, nz, u1, v0, ...col); b.v(bx, y1, bz, nx, 0, nz, u1, v1, ...col); b.v(ax, y1, az, nx, 0, nz, u0, v1, ...col);
    // wind so the face points along the normal
    const ex = bx - ax, ez = bz - az;   // the face (a0, b0, b1) points along (-ez, ex)
    if (ex * nz - ez * nx > 0) { b.tri(s, s + 1, s + 2); b.tri(s, s + 2, s + 3); } else { b.tri(s, s + 2, s + 1); b.tri(s, s + 3, s + 2); }
  };

  // ---- ground under everything: paving in built-up places, grass where it's leafy ----
  let built = 0; for (const b of T.buildings) built += ringAreaM(b.rings[0]);
  const urban = built / (TILE * TILE) > 0.32 || dist < 4500;   // central London is paved; elsewhere front and back gardens are green
  flat(urban ? 'paving' : 'grass', [new Float32Array([0, 0, TILE, 0, TILE, TILE, 0, TILE])], 0, urban ? 3 : 5, urban ? [0.92, 0.91, 0.89] : [0.85, 0.92, 0.8]);

  // ---- areas ----
  for (const a of T.areas) { Q = quarterPts(a.rings[0]); flat(a.k, a.rings, AREA_Y[a.k] ?? 0.02, AREA_UV[a.k] ?? 5); }
  Q = '';

  // ---- roads ----
  const bridges = [];
  const shopsIn = [];   // shop/cafe/restaurant points, to give buildings real shopfronts
  for (const p of T.pois) if (/^(shop|grocery|clothing_store|fast_food|restaurant|cafe|bar|beer|bank|ice_cream|bakery|pharmacy|hairdresser|alcohol_shop|car|furniture|jewelry|music|books|gift|laundry)$/.test(p.c)) shopsIn.push(p);
  const ribbon = (bucket, pts, w, y, uvScale, col) => {
    const n = pts.length / 2; if (n < 2) return;
    const b = bk(bucket), hw = w / 2, base = b.count;
    for (let i = 0; i < n; i++) {
      const x = pts[2 * i], z = pts[2 * i + 1];
      let nx = 0, nz = 0;
      for (const [a, c] of [[i - 1, i], [i, i + 1]]) { if (a < 0 || c >= n) continue; const dx = pts[2 * c] - pts[2 * a], dz = pts[2 * c + 1] - pts[2 * a + 1], l = Math.hypot(dx, dz) || 1; nx += -dz / l; nz += dx / l; }
      const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
      // mitre: keep the road its full width round bends, but not on hairpins
      let m = 1;
      if (i > 0 && i < n - 1) { const dx = pts[2 * i + 2] - pts[2 * i], dz = pts[2 * i + 3] - pts[2 * i + 1], ll = Math.hypot(dx, dz) || 1; const dot = (-dz / ll) * nx + (dx / ll) * nz; m = Math.min(2.2, 1 / Math.max(0.3, dot)); }
      const lx = x + nx * hw * m, lz = z + nz * hw * m, rx = x - nx * hw * m, rz = z - nz * hw * m;
      b.v(lx, y, lz, 0, 1, 0, (T.x0 + lx) / uvScale, -(T.z0 + lz) / uvScale, ...col);
      b.v(rx, y, rz, 0, 1, 0, (T.x0 + rx) / uvScale, -(T.z0 + rz) / uvScale, ...col);
    }
    for (let i = 0; i < n - 1; i++) { const a = base + 2 * i; b.up(a, a + 2, a + 1); b.up(a + 1, a + 2, a + 3); }
    // round caps so junctions and corners have no gaps
    for (const k of [0, n - 1]) {
      const x = pts[2 * k], z = pts[2 * k + 1], s = b.count; b.v(x, y, z, 0, 1, 0, (T.x0 + x) / uvScale, -(T.z0 + z) / uvScale, ...col);
      for (let j = 0; j <= 10; j++) { const a = j / 10 * Math.PI * 2, px = x + Math.cos(a) * hw, pz = z + Math.sin(a) * hw; b.v(px, y, pz, 0, 1, 0, (T.x0 + px) / uvScale, -(T.z0 + pz) / uvScale, ...col); }
      for (let j = 0; j < 10; j++) b.up(s, s + 2 + j, s + 1 + j);
    }
  };
  // painted lines along a polyline at offset `off` (metres to the left), dashed if dash > 0
  const paint = (pts, off, width, y, dash, gap, col, trim = 0) => {
    const b = bk('paint'); let run = 0, total = 0;
    for (let i = 0; i + 3 < pts.length; i += 2) total += Math.hypot(pts[i + 2] - pts[i], pts[i + 3] - pts[i + 1]);
    for (let i = 0; i + 3 < pts.length; i += 2) {
      const ax = pts[i], az = pts[i + 1], bx = pts[i + 2], bz = pts[i + 3], L = Math.hypot(bx - ax, bz - az); if (L < 0.01) continue;
      const dx = (bx - ax) / L, dz = (bz - az) / L, nx = -dz, nz = dx;
      let t = 0;
      while (t < L) {
        let seg, on;
        if (dash > 0) { const ph = run % (dash + gap); on = ph < dash; seg = Math.min(L - t, on ? dash - ph : dash + gap - ph); } else { on = true; seg = L - t; }
        const g0 = run, g1 = run + seg;
        if (on && g1 > trim && g0 < total - trim) {
          const s0 = t + Math.max(0, trim - g0), s1 = t + seg - Math.max(0, g1 - (total - trim));
          if (s1 > s0 + 0.05) {
            const ox = nx * off, oz = nz * off, hw = width / 2;
            const p0x = ax + dx * s0 + ox, p0z = az + dz * s0 + oz, p1x = ax + dx * s1 + ox, p1z = az + dz * s1 + oz, s = b.count;
            b.v(p0x + nx * hw, y, p0z + nz * hw, 0, 1, 0, 0, 0, ...col); b.v(p0x - nx * hw, y, p0z - nz * hw, 0, 1, 0, 0, 0, ...col);
            b.v(p1x + nx * hw, y, p1z + nz * hw, 0, 1, 0, 0, 0, ...col); b.v(p1x - nx * hw, y, p1z - nz * hw, 0, 1, 0, 0, 0, ...col);
            b.up(s, s + 2, s + 1); b.up(s + 1, s + 2, s + 3);
          }
        }
        t += seg; run += seg;
      }
    }
  };
  const WHITE = [0.95, 0.95, 0.92], YELLOW = [0.98, 0.78, 0.12], london = dist < 25000;
  const order = [...T.roads].sort((a, b) => (ROAD_Y[a.c] ?? 0.05) - (ROAD_Y[b.c] ?? 0.05));
  for (const r of order) {
    Q = quarterPts(r.pts);
    const y = ROAD_Y[r.c] ?? 0.05;
    if (!r.drive) { ribbon('paving', r.pts, r.w, y, 3, r.s === 'pedestrian' ? [1, 0.98, 0.94] : r.c === 'pier' ? [0.75, 0.6, 0.45] : [0.88, 0.87, 0.84]); continue; }
    if (!urban && r.c !== 'motorway' && r.c !== 'service') ribbon('paving', r.pts, r.w + 4.4, 0.03, 3, [0.9, 0.89, 0.86]);   // pavements in leafy streets
    const tint = r.c === 'motorway' || r.c === 'trunk' ? [0.78, 0.78, 0.8] : r.c === 'service' ? [0.92, 0.9, 0.88] : [0.86, 0.86, 0.87];
    ribbon('road', r.pts, r.w, y, 6, tint);
    if (r.b === 'bridge') bridges.push(r);
    // markings
    const my = y + 0.008;
    if (r.c === 'motorway' || r.c === 'trunk' && r.o) {
      const lanes = Math.max(2, Math.round(r.w / 3.6));
      paint(r.pts, r.w / 2 - 0.35, 0.18, my, 0, 0, WHITE); paint(r.pts, -r.w / 2 + 0.35, 0.18, my, 0, 0, WHITE);
      for (let k = 1; k < lanes; k++) paint(r.pts, -r.w / 2 + k * r.w / lanes, 0.13, my, 2.5, 6.5, WHITE, 2);
    } else if (!r.o && r.w >= 8 && r.c !== 'service') {
      paint(r.pts, 0, 0.13, my, r.c === 'trunk' || r.c === 'primary' ? 6 : 3, r.c === 'trunk' || r.c === 'primary' ? 3 : 6, WHITE, 4);
    } else if (r.o && r.w >= 8) paint(r.pts, 0, 0.12, my, 3, 6, WHITE, 4);
    if (london && (r.c === 'minor' || r.c === 'tertiary' || r.c === 'secondary' || r.c === 'primary' && dist < 9000)) {
      for (const s of [1, -1]) { paint(r.pts, s * (r.w / 2 - 0.3), 0.08, my, 0, 0, YELLOW, 6); paint(r.pts, s * (r.w / 2 - 0.48), 0.08, my, 0, 0, YELLOW, 6); }
    }
    // street lamps and street trees along the way
    if (r.c !== 'service' && r.c !== 'motorway') {
      let run = 0, side = 1;
      for (let i = 0; i + 3 < r.pts.length; i += 2) {
        const ax = r.pts[i], az = r.pts[i + 1], bx = r.pts[i + 2], bz = r.pts[i + 3], L = Math.hypot(bx - ax, bz - az); if (L < 0.01) continue;
        const dx = (bx - ax) / L, dz = (bz - az) / L;
        for (let t = (30 - run % 30); t < L; t += 30) {
          side = -side; const off = r.w / 2 + 0.7;
          const x = ax + dx * t - dz * off * side, z = az + dz * t + dx * off * side;
          if (x > 1 && z > 1 && x < TILE - 1 && z < TILE - 1) lamps.push(x, z, Math.atan2(dx * side, -dz * side) + Math.PI);
          if ((r.c === 'minor' || r.c === 'tertiary') && R() < (urban ? 0.35 : 0.7)) { const tx = ax + dx * (t + 12) + dz * (r.w / 2 + 1.6) * side, tz = az + dz * (t + 12) - dx * (r.w / 2 + 1.6) * side; if (tx > 1 && tz > 1 && tx < TILE - 1 && tz < TILE - 1) { trees.push(tx, tz, 0.8 + R() * 0.5); boxes.push(tx, tz, 0.3, 0.3, 0, 99); } }
        }
        run += L;
      }
    }
  }

  Q = '';
  // ---- buildings ----
  const COL = { brickStock: [0.95, 0.92, 0.85], brickRed: [1, 0.95, 0.92], stucco: [1, 1, 0.98], stone: [0.98, 0.96, 0.92], concrete: [0.95, 0.95, 0.95], glass: [1, 1, 1], modern: [1, 1, 1] };
  const GRID = 64, shopGrid = new Map();
  for (const s of shopsIn) { const k = Math.floor(s.x / GRID) + ',' + Math.floor(s.z / GRID); (shopGrid.get(k) || shopGrid.set(k, []).get(k)).push(s); }
  T.shopBuilding = [];
  for (const b of T.buildings) {
    const outer = b.rings[0], area = ringAreaM(outer); if (area < 4) continue;
    let mx = 0, mz = 0; for (let i = 0; i < outer.length; i += 2) { mx += outer[i]; mz += outer[i + 1]; } mx /= outer.length / 2; mz /= outer.length / 2;
    const Rb = rnd(Math.round((T.x0 + mx) * 7 + (T.z0 + mz) * 13));
    const style = styleOf(b, area, Math.hypot(T.x0 + mx, T.z0 + mz), Rb);
    const v = 0.9 + Rb() * 0.12, base = COL[style], col = [base[0] * v, base[1] * v, base[2] * v];
    // does a shop sit inside this footprint? then the ground floor is a shopfront
    let shop = null;
    if (b.mh < 1 && b.h >= 6) {
      const k0 = Math.floor(mx / GRID), k1 = Math.floor(mz / GRID);
      for (let a = -1; a <= 1 && !shop; a++) for (let c = -1; c <= 1 && !shop; c++) for (const s of shopGrid.get(k0 + a + ',' + (k1 + c)) || []) if (pointInPoly(s.x, s.z, b.rings)) { shop = s; break; }
    }
    if (shop) T.shopBuilding.push(shop);
    const FL = 3.3, BAY = 3.6, shopTop = shop ? Math.min(b.h, 4.4) : b.mh;
    const q = '@' + ((mx >= TILE / 2 ? 1 : 0) + (mz >= TILE / 2 ? 2 : 0));   // which quarter of the tile
    for (const ring of b.rings) {
      const n = ring.length / 2; let along = 0;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, ax = ring[2 * i], az = ring[2 * i + 1], bx = ring[2 * j], bz = ring[2 * j + 1];
        const L = Math.hypot(bx - ax, bz - az); if (L < 0.05) continue;
        if (onEdge(ax, bx) && Math.abs(ax - bx) < 0.05 || onEdge(az, bz) && Math.abs(az - bz) < 0.05) { along += L; continue; }
        const nx = (bz - az) / L, nz = -(bx - ax) / L;
        const u0 = along / BAY, u1 = (along + L) / BAY;
        if (shop && shopTop > b.mh) wall('shop' + q, ax, az, bx, bz, b.mh, shopTop, along / 4.8, (along + L) / 4.8, 0, 1, nx, nz, [1, 1, 1]);
        const y0 = Math.max(b.mh, shopTop);
        if (b.h > y0) wall(style + q, ax, az, bx, bz, y0, b.h, u0, u1, y0 / FL, b.h / FL, nx, nz, col);
        if (b.mh < 2) boxes.push((ax + bx) / 2, (az + bz) / 2, L / 2 + 0.05, 0.25, -Math.atan2(bz - az, bx - ax), b.h);
        along += L;
      }
    }
    flat('roof' + q, b.rings, b.h, 6, [0.8 + Rb() * 0.15, 0.8 + Rb() * 0.15, 0.82 + Rb() * 0.12]);
  }

  // ---- river walls: a stone parapet round water, open where bridges cross ----
  const crossesBridge = (ax, az, bx, bz) => bridges.some(r => {
    for (let i = 0; i + 3 < r.pts.length; i += 2) {
      const cx2 = r.pts[i], cz2 = r.pts[i + 1], dx2 = r.pts[i + 2], dz2 = r.pts[i + 3];
      // segment distance check (cheap): midpoint of the wall near the bridge line
      const mx = (ax + bx) / 2, mz = (az + bz) / 2, ex = dx2 - cx2, ez = dz2 - cz2, l2 = ex * ex + ez * ez || 1;
      const t = Math.max(0, Math.min(1, ((mx - cx2) * ex + (mz - cz2) * ez) / l2)), px = cx2 + ex * t - mx, pz = cz2 + ez * t - mz;
      if (px * px + pz * pz < (r.w / 2 + 3 + Math.hypot(bx - ax, bz - az) / 2) ** 2) return true;
    }
    return false;
  });
  for (const a of T.areas) {
    if (a.k !== 'water' || ringAreaM(a.rings[0]) < 150) continue;
    for (const ring of a.rings) {
      const n = ring.length / 2;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, ax = ring[2 * i], az = ring[2 * i + 1], bx = ring[2 * j], bz = ring[2 * j + 1], L = Math.hypot(bx - ax, bz - az);
        if (L < 0.2 || (onEdge(ax, bx) && Math.abs(ax - bx) < 0.05) || (onEdge(az, bz) && Math.abs(az - bz) < 0.05)) continue;
        if (crossesBridge(ax, az, bx, bz)) continue;
        const nx = -(bz - az) / L, nz = (bx - ax) / L;     // facing away from the water
        wall('parapet', ax, az, bx, bz, 0, 1.0, 0, L / 2, 0, 0.5, nx, nz, [1, 1, 1]);
        wall('parapet', ax, az, bx, bz, 0, 1.0, 0, L / 2, 0, 0.5, -nx, -nz, [1, 1, 1]);
        boxes.push((ax + bx) / 2, (az + bz) / 2, L / 2 + 0.1, 0.3, -Math.atan2(bz - az, bx - ax), 1.0);
      }
    }
  }

  // ---- trees in parks and woods ----
  for (const a of T.areas) {
    if (a.k !== 'grass' && a.k !== 'wood') continue;
    const r0 = a.rings[0], area = ringAreaM(r0); if (area < 200) continue;
    let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (let i = 0; i < r0.length; i += 2) { x0 = Math.min(x0, r0[i]); x1 = Math.max(x1, r0[i]); z0 = Math.min(z0, r0[i + 1]); z1 = Math.max(z1, r0[i + 1]); }
    const want = Math.min(1500, area / (a.k === 'wood' ? 70 : 380));
    for (let k = 0, tries = 0; k < want && tries < want * 4; tries++) {
      const x = x0 + R() * (x1 - x0), z = z0 + R() * (z1 - z0);
      if (!pointInPoly(x, z, a.rings)) continue;
      trees.push(x, z, (a.k === 'wood' ? 0.9 : 0.8) + R() * 0.7); k++;
    }
    if (trees.length > 30000) break;
  }
  // ---- street furniture from the map: red post boxes and bus stops ----
  for (const p of T.pois) {
    if (p.s === 'post_box') postboxes.push(p.x, p.z);
    else if (p.s === 'bus_stop') shelters.push(p.x, p.z);
  }

  const buckets = {}; for (const [k, b] of Object.entries(B)) { const o = b.out(); if (o) buckets[k] = o; }
  // drop anything that landed on a carriageway (trees' collision boxes are the ones with a top of 99)
  const bx = []; for (let i = 0; i < boxes.length; i += 6) if (boxes[i + 5] !== 99 || !onRoad(boxes[i], boxes[i + 1])) for (let k = 0; k < 6; k++) bx.push(boxes[i + k]);
  return { buckets, boxes: new Float32Array(bx), trees: new Float32Array(keep(trees, 3)), lamps: new Float32Array(keep(lamps, 3)), postboxes: new Float32Array(keep(postboxes, 2)), shelters: new Float32Array(keep(shelters, 2)), urban };
}
