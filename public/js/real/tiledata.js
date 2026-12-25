// Turns one decoded OpenStreetMap vector tile into City Drive data, in metres from the tile's corner:
// roads (with names, numbers, one-way and class), buildings (real heights and colours), parks, woods,
// water, shops and other places, house numbers and district names. Shared by the game and the server.
import { EXTENT, PX, tileX0, tileZ0 } from './geo.js';
import { polygons } from './mvt.js';

// road classes cars can use, and how wide each is drawn (metres, kerb to kerb)
export const DRIVE = { motorway: 22, trunk: 15, primary: 11, secondary: 9.5, tertiary: 8.5, minor: 7, service: 4.5 };
export const WALK = { path: 2.4, pier: 4, track: 3 };
// pedestrian streets and squares come through as class 'path' with these subclasses: drawn as paving, wider
const PLAZA = { pedestrian: 7, footway: 2.6, steps: 3, cycleway: 2.4, path: 2.2, bridleway: 2.2, corridor: 0, platform: 0 };

const inside = (x, y) => x >= 0 && x <= EXTENT && y >= 0 && y <= EXTENT;

// Clip a polyline (flat tile pixels) to the tile square. Pieces that cross the edge get a point exactly on it,
// worked out from the same two points the neighbouring tile has, so the two tiles' roads meet.
function clipLine(p) {
  const out = []; let cur = null;
  const cut = (ax, ay, bx, by) => {             // clip segment to the square (Liang–Barsky)
    let t0 = 0, t1 = 1; const dx = bx - ax, dy = by - ay;
    for (const [q, r] of [[-dx, ax], [dx, EXTENT - ax], [-dy, ay], [dy, EXTENT - ay]]) {
      if (q === 0) { if (r < 0) return null; continue; }
      const t = r / q; if (q < 0) { if (t > t1) return null; if (t > t0) t0 = t; } else { if (t < t0) return null; if (t < t1) t1 = t; }
    }
    return [t0, t1, ax + dx * t0, ay + dy * t0, ax + dx * t1, ay + dy * t1];
  };
  for (let i = 0; i + 3 < p.length; i += 2) {
    const c = cut(p[i], p[i + 1], p[i + 2], p[i + 3]);
    if (!c) { cur = null; continue; }
    const [t0, t1, x0, y0, x1, y1] = c;
    if (!cur || t0 > 0) { cur = [x0, y0]; out.push(cur); }
    cur.push(x1, y1);
    if (t1 < 1) cur = null;
  }
  return out.filter(l => l.length >= 4);
}
// Clip a ring to the tile square (Sutherland–Hodgman). Returns a flat ring or null.
function clipRing(r) {
  let pts = r;
  for (const [axis, lim, keepLess] of [[0, 0, false], [0, EXTENT, true], [1, 0, false], [1, EXTENT, true]]) {
    const out = [], n = pts.length;
    if (!n) return null;
    for (let i = 0; i < n; i += 2) {
      const ax = pts[i], ay = pts[i + 1], j = (i + 2) % n, bx = pts[j], by = pts[j + 1];
      const av = axis ? ay : ax, bv = axis ? by : bx;
      const ain = keepLess ? av <= lim : av >= lim, bin = keepLess ? bv <= lim : bv >= lim;
      if (ain) out.push(ax, ay);
      if (ain !== bin) { const t = (lim - av) / (bv - av); out.push(ax + (bx - ax) * t, ay + (by - ay) * t); }
    }
    pts = out;
  }
  return pts.length >= 6 ? pts : null;
}
let SC = PX;   // metres per tile pixel at the zoom being prepared
const toM = (r) => { const o = new Float32Array(r.length); for (let i = 0; i < r.length; i++) o[i] = r[i] * SC; return o; };
const bboxIn = (r) => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (let i = 0; i < r.length; i += 2) { a = Math.min(a, r[i]); b = Math.min(b, r[i + 1]); c = Math.max(c, r[i]); d = Math.max(d, r[i + 1]); } return a <= EXTENT && b <= EXTENT && c >= 0 && d >= 0; };
function clipPolys(rings) {
  const out = [];
  for (const poly of polygons(rings)) {
    if (!bboxIn(poly[0])) continue;
    const o = clipRing(poly[0]); if (!o) continue;
    const ps = [toM(o)];
    for (const h of poly.slice(1)) { const c = clipRing(h); if (c) ps.push(toM(c)); }
    out.push(ps);
  }
  return out;
}
export function ringAreaM(r) { let a = 0; for (let i = 0, n = r.length; i < n; i += 2) { const j = (i + 2) % n; a += r[i] * r[j + 1] - r[j] * r[i + 1]; } return Math.abs(a / 2); }

const LAND = { grass: 'grass', park: 'grass', garden: 'grass', meadow: 'grass', grassland: 'grass', recreation_ground: 'grass', village_green: 'grass', golf_course: 'grass', allotments: 'grass', cemetery: 'grass', flowerbed: 'grass', scrub: 'wood', wood: 'wood', forest: 'wood', farmland: 'farm', farm: 'farm', sand: 'sand', beach: 'sand', wetland: 'grass', pitch: 'pitch', playground: 'pitch', railway: 'rail' };

export function prepareTile(tx, ty, L, z = 14) {
  const m = 2 ** (14 - z); SC = PX * m;
  const T = { tx, ty, z, x0: tileX0(tx * m), z0: tileZ0(ty * m), roads: [], names: [], buildings: [], areas: [], pois: [], numbers: [], places: [] };
  // ---- roads ----
  for (const f of L.transportation?.features || []) {
    if (f.type !== 2) continue;
    const p = f.props, cls = p.class, sub = p.subclass;
    const drive = DRIVE[cls] != null && !(cls === 'service' && p.service === 'parking_aisle');
    let w = drive ? DRIVE[cls] : cls === 'path' ? PLAZA[sub] ?? 2.2 : WALK[cls] ?? 0;
    if (!w || p.indoor || p.level < 0 && !p.layer) continue;
    if (p.brunnel === 'tunnel') continue;                     // underground: not drawn, not driven
    if (cls === 'motorway' && p.ramp) w = 7;
    if (drive && p.ramp) w = Math.min(w, 8);
    for (const g of f.geom) for (const piece of clipLine(g)) {
      const gx = T.tx * EXTENT, gy = T.ty * EXTENT, gl = new Float64Array(piece.length);
      for (let i = 0; i < piece.length; i += 2) { gl[i] = (gx + piece[i]) * m; gl[i + 1] = (gy + piece[i + 1]) * m; }   // zoom-14 pixels
      T.roads.push({ c: cls, s: sub || '', drive, w, o: p.oneway ? +p.oneway : 0, b: p.brunnel || '', L: p.layer || 0, ramp: !!p.ramp, svc: p.service || '', pts: toM(piece), g: gl });
    }
  }
  // street names and road numbers come in their own layer
  for (const f of L.transportation_name?.features || []) {
    if (f.type !== 2) continue;
    const p = f.props; if (!p.name && !p.ref) continue;
    for (const g of f.geom) T.names.push({ n: p.name_en || p.name || '', ref: p.ref || '', c: p.class, pts: toM(g) });
  }
  // ---- buildings ----
  for (const f of L.building?.features || []) {
    const p = f.props; if (p.hide_3d) continue;
    const h = Math.max(3, +p.render_height || 6), mh = +p.render_min_height || 0;
    for (const rings of clipPolys(f.geom)) T.buildings.push({ h, mh, col: p.colour || '', rings });
  }
  // ---- ground: water, parks, woods, fields ----
  for (const f of L.water?.features || []) for (const rings of clipPolys(f.geom)) T.areas.push({ k: 'water', rings });
  for (const [layer, key] of [['landcover', 'subclass'], ['landuse', 'class'], ['park', 'class']]) {
    for (const f of L[layer]?.features || []) {
      const k = LAND[f.props[key]] || LAND[f.props.class]; if (!k) continue;
      for (const rings of clipPolys(f.geom)) T.areas.push({ k, rings });
    }
  }
  // ---- points ----
  const pt = (f) => { const g = f.geom[0]; return g && inside(g[0], g[1]) && g[0] < EXTENT && g[1] < EXTENT ? [g[0] * SC, g[1] * SC] : null; };
  for (const f of L.poi?.features || []) {
    const q = pt(f); if (!q) continue; const p = f.props;
    if (p.indoor || p.level < 0) continue;
    T.pois.push({ n: p.name_en || p.name || '', c: p.class, s: p.subclass, x: q[0], z: q[1], r: p.rank || 99 });
  }
  for (const f of L.housenumber?.features || []) { const q = pt(f); if (q) T.numbers.push({ n: String(f.props.housenumber), x: q[0], z: q[1] }); }
  for (const f of L.place?.features || []) { const g = f.geom[0]; if (g) T.places.push({ n: f.props.name_en || f.props.name, c: f.props.class, x: g[0] * SC, z: g[1] * SC, r: f.props.rank || 99 }); }
  return T;
}
