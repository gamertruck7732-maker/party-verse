// City Drive layout, shared by the client (to build the city) and the server (to place and check coins).
// No three.js in here. Everything is derived from fixed numbers so every client builds the same city.

export const BLOCKS = 6;          // blocks per side
export const BLOCK = 40;          // block size (metres)
export const ROAD = 14;           // road width
export const PITCH = BLOCK + ROAD;
export const HALF = (BLOCKS * PITCH + ROAD) / 2;       // city half-extent, roads run along the edges too
export const LANE = 3.4;          // lane offset from a road's centre line

// centre line coordinate of road k (0..BLOCKS) on either axis
export const roadAt = (k) => -HALF + ROAD / 2 + k * PITCH;
// centre of block (i, j)
export const blockAt = (i) => roadAt(i) + ROAD / 2 + BLOCK / 2;

// deterministic pseudo-random, so the layout is the same everywhere
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

// what sits on each block: buildings, a park, a plaza with ramps, or the charging hub
export const BLOCK_KIND = (() => {
  const R = rng(9137), kinds = [];
  for (let i = 0; i < BLOCKS; i++) for (let j = 0; j < BLOCKS; j++) {
    let k = 'tower';
    if ((i === 2 || i === 3) && (j === 2 || j === 3)) k = i === 2 && j === 2 ? 'hub' : i === 3 && j === 3 ? 'plaza' : 'park';
    else if (R() < 0.16) k = 'park';
    else if (R() < 0.1) k = 'plaza';
    kinds.push({ i, j, k, seed: Math.floor(R() * 1e6) });
  }
  return kinds;
})();

// stunt ramps out on the roads (x, z, heading): drive over them fast for air time
export const RAMPS = (() => {
  const out = [];
  const R = rng(4471);
  for (let n = 0; n < 9; n++) {
    const alongX = R() < 0.5, k = 1 + Math.floor(R() * (BLOCKS - 1)), b = Math.floor(R() * BLOCKS);
    const along = blockAt(b), c = roadAt(k);
    out.push(alongX ? { x: along, z: c, ry: R() < 0.5 ? Math.PI / 2 : -Math.PI / 2 } : { x: c, z: along, ry: R() < 0.5 ? 0 : Math.PI });
  }
  return out;
})();

// coin spots: in lanes along every road, away from intersections and ramps
export const CITY_COINS = (() => {
  const out = [];
  for (let k = 0; k <= BLOCKS; k++) for (let b = 0; b < BLOCKS; b++) {
    for (const t of [-0.32, 0, 0.32]) {
      const along = blockAt(b) + t * BLOCK, c = roadAt(k), lane = (b + k) % 2 ? LANE : -LANE;
      if (RAMPS.some(r => Math.hypot(r.x - along, r.z - c) < 9 || Math.hypot(r.x - c, r.z - along) < 9)) continue;
      out.push([along, 1.1, c + lane]);
      out.push([c - lane, 1.1, along]);
    }
  }
  return out;
})();

// delivery drop-offs: kerb-side at intersections. Worth 5.
export const DROPS = (() => {
  const out = [];
  for (let i = 0; i <= BLOCKS; i++) for (let j = 0; j <= BLOCKS; j++) if ((i + j) % 2 === 0 && !(i === 3 && j === 3)) out.push([roadAt(i) + 5, 1.2, roadAt(j) + 5]);
  return out;
})();

// sky rings: up among the towers, only reachable by the flying Roadster. Worth 3.
export const SKY_RINGS = (() => {
  const out = [], R = rng(2024);
  for (let i = 0; i <= BLOCKS; i++) for (let j = 0; j <= BLOCKS; j++) {
    if (R() < 0.45) continue;
    out.push([roadAt(i) + (R() - 0.5) * 6, 18 + R() * 55, roadAt(j) + (R() - 0.5) * 6]);
  }
  return out;
})();
// all pickup spots in one list for the server: coins, then drops, then sky rings
export const CITY_SPOTS = [...CITY_COINS, ...DROPS, ...SKY_RINGS];
export const DROP_FROM = CITY_COINS.length;
export const RING_FROM = CITY_COINS.length + DROPS.length;
export const CITY_SPAWN = { x: roadAt(3) + LANE, z: roadAt(3) - 12, ry: 0 };
