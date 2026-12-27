// Real-world coordinates for City Drive.
// The game works in metres: x points east and z points south, with (0, 0) at Trafalgar Square.
// Web Mercator is linear in tile space, so converting between tile pixels and metres is a scale and an offset.
export const ORIGIN = { lat: 51.50806, lon: -0.12806 };          // Trafalgar Square
export const Z = 14, EXTENT = 4096;                              // the zoom the city is built from, and its tile resolution
const R = 6378137, K = Math.cos(ORIGIN.lat * Math.PI / 180);      // metres per mercator metre near London
const W = EXTENT * 2 ** Z;                                         // world width in tile pixels at zoom 14
const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360));
const X0 = ORIGIN.lon * Math.PI / 180, Y0 = mercY(ORIGIN.lat);
// The game's London is a little smaller than the real one, so places feel closer: one real kilometre is
// SCALE km of game road. Positions, tiles and the place index all shrink together; road widths and
// building heights are set in game metres, so they stay full size. Distances are shown in real km.
export const SCALE = 0.85;
export const PX = 2 * Math.PI * R * K / W * SCALE;                 // game metres per tile pixel (about 0.31 m)
export const TILE = PX * EXTENT;                                   // metres per zoom-14 tile (about 1.3 km)

// global tile pixels (zoom 14) <-> game metres
const GX0 = (X0 + Math.PI) / (2 * Math.PI) * W, GY0 = (Math.PI - Y0) / (2 * Math.PI) * W;
export const gxToX = (gx) => (gx - GX0) * PX;
export const gyToZ = (gy) => (gy - GY0) * PX;
export const xToGx = (x) => x / PX + GX0;
export const zToGy = (z) => z / PX + GY0;

export function toLatLon(x, z) {
  const lon = (xToGx(x) / W * 2 * Math.PI - Math.PI) * 180 / Math.PI;
  const y = Math.PI - zToGy(z) / W * 2 * Math.PI;
  return { lat: (2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180 / Math.PI, lon };
}
export function fromLatLon(lat, lon) {
  const gx = (lon * Math.PI / 180 + Math.PI) / (2 * Math.PI) * W, gy = (Math.PI - mercY(lat)) / (2 * Math.PI) * W;
  return { x: gxToX(gx), z: gyToZ(gy) };
}
// which zoom-14 tile a point is in, and where a tile starts in metres
export const tileOf = (x, z) => [Math.floor(xToGx(x) / EXTENT), Math.floor(zToGy(z) / EXTENT)];
export const tileX0 = (tx) => gxToX(tx * EXTENT), tileZ0 = (ty) => gyToZ(ty * EXTENT);
export const tileKey = (tx, ty) => `${tx}/${ty}`;

// the playable area: central London west to Reading, with room either side
export const BOUNDS = (() => {
  const a = fromLatLon(51.70, -1.12), b = fromLatLon(51.30, 0.30);
  return { x0: a.x, z0: a.z, x1: b.x, z1: b.z };
})();
export const inBounds = (x, z) => x > BOUNDS.x0 && x < BOUNDS.x1 && z > BOUNDS.z0 && z < BOUNDS.z1;
