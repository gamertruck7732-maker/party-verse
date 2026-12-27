// The one real map everything shares: in the browser it loads tiles in workers and the place index over
// the network; on the server it fetches and decodes tiles directly and reads the index from disk.
import { RealMap } from './realmap.js';
import { decode } from './mvt.js';
import { prepareTile } from './tiledata.js';
import { SCALE } from './geo.js';

const NODE = typeof window === 'undefined';
export const map = NODE
  ? new RealMap({ noWorkers: true, loadDirect: async (url, tx, ty, z) => { const r = await fetch(url); if (!r.ok && r.status !== 404) throw new Error('tile ' + r.status); const b = r.ok ? await r.arrayBuffer() : new ArrayBuffer(0); return { T: prepareTile(tx, ty, decode(new Uint8Array(b)), z) }; } })
  : new RealMap();
const EMPTY = { places: [], stations: [], landmarks: [], homes: [], areas: [] };
export const gazetteer = (NODE
  ? import('node:fs').then(fs => JSON.parse(fs.readFileSync(new URL('../../data/gazetteer.json', import.meta.url), 'utf8')))
  : fetch('/data/gazetteer.json').then(r => r.json())
).then(g => {
  // the index is saved in real metres; shrink it to the game's scale (geo.js SCALE)
  for (const list of Object.values(g)) if (Array.isArray(list)) for (const o of list) for (const k of ['x', 'z', 'kx', 'kz', 'r']) if (typeof o[k] === 'number') o[k] *= SCALE;
  map.gaz = g; return g;
}).catch(() => (map.gaz = EMPTY));
