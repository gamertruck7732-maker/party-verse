// Lobby: a City Drive plaza at golden hour. A glass showroom with a car on a turntable,
// a row of Superchargers, a London street corner and a skyline all round, plus things to
// climb and bounce on while you wait for friends.
import * as THREE from 'three';
import { Level } from './kit.js';
import { buildCar } from '../vehicle.js';

const S = 2;                     // characters are drawn at twice city scale here, so cars and props are too
const canvasTex = (w, h, draw, rep = null) => {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep[0], rep[1]); }
  return t;
};
const font = (w, px) => `${w} ${px}px "Chakra Petch", "Google Sans Flex", system-ui, sans-serif`;

export class Hub extends Level {
  constructor(scene, seed) {
    super(scene, seed);
    this.killY = -20;
    this.theme = ['#2f4f86', '#d79a7a', '#ffd3a1'];   // golden hour over the city
    const dark = '#2b2f36';

    // ---- ground: asphalt square with painted bays, a pavement border and kerbs ----
    const asphalt = canvasTex(512, 512, (x, w, h) => {
      x.fillStyle = '#3a3e45'; x.fillRect(0, 0, w, h);
      for (let i = 0; i < 2600; i++) { const g = 50 + Math.random() * 30; x.fillStyle = `rgba(${g},${g},${g + 4},.5)`; x.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
    }, [8, 8]);
    const ground = this.box({ x: 0, y: -1, z: 0, w: 64, h: 2, d: 64, color: '#ffffff' });
    ground.mesh.material.map = asphalt; ground.mesh.material.roughness = 0.9; ground.mesh.material.needsUpdate = true;
    // painted lines: a big ring and the bays in front of the chargers
    const lineM = new THREE.MeshBasicMaterial({ color: '#f2f2ea', transparent: true, opacity: 0.85 });
    const ring = new THREE.Mesh(new THREE.RingGeometry(9.7, 10, 64), new THREE.MeshBasicMaterial({ color: '#f2f2ea', transparent: true, opacity: 0.45 })); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02; this.add(ring);
    for (let k = 0; k < 5; k++) { const l = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 9), lineM); l.rotation.x = -Math.PI / 2; l.position.set(18, 0.02, -12 + k * 6); l.rotation.z = Math.PI / 2; this.add(l); }
    for (let k = 0; k < 8; k++) { const zb = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 6), lineM); zb.rotation.x = -Math.PI / 2; zb.position.set(-7.7 + k * 2.2, 0.02, 22.8); this.add(zb); }
    const word = canvasTex(1024, 256, (x, w, h) => { x.fillStyle = 'rgba(0,0,0,0)'; x.fillRect(0, 0, w, h); x.fillStyle = 'rgba(245,240,225,.55)'; x.font = font(700, 150); x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('CITY DRIVE', w / 2, h / 2); });
    const wm = new THREE.Mesh(new THREE.PlaneGeometry(14, 3.5), new THREE.MeshBasicMaterial({ map: word, transparent: true })); wm.rotation.x = -Math.PI / 2; wm.position.set(0, 0.021, 0); this.add(wm);
    const yellow = new THREE.MeshBasicMaterial({ color: '#f5c842' });
    for (const s of [-1, 1]) { const l = new THREE.Mesh(new THREE.PlaneGeometry(64, 0.25), yellow); l.rotation.x = -Math.PI / 2; l.position.set(0, 0.025, s * 26.6); this.add(l); }
    // pavement all round with a kerb
    for (const [x, z, w, d] of [[0, -29.5, 64, 5], [0, 29.5, 64, 5], [-29.5, 0, 5, 54], [29.5, 0, 5, 54]]) this.box({ x, y: 0.15, z, w, h: 0.3, d, color: '#b9b3a8' });
    // low walls stop you wandering off the edge
    for (const [x, z, w, d] of [[0, -32.2, 64.4, 0.6], [0, 32.2, 64.4, 0.6], [-32.2, 0, 0.6, 64.4], [32.2, 0, 0.6, 64.4]]) this.box({ x, y: 1, z, w, h: 2, d, color: '#8a8076' });

    // ---- the showroom: glass box with a turntable car ----
    const sx = 0, sz = -16;
    const floor = this.box({ x: sx, y: 0.2, z: sz, w: 22, h: 0.4, d: 12, color: '#e9ebee' });
    floor.mesh.material.roughness = 0.15; floor.mesh.material.metalness = 0.1;
    this.box({ x: sx, y: 9, z: sz, w: 22.4, h: 0.5, d: 12.4, color: '#20242b' });                        // roof
    for (const [x, z] of [[-11, -6], [11, -6], [-11, 6], [11, 6]]) this.box({ x: sx + x, y: 4.6, z: sz + z, w: 0.4, h: 8.8, d: 0.4, color: '#20242b' });
    this.box({ x: sx, y: 4.6, z: sz - 6, w: 22, h: 8.8, d: 0.3, color: '#ffffff' });                        // back wall
    const glass = new THREE.MeshPhysicalMaterial({ color: '#cfe3f2', metalness: 0, roughness: 0.05, transmission: 0.0, transparent: true, opacity: 0.18 });
    for (const x of [-11, 11]) { const g = new THREE.Mesh(new THREE.BoxGeometry(0.1, 8.6, 11.6), glass); g.position.set(sx + x, 4.6, sz); this.add(g); }
    // collision for the side glass, with the front left open
    for (const x of [-11, 11]) this.box({ x: sx + x, y: 4.6, z: sz, w: 0.2, h: 8.6, d: 11.6, noMesh: true });
    // the brand sign on the roof edge
    const sign = canvasTex(1024, 128, (x, w, h) => {
      x.fillStyle = '#20242b'; x.fillRect(0, 0, w, h);
      x.fillStyle = '#ffffff'; x.font = font(700, 74); x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('CITY DRIVE', w / 2 - 90, h / 2 + 4);
      x.fillStyle = '#e8463a'; x.font = font(600, 40); x.fillText('SHOWROOM', w / 2 + 250, h / 2 + 6);
    });
    const sm = new THREE.Mesh(new THREE.PlaneGeometry(14, 1.75), new THREE.MeshBasicMaterial({ map: sign })); sm.position.set(sx, 8.1, sz + 6.3); this.add(sm);
    // turntable and car
    const turn = this.cyl({ x: sx, y: 0.55, z: sz, r: 4.6, h: 0.3, color: '#cfd3d8', segments: 48 });
    turn.mesh.material.metalness = 0.6; turn.mesh.material.roughness = 0.25;
    const show = buildCar(0, '#c8102e'); show.scale.setScalar(S); show.position.set(sx, 0.7, sz); this.add(show);
    this.decor.push((t) => { show.rotation.y = t * 0.35; });
    this.colliders.push({ kind: 'cyl', x: sx, y: 1.8, z: sz, r: 4.2, hy: 1.4, active: true, px: sx, py: 1.8, pz: sz, pry: 0 });
    // spot lights over the car
    const key = new THREE.PointLight('#fff1dc', 40, 18, 2); key.position.set(sx, 8, sz + 1); this.add(key);
    // info stands either side
    for (const [x, label] of [[-7.5, 'Roadster · flies'], [7.5, '0–60 in 1.9 s']]) {
      this.box({ x: sx + x, y: 1.4, z: sz + 3, w: 0.3, h: 2.2, d: 0.3, color: '#20242b' });
      const t = canvasTex(512, 256, (c, w, h) => { c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h); c.fillStyle = '#20242b'; c.font = font(700, 54); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(label, w / 2, h / 2); });
      const p = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.3), new THREE.MeshBasicMaterial({ map: t })); p.position.set(sx + x, 2.9, sz + 3.16); this.add(p);
    }

    // ---- Supercharger row with parked cars ----
    const paints = ['#e9edf2', '#1d1f24', '#2a62c9', '#c3c9d0'];
    for (let k = 0; k < 4; k++) {
      const z = -9 + k * 6;
      this.box({ x: 23.6, y: 1.6, z, w: 0.7, h: 3.2, d: 0.5, color: '#f4f4f4' });
      this.box({ x: 23.6, y: 3.35, z, w: 0.72, h: 0.35, d: 0.52, color: '#e31937' });
      const glow = new THREE.Mesh(new THREE.BoxGeometry(0.05, 2.2, 0.08), new THREE.MeshBasicMaterial({ color: '#7fd8ff' })); glow.position.set(23.24, 1.7, z); this.add(glow);
      if (k === 2) continue;                                   // one free bay
      const car = buildCar(k + 1 > 3 ? 1 : k + 1, paints[k]); car.scale.setScalar(S); car.position.set(17.6, 0, z); car.rotation.y = Math.PI / 2; this.add(car);
      this.box({ x: 17.6, y: 1.5, z, w: 9.6, h: 3, d: 3.9, noMesh: true });
    }
    // canopy over the chargers
    this.box({ x: 22, y: 7.4, z: 0, w: 6, h: 0.4, d: 26, color: '#20242b' });
    for (const z of [-12.5, 12.5]) this.box({ x: 24.6, y: 3.7, z, w: 0.4, h: 7.4, d: 0.4, color: '#20242b' });
    const sc = canvasTex(512, 96, (x, w, h) => { x.fillStyle = '#20242b'; x.fillRect(0, 0, w, h); x.fillStyle = '#e31937'; x.fillRect(16, 20, 56, 56); x.fillStyle = '#fff'; x.font = font(700, 52); x.textBaseline = 'middle'; x.fillText('⚡', 22, 50); x.font = font(700, 44); x.fillText('Supercharger', 90, 52); });
    const scm = new THREE.Mesh(new THREE.PlaneGeometry(7, 1.3), new THREE.MeshBasicMaterial({ map: sc })); scm.position.set(19, 7.4, 0); scm.rotation.y = -Math.PI / 2; this.add(scm);

    // ---- London street corner: bus, phone box, lamps, trees ----
    const busM = this.mat('#d4181f');
    const bus = new THREE.Group();
    const bodyB = new THREE.Mesh(new THREE.BoxGeometry(5, 8.4, 20), busM); bodyB.position.y = 4.8; bodyB.castShadow = true; bus.add(bodyB);
    const winM = new THREE.MeshStandardMaterial({ color: '#141a22', roughness: 0.1, metalness: 0.3 });
    for (const y of [4.2, 7.4]) for (const s of [-1, 1]) for (let k = 0; k < 6; k++) { const w = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.3, 2.4), winM); w.position.set(s * 2.53, y, -7.2 + k * 2.9); bus.add(w); }
    for (const y of [4.2, 7.4]) { const ws = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.4, 0.05), winM); ws.position.set(0, y, 10.03); bus.add(ws); }
    const band = new THREE.Mesh(new THREE.BoxGeometry(5.04, 0.3, 20.04), this.mat('#f1e6c8')); band.position.y = 5.7; bus.add(band);
    const whl = new THREE.MeshStandardMaterial({ color: '#111' });
    for (const z of [-6.5, 6.5]) for (const s of [-1, 1]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.6, 18), whl); w.rotation.z = Math.PI / 2; w.position.set(s * 2.4, 1, z); bus.add(w); }
    const dest = canvasTex(256, 64, (x, w, h) => { x.fillStyle = '#111'; x.fillRect(0, 0, w, h); x.fillStyle = '#ffd200'; x.font = font(700, 40); x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('38 City', w / 2, h / 2 + 2); });
    const dm = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 0.85), new THREE.MeshBasicMaterial({ map: dest })); dm.position.set(0, 8.75, 10.03); bus.add(dm);
    bus.position.set(-21, 0, 6); this.add(bus);
    this.box({ x: -21, y: 4.4, z: 6, w: 5, h: 8.8, d: 20, noMesh: true });
    // a step and the bus roof make a climb: step → crate → bus roof
    this.box({ x: -17.4, y: 1.2, z: 15, w: 2, h: 2.4, d: 2, color: '#9c7a4f' });
    this.box({ x: -18.4, y: 3.2, z: 12.4, w: 1.8, h: 1.6, d: 1.8, color: '#9c7a4f' });
    this.box({ x: -21, y: 9.15, z: 6, w: 5, h: 0.3, d: 20, color: '#d4181f' });
    // phone box
    const pb = new THREE.Group();
    const pbM = this.mat('#c8102e');
    const shell = new THREE.Mesh(new THREE.BoxGeometry(2.2, 5, 2.2), pbM); shell.position.y = 2.5; shell.castShadow = true; pb.add(shell);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.25, 2.4, 4, 1, false, 0, Math.PI), pbM); cap.rotation.set(0, 0, Math.PI / 2); cap.position.y = 5; pb.add(cap);
    for (const s of [-1, 1]) { const w = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.6, 0.05), new THREE.MeshStandardMaterial({ color: '#e8f0f2', emissive: '#ffe8b0', emissiveIntensity: 0.25 })); w.position.set(0, 2.9, s * 1.11); pb.add(w); }
    pb.position.set(-26.5, 0.3, -6); this.add(pb);
    this.box({ x: -26.5, y: 2.8, z: -6, w: 2.2, h: 5, d: 2.2, noMesh: true });
    // street lamps
    const poleM = this.mat('#1e2227'), lampM = new THREE.MeshStandardMaterial({ color: '#fff4d6', emissive: '#ffd99a', emissiveIntensity: 1.6 });
    for (const [x, z] of [[-27, -18], [-27, 18], [27, -20], [27, 20], [-10, 27], [10, 27]]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 9, 10), poleM); p.position.set(x, 4.8, z); p.castShadow = true; this.add(p);
      const l = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.5, 0.8), lampM); l.position.set(x, 9.4, z); this.add(l);
      this.colliders.push({ kind: 'cyl', x, y: 4.8, z, r: 0.25, hy: 4.5, active: true, px: x, py: 4.8, pz: z, pry: 0 });
    }
    // trees in planters along the front
    const trunkM = this.mat('#6b4a32'), leafM = this.mat('#4f8a3c');
    for (const x of [-16, -6, 6, 16]) {
      this.box({ x, y: 0.7, z: 27, w: 3, h: 1.4, d: 3, color: '#8a8076' });
      const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.35, 4), trunkM); tr.position.set(x, 3.2, 27); this.add(tr);
      const lf = new THREE.Mesh(new THREE.IcosahedronGeometry(2.2, 1), leafM); lf.position.set(x, 6.2, 27); lf.castShadow = true; this.add(lf);
    }
    // benches
    for (const x of [-11, 11]) { this.box({ x, y: 0.9, z: 22, w: 5, h: 0.3, d: 1.4, color: '#8b5e3c' }); for (const s of [-1, 1]) this.box({ x: x + s * 2.1, y: 0.4, z: 22, w: 0.3, h: 0.8, d: 1.2, color: '#1e2227' }); }

    // ---- shipping-container climb to a rooftop billboard ----
    const cont = [['#1f6f8b', -20, -22, 0], ['#c4572b', -14, -24.5, 1], ['#2d6a4f', -20, -22, 2], ['#a43b5c', -14, -24.5, 3]];
    for (const [c, x, z, lvl] of cont) {
      const it = this.box({ x, y: 1.5 + lvl * 3, z, w: 6.5, h: 3, d: 3, color: c });
      it.mesh.material.map = canvasTex(64, 16, (g, w, h) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(0,0,0,.18)'; for (let i = 0; i < w; i += 4) g.fillRect(i, 0, 2, h); }, [4, 1]);
      it.mesh.material.needsUpdate = true;
    }
    this.box({ x: -17, y: 12.3, z: -24.5, w: 10, h: 0.4, d: 5, color: '#5b6068' });                             // lookout deck
    // the billboard on top
    const bb = canvasTex(1024, 512, (x, w, h) => {
      const gr = x.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#0e1a33'); gr.addColorStop(1, '#2b3f74'); x.fillStyle = gr; x.fillRect(0, 0, w, h);
      x.fillStyle = '#ffd200'; x.font = font(700, 120); x.fillText('Live in', 60, 170); x.fillText('the city', 60, 300);
      x.fillStyle = '#ffffff'; x.font = font(500, 44); x.fillText('Drive · walk · work · fly the Roadster', 64, 400);
    });
    const bbm = new THREE.Mesh(new THREE.PlaneGeometry(12, 6), new THREE.MeshBasicMaterial({ map: bb })); bbm.position.set(-17, 17, -26.9); this.add(bbm);
    for (const x of [-22, -12]) this.box({ x, y: 14.5, z: -27.2, w: 0.4, h: 4.6, d: 0.4, color: '#1e2227' });
    // bounce pads styled as car-park speed humps... springs, to reach the deck faster
    for (const [x, z] of [[-9, -22], [6, 22]]) {
      const p = this.cyl({ x, y: 0.2, z, r: 1.5, h: 0.4, color: '#f5c842', bounce: 22 });
      void p;
    }

    // ---- skyline all round (scenery only) ----
    const winTex = (hue) => canvasTex(128, 256, (x, w, h) => {
      x.fillStyle = hue; x.fillRect(0, 0, w, h);
      for (let r = 0; r < 16; r++) for (let c = 0; c < 6; c++) {
        const lit = Math.random() < 0.35; x.fillStyle = lit ? `rgba(255,${200 + Math.random() * 40 | 0},140,.95)` : 'rgba(20,30,45,.75)';
        x.fillRect(8 + c * 20, 8 + r * 15.5, 13, 10);
      }
    });
    const texes = ['#7d8796', '#a3917c', '#5f6b7d', '#b9a58c', '#6d7a70'].map(winTex);
    for (let i = 0; i < 40; i++) {
      const a = i / 44 * Math.PI * 2 + this.rand() * 0.08, r = 78 + this.rand() * 45;
      const hgt = 14 + this.rand() ** 2 * 80 + (r - 78) * 0.5, w = 10 + this.rand() * 12, d = 10 + this.rand() * 12;
      const t = texes[i % texes.length].clone(); t.needsUpdate = true; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(Math.max(1, w / 10), Math.max(1, hgt / 20));
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, hgt, d), new THREE.MeshStandardMaterial({ map: t, roughness: 0.6, emissive: '#ffcc88', emissiveMap: t, emissiveIntensity: 0.15 }));
      m.position.set(Math.cos(a) * r, hgt / 2 - 2, Math.sin(a) * r); m.rotation.y = -a; this.add(m);
    }
    // low terraced fronts just beyond the walls, so the square sits in a street rather than a canyon
    const brick = winTex('#9a5a43');
    for (let i = 0; i < 18; i++) {
      const a = i / 18 * Math.PI * 2, r = 50, hgt = 10 + (i % 3) * 3;
      const t = brick.clone(); t.needsUpdate = true; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1.5, 0.7);
      const m = new THREE.Mesh(new THREE.BoxGeometry(16, hgt, 8), new THREE.MeshStandardMaterial({ map: t, roughness: 0.8, emissive: '#ffcc88', emissiveMap: t, emissiveIntensity: 0.12 }));
      m.position.set(Math.cos(a) * r, hgt / 2 - 0.5, Math.sin(a) * r); m.rotation.y = -a + Math.PI / 2; this.add(m);
    }
    // a tall clock tower off to one side, for a bit of London on the horizon
    const tower = new THREE.Group(), stone = this.mat('#c9b48a');
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(8, 70, 8), stone); shaft.position.y = 35; tower.add(shaft);
    const face = canvasTex(256, 256, (x, w, h) => { x.fillStyle = '#c9b48a'; x.fillRect(0, 0, w, h); x.fillStyle = '#f7f1df'; x.beginPath(); x.arc(128, 128, 104, 0, 7); x.fill(); x.strokeStyle = '#2a2a2a'; x.lineWidth = 8; x.stroke(); x.lineWidth = 10; x.beginPath(); x.moveTo(128, 128); x.lineTo(128, 50); x.moveTo(128, 128); x.lineTo(180, 150); x.stroke(); });
    for (let k = 0; k < 4; k++) { const f = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 6.4), new THREE.MeshBasicMaterial({ map: face })); const a = k * Math.PI / 2; f.position.set(Math.sin(a) * 4.02, 60, Math.cos(a) * 4.02); f.rotation.y = a; tower.add(f); }
    const spire = new THREE.Mesh(new THREE.ConeGeometry(5.2, 16, 4), this.mat('#3d4a3f')); spire.position.y = 78; spire.rotation.y = Math.PI / 4; tower.add(spire);
    tower.position.set(-95, -2, -80); this.add(tower);

    // ---- the way into the city: a garage door with a big sign ----
    const gx = 0, gz = 31;
    this.box({ x: gx, y: 5.2, z: gz - 0.2, w: 14, h: 1.2, d: 1, color: '#20242b' });
    const go = canvasTex(1024, 96, (x, w, h) => { x.fillStyle = '#20242b'; x.fillRect(0, 0, w, h); x.fillStyle = '#ffd200'; x.font = font(700, 60); x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('Into the city  ›', w / 2, h / 2 + 3); });
    const gom = new THREE.Mesh(new THREE.PlaneGeometry(13.6, 1.2), new THREE.MeshBasicMaterial({ map: go })); gom.position.set(gx, 5.2, gz - 0.72); gom.rotation.y = Math.PI; this.add(gom);
    const door = new THREE.Mesh(new THREE.PlaneGeometry(12, 4.6), new THREE.MeshStandardMaterial({ map: canvasTex(64, 64, (x, w, h) => { x.fillStyle = '#9aa1a9'; x.fillRect(0, 0, w, h); x.fillStyle = 'rgba(0,0,0,.25)'; for (let i = 0; i < h; i += 8) x.fillRect(0, i, w, 2); }, [1, 4]), metalness: 0.5, roughness: 0.4 }));
    door.position.set(gx, 2.3, gz + 0.25); door.rotation.y = Math.PI; this.add(door);

    this.colliders = this.colliders.filter(c => !c.noCollide);
    void dark;
  }
  spawn(i) {
    const a = i * 2.4 + Math.random();
    return { x: Math.cos(a) * 7, y: 0.5, z: 4 + Math.sin(a) * 5, ry: Math.PI + a * 0.2 };
  }
}
