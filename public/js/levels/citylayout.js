// City Drive layout: a 7.5 km x 7.5 km London-style city, shared by the client (to build and stream it)
// and the server (to place collectibles, find addresses and check jobs). No three.js in here: everything
// is derived from fixed numbers and hashes, so every client and the server build exactly the same city.
//
// The city is a grid of N x N blocks. Roads run between blocks; every 8th road is a wide avenue.
// A river (the Thames) winds east to west through the south of the city, crossed by the avenues as bridges.
// London drives on the left, so traffic keeps left and lanes are offset to the left of the centre line.

export const N = 112;             // blocks per side
export const BLOCK = 52;          // block size (metres)
export const ROAD = 14;           // street width
export const AVE = 22;            // avenue width
export const LANE = 3.4;          // lane offset from a street's centre line
export const PAVE = 4;            // pavement band inside each block edge
export const isAve = (k) => k % 8 === 0;
export const roadW = (k) => isAve(k) ? AVE : ROAD;

// road centre lines, cumulative so avenues can be wider
const RC = new Float64Array(N + 1);
{ let a = 0; for (let k = 0; k <= N; k++) { if (k > 0) a += roadW(k - 1) / 2 + BLOCK + roadW(k) / 2; RC[k] = a; } }
export const HALF = (RC[N] + roadW(N) / 2 + roadW(0) / 2) / 2;
for (let k = 0; k <= N; k++) RC[k] += -HALF + roadW(0) / 2;
export const roadAt = (k) => RC[Math.max(0, Math.min(N, k))];
export const blockLo = (i) => RC[i] + roadW(i) / 2;
export const blockHi = (i) => RC[i + 1] - roadW(i + 1) / 2;
export const blockAt = (i) => (blockLo(i) + blockHi(i)) / 2;
// index of the block cell a coordinate falls in: R[i] <= v < R[i+1]
export function cellOf(v) {
  let lo = 0, hi = N;
  if (v < RC[0]) return -1;
  if (v >= RC[N]) return N;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (RC[m] <= v) lo = m; else hi = m; }
  return lo;
}
// nearest road index to a coordinate
export function nearestRoad(v) {
  const i = cellOf(v);
  if (i < 0) return 0; if (i >= N) return N;
  return v - RC[i] < RC[i + 1] - v ? i : i + 1;
}

// ---------- hashing ----------
export function hash(a, b = 0, c = 0) {
  let h = (a | 0) * 374761393 + (b | 0) * 668265263 + (c | 0) * 2147483647;
  h = (h ^ (h >>> 13)) * 1274126177; h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
export function rng(seed) { let s = (seed >>> 0) || 1; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
export function strHash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

// ---------- the river ----------
export function riverRow(i) { return Math.round(62 + 4 * Math.sin(i * 0.055) + 2.2 * Math.sin(i * 0.16 + 1.3)); }
export const isWater = (i, j) => i >= 0 && i < N && j >= 0 && j < N && (j === riverRow(i) || j === riverRow(i) + 1);

// ---------- districts ----------
// [name, centre i, centre j, character]
export const DISTRICTS = [
  ['City of London', 64, 50, 'towers'], ['Westminster', 46, 58, 'mixed'], ['Soho', 48, 46, 'shops'], ['Camden', 46, 26, 'shops'],
  ['Islington', 66, 28, 'houses'], ['Shoreditch', 80, 40, 'shops'], ['Hackney', 92, 22, 'houses'], ['Kensington', 22, 52, 'houses'],
  ['Chelsea', 28, 70, 'houses'], ['Southbank', 58, 70, 'mixed'], ['Brixton', 50, 96, 'houses'], ['Greenwich', 90, 92, 'houses'],
  ['Docklands', 96, 62, 'towers'], ['Notting Hill', 12, 38, 'houses'], ['Hampstead', 30, 8, 'houses'], ['Battersea', 34, 86, 'houses'],
  ['Peckham', 72, 96, 'houses'], ['Stratford', 106, 34, 'mixed'], ['Marylebone', 32, 34, 'mixed'], ['Bermondsey', 76, 76, 'mixed'],
  ['Fulham', 8, 72, 'houses'], ['Kentish Town', 52, 8, 'houses'], ['Bow', 104, 52, 'houses'], ['Clapham', 30, 104, 'houses'],
];
const DIST = new Uint8Array(N * N);
for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
  let best = 0, bd = Infinity;
  for (let d = 0; d < DISTRICTS.length; d++) { const [, ci, cj] = DISTRICTS[d]; const dd = (ci - i) ** 2 + (cj - j) ** 2 + hash(i, j, d) * 30; if (dd < bd) { bd = dd; best = d; } }
  DIST[i * N + j] = best;
}
export const districtAt = (i, j) => DISTRICTS[DIST[Math.max(0, Math.min(N - 1, i)) * N + Math.max(0, Math.min(N - 1, j))]];

// ---------- block kinds ----------
export const K = { WATER: 0, TOWER: 1, SHOPS: 2, FLATS: 3, HOUSES: 4, PARK: 5, PLAZA: 6, CHARGE: 7, LANDMARK: 8 };
const KIND = new Uint8Array(N * N);
const MIX = {   // cumulative weights: tower, shops, flats, houses, park, plaza
  towers: [0.62, 0.78, 0.9, 0.9, 0.95, 1], shops: [0.08, 0.6, 0.85, 0.9, 0.96, 1],
  mixed: [0.14, 0.42, 0.7, 0.86, 0.96, 1], houses: [0.0, 0.12, 0.26, 0.86, 0.98, 1],
};
const ORDER = [K.TOWER, K.SHOPS, K.FLATS, K.HOUSES, K.PARK, K.PLAZA];
for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
  if (isWater(i, j)) { KIND[i * N + j] = K.WATER; continue; }
  const w = MIX[districtAt(i, j)[3]], r = hash(i, j, 7);
  let k = 0; while (r > w[k]) k++;
  KIND[i * N + j] = ORDER[k];
}
// big parks (multi-block): [name, i0, j0, i1, j1]
export const PARKS = [['Hyde Park', 26, 42, 33, 47], ['St James\u2019s Park', 39, 54, 42, 55], ['Regent\u2019s Park', 34, 18, 39, 23], ['Victoria Park', 96, 26, 100, 30], ['Greenwich Park', 86, 98, 90, 102], ['Battersea Park', 38, 70, 41, 73], ['Hampstead Heath', 24, 2, 31, 6], ['Clapham Common', 26, 98, 30, 101]];
for (const [, i0, j0, i1, j1] of PARKS) for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) if (!isWater(i, j)) KIND[i * N + j] = K.PARK;
export const parkAt = (i, j) => PARKS.find(([, i0, j0, i1, j1]) => i >= i0 && i <= i1 && j >= j0 && j <= j1)?.[0] || null;

// landmarks and workplaces: one block each. Moved off the river if needed.
const landOff = (i, j) => { while (isWater(i, j)) j += j >= riverRow(i) ? 1 : -1; return [i, j]; };
const rr = riverRow;
export const LANDMARKS = [
  { id: 'clock', name: 'Big Ben and the Houses of Parliament', cat: 'landmark', at: [44, rr(44) - 1] },
  { id: 'abbey', name: 'Westminster Abbey', cat: 'landmark', at: [42, rr(42) - 2] },
  { id: 'wheel', name: 'The London Eye', cat: 'landmark', at: [50, rr(50) + 2] },
  { id: 'spire', name: 'The Shard', cat: 'landmark', at: [60, rr(60) + 2] },
  { id: 'cathedral', name: 'St Paul\u2019s Cathedral', cat: 'landmark', at: [62, 48] },
  { id: 'gherkin', name: 'The Gherkin', cat: 'landmark', at: [66, 46] },
  { id: 'palace', name: 'Buckingham Palace', cat: 'landmark', at: [38, 52] },
  { id: 'trafalgar', name: 'Trafalgar Square', cat: 'landmark', at: [45, 53] },
  { id: 'piccadilly', name: 'Piccadilly Circus', cat: 'landmark', at: [46, 48] },
  { id: 'britmus', name: 'The British Museum', cat: 'landmark', at: [50, 38] },
  { id: 'museum', name: 'Natural History Museum', cat: 'landmark', at: [24, 50] },
  { id: 'station', name: 'King\u2019s Cross St Pancras', cat: 'landmark', at: [52, 30] },
  { id: 'camden', name: 'Camden Market', cat: 'landmark', at: [44, 24] },
  { id: 'stadium', name: 'London Stadium', cat: 'landmark', at: [106, 30] },
  { id: 'power', name: 'Battersea Power Station', cat: 'landmark', at: [36, rr(36) + 3] },
  { id: 'bridgeT', name: 'Tower of London and Tower Bridge', cat: 'landmark', at: [72, rr(72) - 1] },
  { id: 'canary', name: 'Canary Wharf', cat: 'landmark', at: [96, rr(96) - 2] },
  { id: 'observatory', name: 'Royal Observatory, Greenwich', cat: 'landmark', at: [88, 100] },
  { id: 'jobs', name: 'Job Centre', cat: 'jobcentre', at: [50, 42] },
  { id: 'depotE', name: 'Parcel Depot East', cat: 'depot', at: [94, 58] },
  { id: 'depotN', name: 'Parcel Depot North', cat: 'depot', at: [58, 14] },
  { id: 'depotW', name: 'Parcel Depot West', cat: 'depot', at: [14, 44] },
  { id: 'taxiC', name: 'Taxi Rank, King\u2019s Cross', cat: 'taxi', at: [53, 30] },
  { id: 'taxiE', name: 'Taxi Rank, Shoreditch', cat: 'taxi', at: [82, 42] },
  { id: 'taxiS', name: 'Taxi Rank, Battersea', cat: 'taxi', at: [32, 84] },
  { id: 'postC', name: 'Post Office, Soho', cat: 'post', at: [46, 40] },
  { id: 'postN', name: 'Post Office, Islington', cat: 'post', at: [70, 26] },
  { id: 'postW', name: 'Post Office, Kensington', cat: 'post', at: [20, 56] },
  { id: 'postS', name: 'Post Office, Brixton', cat: 'post', at: [52, 92] },
  { id: 'busN', name: 'Bus Garage, Camden', cat: 'bus', at: [42, 30] },
  { id: 'busS', name: 'Bus Garage, Peckham', cat: 'bus', at: [74, 92] },
  { id: 'busW', name: 'Bus Garage, Fulham', cat: 'bus', at: [10, 70] },
  { id: 'busE', name: 'Bus Garage, Bow', cat: 'bus', at: [100, 48] },
].map(L => { const [i, j] = landOff(...L.at); return { ...L, i, j }; });
const LM = new Map();
for (const L of LANDMARKS) { KIND[L.i * N + L.j] = K.LANDMARK; LM.set(L.i * N + L.j, L); }
export const landmarkAt = (i, j) => LM.get(i * N + j) || null;
// superchargers: roughly one every 9 x 9 blocks (about 600 m apart)
for (let a = 0; a < 13; a++) for (let b = 0; b < 13; b++) {
  let i = 4 + a * 9, j = 4 + b * 9; if (i >= N || j >= N) continue;
  for (let t = 0; t < 4 && [K.WATER, K.LANDMARK, K.PARK].includes(KIND[i * N + j]); t++) j++;
  if (j < N && ![K.WATER, K.LANDMARK].includes(KIND[i * N + j])) KIND[i * N + j] = K.CHARGE;
}
export const kindAt = (i, j) => i < 0 || j < 0 || i >= N || j >= N ? -1 : KIND[i * N + j];
// building height scale by district: the City and Docklands are tall, the suburbs low
export function heightOf(i, j) {
  const d = districtAt(i, j)[3];
  return d === 'towers' ? 1 : d === 'mixed' ? 0.55 : d === 'shops' ? 0.4 : 0.3;
}

// ---------- street names ----------
const ST_A = ['Baker', 'Oxford', 'Regent', 'Bond', 'Park', 'Church', 'High', 'Mill', 'Station', 'Victoria', 'Albert', 'King', 'Queen', 'Garden', 'Elm', 'Oak', 'Willow', 'Cedar', 'Maple', 'Rose', 'Hill', 'Bridge', 'Market', 'Chapel', 'Abbey', 'Castle', 'Crown', 'Grove', 'Manor', 'Orchard', 'Priory', 'Spring', 'Union', 'Wharf', 'York', 'Cambridge', 'Bedford', 'Gloucester', 'Warwick', 'Portland', 'Grafton', 'Hanover', 'Lancaster', 'Sussex', 'Kent', 'Surrey', 'Essex', 'Devon', 'Dorset', 'Cornwall', 'Brook', 'Fleet', 'Wellington', 'Nelson', 'Charlotte', 'Percy', 'Tavistock', 'Russell', 'Gower', 'Grays', 'Carnaby', 'Wardour', 'Dean', 'Frith', 'Greek', 'Old Compton', 'Shaftesbury', 'Charing', 'Drury', 'Long', 'Neal', 'Monmouth', 'Earlham', 'Floral', 'Bow', 'Maiden', 'Henrietta', 'Tavern', 'Fenchurch', 'Lime', 'Leadenhall', 'Bishops', 'Wood', 'Milk', 'Bread', 'Cheapside', 'Poultry', 'Threadneedle', 'Lombard', 'Gracechurch', 'Cannon', 'Queen Victoria', 'Ludgate', 'Holborn', 'Hatton', 'Leather', 'Clerkenwell', 'Amwell', 'Myddelton', 'Upper', 'Lower', 'Ivy', 'Laurel', 'Holly', 'Beech', 'Ash', 'Birch', 'Hazel', 'Rowan', 'Linden', 'Poplar', 'Chestnut', 'Walnut', 'Cherry', 'Plum', 'Apple', 'Primrose', 'Lavender', 'Heather', 'Clover', 'Daisy', 'Violet', 'Juniper', 'Fern', 'Moss'];
const ST_NS = ['Street', 'Road', 'Lane', 'Way', 'Street', 'Road'];
const ST_EW = ['Street', 'Road', 'Row', 'Place', 'Terrace', 'Walk', 'Gardens', 'Mews', 'Crescent', 'Street'];
const AVES = ['Kingsway', 'Euston Road', 'City Road', 'Commercial Road', 'Edgware Road', 'Old Kent Road', 'Mile End Road', 'Holloway Road', 'Cromwell Road', 'Marylebone Road', 'Whitechapel Road', 'Bayswater Road', 'Brompton Road', 'Tottenham Court Road', 'Kennington Road', 'Clapham Road', 'Caledonian Road', 'Essex Road', 'Hackney Road', 'Kingsland Road', 'Pentonville Road', 'Goswell Road', 'Farringdon Road', 'Gray\u2019s Inn Road', 'Southwark Street', 'Borough High Street', 'Walworth Road', 'Camberwell Road', 'Brixton Road', 'Wandsworth Road', 'King\u2019s Road', 'Fulham Road'];
// one name per road per 16-block stretch, so roads change name as they cross districts
export function streetName(axis, k, along) {
  const band = Math.max(0, Math.min(6, Math.floor(along / 16)));
  if (k <= 0 || k >= N) return axis === 'ns' ? (k <= 0 ? 'West Way' : 'East Way') : (k <= 0 ? 'North Circular' : 'South Circular');
  if (isAve(k)) return AVES[(k / 8 * 3 + band + (axis === 'ns' ? 0 : 11)) % AVES.length];
  const h = hash(k, band, axis === 'ns' ? 1 : 2);
  return ST_A[Math.floor(h * ST_A.length)] + ' ' + (axis === 'ns' ? ST_NS : ST_EW)[Math.floor(hash(k, band, 9) * (axis === 'ns' ? ST_NS : ST_EW).length)];
}
// riverside roads are the Embankment
export function streetNameOf(axis, k, along) {
  if (axis === 'ew') { const i = Math.max(0, Math.min(N - 1, along)); if (k === riverRow(i) || k === riverRow(i) + 2) return k === riverRow(i) ? 'Victoria Embankment' : 'Albert Embankment'; }
  return streetName(axis, k, along);
}
// where is a point: on a road, or in a block (and which pavement edge is nearest)
export function locate(x, z) {
  const ci = cellOf(x), cj = cellOf(z);
  const ri = nearestRoad(x), rj = nearestRoad(z);
  const dx = Math.abs(x - roadAt(ri)), dz = Math.abs(z - roadAt(rj));
  const bi = Math.max(0, Math.min(N - 1, ci)), bj = Math.max(0, Math.min(N - 1, cj));
  // the street you are on (or nearest to): N-S road ri, or E-W road rj
  const ns = dx - roadW(ri) / 2 < dz - roadW(rj) / 2;
  const street = ns ? streetNameOf('ns', ri, bj) : streetNameOf('ew', rj, bi);
  const dist = districtAt(bi, bj)[0];
  const park = parkAt(bi, bj);
  const onRoad = dx < roadW(ri) / 2 || dz < roadW(rj) / 2;
  if (overWater(x, z)) return { i: bi, j: bj, street: 'River Thames', district: dist, park: null, onRoad: false, ns, k: ns ? ri : rj };
  return { i: bi, j: bj, street, district: dist, park, onRoad, ns, k: ns ? ri : rj };
}

// ---------- road graph ----------
// node (k, m) is the crossing of N-S road k and E-W road m. Segments:
//   h(m, i): along E-W road m between nodes (i, m) and (i+1, m)
//   v(k, j): along N-S road k between nodes (k, j) and (k, j+1)
export const hSeg = (m, i) => i >= 0 && i < N && m >= 0 && m <= N && !(isWater(i, m - 1) && isWater(i, m));
export const vSeg = (k, j) => j >= 0 && j < N && k >= 0 && k <= N && (!(isWater(k - 1, j) && isWater(k, j)) || isAve(k));
export const isBridge = (k, j) => isAve(k) && isWater(k - 1, j) && isWater(k, j);
// is a point on water (and not on a bridge)? Used to keep cars and walkers out of the river.
export function overWater(x, z) {
  const i = cellOf(x), j = cellOf(z);
  if (i < 0 || j < 0 || i >= N || j >= N) return false;
  const inX = x >= blockLo(i) && x <= blockHi(i), inZ = z >= blockLo(j) && z <= blockHi(j);
  if (inX && inZ) return isWater(i, j);
  if (!inX && inZ) { const k = x < blockLo(i) ? i : i + 1; return !vSeg(k, j); }            // on a N-S road beside block row j
  if (inX && !inZ) { const m = z < blockLo(j) ? j : j + 1; return !hSeg(m, i); }            // on an E-W road beside block column i
  // at a crossing: water only if every road out of it is gone
  const k = x < blockLo(i) ? i : i + 1, m = z < blockLo(j) ? j : j + 1;
  return !(hSeg(m, k - 1) || hSeg(m, k) || vSeg(k, m - 1) || vSeg(k, m));
}

// A* across the road graph, from the node nearest (x0, z0) to the node nearest (x1, z1).
// Returns [[x, z], ...] node positions (not including the exact start and goal points).
export function route(x0, z0, x1, z1) {
  const S = N + 1, id = (k, m) => k * S + m;
  const snap = (x, z) => {
    let best = null, bd = Infinity;
    const k0 = nearestRoad(x), m0 = nearestRoad(z);
    for (let k = k0 - 1; k <= k0 + 1; k++) for (let m = m0 - 1; m <= m0 + 1; m++) {
      if (k < 0 || m < 0 || k > N || m > N) continue;
      if (!(hSeg(m, k - 1) || hSeg(m, k) || vSeg(k, m - 1) || vSeg(k, m))) continue;
      const d = Math.hypot(roadAt(k) - x, roadAt(m) - z); if (d < bd) { bd = d; best = [k, m]; }
    }
    return best;
  };
  const a = snap(x0, z0), b = snap(x1, z1);
  if (!a || !b) return [[x1, z1]];
  const goal = id(b[0], b[1]);
  const g = new Float32Array(S * S).fill(Infinity), from = new Int32Array(S * S).fill(-1), closed = new Uint8Array(S * S);
  const heap = [];   // [f, node]
  const push = (f, n) => { heap.push([f, n]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = i * 2 + 1, r = l + 1; let s = i; if (l < heap.length && heap[l][0] < heap[s][0]) s = l; if (r < heap.length && heap[r][0] < heap[s][0]) s = r; if (s === i) break; [heap[s], heap[i]] = [heap[i], heap[s]]; i = s; } } return top; };
  const hx = roadAt(b[0]), hz = roadAt(b[1]);
  const st = id(a[0], a[1]); g[st] = 0; push(0, st);
  while (heap.length) {
    const [, n] = pop(); if (closed[n]) continue; closed[n] = 1;
    if (n === goal) break;
    const k = Math.floor(n / S), m = n % S, x = roadAt(k), z = roadAt(m);
    const nb = [];
    if (hSeg(m, k - 1)) nb.push([k - 1, m]); if (hSeg(m, k)) nb.push([k + 1, m]);
    if (vSeg(k, m - 1)) nb.push([k, m - 1]); if (vSeg(k, m)) nb.push([k, m + 1]);
    for (const [kk, mm] of nb) {
      const q = id(kk, mm); if (closed[q]) continue;
      const xx = roadAt(kk), zz = roadAt(mm);
      // avenues are faster, so the route prefers them a little
      const fast = (kk === k ? isAve(k) : isAve(m)) ? 0.8 : 1;
      const ng = g[n] + (Math.abs(xx - x) + Math.abs(zz - z)) * fast;
      if (ng < g[q]) { g[q] = ng; from[q] = n; push(ng + (Math.abs(hx - xx) + Math.abs(hz - zz)) * 0.8, q); }
    }
  }
  if (from[goal] < 0 && goal !== st) return [[x1, z1]];
  const out = []; for (let n = goal; n >= 0; n = from[n]) { out.push([roadAt(Math.floor(n / S)), roadAt(n % S)]); if (n === st) break; }
  return out.reverse();
}
export const pathLength = (pts) => { let d = 0; for (let i = 1; i < pts.length; i++) d += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return d; };

// ---------- shops, houses, places ----------
export const SHOP_CATS = {
  cafe:        { icon: '☕', label: 'Café', names: ['The Daily Grind', 'Bean There', 'Flat White Co.', 'Kettle & Cup', 'Steam Room Coffee', 'Common Grounds', 'Half Pint Café', 'The Copper Pot'] },
  bakery:      { icon: '🥐', label: 'Bakery', names: ['Rise & Shine Bakery', 'Crumbs', 'The Bread Basket', 'Golden Crust', 'Proper Pasty Co.', 'Sweet Loaf'] },
  supermarket: { icon: '🛒', label: 'Supermarket', names: ['FreshMart', 'Corner Local', 'Daily Basket', 'Green Grocer & Co.', 'PriceRight', 'The Larder'] },
  pizza:       { icon: '🍕', label: 'Pizza', names: ['Slice of Soho', 'Pizza Piazza', 'Dough Bros', 'Napoli Corner'] },
  chippy:      { icon: '🐟', label: 'Fish & chips', names: ['The Golden Fry', 'Codfather', 'Plaice to Be', 'Chip Ahoy'] },
  clothes:     { icon: '👕', label: 'Clothes shop', names: ['Threads', 'Style Street', 'Denim Den', 'The Wardrobe', 'Stitch & Co.', 'Urban Fit'] },
  cardealer:   { icon: '🚗', label: 'Car showroom', names: ['Volt Motors', 'Spark EV Showroom', 'Current Cars'] },
  books:       { icon: '📚', label: 'Bookshop', names: ['Chapter One', 'Page Turners', 'The Reading Room', 'Spine & Story'] },
  cinema:      { icon: '🎬', label: 'Cinema', names: ['Picturehouse', 'The Odeon Lights', 'Screen One'] },
  gym:         { icon: '🏋️', label: 'Gym', names: ['PowerHouse Gym', 'Fit Factory', 'Pulse Fitness'] },
  arcade:      { icon: '🕹️', label: 'Arcade', names: ['Pixel Palace', 'Level Up Arcade', 'Joystick Junction'] },
  toys:        { icon: '🧸', label: 'Toy shop', names: ['Toy Box', 'Wonder Works', 'The Toy Chest'] },
  icecream:    { icon: '🍦', label: 'Ice cream', names: ['Scoops', 'Two Spoons Gelato', 'The Ice Cream Parlour'] },
};
const CAT_W = [['cafe', 14], ['bakery', 7], ['supermarket', 10], ['pizza', 6], ['chippy', 5], ['clothes', 10], ['cardealer', 2], ['books', 5], ['cinema', 2], ['gym', 3], ['arcade', 3], ['toys', 4], ['icecream', 5]];
const CAT_SUM = CAT_W.reduce((a, [, w]) => a + w, 0);
const pickCat = (r) => { let t = r * CAT_SUM; for (const [c, w] of CAT_W) { if ((t -= w) < 0) return c; } return 'cafe'; };
// what you can buy, server-checked prices (coins). Effects are applied by the client.
// ---------- roads and the rules of the road ----------
// the avenues are A-roads (the ring roads too); everything else is a 30 limit
const NS_A = ['A5', 'A41', 'A1', 'A10', 'A11', 'A3', 'A23', 'A24', 'A21', 'A20', 'A2', 'A13', 'A12', 'A102'];
const EW_A = ['A40', 'A4', 'A501', 'A315', 'A302', 'A3220', 'A202', 'A205', 'A13', 'A11', 'A503', 'A406', 'A118', 'A206'];
export function roadRef(axis, k) {
  if (k <= 0 || k >= N) return axis === 'ns' ? 'A312' : 'A406';
  if (!isAve(k)) return null;
  return (axis === 'ns' ? NS_A : EW_A)[(k / 8) % 14];
}
// speed limit in mph where you are: 40 on A-roads, 50 on the ring roads, 20 beside parks, otherwise 30
export function speedLimit(x, z) {
  const ri = nearestRoad(x), rj = nearestRoad(z), dx = Math.abs(x - roadAt(ri)), dz = Math.abs(z - roadAt(rj));
  const ns = dx - roadW(ri) / 2 < dz - roadW(rj) / 2, k = ns ? ri : rj;
  if (k <= 0 || k >= N) return 50;
  if (isAve(k)) return 40;
  // the side streets beside a park are 20s
  const i = Math.max(0, Math.min(N - 1, cellOf(x))), j = Math.max(0, Math.min(N - 1, cellOf(z)));
  if (kindAt(i, j) === K.PARK || (ns ? (kindAt(Math.max(0, ri - 1), j) === K.PARK || kindAt(Math.min(N - 1, ri), j) === K.PARK) : (kindAt(i, Math.max(0, rj - 1)) === K.PARK || kindAt(i, Math.min(N - 1, rj)) === K.PARK))) return 20;
  return 30;
}
// traffic lights stand at about half the junctions on the A-roads. They run on real time, so every player
// sees the same light: 'x' is traffic moving east-west, 'z' north-south.
export function lightAt(k, m) {
  if (k <= 0 || m <= 0 || k >= N || m >= N) return false;
  if (!isAve(k) && !isAve(m)) return false;
  return isAve(k) && isAve(m) ? true : hash(k, m, 55) < 0.45;
}
export const LIGHT_CYCLE = 26;
export function lightState(k, m, axis, t = Date.now() / 1000) {
  const ph = ((t + hash(k, m, 56) * LIGHT_CYCLE) % LIGHT_CYCLE + LIGHT_CYCLE) % LIGHT_CYCLE;
  // east-west: green 0–10, amber 10–12, red 12–26. north-south: red 0–13, green 13–23, amber 23–25, red 25–26
  if (axis === 'x') return ph < 10 ? 'g' : ph < 12 ? 'a' : 'r';
  return ph < 13 ? 'r' : ph < 23 ? 'g' : ph < 25 ? 'a' : 'r';
}
export function inJunction(x, z) {
  const k = nearestRoad(x), m = nearestRoad(z);
  return Math.abs(x - roadAt(k)) < roadW(k) / 2 && Math.abs(z - roadAt(m)) < roadW(m) / 2 ? [k, m] : null;
}
// speed cameras: yellow poles on the A-roads, midway between junctions
export const SPEED_CAMS = (() => {
  const out = [];
  for (let k = 8; k < N; k += 8) for (let m = 1; m < N - 1; m++) {
    // on N-S avenue k, between E-W roads m and m+1
    if (hash(k, m, 71) < 0.12) { const z = (roadAt(m) + roadAt(m + 1)) / 2; if (!isWater(Math.max(0, Math.min(N - 1, cellOf(roadAt(k) - 1))), Math.max(0, Math.min(N - 1, cellOf(z))))) out.push({ x: roadAt(k), z, axis: 'ns', k, limit: 40, px: roadAt(k) + AVE / 2 + 1.2, pz: z }); }
    if (hash(m, k, 72) < 0.12) { const x = (roadAt(m) + roadAt(m + 1)) / 2; if (!isWater(Math.max(0, Math.min(N - 1, cellOf(x))), Math.max(0, Math.min(N - 1, cellOf(roadAt(k) - 1))))) out.push({ x, z: roadAt(k), axis: 'ew', k, limit: 40, px: x, pz: roadAt(k) - AVE / 2 - 1.2 }); }
  }
  return out;
})();
export function camsNear(x, z, r) { return SPEED_CAMS.filter(c => Math.abs(c.x - x) < r && Math.abs(c.z - z) < r); }

export const SHOP_ITEMS = {
  // fines: what the police charge (the server takes the coins)
  fines: [['speeding', 'Speeding fine', 20, 'fine'], ['redlight', 'Red light fine', 20, 'fine'], ['chase', 'Fine for not stopping', 40, 'fine']],
  cafe: [['flatwhite', 'Flat white', 6, 'run'], ['croissant', 'Almond croissant', 5, 'run'], ['hotchoc', 'Hot chocolate', 5, 'run']],
  bakery: [['sausageroll', 'Sausage roll', 4, 'run'], ['doughnut', 'Jam doughnut', 3, 'run'], ['loaf', 'Sourdough loaf', 6, null]],
  supermarket: [['meal', 'Meal deal', 8, 'run'], ['snacks', 'Snacks for the car', 5, null], ['flowers', 'Bunch of flowers', 10, null]],
  pizza: [['margherita', 'Margherita slice', 5, 'run'], ['pepperoni', 'Pepperoni pizza', 12, 'run']],
  chippy: [['fishchips', 'Fish and chips', 10, 'run'], ['chips', 'Chips', 4, 'run']],
  books: [['novel', 'A mystery novel', 9, null], ['comic', 'Comic book', 5, null], ['map', 'A–Z street map', 7, null]],
  cinema: [['ticket', 'Film ticket', 12, null], ['popcorn', 'Popcorn', 5, null]],
  gym: [['session', 'Gym session', 15, 'fit']],
  toys: [['kite', 'Kite', 8, null], ['teddy', 'Teddy bear', 10, null], ['rccar', 'Remote-control car', 20, null]],
  icecream: [['cone', 'Ice cream cone', 4, 'run'], ['sundae', 'Sundae', 8, 'run']],
  arcade: [['tokens', 'Arcade tokens', 5, null]],
  pub: [['lemonade', 'Lemonade', 3, 'run'], ['crisps', 'Packet of crisps', 2, null], ['roast', 'Sunday roast', 14, 'run']],
  restaurant: [['main', 'Main course', 14, 'run'], ['pudding', 'Sticky toffee pudding', 6, 'run'], ['juice', 'Fresh orange juice', 4, 'run']],
  service: [['tow', 'Tow to the nearest Supercharger', 5, 'tow']],   // when your battery runs out
};

// shops along a SHOPS block: 4 on the north side and 4 on the south, numbered along their street
export function shopsOf(i, j) {
  if (kindAt(i, j) !== K.SHOPS && kindAt(i, j) !== K.FLATS) return [];
  const out = [], x0 = blockLo(i), x1 = blockHi(i), z0 = blockLo(j), z1 = blockHi(j);
  const flats = kindAt(i, j) === K.FLATS;
  for (let side = 0; side < 4; side++) {
    if (side % 2) continue;                           // shopfronts face the north and south streets
    for (let n = 0; n < 4; n++) {
      const r = hash(i * 7 + side, j * 13 + n, 31);
      if (flats && r < 0.5) continue;
      const cat = pickCat(hash(i, j, side * 4 + n + 100));
      const C = SHOP_CATS[cat];
      const t = (n + 0.5) / 4;
      let x, z, ry, street, along, k;
      // side 0: north (faces -z), 1: east (+x), 2: south (+z), 3: west (-x)
      if (side === 0) { x = x0 + t * (x1 - x0); z = z0 + 1.2; ry = Math.PI; k = j; street = streetNameOf('ew', j, i); along = x; }
      else if (side === 2) { x = x0 + t * (x1 - x0); z = z1 - 1.2; ry = 0; k = j + 1; street = streetNameOf('ew', j + 1, i); along = x; }
      else if (side === 1) { x = x1 - 1.2; z = z0 + t * (z1 - z0); ry = Math.PI / 2; k = i + 1; street = streetNameOf('ns', i + 1, j); along = z; }
      else { x = x0 + 1.2; z = z0 + t * (z1 - z0); ry = -Math.PI / 2; k = i; street = streetNameOf('ns', i, j); along = z; }
      const num = numberOn(along, side === 0 || side === 3);
      const name = C.names[Math.floor(hash(i, j, side * 4 + n + 200) * C.names.length)];
      out.push({ id: `s${i}.${j}.${side}.${n}`, kind: 'shop', cat, icon: C.icon, name, label: C.label, x, z, ry, side, slot: n, num, street, district: districtAt(i, j)[0], address: `${num} ${street}` });
    }
  }
  return out;
}
// house numbers: odd on one side of the street, even on the other, rising along it
function numberOn(along, odd) { const n = Math.max(0, Math.floor((along + HALF) / 9)) % 240; return n * 2 + (odd ? 1 : 2); }
export const HOUSES_PER_SIDE = 6;
export function housesOf(i, j) {
  if (kindAt(i, j) !== K.HOUSES) return [];
  const out = [], x0 = blockLo(i), x1 = blockHi(i), z0 = blockLo(j), z1 = blockHi(j);
  for (let side = 0; side < 4; side++) for (let n = 0; n < HOUSES_PER_SIDE; n++) {
    const t = (n + 0.5) / HOUSES_PER_SIDE * 0.8 + 0.1;
    let x, z, ry, street, along;
    if (side === 0) { x = x0 + t * (x1 - x0); z = z0 + 1.6; ry = Math.PI; street = streetNameOf('ew', j, i); along = x; }
    else if (side === 2) { x = x0 + t * (x1 - x0); z = z1 - 1.6; ry = 0; street = streetNameOf('ew', j + 1, i); along = x; }
    else if (side === 1) { x = x1 - 1.6; z = z0 + t * (z1 - z0); ry = Math.PI / 2; street = streetNameOf('ns', i + 1, j); along = z; }
    else { x = x0 + 1.6; z = z0 + t * (z1 - z0); ry = -Math.PI / 2; street = streetNameOf('ns', i, j); along = z; }
    const num = numberOn(along, side === 0 || side === 3);
    out.push({ id: `h${i}.${j}.${side}.${n}`, kind: 'house', i, j, side, slot: n, x, z, ry, num, street, district: districtAt(i, j)[0], address: `${num} ${street}` });
  }
  return out;
}
// your home: picked from your friend code, so it's the same on every device and friends can find it
export function homeOf(code, move = 0) {
  const R = rng(strHash(String(code || 'guest')) + move * 7919);
  for (let t = 0; t < 400; t++) {
    const i = 3 + Math.floor(R() * (N - 6)), j = 3 + Math.floor(R() * (N - 6));
    if (kindAt(i, j) !== K.HOUSES) continue;
    const hs = housesOf(i, j); return hs[Math.floor(R() * hs.length)];
  }
  return housesOf(...findKind(K.HOUSES, 40, 40))[0];
}
// districts you can live in (the ones with houses), and a house in the one you pick
export const HOME_AREAS = DISTRICTS.map(([name, , , kind]) => { let n = 0; for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) if (KIND[i * N + j] === K.HOUSES && districtAt(i, j)[0] === name) n++; return { name, kind, blocks: n }; }).filter(d => d.blocks > 0).sort((a, b) => a.name.localeCompare(b.name));
export function homeIn(code, district, move = 0) {
  const blocks = [];
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) if (KIND[i * N + j] === K.HOUSES && districtAt(i, j)[0] === district) blocks.push([i, j]);
  if (!blocks.length) return homeOf(code, move);
  const R = rng(strHash(String(code || 'guest') + '|' + district) + move * 131);
  const [i, j] = blocks[Math.floor(R() * blocks.length)], hs = housesOf(i, j);
  return hs[Math.floor(R() * hs.length)];
}
function findKind(kind, i0, j0) { for (let r = 0; r < N; r++) for (let i = i0 - r; i <= i0 + r; i++) for (let j = j0 - r; j <= j0 + r; j++) if (kindAt(i, j) === kind) return [i, j]; return [0, 0]; }
// where to stop the car outside a door: in the left-hand lane of the street it faces
export function kerbOf(p) {
  const off = 5;                    // door is ~1.5 m inside the pavement; stop ~3.4 m out from the kerb, in the lane
  if (p.side === 0) return { x: p.x, z: p.z - off };
  if (p.side === 2) return { x: p.x, z: p.z + off };
  if (p.side === 1) return { x: p.x + off, z: p.z };
  return { x: p.x - off, z: p.z };
}
// ---------- buildings you can walk into: office towers and blocks of flats ----------
const B_NAMES = ['Meridian', 'Aldgate', 'Sovereign', 'Riverside', 'Paternoster', 'Cheapside', 'Broadgate', 'Lancaster', 'Marlborough', 'Wellington', 'Kingsgate', 'Exchange', 'Bishopsgate', 'Albion', 'Victoria', 'Regency', 'Monument', 'Embassy', 'Castle', 'Portland', 'Clarence', 'Trinity', 'Sterling', 'Beacon'];
const B_KIND = ['House', 'Tower', 'Place', 'Court', 'Plaza', 'Square', 'Point', 'Gate'];
const COMPANIES = ['Nimbus Bank', 'Orbit Media', 'Kestrel Insurance', 'Lumen Labs', 'Thames Capital', 'Brightwave Studios', 'Northstar Law', 'Pixel & Co', 'Granite Engineering', 'Juniper Health', 'Atlas Shipping', 'Copperfield Publishing', 'Halcyon Games', 'Mosaic Design', 'Vantage Energy', 'Quill & Ink', 'Redline Motors', 'Seabird Airlines', 'PARTYVERSE HQ', 'Cobalt Robotics'];
const F_NAMES = ['Barbican', 'Trellick', 'Balfron', 'Keeling', 'Brunswick', 'Golden Lane', 'Alexandra', 'Dawson', 'Silchester', 'Lillington', 'Churchill', 'Dolphin', 'Pullman', 'Kensal', 'Hallfield', 'Spa Green'];
export function buildingOf(i, j) {
  const k = kindAt(i, j);
  if (k === K.TOWER) {
    const h = hash(i, j, 81), n = B_NAMES[Math.floor(h * B_NAMES.length)], t = B_KIND[Math.floor(hash(i, j, 82) * B_KIND.length)];
    return { cat: 'corporate', name: `${n} ${t}`, company: COMPANIES[Math.floor(hash(i, j, 83) * COMPANIES.length)], floors: 12 + Math.floor(hash(i, j, 84) * 30) };
  }
  if (k === K.FLATS) return { cat: 'flats', name: `${F_NAMES[Math.floor(hash(i, j, 85) * F_NAMES.length)]} House`, floors: 4 + Math.floor(hash(i, j, 86) * 10) };
  return null;
}
// the front door of an office or flats block nearest to you (one in the middle of each side), within r metres
export function buildingDoorNear(x, z, r = 4) {
  const i = cellOf(x), j = cellOf(z); let best = null;
  for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
    const bi = i + di, bj = j + dj; if (bi < 0 || bj < 0 || bi >= N || bj >= N) continue;
    const b = buildingOf(bi, bj); if (!b) continue;
    const x0 = blockLo(bi), x1 = blockHi(bi), z0 = blockLo(bj), z1 = blockHi(bj), mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
    const doors = [[mx, z0 + 1.6, 0, Math.PI, 'ew', bj], [x1 - 1.6, mz, 1, Math.PI / 2, 'ns', bi + 1], [mx, z1 - 1.6, 2, 0, 'ew', bj + 1], [x0 + 1.6, mz, 3, -Math.PI / 2, 'ns', bi]];
    for (const [dx, dz, side, ry, axis, kk] of doors) {
      const d = Math.hypot(dx - x, dz - z); if (d > r || (best && d >= best.d)) continue;
      const street = streetNameOf(axis, kk, axis === 'ew' ? bi : bj), num = 1 + Math.floor(hash(bi, bj, side) * 60);
      best = { id: `b${bi}.${bj}.${side}`, kind: 'building', cat: b.cat, i: bi, j: bj, side, x: dx, z: dz, ry, d,
        name: b.cat === 'corporate' ? `${b.company}, ${b.name}` : b.name, icon: b.cat === 'corporate' ? '🏢' : '🏬',
        label: b.cat === 'corporate' ? `${b.floors} floors · ${num} ${street}` : `Flats · ${num} ${street}`, floors: b.floors, company: b.company, building: b.name, address: `${num} ${street}` };
    }
  }
  return best;
}
// the nearest office tower's front door (for office work)
export function officeNear(x, z) {
  const ci = cellOf(x), cj = cellOf(z);
  for (let r = 0; r < 24; r++) {
    let best = null;
    for (let di = -r; di <= r; di++) for (let dj = -r; dj <= r; dj++) {
      if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
      const i = ci + di, j = cj + dj; if (i < 0 || j < 0 || i >= N || j >= N || kindAt(i, j) !== K.TOWER) continue;
      const x0 = blockLo(i), x1 = blockHi(i), z0 = blockLo(j), z1 = blockHi(j), mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
      for (const [dx, dz] of [[mx, z0 + 1.6], [x1 - 1.6, mz], [mx, z1 - 1.6], [x0 + 1.6, mz]]) { const d = buildingDoorNear(dx, dz, 0.5); const q = d && Math.hypot(d.x - x, d.z - z); if (d && (!best || q < best.q)) best = { ...d, q }; }
    }
    if (best) return best;
  }
  return null;
}
// the house whose front door is nearest (on a street of terraced houses), within r metres
export function houseDoorNear(x, z, r = 3.5) {
  const i = cellOf(x), j = cellOf(z); let best = null;
  for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
    const bi = i + di, bj = j + dj; if (bi < 0 || bj < 0 || bi >= N || bj >= N) continue;
    for (const h of housesOf(bi, bj)) { const d = Math.hypot(h.x - x, h.z - z); if (d < r && (!best || d < best.d)) best = { ...h, d }; }
  }
  return best;
}
// a landmark/workplace as a place, with its door on the south side of its block
export function landmarkPlace(L) {
  const x = blockAt(L.i), z = blockHi(L.j) - 1.2;
  const street = streetNameOf('ew', L.j + 1, L.i);
  return { id: 'L' + L.id, kind: 'landmark', cat: L.cat, icon: { landmark: '🏛️', jobcentre: '💼', depot: '📦', taxi: '🚕', post: '✉️', bus: '🚌' }[L.cat] || '📍', name: L.name, label: { landmark: 'Landmark', jobcentre: 'Job Centre', depot: 'Parcel depot', taxi: 'Taxi rank', post: 'Post office', bus: 'Bus garage' }[L.cat], x, z, ry: 0, side: 2, num: numberOn(x, false), street, district: districtAt(L.i, L.j)[0], address: `${street}, ${districtAt(L.i, L.j)[0]}`, lm: L.id };
}
export function chargerPlace(i, j) {
  const x = blockAt(i), z = blockAt(j), street = streetNameOf('ew', j + 1, i);
  return { id: `c${i}.${j}`, kind: 'charger', cat: 'supercharger', icon: '⚡', name: `Supercharger ${districtAt(i, j)[0]}`, label: 'Supercharger', x, z: blockHi(j) - 1.2, ry: 0, side: 2, street, district: districtAt(i, j)[0], address: `${street}, ${districtAt(i, j)[0]}`, i, j };
}
// the charging bays of a Supercharger block: 2 rows of 8 stalls, open to the south street
export function stallsOf(i, j) {
  const cx = blockAt(i), cz = blockAt(j), out = [];
  for (let n = 0; n < 8; n++) for (const r of [-1, 1]) out.push({ x: cx - 16.8 + n * 4.8, z: cz + r * 8, ry: r > 0 ? 0 : Math.PI });
  return out;
}
export function parkPlace(name) {
  const P = PARKS.find(p => p[0] === name); if (!P) return null;
  const [, i0, j0, i1, j1] = P, x = (blockAt(i0) + blockAt(i1)) / 2, z = blockHi(j1) - 1.2;
  return { id: 'P' + name, kind: 'park', cat: 'park', icon: '🌳', name, label: 'Park', x, z, ry: 0, side: 2, street: streetNameOf('ew', j1 + 1, i0), district: districtAt(i0, j0)[0], address: districtAt(i0, j0)[0] };
}
// every place in a block
export function placesIn(i, j) {
  const k = kindAt(i, j), t = TUBE_PLACES?.find(p => p.tube && TUBE_BY_ID[p.tube].i === i && TUBE_BY_ID[p.tube].j === j);
  if (t) return [t, ...placesIn0(i, j, k)];
  return placesIn0(i, j, k);
}
function placesIn0(i, j, k) {
  if (k === K.SHOPS || k === K.FLATS) return shopsOf(i, j);
  if (k === K.LANDMARK) return [landmarkPlace(landmarkAt(i, j))];
  if (k === K.CHARGE) return [chargerPlace(i, j)];
  return [];
}
// nearest places of a category (or all), searching outwards block by block
export function placesNear(x, z, cat = null, want = 8, maxR = 40) {
  const ci = Math.max(0, Math.min(N - 1, cellOf(x))), cj = Math.max(0, Math.min(N - 1, cellOf(z)));
  const found = [];
  for (let r = 0; r <= maxR; r++) {
    for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) {
      if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r) continue;
      if (i < 0 || j < 0 || i >= N || j >= N) continue;
      for (const p of placesIn(i, j)) if (!cat || p.cat === cat) found.push(p);
    }
    if (found.length >= want && r > 2) break;
  }
  for (const p of found) p.dist = Math.hypot(p.x - x, p.z - z);
  return found.sort((a, b) => a.dist - b.dist).slice(0, want);
}

export const LANDMARK_PLACES = LANDMARKS.map(landmarkPlace);
export const PARK_PLACES = PARKS.map(p => parkPlace(p[0]));

// ---------- jobs ----------
// where: a kind of workplace landmark; shop: the nearest shop of that type (or Supercharger); foot: done on foot
export const JOBS = {
  delivery: { id: 'delivery', icon: '📦', name: 'Delivery driver', where: 'depot', desc: 'Collect parcels at a Parcel Depot and drive them to customers\u2019 front doors.', stops: 4 },
  taxi: { id: 'taxi', icon: '🚕', name: 'Taxi driver', where: 'taxi', desc: 'Pick up passengers waiting at the kerb and drive them where they want to go.', stops: 3 },
  postie: { id: 'postie', icon: '✉️', name: 'Postal worker', where: 'post', foot: true, desc: 'Deliver letters on foot to houses near your Post Office.', stops: 5 },
  bus: { id: 'bus', icon: '🚌', name: 'Bus driver', where: 'bus', desc: 'Drive a route from the Bus Garage, stopping at each bus stop to pick people up.', stops: 6 },
  pizza: { id: 'pizza', icon: '🍕', name: 'Pizza delivery', shop: 'pizza', desc: 'Collect hot pizzas from a pizzeria and get them to the door before they go cold.', stops: 3 },
  barista: { id: 'barista', icon: '☕', name: 'Barista', shop: 'cafe', foot: true, desc: 'Make coffee at a café, then walk the orders round to the shops and offices nearby.', stops: 4 },
  tour: { id: 'tour', icon: '📸', name: 'Tour guide', where: 'landmark', desc: 'Start at any sight and drive your tourists round three more of the city\u2019s landmarks.', stops: 3 },
  tech: { id: 'tech', icon: '🔧', name: 'Supercharger engineer', shop: 'supercharger', desc: 'Drive between Superchargers and fix the stalls that have stopped working.', stops: 3 },
  dogs: { id: 'dogs', icon: '🐕', name: 'Dog walker', where: 'park', foot: true, desc: 'Collect a dog from its owner, walk it to the park and bring it home again.', stops: 3 },
  office: { id: 'office', icon: '💼', name: 'Office worker', where: 'office', foot: true, desc: 'Work for a company in an office tower: check in, take the lift to your desk and get through your tasks.', stops: 4 },
};
// the tasks an office shift is made of (the work screen for each is drawn by the game)
export const OFFICE_TASKS = [['emails', '📧', 'Answer your emails'], ['report', '📊', 'Type up the sales report'], ['bug', '💻', 'Fix a bug in the app'], ['call', '📞', 'Take a call from a client'], ['logo', '🎨', 'Design a new logo'], ['meeting', '🗓️', 'Sit in on the team meeting']];
const near = (list, x, z) => list.filter(Boolean).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
export function workplaceOf(job, x, z) {
  const J = JOBS[job]; if (!J) return null;
  if (J.shop) return placesNear(x, z, J.shop, 1, 60)[0] || null;
  if (J.where === 'park') return near(PARK_PLACES, x, z);
  if (J.where === 'office') return officeNear(x, z);
  return near(LANDMARK_PLACES.filter(p => p.cat === J.where), x, z);
}
// a random house within r blocks of a point (server picks stops with Math.random)
export function randomHouseNear(x, z, rMin, rMax, rand = Math.random) {
  const ci = cellOf(x), cj = cellOf(z);
  for (let t = 0; t < 300; t++) {
    const a = rand() * Math.PI * 2, r = rMin + rand() * (rMax - rMin);
    const i = Math.round(ci + Math.cos(a) * r), j = Math.round(cj + Math.sin(a) * r);
    const hs = housesOf(i, j); if (hs.length) return hs[Math.floor(rand() * hs.length)];
  }
  return null;
}
export function randomShopNear(x, z, rMin, rMax, rand = Math.random) {
  const ci = cellOf(x), cj = cellOf(z);
  for (let t = 0; t < 300; t++) {
    const a = rand() * Math.PI * 2, r = rMin + rand() * (rMax - rMin);
    const i = Math.round(ci + Math.cos(a) * r), j = Math.round(cj + Math.sin(a) * r);
    const ps = placesIn(i, j).filter(p => p.kind === 'shop' || p.kind === 'landmark'); if (ps.length) return ps[Math.floor(rand() * ps.length)];
  }
  return null;
}

// ---------- collectibles ----------
// coins sit in the lanes: id -> segment + slot. Sky rings float above crossings for the flying Roadster.
const SEGS = 2 * (N + 1) * N;
export const COIN_COUNT = SEGS * 3;
export const RING_FROM = COIN_COUNT;
export const RING_COUNT = (N + 1) * (N + 1);
export const DROP_FROM = RING_FROM;            // no separate delivery beacons any more: deliveries are a job
export function coinPos(id) {
  const slot = id % 3, s = Math.floor(id / 3), axis = s >= SEGS / 2 ? 1 : 0, q = s % (SEGS / 2), k = Math.floor(q / N), seg = q % N;
  if (axis === 0 ? !vSeg(k, seg) : !hSeg(k, seg)) return null;
  const t = [0.28, 0.5, 0.72][slot], along = roadAt(seg) + (roadAt(seg + 1) - roadAt(seg)) * t, lane = ((seg + k + slot) % 2 ? 1 : -1) * LANE;
  return axis === 0 ? [roadAt(k) + lane, 1.1, along] : [along, 1.1, roadAt(k) + lane];
}
export function ringPos(id) { const k = Math.floor(id / (N + 1)), m = id % (N + 1); return [roadAt(k) + (hash(k, m, 5) - 0.5) * 6, 18 + hash(k, m, 6) * 50, roadAt(m) + (hash(k, m, 8) - 0.5) * 6]; }
export function spotPos(id) { return id >= RING_FROM ? ringPos(id - RING_FROM) : coinPos(id); }
// array-like view so existing code can say spots[id]
export const CITY_SPOTS = new Proxy({}, { get: (t, k) => k === 'length' ? RING_FROM + RING_COUNT : typeof k === 'string' && /^\d+$/.test(k) ? spotPos(+k) : undefined });
// a random coin / ring id near a point
export function spotNear(kind, x, z, rBlocks, rand = Math.random) {
  for (let t = 0; t < 40; t++) {
    const k = Math.max(0, Math.min(N, nearestRoad(x) + Math.round((rand() - 0.5) * 2 * rBlocks)));
    const m = Math.max(0, Math.min(N, nearestRoad(z) + Math.round((rand() - 0.5) * 2 * rBlocks)));
    if (kind === 'ring') { if (hSeg(m, k) || vSeg(k, m)) return RING_FROM + k * (N + 1) + m; continue; }
    const axis = rand() < 0.5 ? 0 : 1, seg = axis === 0 ? m : k, road = axis === 0 ? k : m;
    if (seg >= N) continue;
    const id = ((axis * (SEGS / 2) + road * N + seg) * 3) + Math.floor(rand() * 3);
    if (coinPos(id)) return id;
  }
  return null;
}

// spawn: outside your home if you have one, otherwise on the avenue by Central Station
export const CITY_SPAWN = { x: roadAt(48) - LANE, z: roadAt(30) + 20, ry: 0 };
export const RAMPS = [];   // stunt ramps: a few on the wide avenues
for (let n = 0; n < 40; n++) {
  const k = 8 * (1 + Math.floor(hash(n, 1, 77) * 13)), b = Math.floor(hash(n, 2, 77) * N), along = blockAt(b);
  if (!vSeg(k, b) || isBridge(k, b)) continue;
  RAMPS.push({ x: roadAt(k) + (hash(n, 3, 77) < 0.5 ? 5 : -5), z: along, ry: hash(n, 4, 77) < 0.5 ? 0 : Math.PI });
}

// ---------- address search ----------
// every street name in the city, with the block sides that face it
let STREETS = null;
function streetIndex() {
  if (STREETS) return STREETS;
  STREETS = new Map();
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    if (isWater(i, j)) continue;
    const names = [streetNameOf('ew', j, i), streetNameOf('ns', i + 1, j), streetNameOf('ew', j + 1, i), streetNameOf('ns', i, j)];
    names.forEach((name, side) => { const key = name.toLowerCase(); let e = STREETS.get(key); if (!e) { e = { name, list: [] }; STREETS.set(key, e); } e.list.push([i, j, side]); });
  }
  return STREETS;
}
// a point on the street a block side faces
function streetPoint(i, j, side) {
  if (side === 0) return { x: blockAt(i), z: roadAt(j) };
  if (side === 2) return { x: blockAt(i), z: roadAt(j + 1) };
  if (side === 1) return { x: roadAt(i + 1), z: blockAt(j) };
  return { x: roadAt(i), z: blockAt(j) };
}
// "372 Regent Walk", "372 regent walk, hackney" or just "Regent Walk"
export function searchAddress(q, max = 12) {
  q = String(q || '').trim().toLowerCase().replace(/\s+/g, ' ').replace(/\./g, '');
  const ABBR = { st: 'street', rd: 'road', ln: 'lane', pl: 'place', cres: 'crescent', gdns: 'gardens', tce: 'terrace', terr: 'terrace', sq: 'square', wy: 'way' };
  q = q.replace(/\b(st|rd|ln|pl|cres|gdns|tce|terr|sq|wy)\b(?=\s*(,|$))/g, (w) => ABBR[w]);
  const [main, area] = q.split(',').map(s => s.trim());
  const m = /^(\d+)[a-z]?\s+(.+)$/.exec(main || '');
  const num = m ? +m[1] : null, st = (m ? m[2] : main || '').replace(/^no\.?\s*/, '');
  if (st.length < 3) return [];
  const homes = [], streets = [];
  for (const [key, { name, list }] of streetIndex()) {
    if (!key.includes(st)) continue;
    const here = area ? list.filter(([i, j]) => districtAt(i, j)[0].toLowerCase().includes(area)) : list;
    if (!here.length) continue;
    if (num != null) for (const [i, j, side] of here) {
      for (const p of [...housesOf(i, j), ...shopsOf(i, j)]) {
        if (p.side !== side || p.num !== num || p.street !== name) continue;
        homes.push(p.kind === 'house' ? { ...p, icon: '🏡', name: p.address, label: 'House' } : { ...p, label: `${p.label} · ${p.address}` });
      }
    }
    // one result per stretch of the street in each district
    const byD = new Map();
    for (const e of here) { const d = districtAt(e[0], e[1])[0]; if (!byD.has(d)) byD.set(d, []); byD.get(d).push(e); }
    for (const [d, es] of byD) { const [i, j, side] = es[Math.floor(es.length / 2)]; streets.push({ kind: 'street', id: `st${key}${d}`, icon: '🛣️', name, label: 'Street', district: d, address: '', ...streetPoint(i, j, side), exact: key === st }); }
  }
  streets.sort((a, b) => b.exact - a.exact);
  return [...homes, ...streets].slice(0, max);
}

// ---------- the Underground ----------
// stations: [id, name, block i, block j]. The entrance stands on the north-west corner of the block.
export const TUBE_LINES = {
  central: { name: 'Central', color: '#DC241F' }, northern: { name: 'Northern', color: '#000000' }, victoria: { name: 'Victoria', color: '#0098D4' },
  jubilee: { name: 'Jubilee', color: '#A0A5A9' }, piccadilly: { name: 'Piccadilly', color: '#003688' }, district: { name: 'District', color: '#00782A' },
  circle: { name: 'Circle', color: '#FFD300' }, elizabeth: { name: 'Elizabeth', color: '#6950A1' },
};
const ST = [
  ['westminster', 'Westminster', 45, 60], ['waterloo', 'Waterloo', 52, 70], ['londonbridge', 'London Bridge', 62, 70], ['bank', 'Bank', 63, 51],
  ['towerhill', 'Tower Hill', 70, 58], ['oxfordcircus', 'Oxford Circus', 42, 44], ['piccadilly', 'Piccadilly Circus', 47, 49], ['leicester', 'Leicester Square', 49, 51],
  ['bondst', 'Bond Street', 37, 44], ['marblearch', 'Marble Arch', 34, 45], ['nottinghill', 'Notting Hill Gate', 16, 40], ['southken', 'South Kensington', 24, 55],
  ['victoria', 'Victoria', 39, 58], ['kingscross', 'King\u2019s Cross St Pancras', 54, 31], ['euston', 'Euston', 47, 31], ['camden', 'Camden Town', 44, 21],
  ['kentish', 'Kentish Town', 51, 9], ['hampstead', 'Hampstead', 31, 7], ['angel', 'Angel', 62, 28], ['highbury', 'Highbury & Islington', 68, 21],
  ['liverpoolst', 'Liverpool Street', 70, 46], ['bethnal', 'Bethnal Green', 88, 33], ['stratford', 'Stratford', 105, 37], ['bowroad', 'Bow Road', 100, 50],
  ['canarywharf', 'Canary Wharf', 95, 57], ['northgreenwich', 'North Greenwich', 90, 78], ['bermondsey', 'Bermondsey', 76, 73], ['elephant', 'Elephant & Castle', 58, 80],
  ['stockwell', 'Stockwell', 46, 86], ['brixton', 'Brixton', 50, 96], ['clapham', 'Clapham Common', 30, 100], ['battersea', 'Battersea Power Station', 34, 84],
  ['sloane', 'Sloane Square', 28, 66], ['fulham', 'Fulham Broadway', 8, 71], ['paddington', 'Paddington', 22, 40], ['bakerst', 'Baker Street', 34, 36],
];
const LINE_SEQ = {
  central: [['nottinghill', 'marblearch', 'bondst', 'oxfordcircus', 'bank', 'liverpoolst', 'bethnal', 'stratford']],
  northern: [['hampstead', 'kentish', 'camden', 'euston', 'kingscross', 'angel', 'bank', 'londonbridge', 'elephant', 'stockwell', 'clapham'], ['euston', 'leicester', 'waterloo', 'elephant'], ['stockwell', 'battersea']],
  victoria: [['brixton', 'stockwell', 'victoria', 'oxfordcircus', 'euston', 'kingscross', 'highbury']],
  jubilee: [['bakerst', 'bondst', 'westminster', 'waterloo', 'londonbridge', 'bermondsey', 'canarywharf', 'northgreenwich', 'stratford']],
  piccadilly: [['southken', 'piccadilly', 'leicester', 'kingscross']],
  district: [['fulham', 'southken', 'sloane', 'victoria', 'westminster', 'towerhill', 'bowroad'], ['nottinghill', 'southken']],
  circle: [['paddington', 'bakerst', 'kingscross', 'liverpoolst', 'towerhill', 'westminster', 'victoria', 'sloane', 'southken', 'nottinghill', 'paddington']],
  elizabeth: [['paddington', 'bondst', 'liverpoolst', 'canarywharf'], ['liverpoolst', 'stratford']],
};
export const TUBE = ST.map(([id, name, i0, j0]) => {
  let i = i0, j = j0; while (isWater(i, j)) j += j >= riverRow(i) ? 1 : -1;
  const x = blockLo(i) + 1.6, z = blockLo(j) + 1.6;
  return { id, name, i, j, x, z, lines: Object.keys(LINE_SEQ).filter(l => LINE_SEQ[l].some(seq => seq.includes(id))) };
});
export const TUBE_BY_ID = Object.fromEntries(TUBE.map(s => [s.id, s]));
export const TUBE_SEQ = LINE_SEQ;
export const tubeAt = (i, j) => TUBE.find(s => s.i === i && s.j === j) || null;
// stops between two stations (fewest stops, any lines) and the lines to take
export function tubeTrip(a, b) {
  if (a === b) return { stops: 0, lines: [] };
  // cheapest route over (station, line) states: each stop costs 1, each change of line costs 3
  const adj = new Map(); const add = (u, v, l) => { if (!adj.has(u)) adj.set(u, []); adj.get(u).push([v, l]); };
  for (const [l, seqs] of Object.entries(LINE_SEQ)) for (const seq of seqs) for (let k = 1; k < seq.length; k++) { add(seq[k - 1], seq[k], l); add(seq[k], seq[k - 1], l); }
  const best = new Map(), open = [[0, 0, a, null, null]];   // [cost, stops, station, line, prevKey]
  const back = new Map();
  while (open.length) {
    open.sort((x, y) => x[0] - y[0]);
    const [cost, stops, u, line, prev] = open.shift(), key = u + '|' + line;
    if (best.has(key)) continue; best.set(key, cost); back.set(key, prev);
    if (u === b) {
      const lines = []; for (let k = key; k; k = back.get(k)) { const l = k.split('|')[1]; if (l !== 'null' && lines[0] !== l) lines.unshift(l); }
      return { stops, lines };
    }
    for (const [v, l] of adj.get(u) || []) { const c = cost + 1 + (line && l !== line ? 3 : 0); if (!best.has(v + '|' + l)) open.push([c, stops + 1, v, l, key]); }
  }
  return null;
}
export function tubePlace(s) { return { id: 'T' + s.id, kind: 'tube', cat: 'tube', icon: '🚇', name: `${s.name} station`, label: s.lines.map(l => TUBE_LINES[l].name).join(', '), x: s.x, z: s.z, side: 0, street: streetNameOf('ew', s.j, s.i), district: districtAt(s.i, s.j)[0], address: `${streetNameOf('ew', s.j, s.i)}, ${districtAt(s.i, s.j)[0]}`, tube: s.id }; }
export const TUBE_PLACES = TUBE.map(tubePlace);
