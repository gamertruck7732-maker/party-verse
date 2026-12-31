// City Drive on the real map: London out to Reading, streamed from OpenStreetMap as you move.
// Real streets with their names and road markings, buildings at their real heights, parks, the Thames,
// street lamps, trees, red post boxes and bus stops, and the real charging points.
import * as THREE from 'three';
import { Level } from './kit.js';
import * as TX from './citytex.js';
import { map, gazetteer } from '../real/world.js';
import { signals, signalState, cams } from '../real/compat.js';
import { limitFor } from '../real/realmap.js';
import { buildCar, CARS } from '../vehicle.js';
import { TILE, tileOf, tileKey, tileX0, tileZ0, fromLatLon, BOUNDS } from '../real/geo.js';
export { map, gazetteer };

// the spot on the Mall, by Admiralty Arch, where new players start
export const START = (() => { const p = fromLatLon(51.50660, -0.12990); return { x: p.x, z: p.z, ry: Math.PI * 0.62 }; })();

let MATS = null;
function materials() {
  if (MATS) return MATS;
  const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, vertexColors: true, ...o });
  const fac = (t, o = {}) => std({ map: t.map, normalMap: t.normalMap, roughnessMap: t.roughnessMap, roughness: 1, ...o });
  const off = (m, f) => { m.polygonOffset = true; m.polygonOffsetFactor = f; m.polygonOffsetUnits = f * 2; return m; };
  const a = TX.asphalt(), pv = TX.paving(), gr = TX.grass(), wt = TX.water(), gv = TX.gravelRoof();
  MATS = {
    paving: off(std({ map: pv.map, normalMap: pv.normalMap, roughness: 0.95 }), 0),
    grass: off(std({ map: gr.map, normalMap: gr.normalMap, color: '#ffffff' }), -1),
    wood: off(std({ map: gr.map, color: '#6f9a58' }), -1.2),
    farm: off(std({ map: gr.map, color: '#c9cf8a' }), -0.8),
    sand: off(std({ color: '#d9c79a' }), -1),
    pitch: off(std({ map: gr.map, color: '#8fc46a' }), -1.4),
    rail: off(std({ map: gv.map, color: '#8d8478' }), -1),
    water: off(new THREE.MeshStandardMaterial({ color: '#4d6f86', roughness: 0.12, metalness: 0.35, normalMap: wt.normalMap, vertexColors: true }), -1),
    road: off(std({ map: a.map, normalMap: a.normalMap, roughnessMap: a.roughnessMap, roughness: 1 }), -3),
    paint: off(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }), -5),
    roof: std({ map: gv.map, roughness: 0.95 }),
    parapet: std({ map: pv.map, color: '#cfc6b4' }),
    shop: fac(TX.shopfront()),
    brickStock: fac(TX.brickStock()), brickRed: fac(TX.brickRed()), stucco: fac(TX.stucco()), stone: fac(TX.stone()),
    concrete: fac(TX.concrete()), glass: fac(TX.glassWall(), { metalness: 0.5, roughness: 0.25 }), modern: fac(TX.modernBand()),
  };
  return MATS;
}
// shared props
let PROPS = null;
function props() {
  if (PROPS) return PROPS;
  const M = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, ...o });
  PROPS = {
    trunk: [new THREE.CylinderGeometry(0.16, 0.24, 3.2, 6).translate(0, 1.6, 0), M('#5b4632')],
    crown: [new THREE.IcosahedronGeometry(2.6, 1).translate(0, 5, 0), M('#4f7d3b', { flatShading: true })],
    pole: [new THREE.CylinderGeometry(0.07, 0.1, 7.5, 6).translate(0, 3.75, 0), M('#2c3136', { metalness: 0.5 })],
    head: [new THREE.BoxGeometry(0.35, 0.18, 1.1).translate(0, 7.45, 0.45), M('#e8e6df', { emissive: '#ffe2a8', emissiveIntensity: 0.25 })],
    post: [new THREE.CylinderGeometry(0.3, 0.3, 1.5, 14).translate(0, 0.75, 0), M('#c8102e', { roughness: 0.4, metalness: 0.2 })],
    postTop: [new THREE.SphereGeometry(0.31, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 1.5, 0), M('#c8102e', { roughness: 0.4 })],
    shelter: [new THREE.BoxGeometry(3.2, 0.1, 1.4).translate(0, 2.5, 0), M('#2b2f36', { metalness: 0.4 })],
    shelterGlass: [new THREE.BoxGeometry(3.2, 2.3, 0.05).translate(0, 1.25, -0.65), new THREE.MeshStandardMaterial({ color: '#cfe0ea', transparent: true, opacity: 0.35, roughness: 0.05 })],
    flag: [new THREE.BoxGeometry(0.5, 0.5, 0.05).translate(0, 2.9, 0.7), M('#d6001c', { emissive: '#d6001c', emissiveIntensity: 0.3 })],
  };
  return PROPS;
}
const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpS = new THREE.Vector3(), tmpP = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
function instanced(parts, n, place) {
  const out = [];
  for (const [geo, mat] of parts) {
    const im = new THREE.InstancedMesh(geo, mat, n); im.castShadow = true; im.receiveShadow = false;
    for (let i = 0; i < n; i++) { place(i, tmpP, tmpQ, tmpS); tmpM.compose(tmpP, tmpQ, tmpS); im.setMatrixAt(i, tmpM); }
    im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); out.push(im);
  }
  return out;
}

export class CityDrive extends Level {
  constructor(scene, seed) {
    super(scene, seed);
    this.type = 'score'; this.drive = true; this.city = true; this.real = true; this.killY = -60;
    this.theme = ['#5d8fd0', '#c6d3e0', '#e7e1d6'];
    this.spots = []; this.pickR = 3.2;
    this.world = { boxes: [], movers: [], ramps: [], half: 1e7 };
    this.map = map;
    this.chunks = new Map();            // tile key -> { group, grid, tile }
    this.radius = 1100; this.home = null; this.extra = []; this.lmBoxes = [];
    this.traffic = []; this.peds = { list: [], meshes: [] }; this.coins = new Map();
    materials();
    // ground far below everything, so the edge of the loaded city never shows the void
    this.under = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), new THREE.MeshStandardMaterial({ color: '#a7a49c', roughness: 1 }));
    this.under.rotation.x = -Math.PI / 2; this.under.position.y = -0.08; this.add(this.under);
    this.focus = { x: START.x, z: START.z };
    this.player = { x: 0, z: 0, speed: 0, car: true };
    this.decor.push((t, dt) => { const w = MATS.water.normalMap; if (w) { w.offset.x = t * 0.012; w.offset.y = t * 0.008; } this.drawTraffic(); });
    this.movers.push((t, dt) => this.stepTraffic(dt || 0.016));
    this.trafficFrac = 1; this.sigT = 0;
    this.loading = 0; this.asked = new Set();
  }
  setHome(h) { this.home = h; }
  // load tiles around (x, z) and drop far ones; builds at most `budget` arrived tiles per call
  stream(x, z, budget = 1) {
    this.focus.x = x; this.focus.z = z; this.under.position.x = x; this.under.position.z = z;
    const R = this.radius, f2 = this.focus2, [a, b] = tileOf(x - R, z - R), [c, d] = tileOf(x + R, z + R);
    const want = [];
    for (let tx = a; tx <= c; tx++) for (let ty = b; ty <= d; ty++) want.push([tx, ty, x, z]);
    if (f2) { const [p, q] = tileOf(f2.x, f2.z); want.push([p, q, f2.x, f2.z]); }
    let built = 0, waiting = 0;
    for (const [tx, ty, fx, fz] of want) {
      const k = tileKey(tx, ty); if (this.chunks.has(k)) continue;
      const t = map.tiles.get(k);
      if (t?.M) { if (built < budget) { this.build(t); built++; } else waiting++; continue; }
      waiting++;
      if (!this.asked.has(k)) {
        const cx = tileX0(tx) + TILE / 2, cz = tileZ0(ty) + TILE / 2;
        if (Math.hypot(cx - fx, cz - fz) > R + TILE) continue;
        this.asked.add(k);
        map.load(tx, ty, true).catch(() => { this.failed = (this.failed || 0) + 1; }).finally(() => this.asked.delete(k));
      }
    }
    // drop tiles that are far away now
    for (const [k, ch] of this.chunks) {
      const cx = ch.x0 + TILE / 2, cz = ch.z0 + TILE / 2;
      const far = Math.hypot(cx - x, cz - z) > R + TILE * 1.4 && (!f2 || Math.hypot(cx - f2.x, cz - f2.z) > TILE * 1.4);
      if (far) this.drop(k);
    }
    // forget map data far behind you (a drive to Reading would otherwise keep every street in memory)
    if (map.tiles.size > 28 && (!this.pruneAt || performance.now() - this.pruneAt > 8000)) { this.pruneAt = performance.now(); const keep = [{ x, z }]; if (f2) keep.push(f2); if (this.home) keep.push(this.home); map.prune(keep, 4500); }
    // what to draw: nothing past the haze, simpler trees further out (checked a few times a second)
    if (!this.lodAt || performance.now() - this.lodAt > 300) { this.lodAt = performance.now(); this.lod(x, z); }
    // collision boxes near the player
    if (!this.boxesAt || Math.hypot(this.boxesAt.x - x, this.boxesAt.z - z) > 12) {
      const near = [], r = 70;
      for (const ch of this.chunks.values()) {
        if (x < ch.x0 - r || x > ch.x0 + TILE + r || z < ch.z0 - r || z > ch.z0 + TILE + r) continue;
        const g0 = Math.floor((x - r - ch.x0) / 64), g1 = Math.floor((x + r - ch.x0) / 64), h0 = Math.floor((z - r - ch.z0) / 64), h1 = Math.floor((z + r - ch.z0) / 64);
        for (let i = g0; i <= g1; i++) for (let j = h0; j <= h1; j++) for (const bx of ch.grid.get(i + ',' + j) || []) near.push(bx);
      }
      if (this.extra) near.push(...this.extra);
      this.world.boxes = near; this.boxesAt = { x, z };
    }
    this.loading = waiting;
    return waiting;
  }
  lod(x, z) {
    const fog = this.scene?.fog, far = (fog ? fog.far : 900) + 80, cam = this.camAt || { x, z };
    for (const ch of this.chunks.values()) {
      for (const q of ch.quarters) q.visible = Math.max(0, Math.hypot(q.userData.cx - x, q.userData.cz - z) - TILE * 0.36) < far;
      for (const cell of ch.treeCells) {
        const d = Math.max(0, Math.hypot(cell.userData.cx - x, cell.userData.cz - z) - TILE * 0.18), tr = cell.userData.trees;
        cell.visible = d < Math.min(far, 700);
        const near = d < 140; tr.trunk.visible = near; tr.crown.visible = near; tr.lo.visible = !near;
      }
      // lamps, post boxes and the rest of the street furniture only nearby
      const dt = Math.max(0, Math.hypot(ch.cx - x, ch.cz - z) - TILE * 0.72);
      for (const o of ch.group.children) if (o.isInstancedMesh) o.visible = dt < 380;
    }
  }
  build(t) {
    const M = t.M, T = t.T, P = props();
    const group = new THREE.Group(); group.position.set(T.x0, 0, T.z0);
    const treeCells = [];
    const quarters = [0, 1, 2, 3].map(q => { const g = new THREE.Group(); g.userData.cx = T.x0 + (q & 1 ? 0.75 : 0.25) * TILE; g.userData.cz = T.z0 + (q & 2 ? 0.75 : 0.25) * TILE; group.add(g); return g; });
    for (const [key, b] of Object.entries(M.buckets)) {
      const [k, qs] = key.split('@'), parent = qs != null ? quarters[+qs] : group;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(b.p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(b.n, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(b.u, 2)); g.setAttribute('color', new THREE.BufferAttribute(b.c, 3));
      g.setIndex(new THREE.BufferAttribute(b.i, 1)); g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, MATS[k] || MATS.paving);
      const solid = !/paving|grass|wood|farm|sand|pitch|rail|water|road|paint/.test(k);
      mesh.castShadow = solid; mesh.receiveShadow = true;
      if (!solid) mesh.renderOrder = -1;
      parent.add(mesh);
    }
    // trees, lamps, post boxes and bus stops
    const tr = M.trees, nT = tr.length / 3;
    PROPS.crownLo ||= [new THREE.IcosahedronGeometry(2.6, 0).translate(0, 5, 0), PROPS.crown[1]];
    if (nT) {
      // trees in a 4 x 4 grid per tile (about 380 m squares), so only the ones close to you get full detail
      const byC = Array.from({ length: 16 }, () => []), G4 = TILE / 4;
      for (let i = 0; i < nT; i++) byC[Math.min(3, Math.floor(tr[3 * i] / G4)) + 4 * Math.min(3, Math.floor(tr[3 * i + 1] / G4))].push(i);
      byC.forEach((list, c) => {
        if (!list.length) return;
        const place = (j, p, qq, s) => { const i = list[j], sc = tr[3 * i + 2]; p.set(tr[3 * i], 0, tr[3 * i + 1]); qq.setFromAxisAngle(UP, i * 2.39); s.setScalar(sc); };
        const [trunk, crown] = instanced([P.trunk, P.crown], list.length, place), [lo] = instanced([PROPS.crownLo], list.length, place);
        lo.castShadow = false; lo.visible = false;
        const cell = new THREE.Group(); cell.add(trunk, crown, lo);
        cell.userData = { cx: T.x0 + ((c % 4) + 0.5) * G4, cz: T.z0 + (Math.floor(c / 4) + 0.5) * G4, trees: { trunk, crown, lo } };
        group.add(cell); treeCells.push(cell);
      });
    }
    const lp = M.lamps, nL = lp.length / 3;
    if (nL) for (const im of instanced([P.pole, P.head], nL, (i, p, q, s) => { p.set(lp[3 * i], 0, lp[3 * i + 1]); q.setFromAxisAngle(UP, lp[3 * i + 2]); s.setScalar(1); })) group.add(im);
    const pb = M.postboxes, nP = pb.length / 2;
    if (nP) for (const im of instanced([P.post, P.postTop], nP, (i, p, q, s) => { p.set(pb[2 * i], 0, pb[2 * i + 1]); q.identity(); s.setScalar(1); })) group.add(im);
    const sh = M.shelters, nS = sh.length / 2;
    if (nS) {
      // face each shelter away from the nearest road
      const rot = [];
      for (let i = 0; i < nS; i++) { const r = map.roadNear(T.x0 + sh[2 * i], T.z0 + sh[2 * i + 1], 25, true); rot.push(r ? Math.atan2(r.x - (T.x0 + sh[2 * i]), r.z - (T.z0 + sh[2 * i + 1])) : 0); }
      for (const im of instanced([P.shelter, P.shelterGlass, P.flag], nS, (i, p, q, s) => { p.set(sh[2 * i], 0, sh[2 * i + 1]); q.setFromAxisAngle(UP, rot[i] + Math.PI); s.setScalar(1); })) group.add(im);
    }
    // collision boxes in a grid for quick lookups (world coordinates)
    const grid = new Map(), bx = M.boxes;
    const addBox = (b) => { const k = Math.floor((b.x - T.x0) / 64) + ',' + Math.floor((b.z - T.z0) / 64); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(b); };
    for (let i = 0; i < bx.length; i += 6) addBox({ x: T.x0 + bx[i], z: T.z0 + bx[i + 1], hx: bx[i + 2], hz: bx[i + 3], ry: bx[i + 4], top: bx[i + 5] >= 99 ? null : bx[i + 5] });
    for (let i = 0; i < nP; i++) addBox({ x: T.x0 + pb[2 * i], z: T.z0 + pb[2 * i + 1], hx: 0.32, hz: 0.32, ry: 0, top: 1.6 });
    for (let i = 0; i < nL; i++) addBox({ x: T.x0 + lp[3 * i], z: T.z0 + lp[3 * i + 1], hx: 0.12, hz: 0.12, ry: 0, top: null });
    this.addSignals(t, group, addBox);
    this.add(group);
    this.chunks.set(t.key, { group, quarters, treeCells, grid, x0: T.x0, z0: T.z0, cx: T.x0 + TILE / 2, cz: T.z0 + TILE / 2, boxes: [].concat(...grid.values()), tile: t });
    this.boxesAt = null;
  }
  // traffic lights at real junctions (one pole per road into it, on the left), and yellow speed cameras
  addSignals(t, group, addBox) {
    const T = t.T, inTile = (x, z) => x >= T.x0 && x < T.x0 + TILE && z >= T.z0 && z < T.z0 + TILE;
    const arms = [];
    for (const s of signals().list) {
      if (!inTile(s.x, s.z)) continue;
      for (const a of s.arms) {
        const ax = Math.sin(a.a), az = Math.cos(a.a), dx = -ax, dz = -az;          // traffic on this arm drives towards the junction along (dx, dz)
        const back = Math.max(6, ...s.arms.map(o => o.w / 2)) + 1.5;
        // on the kerb at the left of the arm; step out further if that's still on a road (wide or dual roads), else leave it out
        let x = 0, z = 0, ok = false;
        for (let side = a.w / 2 + 0.8; side < a.w / 2 + 9 && !ok; side += 1) { x = s.x + ax * back + dz * side; z = s.z + az * back - dx * side; ok = !map.onRoad(x, z, 0.3); }
        if (ok) arms.push({ s, x, z, dx, dz, ry: Math.atan2(ax, az) });
      }
    }
    if (arms.length) {
      const P = props(), n = arms.length;
      PROPS.sigPole ||= [new THREE.CylinderGeometry(0.08, 0.1, 3.2, 6).translate(0, 1.6, 0), new THREE.MeshStandardMaterial({ color: '#23272b', metalness: 0.4, roughness: 0.6 })];
      PROPS.sigBox ||= [new THREE.BoxGeometry(0.34, 1.0, 0.24).translate(0, 3.25, 0.05), new THREE.MeshStandardMaterial({ color: '#17191c', roughness: 0.5 })];
      PROPS.lamp ||= new THREE.SphereGeometry(0.1, 8, 6);
      for (const im of instanced([PROPS.sigPole, PROPS.sigBox], n, (i, p, q, sc) => { p.set(arms[i].x - T.x0, 0, arms[i].z - T.z0); q.setFromAxisAngle(UP, arms[i].ry); sc.setScalar(1); })) group.add(im);
      const lamps = [];
      for (const [k, y] of [['r', 3.58], ['a', 3.25], ['g', 2.92]]) {
        const im = new THREE.InstancedMesh(PROPS.lamp, new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }), n);
        for (let i = 0; i < n; i++) { const A = arms[i]; tmpP.set(A.x - T.x0 + Math.sin(A.ry) * 0.18, y, A.z - T.z0 + Math.cos(A.ry) * 0.18); tmpQ.identity(); tmpS.setScalar(1); tmpM.compose(tmpP, tmpQ, tmpS); im.setMatrixAt(i, tmpM); im.setColorAt(i, new THREE.Color('#222')); }
        im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); group.add(im); lamps.push([k, im]);
      }
      for (const A of arms) addBox({ x: A.x, z: A.z, hx: 0.12, hz: 0.12, ry: 0, top: null });
      t.sig = { arms, lamps };
    }
    const cs = cams().filter(c => inTile(c.px, c.pz) && !map.onRoad(c.px, c.pz, 0.3));
    if (cs.length) {
      PROPS.camPole ||= [new THREE.CylinderGeometry(0.09, 0.11, 3, 6).translate(0, 1.5, 0), new THREE.MeshStandardMaterial({ color: '#4a4f55', metalness: 0.4 })];
      PROPS.camBox ||= [new THREE.BoxGeometry(0.5, 0.55, 0.8).translate(0, 3.2, 0), new THREE.MeshStandardMaterial({ color: '#f4c20d', roughness: 0.5 })];
      for (const im of instanced([PROPS.camPole, PROPS.camBox], cs.length, (i, p, q, sc) => { p.set(cs[i].px - T.x0, 0, cs[i].pz - T.z0); q.setFromAxisAngle(UP, Math.atan2(-cs[i].dx, -cs[i].dz)); sc.setScalar(1); })) group.add(im);
      for (const c of cs) addBox({ x: c.px, z: c.pz, hx: 0.15, hz: 0.15, ry: 0, top: null });
    }
  }
  // light up red, amber or green on every set of lights near the player, four times a second
  stepSignals() {
    const ON = { r: new THREE.Color('#ff2a1a'), a: new THREE.Color('#ffb000'), g: new THREE.Color('#25e06b') }, OFF = new THREE.Color('#2a2a2a');
    for (const ch of this.chunks.values()) {
      const sg = ch.tile.sig; if (!sg || Math.hypot(ch.cx - this.focus.x, ch.cz - this.focus.z) > TILE * 1.2) continue;
      sg.arms.forEach((A, i) => { const st = signalState(A.s, A.dx, A.dz); for (const [k, im] of sg.lamps) im.setColorAt(i, k === st ? ON[k] : OFF); });
      for (const [, im] of sg.lamps) im.instanceColor.needsUpdate = true;
    }
  }
  // ---------- traffic: cars and red buses that follow the real roads, keep left and stop at red lights ----------
  stepTraffic(dt) {
    this.sigT -= dt; if (this.sigT <= 0) { this.sigT = 0.25; this.stepSignals(); }
    const want = Math.round(34 * (this.trafficFrac ?? 1)), P = this.player, E = map.edges, N = map.nodes;
    if (!this.chunks.size || !E.length) return;
    while (this.traffic.length < want) this.traffic.push({ active: false, kind: 'car', x: 0, z: 0, ry: 0, speed: 0 });
    for (const v of this.traffic) {
      if (!v.active || !E[v.e] || E[v.e].dead || Math.hypot(v.x - P.x, v.z - P.z) > 650) { this.spawnCar(v); continue; }
      const e = E[v.e], A = N[v.fwd ? e.a : e.b], B = N[v.fwd ? e.b : e.a];
      // how fast: the limit, a car in front, the player, a red light at the end of this stretch
      let target = limitFor(e.cls, v.x, v.z, e.ramp) / 2.237 * (v.kind === 'bus' ? 0.8 : 0.92);
      const left = e.len - v.t, fx = Math.sin(v.ry), fz = Math.cos(v.ry);
      for (const o of this.traffic) if (o !== v && o.active) { const rx = o.x - v.x, rz = o.z - v.z, ahead = rx * fx + rz * fz; if (ahead > 0 && ahead < 16 && Math.abs(rx * fz - rz * fx) < 2.2) target = Math.min(target, Math.max(0, (ahead - 6.5) * 0.8)); }
      { const rx = P.x - v.x, rz = P.z - v.z, ahead = rx * fx + rz * fz; if (ahead > 0 && ahead < 18 && Math.abs(rx * fz - rz * fx) < 2.4) target = Math.min(target, Math.max(0, (ahead - 7) * 0.7)); }
      const sig = v.sig; if (sig && left < 30) { const st = signalState(sig, B.x - A.x, B.z - A.z); if (st === 'r' || st === 'a' && left > 12) target = Math.min(target, Math.max(0, (left - 9) * 0.6)); }
      if (left < 12 && v.turn) target = Math.min(target, 7);
      v.speed += Math.max(-7 * dt, Math.min(2.8 * dt, target - v.speed));
      v.t += v.speed * dt;
      // next stretch of road at the end of this one
      while (v.t >= E[v.e].len) {
        const cur = E[v.e], at = v.fwd ? cur.b : cur.a; v.t -= cur.len;
        const opts = N[at].e.filter(k => k !== v.e && !E[k].dead && E[k].drive && E[k].cls !== 'service' && !(E[k].o && (E[k].o === 1) !== (E[k].a === at)));
        if (!opts.length) { v.active = false; break; }
        // mostly carry straight on, sometimes turn
        const ax = N[at].x - N[v.fwd ? cur.a : cur.b].x, az = N[at].z - N[v.fwd ? cur.a : cur.b].z;
        const score = (k) => { const e2 = E[k], o = N[e2.a === at ? e2.b : e2.a], bx = o.x - N[at].x, bz = o.z - N[at].z; return (ax * bx + az * bz) / (Math.hypot(ax, az) * Math.hypot(bx, bz) || 1) + Math.random() * 0.9; };
        const nx = opts.reduce((a, b) => score(a) > score(b) ? a : b);
        v.e = nx; v.fwd = E[nx].a === at;
        const far = v.fwd ? E[nx].b : E[nx].a; v.sig = this.sigAt(far); v.turn = false;
      }
      if (!v.active) continue;
      const e2 = E[v.e], A2 = N[v.fwd ? e2.a : e2.b], B2 = N[v.fwd ? e2.b : e2.a], L = e2.len || 1, dx = (B2.x - A2.x) / L, dz = (B2.z - A2.z) / L;
      const lane = e2.o ? 0 : Math.min(1.9, e2.road.w / 4);
      const nx2 = A2.x + dx * v.t + dz * lane, nz2 = A2.z + dz * v.t - dx * lane;
      let a = Math.atan2(dx, dz) - v.ry; a = ((a % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI; v.ry += a * Math.min(1, dt * 7);
      v.x = nx2; v.z = nz2;
    }
    // other cars push you, and you can't drive through them
    this.world.movers = this.traffic.filter(v => v.active && Math.hypot(v.x - P.x, v.z - P.z) < 60).map(v => ({ x: v.x, z: v.z, hx: v.kind === 'bus' ? 1.3 : 1, hz: v.kind === 'bus' ? 5.4 : 2.3, ry: v.ry, top: v.kind === 'bus' ? 4.3 : 1.6 }));
  }
  sigAt(node) { const n = map.nodes[node]; if (!n) return null; const s = signals(); for (const q of s.grid.get(Math.floor(n.x / 64) + ',' + Math.floor(n.z / 64)) || []) if (Math.hypot(q.x - n.x, q.z - n.z) < 18) return q; return null; }
  spawnCar(v) {
    const P = this.player, E = map.edges, N = map.nodes;
    v.active = false;
    for (let tries = 0; tries < 40; tries++) {
      const t = [...this.chunks.values()][Math.floor(Math.random() * this.chunks.size)]?.tile; if (!t?.edges?.length) return;
      const ei = t.edges[Math.floor(Math.random() * t.edges.length)], e = E[ei];
      if (!e || e.dead || !e.drive || e.cls === 'service' || e.len < 12 || (e.cls === 'minor' && Math.random() < 0.6)) continue;
      const A = N[e.a], d = Math.hypot(A.x - P.x, A.z - P.z); if (d < 110 || d > 480) continue;
      v.e = ei; v.fwd = e.o ? e.o === 1 : Math.random() < 0.5; v.t = Math.random() * e.len * 0.5; v.speed = 6;
      v.kind = (e.cls === 'primary' || e.cls === 'trunk' || e.cls === 'secondary') && Math.random() < 0.18 ? 'bus' : 'car';
      const far = v.fwd ? e.b : e.a; v.sig = this.sigAt(far);
      const B = N[v.fwd ? e.b : e.a], S = N[v.fwd ? e.a : e.b]; v.ry = Math.atan2(B.x - S.x, B.z - S.z); v.x = S.x; v.z = S.z;
      if (!v.mesh || v.mesh.userData.kind !== v.kind) {
        if (v.mesh) v.mesh.removeFromParent();
        v.mesh = v.kind === 'bus' ? busMesh() : buildCar(Math.floor(Math.random() * Math.min(4, CARS.length)), ['#e8eaed', '#1d1f24', '#9aa0a6', '#2a62c9', '#b3261e', '#3c4043', '#d7d2c4'][Math.floor(Math.random() * 7)]);
        v.mesh.userData.kind = v.kind; v.mesh.traverse(o => { if (o.isMesh) o.castShadow = true; }); this.add(v.mesh);
      }
      v.active = true; return;
    }
  }
  drawTraffic() { for (const v of this.traffic) if (v.mesh) { v.mesh.visible = v.active; if (v.active) { v.mesh.position.set(v.x, 0, v.z); v.mesh.rotation.y = v.ry; } } }
  drop(k) {
    const ch = this.chunks.get(k); if (!ch) return;
    ch.group.removeFromParent(); ch.group.traverse(o => { if (o.isMesh && !o.isInstancedMesh) o.geometry.dispose(); if (o.isInstancedMesh) o.dispose(); });
    this.chunks.delete(k); this.boxesAt = null;
  }
  dispose() { for (const k of [...this.chunks.keys()]) this.drop(k); super.dispose(); }
  inHub() { return false; }
  // the charging point you're parked at, if any: real Tesla Superchargers charge fast, other public chargers slower
  chargerAt(x, z) {
    const now = performance.now(), cache = this.chCache;
    if (cache && now - cache.t < 500 && Math.hypot(cache.x - x, cache.z - z) < 3) return cache.v;
    const v = this.findCharger(x, z); this.chCache = { t: now, x, z, v };
    return v;
  }
  findCharger(x, z) {
    // near the charging point, or parked in its bay just off the road
    let c = map.poisNear(x, z, 16, p => p.s === 'charging_station')[0];
    if (!c) for (const p of map.poisNear(x, z, 60, p => p.s === 'charging_station')) { const r = map.roadNear(p.x, p.z, 80, true); if (!r) continue; const dx = p.x - r.x, dz = p.z - r.z, d = Math.hypot(dx, dz) || 1, o = Math.min(d, r.w / 2 + 2.6); if (Math.hypot(r.x + dx / d * o - x, r.z + dz / d * o - z) < 6) { c = p; break; } }
    if (!c) return null;
    return { id: Math.round(c.x) + ':' + Math.round(c.z), super: /supercharger|tesla/i.test(c.n || ''), name: c.n || 'Charging point' };
  }
  addCoin() {} removeCoin() { return null; }
  spawn(i) { const a = START, k = i % 4; return { x: a.x + Math.sin(a.ry) * k * 9, y: 0, z: a.z + Math.cos(a.ry) * k * 9, ry: a.ry }; }
  respawnPoint(body) { return { x: body.pos.x, y: 0, z: body.pos.z, ry: body.ry }; }
  isFinished() { return false; }
  // bots drive to random places nearby along real roads
  botThink(bot, t) {
    const c = bot.car, m = bot.mem; if (!c) return { throttle: 0, steer: 0 };
    if (!m.path || !m.path.length || t > (m.until || 0)) {
      const a = Math.random() * Math.PI * 2, R = map.route(c.x, c.z, c.x + Math.cos(a) * 500, c.z + Math.sin(a) * 500);
      m.path = R ? R.pts.slice() : null; m.until = t + 60;
      if (!m.path) return { throttle: 0.3, steer: 0.2 };
    }
    while (m.path.length > 1 && Math.hypot(m.path[0][0] - c.x, m.path[0][1] - c.z) < 7) m.path.shift();
    const [tx, tz] = m.path[0];
    let d = Math.atan2(tx - c.x, tz - c.z) - c.ry; d = ((d % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
    m.stuck = c.speed < 1.5 ? (m.stuck || 0) + 0.08 : 0;
    if (m.stuck > 1.2) { m.rev = t + 0.9; m.stuck = 0; m.path = null; }
    if (m.rev && t < m.rev) return { throttle: -1, steer: d > 0 ? 1 : -1 };
    return { throttle: Math.abs(d) > 0.6 && c.speed > 8 ? -0.3 : 0.55, steer: Math.max(-1, Math.min(1, -d * 2.2)), brake: Math.abs(d) > 1.2 && c.speed > 8 };
  }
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
export { BOUNDS };
