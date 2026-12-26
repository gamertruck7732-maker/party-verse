// Walk-in interiors for City Drive. Each building you go into gets its own furnished room, built on
// the fly a little way under the street (so you stay at the same spot on the map), with places
// inside you can walk up to: the counter, the shelves, your bed, the way out.
import * as THREE from 'three';

export const INSIDE_Y = -300;          // rooms sit under the city, out of sight of the street
const H = 4.2;                         // ceiling height

// ---------- textures (small canvases, cached) ----------
const TEX = {};
function canvasTex(key, w, h, draw, rep = [1, 1]) {
  if (!TEX[key]) {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    draw(cv.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
    TEX[key] = t;
  }
  const t = TEX[key].clone(); t.needsUpdate = true; t.repeat.set(rep[0], rep[1]); return t;
}
const rnd = (s) => () => (s = (s * 16807) % 2147483647) / 2147483647;
const planks = (tone) => (x, w, h) => {
  const R = rnd(7 + tone.length);
  for (let i = 0; i < 8; i++) {
    const l = 0.82 + R() * 0.25; x.fillStyle = `rgb(${tone[0] * l | 0},${tone[1] * l | 0},${tone[2] * l | 0})`; x.fillRect(0, i * h / 8, w, h / 8);
    x.fillStyle = 'rgba(0,0,0,.25)'; x.fillRect(0, i * h / 8, w, 2); const cut = R() * w; x.fillRect(cut, i * h / 8, 2, h / 8);
    for (let g = 0; g < 14; g++) { x.fillStyle = `rgba(60,30,10,${0.05 + R() * 0.06})`; x.fillRect(R() * w, i * h / 8 + R() * h / 8, 30 + R() * 60, 1); }
  }
};
const tiles = (a, b) => (x, w, h) => { const n = 4; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { x.fillStyle = (i + j) % 2 ? a : b; x.fillRect(i * w / n, j * h / n, w / n, h / n); } x.strokeStyle = 'rgba(0,0,0,.18)'; x.lineWidth = 2; for (let i = 0; i <= n; i++) { x.beginPath(); x.moveTo(i * w / n, 0); x.lineTo(i * w / n, h); x.moveTo(0, i * h / n); x.lineTo(w, i * h / n); x.stroke(); } };
const carpet = (c) => (x, w, h) => { x.fillStyle = c; x.fillRect(0, 0, w, h); const R = rnd(3); for (let i = 0; i < 2500; i++) { x.fillStyle = `rgba(${R() < 0.5 ? '255,255,255' : '0,0,0'},.05)`; x.fillRect(R() * w, R() * h, 2, 2); } };
const plaster = (c) => (x, w, h) => { x.fillStyle = c; x.fillRect(0, 0, w, h); const R = rnd(11); for (let i = 0; i < 900; i++) { x.fillStyle = `rgba(0,0,0,${R() * 0.03})`; x.fillRect(R() * w, R() * h, 3, 3); } };
const brick = (x, w, h) => { x.fillStyle = '#8c8279'; x.fillRect(0, 0, w, h); const R = rnd(5); for (let r = 0; r < 16; r++) for (let c = 0; c < 6; c++) { const l = 0.8 + R() * 0.3; x.fillStyle = `rgb(${150 * l | 0},${78 * l | 0},${58 * l | 0})`; x.fillRect(c * w / 6 + (r % 2) * w / 12 - w / 12, r * h / 16 + 1, w / 6 - 3, h / 16 - 3); } };

// ---------- the room kinds ----------
const LOOK = {
  cafe:        { floor: ['wood', [150, 104, 66]], wall: '#e9dcc6', accent: '#3b5d4a', light: 0xffd9a8, size: [16, 12] },
  supermarket: { floor: ['tile', '#e9ecef', '#d5dbe1'], wall: '#f4f6f8', accent: '#2f7d4f', light: 0xf2f6ff, size: [24, 18] },
  food:        { floor: ['tile', '#2b2b2f', '#3a3a40'], wall: '#f1e4d0', accent: '#c0392b', light: 0xffe2b8, size: [16, 12] },
  clothes:     { floor: ['wood', [190, 170, 150]], wall: '#f6f2ee', accent: '#1f2933', light: 0xfff3e6, size: [18, 14] },
  cardealer:   { floor: ['tile', '#d9dde3', '#cfd4db'], wall: '#f7f8fa', accent: '#1b1f24', light: 0xf4f8ff, size: [26, 20] },
  jobcentre:   { floor: ['carpet', '#4d5a6b'], wall: '#eef1f4', accent: '#2463b6', light: 0xf2f6ff, size: [18, 14] },
  arcade:      { floor: ['carpet', '#1c1433'], wall: '#211a3a', accent: '#ff3d9a', light: 0xb98cff, size: [18, 14], dark: true },
  cinema:      { floor: ['carpet', '#4a1420'], wall: '#2a1218', accent: '#f2c14e', light: 0xffd08a, size: [18, 16], dark: true },
  pharmacy:    { floor: ['tile', '#eef3f2', '#e1ebe9'], wall: '#f7fbfa', accent: '#1f9d6b', light: 0xf2fffb, size: [14, 11] },
  books:       { floor: ['wood', [120, 82, 52]], wall: '#efe6d8', accent: '#6b3b2a', light: 0xffd9a8, size: [16, 12] },
  pub:         { floor: ['wood', [98, 64, 40]], wall: '#5a3626', accent: '#2c4a36', light: 0xffc27a, size: [16, 12], dark: true },
  home:        { floor: ['wood', [170, 124, 84]], wall: '#ece4d8', accent: '#3d5a80', light: 0xffe0b5, size: [14, 11] },
  hall:        { floor: ['tile', '#e8e1d3', '#d8cfbd'], wall: '#efe7d8', accent: '#8c6d3f', light: 0xfff0d6, size: [26, 20], tall: 1.7 },
  office:      { floor: ['carpet', '#55606e'], wall: '#eef1f4', accent: '#2463b6', light: 0xf2f6ff, size: [18, 14] },
  shop:        { floor: ['tile', '#ecebe8', '#dedcd8'], wall: '#f6f4f1', accent: '#2463b6', light: 0xfff6ea, size: [16, 12] },
  corporate:   { floor: ['tile', '#ebe8e3', '#dcd7cf'], wall: '#f4f3f1', accent: '#1f3b63', light: 0xf4f7ff, size: [28, 20], tall: 1.5 },
  officefloor: { floor: ['carpet', '#3d4652'], wall: '#eef1f4', accent: '#2463b6', light: 0xf2f6ff, size: [30, 22] },
  flats:       { floor: ['tile', '#d8d2c6', '#cfc8bb'], wall: '#ece5d8', accent: '#7a5a3a', light: 0xfff0d8, size: [16, 12] },
};
// which room a place gets (null = no inside, it keeps its menu card)
export function roomKind(p) {
  if (!p) return null;
  if (p.kind === 'home' || p.kind === 'friendhome') return 'home';
  if (p.kind === 'building') return p.cat === 'corporate' ? (p.floor ? 'officefloor' : 'corporate') : 'flats';
  if (p.kind === 'shop') return p.look && LOOK[p.look] ? p.look : LOOK[p.cat] ? p.cat : 'shop';
  if (p.kind === 'landmark') {
    if (['depot', 'taxi', 'post', 'bus', 'jobs'].includes(p.cat) || ['depot', 'taxi', 'post', 'bus', 'jobs'].some(k => (p.lm || '').startsWith(k))) return 'office';
    if (['abbey', 'cathedral', 'palace', 'britmus', 'museum', 'station', 'clock', 'gherkin', 'power', 'canary', 'observatory', 'camden'].includes(p.lm) || /abbey|cathedral|palace|museum|castle|tower|gallery|station|hall|college/.test(p.lm || '')) return 'hall';
  }
  return null;
}

export function buildInterior(p, opts = {}) {
  const kind = roomKind(p); if (!kind) return null;
  const L = LOOK[kind], [W, D] = L.size, HH = H * (L.tall || 1);
  const g = new THREE.Group(), boxes = [], spots = [], anims = [], staff = [], lightMats = [], lamps = [];
  const shopCat = opts.cat || p.cat;
  const R = rnd(Math.abs(hashStr(p.id || p.name || 'x')) % 2147483646 + 1);
  const M = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: o.r ?? 0.7, metalness: o.m ?? 0, map: o.map || null, emissive: o.e ?? 0x000000, emissiveMap: o.emap || null, emissiveIntensity: o.ei ?? 1, transparent: !!o.t, opacity: o.t ?? 1 });
  const fx = {};
  const BOX = new THREE.BoxGeometry(1, 1, 1), CYL = new THREE.CylinderGeometry(0.5, 0.5, 1, 20), SPH = new THREE.SphereGeometry(0.5, 20, 14);
  const add = (geo, mat, x, y, z, sx, sy, sz, o = {}) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); if (o.ry) m.rotation.y = o.ry; m.castShadow = o.cast ?? true; m.receiveShadow = true; g.add(m); return m; };
  // a solid piece of furniture you bump into (and can stand on if it's low)
  const box = (mat, x, y, z, w, h, d, o = {}) => { const m = add(BOX, mat, x, y + h / 2, z, w, h, d, o); if (o.solid !== false) boxes.push({ x, z, hx: (o.ry ? (Math.abs(Math.cos(o.ry)) * w + Math.abs(Math.sin(o.ry)) * d) : w) / 2, hz: (o.ry ? (Math.abs(Math.sin(o.ry)) * w + Math.abs(Math.cos(o.ry)) * d) : d) / 2, top: y + h }); return m; };
  const spot = (x, z, icon, label, act, r = 1.8, extra = {}) => { const s = { x, z, icon, label, act, r, ...extra }; spots.push(s); return s; };
  // somewhere to sit: walk up, press E, sit down facing ry
  const seat = (x, z, ry, y, label = 'Sit down', extra = {}) => spot(x + Math.sin(ry) * 0.7, z + Math.cos(ry) * 0.7, '🪑', label, 'sit', 1.0, { seat: { x, z, ry, y }, ...extra });

  // floor, walls, ceiling
  const fl = L.floor;
  const floorMap = fl[0] === 'wood' ? canvasTex('wood' + fl[1], 512, 512, planks(fl[1]), [W / 4, D / 4]) : fl[0] === 'tile' ? canvasTex('tile' + fl[1] + fl[2], 256, 256, tiles(fl[1], fl[2]), [W / 2.4, D / 2.4]) : canvasTex('carpet' + fl[1], 256, 256, carpet(fl[1]), [W / 3, D / 3]);
  const floorMat = fl[0] === 'carpet' ? M(0xffffff, { map: floorMap, r: 0.95 }) : new THREE.MeshPhysicalMaterial({ map: floorMap, roughness: fl[0] === 'tile' ? 0.22 : 0.45, clearcoat: fl[0] === 'tile' ? 0.8 : 0.5, clearcoatRoughness: fl[0] === 'tile' ? 0.08 : 0.25, envMapIntensity: 1 });
  add(BOX, floorMat, 0, -0.05, 0, W, 0.1, D, { cast: false });
  const wallMat = M(0xffffff, { map: kind === 'pub' ? canvasTex('brick', 256, 256, brick, [W / 3, HH / 2]) : canvasTex('plaster' + L.wall, 128, 128, plaster(L.wall), [W / 4, 1]) });
  const ceil = M(L.dark ? 0x15121c : 0xf4f2ee);
  add(BOX, ceil, 0, HH + 0.05, 0, W, 0.1, D, { cast: false });
  const T = 0.3, door = 2.2;
  for (const [x, z, w, d] of [[0, -D / 2 - T / 2, W + 2 * T, T], [-W / 2 - T / 2, 0, T, D], [W / 2 + T / 2, 0, T, D]]) box(wallMat, x, 0, z, w, HH, d, { cast: false });
  // front wall with the door in the middle, and shop windows either side
  const side = (W - door) / 2;
  for (const s of [-1, 1]) {
    box(wallMat, s * (door / 2 + side / 2), 0, D / 2 + T / 2, side, 0.9, T, { cast: false });
    box(wallMat, s * (door / 2 + side / 2), 3.1, D / 2 + T / 2, side, HH - 3.1, T, { cast: false, solid: false });
    add(BOX, M(0xbfe3ff, { t: 0.28, r: 0.05, m: 0.2, e: 0x9fc8ff, ei: 0.5 }), s * (door / 2 + side / 2), 2, D / 2 + T / 2, side, 2.2, 0.05, { cast: false });
    boxes.push({ x: s * (door / 2 + side / 2), z: D / 2 + T / 2, hx: side / 2, hz: T / 2, top: 99 });
  }
  box(wallMat, 0, 2.5, D / 2 + T / 2, door, HH - 2.5, T, { cast: false, solid: false });
  // the door: daylight beyond it, and the way out
  add(BOX, M(0xffffff, { e: 0xdfeeff, ei: 1.4 }), 0, 1.25, D / 2 + T + 0.6, door, 2.5, 0.04, { cast: false });   // daylight outside
  boxes.push({ x: 0, z: D / 2 + T + 0.9, hx: door / 2, hz: 0.3, top: 99 });
  const doorAt = { x: 0, z: D / 2 + T / 2 };
  if (kind === 'home') {
    const hinge = new THREE.Group(); hinge.position.set(-door / 2, 0, D / 2 + T / 2); g.add(hinge);
    const leaf = new THREE.Mesh(BOX, M(new THREE.Color().setHSL(R(), 0.5, 0.32).getHex(), { r: 0.45 })); leaf.scale.set(door - 0.06, 2.45, 0.08); leaf.position.set(door / 2, 1.23, 0); leaf.castShadow = true; hinge.add(leaf);
    const knob = new THREE.Mesh(SPH, M(0xd9b44a, { m: 1, r: 0.2 })); knob.scale.setScalar(0.09); knob.position.set(door - 0.25, 1.05, -0.08); hinge.add(knob);
    let a = 0; anims.push((dt, st) => { const want = Math.hypot(st.x - doorAt.x, st.z - doorAt.z) < 2.6 ? -1.45 : 0; a += (want - a) * Math.min(1, dt * 4); hinge.rotation.y = a; });
  } else {
    const glassM = new THREE.MeshPhysicalMaterial({ color: 0xcfe6f5, roughness: 0.04, metalness: 0, transmission: 0.0, transparent: true, opacity: 0.3, envMapIntensity: 1.6 });
    const frameM = M(0x2b2f36, { m: 0.8, r: 0.3 });
    const panels = [-1, 1].map(s => { const gp = new THREE.Group(); gp.position.set(s * door / 4, 0, D / 2 + T / 2); g.add(gp); const pa = new THREE.Mesh(BOX, glassM); pa.scale.set(door / 2 - 0.04, 2.45, 0.04); pa.position.y = 1.23; gp.add(pa); for (const fy of [0.03, 2.45]) { const fr = new THREE.Mesh(BOX, frameM); fr.scale.set(door / 2, 0.06, 0.07); fr.position.y = fy; gp.add(fr); } return { gp, s }; });
    let o = 0; anims.push((dt, st) => { const want = Math.hypot(st.x - doorAt.x, st.z - doorAt.z) < 3.2 ? 1 : 0; o += (want - o) * Math.min(1, dt * 5); for (const { gp, s } of panels) gp.position.x = s * (door / 4 + o * door / 2.1); });
  }
  // a light switch by the door
  add(BOX, M(0xf4f2ee, { r: 0.4 }), door / 2 + 0.55, 1.25, D / 2 - 0.02, 0.12, 0.18, 0.03, { cast: false });
  spot(door / 2 + 0.6, D / 2 - 0.7, '💡', 'Switch the lights', 'lights', 0.9);
  add(BOX, M(0x2b2b2b, { r: 0.9 }), 0, 0.01, D / 2 - 0.8, 2.2, 0.02, 1.2, { cast: false });   // doormat
  spot(0, D / 2 - 0.9, '🚪', 'Go back outside', 'exit', 1.5);
  // skirting
  const skirt = M(0xf0ede8, { r: 0.5 });
  for (const [x, z, w, d] of [[0, -D / 2 + 0.03, W, 0.06], [-W / 2 + 0.03, 0, 0.06, D], [W / 2 - 0.03, 0, 0.06, D]]) add(BOX, skirt, x, 0.07, z, w, 0.14, d, { cast: false });

  // lights: glowing ceiling panels plus a few real lights (no shadows: cheap on every device)
  const panel = M(0xffffff, { e: L.light, ei: L.dark ? 1.0 : 0.9 }); lightMats.push(panel);
  const nx = Math.max(2, Math.round(W / 6)), nz = Math.max(2, Math.round(D / 6));
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) add(BOX, panel, -W / 2 + (i + 0.5) * W / nx, HH - 0.02, -D / 2 + (j + 0.5) * D / nz, 1.4, 0.04, 0.6, { cast: false });
  g.add(new THREE.HemisphereLight(L.light, L.dark ? 0x221a30 : 0x6e655c, L.dark ? 0.45 : 0.55));
  const lights = opts.low ? 1 : 3;
  for (let i = 0; i < lights; i++) {
    const pl = new THREE.PointLight(L.light, L.dark ? 16 : 14, Math.max(W, D) * 1.1, 1.6); pl.position.set(-W / 3 + i * W / 3 * (lights > 1 ? 1 : 0), HH - 0.6, -D / 6);
    if (i === 1 && opts.hq) { pl.castShadow = true; pl.shadow.mapSize.set(opts.hq ? 1024 : 512, opts.hq ? 1024 : 512); pl.shadow.bias = -0.004; pl.shadow.radius = 4; pl.position.set(0, HH - 0.5, 0); }
    g.add(pl); lamps.push([pl, pl.intensity]);
  }
  // pendant shades over the middle of the room (warm rooms)
  if (['cafe', 'pub', 'home', 'books', 'food'].includes(kind)) for (let i = -1; i <= 1; i++) {
    const x = i * W / 3.2, z = -D / 8, shade = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.34, 20, 1, true), M(0x1d1f22, { m: 0.6, r: 0.4 })); shade.material.side = THREE.DoubleSide;
    shade.position.set(x, HH - 1.1, z); g.add(shade); add(CYL, M(0x111111), x, HH - 0.55, z, 0.012, 1.1, 0.012, { cast: false });
    const bulb = new THREE.Mesh(SPH, M(0xffffff, { e: L.light, ei: 3 })); bulb.scale.setScalar(0.12); bulb.position.set(x, HH - 1.2, z); g.add(bulb); lightMats.push(bulb.material);
  }
  let lightsOn = true;
  const setLights = (on) => { lightsOn = on; for (const [pl, i] of lamps) pl.intensity = on ? i : i * 0.04; for (const m of lightMats) m.emissiveIntensity = on ? (m.userData.ei ??= m.emissiveIntensity) : 0.05; };
  const acc = M(L.accent, { r: 0.55 });

  // ---------- furniture by kind ----------
  const counter = (x, z, w, label = 'Order at the counter', act = 'menu') => {
    box(M(0x2a2a2e, { r: 0.4 }), x, 0, z, w, 1.05, 0.9);
    add(BOX, M(0xd8d2c8, { r: 0.25 }), x, 1.07, z, w + 0.1, 0.06, 1.0);
    add(BOX, acc, x, 0.5, z + 0.46, w, 0.9, 0.02, { cast: false });
    // till, and someone working behind it
    add(BOX, M(0x1a1a1a, { r: 0.3 }), x + w / 2 - 0.6, 1.25, z, 0.4, 0.3, 0.35);
    const who = person(x - 0.4, z - 1.0, 0, R() > 0.5 ? 0x2f6fd8 : L.accent);
    staff.push({ x, z: z + 1.4, who, said: false });
    spot(x, z + 1.4, '🛎️', label, act, 2.2);
  };
  const person = (x, z, ry, shirt) => {
    const skin = [0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0xffdbac][Math.floor(R() * 5)];
    const s = new THREE.Group(); s.position.set(x, 0, z); s.rotation.y = ry;
    const leg = M(0x2b2f3a); for (const k of [-1, 1]) { const m = new THREE.Mesh(BOX, leg); m.scale.set(0.16, 0.8, 0.18); m.position.set(k * 0.11, 0.4, 0); s.add(m); }
    const t = new THREE.Mesh(BOX, M(shirt)); t.scale.set(0.46, 0.62, 0.26); t.position.y = 1.12; s.add(t);
    const hd = new THREE.Mesh(SPH, M(skin, { r: 0.6 })); hd.scale.setScalar(0.3); hd.position.y = 1.6; s.add(hd);
    const hr = new THREE.Mesh(SPH, M([0x2b1d14, 0x5a3a22, 0xd8b26a, 0x111111][Math.floor(R() * 4)])); hr.scale.set(0.32, 0.18, 0.32); hr.position.y = 1.72; s.add(hr);
    s.traverse(o => { if (o.isMesh) o.castShadow = true; });
    g.add(s); boxes.push({ x, z, hx: 0.3, hz: 0.3, top: 99 });
    // idle: look around now and then
    const ph = R() * 10, base = ry; anims.push((dt, st, t) => { hd.rotation.y = Math.sin(t * 0.6 + ph) * 0.5; s.rotation.y = base + Math.sin(t * 0.25 + ph) * 0.08; hr.rotation.y = hd.rotation.y; });
    return s;
  };
  const table = (x, z, round = true, chairs = 2) => {
    const top = M(round ? 0xf2ece3 : 0x8a5a3b, { r: 0.4 });
    if (round) { add(CYL, top, x, 0.74, z, 0.9, 0.05, 0.9); add(CYL, M(0x222222, { m: 0.6, r: 0.4 }), x, 0.37, z, 0.08, 0.74, 0.08); boxes.push({ x, z, hx: 0.42, hz: 0.42, top: 0.77 }); }
    else box(top, x, 0, z, 1.4, 0.76, 0.8);
    for (let k = 0; k < chairs; k++) { const a = k * Math.PI * 2 / chairs; chair(x + Math.sin(a) * 0.95, z + Math.cos(a) * 0.95, a + Math.PI); }
  };
  // a chair you can sit on, and push about by walking into it
  const chair = (x, z, ry) => {
    const c = new THREE.Group(); c.position.set(x, 0, z); c.rotation.y = ry; g.add(c);
    const leg = M(0x2a2a2a, { m: 0.7, r: 0.35 });
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const l = new THREE.Mesh(BOX, leg); l.scale.set(0.04, 0.44, 0.04); l.position.set(a * 0.19, 0.22, b * 0.19); l.castShadow = true; c.add(l); }
    const st = new THREE.Mesh(BOX, acc); st.scale.set(0.46, 0.05, 0.46); st.position.y = 0.46; st.castShadow = st.receiveShadow = true; c.add(st);
    const bk = new THREE.Mesh(BOX, acc); bk.scale.set(0.46, 0.5, 0.05); bk.position.set(0, 0.74, -0.21); bk.castShadow = true; c.add(bk);
    const bx = { x, z, hx: 0.25, hz: 0.25, top: 0.5, push: c };
    boxes.push(bx);
    // facing: ry points the way the chair faces (the seat's front is +z in its own space)
    spots.push({ x, z, icon: '🪑', label: 'Sit down', act: 'sit', r: 0.95, prop: bx, seat: { x, z, ry, y: 0.48 }, live: true });
  };
  const shelf = (x, z, w, ry = 0, cols = null) => {
    const wood = M(0xe9e6e1, { r: 0.6 });
    box(wood, x, 0, z, ry ? 0.6 : w, 1.9, ry ? w : 0.6);
    const n = Math.floor(w / 0.32);
    for (let lvl = 0; lvl < 4; lvl++) for (let i = 0; i < n; i++) {
      if (R() < 0.12) continue;
      const c = cols ? cols[Math.floor(R() * cols.length)] : new THREE.Color().setHSL(R(), 0.55 + R() * 0.3, 0.45 + R() * 0.2).getHex();
      const h = 0.22 + R() * 0.16, off = -w / 2 + (i + 0.5) * w / n;
      for (const sd of [-1, 1]) add(BOX, M(c, { r: 0.5 }), x + (ry ? sd * 0.24 : off), 0.22 + lvl * 0.45 + h / 2, z + (ry ? off : sd * 0.24), ry ? 0.12 : 0.24, h, ry ? 0.24 : 0.12, { cast: false });
    }
  };
  const plant = (x, z) => { box(M(0xc8b8a6, { r: 0.8 }), x, 0, z, 0.5, 0.5, 0.5); add(SPH, M(0x2f6b3a, { r: 0.8 }), x, 1.0, z, 0.9, 1.0, 0.9); };
  const art = (x, z, ry, w = 1.4, h = 1) => { const f = new THREE.Group(); f.position.set(x, 2, z); f.rotation.y = ry; const fr = new THREE.Mesh(BOX, M(0x2a2420)); fr.scale.set(w + 0.1, h + 0.1, 0.05); f.add(fr); const pic = new THREE.Mesh(BOX, M(new THREE.Color().setHSL(R(), 0.5, 0.55).getHex(), { r: 0.9 })); pic.scale.set(w, h, 0.06); pic.position.z = 0.01; f.add(pic); g.add(f); };

  const back = -D / 2;
  if (kind === 'cafe' || kind === 'food' || kind === 'pub') {
    counter(0, back + 2.2, Math.min(8, W - 4), kind === 'pub' ? 'Order at the bar' : 'Order at the counter');
    if (kind === 'cafe') {
      box(M(0x9aa4ad, { m: 0.9, r: 0.22 }), -2.2, 1.1, back + 2.2, 0.7, 0.6, 0.5, { solid: false }); add(BOX, M(0x2a2a2a), -2.2, 1.6, back + 2.2, 0.6, 0.1, 0.45);
      const puffs = []; for (let k = 0; k < 10; k++) { const m = new THREE.Mesh(SPH, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false })); m.scale.setScalar(0.12); g.add(m); puffs.push({ m, t: k / 10 }); }
      let steam = 0; fx.steam = () => { steam = 3.5; };
      anims.push((dt) => { steam = Math.max(0, steam - dt); for (const p2 of puffs) { p2.t = (p2.t + dt * 0.7) % 1; p2.m.position.set(-2.2 + Math.sin(p2.t * 9) * 0.06, 1.75 + p2.t * 0.9, back + 2.3); p2.m.scale.setScalar(0.08 + p2.t * 0.22); p2.m.material.opacity = steam > 0 ? (1 - p2.t) * 0.55 * Math.min(1, steam) : 0; } });
      spot(-2.2, back + 3.6, '☕', 'Make a flat white (6 🪙)', 'brew', 1.3);
    }
    if (kind === 'pub') for (let k = 0; k < 5; k++) { const x = -3 + k * 1.5; box(M(0x5a3a22, { r: 0.6 }), x, 0, back + 3.4, 0.42, 0.75, 0.42, { solid: false }); seat(x, back + 3.4, Math.PI, 0.78, 'Sit at the bar'); }
    if (kind === 'pub') for (let i = 0; i < 6; i++) add(CYL, M(0xd9a441, { m: 0.8, r: 0.2 }), -2.5 + i, 1.45, back + 2.2, 0.06, 0.4, 0.06);
    // menu boards
    add(BOX, M(0x1d2420, { r: 0.9 }), 0, 3, back + 0.05, 4.5, 1.1, 0.06, { cast: false });
    for (let r2 = 0; r2 < 4; r2++) add(BOX, M(0xf2efe6, { e: 0x777777, ei: 0.3 }), -1.2, 2.75 + r2 * 0.2, back + 0.1, 1.6 - R() * 0.4, 0.04, 0.02, { cast: false });
    const cols = Math.floor((W - 3) / 3.2), rows = Math.floor((D - 7) / 3);
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) table(-W / 2 + 2 + i * 3.2 + 0.4, back + 5.2 + j * 3, kind !== 'pub', R() > 0.5 ? 2 : 3);
    for (let i = 0; i < 3; i++) person(-W / 2 + 2.9 + Math.floor(R() * cols) * 3.2, back + 5.2 + Math.floor(R() * rows) * 3 + 0.85, Math.PI, new THREE.Color().setHSL(R(), 0.5, 0.5).getHex());
    plant(W / 2 - 0.8, D / 2 - 1.2); plant(-W / 2 + 0.8, D / 2 - 1.2);
    art(-W / 2 + 0.05, 0, Math.PI / 2); art(W / 2 - 0.05, -1, -Math.PI / 2);
  } else if (kind === 'supermarket' || kind === 'pharmacy' || kind === 'shop' || kind === 'books') {
    const isBook = kind === 'books', aisles = Math.max(2, Math.floor((W - 6) / 3.4));
    for (let i = 0; i < aisles; i++) shelf(-W / 2 + 3.2 + i * 3.4, back + D * 0.42, D * 0.45, 1, isBook ? [0x6b3b2a, 0x1f4e79, 0x2e6b3a, 0x8c2f39, 0xc49a3a, 0x3d3d3d] : null);
    shelf(0, back + 0.4, W - 2, 0, isBook ? [0x6b3b2a, 0x1f4e79, 0x2e6b3a, 0x8c2f39] : null);
    for (let i = 0; i < aisles; i++) for (const dz of [-D * 0.12, D * 0.12]) spot(-W / 2 + 3.2 + i * 3.4 + 1.6, back + D * 0.42 + dz, isBook ? '📚' : '🛒', isBook ? 'Take a book off the shelf' : 'Pick something off the shelf', 'pick', 1.3);
    // tills by the door
    for (let i = 0; i < (kind === 'supermarket' ? 3 : 1); i++) { const x = W / 2 - 2.6 - i * 2.6, z = D / 2 - 3; box(M(0x3a3f47, { r: 0.4 }), x, 0, z, 0.9, 0.95, 2); add(BOX, M(0x111111), x, 0.96, z + 0.3, 0.7, 0.02, 1.2, { cast: false }); }
    person(W / 2 - 3.4, D / 2 - 2.6, -Math.PI / 2, L.accent);
    spot(W / 2 - 2.6, D / 2 - 1.4, '🧾', 'Pay at the till', 'pay', 1.8);
    if (kind === 'supermarket') for (let i = 0; i < 4; i++) {
      const z = back + 2 + i * 2.2;
      box(M(0xe9eef2, { r: 0.4 }), -W / 2 + 0.6, 0, z, 1, 2.1, 2);
      for (let lv = 0; lv < 3; lv++) for (let k = 0; k < 5; k++) add(BOX, M(new THREE.Color().setHSL(R(), 0.6, 0.5).getHex(), { r: 0.3 }), -W / 2 + 0.75, 0.45 + lv * 0.55, z - 0.75 + k * 0.38, 0.3, 0.3, 0.2, { cast: false });
      add(BOX, M(0xffffff, { e: 0xdff4ff, ei: 0.6 }), -W / 2 + 0.25, 1.05, z, 0.04, 1.9, 1.9, { cast: false });
      const hinge = new THREE.Group(); hinge.position.set(-W / 2 + 1.12, 0, z - 0.98); g.add(hinge);
      const glass = new THREE.Mesh(BOX, new THREE.MeshPhysicalMaterial({ color: 0xd8ecf7, transparent: true, opacity: 0.35, roughness: 0.05, envMapIntensity: 1.5 })); glass.scale.set(0.04, 2, 1.94); glass.position.set(0, 1.05, 0.97); hinge.add(glass);
      let a = 0, want = 0; const open = () => { want = 1; setTimeout(() => want = 0, 3500); };
      anims.push((dt) => { a += (want - a) * Math.min(1, dt * 5); hinge.rotation.y = -a * 1.4; });
      spot(-W / 2 + 2, z, '🧊', 'Open the fridge and grab something', 'fridge', 1.1, { open });
    }
    plant(-W / 2 + 0.8, D / 2 - 1.2);
  } else if (kind === 'clothes') {
    for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) {
      const x = -W / 2 + 3.5 + i * (W - 6) / 2, z = back + 3.2 + j * 3.6;
      add(CYL, M(0xb9b9b9, { m: 0.9, r: 0.2 }), x, 1.5, z, 0.04, 0.04, 2.4).rotation.z = Math.PI / 2;
      for (const s of [-1, 1]) add(CYL, M(0xb9b9b9, { m: 0.9, r: 0.2 }), x + s * 1.2, 0.75, z, 0.04, 1.5, 0.04);
      for (let k = 0; k < 9; k++) add(BOX, M(new THREE.Color().setHSL(R(), 0.45, 0.35 + R() * 0.35).getHex(), { r: 0.9 }), x - 1.05 + k * 0.26, 1.05, z, 0.06, 0.85, 0.5);
      boxes.push({ x, z, hx: 1.3, hz: 0.35, top: 99 });
    }
    for (let i = 0; i < 3; i++) { const x = -W / 2 + 2 + i * 1.6; person(x, back + 0.7, 0, new THREE.Color().setHSL(R(), 0.4, 0.5).getHex()); }   // mannequins
    box(M(0xf2f2f2, { r: 0.3 }), W / 2 - 2, 0, back + 0.6, 2.5, 2.6, 0.08);   // mirror wall
    add(BOX, M(0xcfe0ee, { m: 1, r: 0.05 }), W / 2 - 2, 1.4, back + 0.66, 2.3, 2.3, 0.02, { cast: false });
    counter(W / 2 - 3, D / 2 - 3.2, 3, 'Try on the clothes', 'menu');
    spot(-W / 2 + 4, back + 5, '👕', 'Browse the clothes', 'menu', 2.5);
    spot(W / 2 - 2, back + 1.6, '🪞', 'Try on outfits in the mirror', 'avatar', 1.4);
  } else if (kind === 'cardealer') {
    // the cars themselves are drawn by the game; here: plinths and a desk
    const n = opts.cars || 4;
    for (let i = 0; i < n; i++) { const x = -W / 2 + W * (i + 0.5) / n; add(CYL, M(0xe9ecef, { r: 0.25, m: 0.2 }), x, 0.06, back + 6, 5.2, 0.12, 5.2); spot(x, back + 9, '🚗', 'Drive this car away', 'car:' + i, 2.4); }
    counter(W / 2 - 4, D / 2 - 3.5, 3.2, 'Talk to sales', 'menu');
    for (let i = 0; i < 3; i++) art(-W / 2 + 4 + i * 5, back + 0.05, 0, 3, 1.4);
    plant(-W / 2 + 0.8, D / 2 - 1.2); plant(W / 2 - 0.8, back + 0.8);
  } else if (kind === 'jobcentre' || kind === 'office') {
    const desks = Math.max(2, Math.floor((W - 4) / 4));
    for (let i = 0; i < desks; i++) {
      const x = -W / 2 + 3 + i * 4;
      box(M(0xd9d2c5, { r: 0.5 }), x, 0, back + 3, 2.2, 0.76, 1);
      add(BOX, M(0x111418, { r: 0.3, e: 0x203a66, ei: 0.6 }), x, 1.1, back + 2.8, 0.8, 0.5, 0.05);
      person(x, back + 2.1, 0, R() > 0.5 ? 0x2463b6 : 0x4b5563);
      chair(x + 1.2, back + 4.2, Math.PI);
    }
    spot(-W / 2 + 3, back + 4.6, '💼', kind === 'office' ? 'Ask about shifts' : 'Find a job', 'menu', 2.4);
    for (let i = 0; i < 6; i++) { box(acc, -W / 2 + 2 + i * 0.7, 0, D / 2 - 3.5, 0.5, 0.46, 0.5, { solid: false }); seat(-W / 2 + 2 + i * 0.7, D / 2 - 3.5, Math.PI, 0.48, 'Take a seat'); }   // waiting seats
    boxes.push({ x: -W / 2 + 2 + 2.5 * 0.7, z: D / 2 - 3.5, hx: 2.1, hz: 0.25, top: 0.5 });
    plant(W / 2 - 0.8, D / 2 - 1.2); art(W / 2 - 0.05, -1, -Math.PI / 2, 2, 1.2);
  } else if (kind === 'arcade') {
    for (let i = 0; i < Math.floor((W - 2) / 1.6); i++) for (const z of [back + 0.8, back + 6]) {
      const x = -W / 2 + 1.5 + i * 1.6, hue = R();
      box(M(new THREE.Color().setHSL(hue, 0.7, 0.35).getHex(), { r: 0.4 }), x, 0, z, 1, 1.9, 0.9);
      const scr = add(BOX, M(0x000000, { e: new THREE.Color().setHSL(R(), 0.8, 0.55).getHex(), ei: 1.6 }), x, 1.35, z + (z < back + 3 ? 0.46 : -0.46), 0.75, 0.55, 0.02, { cast: false });
      const ph = R() * 6; anims.push((dt, st, t) => { scr.material.emissive.setHSL((t * 0.05 + ph) % 1, 0.8, 0.5); });
      spot(x, z + (z < back + 3 ? 1.3 : -1.3), '🕹️', 'Play this machine (5 🪙 tokens)', 'arcade', 0.8);
      add(BOX, M(0x000000, { e: new THREE.Color().setHSL(hue, 0.9, 0.6).getHex(), ei: 2 }), x, 1.95, z, 1, 0.14, 0.9, { cast: false });
    }
    spot(0, back + 3.4, '🕹️', 'Play the Party Show', 'party', 3);
    counter(W / 2 - 3, D / 2 - 3, 3, 'Prize counter', 'menu');
  } else if (kind === 'cinema') {
    const film = screenTex('film', 512, 256); add(BOX, M(0x000000, { e: 0xffffff, ei: 1.2, emap: film.tex }), 0, 2.4, back + 0.1, W - 3, 2.6, 0.04, { cast: false }); anims.push((dt, st, t) => film.draw(t));   // the screen
    for (let r2 = 0; r2 < 4; r2++) for (let i = 0; i < Math.floor((W - 5) / 0.9); i++) {
      const x = -W / 2 + 3 + i * 0.9, z = back + 5 + r2 * 1.6;
      box(M(0x8c1c2c, { r: 0.8 }), x, 0, z, 0.75, 0.5, 0.7, { solid: false }); add(BOX, M(0x8c1c2c, { r: 0.8 }), x, 0.85, z + 0.33, 0.75, 0.8, 0.12);
      if (r2 === 1 || r2 === 2) spots.push({ x, z: z - 0.6, icon: '🍿', label: 'Sit and watch the film', act: 'sit', r: 0.5, seat: { x, z, ry: Math.PI, y: 0.5 } });
    }
    boxes.push({ x: 0, z: back + 7.4, hx: (W - 5) / 2, hz: 3, top: 0.55 });
    spot(W / 2 - 1.6, back + 6, '🍿', 'Watch the film', 'menu', 2);
    counter(-W / 2 + 3, D / 2 - 2.6, 3, 'Snacks and tickets', 'menu');
  } else if (kind === 'home') {
    // living room at the front, bedroom at the back, kitchen down the side
    box(M(0x6b7c93, { r: 0.9 }), -2, 0, 1, 3, 0.45, 1, { ry: 0 }); add(BOX, M(0x6b7c93, { r: 0.9 }), -2, 0.75, 1.45, 3, 0.6, 0.2);
    add(BOX, M(new THREE.Color().setHSL(R(), 0.4, 0.5).getHex(), { r: 1 }), -2, 0.01, -0.6, 3.4, 0.02, 2.4, { cast: false });   // rug
    box(M(0x7a5435, { r: 0.6 }), -2, 0, -0.6, 1.4, 0.42, 0.7);                       // coffee table
    box(M(0x222222, { r: 0.4 }), -2, 0, -2.4, 2.4, 0.5, 0.5);                       // TV unit
    const tv = screenTex('tv', 256, 144), tvM = M(0x0b0d12, { r: 0.15, e: 0xffffff, ei: 0, emap: tv.tex });
    add(BOX, tvM, -2, 1.25, -2.4, 1.8, 1, 0.06); let tvOn = false; fx.tv = () => { tvOn = !tvOn; tvM.emissiveIntensity = tvOn ? 1.3 : 0; return tvOn; };
    anims.push((dt, st, t) => { if (tvOn) tv.draw(t); });
    spot(-2, -1.4, '📺', 'Turn the TV on or off', 'tv', 1.0);
    for (const sx of [-2.8, -1.2]) seat(sx, 1.0, Math.PI, 0.48, 'Sit on the sofa');
    box(M(0xf0ede8), 1.8, 0, back + 1.4, 2, 0.5, 2.2); add(BOX, M(0x3d5a80, { r: 1 }), 1.8, 0.55, back + 1.7, 2.02, 0.12, 1.6); add(BOX, M(0xffffff, { r: 1 }), 1.8, 0.62, back + 0.6, 1.6, 0.14, 0.45);
    box(M(0x7a5435), 1.8, 0, back + 0.15, 2.3, 1.1, 0.12);
    spot(1.8, back + 3, '😴', 'Get into bed for a rest', 'rest', 1.4, { seat: { x: 1.8, z: back + 1.5, ry: Math.PI, y: 0.62, lie: true } });
    for (let i = 0; i < 4; i++) box(M(i === 2 ? 0xd8dbe0 : 0xf2efe9, { r: 0.4 }), W / 2 - 0.4, 0, -2 + i * 0.9, 0.7, 0.92, 0.88);
    add(BOX, M(0x3a3a3a, { r: 0.3 }), W / 2 - 0.4, 0.95, -0.65, 0.7, 0.04, 3.6, { cast: false });
    box(M(0x7a5435, { r: 0.5 }), W / 2 - 2.6, 0, -0.6, 1.2, 0.76, 1.2); for (const s of [-1, 1]) chair(W / 2 - 2.6 + s * 0.95, -0.6, s > 0 ? -Math.PI / 2 : Math.PI / 2);
    spot(W / 2 - 0.9, -1.3, '🍳', 'Cook something in the kitchen', 'cook', 1.0);
    spot(W / 2 - 2.6, 0.6, '🏠', 'Your home: share your address, move house', 'menu', 1.6);
    plant(-W / 2 + 0.8, D / 2 - 1.2); art(-W / 2 + 0.05, -1, Math.PI / 2); art(-2, back + 0.05, 0, 1.8, 1);
  } else if (kind === 'corporate') {
    // reception desk in front of the company's name, security gates, lifts at the back
    const logo = labelTex(opts.company || p.company || 'Welcome', L.accent);
    add(BOX, M(0xffffff, { map: logo, e: 0xffffff, emap: logo, ei: 0.25, r: 0.4 }), 0, 3.1, back + 0.08, 9, 1.5, 0.06, { cast: false });
    add(BOX, M(0x2a2f36, { r: 0.35, m: 0.4 }), 0, 1.3, back + 0.05, 12, 2.6, 0.04, { cast: false });
    counter(0, back + 4.2, 6, 'Talk to reception', 'reception');
    for (let i = 0; i < 6; i++) { if (i === 2 || i === 3) continue; const x = -7.5 + i * 3; box(M(0x9aa4ad, { m: 0.8, r: 0.25 }), x, 0, 1.2, 0.35, 1.05, 1.4); add(BOX, new THREE.MeshPhysicalMaterial({ color: 0xcfe6f5, transparent: true, opacity: 0.35, roughness: 0.05 }), x + 0.9, 0.95, 1.2, 1.4, 0.7, 0.04, { cast: false }); }
    for (let i = 0; i < 3; i++) {
      const x = -6 + i * 6;
      add(BOX, M(0xb9c0c7, { m: 0.9, r: 0.2 }), x, 1.4, back + 0.12, 2.2, 2.8, 0.1, { cast: false });
      add(BOX, M(0x6b7480, { m: 0.9, r: 0.25 }), x, 1.4, back + 0.17, 0.04, 2.7, 0.02, { cast: false });
      add(BOX, M(0x000000, { e: 0x7cc4ff, ei: 1.2 }), x, 3.05, back + 0.18, 0.5, 0.18, 0.02, { cast: false });
    }
    spot(-6, back + 1.8, '🛗', `Take the lift up`, 'lift', 1.6); spot(6, back + 1.8, '🛗', `Take the lift up`, 'lift', 1.6);
    for (const sx of [-1, 1]) { box(M(0x3b3f46, { r: 0.8 }), sx * (W / 2 - 3), 0, D / 2 - 4, 3, 0.45, 1); add(BOX, M(0x3b3f46, { r: 0.8 }), sx * (W / 2 - 3), 0.8, D / 2 - 4 + 0.45, 3, 0.55, 0.12); seat(sx * (W / 2 - 3) - 0.7, D / 2 - 4, Math.PI, 0.47, 'Sit in reception'); seat(sx * (W / 2 - 3) + 0.7, D / 2 - 4, Math.PI, 0.47, 'Sit in reception'); }
    plant(-W / 2 + 1, back + 1); plant(W / 2 - 1, back + 1); plant(-W / 2 + 1, D / 2 - 1.4); plant(W / 2 - 1, D / 2 - 1.4);
    for (let i = 0; i < 4; i++) person(-8 + R() * 16, -1 + R() * 6, R() * 6, R() > 0.5 ? 0x2b3440 : 0x5a6676);
  } else if (kind === 'officefloor') {
    // big windows with the city outside, rows of desks, a glass meeting room, a kitchen, and the lifts
    const sky = skylineTex(opts.floorNo || p.floor || 10);
    for (const [x, z, w, ry] of [[0, back + 0.06, W - 0.4, 0], [-W / 2 + 0.06, 0, D - 0.4, Math.PI / 2], [W / 2 - 0.06, 0, D - 0.4, -Math.PI / 2]]) {
      const pane = new THREE.Mesh(BOX, M(0xffffff, { map: sky, e: 0xffffff, emap: sky, ei: 0.85, r: 0.1 })); pane.scale.set(w, HH - 0.9, 0.04); pane.position.set(x, HH / 2 + 0.2, z); pane.rotation.y = ry; g.add(pane);
      for (let q = -w / 2; q <= w / 2; q += 3) { const mu = new THREE.Mesh(BOX, M(0x2b3038, { m: 0.6, r: 0.3 })); mu.scale.set(0.08, HH, 0.1); mu.position.set(ry ? x : x + q, HH / 2, ry ? z + q : z); g.add(mu); }
    }
    for (let r2 = 0; r2 < 3; r2++) for (let i = 0; i < 4; i++) {
      const x = -W / 2 + 4.5 + i * 4.6, z = back + 4 + r2 * 3.6;
      box(M(0xe8e4dc, { r: 0.45 }), x, 0, z, 3.2, 0.74, 1.4);
      const scr = add(BOX, M(0x0c0f14, { e: new THREE.Color().setHSL(0.58 + R() * 0.1, 0.5, 0.45).getHex(), ei: 0.8 }), x - 0.6, 1.05, z - 0.35, 0.8, 0.48, 0.04);
      add(BOX, M(0x0c0f14, { e: 0x3a7bd5, ei: 0.7 }), x + 0.7, 1.05, z - 0.35, 0.8, 0.48, 0.04);
      void scr;
      if (R() < 0.55) person(x - 0.4, z + 0.95, Math.PI, new THREE.Color().setHSL(R(), 0.35, 0.45).getHex());
      else chair(x - 0.4, z + 1.05, Math.PI);
    }
    const mx = W / 2 - 4.5, mz = D / 2 - 4.5;
    for (const [x, z, w, d] of [[mx - 3, mz, 0.06, 6], [mx, mz - 3, 6, 0.06]]) { add(BOX, new THREE.MeshPhysicalMaterial({ color: 0xd8ecf7, transparent: true, opacity: 0.28, roughness: 0.05 }), x, HH / 2, z, w, HH, d, { cast: false }); boxes.push({ x, z, hx: Math.max(0.1, w / 2), hz: Math.max(0.1, d / 2), top: 99 }); }
    box(M(0x5b4636, { r: 0.4 }), mx + 0.5, 0, mz + 0.5, 3, 0.75, 1.5);
    for (let i = 0; i < 3; i++) for (const sd of [-1, 1]) chair(mx - 0.6 + i * 1.1, mz + 0.5 + sd * 1.15, sd > 0 ? Math.PI : 0);
    spot(mx - 1, mz - 1.6, '🗓️', 'Join the meeting', 'meeting', 1.4);
    box(M(0x2a2f36, { r: 0.35 }), -W / 2 + 4, 0, D / 2 - 3, 4, 0.95, 0.8);
    box(M(0x9aa4ad, { m: 0.9, r: 0.22 }), -W / 2 + 3, 0.95, D / 2 - 3, 0.6, 0.55, 0.45, { solid: false });
    spot(-W / 2 + 3, D / 2 - 1.8, '☕', 'Make a flat white (6 🪙)', 'brew', 1.2);
    let st = 0; fx.steam = () => { st = 2; };
    add(BOX, M(0xb9c0c7, { m: 0.9, r: 0.2 }), 0, 1.4, D / 2 - 0.1, 2.2, 2.8, 0.1, { cast: false });
    spot(0, D / 2 - 1.4, '🛗', 'Take the lift back down', 'lift', 1.5);
    void st;
  } else if (kind === 'flats') {
    // the entrance hall of a block of flats: letterboxes, a concierge, the lift and the stairs
    for (let r2 = 0; r2 < 4; r2++) for (let i = 0; i < 8; i++) { add(BOX, M(0x7d8590, { m: 0.7, r: 0.35 }), -W / 2 + 0.12, 0.9 + r2 * 0.42, -3 + i * 0.5, 0.1, 0.36, 0.44); add(BOX, M(0x1d2024), -W / 2 + 0.18, 1.0 + r2 * 0.42, -3 + i * 0.5, 0.02, 0.04, 0.3, { cast: false }); }
    spot(-W / 2 + 1.4, -1.2, '📬', 'Check the letterboxes', 'post', 1.4);
    counter(W / 2 - 3.2, -1, 3, 'Say hello to the concierge', 'concierge');
    add(BOX, M(0xb9c0c7, { m: 0.9, r: 0.2 }), 0, 1.4, back + 0.1, 2.2, 2.8, 0.1, { cast: false });
    spot(0, back + 1.5, '🛗', 'Call the lift', 'flatlift', 1.4);
    for (let st = 0; st < 8; st++) box(M(0xcfc8bb, { r: 0.6 }), -W / 2 + 2.2, 0, back + 1.2 + st * 0.45, 2.2, 0.18 * (st + 1), 0.45);
    add(BOX, M(0xf1ece2, { r: 0.8 }), 3, 1.6, back + 0.05, 1.6, 1.1, 0.04, { cast: false });
    spot(3, back + 1.3, '📌', 'Read the noticeboard', 'notice', 1.2);
    box(M(0x5a4a3a, { r: 0.6 }), 2, 0, D / 2 - 3.2, 2.2, 0.45, 0.6); seat(1.4, D / 2 - 3.2, Math.PI, 0.47, 'Sit on the bench'); seat(2.6, D / 2 - 3.2, Math.PI, 0.47, 'Sit on the bench');
    plant(W / 2 - 1, D / 2 - 1.4); plant(-W / 2 + 1, D / 2 - 1.4);
  } else if (kind === 'hall') {
    for (let i = 0; i < 4; i++) for (const s of [-1, 1]) { const x = s * (W / 2 - 3.5), z = back + 3 + i * (D - 6) / 3; add(CYL, M(0xe8e0cf, { r: 0.6 }), x, HH / 2, z, 1, HH, 1); boxes.push({ x, z, hx: 0.5, hz: 0.5, top: 99 }); }
    box(M(0x8c6d3f, { r: 0.5 }), 0, 0, back + 3, 3, 1.2, 1.4);
    add(BOX, M(0xf2c14e, { m: 0.9, r: 0.25 }), 0, 1.6, back + 3, 0.9, 0.7, 0.9);
    add(BOX, M(new THREE.Color().setHSL(0.02, 0.5, 0.35).getHex(), { r: 1 }), 0, 0.01, 1, 3, 0.02, D - 4, { cast: false });   // red carpet
    for (let i = 0; i < 3; i++) art(-W / 2 + 0.05, back + 4 + i * 4, Math.PI / 2, 2.2, 1.5), art(W / 2 - 0.05, back + 4 + i * 4, -Math.PI / 2, 2.2, 1.5);
    spot(0, back + 5, '📸', 'Read about it and take a photo', 'menu', 2.6);
    for (const s of [-1, 1]) { box(M(0x6b4a2e, { r: 0.6 }), s * 3, 0, back + D * 0.6, 2.4, 0.45, 0.55); seat(s * 3, back + D * 0.6, s > 0 ? -Math.PI / 2 : Math.PI / 2, 0.47, 'Sit on the bench'); }
    for (let i = 0; i < 4; i++) person(-4 + R() * 8, back + 6 + R() * (D - 9), R() * 6, new THREE.Color().setHSL(R(), 0.5, 0.5).getHex());
  }

  g.position.y = INSIDE_Y;
  fx.lights = () => { setLights(!lightsOn); return lightsOn; };
  const t0 = performance.now() / 1000;
  // per frame: doors, people, screens, fridges. st = where you are in the room
  const update = (dt, st) => { const t = performance.now() / 1000 - t0; for (const a of anims) a(dt, st, t); };
  return { group: g, boxes, spots, staff, fx, update, W, D, kind, shopCat, spawn: { x: 0, z: D / 2 - 3.4, ry: Math.PI } };
}
// moving pictures for screens: a TV channel and a film, drawn on a canvas a few times a second
function screenTex(kind, w, h) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const x = cv.getContext('2d');
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  let last = -1;
  const draw = (t) => {
    if (t - last < 0.12) return; last = t;
    if (kind === 'tv') {
      const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, `hsl(${(t * 20) % 360},60%,35%)`); g.addColorStop(1, `hsl(${(t * 20 + 120) % 360},60%,20%)`);
      x.fillStyle = g; x.fillRect(0, 0, w, h);
      x.fillStyle = 'rgba(255,255,255,.9)'; x.beginPath(); x.arc(w * (0.3 + 0.2 * Math.sin(t)), h * 0.55, 18 + 6 * Math.sin(t * 3), 0, 7); x.fill();
      x.fillStyle = '#c8102e'; x.fillRect(0, h - 26, w, 26); x.fillStyle = '#fff'; x.font = 'bold 14px sans-serif';
      const msg = 'PARTYVERSE NEWS  •  Tube running well  •  Sunny in the city  •  New Superchargers opening  •  ';
      x.fillText(msg + msg, -((t * 40) % x.measureText(msg).width), h - 8);
      x.fillStyle = 'rgba(255,255,255,.85)'; x.fillText('PV1', w - 40, 18);
    } else {
      // the film: a car chase across a sunset skyline
      const sky = x.createLinearGradient(0, 0, 0, h); sky.addColorStop(0, '#1b1f4b'); sky.addColorStop(0.6, '#e2725b'); sky.addColorStop(1, '#f6c177');
      x.fillStyle = sky; x.fillRect(0, 0, w, h);
      x.fillStyle = '#fbe7a1'; x.beginPath(); x.arc(w * 0.7, h * 0.62, 34, 0, 7); x.fill();
      for (let i = 0; i < 14; i++) { const bx = ((i * 61 - t * 60) % (w + 80) + w + 80) % (w + 80) - 40, bh = 40 + ((i * 37) % 70); x.fillStyle = '#20172b'; x.fillRect(bx, h * 0.78 - bh, 34, bh); }
      x.fillStyle = '#120d19'; x.fillRect(0, h * 0.78, w, h);
      const cx = w * 0.45 + Math.sin(t * 2) * 20; x.fillStyle = '#e6edf3'; x.fillRect(cx, h * 0.72, 60, 14); x.fillRect(cx + 12, h * 0.66, 32, 10);
      x.fillStyle = '#ffde8a'; x.fillRect(cx + 56, h * 0.735, 6, 4);
      x.fillStyle = 'rgba(0,0,0,.8)'; x.fillRect(0, 0, w, 18); x.fillRect(0, h - 18, w, 18);
    }
    tex.needsUpdate = true;
  };
  draw(0);
  return { tex, draw };
}
// a company name on a wall
function labelTex(text, accent) {
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 170; const x = cv.getContext('2d');
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, 1024, 170);
  x.fillStyle = typeof accent === 'string' ? accent : '#1f3b63'; x.font = '700 92px system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(text, 512, 90, 980);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}
// the view from an office window: sky, and towers with lit windows, lower the higher you are
function skylineTex(floor) {
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 256; const x = cv.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, '#8fb7e3'); g.addColorStop(0.7, '#d6e4f2'); g.addColorStop(1, '#eef2f5'); x.fillStyle = g; x.fillRect(0, 0, 1024, 256);
  let s = floor * 997 + 13; const R = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const horizon = 150 + Math.min(80, floor * 2);
  for (let i = 0; i < 70; i++) {
    const w = 18 + R() * 40, h = (20 + R() * 120) * (1 - Math.min(0.7, floor / 60)), bx = R() * 1024, by = horizon - h;
    x.fillStyle = `hsl(215, ${10 + R() * 12}%, ${55 + R() * 20}%)`; x.fillRect(bx, by, w, 256 - by);
    x.fillStyle = 'rgba(255,255,255,.35)'; for (let wy = by + 4; wy < 250; wy += 7) for (let wx = bx + 3; wx < bx + w - 3; wx += 6) if (R() < 0.5) x.fillRect(wx, wy, 3, 3);
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h; }
