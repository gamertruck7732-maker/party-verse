// The real map, answering the questions the rest of City Drive asks: where am I, what's near,
// where do I live, where's the nearest café or Supercharger, how do I get there, which Tube line.
// Same function names the made-up city used, so the game's systems carry on working.
import { map, gazetteer } from './world.js';
import { JOBS, SHOP_ITEMS, OFFICE_TASKS, TUBE_LINES, TUBE_SEQ, strHash, rng } from '../levels/citylayout.js';
import { limitFor } from './realmap.js';
import { pointInPoly } from './tilemesh.js';
import { TILE, tileOf, tileKey, toLatLon } from './geo.js';

export { JOBS, SHOP_ITEMS, OFFICE_TASKS, TUBE_LINES, TUBE_SEQ, map };
export const HALF = 1e7, LANE = 1.8;
let G = { places: [], stations: [], landmarks: [], homes: [], areas: [] };
export const ready = gazetteer.then(g => { G = g; build(); return g; });

// ---------- homes ----------
export let HOME_AREAS = [];
const KIND = { houses: 'houses', mixed: 'mixed', shops: 'shops', towers: 'towers' };
function homePlace(h) { return h && { ...h, kind: 'house', side: null }; }
export function homeOf(code, move = 0) {
  const list = G.homes.filter(h => G.areas.find(a => a.name === h.district)?.kind !== 'towers' && Math.hypot(h.x, h.z) < 16000);
  if (!list.length) return null;
  const R = rng(strHash(String(code || 'guest')) + move * 7919);
  return homePlace(list[Math.floor(R() * list.length)]);
}
export function homeIn(code, district, move = 0) {
  const list = G.homes.filter(h => h.district === district);
  if (!list.length) return homeOf(code, move);
  const R = rng(strHash(String(code || 'guest') + '|' + district) + move * 131);
  return homePlace(list[Math.floor(R() * list.length)]);
}

// ---------- kerbs: where to stop the car for a place, in the left lane outside it ----------
export function kerbOf(p) {
  if (!p) return { x: 0, z: 0 };
  if (p.kx != null) return { x: p.kx, z: p.kz, ry: p.kry };
  const r = map.snap(p.x, p.z, false);
  if (!r) return { x: p.x, z: p.z };
  const ox = p.x - r.x, oz = p.z - r.z, ol = Math.hypot(ox, oz) || 1, inLane = Math.min(r.w / 2 - 1.6, 2.2);
  const left = ox * r.dz - oz * r.dx > 0;
  const k = { x: r.x + ox / ol * inLane, z: r.z + oz / ol * inLane, ry: left ? Math.atan2(r.dx, r.dz) : Math.atan2(-r.dx, -r.dz) };
  if (Math.hypot(k.x - p.x, k.z - p.z) < 80) { p.kx = k.x; p.kz = k.z; p.kry = k.ry; }
  return k;
}
export const overWater = () => false;

// ---------- places: real shops, cafés, pubs and the rest, from the map ----------
const SHOP = [
  [/^cafe$|coffee/, 'cafe', '☕', 'Café'], [/^bakery$|pastry/, 'bakery', '🥐', 'Bakery'],
  [/supermarket|convenience|grocery|greengrocer|marketplace|deli/, 'supermarket', '🛒', 'Supermarket'],
  [/^ice_cream$/, 'icecream', '🍦', 'Ice cream'], [/cinema/, 'cinema', '🎬', 'Cinema'], [/fitness|sports_centre|gym/, 'gym', '🏋️', 'Gym'],
  [/amusement_arcade/, 'arcade', '🕹️', 'Arcade'], [/^toys$/, 'toys', '🧸', 'Toy shop'], [/^books$|^library$/, 'books', '📚', 'Bookshop'],
  [/^car$/, 'cardealer', '🚗', 'Car showroom'],
  [/clothes|clothing|shoes|bag|fashion|boutique/, 'clothes', '👕', 'Clothes shop'],
];
const LABEL = { pub: 'Pub', bar: 'Bar', restaurant: 'Restaurant', fast_food: 'Takeaway', cafe: 'Café', biergarten: 'Beer garden', nightclub: 'Club' };
export function shopOf(p) {
  if (!p.n) return null;
  const s = p.s || '', c = p.c || '';
  if (c === 'beer' || c === 'bar' || s === 'pub' || s === 'bar') return { cat: 'pub', icon: s === 'pub' || c === 'beer' ? '🍺' : '🍸', label: LABEL[s] || 'Pub', look: 'pub' };
  if (c === 'restaurant') return /pizza/i.test(p.n) ? { cat: 'pizza', icon: '🍕', label: 'Pizza restaurant' } : { cat: 'restaurant', icon: '🍽️', label: 'Restaurant', look: 'food' };
  if (c === 'fast_food' || s === 'fast_food') { if (/pizza|domino|papa john/i.test(p.n)) return { cat: 'pizza', icon: '🍕', label: 'Pizza' }; if (/fish|chip|cod|plaice|frier|fryer/i.test(p.n)) return { cat: 'chippy', icon: '🐟', label: 'Fish & chips' }; return { cat: 'chippy', icon: '🍔', label: 'Takeaway', look: 'food' }; }
  for (const [re, cat, icon, label] of SHOP) if (re.test(s) || re.test(c)) return { cat, icon, label };
  if (c === 'shop' || c === 'clothing_store' || c === 'grocery') return { cat: 'clothes', icon: '🛍️', label: (s || 'shop').replace(/_/g, ' ').replace(/^./, m => m.toUpperCase()) };
  return null;
}
const placeCache = new Map();
function poiPlace(p) {
  const id = 'p' + Math.round(p.x) + '_' + Math.round(p.z);
  if (placeCache.has(id)) return placeCache.get(id);
  let out = null;
  if (p.s === 'charging_station') {
    const sup = /supercharger|tesla/i.test(p.n || '');
    out = { id, kind: 'charger', cat: 'supercharger', icon: '⚡', name: sup ? (p.n || 'Supercharger') : `${p.n || 'Public'} charger`, label: sup ? 'Tesla Supercharger' : 'Charging point', x: p.x, z: p.z, super: sup };
  } else if (p.c === 'park' && p.n) out = { id, kind: 'park', cat: 'park', icon: '🌳', name: p.n, label: 'Park', x: p.x, z: p.z };
  else if (p.c === 'attraction' && p.n) out = { id, kind: 'landmark', cat: 'landmark', icon: '📸', name: p.n, label: 'Sight', x: p.x, z: p.z, lm: id };
  else if (p.c === 'post' && p.s === 'post_office') out = { id, kind: 'landmark', cat: 'post', icon: '✉️', name: p.n || 'Post Office', label: 'Post office', x: p.x, z: p.z };
  else if (p.s === 'bus_station') out = { id, kind: 'landmark', cat: 'bus', icon: '🚌', name: p.n || 'Bus station', label: 'Bus station', x: p.x, z: p.z };
  else if (p.s === 'taxi') out = { id, kind: 'landmark', cat: 'taxi', icon: '🚕', name: p.n || 'Taxi rank', label: 'Taxi rank', x: p.x, z: p.z };
  else if (p.s === 'parcel_locker' || p.c === 'post' && p.s === 'post_depot' || /depot|sorting office|delivery office/i.test(p.n || '')) out = { id, kind: 'landmark', cat: 'depot', icon: '📦', name: p.n || 'Parcel depot', label: 'Parcel depot', x: p.x, z: p.z };
  else if (/job ?centre/i.test(p.n || '')) out = { id, kind: 'landmark', cat: 'jobcentre', icon: '💼', name: p.n, label: 'Job Centre', x: p.x, z: p.z };
  else { const s = shopOf(p); if (s) out = { id, kind: 'shop', ...s, name: p.n, x: p.x, z: p.z }; }
  if (out) {
    const L = locate(out.x, out.z), n = map.numberNear(out.x, out.z, 25);
    out.street = L.street; out.district = L.district; out.address = (n ? n.n + ' ' : '') + (L.street || L.district);
    const r = map.roadNear(out.x, out.z, 60, true);
    out.ry = r ? Math.atan2(r.x - out.x, r.z - out.z) : 0; out.side = 0;
    placeCache.set(id, out);
  }
  return out;
}
// the game's "where" categories for jobs, plus everything else
export function placesNear(x, z, cat = null, want = 8, maxR = 40) {
  const R = Math.max(250, Math.min(8000, maxR * 120));
  const out = [];
  for (const p of map.poisNear(x, z, R)) {
    const pl = poiPlace(p); if (!pl) continue;
    if (cat && pl.cat !== cat) continue;
    out.push({ ...pl, dist: p.d });
    if (out.length > want * 6) break;
  }
  if (!cat || cat === 'landmark') for (const l of LANDMARK_PLACES) { const d = Math.hypot(l.x - x, l.z - z); if (d < R) out.push({ ...l, dist: d }); }
  if (!cat || cat === 'tube') for (const t of TUBE_PLACES) { const d = Math.hypot(t.x - x, t.z - z); if (d < R) out.push({ ...t, dist: d }); }
  return out.sort((a, b) => a.dist - b.dist).slice(0, want);
}
export let LANDMARK_PLACES = [], PARK_PLACES = [], TUBE = [], TUBE_BY_ID = {}, TUBE_PLACES = [], DISTRICTS = [];

// ---------- the Underground: real stations on the real lines ----------
const ST = [['westminster', 'Westminster'], ['waterloo', 'Waterloo'], ['londonbridge', 'London Bridge'], ['bank', 'Bank'], ['towerhill', 'Tower Hill'], ['oxfordcircus', 'Oxford Circus'], ['piccadilly', 'Piccadilly Circus'], ['leicester', 'Leicester Square'], ['bondst', 'Bond Street'], ['marblearch', 'Marble Arch'], ['nottinghill', 'Notting Hill Gate'], ['southken', 'South Kensington'], ['victoria', 'Victoria'], ['kingscross', "King's Cross St. Pancras"], ['euston', 'Euston'], ['camden', 'Camden Town'], ['kentish', 'Kentish Town'], ['hampstead', 'Hampstead'], ['angel', 'Angel'], ['highbury', 'Highbury & Islington'], ['liverpoolst', 'Liverpool Street'], ['bethnal', 'Bethnal Green'], ['stratford', 'Stratford'], ['bowroad', 'Bow Road'], ['canarywharf', 'Canary Wharf'], ['northgreenwich', 'North Greenwich'], ['bermondsey', 'Bermondsey'], ['elephant', 'Elephant & Castle'], ['stockwell', 'Stockwell'], ['brixton', 'Brixton'], ['clapham', 'Clapham Common'], ['battersea', 'Battersea Power Station'], ['sloane', 'Sloane Square'], ['fulham', 'Fulham Broadway'], ['paddington', 'Paddington'], ['bakerst', 'Baker Street']];
const norm = (s) => s.toLowerCase().replace(/[’']/g, '').replace(/\bst\.?\b/g, 'st').replace(/&/g, 'and').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();

function build() {
  LANDMARK_PLACES = G.landmarks.map(l => ({ id: 'L' + norm(l.n).replace(/ /g, ''), kind: 'landmark', cat: 'landmark', icon: l.icon, name: l.n, label: 'Landmark', x: l.x, z: l.z, lm: norm(l.n).replace(/ /g, ''), address: '', district: '' }));
  PARK_PLACES = LANDMARK_PLACES.filter(l => /park|garden|common|heath/i.test(l.name)).map(l => ({ ...l, kind: 'park', cat: 'park', icon: '🌳', label: 'Park' }));
  const subs = G.stations.filter(s => s.s === 'subway');
  TUBE = ST.map(([id, name]) => {
    const n = norm(name), s = subs.find(q => norm(q.n) === n) || subs.find(q => norm(q.n).startsWith(n)) || G.stations.find(q => norm(q.n).includes(n));
    if (!s) return null;
    return { id, name, x: s.x, z: s.z, lines: Object.keys(TUBE_SEQ).filter(l => TUBE_SEQ[l].some(seq => seq.includes(id))) };
  }).filter(Boolean);
  TUBE_BY_ID = Object.fromEntries(TUBE.map(s => [s.id, s]));
  TUBE_PLACES = TUBE.map(s => ({ id: 'T' + s.id, kind: 'tube', cat: 'tube', icon: '🚇', name: `${s.name} station`, label: s.lines.map(l => TUBE_LINES[l].name).join(', '), x: s.x, z: s.z, tube: s.id, address: '', district: '' }));
  DISTRICTS = G.places.filter(p => /suburb|town|village|city/.test(p.c)).map(p => [p.n, p.x, p.z, p.c]);
  HOME_AREAS = G.areas.filter(a => a.n > 0).map(a => ({ name: a.name, kind: KIND[a.kind] || 'mixed', blocks: a.n, x: a.x, z: a.z })).sort((a, b) => a.name.localeCompare(b.name));
}
export function tubeTrip(a, b) {
  if (a === b) return { stops: 0, lines: [] };
  const adj = new Map(); const add = (u, v, l) => { if (!adj.has(u)) adj.set(u, []); adj.get(u).push([v, l]); };
  for (const [l, seqs] of Object.entries(TUBE_SEQ)) for (const seq of seqs) for (let k = 1; k < seq.length; k++) { add(seq[k - 1], seq[k], l); add(seq[k], seq[k - 1], l); }
  const best = new Map(), open = [[0, 0, a, null, null]], back = new Map();
  while (open.length) {
    open.sort((x, y) => x[0] - y[0]);
    const [cost, stops, u, line, prev] = open.shift(), key = u + '|' + line;
    if (best.has(key)) continue; best.set(key, cost); back.set(key, prev);
    if (u === b) { const lines = []; for (let k = key; k; k = back.get(k)) { const l = k.split('|')[1]; if (l !== 'null' && lines[0] !== l) lines.unshift(l); } return { stops, lines }; }
    for (const [v, l] of adj.get(u) || []) { const c = cost + 1 + (line && l !== line ? 3 : 0); if (!best.has(v + '|' + l)) open.push([c, stops + 1, v, l, key]); }
  }
  return null;
}

// ---------- where am I ----------
export function locate(x, z) {
  const L = map.locate(x, z), r = L.road;
  const onRoad = !!r && r.d < (r.w || 6) / 2 + 0.5;
  let park = null;
  return { street: L.street || (r ? (r.cls === 'service' ? 'Service road' : r.ref || 'Unnamed road') : L.district), ref: L.ref, number: L.number, district: L.district, park, onRoad };
}
export function speedLimit(x, z) { return map.speedLimit(x, z) ?? 30; }

// ---------- routes: [[x, z], ...] along real roads ----------
export function route(x0, z0, x1, z1) {
  const R = map.route(x0, z0, x1, z1);
  if (!R) return [[x1, z1]];
  return R.pts.slice(1);
}

// ---------- traffic lights: at junctions of main roads ----------
// a junction gets lights when three or more roads meet and at least two are B-roads or bigger
const MAJOR = { motorway: 1, trunk: 1, primary: 1, secondary: 1, tertiary: 1 };
const sigCache = { v: -1, list: [], grid: new Map() };
export function signals() {
  if (sigCache.v === map.version) return sigCache;
  const list = [], grid = new Map(), N = map.nodes, E = map.edges, seen = new Set();
  for (let i = 0; i < N.length; i++) {
    const n = N[i], es = n.e.filter(k => !E[k].dead && E[k].drive);
    if (es.length < 3) continue;
    const maj = es.filter(k => MAJOR[E[k].cls]);
    if (maj.length < 2) continue;
    const gk = Math.round(n.x / 18) + ',' + Math.round(n.z / 18); if (seen.has(gk)) continue; seen.add(gk);   // one set of lights per junction
    // main axis: the biggest road through it
    const e0 = E[maj[0]], o = N[e0.a === i ? e0.b : e0.a];
    const s = { id: i, x: n.x, z: n.z, axis: Math.atan2(o.x - n.x, o.z - n.z), off: (strHash('L' + i) % 26), arms: es.map(k => { const e = E[k], m = N[e.a === i ? e.b : e.a]; return { a: Math.atan2(m.x - n.x, m.z - n.z), w: e.road.w }; }) };
    list.push(s);
    const k = Math.floor(n.x / 64) + ',' + Math.floor(n.z / 64); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(s);
  }
  return Object.assign(sigCache, { v: map.version, list, grid });
}
export function signalNear(x, z, r = 14) {
  const { grid } = signals(); let best = null, bd = r;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const s of grid.get((Math.floor(x / 64) + i) + ',' + (Math.floor(z / 64) + j)) || []) { const d = Math.hypot(s.x - x, s.z - z); if (d < bd) { bd = d; best = s; } }
  return best;
}
export const LIGHT_CYCLE = 26;
// 'g', 'a' or 'r' for traffic heading along (dx, dz) into junction s
export function signalState(s, dx, dz, t = Date.now() / 1000) {
  const a = Math.atan2(dx, dz), d = Math.abs(Math.sin(a - s.axis));      // 0 along the main road, 1 across it
  const ph = ((t + s.off) % LIGHT_CYCLE + LIGHT_CYCLE) % LIGHT_CYCLE;
  if (d < 0.7) return ph < 10 ? 'g' : ph < 12 ? 'a' : 'r';
  return ph < 13 ? 'r' : ph < 23 ? 'g' : ph < 25 ? 'a' : 'r';
}
// the old names, so the game's checks keep working: a junction is [signal]
export function inJunction(x, z) { const s = signalNear(x, z, 11); return s ? [s.id, 0, s] : null; }
export function lightAt(k) { return true; }
export function lightState(k, m, axisOrDx, dz) { const s = signals().list.find(q => q.id === k); if (!s) return 'g'; return typeof axisOrDx === 'number' ? signalState(s, axisOrDx, dz) : signalState(s, axisOrDx === 'x' ? 1 : 0, axisOrDx === 'x' ? 0 : 1); }

// ---------- speed cameras: yellow boxes on some main roads ----------
const camCache = { v: -1, list: [] };
export function cams() {
  if (camCache.v === map.version) return camCache.list;
  const out = [];
  for (const e of map.edges) {
    if (e.dead || !(e.cls === 'primary' || e.cls === 'trunk' || e.cls === 'secondary') || e.len < 60) continue;
    const A = map.nodes[e.a], B = map.nodes[e.b];
    if ((strHash('C' + Math.round(A.x) + ',' + Math.round(A.z)) % 1000) > 22) continue;
    const mx = (A.x + B.x) / 2, mz = (A.z + B.z) / 2, L = e.len, dx = (B.x - A.x) / L, dz = (B.z - A.z) / L;
    const side = e.o ? 1 : 1, off = e.road.w / 2 + 1.2;
    out.push({ x: mx, z: mz, px: mx + dz * off * side, pz: mz - dx * off * side, dx, dz, limit: limitFor(e.cls, mx, mz), road: e.name || e.ref || '' });
  }
  camCache.v = map.version; camCache.list = out;
  return out;
}
export function camsNear(x, z, r) { return cams().filter(c => Math.abs(c.x - x) < r && Math.abs(c.z - z) < r); }

// ---------- buildings you can walk into ----------
const COMPANIES = ['Nimbus Bank', 'Orbit Media', 'Kestrel Insurance', 'Lumen Labs', 'Thames Capital', 'Brightwave Studios', 'Northstar Law', 'Pixel & Co', 'Granite Engineering', 'Juniper Health', 'Atlas Shipping', 'Copperfield Publishing', 'Halcyon Games', 'Mosaic Design', 'Vantage Energy', 'Quill & Ink', 'Redline Motors', 'Seabird Airlines', 'PARTYVERSE HQ', 'Cobalt Robotics'];
const B_NAMES = ['Meridian', 'Sovereign', 'Riverside', 'Paternoster', 'Broadgate', 'Lancaster', 'Marlborough', 'Wellington', 'Kingsgate', 'Exchange', 'Albion', 'Regency', 'Monument', 'Portland', 'Clarence', 'Trinity', 'Sterling', 'Beacon'];
const B_KIND = ['House', 'Tower', 'Place', 'Court', 'Plaza', 'Point'];
function tileBuildings(t) {
  if (t.bgrid) return t.bgrid;
  const g = new Map(), T = t.T;
  T.buildings.forEach((b, i) => {
    const r = b.rings[0]; let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
    for (let k = 0; k < r.length; k += 2) { x0 = Math.min(x0, r[k]); x1 = Math.max(x1, r[k]); z0 = Math.min(z0, r[k + 1]); z1 = Math.max(z1, r[k + 1]); }
    for (let a = Math.floor(x0 / 48); a <= Math.floor(x1 / 48); a++) for (let c = Math.floor(z0 / 48); c <= Math.floor(z1 / 48); c++) { const k = a + ',' + c; if (!g.has(k)) g.set(k, []); g.get(k).push(i); }
  });
  return (t.bgrid = g);
}
// the building whose wall is closest to (x, z), with the nearest point on that wall
export function buildingAt(x, z, r = 4, minH = 0) {
  const [tx, ty] = tileOf(x, z), t = map.tiles.get(tileKey(tx, ty)); if (!t) return null;
  const T = t.T, lx = x - T.x0, lz = z - T.z0, g = tileBuildings(t);
  let best = null;
  for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) for (const i of g.get((Math.floor(lx / 48) + a) + ',' + (Math.floor(lz / 48) + c)) || []) {
    const b = T.buildings[i]; if (b.h < minH || b.mh > 2) continue;
    const ring = b.rings[0];
    for (let k = 0; k < ring.length; k += 2) {
      const j = (k + 2) % ring.length, ax = ring[k], az = ring[k + 1], bx = ring[j], bz = ring[j + 1];
      const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz; if (L2 < 1) continue;
      const u = Math.max(0, Math.min(1, ((lx - ax) * dx + (lz - az) * dz) / L2)), px = ax + dx * u, pz = az + dz * u, d = Math.hypot(px - lx, pz - lz);
      if (d < r && (!best || d < best.d)) best = { b, i, d, x: T.x0 + px, z: T.z0 + pz, nx: dz / Math.sqrt(L2), nz: -dx / Math.sqrt(L2), tile: t };
    }
  }
  return best;
}
export function buildingDoorNear(x, z, r = 4.5) {
  const w = buildingAt(x, z, r, 16); if (!w) return null;
  const b = w.b, h = strHash(w.tile.key + ':' + w.i), floors = Math.max(4, Math.round(b.h / 3.4));
  const corporate = b.h >= 26 || Math.hypot(w.x, w.z) < 4000 && b.h >= 18;
  const L = locate(w.x, w.z), n = map.numberNear(w.x, w.z, 40), num = n ? n.n : String(1 + h % 120);
  const name = `${B_NAMES[h % B_NAMES.length]} ${B_KIND[(h >>> 5) % B_KIND.length]}`, company = COMPANIES[(h >>> 9) % COMPANIES.length];
  const id = `b${w.tile.key.replace('/', '.')}.${w.i}`;
  return { id, kind: 'building', cat: corporate ? 'corporate' : 'flats', i: w.tile.key, j: w.i, x: w.x + w.nx * 0.6, z: w.z + w.nz * 0.6, ry: Math.atan2(w.nx, w.nz), d: w.d,
    name: corporate ? `${company}, ${name}` : `${name.split(' ')[0]} House`, icon: corporate ? '🏢' : '🏬', label: corporate ? `${floors} floors · ${num} ${L.street}` : `Flats · ${num} ${L.street}`,
    floors, company: corporate ? company : null, building: name, address: `${num} ${L.street}` };
}
export function houseDoorNear(x, z, r = 3.5) {
  const n = map.numberNear(x, z, r * 2.2); if (!n || Math.hypot(n.x - x, n.z - z) > r * 2.2) return null;
  const L = locate(n.x, n.z);
  return { id: `h${Math.round(n.x)}_${Math.round(n.z)}`, kind: 'house', x: n.x, z: n.z, num: n.n, street: L.street, district: L.district, address: `${n.n} ${L.street}`, d: Math.hypot(n.x - x, n.z - z) };
}
// the nearest office tower (for office work)
export function officeNear(x, z) {
  for (const t of [...map.loaded()].sort((a, b) => Math.hypot(a.T.x0 + TILE / 2 - x, a.T.z0 + TILE / 2 - z) - Math.hypot(b.T.x0 + TILE / 2 - x, b.T.z0 + TILE / 2 - z))) {
    let best = null;
    t.T.buildings.forEach((b, i) => { if (b.h < 30 || b.mh > 2) return; const r = b.rings[0]; const bx = t.T.x0 + r[0], bz = t.T.z0 + r[1], d = Math.hypot(bx - x, bz - z); if (!best || d < best.d) best = { d, x: bx, z: bz }; });
    if (best) return buildingDoorNear(best.x, best.z, 3) || null;
  }
  return null;
}

// ---------- jobs: real workplaces ----------
export function workplaceOf(job, x, z) {
  const J = JOBS[job]; if (!J) return null;
  if (J.shop) return placesNear(x, z, J.shop, 1, 60)[0] || null;
  if (J.where === 'office') return officeNear(x, z);
  if (J.where === 'park') return PARK_PLACES.concat(placesNear(x, z, 'park', 3, 30)).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0] || null;
  if (J.where === 'landmark') return LANDMARK_PLACES.slice().sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
  const p = placesNear(x, z, J.where, 1, 60)[0];
  if (p) return p;
  // no depot, rank or garage on the map nearby: the nearest big shop stands in
  const any = placesNear(x, z, 'supermarket', 1, 60)[0];
  return any ? { ...any, cat: J.where, name: `${any.name} (${{ depot: 'parcel collection', taxi: 'taxi rank', post: 'post counter', bus: 'bus stand' }[J.where] || 'work'})` } : null;
}

// ---------- search: addresses, streets, shops, towns, stations, sights ----------
export function searchAddress(q, max = 14) {
  q = String(q || '').trim().toLowerCase().replace(/\s+/g, ' '); if (q.length < 2) return [];
  const [main, area] = q.split(',').map(s => s.trim());
  const m = /^(\d+[a-z]?)\s+(.+)$/.exec(main || ''), num = m ? m[1] : null, st = (m ? m[2] : main).replace(/\b(st)\b/, 'street').replace(/\b(rd)\b/, 'road');
  const out = [], seen = new Set(), push = (p) => { const k = p.name + '|' + Math.round(p.x / 50) + Math.round(p.z / 50); if (!seen.has(k)) { seen.add(k); out.push(p); } };
  const has = (s) => s && s.toLowerCase().includes(st);
  for (const l of LANDMARK_PLACES) if (has(l.name)) push({ ...l, label: 'Landmark' });
  for (const t of TUBE_PLACES) if (has(t.name)) push(t);
  for (const s of G.stations) if (s.s === 'station' && has(s.n)) push({ id: 'R' + s.n, kind: 'station', icon: '🚉', name: s.n, label: 'Station', x: s.x, z: s.z, address: '', district: '' });
  for (const p of G.places) if (has(p.n) && (!area || p.n.toLowerCase().includes(area))) push({ id: 'A' + p.n + p.x, kind: 'area', icon: p.c === 'town' || p.c === 'city' ? '🏙️' : '🏘️', name: p.n, label: { town: 'Town', city: 'City', suburb: 'Area of London', village: 'Village', hamlet: 'Hamlet', neighbourhood: 'Neighbourhood' }[p.c] || 'Place', x: p.x, z: p.z, address: '', district: '' });
  for (const h of G.homes) if (has(h.street) && (!num || h.num.toLowerCase() === num)) push({ ...h, kind: 'house', icon: '🏡', name: h.address, label: h.district });
  // what's loaded around you: shops by name, streets, house numbers
  for (const t of map.loaded()) {
    for (const p of t.pois) if (has(p.n)) { const pl = poiPlace(p); if (pl) push({ ...pl }); }
    if (num) for (const n of t.numbers) if (n.n.toLowerCase() === num) { const L = locate(n.x, n.z); if (has(L.street) && (!area || L.district.toLowerCase().includes(area))) push({ id: 'h' + Math.round(n.x) + '_' + Math.round(n.z), kind: 'house', icon: '🏡', name: `${n.n} ${L.street}`, label: L.district, x: n.x, z: n.z, address: `${n.n} ${L.street}`, district: L.district }); }
    if (!num) for (const nm of t.T.names) if (has(nm.n)) { const x = t.T.x0 + nm.pts[0], z = t.T.z0 + nm.pts[1]; push({ id: 'st' + nm.n + Math.round(x / 300), kind: 'street', icon: '🛣️', name: nm.n, label: 'Street', x, z, address: '', district: map.district(x, z) }); }
    if (out.length > 60) break;
  }
  const exact = (p) => p.name.toLowerCase() === st ? 0 : p.name.toLowerCase().startsWith(st) ? 1 : 2;
  return out.sort((a, b) => exact(a) - exact(b)).slice(0, max);
}
export { toLatLon };

// ---------- long routes: plan the middle on the main-roads map, so we don't download every street on the way ----------
import { lowMap } from './maprender.js';
export async function routeAsync(x0, z0, x1, z1) {
  const d = Math.hypot(x1 - x0, z1 - z0);
  if (d < 3500) { const R = await map.routeFar(x0, z0, x1, z1, { maxTiles: 40 }); if (R) return R.pts.slice(1); }
  const R = await lowMap.routeFar(x0, z0, x1, z1, { maxTiles: 80 });
  if (!R) return null;
  // the first stretch on the detailed map, so you start off down the right street
  const pts = R.pts; let k = 1, run = 0;
  while (k < pts.length - 1 && run < 900) { run += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]); k++; }
  const near = map.route(x0, z0, pts[k][0], pts[k][1]);
  return near ? [...near.pts.slice(1), ...pts.slice(k + 1)] : pts.slice(1);
}
// a charging bay for a charger: just off the road, next to the charging point
export function chargerBay(ch) {
  const r = map.roadNear(ch.x, ch.z, 80, true);
  if (!r) return { x: ch.x, z: ch.z, ry: 0 };
  const dx = ch.x - r.x, dz = ch.z - r.z, d = Math.hypot(dx, dz) || 1, out = Math.min(d, r.w / 2 + 2.6);
  return { x: r.x + dx / d * out, z: r.z + dz / d * out, ry: Math.atan2(r.dx, r.dz) };
}

// ---------- for the server's job stops (distances in metres) ----------
export function randomHouseNear(x, z, rMin, rMax, rand = Math.random) {
  const list = []; for (const t of map.loaded()) for (const n of t.numbers) { const d = Math.hypot(n.x - x, n.z - z); if (d >= rMin && d <= rMax && /^\d+[a-z]?$/i.test(n.n)) list.push(n); }
  for (let tries = 0; tries < 30 && list.length; tries++) {
    const n = list[Math.floor(rand() * list.length)], L = locate(n.x, n.z);
    if (!L.street || L.street === L.district || /^(Service|Unnamed) road$/.test(L.street)) continue;
    const h = { id: `h${Math.round(n.x)}_${Math.round(n.z)}`, kind: 'house', x: n.x, z: n.z, num: n.n, street: L.street, district: L.district, address: `${n.n} ${L.street}` };
    const k = kerbOf(h); if (Math.hypot(k.x - h.x, k.z - h.z) > 45) continue;
    return h;
  }
  return null;
}
export function randomShopNear(x, z, rMin, rMax, rand = Math.random) {
  const list = placesNear(x, z, null, 400, rMax / 100).filter(p => p.dist >= rMin && p.dist <= rMax && (p.kind === 'shop' || p.kind === 'landmark'));
  return list.length ? list[Math.floor(rand() * list.length)] : null;
}
