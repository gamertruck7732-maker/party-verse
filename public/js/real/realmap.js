// The real map for City Drive: loads OpenStreetMap tiles around you (in workers in the browser,
// directly on the server), joins their roads into one network, and answers questions about the world:
// the nearest road and its name, the speed limit, what's nearby, where an address is, and how to get somewhere.
import { Z, EXTENT, PX, TILE, tileOf, tileKey, tileX0, tileZ0, gxToX, gyToZ, xToGx, zToGy, toLatLon } from './geo.js';
import { DRIVE } from './tiledata.js';

export const TILEJSON = 'https://tiles.openfreemap.org/planet';
const SPEED = { motorway: 31, trunk: 22, primary: 15, secondary: 14, tertiary: 12, minor: 9, service: 5 };   // m/s used for route times
const CLASS_RANK = { motorway: 7, trunk: 6, primary: 5, secondary: 4, tertiary: 3, minor: 2, service: 1, path: 0, track: 0, pier: 0 };

// UK speed limits by road type; much of inner London is 20 mph
export function limitFor(cls, x, z, ramp = false) {
  const d = Math.hypot(x, z);
  if (cls === 'motorway') return ramp ? 50 : 70;
  if (cls === 'trunk') return d < 9000 ? 30 : d < 16000 ? 40 : 60;
  if (cls === 'primary') return d < 7000 ? 20 : d < 15000 ? 30 : 40;
  if (cls === 'secondary') return d < 9000 ? 20 : 30;
  if (cls === 'tertiary') return d < 12000 ? 20 : 30;
  if (cls === 'service') return 10;
  return d < 14000 ? 20 : 30;
}

export class RealMap {
  constructor(opts = {}) {
    this.tiles = new Map();          // key -> { tx, ty, T, M, state }
    this.low = new Map();            // zoom-12 tiles for long routes and the map
    this.pending = new Map();
    this.opts = opts;
    this.z = opts.zoom || Z; this.zm = 2 ** (Z - this.z); this.tsize = TILE * this.zm;   // lower zooms: bigger tiles with only the main roads
    this.url = null; this.ready = this.init();
    // road network
    this.nodes = [];                 // { x, z, e: [edgeIndex] }
    this.edges = [];                 // { a, b, len, cls, oneway (1 = a->b only), name, ref, pts: [x,z,...], tile }
    this.nodeKey = new Map();
    this.edge = new Map();           // boundary snapping
    this.version = 0;
    this.listeners = new Set();
  }
  async init() {
    try {
      const r = await fetch(this.opts.tilejson || TILEJSON); const j = await r.json();
      this.url = j.tiles[0];
    } catch { this.url = null; }
    if (typeof Worker !== 'undefined' && !this.opts.noWorkers) {
      this.workers = []; this.jobs = new Map(); this.jobId = 0;
      const n = Math.min(3, Math.max(1, (navigator.hardwareConcurrency || 4) - 1));
      for (let i = 0; i < n; i++) {
        const w = new Worker(new URL('./tileworker.js', import.meta.url), { type: 'module' });
        w.onmessage = (e) => { const j = this.jobs.get(e.data.id); if (!j) return; this.jobs.delete(e.data.id); w.busy--; e.data.err ? j.no(new Error(e.data.err)) : j.ok(e.data); };
        w.busy = 0; this.workers.push(w);
      }
    }
    return !!this.url;
  }
  tof(x, z) { const [a, b] = tileOf(x, z); return [Math.floor(a / this.zm), Math.floor(b / this.zm)]; }
  tileUrl(z, x, y) { return this.url.replace('{z}', z).replace('{x}', x).replace('{y}', y); }
  on(f) { this.listeners.add(f); return () => this.listeners.delete(f); }

  // ---------- loading ----------
  async load(tx, ty, mesh = false) {
    const k = tileKey(tx, ty);
    const have = this.tiles.get(k);
    if (have && (have.M || !mesh)) return have;
    if (this.pending.has(k + mesh)) return this.pending.get(k + mesh);
    const p = (async () => {
      await this.ready; if (!this.url) throw new Error('map unavailable');
      const url = this.tileUrl(this.z, tx, ty);
      let res;
      if (this.workers) {
        const w = this.workers.reduce((a, b) => a.busy <= b.busy ? a : b); w.busy++;
        res = await new Promise((ok, no) => { const id = ++this.jobId; this.jobs.set(id, { ok, no }); w.postMessage({ id, url, tx, ty, mesh, z: this.z }); });
      } else res = await this.opts.loadDirect(url, tx, ty, this.z);
      let t = this.tiles.get(k);
      if (!t) { t = { tx, ty, key: k, T: res.T, M: null }; this.tiles.set(k, t); this.addRoads(t); this.indexTile(t); }
      if (res.M) t.M = res.M;
      this.version++; for (const f of this.listeners) f(t);
      return t;
    })();
    this.pending.set(k + mesh, p);
    try { return await p; } finally { this.pending.delete(k + mesh); }
  }
  // load every tile within r metres of a point (data only unless mesh)
  around(x, z, r, mesh = false) {
    const [a, b] = this.tof(x - r, z - r), [c, d] = this.tof(x + r, z + r), out = [];
    for (let tx = a; tx <= c; tx++) for (let ty = b; ty <= d; ty++) out.push(this.load(tx, ty, mesh).catch(() => null));
    return Promise.all(out);
  }
  has(x, z) { const [tx, ty] = this.tof(x, z); return this.tiles.has(tileKey(tx, ty)); }
  // forget tiles far from every point we care about (keeps memory flat on long drives)
  prune(keepers, r = 6000) {
    for (const [k, t] of this.tiles) {
      const cx = t.T.x0 + this.tsize / 2, cz = t.T.z0 + this.tsize / 2;
      if (keepers.every(p => Math.hypot(p.x - cx, p.z - cz) > r)) { this.removeRoads(t); this.tiles.delete(k); this.version++; }
    }
    // mostly stale: rebuild the network from the tiles still loaded
    const dead = this.edges.reduce((n, e) => n + (e.dead ? 1 : 0), 0);
    if (dead > 20000 && dead > this.edges.length * 0.5) this.compact();
  }
  compact() {
    this.nodes = []; this.edges = []; this.nodeKey = new Map(); this.edge = new Map();
    for (const t of this.tiles.values()) this.addRoads(t);
    this.version++;
  }

  // ---------- the road network ----------
  node(gx, gy) {
    // points on a tile's edge are snapped to a neighbour's matching point within a metre or two
    const k = Math.round(gx * 4) + ',' + Math.round(gy * 4);
    let i = this.nodeKey.get(k);
    if (i != null) return i;
    const onX = Math.abs(gx / EXTENT - Math.round(gx / EXTENT)) < 1e-6, onY = Math.abs(gy / EXTENT - Math.round(gy / EXTENT)) < 1e-6;
    let bk = null;
    if (onX || onY) {
      bk = (onX ? 'x' + Math.round(gx) : 'y' + Math.round(gy)) + ':' + Math.floor((onX ? gy : gx) / 8);
      for (const d of [0, -1, 1]) {
        const kk = (onX ? 'x' + Math.round(gx) : 'y' + Math.round(gy)) + ':' + (Math.floor((onX ? gy : gx) / 8) + d);
        for (const j of this.edge.get(kk) || []) { const n = this.nodes[j]; if (Math.abs(n.gx - gx) + Math.abs(n.gy - gy) < 6) { this.nodeKey.set(k, j); return j; } }
      }
    }
    i = this.nodes.length; this.nodes.push({ x: gxToX(gx), z: gyToZ(gy), gx, gy, e: [] }); this.nodeKey.set(k, i);
    if (bk) { if (!this.edge.has(bk)) this.edge.set(bk, []); this.edge.get(bk).push(i); }
    return i;
  }
  addRoads(t) {
    t.edges = [];
    for (const r of t.T.roads) {
      if (!r.drive && !this.opts.walkGraph) continue;
      const g = r.g; let a = this.node(g[0], g[1]);
      for (let i = 2; i < g.length; i += 2) {
        const b = this.node(g[i], g[i + 1]); if (a === b) continue;
        const A = this.nodes[a], Bn = this.nodes[b], len = Math.hypot(Bn.x - A.x, Bn.z - A.z);
        const e = { a, b, len, cls: r.c, o: r.o, ramp: r.ramp, br: r.b, drive: r.drive, name: '', ref: '', road: r, tile: t.key, dead: false };
        const ei = this.edges.length; this.edges.push(e); t.edges.push(ei);
        A.e.push(ei); Bn.e.push(ei); a = b;
      }
    }
    this.nameEdges(t);
  }
  removeRoads(t) {
    for (const ei of t.edges || []) { const e = this.edges[ei]; if (!e || e.dead) continue; e.dead = true; }
  }
  // give each edge its street name and road number from the names layer
  nameEdges(t) {
    const segs = [];
    for (const n of t.T.names) for (let i = 0; i + 3 < n.pts.length; i += 2) segs.push([t.T.x0 + n.pts[i], t.T.z0 + n.pts[i + 1], t.T.x0 + n.pts[i + 2], t.T.z0 + n.pts[i + 3], n]);
    const G = 40, grid = new Map();
    for (const s of segs) { const x0 = Math.floor(Math.min(s[0], s[2]) / G), x1 = Math.floor(Math.max(s[0], s[2]) / G), z0 = Math.floor(Math.min(s[1], s[3]) / G), z1 = Math.floor(Math.max(s[1], s[3]) / G); for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) { const k = i + ',' + j; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(s); } }
    for (const ei of t.edges) {
      const e = this.edges[ei], A = this.nodes[e.a], B = this.nodes[e.b], mx = (A.x + B.x) / 2, mz = (A.z + B.z) / 2;
      let best = null, bd = 9;
      for (const s of grid.get(Math.floor(mx / G) + ',' + Math.floor(mz / G)) || []) {
        const d = segDist(mx, mz, s[0], s[1], s[2], s[3]) - (s[4].c === e.cls ? 3 : 0);
        if (d < bd) { bd = d; best = s[4]; }
      }
      if (best) { e.name = best.n; e.ref = best.ref; }
    }
  }
  // the closest point on a road to (x, z)
  roadNear(x, z, maxD = 60, drive = true, ok = null) {
    let best = null, bd = maxD;
    const [tx, ty] = this.tof(x, z);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const t = this.tiles.get(tileKey(tx + i, ty + j)); if (!t) continue;
      for (const ei of t.edges) {
        const e = this.edges[ei]; if (e.dead || drive && !e.drive || ok && !ok(e)) continue;
        const A = this.nodes[e.a], B = this.nodes[e.b];
        if (Math.abs(A.x - x) > bd + e.len && Math.abs(A.z - z) > bd + e.len) continue;
        const dx = B.x - A.x, dz = B.z - A.z, L2 = dx * dx + dz * dz || 1, u = Math.max(0, Math.min(1, ((x - A.x) * dx + (z - A.z) * dz) / L2));
        const px = A.x + dx * u, pz = A.z + dz * u, d = Math.hypot(px - x, pz - z) - (e.road.w || 6) / 2 * 0.2;
        if (d < bd) { bd = d; best = { x: px, z: pz, d: Math.hypot(px - x, pz - z), u, e, ei, dx: dx / Math.sqrt(L2), dz: dz / Math.sqrt(L2), w: e.road.w, cls: e.cls, name: e.name, ref: e.ref }; }
      }
    }
    return best;
  }
  // is (x, z) on a carriageway (within half its width, plus pad)?
  onRoad(x, z, pad = 0.4) {
    const [tx, ty] = this.tof(x, z);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const t = this.tiles.get(tileKey(tx + i, ty + j)); if (!t) continue;
      for (const ei of t.edges) {
        const e = this.edges[ei]; if (e.dead || !e.drive) continue;
        const A = this.nodes[e.a], B = this.nodes[e.b], h = (e.road.w || 6) / 2 + pad;
        if (Math.min(A.x, B.x) - h > x || Math.max(A.x, B.x) + h < x || Math.min(A.z, B.z) - h > z || Math.max(A.z, B.z) + h < z) continue;
        const dx = B.x - A.x, dz = B.z - A.z, L2 = dx * dx + dz * dz || 1, u = Math.max(0, Math.min(1, ((x - A.x) * dx + (z - A.z) * dz) / L2));
        if (Math.hypot(A.x + dx * u - x, A.z + dz * u - z) < h) return true;
      }
    }
    return false;
  }
  speedLimit(x, z) { const r = this.roadNear(x, z, 25); return r ? limitFor(r.cls, x, z, r.e.ramp) : null; }

  // ---------- places ----------
  indexTile(t) {
    const T = t.T;
    t.pois = T.pois.map(p => ({ ...p, x: T.x0 + p.x, z: T.z0 + p.z }));
    t.numbers = T.numbers.map(p => ({ ...p, x: T.x0 + p.x, z: T.z0 + p.z }));
    t.places = T.places.map(p => ({ ...p, x: T.x0 + p.x, z: T.z0 + p.z }));
  }
  *loaded() { for (const t of this.tiles.values()) yield t; }
  poisNear(x, z, r, test = null) {
    const out = [];
    for (const t of this.loaded()) {
      const cx = t.T.x0 + this.tsize / 2, cz = t.T.z0 + this.tsize / 2; if (Math.abs(cx - x) > r + this.tsize / 2 || Math.abs(cz - z) > r + this.tsize / 2) continue;
      for (const p of t.pois) { const d = Math.hypot(p.x - x, p.z - z); if (d < r && (!test || test(p))) out.push({ ...p, d }); }
    }
    return out.sort((a, b) => a.d - b.d);
  }
  numberNear(x, z, r = 40) {
    let best = null, bd = r;
    for (const t of this.loaded()) {
      if (x < t.T.x0 - r || z < t.T.z0 - r || x > t.T.x0 + this.tsize + r || z > t.T.z0 + this.tsize + r) continue;
      for (const p of t.numbers) { const d = Math.abs(p.x - x) + Math.abs(p.z - z); if (d < bd) { bd = d; best = p; } }
    }
    return best;
  }
  // the neighbourhood you are in: the nearest named suburb or neighbourhood
  district(x, z) {
    let best = null, bd = 1e9;
    for (const p of [...(this.gaz?.places || []), ...[...this.loaded()].flatMap(t => t.places)]) {
      if (!/suburb|quarter|neighbourhood|town|village|hamlet/.test(p.c)) continue;
      const w = p.c === 'town' ? 2.2 : p.c === 'suburb' ? 1.2 : p.c === 'village' ? 1.3 : 1;
      const d = Math.hypot(p.x - x, p.z - z) / w; if (d < bd) { bd = d; best = p; }
    }
    return best && bd < 5000 ? best.n : Math.hypot(x, z) < 20000 ? 'London' : 'Berkshire';
  }
  locate(x, z) {
    // the street you're on: the nearest named road, unless an unnamed one is right under you
    const any = this.roadNear(x, z, 80, false), named = this.roadNear(x, z, 45, false, e => !!e.name);
    const r = named && (!any || any.d > (any.w || 6) / 2 + 1 || any.e.name) ? named : any, n = this.numberNear(x, z, 30);
    return { street: r?.name || (r ? '' : ''), ref: r?.ref || '', number: n?.n || '', district: this.district(x, z), road: r };
  }

  // which connected piece of road network each node is in (so routes never start on a private driveway)
  comps(foot = false) {
    const key = this.version + (foot ? 'f' : 'd');
    if (this._comp?.key === key) return this._comp;
    const id = new Int32Array(this.nodes.length).fill(-1), size = [];
    for (let s = 0; s < this.nodes.length; s++) {
      if (id[s] >= 0) continue; const c = size.length; let n = 0; const q = [s]; id[s] = c;
      while (q.length) { const v = q.pop(); n++; for (const ei of this.nodes[v].e) { const e = this.edges[ei]; if (e.dead || !foot && !e.drive) continue; const m = e.a === v ? e.b : e.a; if (id[m] < 0) { id[m] = c; q.push(m); } } }
      size.push(n);
    }
    return (this._comp = { key, id, size });
  }
  // the nearest road that belongs to a big, joined-up part of the network
  snap(x, z, foot = false, comp = null) {
    const C = this.comps(foot);
    const big = (e) => comp != null ? C.id[e.a] === comp : C.size[C.id[e.a]] > 150;
    return this.roadNear(x, z, 120, !foot, big) || this.roadNear(x, z, 600, !foot, big);
  }
  // ---------- routes ----------
  // A* over the loaded road network. Returns { pts: [[x,z]...], edges: [ei...], dist, time } or null
  route(ax, az, bx, bz, { foot = false, avoid = null, loose = false } = {}) {
    const sa = this.snap(ax, az, foot); if (!sa) return null;
    const sb = this.snap(bx, bz, foot, this.comps(foot).id[sa.e.a]); if (!sb) return null;
    const vmax = foot ? 1.4 : 24;          // a slightly optimistic speed keeps the search quick on long trips
    const N = this.nodes, E = this.edges;
    const open = new Heap(), g = new Map(), from = new Map();
    const start = -1, goalA = sb.e.a, goalB = sb.e.b;
    // start from both ends of the road you're on
    const seed = (n, cost) => { if (cost < (g.get(n) ?? 1e18)) { g.set(n, cost); from.set(n, [start, sa.ei]); open.push(n, cost + Math.hypot(N[n].x - bx, N[n].z - bz) / vmax); } };
    const sp = foot ? 1.4 : SPEED[sa.cls] || 9;
    if (foot || loose || !sa.e.o || sa.e.o === 1) seed(sa.e.b, sa.e.len * (1 - sa.u) / sp);
    if (foot || loose || !sa.e.o || sa.e.o === -1) seed(sa.e.a, sa.e.len * sa.u / sp);
    let found = null, iter = 0; const closed = new Set();
    while (open.size && iter++ < 1500000) {
      const n = open.pop(); if (closed.has(n)) continue; closed.add(n); const gn = g.get(n);
      if (n === goalA || n === goalB) { found = n; break; }
      for (const ei of N[n].e) {
        const e = E[ei]; if (e.dead || (!foot && !e.drive) || avoid?.has(ei)) continue;
        const fwd = e.a === n, m = fwd ? e.b : e.a;
        if (!foot && e.o && (e.o === 1) !== fwd) { if (!loose) continue; }   // one-way the other way
        const wrong = loose && e.o && (e.o === 1) !== fwd ? 4 : 1;     // against a one-way only if there's no other way
        const cost = gn + wrong * e.len / (foot ? 1.4 : (SPEED[e.cls] || 8)) + (foot ? 0 : turnCost(N, from, n, m, E));
        if (cost < (g.get(m) ?? 1e18)) { g.set(m, cost); from.set(m, [n, ei]); open.push(m, cost + Math.hypot(N[m].x - bx, N[m].z - bz) / vmax); }
      }
    }
    if (found == null) return loose || foot ? null : this.route(ax, az, bx, bz, { foot, avoid, loose: true });
    const nodes = [found], eds = [];
    for (let n = found; ;) { const [p, ei] = from.get(n); eds.push(ei); if (p === start) break; nodes.push(p); n = p; }
    nodes.reverse(); eds.reverse();
    const pts = [[sa.x, sa.z], ...nodes.map(n => [N[n].x, N[n].z]), [sb.x, sb.z]];
    let dist = 0; for (let i = 1; i < pts.length; i++) dist += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    return { pts, edges: eds, dist, time: g.get(found), start: sa, end: sb };
  }
  // make sure the tiles between two points are loaded (data only), then route
  async routeFar(ax, az, bx, bz, opts = {}) {
    const d = Math.hypot(bx - ax, bz - az), steps = Math.ceil(d / (this.tsize * 0.6)), want = new Set();
    for (let k = 0; k <= steps; k++) {
      const x = ax + (bx - ax) * k / steps, z = az + (bz - az) * k / steps, [tx, ty] = this.tof(x, z);
      const w = d > 12000 ? 1 : 1;
      for (let i = -w; i <= w; i++) for (let j = -w; j <= w; j++) want.add((tx + i) + ',' + (ty + j));
    }
    if (want.size > (opts.maxTiles || 160)) return null;
    await Promise.all([...want].map(s => { const [x, y] = s.split(',').map(Number); return this.load(x, y, false).catch(() => null); }));
    return this.route(ax, az, bx, bz, opts);
  }
  // turn a route into spoken-style steps: where you turn, which way, onto which road
  steps(R) {
    if (!R) return [];
    const E = this.edges, N = this.nodes, out = [];
    let run = 0;
    const nameOf = (e) => e.name || (e.ref ? e.ref : e.cls === 'service' ? 'the service road' : 'the road');
    for (let i = 0; i < R.edges.length; i++) {
      const e = E[R.edges[i]]; run += e.len;
      const nx = E[R.edges[i + 1]]; if (!nx) break;
      const p0 = R.pts[i], p1 = R.pts[i + 1], p2 = R.pts[i + 2];
      if (!p2) break;
      const a1 = Math.atan2(p1[0] - p0[0], p1[1] - p0[1]), a2 = Math.atan2(p2[0] - p1[0], p2[1] - p1[1]);
      let turn = a2 - a1; turn = ((turn + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      const named = (nx.name || nx.ref) !== (e.name || e.ref);
      const jn = N[e.a === nx.a || e.b === nx.a ? nx.a : nx.b];
      const branch = jn && jn.e.filter(k => !E[k].dead && E[k].drive).length > 2;
      if ((Math.abs(turn) > 0.7 && branch) || (named && Math.abs(turn) > 0.33 && branch) || (named && nx.ramp)) {
        const dir = Math.abs(turn) > 2.4 ? 'u' : turn < 0 ? 'right' : 'left', slight = Math.abs(turn) < 0.8, name = nameOf(nx);
        const last = out[out.length - 1];
        // the same road bending at a junction isn't a turn worth announcing
        if (slight && last && last.name === name && run < 400) { run = 0; continue; }
        if (slight && !named) { continue; }
        out.push({ x: p1[0], z: p1[1], dir, slight, name, ref: nx.ref || '', cls: nx.cls, i: i + 1 });
        run = 0;
      }
    }
    return out;
  }
}

function turnCost(N, from, n, m, E) {
  const f = from.get(n); if (!f || f[0] < 0) return 0;
  const p = N[f[0]], c = N[n], q = N[m];
  const a1 = Math.atan2(c.x - p.x, c.z - p.z), a2 = Math.atan2(q.x - c.x, q.z - c.z);
  let t = Math.abs(((a2 - a1 + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
  return t > 2.6 ? 30 : t > 0.7 ? 4 : 0;
}
export function segDist(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1, u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
  return Math.hypot(ax + dx * u - x, az + dz * u - z);
}
class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(k, v) { const K = this.k, V = this.v; let i = K.length; K.push(k); V.push(v); while (i > 0) { const p = (i - 1) >> 1; if (V[p] <= v) break; K[i] = K[p]; V[i] = V[p]; i = p; } K[i] = k; V[i] = v; }
  pop() {
    const K = this.k, V = this.v, top = K[0], lk = K.pop(), lv = V.pop(); const n = K.length;
    if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && V[c + 1] < V[c]) c++; if (V[c] >= lv) break; K[i] = K[c]; V[i] = V[c]; i = c; } K[i] = lk; V[i] = lv; }
    return top;
  }
}
export { toLatLon, PX, TILE, CLASS_RANK, DRIVE };
