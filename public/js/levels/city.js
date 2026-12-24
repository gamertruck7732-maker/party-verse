// City Drive: free-roam a golden-hour city in electric cars. Collect coins in the lanes (1 point)
// and hit delivery beacons (5 points). Stunt ramps give air time, the charging hub refills boost.
import * as THREE from 'three';
import { Level } from './kit.js';
import { BLOCKS, BLOCK, ROAD, PITCH, HALF, LANE, roadAt, blockAt, BLOCK_KIND, RAMPS, CITY_SPOTS, DROP_FROM, RING_FROM, CITY_SPAWN } from './citylayout.js';
import { buildCar, animateCar } from '../vehicle.js';

function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

// lit-window facade texture: one shared canvas, UVs scaled per building
let facadeTex = null;
function facade() {
  if (facadeTex) return facadeTex;
  const c = document.createElement('canvas'); c.width = 128; c.height = 128;
  const x = c.getContext('2d'), R = rng(77);
  // glow map: black walls, only lit windows emit
  const g = document.createElement('canvas'); g.width = g.height = 128;
  const y = g.getContext('2d'); y.fillStyle = '#000'; y.fillRect(0, 0, 128, 128);
  const wall = x.createLinearGradient(0, 0, 0, 128); wall.addColorStop(0, '#f4f6fa'); wall.addColorStop(1, '#d9dee7');
  x.fillStyle = wall; x.fillRect(0, 0, 128, 128);
  x.fillStyle = 'rgba(0,0,0,.08)'; for (let j = 0; j < 8; j++) x.fillRect(0, j * 16 + 14, 128, 2);
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
    const lit = R() < 0.42, warm = R() < 0.55;
    const glass = x.createLinearGradient(0, j * 16 + 4, 0, j * 16 + 13);
    if (lit) { glass.addColorStop(0, warm ? '#ffeec4' : '#dff0ff'); glass.addColorStop(1, warm ? '#ffc777' : '#9fd0ff'); }
    else { glass.addColorStop(0, '#5f7896'); glass.addColorStop(1, '#25324a'); }
    x.fillStyle = glass; x.fillRect(i * 16 + 3, j * 16 + 4, 10, 9);
    if (lit) { y.fillStyle = warm ? '#ffcf86' : '#a9d6ff'; y.fillRect(i * 16 + 3, j * 16 + 4, 10, 9); }
  }
  const mk = (cv) => { const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  facadeTex = mk(c); facadeTex.glow = mk(g);
  return facadeTex;
}
function laneTex(len) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 512;
  const x = c.getContext('2d');
  x.fillStyle = '#2e333c'; x.fillRect(0, 0, 64, 512);
  x.fillStyle = '#e8e2c9';
  for (let y = 0; y < 512; y += 64) x.fillRect(30, y + 8, 4, 34);     // dashed centre line
  x.fillStyle = '#9aa0aa'; x.fillRect(2, 0, 2, 512); x.fillRect(60, 0, 2, 512);
  const t = new THREE.CanvasTexture(c); t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, len / 24); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export class CityDrive extends Level {
  constructor(scene, seed) {
    super(scene, seed);
    this.type = 'score';
    this.drive = true;
    this.killY = -60;
    this.theme = ['#4a6fe0', '#ffc9a0', '#ffe6c4'];
    this.spots = CITY_SPOTS;
    this.pickR = 3.2;
    this.dropFrom = DROP_FROM; this.ringFrom = RING_FROM;
    const boxes = [];
    this.world = { boxes, movers: [], ramps: RAMPS, half: HALF };
    const span = HALF * 2;
    // ground + roads
    this.box({ x: 0, y: -0.5, z: 0, w: span + 40, h: 1, d: span + 40, color: '#2b3038' });
    const roadMat = (len) => new THREE.MeshStandardMaterial({ map: laneTex(len), roughness: 0.85 });
    for (let k = 0; k <= BLOCKS; k++) {
      const a = new THREE.Mesh(new THREE.PlaneGeometry(ROAD, span), roadMat(span)); a.rotation.x = -Math.PI / 2; a.position.set(roadAt(k), 0.01, 0); a.receiveShadow = true; this.add(a);
      const b = new THREE.Mesh(new THREE.PlaneGeometry(ROAD, span), roadMat(span)); b.rotation.x = -Math.PI / 2; b.rotation.z = Math.PI / 2; b.position.set(0, 0.012, roadAt(k)); b.receiveShadow = true; this.add(b);
    }
    // intersections: clean asphalt squares over the crossing lane lines, with zebra crossings
    const inter = new THREE.MeshStandardMaterial({ color: '#30353e', roughness: 0.85 });
    const zebra = new THREE.MeshStandardMaterial({ color: '#e6e8ee', roughness: 0.7 });
    for (let i = 0; i <= BLOCKS; i++) for (let j = 0; j <= BLOCKS; j++) {
      const q = new THREE.Mesh(new THREE.PlaneGeometry(ROAD, ROAD), inter); q.rotation.x = -Math.PI / 2; q.position.set(roadAt(i), 0.02, roadAt(j)); this.add(q);
      for (let s = 0; s < 4; s++) for (let n = -2; n <= 2; n++) {
        const z = new THREE.Mesh(new THREE.PlaneGeometry(1, 2.4), zebra); z.rotation.x = -Math.PI / 2;
        const a = s * Math.PI / 2, off = ROAD / 2 + 1.4;
        z.position.set(roadAt(i) + Math.sin(a) * off + Math.cos(a) * n * 2, 0.025, roadAt(j) + Math.cos(a) * off - Math.sin(a) * n * 2);
        z.rotation.z = a; this.add(z);
      }
    }
    // blocks
    const towerCols = ['#dfe6ef', '#9fb3c8', '#5f7389', '#c6d2df', '#30394a', '#e9e4dc'];
    const walk = new THREE.MeshStandardMaterial({ color: '#b9bfc8', roughness: 0.9 });
    const grass = new THREE.MeshStandardMaterial({ color: '#69b35a', roughness: 1 });
    const trunk = new THREE.MeshStandardMaterial({ color: '#7a5a3c' }), leaf = new THREE.MeshStandardMaterial({ color: '#3f9a4b', roughness: 0.9 });
    const treeGeo = new THREE.IcosahedronGeometry(2.2, 0), trunkGeo = new THREE.CylinderGeometry(0.3, 0.4, 2.4, 6);
    const tree = (x, z, s = 1) => { const t = new THREE.Mesh(trunkGeo, trunk); t.position.set(x, 1.2 * s, z); t.scale.setScalar(s); t.castShadow = true; this.add(t); const l = new THREE.Mesh(treeGeo, leaf); l.position.set(x, 3.4 * s, z); l.scale.setScalar(s); l.castShadow = true; this.add(l); boxes.push({ x, z, hx: 0.5, hz: 0.5, top: 5.5 * s }); };
    this.hub = null;
    for (const B of BLOCK_KIND) {
      const cx = blockAt(B.i), cz = blockAt(B.j), R = rng(B.seed);
      const pad = new THREE.Mesh(new THREE.BoxGeometry(BLOCK, 0.2, BLOCK), B.k === 'park' ? grass : walk); pad.position.set(cx, 0.1, cz); pad.receiveShadow = true; this.add(pad);
      if (B.k === 'tower') {
        // 2x2 lots, some merged into one big tower
        const big = R() < 0.25;
        const lots = big ? [[0, 0, BLOCK - 8]] : [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => [a * BLOCK / 4, b * BLOCK / 4, BLOCK / 2 - 5]);
        for (const [ox, oz, size] of lots) {
          const h = (big ? 46 : 14) + R() * (big ? 40 : 34), w = size - R() * 3, d = size - R() * 3;
          const g = new THREE.BoxGeometry(w, h, d);
          const uv = g.attributes.uv;
          for (let n = 0; n < uv.count; n++) { const f = Math.floor(n / 4); const sx = f < 2 ? d : w; uv.setXY(n, uv.getX(n) * sx / 6, uv.getY(n) * (f === 2 || f === 3 ? d / 6 : h / 5)); }
          const col = towerCols[Math.floor(R() * towerCols.length)];
          const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: col, map: facade(), emissive: '#ffffff', emissiveMap: facade().glow, emissiveIntensity: 0.9, roughness: 0.32, metalness: 0.35, envMapIntensity: 1.2 }));
          m.position.set(cx + ox, h / 2 + 0.2, cz + oz); m.castShadow = true; m.receiveShadow = true; this.add(m);
          // rooftop detail
          if (R() < 0.6) { const r = new THREE.Mesh(new THREE.BoxGeometry(w * 0.4, 2.2, d * 0.4), new THREE.MeshStandardMaterial({ color: '#8b97a6' })); r.position.set(cx + ox, h + 1.3, cz + oz); this.add(r); }
          boxes.push({ x: cx + ox, z: cz + oz, hx: w / 2, hz: d / 2, top: h + 0.2 });
        }
      } else if (B.k === 'park') {
        for (let n = 0; n < 7; n++) tree(cx + (R() - 0.5) * (BLOCK - 8), cz + (R() - 0.5) * (BLOCK - 8), 0.8 + R() * 0.5);
        const pond = new THREE.Mesh(new THREE.CircleGeometry(5 + R() * 3, 24), new THREE.MeshStandardMaterial({ color: '#5bc4e8', roughness: 0.1, metalness: 0.3 }));
        pond.rotation.x = -Math.PI / 2; pond.position.set(cx + (R() - 0.5) * 8, 0.22, cz + (R() - 0.5) * 8); this.add(pond);
      } else if (B.k === 'plaza') {
        // open plaza with a holo sign
        const sign = new THREE.Mesh(new THREE.TorusGeometry(5, 0.35, 10, 48), new THREE.MeshStandardMaterial({ color: '#7fd8ff', emissive: '#3fb8ff', emissiveIntensity: 1.2 }));
        sign.position.set(cx, 8, cz); this.add(sign); this.decor.push((t) => { sign.rotation.y = t * 0.6; });
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.6, 3, 10), new THREE.MeshStandardMaterial({ color: '#9aa4b1' })); post.position.set(cx, 1.5, cz); this.add(post);
        boxes.push({ x: cx, z: cz, hx: 0.6, hz: 0.6, top: 3 });
      } else if (B.k === 'hub') {
        // charging hub: a canopy over two rows of chargers. Parking here refills boost.
        const canopy = new THREE.Mesh(new THREE.BoxGeometry(BLOCK - 6, 0.6, 14), new THREE.MeshStandardMaterial({ color: '#f1f3f6', emissive: '#ffffff', emissiveIntensity: 0.15 }));
        canopy.position.set(cx, 6, cz); canopy.castShadow = true; this.add(canopy);
        for (const s of [-1, 1]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.6, 6, 0.6), new THREE.MeshStandardMaterial({ color: '#c9ced6' })); leg.position.set(cx + s * (BLOCK / 2 - 4), 3, cz); this.add(leg); boxes.push({ x: leg.position.x, z: cz, hx: 0.4, hz: 0.4, top: 6 }); }
        const strip = new THREE.Mesh(new THREE.BoxGeometry(BLOCK - 7, 0.08, 0.2), new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#e8f4ff', emissiveIntensity: 2 }));
        strip.position.set(cx, 5.66, cz); this.add(strip);
        for (let n = -4; n <= 4; n++) for (const s of [-1, 1]) {
          const ch = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.8, 0.4), new THREE.MeshStandardMaterial({ color: '#e9ecef', metalness: 0.4, roughness: 0.3 }));
          ch.position.set(cx + n * 3.6, 0.9, cz + s * 9); ch.castShadow = true; this.add(ch);
          const led = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.12, 0.42), new THREE.MeshStandardMaterial({ color: '#ff3344', emissive: '#ff2233', emissiveIntensity: 1.6 }));
          led.position.set(cx + n * 3.6, 1.6, cz + s * 9); this.add(led);
          boxes.push({ x: cx + n * 3.6, z: cz + s * 9, hx: 0.35, hz: 0.3, top: 1.8 });
        }
        this.hub = { x: cx, z: cz, hx: BLOCK / 2 - 3, hz: 7 };
        const lbl = new THREE.Mesh(new THREE.PlaneGeometry(10, 1.6), new THREE.MeshBasicMaterial({ map: textTex('⚡ CHARGING HUB', '#ffffff', '#141a26'), transparent: true }));
        lbl.position.set(cx, 6, cz + 7.05); this.add(lbl);
      }
    }
    // street lights along every road
    const lampPole = new THREE.CylinderGeometry(0.12, 0.16, 7, 6), lampHead = new THREE.BoxGeometry(1.6, 0.2, 0.5);
    const poleM = new THREE.MeshStandardMaterial({ color: '#4b5361' }), headM = new THREE.MeshStandardMaterial({ color: '#fff7e0', emissive: '#ffe9b5', emissiveIntensity: 1.4 });
    for (let k = 0; k <= BLOCKS; k++) for (let b = 0; b < BLOCKS; b++) for (const s of [-1, 1]) {
      const c = roadAt(k) + s * (ROAD / 2 + 0.8), along = blockAt(b);
      for (const [x, z, ry] of [[c, along, s > 0 ? Math.PI : 0], [along, c, s > 0 ? -Math.PI / 2 : Math.PI / 2]]) {
        const p = new THREE.Mesh(lampPole, poleM); p.position.set(x, 3.5, z); this.add(p);
        const h = new THREE.Mesh(lampHead, headM); h.position.set(x, 7, z); h.rotation.y = ry + Math.PI / 2; this.add(h);
      }
    }
    // traffic lights at intersections (decor, cycling)
    this.lights = [];
    const tlM = (c) => new THREE.MeshStandardMaterial({ color: '#222', emissive: c, emissiveIntensity: 0 });
    for (let i = 0; i <= BLOCKS; i++) for (let j = 0; j <= BLOCKS; j++) {
      if ((i + j) % 2) continue;
      const x = roadAt(i) + ROAD / 2 + 0.6, z = roadAt(j) + ROAD / 2 + 0.6;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 4.4, 6), poleM); pole.position.set(x, 2.2, z); this.add(pole);
      const g = new THREE.Group(); g.position.set(x, 4.6, z); this.add(g);
      const bx = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.4, 0.4), new THREE.MeshStandardMaterial({ color: '#1d2128' })); g.add(bx);
      const ms = ['#ff3344', '#ffbb22', '#33dd77'].map((c, n) => { const m = tlM(c); const l = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), m); l.position.set(0, 0.42 - n * 0.42, 0.22); g.add(l); return m; });
      this.lights.push({ ms, ph: (i * 3 + j) % 7 });
    }
    this.decor.push((t) => { for (const L of this.lights) { const p = Math.floor((t + L.ph * 1.7) / 4) % 3; L.ms.forEach((m, n) => { m.emissiveIntensity = n === p ? 2 : 0; }); } });
    // city edge: a low barrier with a glowing strip, so you can see where the city ends
    const barM = new THREE.MeshStandardMaterial({ color: '#2a3140' }), glowM = new THREE.MeshStandardMaterial({ color: '#5b8cff', emissive: '#5b8cff', emissiveIntensity: 1.4 });
    for (const [x, z, w, d] of [[0, HALF, span, 0.8], [0, -HALF, span, 0.8], [HALF, 0, 0.8, span], [-HALF, 0, 0.8, span]]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, 1.1, d), barM); b.position.set(x, 0.55, z); this.add(b);
      const g = new THREE.Mesh(new THREE.BoxGeometry(w + 0.02, 0.12, d + 0.02), glowM); g.position.set(x, 1.05, z); this.add(g);
    }
    // stunt ramps
    const rampM = new THREE.MeshStandardMaterial({ color: '#ffb020', roughness: 0.6 }), rampS = new THREE.MeshStandardMaterial({ color: '#1d2128' });
    for (const r of RAMPS) {
      const s = new THREE.Shape(); s.moveTo(-2.6, 0); s.lineTo(2.6, 0); s.lineTo(2.6, 1.3); s.closePath();
      const g = new THREE.ExtrudeGeometry(s, { depth: 6, bevelEnabled: false }); g.translate(0, 0, -3); g.rotateY(-Math.PI / 2);
      const m = new THREE.Mesh(g, [rampM, rampS]); m.position.set(r.x, 0, r.z); m.rotation.y = r.ry; m.castShadow = true; m.receiveShadow = true; this.add(m);
      const chev = new THREE.Mesh(new THREE.PlaneGeometry(5.5, 4.8), new THREE.MeshBasicMaterial({ map: textTex('▲ ▲ ▲', '#1d2128', null), transparent: true }));
      chev.rotation.x = -Math.PI / 2 + 0.24; chev.rotation.z = 0; const o = new THREE.Group(); o.position.set(r.x, 0.68, r.z); o.rotation.y = r.ry; chev.position.set(0, 0, 0.05); o.add(chev); this.add(o);
    }
    // traffic: each car loops round a block in the lane nearest the block, on a fixed schedule
    this.traffic = [];
    const paints = ['#e8ecf1', '#1c1f24', '#c8102e', '#2f5fd0', '#8e959e', '#f2f2f2', '#3b3f46', '#0f4c81'];
    const TR = rng(5150);
    for (let n = 0; n < 16; n++) {
      const bi = Math.floor(TR() * BLOCKS), bj = Math.floor(TR() * BLOCKS);
      const x0 = roadAt(bi) + LANE, x1 = roadAt(bi + 1) - LANE, z0 = roadAt(bj) + LANE, z1 = roadAt(bj + 1) - LANE;
      const pts = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
      const per = 2 * (x1 - x0) + 2 * (z1 - z0);
      const type = 1 + Math.floor(TR() * 3), mesh = buildCar(type, paints[n % paints.length]);
      this.add(mesh);
      const col = { x: x0, z: z0, hx: 1, hz: 2.4, ry: 0 };
      this.world.movers.push(col);
      this.traffic.push({ pts, per, off: TR() * per, speed: 7 + TR() * 4, mesh, col, state: { vx: 0, vz: 0, ry: 0, steer: 0, speed: 0, y: 0, vy: 0 } });
    }
    this.movers.push((t) => {
      for (const c of this.traffic) {
        let s = ((t * c.speed + c.off) % c.per + c.per) % c.per, k = 0;
        while (k < 4) { const [ax, az] = c.pts[k], [bx, bz] = c.pts[(k + 1) % 4], L = Math.hypot(bx - ax, bz - az); if (s <= L) { const f = s / L; c.col.x = ax + (bx - ax) * f; c.col.z = az + (bz - az) * f; c.col.ry = Math.atan2(bx - ax, bz - az); break; } s -= L; k++; }
      }
    });
    this.decor.push((t, dt) => {
      for (const c of this.traffic) {
        c.mesh.position.set(c.col.x, 0, c.col.z);
        c.mesh.rotation.y += ((((c.col.ry - c.mesh.rotation.y) % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI) * Math.min(1, (dt || 0.016) * 10);
        c.state.vx = Math.sin(c.col.ry) * c.speed; c.state.vz = Math.cos(c.col.ry) * c.speed; c.state.ry = c.col.ry; c.state.speed = c.speed;
        animateCar(c.mesh, c.state, dt || 0.016);
      }
    });
    // pickups
    this.coins = new Map();
    this.coinGeo = new THREE.CylinderGeometry(0.75, 0.75, 0.16, 24); this.coinGeo.rotateX(Math.PI / 2);
    this.goldMat = new THREE.MeshStandardMaterial({ color: '#ffd23f', metalness: 0.75, roughness: 0.22, emissive: '#7a5200', emissiveIntensity: 0.6 });
    this.beamMat = new THREE.MeshBasicMaterial({ color: '#57d8ff', transparent: true, opacity: 0.35, depthWrite: false });
    this.boxMat = new THREE.MeshStandardMaterial({ color: '#c99a63', roughness: 0.8 });
    this.ringMat = new THREE.MeshStandardMaterial({ color: '#c58bff', emissive: '#a46bff', emissiveIntensity: 2.2, metalness: 0.3, roughness: 0.3 });
    this.ringDisc = new THREE.MeshBasicMaterial({ color: '#c58bff', transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false });
    this.decor.push((t) => { for (const c of this.coins.values()) { c.mesh.rotation.y = c.ring ? t * 0.5 + c.spot : t * 2.4 + c.spot; if (c.inner) c.inner.position.y = Math.sin(t * 3 + c.spot) * 0.25; } });
  }
  addCoin(c, spot, value) {
    if (this.coins.has(c)) return;
    const [x, y, z] = CITY_SPOTS[spot], g = new THREE.Group();
    let inner;
    if (spot >= RING_FROM) {
      // sky ring: a glowing hoop facing along the road, with a soft inner disc
      const ring = new THREE.Mesh(new THREE.TorusGeometry(3.2, 0.32, 12, 48), this.ringMat); g.add(ring);
      const disc = new THREE.Mesh(new THREE.CircleGeometry(3, 32), this.ringDisc); g.add(disc);
      inner = new THREE.Group(); g.add(inner);
      g.position.set(x, y, z); this.add(g);
      this.coins.set(c, { mesh: g, inner: null, spot, value, ring: true });
      return;
    } else if (spot >= DROP_FROM) {
      // delivery beacon: tall light beam with a parcel in it
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 60, 20, 1, true), this.beamMat); beam.position.y = 30; g.add(beam);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(3, 0.18, 8, 40), new THREE.MeshBasicMaterial({ color: '#57d8ff' })); ring.rotation.x = Math.PI / 2; ring.position.y = 0.2; g.add(ring);
      inner = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.1, 1.4), this.boxMat); inner.castShadow = true; const p = new THREE.Group(); p.add(inner); p.position.y = 0; g.add(p); inner = p;
    } else { inner = new THREE.Mesh(this.coinGeo, this.goldMat); inner.castShadow = true; g.add(inner); }
    g.position.set(x, y, z); this.add(g);
    this.coins.set(c, { mesh: g, inner, spot, value });
  }
  removeCoin(c) { const k = this.coins.get(c); if (!k) return null; k.mesh.removeFromParent(); this.coins.delete(c); return CITY_SPOTS[k.spot]; }
  inHub(x, z) { const h = this.hub; return h && Math.abs(x - h.x) < h.hx && Math.abs(z - h.z) < h.hz; }
  spawn(i) {
    // a starting grid in two lanes down the avenue south of the hub
    // facing north up the central avenue, towards the middle of the city
    const lane = i % 2 ? LANE : -LANE, row = Math.floor(i / 2);
    return { x: roadAt(3) + lane, y: 0, z: roadAt(2) + 8 - row * 7, ry: 0 };
  }
  respawnPoint(body) { return { x: body.pos.x, y: 0, z: body.pos.z, ry: body.ry }; }
  isFinished() { return false; }

  // ---- bots: plan along the road grid to the best pickup, then drive to it ----
  botThink(bot, t) {
    const c = bot.car, m = bot.mem;
    if (!c) return { throttle: 0, steer: 0 };
    if (!m.goal || !this.coins.has(m.goal) || t > (m.until || 0)) {
      let best = null, bs = Infinity;
      for (const [id, k] of this.coins) {
        const [x, , z] = CITY_SPOTS[k.spot];
        const sc = Math.abs(x - c.x) + Math.abs(z - c.z) - k.value * 18 + Math.random() * (1 - bot.skill) * 60;
        if (sc < bs) { bs = sc; best = id; }
      }
      m.goal = best; m.until = t + 8; m.path = null;
    }
    if (!m.goal) return { throttle: 0.3, steer: 0 };
    const [gx, , gz] = CITY_SPOTS[this.coins.get(m.goal).spot];
    if (!m.path) m.path = route(c.x, c.z, gx, gz);
    while (m.path.length > 1 && Math.hypot(m.path[0][0] - c.x, m.path[0][1] - c.z) < 7) m.path.shift();
    const [tx, tz] = m.path[0] || [gx, gz];
    const want = Math.atan2(tx - c.x, tz - c.z);
    let d = want - c.ry; d = ((d % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
    const dist = Math.hypot(tx - c.x, tz - c.z);
    // stuck against something: back up and turn
    m.stuck = c.speed < 1.5 ? (m.stuck || 0) + 0.08 : 0;
    if (m.stuck > 1.2) { m.rev = t + 0.9; m.stuck = 0; m.path = null; }
    if (m.rev && t < m.rev) return { throttle: -1, steer: d > 0 ? 1 : -1 };
    const sharp = Math.abs(d) > 0.6;
    return { throttle: sharp && c.speed > 12 ? -0.3 : (dist < 10 && sharp ? 0.4 : 0.7 + bot.skill * 0.3), steer: Math.max(-1, Math.min(1, -d * 2.2)), brake: Math.abs(d) > 1.2 && c.speed > 10, boost: !sharp && dist > 50 && bot.skill > 0.5 };
  }
}

// grid route: drive along the road you're on to the intersection nearest the goal's road, then to the goal
function route(x, z, gx, gz) {
  const snap = (v) => Math.round((v + HALF - ROAD / 2) / PITCH);
  const ri = Math.max(0, Math.min(BLOCKS, snap(x))), rj = Math.max(0, Math.min(BLOCKS, snap(z)));
  const gi = Math.max(0, Math.min(BLOCKS, snap(gx))), gj = Math.max(0, Math.min(BLOCKS, snap(gz)));
  const onX = Math.abs(x - roadAt(ri)) < ROAD / 2 + 1;   // on a north-south road
  const pts = [];
  if (onX) { pts.push([roadAt(ri), roadAt(gj)]); if (ri !== gi) pts.push([roadAt(gi), roadAt(gj)]); }
  else { pts.push([roadAt(gi), roadAt(rj)]); if (rj !== gj) pts.push([roadAt(gi), roadAt(gj)]); }
  pts.push([gx, gz]);
  return pts;
}

function textTex(text, fg, bg) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 96;
  const x = c.getContext('2d');
  if (bg) { x.fillStyle = bg; x.fillRect(0, 0, 512, 96); }
  x.fillStyle = fg; x.font = '700 58px "Chakra Petch", -apple-system, "Segoe UI", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(text, 256, 50);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
