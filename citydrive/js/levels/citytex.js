// Procedural textures for City Drive: brick, stucco, Portland stone, glass curtain walls, asphalt, paving,
// slate, grass and water. Each has a colour map, and most a roughness map and a normal map made from a
// height map, so light catches mortar lines, window reveals and paving joints like it does in real life.
import * as THREE from 'three';
import { rng } from './citylayout.js';

const cache = new Map();
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function tex(c, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 16;   // clamped to what the GPU supports
  return t;
}
// normal map from a height canvas (white = high)
function normalFrom(hc, strength = 2) {
  const w = hc.width, h = hc.height, src = hc.getContext('2d').getImageData(0, 0, w, h).data;
  const [c, x] = canvas(w, h), img = x.createImageData(w, h), d = img.data;
  const H = (i, j) => src[(((j + h) % h) * w + ((i + w) % w)) * 4] / 255;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const dx = (H(i + 1, j) - H(i - 1, j)) * strength, dy = (H(i, j + 1) - H(i, j - 1)) * strength;
    const l = Math.hypot(dx, dy, 1), o = (j * w + i) * 4;
    d[o] = (-dx / l * 0.5 + 0.5) * 255; d[o + 1] = (dy / l * 0.5 + 0.5) * 255; d[o + 2] = (1 / l * 0.5 + 0.5) * 255; d[o + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  return tex(c, false);
}
function speckle(x, w, h, amount, R, alpha = 0.12) {
  const img = x.getImageData(0, 0, w, h), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (R() - 0.5) * amount; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  x.putImageData(img, 0, 0); void alpha;
}
function set(key, make) { if (!cache.has(key)) cache.set(key, make()); return cache.get(key); }

// ---------- ground ----------
export const asphalt = () => set('asphalt', () => {
  const S = 512, R = rng(11), [c, x] = canvas(S, S), [hc, hx] = canvas(S, S), [rc, rx] = canvas(S, S);
  x.fillStyle = '#4a4d52'; x.fillRect(0, 0, S, S);
  hx.fillStyle = '#808080'; hx.fillRect(0, 0, S, S);
  rx.fillStyle = '#e6e6e6'; rx.fillRect(0, 0, S, S);
  // patches of newer and older tarmac
  for (let n = 0; n < 14; n++) { const g = 40 + R() * 30; x.fillStyle = `rgba(${g},${g + 2},${g + 6},0.25)`; x.beginPath(); x.ellipse(R() * S, R() * S, 30 + R() * 90, 20 + R() * 60, R() * 3, 0, 7); x.fill(); }
  // aggregate
  for (let n = 0; n < 9000; n++) { const px = R() * S, py = R() * S, v = R(); const g = v < 0.5 ? 40 + R() * 25 : 95 + R() * 60; x.fillStyle = `rgb(${g},${g},${g + 4})`; x.fillRect(px, py, 1 + R() * 1.6, 1 + R() * 1.6); hx.fillStyle = v < 0.5 ? '#6a6a6a' : '#a0a0a0'; hx.fillRect(px, py, 1.5, 1.5); }
  // a few cracks and oil stains
  x.strokeStyle = 'rgba(20,20,22,.5)'; x.lineWidth = 1;
  for (let n = 0; n < 6; n++) { x.beginPath(); let px = R() * S, py = R() * S; x.moveTo(px, py); for (let k = 0; k < 8; k++) { px += (R() - 0.5) * 30; py += (R() - 0.5) * 30; x.lineTo(px, py); } x.stroke(); }
  for (let n = 0; n < 5; n++) { x.fillStyle = 'rgba(15,15,18,.18)'; x.beginPath(); x.ellipse(R() * S, R() * S, 8 + R() * 16, 6 + R() * 10, R() * 3, 0, 7); x.fill(); rx.fillStyle = '#9a9a9a'; }
  speckle(x, S, S, 14, R);
  return { map: tex(c), normalMap: normalFrom(hc, 1.6), roughnessMap: tex(rc, false) };
});
export const paving = () => set('paving', () => {
  const S = 512, R = rng(23), [c, x] = canvas(S, S), [hc, hx] = canvas(S, S), [rc, rx] = canvas(S, S);
  const n = 4, s = S / n;   // 4 x 4 slabs of 0.9 m
  x.fillStyle = '#8e8b85'; x.fillRect(0, 0, S, S); hx.fillStyle = '#303030'; hx.fillRect(0, 0, S, S); rx.fillStyle = '#d8d8d8'; rx.fillRect(0, 0, S, S);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const g = 178 + (R() - 0.5) * 26;
    x.fillStyle = `rgb(${g},${g - 3},${g - 9})`; x.fillRect(i * s + 3, j * s + 3, s - 6, s - 6);
    hx.fillStyle = '#c8c8c8'; hx.fillRect(i * s + 4, j * s + 4, s - 8, s - 8);
    if (R() < 0.3) { x.fillStyle = 'rgba(60,55,50,.08)'; x.fillRect(i * s + 3, j * s + 3, s - 6, s - 6); }
  }
  for (let k = 0; k < 2500; k++) { x.fillStyle = `rgba(0,0,0,${R() * 0.12})`; x.fillRect(R() * S, R() * S, 1.5, 1.5); }
  for (let k = 0; k < 14; k++) { x.fillStyle = 'rgba(40,38,35,.1)'; x.beginPath(); x.arc(R() * S, R() * S, 2 + R() * 4, 0, 7); x.fill(); }   // chewing gum, London's finest
  speckle(x, S, S, 10, R);
  return { map: tex(c), normalMap: normalFrom(hc, 3), roughnessMap: tex(rc, false) };
});
export const grass = () => set('grass', () => {
  const S = 512, R = rng(31), [c, x] = canvas(S, S), [hc, hx] = canvas(S, S);
  x.fillStyle = '#4f7a35'; x.fillRect(0, 0, S, S); hx.fillStyle = '#808080'; hx.fillRect(0, 0, S, S);
  for (let i = 0; i < 4; i++) { x.fillStyle = i % 2 ? 'rgba(255,255,220,.05)' : 'rgba(0,30,0,.06)'; x.fillRect(i * S / 4, 0, S / 4, S); }   // mowing stripes
  for (let k = 0; k < 26000; k++) { const g = R(); x.fillStyle = g < 0.5 ? `rgba(30,70,20,${0.3 + R() * 0.3})` : `rgba(140,180,80,${0.15 + R() * 0.25})`; const px = R() * S, py = R() * S; x.fillRect(px, py, 1, 2 + R() * 3); hx.fillStyle = g < 0.5 ? '#5a5a5a' : '#b0b0b0'; hx.fillRect(px, py, 1, 3); }
  for (let k = 0; k < 40; k++) { x.fillStyle = 'rgba(120,110,60,.12)'; x.beginPath(); x.ellipse(R() * S, R() * S, 6 + R() * 20, 4 + R() * 12, R() * 3, 0, 7); x.fill(); }
  return { map: tex(c), normalMap: normalFrom(hc, 1.2) };
});
export const water = () => set('water', () => {
  const S = 256, R = rng(41), [hc, hx] = canvas(S, S);
  hx.fillStyle = '#808080'; hx.fillRect(0, 0, S, S);
  for (let k = 0; k < 220; k++) { const g = Math.floor(R() * 255); hx.fillStyle = `rgba(${g},${g},${g},.25)`; hx.beginPath(); hx.ellipse(R() * S, R() * S, 10 + R() * 30, 3 + R() * 8, 0.2, 0, 7); hx.fill(); }
  hx.filter = 'blur(2px)'; hx.drawImage(hc, 0, 0); hx.filter = 'none';
  return { normalMap: normalFrom(hc, 3) };
});
export const slate = () => set('slate', () => {
  const S = 256, R = rng(51), [c, x] = canvas(S, S), [hc, hx] = canvas(S, S);
  x.fillStyle = '#3e4349'; x.fillRect(0, 0, S, S); hx.fillStyle = '#202020'; hx.fillRect(0, 0, S, S);
  const rows = 8, h = S / rows, w = S / 6;
  for (let r = 0; r < rows; r++) for (let k = -1; k < 7; k++) {
    const g = 56 + (R() - 0.5) * 18, ox = r % 2 ? w / 2 : 0;
    x.fillStyle = `rgb(${g},${g + 4},${g + 10})`; x.fillRect(k * w + ox + 1, r * h + 1, w - 2, h - 2);
    const hg = 120 + r % 2 * 10; hx.fillStyle = `rgb(${hg},${hg},${hg})`; hx.fillRect(k * w + ox + 1, r * h + 1, w - 2, h - 3);
  }
  speckle(x, S, S, 10, R);
  return { map: tex(c), normalMap: normalFrom(hc, 2) };
});
export const gravelRoof = () => set('gravel', () => {
  const S = 256, R = rng(61), [c, x] = canvas(S, S);
  x.fillStyle = '#6b6d70'; x.fillRect(0, 0, S, S);
  for (let k = 0; k < 9000; k++) { const g = 70 + R() * 80; x.fillStyle = `rgb(${g},${g},${g})`; x.fillRect(R() * S, R() * S, 1.5, 1.5); }
  return { map: tex(c) };
});

// ---------- facades: one tile = one window bay x one storey ----------
// returns {map, normalMap, roughnessMap, bay (m), floor (m)}
function windowSash(x, hx, rx, wx, wy, ww, wh, frame = '#f2efe8', R = Math.random) {
  // reveal
  x.fillStyle = 'rgba(0,0,0,.35)'; x.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);
  hx.fillStyle = '#202020'; hx.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);
  // glass with a sky reflection
  const g = x.createLinearGradient(wx, wy, wx + ww, wy + wh);
  g.addColorStop(0, '#9fb6cc'); g.addColorStop(0.35, '#5e7590'); g.addColorStop(0.7, '#2c3b4e'); g.addColorStop(1, '#46586e');
  x.fillStyle = g; x.fillRect(wx, wy, ww, wh);
  // curtains or blinds in some windows
  if (R() < 0.45) { x.fillStyle = R() < 0.5 ? 'rgba(235,225,205,.5)' : 'rgba(180,60,50,.35)'; x.fillRect(wx + 2, wy + 2, ww * (0.18 + R() * 0.15), wh - 4); x.fillRect(wx + ww * (0.82 - R() * 0.15) - 2, wy + 2, ww * 0.18, wh - 4); }
  rx.fillStyle = '#141414'; rx.fillRect(wx, wy, ww, wh);
  // frame and glazing bars (six over six)
  x.fillStyle = frame; hx.fillStyle = '#a0a0a0'; rx.fillStyle = '#8a8a8a';
  const bar = Math.max(2, ww * 0.045);
  const rects = [[wx, wy, ww, bar * 1.4], [wx, wy + wh - bar * 1.6, ww, bar * 1.6], [wx, wy, bar * 1.4, wh], [wx + ww - bar * 1.4, wy, bar * 1.4, wh], [wx, wy + wh / 2 - bar, ww, bar * 2]];
  for (let k = 1; k < 3; k++) rects.push([wx + ww * k / 3 - bar / 3, wy, bar * 0.7, wh]);
  for (const half of [0, 1]) rects.push([wx, wy + wh * (half * 0.5 + 0.25) - bar / 3, ww, bar * 0.7]);
  for (const r of rects) { x.fillRect(...r); hx.fillRect(...r); rx.fillRect(...r); }
}
function brickWall(x, hx, w, h, base, R, scale = 1) {
  const bw = 23 * scale, bh = 7.6 * scale, m = 1.4 * scale;
  x.fillStyle = '#b8b0a0'; x.fillRect(0, 0, w, h); hx.fillStyle = '#404040'; hx.fillRect(0, 0, w, h);
  for (let r = 0, y = 0; y < h; r++, y += bh) for (let k = -1, xx = (r % 2) * bw / 2 - bw; xx < w; k++, xx += bw) {
    const [hh, s, l] = base; const L = l + (R() - 0.5) * 12, S = s + (R() - 0.5) * 12, H = hh + (R() - 0.5) * 8;
    x.fillStyle = `hsl(${H},${S}%,${L}%)`; x.fillRect(xx + m / 2, y + m / 2, bw - m, bh - m);
    if (R() < 0.08) { x.fillStyle = `hsla(${H},${S}%,${L - 15}%,.5)`; x.fillRect(xx + m / 2, y + m / 2, bw - m, bh - m); }
    hx.fillStyle = '#b4b4b4'; hx.fillRect(xx + m / 2, y + m / 2, bw - m, bh - m);
  }
}
function soot(x, w, h, R, amt = 0.18) {
  const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, `rgba(30,25,20,${amt})`); g.addColorStop(0.4, 'rgba(30,25,20,0)'); g.addColorStop(1, `rgba(30,25,20,${amt * 0.6})`);
  x.fillStyle = g; x.fillRect(0, 0, w, h);
  for (let k = 0; k < 6; k++) { x.fillStyle = `rgba(40,30,20,${0.04 + R() * 0.05})`; x.fillRect(R() * w, 0, 3 + R() * 10, h); }
}
function facade(key, draw, W = 384, H = 352, bay = 3.6, floor = 3.3, nStr = 2.4) {
  return set(key, () => {
    const R = rng(key.length * 97 + key.charCodeAt(0)), [c, x] = canvas(W, H), [hc, hx] = canvas(W, H), [rc, rx] = canvas(W, H);
    rx.fillStyle = '#e8e8e8'; rx.fillRect(0, 0, W, H);
    draw(x, hx, rx, W, H, R);
    return { map: tex(c), normalMap: normalFrom(hc, nStr), roughnessMap: tex(rc, false), bay, floor };
  });
}
export const brickStock = () => facade('brickStock', (x, hx, rx, W, H, R) => {
  brickWall(x, hx, W, H, [36, 34, 58], R); soot(x, W, H, R);
  x.fillStyle = '#e8e0cc'; x.fillRect(W * 0.3, H * 0.86, W * 0.4, H * 0.04); x.fillRect(W * 0.3 - 4, H * 0.18, W * 0.4 + 8, H * 0.05);   // sill, lintel
  windowSash(x, hx, rx, W * 0.32, H * 0.23, W * 0.36, H * 0.62, '#f2efe8', R);
});
export const brickRed = () => facade('brickRed', (x, hx, rx, W, H, R) => {
  brickWall(x, hx, W, H, [8, 48, 36], R); soot(x, W, H, R, 0.12);
  x.fillStyle = '#ddd5c4'; x.fillRect(W * 0.28, H * 0.86, W * 0.44, H * 0.045);
  // arched lintel
  x.fillStyle = '#c9bfa9'; x.beginPath(); x.ellipse(W / 2, H * 0.24, W * 0.21, H * 0.07, 0, Math.PI, 0); x.fill();
  windowSash(x, hx, rx, W * 0.31, H * 0.24, W * 0.38, H * 0.6, '#f4f1ea', R);
});
export const stucco = () => facade('stucco', (x, hx, rx, W, H, R) => {
  x.fillStyle = '#f1ece2'; x.fillRect(0, 0, W, H); hx.fillStyle = '#909090'; hx.fillRect(0, 0, W, H);
  for (let y = H * 0.94; y < H; y += 6) { x.fillStyle = 'rgba(0,0,0,.05)'; x.fillRect(0, y, W, 1); }
  x.fillStyle = '#e6dfd1'; x.fillRect(0, H * 0.93, W, H * 0.07); hx.fillStyle = '#b0b0b0'; hx.fillRect(0, H * 0.93, W, H * 0.07);   // cornice band
  x.fillStyle = '#e0d9cb'; x.fillRect(W * 0.26, H * 0.16, W * 0.48, H * 0.75); hx.fillStyle = '#a8a8a8'; hx.fillRect(W * 0.26, H * 0.16, W * 0.48, H * 0.75);   // window surround
  windowSash(x, hx, rx, W * 0.31, H * 0.21, W * 0.38, H * 0.62, '#ffffff', R);
  // iron balconette
  x.strokeStyle = '#1b1c1e'; x.lineWidth = 2; x.strokeRect(W * 0.29, H * 0.74, W * 0.42, H * 0.1); for (let k = 0; k < 10; k++) { x.beginPath(); x.moveTo(W * 0.29 + k * W * 0.042, H * 0.74); x.lineTo(W * 0.29 + k * W * 0.042, H * 0.84); x.stroke(); }
  soot(x, W, H, R, 0.06);
});
export const stone = () => facade('stone', (x, hx, rx, W, H, R) => {
  x.fillStyle = '#d8d1c2'; x.fillRect(0, 0, W, H); hx.fillStyle = '#909090'; hx.fillRect(0, 0, W, H);
  for (let y = 0, r = 0; y < H; y += 26, r++) for (let xx = (r % 2) * 30 - 60; xx < W; xx += 60) {
    const g = 212 + (R() - 0.5) * 14; x.fillStyle = `rgb(${g},${g - 6},${g - 18})`; x.fillRect(xx + 1, y + 1, 58, 24);
    hx.fillStyle = '#a8a8a8'; hx.fillRect(xx + 1, y + 1, 58, 24);
  }
  x.fillStyle = '#e3ddd0'; x.fillRect(W * 0.24, H * 0.14, W * 0.52, H * 0.8); hx.fillStyle = '#c4c4c4'; hx.fillRect(W * 0.24, H * 0.14, W * 0.52, H * 0.8);
  windowSash(x, hx, rx, W * 0.3, H * 0.2, W * 0.4, H * 0.66, '#efece4', R);
  x.fillStyle = '#cfc7b6'; x.fillRect(W * 0.22, H * 0.86, W * 0.56, H * 0.05);
  soot(x, W, H, R, 0.14);
});
export const concrete = () => facade('concrete', (x, hx, rx, W, H, R) => {
  x.fillStyle = '#a7a49e'; x.fillRect(0, 0, W, H); hx.fillStyle = '#909090'; hx.fillRect(0, 0, W, H);
  for (let k = 0; k < 3000; k++) { x.fillStyle = `rgba(0,0,0,${R() * 0.08})`; x.fillRect(R() * W, R() * H, 2, 2); }
  x.fillStyle = 'rgba(0,0,0,.18)'; x.fillRect(0, H - 4, W, 4); x.fillRect(W - 3, 0, 3, H);
  // wide window with a balcony slab
  const g = x.createLinearGradient(0, H * 0.2, 0, H * 0.75); g.addColorStop(0, '#7f97ad'); g.addColorStop(1, '#2d3a4a');
  x.fillStyle = g; x.fillRect(W * 0.1, H * 0.2, W * 0.8, H * 0.52); rx.fillStyle = '#181818'; rx.fillRect(W * 0.1, H * 0.2, W * 0.8, H * 0.52);
  hx.fillStyle = '#303030'; hx.fillRect(W * 0.1, H * 0.2, W * 0.8, H * 0.52);
  x.fillStyle = '#d9d9d6'; x.fillRect(W * 0.1, H * 0.2, W * 0.8, 4); x.fillRect(W * 0.5 - 2, H * 0.2, 4, H * 0.52);
  x.fillStyle = '#8d8a84'; x.fillRect(W * 0.06, H * 0.76, W * 0.88, H * 0.06); hx.fillStyle = '#e0e0e0'; hx.fillRect(W * 0.06, H * 0.76, W * 0.88, H * 0.06);
  x.strokeStyle = '#3a3c40'; x.lineWidth = 2; x.strokeRect(W * 0.07, H * 0.62, W * 0.86, H * 0.14);
  soot(x, W, H, R, 0.1);
}, 384, 352, 5.4, 3.0);
export const glassWall = () => facade('glass', (x, hx, rx, W, H, R) => {
  // full-height glazing with mullions; the spandrel hides the floor slab
  const g = x.createLinearGradient(0, 0, W * 0.3, H); g.addColorStop(0, '#a9c3d6'); g.addColorStop(0.5, '#6f8ea8'); g.addColorStop(1, '#3d566e');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  rx.fillStyle = '#0c0c0c'; rx.fillRect(0, 0, W, H);
  hx.fillStyle = '#808080'; hx.fillRect(0, 0, W, H);
  x.fillStyle = '#2f3a44'; x.fillRect(0, H * 0.82, W, H * 0.18); rx.fillStyle = '#303030'; rx.fillRect(0, H * 0.82, W, H * 0.18);
  x.fillStyle = '#8b939a'; hx.fillStyle = '#c0c0c0'; rx.fillStyle = '#707070';
  for (const r of [[0, 0, W * 0.04, H], [0, H * 0.82, W, H * 0.02]]) { x.fillRect(...r); hx.fillRect(...r); rx.fillRect(...r); }
  for (let k = 0; k < 2; k++) if (R() < 0.6) { x.fillStyle = 'rgba(240,240,235,.25)'; x.fillRect(W * 0.08, H * 0.1, W * 0.84, H * 0.25); }   // blinds
}, 128, 304, 1.6, 3.8, 1.5);
export const modernBand = () => facade('modern', (x, hx, rx, W, H, R) => {
  x.fillStyle = '#e4e3df'; x.fillRect(0, 0, W, H); hx.fillStyle = '#b0b0b0'; hx.fillRect(0, 0, W, H);
  const g = x.createLinearGradient(0, H * 0.1, 0, H * 0.72); g.addColorStop(0, '#9db4c7'); g.addColorStop(1, '#344658');
  x.fillStyle = g; x.fillRect(0, H * 0.08, W, H * 0.62); rx.fillStyle = '#121212'; rx.fillRect(0, H * 0.08, W, H * 0.62); hx.fillStyle = '#404040'; hx.fillRect(0, H * 0.08, W, H * 0.62);
  x.fillStyle = '#c6c8ca'; for (let k = 0; k < 4; k++) x.fillRect(k * W / 4, H * 0.08, 3, H * 0.62);
  for (let k = 0; k < 900; k++) { x.fillStyle = `rgba(0,0,0,${R() * 0.05})`; x.fillRect(R() * W, H * 0.72 + R() * H * 0.28, 2, 2); }
}, 256, 256, 4.8, 3.6);

// ---------- house fronts: one texture = one two-storey terraced house front ----------
const DOORS = ['#1a1b1e', '#173a6b', '#8e1b1f', '#1f4d3a', '#e2b33a', '#5a2d6b'];
export const houseFront = (v) => set('house' + v, () => {
  const W = 512, H = 548, R = rng(700 + v * 13), [c, x] = canvas(W, H), [hc, hx] = canvas(W, H), [rc, rx] = canvas(W, H);
  rx.fillStyle = '#e8e8e8'; rx.fillRect(0, 0, W, H);
  const brick = v % 3 !== 2, red = v % 3 === 1;
  if (brick) brickWall(x, hx, W, H, red ? [8, 46, 37] : [36, 34, 58], R, 1.1);
  else { x.fillStyle = '#f2ede3'; x.fillRect(0, 0, W, H); hx.fillStyle = '#909090'; hx.fillRect(0, 0, W, H); }
  // stucco ground floor on most brick houses (Victorian terrace)
  if (brick && v % 2 === 0) { x.fillStyle = '#ece6da'; x.fillRect(0, H * 0.52, W, H * 0.48); hx.fillStyle = '#9a9a9a'; hx.fillRect(0, H * 0.52, W, H * 0.48); for (let y = H * 0.55; y < H; y += 18) { x.fillStyle = 'rgba(0,0,0,.08)'; x.fillRect(0, y, W, 2); } }
  // parapet / cornice
  x.fillStyle = '#e2dccf'; x.fillRect(0, 0, W, H * 0.05); x.fillStyle = 'rgba(0,0,0,.25)'; x.fillRect(0, H * 0.05, W, 3);
  // first floor: two sash windows
  windowSash(x, hx, rx, W * 0.12, H * 0.12, W * 0.26, H * 0.3, '#f6f3ec', R);
  windowSash(x, hx, rx, W * 0.6, H * 0.12, W * 0.26, H * 0.3, '#f6f3ec', R);
  // ground floor: front door with fanlight, and a bay window
  const door = DOORS[v % DOORS.length];
  x.fillStyle = '#d9d2c2'; x.fillRect(W * 0.08, H * 0.56, W * 0.32, H * 0.44);   // door surround
  x.fillStyle = '#28323e'; x.beginPath(); x.ellipse(W * 0.24, H * 0.62, W * 0.11, H * 0.05, 0, Math.PI, 0); x.fill();   // fanlight
  x.fillStyle = door; x.fillRect(W * 0.13, H * 0.62, W * 0.22, H * 0.36); hx.fillStyle = '#505050'; hx.fillRect(W * 0.13, H * 0.62, W * 0.22, H * 0.36);
  x.fillStyle = 'rgba(255,255,255,.12)'; for (const [a, b] of [[0.15, 0.65], [0.25, 0.65], [0.15, 0.8], [0.25, 0.8]]) x.fillRect(W * a, H * b, W * 0.08, H * 0.12);
  rx.fillStyle = '#5a5a5a'; rx.fillRect(W * 0.13, H * 0.62, W * 0.22, H * 0.36);   // gloss paint
  x.fillStyle = '#c9a548'; x.beginPath(); x.arc(W * 0.32, H * 0.8, 5, 0, 7); x.fill(); x.fillRect(W * 0.21, H * 0.72, W * 0.06, 6);   // knob and letterbox
  x.fillStyle = '#efe9dd'; x.fillRect(W * 0.52, H * 0.56, W * 0.4, H * 0.36);
  windowSash(x, hx, rx, W * 0.55, H * 0.58, W * 0.34, H * 0.3, '#ffffff', R);
  // steps and railings
  x.fillStyle = '#c8c2b5'; x.fillRect(W * 0.1, H * 0.97, W * 0.28, H * 0.03);
  x.strokeStyle = '#141516'; x.lineWidth = 3; for (let k = 0; k < 9; k++) { x.beginPath(); x.moveTo(W * (0.5 + k * 0.055), H * 0.92); x.lineTo(W * (0.5 + k * 0.055), H); x.stroke(); }
  x.beginPath(); x.moveTo(W * 0.5, H * 0.93); x.lineTo(W, H * 0.93); x.stroke();
  soot(x, W, H, R, 0.08);
  return { map: tex(c), normalMap: normalFrom(hc, 2), roughnessMap: tex(rc, false) };
});

// ---------- shopfront: glass, a fascia (tinted by the shop colour) and a door ----------
export const shopfront = () => set('shopfront', () => {
  const W = 1024, H = 354, R = rng(808), [c, x] = canvas(W, H), [hc, hx] = canvas(W, H), [rc, rx] = canvas(W, H);
  rx.fillStyle = '#d0d0d0'; rx.fillRect(0, 0, W, H); hx.fillStyle = '#808080'; hx.fillRect(0, 0, W, H);
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, W, H * 0.2);     // fascia (vertex colour tints it)
  x.fillStyle = 'rgba(0,0,0,.25)'; x.fillRect(0, H * 0.2, W, 6);
  x.fillStyle = '#ece8df'; x.fillRect(W * 0.25, H * 0.05, W * 0.5, H * 0.1); x.fillStyle = 'rgba(0,0,0,.6)'; x.fillRect(W * 0.27, H * 0.08, W * 0.46, H * 0.04);   // the sign board
  // window
  const g = x.createLinearGradient(0, H * 0.22, W * 0.2, H); g.addColorStop(0, '#a8bccd'); g.addColorStop(0.5, '#4b5d70'); g.addColorStop(1, '#25303c');
  x.fillStyle = '#20252b'; x.fillRect(0, H * 0.21, W, H * 0.79);
  x.fillStyle = g; x.fillRect(W * 0.03, H * 0.26, W * 0.6, H * 0.6); x.fillRect(W * 0.8, H * 0.26, W * 0.17, H * 0.6);
  for (let k = 0; k < 18; k++) { x.fillStyle = `hsla(${R() * 360},45%,${45 + R() * 25}%,.55)`; x.fillRect(W * (0.05 + R() * 0.54), H * (0.55 + R() * 0.25), 20 + R() * 40, 14 + R() * 30); }   // things on display
  x.fillStyle = 'rgba(255,255,255,.08)'; x.beginPath(); x.moveTo(W * 0.05, H * 0.26); x.lineTo(W * 0.25, H * 0.26); x.lineTo(W * 0.1, H * 0.86); x.lineTo(W * 0.03, H * 0.86); x.fill();
  rx.fillStyle = '#121212'; rx.fillRect(W * 0.03, H * 0.26, W * 0.6, H * 0.6); rx.fillRect(W * 0.8, H * 0.26, W * 0.17, H * 0.6);
  hx.fillStyle = '#404040'; hx.fillRect(W * 0.03, H * 0.26, W * 0.6, H * 0.6);
  // door
  x.fillStyle = '#1c2026'; x.fillRect(W * 0.66, H * 0.24, W * 0.12, H * 0.76); x.fillStyle = g; x.fillRect(W * 0.675, H * 0.28, W * 0.09, H * 0.55);
  x.fillStyle = '#c0a050'; x.fillRect(W * 0.755, H * 0.58, 6, 30);
  // stallriser
  x.fillStyle = '#2a2d33'; x.fillRect(0, H * 0.88, W, H * 0.12);
  return { map: tex(c), normalMap: normalFrom(hc, 1.5), roughnessMap: tex(rc, false) };
});
// fascia colours by shop type
export const FASCIA = { cafe: '#4b3426', bakery: '#d8c39a', supermarket: '#1f6b3a', pizza: '#a3241c', chippy: '#1b4f8a', clothes: '#1c1c1e', cardealer: '#c8102e', books: '#203a2c', cinema: '#5b1a3a', gym: '#ffb020', arcade: '#5a2aa8', toys: '#e94f8a', icecream: '#8fd3e8' };

// a canvas text texture for signs
export function signTex(text, fg = '#ffffff', bg = '#1a1c20', w = 1024, h = 160, font = '700 96px "Chakra Petch", "Segoe UI", sans-serif') {
  const [c, x] = canvas(w, h);
  if (bg) { x.fillStyle = bg; x.fillRect(0, 0, w, h); }
  x.fillStyle = fg; x.font = font; x.textAlign = 'center'; x.textBaseline = 'middle';
  let size = parseInt(font.match(/(\d+)px/)[1]);
  while (x.measureText(text).width > w * 0.92 && size > 20) { size -= 4; x.font = font.replace(/\d+px/, size + 'px'); }
  x.fillText(text, w / 2, h / 2 + 4);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
export function clockFace() {
  return set('clock', () => {
    const S = 256, [c, x] = canvas(S, S);
    x.fillStyle = '#3c3428'; x.fillRect(0, 0, S, S);
    x.fillStyle = '#f4efe0'; x.beginPath(); x.arc(S / 2, S / 2, S * 0.44, 0, 7); x.fill();
    x.strokeStyle = '#2a2a2a'; x.lineWidth = 3; x.beginPath(); x.arc(S / 2, S / 2, S * 0.44, 0, 7); x.stroke();
    x.fillStyle = '#1a1a1a'; x.font = '700 22px Georgia, serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    const RN = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
    RN.forEach((n, i) => { const a = i / 12 * Math.PI * 2; x.fillText(n, S / 2 + Math.sin(a) * S * 0.35, S / 2 - Math.cos(a) * S * 0.35); });
    x.strokeStyle = '#c8a14a'; x.lineWidth = 6; x.strokeRect(6, 6, S - 12, S - 12);
    return tex(c);
  });
}
