// Draws the real map for the phone and the minimap, in the colours of a familiar maps app:
// streets and buildings close up, main roads and towns zoomed out, from central London to Reading.
import { RealMap } from './realmap.js';
import { decode } from './mvt.js';
import { prepareTile } from './tiledata.js';
import { TILE, tileOf, tileKey } from './geo.js';

const direct = async (url, tx, ty, z) => { const b = await (await fetch(url)).arrayBuffer(); return { T: prepareTile(tx, ty, decode(new Uint8Array(b), ['transportation', 'transportation_name', 'water', 'landcover', 'park', 'place']), z) }; };
export const lowMap = new RealMap({ zoom: 12, noWorkers: true, loadDirect: direct });     // main roads, ~6 km tiles: long routes and the middle zooms
export const overMap = new RealMap({ zoom: 10, noWorkers: true, loadDirect: direct });    // motorways and towns, ~24 km tiles: the whole region

const COL = { land: '#f2efe9', urban: '#ebe7e0', grass: '#c9e7bf', wood: '#add19e', farm: '#eef0d5', sand: '#f3e7c0', pitch: '#b5dda8', rail: '#e3ddd3', water: '#a9d3e8', building: '#dcd7ce', bstroke: '#cfc9be' };
const ROAD = { motorway: ['#f2b84b', '#d79a2a'], trunk: ['#f8d16a', '#ddb24a'], primary: ['#fde293', '#e3c46f'], secondary: ['#ffffff', '#d6d0c6'], tertiary: ['#ffffff', '#d6d0c6'], minor: ['#ffffff', '#ddd8cf'], service: ['#ffffff', '#e2ddd5'], path: ['#f8f6f2', null], track: ['#f2eee6', null], pier: ['#e8e2d6', null] };

// one canvas per tile, drawn once: `scale` metres per pixel
function tileCanvas(t, scale, detail) {
  const key = 'cv' + scale; if (t[key]) return t[key];
  const T = t.T, size = (T.z === 10 ? 16 : T.z === 12 ? 4 : 1) * TILE, S = Math.ceil(size / scale);
  const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(S, S) : Object.assign(document.createElement('canvas'), { width: S, height: S });
  const x = cv.getContext('2d'), k = 1 / scale;
  x.fillStyle = detail ? COL.urban : COL.land; x.fillRect(0, 0, S, S);
  const poly = (rings) => { x.beginPath(); for (const r of rings) { x.moveTo(r[0] * k, r[1] * k); for (let i = 2; i < r.length; i += 2) x.lineTo(r[i] * k, r[i + 1] * k); x.closePath(); } x.fill('evenodd'); };
  for (const a of T.areas) if (a.k !== 'water') { x.fillStyle = COL[a.k] || COL.grass; poly(a.rings); }
  for (const a of T.areas) if (a.k === 'water') { x.fillStyle = COL.water; poly(a.rings); }
  if (detail) { x.fillStyle = COL.building; x.strokeStyle = COL.bstroke; x.lineWidth = 1; for (const b of T.buildings) { poly(b.rings); } }
  // roads: casing first, then fill, minor to major so big roads sit on top
  const order = ['path', 'track', 'pier', 'service', 'minor', 'tertiary', 'secondary', 'primary', 'trunk', 'motorway'];
  const minW = T.z === 10 ? { motorway: 2.4, trunk: 1.8, primary: 1.2 } : T.z === 12 ? { motorway: 3, trunk: 2.6, primary: 2.2, secondary: 1.8, tertiary: 1.4, minor: 0.8 } : {};
  x.lineCap = 'round'; x.lineJoin = 'round';
  for (const pass of [0, 1]) for (const cls of order) {
    const st = ROAD[cls]; if (!st) continue; if (pass === 0 && !st[1]) continue;
    for (const r of T.roads) {
      if (r.c !== cls) continue;
      const w = Math.max(minW[cls] || 0, r.w * k * (cls === 'path' ? 0.7 : 1.1));
      if (w < 0.35 && T.z === 14) continue;
      x.strokeStyle = pass ? (r.s === 'pedestrian' ? '#fbf9f4' : st[0]) : st[1]; x.lineWidth = pass ? w : w + Math.max(1, w * 0.28);
      x.beginPath(); const p = r.pts; x.moveTo(p[0] * k, p[1] * k); for (let i = 2; i < p.length; i += 2) x.lineTo(p[i] * k, p[i + 1] * k); x.stroke();
    }
  }
  t[key] = cv; return cv;
}

export class MapRender {
  constructor(map, gaz) { this.map = map; this.gaz = gaz; this.onLoad = null; }
  // draw the area centred on (cx, cz), `span` metres across, into a W x W canvas context
  draw(ctx, W, cx, cz, span, opts = {}) {
    const mpp = span / W;                                  // metres per pixel on screen
    const level = mpp < 2.2 ? 14 : mpp < 14 ? 12 : 10;
    const src = level === 14 ? this.map : level === 12 ? lowMap : overMap;
    ctx.fillStyle = COL.land; ctx.fillRect(0, 0, W, W);
    const x0 = cx - span / 2, z0 = cz - span / 2, x1 = cx + span / 2, z1 = cz + span / 2;
    const toPx = (wx, wz) => [(wx - cx) / span * W + W / 2, (wz - cz) / span * W + W / 2];
    const drawFrom = (M, scale, detail, fetch) => {
      const [a, b] = M.tof(x0, z0), [c, d] = M.tof(x1, z1); let missing = 0;
      for (let tx = a; tx <= c; tx++) for (let ty = b; ty <= d; ty++) {
        const t = M.tiles.get(tileKey(tx, ty));
        if (!t) { missing++; if (fetch && !M.pending.has(tileKey(tx, ty) + false)) M.load(tx, ty, false).then(() => this.onLoad?.()).catch(() => {}); continue; }
        const cv = tileCanvas(t, scale, detail), [px, py] = toPx(t.T.x0, t.T.z0), size = M.tsize / span * W;
        ctx.drawImage(cv, px, py, size, size);
      }
      return missing;
    };
    if (level === 14) {
      // fill gaps with the coarser map while detailed tiles load
      drawFrom(lowMap, 6, false, true);
      drawFrom(this.map, 1.5, true, false);
    } else if (level === 12) { drawFrom(overMap, 24, false, true); drawFrom(lowMap, 6, false, true); }
    else drawFrom(overMap, 24, false, true);
    // place names, sized for the zoom
    if (opts.labels !== false && this.gaz) {
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const want = mpp > 40 ? /town|city/ : mpp > 10 ? /town|city|suburb/ : mpp > 3 ? /suburb|village|town|neighbourhood/ : /neighbourhood|suburb|quarter|village/;
      const used = [];
      for (const p of this.gaz.places) {
        if (!want.test(p.c) || p.x < x0 || p.x > x1 || p.z < z0 || p.z > z1) continue;
        const [px, py] = toPx(p.x, p.z); if (used.some(([a, b]) => Math.abs(a - px) < 70 && Math.abs(b - py) < 18)) continue; used.push([px, py]);
        const big = p.c === 'town' || p.c === 'city';
        ctx.font = `${big ? 700 : 600} ${big ? 15 : 12}px "Google Sans Flex", system-ui, sans-serif`;
        ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.fillStyle = big ? '#2b2f36' : '#5b6370'; ctx.strokeText(p.n, px, py); ctx.fillText(p.n, px, py);
      }
    }
    return toPx;
  }
}
