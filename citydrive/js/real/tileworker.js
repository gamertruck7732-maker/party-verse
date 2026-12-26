// Fetches, decodes and builds real-map tiles off the main thread, so driving stays smooth while the city loads.
import { decode } from './mvt.js';
import { prepareTile } from './tiledata.js';
import { meshTile } from './tilemesh.js';

const LAYERS = ['transportation', 'transportation_name', 'building', 'water', 'landcover', 'landuse', 'park', 'poi', 'housenumber', 'place'];
self.onmessage = async (e) => {
  const { id, url, tx, ty, mesh, z = 14 } = e.data;
  try {
    let buf = null;
    for (let tries = 0; tries < 3 && !buf; tries++) {
      try { const r = await fetch(url); if (r.ok) buf = await r.arrayBuffer(); else if (r.status === 404) buf = new ArrayBuffer(0); } catch { await new Promise(r => setTimeout(r, 800 * (tries + 1))); }
    }
    if (!buf) throw new Error('could not load map tile');
    const T = prepareTile(tx, ty, decode(new Uint8Array(buf), LAYERS), z);
    const M = mesh ? meshTile(T) : null;
    const transfer = [];
    if (M) { for (const b of Object.values(M.buckets)) transfer.push(b.p.buffer, b.n.buffer, b.u.buffer, b.c.buffer, b.i.buffer); transfer.push(M.boxes.buffer, M.trees.buffer, M.lamps.buffer, M.postboxes.buffer, M.shelters.buffer); }
    self.postMessage({ id, T, M }, transfer);
  } catch (err) { self.postMessage({ id, err: String(err && err.message || err) }); }
};
