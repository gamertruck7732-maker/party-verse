// A small Mapbox Vector Tile decoder: protobuf in, plain layers out. No dependencies, so it runs
// in the browser, in a worker and on the server.
function Reader(buf) { this.b = buf; this.p = 0; }
Reader.prototype.varint = function () {
  const b = this.b; let v = 0, s = 0, c;
  do { c = b[this.p++]; if (s < 28) v |= (c & 0x7f) << s; else v += (c & 0x7f) * 2 ** s; s += 7; } while (c >= 0x80);
  return v >>> 0 === v ? v : v;
};
Reader.prototype.bytes = function () { const n = this.varint(), s = this.p; this.p += n; return this.b.subarray(s, s + n); };
Reader.prototype.skip = function (wire) { if (wire === 0) this.varint(); else if (wire === 1) this.p += 8; else if (wire === 2) { const n = this.varint(); this.p += n; } else if (wire === 5) this.p += 4; };
const dec = new TextDecoder();
const zz = (n) => (n >>> 1) ^ -(n & 1);

function value(buf) {
  const r = new Reader(buf), dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength); let v = null;
  while (r.p < buf.length) {
    const tag = r.varint(), f = tag >> 3, w = tag & 7;
    if (f === 1) v = dec.decode(r.bytes());
    else if (f === 2) { v = dv.getFloat32(r.p, true); r.p += 4; }
    else if (f === 3) { v = dv.getFloat64(r.p, true); r.p += 8; }
    else if (f === 4 || f === 5) v = r.varint();
    else if (f === 6) v = zz(r.varint());
    else if (f === 7) v = !!r.varint();
    else r.skip(w);
  }
  return v;
}
function packed(buf) { const r = new Reader(buf), out = []; while (r.p < buf.length) out.push(r.varint()); return out; }

// geometry -> array of rings/lines, each a flat [x0, y0, x1, y1, ...] in tile pixels
function geometry(cmds) {
  const out = []; let x = 0, y = 0, cur = null;
  for (let i = 0; i < cmds.length;) {
    const c = cmds[i++], id = c & 7, n = c >> 3;
    if (id === 7) { continue; }
    for (let k = 0; k < n; k++) {
      x += zz(cmds[i++]); y += zz(cmds[i++]);
      if (id === 1) { cur = [x, y]; out.push(cur); } else cur.push(x, y);
    }
  }
  return out;
}

// decode(bytes, want) -> { layerName: { extent, features: [{ type, props, geom }] } }
export function decode(bytes, want = null) {
  const r = new Reader(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)), layers = {};
  while (r.p < r.b.length) {
    const tag = r.varint();
    if (tag >> 3 !== 3) { r.skip(tag & 7); continue; }
    const lb = r.bytes(), lr = new Reader(lb);
    let name = '', extent = 4096; const keys = [], vals = [], feats = [];
    while (lr.p < lb.length) {
      const t = lr.varint(), f = t >> 3;
      if (f === 1) name = dec.decode(lr.bytes());
      else if (f === 2) feats.push(lr.bytes());
      else if (f === 3) keys.push(dec.decode(lr.bytes()));
      else if (f === 4) vals.push(value(lr.bytes()));
      else if (f === 5) extent = lr.varint();
      else lr.skip(t & 7);
    }
    if (want && !want.includes(name)) continue;
    const features = feats.map(fb => {
      const fr = new Reader(fb); let type = 0, tags = [], g = [];
      while (fr.p < fb.length) {
        const t = fr.varint(), f = t >> 3;
        if (f === 2) tags = packed(fr.bytes()); else if (f === 3) type = fr.varint(); else if (f === 4) g = packed(fr.bytes()); else fr.skip(t & 7);
      }
      const props = {}; for (let i = 0; i < tags.length; i += 2) props[keys[tags[i]]] = vals[tags[i + 1]];
      return { type, props, geom: geometry(g) };
    });
    layers[name] = { extent, features };
  }
  return layers;
}

// signed area of a flat ring (positive = outer ring in tile space, where y points down)
export function ringArea(r) { let a = 0; for (let i = 0, n = r.length; i < n; i += 2) { const j = (i + 2) % n; a += r[i] * r[j + 1] - r[j] * r[i + 1]; } return a / 2; }
// group rings into polygons: [[outer, hole, hole], [outer], ...]
export function polygons(rings) {
  const out = []; let cur = null;
  for (const r of rings) { if (r.length < 6) continue; const a = ringArea(r); if (a > 0 || !cur) { cur = [r]; out.push(cur); } else cur.push(r); }
  return out;
}
