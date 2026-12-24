// Blocky, fully customisable avatar (head, torso, jointed arms + legs) built from an avatar config.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { DEFAULT_AVATAR, sanitizeAvatar } from './catalog.js';
import { font, EMOJI_FONT } from './fonts.js';

const BODIES = {
  classic: { legH: 0.62, legW: 0.3, torsoH: 0.62, torsoW: 0.66, torsoD: 0.34, armW: 0.26, head: 0.5 },
  slim:    { legH: 0.66, legW: 0.25, torsoH: 0.62, torsoW: 0.54, torsoD: 0.3, armW: 0.22, head: 0.48 },
  chunky:  { legH: 0.56, legW: 0.36, torsoH: 0.64, torsoW: 0.84, torsoD: 0.48, armW: 0.3, head: 0.54 },
  tall:    { legH: 0.8, legW: 0.28, torsoH: 0.72, torsoW: 0.62, torsoD: 0.32, armW: 0.24, head: 0.48 },
  mini:    { legH: 0.4, legW: 0.28, torsoH: 0.46, torsoW: 0.58, torsoD: 0.34, armW: 0.24, head: 0.62 },
};

// ---------------- texture helpers (cached) ----------------
const texCache = new Map();
function canvasTex(key, w, h, draw) {
  if (texCache.has(key)) return texCache.get(key);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  texCache.set(key, t);
  return t;
}
function star(x, cx, cy, r, fill) {
  x.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r;
    x.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  x.closePath(); x.fillStyle = fill; x.fill();
}

function faceTex(face) {
  return canvasTex('face:' + face, 128, 128, (x) => {
    x.lineCap = 'round'; x.lineJoin = 'round';
    const ink = '#1e1e2e';
    const eye = (cx, cy, rx = 7, ry = 10) => { x.fillStyle = ink; x.beginPath(); x.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); x.fill(); x.fillStyle = '#fff'; x.beginPath(); x.arc(cx + 2, cy - 4, 2.5, 0, Math.PI * 2); x.fill(); };
    const closed = (cx, cy) => { x.strokeStyle = ink; x.lineWidth = 5; x.beginPath(); x.arc(cx, cy + 3, 8, Math.PI * 1.1, Math.PI * 1.9); x.stroke(); };
    const mouth = (fn) => { x.strokeStyle = ink; x.lineWidth = 5; x.beginPath(); fn(); x.stroke(); };
    const brows = (tilt) => { x.strokeStyle = ink; x.lineWidth = 5; x.beginPath(); x.moveTo(34, 34 - tilt); x.lineTo(54, 34 + tilt); x.moveTo(94, 34 - tilt); x.lineTo(74, 34 + tilt); x.stroke(); };
    switch (face) {
      case 'grin':
        eye(44, 52); eye(84, 52);
        x.fillStyle = ink; x.beginPath(); x.moveTo(36, 76); x.quadraticCurveTo(64, 112, 92, 76); x.closePath(); x.fill();
        x.fillStyle = '#fff'; x.fillRect(42, 77, 44, 7); break;
      case 'content': closed(44, 52); closed(84, 52); mouth(() => x.arc(64, 72, 14, 0.15 * Math.PI, 0.85 * Math.PI)); break;
      case 'wink': closed(44, 52); eye(84, 52); mouth(() => x.arc(64, 70, 18, 0.15 * Math.PI, 0.85 * Math.PI)); break;
      case 'surprised': eye(44, 50, 9, 12); eye(84, 50, 9, 12); x.fillStyle = ink; x.beginPath(); x.ellipse(64, 86, 8, 10, 0, 0, Math.PI * 2); x.fill(); break;
      case 'determined': eye(44, 54, 7, 8); eye(84, 54, 7, 8); brows(-5); mouth(() => { x.moveTo(50, 84); x.lineTo(78, 82); }); break;
      case 'sleepy':
        mouth(() => { x.moveTo(34, 54); x.lineTo(54, 54); x.moveTo(74, 54); x.lineTo(94, 54); });
        x.fillStyle = ink; x.beginPath(); x.arc(64, 84, 5, 0, Math.PI * 2); x.fill();
        x.font = font(800, 22); x.fillText('z', 98, 30); x.font = font(800, 14); x.fillText('z', 110, 18); break;
      case 'angry': eye(44, 56, 7, 8); eye(84, 56, 7, 8); brows(6); mouth(() => x.arc(64, 96, 14, 1.2 * Math.PI, 1.8 * Math.PI)); break;
      case 'tongue':
        eye(44, 52); closed(84, 52); mouth(() => x.arc(64, 70, 18, 0.15 * Math.PI, 0.85 * Math.PI));
        x.fillStyle = '#ff6f91'; x.beginPath(); x.ellipse(70, 90, 8, 9, 0, 0, Math.PI * 2); x.fill(); break;
      case 'cat':
        eye(44, 52, 7, 11); eye(84, 52, 7, 11);
        mouth(() => { x.moveTo(52, 76); x.quadraticCurveTo(58, 84, 64, 76); x.quadraticCurveTo(70, 84, 76, 76); });
        x.lineWidth = 3; x.beginPath();
        for (const s of [-1, 1]) for (const dy of [-4, 4]) { x.moveTo(64 + s * 24, 74 + dy); x.lineTo(64 + s * 46, 70 + dy * 2); }
        x.stroke();
        x.fillStyle = '#ff8fab'; x.beginPath(); x.moveTo(60, 70); x.lineTo(68, 70); x.lineTo(64, 75); x.fill(); break;
      case 'starry':
        star(x, 44, 52, 14, '#ffc400'); star(x, 84, 52, 14, '#ffc400');
        x.fillStyle = ink; x.beginPath(); x.moveTo(42, 76); x.quadraticCurveTo(64, 106, 86, 76); x.closePath(); x.fill(); break;
      case 'robot':
        x.fillStyle = '#1e1e2e'; x.beginPath(); x.roundRect(20, 36, 88, 34, 12); x.fill();
        x.fillStyle = '#5ff2ff'; x.shadowColor = '#5ff2ff'; x.shadowBlur = 10;
        x.fillRect(34, 48, 18, 10); x.fillRect(76, 48, 18, 10); x.shadowBlur = 0;
        x.fillStyle = '#1e1e2e'; for (let i = 0; i < 5; i++) x.fillRect(44 + i * 9, 84, 5, 10); break;
      default: // smile
        eye(44, 52); eye(84, 52); mouth(() => x.arc(64, 70, 18, 0.15 * Math.PI, 0.85 * Math.PI));
    }
    if (!['robot', 'starry'].includes(face)) {
      x.fillStyle = 'rgba(255,120,150,0.35)';
      x.beginPath(); x.ellipse(28, 74, 9, 5, 0, 0, Math.PI * 2); x.ellipse(100, 74, 9, 5, 0, 0, Math.PI * 2); x.fill();
    }
  });
}

function shirtTex(style, c1, c2, side) {
  return canvasTex(`shirt:${style}:${c1}:${c2}:${side}`, 128, 128, (x, w, h) => {
    x.fillStyle = c1; x.fillRect(0, 0, w, h);
    const front = side === 'front', back = side === 'back';
    if (style === 'stripes') { x.fillStyle = c2; for (let y = 8; y < h; y += 26) x.fillRect(0, y, w, 12); }
    if (style === 'checker') { x.fillStyle = c2; for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if ((i + j) % 2) x.fillRect(i * 32, j * 32, 32, 32); }
    if (style === 'star' && front) star(x, 64, 62, 34, c2);
    if (style === 'lightning' && front) {
      x.fillStyle = c2; x.beginPath();
      [[70, 10], [36, 70], [60, 70], [48, 118], [94, 50], [68, 50], [84, 10]].forEach(([a, b], i) => i ? x.lineTo(a, b) : x.moveTo(a, b));
      x.fill();
    }
    if (style === 'jersey') {
      x.fillStyle = c2; x.fillRect(0, 0, w, 10);
      if (front || back) { x.font = font(900, back ? 76 : 50, true); x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(back ? '7' : 'PV', 64, 70); }
    }
    if (style === 'hoodie') {
      if (front) {
        x.fillStyle = 'rgba(0,0,0,0.15)'; x.fillRect(28, 78, 72, 40);
        x.strokeStyle = c2; x.lineWidth = 4; x.beginPath(); x.moveTo(52, 0); x.lineTo(48, 44); x.moveTo(76, 0); x.lineTo(80, 44); x.stroke();
      }
      if (back) { x.fillStyle = 'rgba(0,0,0,0.18)'; x.beginPath(); x.ellipse(64, 6, 46, 26, 0, 0, Math.PI); x.fill(); }
    }
    if (style === 'suit' && front) {
      x.fillStyle = c2; x.beginPath(); x.moveTo(40, 0); x.lineTo(64, 64); x.lineTo(88, 0); x.fill();
      x.fillStyle = '#d7263d'; x.beginPath(); x.moveTo(58, 8); x.lineTo(70, 8); x.lineTo(72, 56); x.lineTo(64, 66); x.lineTo(56, 56); x.fill();
      x.fillStyle = 'rgba(0,0,0,0.25)'; x.beginPath(); x.arc(64, 84, 3, 0, 7); x.arc(64, 104, 3, 0, 7); x.fill();
    }
    if (style === 'tank' && (front || back)) { /* plain */ }
  });
}
function limbTex(kind, style, color, skin, accent) {
  // kind: 'arm' or 'leg'. Arms: sleeve on top, skin below. Legs: pants (shorts show skin below).
  return canvasTex(`limb:${kind}:${style}:${color}:${skin}:${accent}`, 64, 128, (x, w, h) => {
    if (kind === 'arm') {
      x.fillStyle = skin; x.fillRect(0, 0, w, h);
      const sleeve = style === 'tank' ? 0 : style === 'hoodie' || style === 'suit' ? 1 : 0.42;
      x.fillStyle = color; x.fillRect(0, 0, w, h * sleeve);
      if (style === 'stripes' && sleeve) { x.fillStyle = accent; x.fillRect(0, h * sleeve - 12, w, 8); }
      if ((style === 'hoodie' || style === 'suit') && sleeve) { x.fillStyle = style === 'suit' ? '#ffffff' : 'rgba(0,0,0,0.15)'; x.fillRect(0, h - 22, w, 10); x.fillStyle = skin; x.fillRect(0, h - 12, w, 12); }
    } else {
      x.fillStyle = color; x.fillRect(0, 0, w, h);
      if (style === 'shorts') { x.fillStyle = skin; x.fillRect(0, h * 0.5, w, h * 0.5); }
      if (style === 'stripe') { x.fillStyle = accent; x.fillRect(4, 0, 8, h); x.fillRect(w - 12, 0, 8, h); }
      if (style === 'cargo') { x.fillStyle = 'rgba(0,0,0,0.22)'; x.fillRect(8, 44, 48, 30); x.fillStyle = 'rgba(0,0,0,0.3)'; x.fillRect(8, 44, 48, 6); }
    }
  });
}

function nameSprite(name, { level = 0, verified = false } = {}) {
  const c = document.createElement('canvas');
  c.width = 320; c.height = 72;
  const x = c.getContext('2d');
  const badge = level ? `Lv ${level}` : '';
  // name tag: dark glass pill, level chip in the accent colour
  x.font = font(700, 30, true);
  const nw = x.measureText(name).width;
  x.font = font(700, 19, true);
  const bw = badge ? x.measureText(badge).width + 14 : 0;
  const total = Math.min(316, nw + 26 + (bw ? bw + 8 : 0) + (verified ? 26 : 0));
  const left = (320 - total) / 2;
  x.fillStyle = 'rgba(10, 15, 26, 0.72)'; x.strokeStyle = 'rgba(170, 195, 255, 0.35)'; x.lineWidth = 2;
  x.beginPath(); x.roundRect(left, 14, total, 44, 12); x.fill(); x.stroke();
  let cx = left + 13;
  x.textBaseline = 'middle';
  if (bw) {
    x.fillStyle = '#5b8cff'; x.beginPath(); x.roundRect(cx - 3, 23, bw, 26, 7); x.fill();
    x.fillStyle = '#ffffff'; x.font = font(700, 19, true); x.fillText(badge, cx + 4, 37);
    cx += bw + 6;
  }
  x.fillStyle = '#eef2fb'; x.font = font(700, 30, true); x.fillText(name, cx, 37);
  cx += nw + 6;
  if (verified) { x.fillStyle = '#4ea8ff'; x.beginPath(); x.arc(cx + 10, 35, 11, 0, 7); x.fill(); x.strokeStyle = '#fff'; x.lineWidth = 3; x.beginPath(); x.moveTo(cx + 5, 35); x.lineTo(cx + 9, 40); x.lineTo(cx + 16, 30); x.stroke(); }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.scale.set(2.4, 0.54, 1);
  s.renderOrder = 10;
  return s;
}

// ---------------- accessory builders ----------------
const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.55, ...o });
const mesh = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; return m; };

function buildHair(style, h, color) {
  const g = new THREE.Group();
  if (style === 'none') return g;
  const m = std(color, { roughness: 0.8 });
  const cap = () => g.add(mesh(new RoundedBoxGeometry(h * 1.08, h * 0.3, h * 1.08, 2, 0.06), m, 0, h * 0.85, -0.01));
  const backSlab = (len) => g.add(mesh(new THREE.BoxGeometry(h * 1.06, len, h * 0.16), m, 0, h * 0.95 - len / 2, -h * 0.5));
  switch (style) {
    case 'short': cap(); backSlab(h * 0.5); break;
    case 'spiky':
      cap(); backSlab(h * 0.45);
      for (let i = 0; i < 7; i++) {
        const sp = mesh(new THREE.ConeGeometry(h * 0.13, h * 0.38, 4), m, (i % 4 - 1.5) * h * 0.26, h * 1.08, (Math.floor(i / 4) - 0.3) * h * 0.38);
        sp.rotation.set((Math.random() - 0.5) * 0.4, 0, (i % 4 - 1.5) * -0.25); g.add(sp);
      }
      break;
    case 'long':
      cap(); backSlab(h * 1.35);
      for (const s of [-1, 1]) g.add(mesh(new THREE.BoxGeometry(h * 0.14, h * 0.95, h * 0.7), m, s * h * 0.55, h * 0.45, -h * 0.12));
      break;
    case 'swoop': {
      cap(); backSlab(h * 0.5);
      const f = mesh(new THREE.BoxGeometry(h * 0.85, h * 0.22, h * 0.3), m, -h * 0.1, h * 0.8, h * 0.45); f.rotation.z = 0.35; g.add(f);
      break;
    }
    case 'bob':
      cap(); backSlab(h * 0.8);
      for (const s of [-1, 1]) g.add(mesh(new THREE.BoxGeometry(h * 0.14, h * 0.7, h * 0.95), m, s * h * 0.56, h * 0.55, -h * 0.02));
      break;
    case 'ponytail': {
      cap(); backSlab(h * 0.5);
      const t = mesh(new THREE.CylinderGeometry(h * 0.13, h * 0.06, h * 0.9, 8), m, 0, h * 0.45, -h * 0.68); t.rotation.x = 0.4; g.add(t);
      g.add(mesh(new THREE.SphereGeometry(h * 0.16, 10, 8), m, 0, h * 0.85, -h * 0.6));
      break;
    }
    case 'buns':
      cap(); backSlab(h * 0.5);
      for (const s of [-1, 1]) g.add(mesh(new THREE.SphereGeometry(h * 0.24, 12, 10), m, s * h * 0.36, h * 1.08, -h * 0.05));
      break;
    case 'afro':
      g.add(mesh(new THREE.IcosahedronGeometry(h * 0.78, 1), m, 0, h * 0.72, -h * 0.12));
      break;
    case 'mohawk':
      g.add(mesh(new THREE.BoxGeometry(h * 0.18, h * 0.42, h * 1.1), m, 0, h * 1.12, -h * 0.05));
      backSlab(h * 0.3);
      break;
  }
  return g;
}

function buildHat(type, h, color, accent) {
  const g = new THREE.Group();
  const m = std(color), a = std(accent), dark = std('#22223a'), white = std('#ffffff');
  const top = h * 0.98;
  switch (type) {
    case 'cap': {
      g.add(mesh(new THREE.SphereGeometry(h * 0.56, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), m, 0, top - h * 0.12, 0));
      const brim = mesh(new THREE.BoxGeometry(h * 0.9, h * 0.05, h * 0.5), m, 0, top - h * 0.1, h * 0.55); g.add(brim);
      g.add(mesh(new THREE.SphereGeometry(h * 0.06, 8, 6), a, 0, top + h * 0.42, 0));
      break;
    }
    case 'beanie': {
      const b = mesh(new THREE.SphereGeometry(h * 0.58, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), m, 0, top - h * 0.18, 0); b.scale.y = 1.05; g.add(b);
      g.add(mesh(new THREE.CylinderGeometry(h * 0.59, h * 0.59, h * 0.18, 16), a, 0, top - h * 0.14, 0));
      g.add(mesh(new THREE.SphereGeometry(h * 0.14, 10, 8), a, 0, top + h * 0.45, 0));
      break;
    }
    case 'party':
      g.add(mesh(new THREE.ConeGeometry(h * 0.32, h * 0.8, 16), m, 0, top + h * 0.38, 0));
      g.add(mesh(new THREE.SphereGeometry(h * 0.1, 8, 6), a, 0, top + h * 0.8, 0));
      g.rotation.z = 0.2; break;
    case 'chef':
      g.add(mesh(new THREE.CylinderGeometry(h * 0.5, h * 0.48, h * 0.3, 16), white, 0, top + h * 0.1, 0));
      g.add(mesh(new THREE.SphereGeometry(h * 0.52, 14, 10), white, 0, top + h * 0.45, 0));
      break;
    case 'tophat':
      g.add(mesh(new THREE.CylinderGeometry(h * 0.75, h * 0.75, h * 0.06, 24), dark, 0, top, 0));
      g.add(mesh(new THREE.CylinderGeometry(h * 0.45, h * 0.45, h * 0.75, 24), dark, 0, top + h * 0.4, 0));
      g.add(mesh(new THREE.CylinderGeometry(h * 0.46, h * 0.46, h * 0.14, 24), m, 0, top + h * 0.1, 0));
      break;
    case 'headphones': {
      const band = mesh(new THREE.TorusGeometry(h * 0.6, h * 0.06, 8, 24, Math.PI), m, 0, h * 0.5, 0); g.add(band);
      for (const s of [-1, 1]) { const cup = mesh(new THREE.CylinderGeometry(h * 0.22, h * 0.22, h * 0.14, 16), a, s * h * 0.58, h * 0.45, 0); cup.rotation.z = Math.PI / 2; g.add(cup); }
      break;
    }
    case 'cowboy': {
      const brim = mesh(new THREE.CylinderGeometry(h * 0.95, h * 0.95, h * 0.05, 24), m, 0, top - h * 0.02, 0); g.add(brim);
      g.add(mesh(new THREE.CylinderGeometry(h * 0.42, h * 0.5, h * 0.45, 16), m, 0, top + h * 0.22, 0));
      g.add(mesh(new THREE.CylinderGeometry(h * 0.51, h * 0.51, h * 0.08, 16), a, 0, top + h * 0.05, 0));
      break;
    }
    case 'propeller': {
      g.add(mesh(new THREE.SphereGeometry(h * 0.55, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), m, 0, top - h * 0.12, 0));
      g.add(mesh(new THREE.CylinderGeometry(h * 0.03, h * 0.03, h * 0.2), dark, 0, top + h * 0.48, 0));
      const blades = mesh(new THREE.BoxGeometry(h * 1.2, h * 0.03, h * 0.14), a, 0, top + h * 0.58, 0); blades.name = 'spin'; g.add(blades);
      break;
    }
    case 'bunny':
      for (const s of [-1, 1]) {
        const ear = mesh(new THREE.CapsuleGeometry(h * 0.1, h * 0.6, 4, 8), m, s * h * 0.22, top + h * 0.42, 0); ear.rotation.z = -s * 0.18; g.add(ear);
        const inner = mesh(new THREE.CapsuleGeometry(h * 0.05, h * 0.45, 4, 8), std('#ffb3c8'), s * h * 0.22, top + h * 0.42, h * 0.06); inner.rotation.z = -s * 0.18; g.add(inner);
      }
      break;
    case 'viking': {
      const metal = std('#b0b7c3', { metalness: 0.6, roughness: 0.3 });
      g.add(mesh(new THREE.SphereGeometry(h * 0.58, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), metal, 0, top - h * 0.16, 0));
      g.add(mesh(new THREE.CylinderGeometry(h * 0.59, h * 0.59, h * 0.1, 16), std('#8d6e63'), 0, top - h * 0.12, 0));
      for (const s of [-1, 1]) { const horn = mesh(new THREE.ConeGeometry(h * 0.12, h * 0.55, 10), std('#fff4dc'), s * h * 0.62, top + h * 0.2, 0); horn.rotation.z = -s * 0.9; g.add(horn); }
      break;
    }
    case 'wizard': {
      g.add(mesh(new THREE.CylinderGeometry(h * 0.8, h * 0.8, h * 0.05, 24), m, 0, top, 0));
      const cone = mesh(new THREE.ConeGeometry(h * 0.45, h * 1.2, 16), m, 0, top + h * 0.6, 0); cone.rotation.z = 0.15; g.add(cone);
      const st = mesh(new THREE.OctahedronGeometry(h * 0.1), std(accent, { emissive: accent, emissiveIntensity: 0.6 }), h * 0.12, top + h * 0.55, h * 0.38); g.add(st);
      break;
    }
    case 'halo': {
      const halo = mesh(new THREE.TorusGeometry(h * 0.42, h * 0.05, 8, 32), std('#ffe680', { emissive: '#ffd23f', emissiveIntensity: 1 }), 0, top + h * 0.35, 0);
      halo.rotation.x = Math.PI / 2; halo.name = 'bob'; g.add(halo);
      break;
    }
    case 'crown': {
      const gold = std('#ffd23f', { metalness: 0.7, roughness: 0.25, emissive: '#553300' });
      g.add(mesh(new THREE.CylinderGeometry(h * 0.48, h * 0.48, h * 0.24, 20, 1, true), gold, 0, top + h * 0.1, 0));
      for (let i = 0; i < 6; i++) {
        const a2 = i / 6 * Math.PI * 2;
        g.add(mesh(new THREE.ConeGeometry(h * 0.1, h * 0.26, 6), gold, Math.cos(a2) * h * 0.44, top + h * 0.33, Math.sin(a2) * h * 0.44));
        g.add(mesh(new THREE.SphereGeometry(h * 0.05, 6, 4), std(i % 2 ? '#ff3d6e' : '#4ea8ff'), Math.cos(a2) * h * 0.48, top + h * 0.1, Math.sin(a2) * h * 0.48));
      }
      break;
    }
  }
  return g;
}

function buildGlasses(type, h, accent) {
  const g = new THREE.Group();
  const z = h * 0.52, y = h * 0.52;
  const frame = std('#1e1e2e');
  switch (type) {
    case 'round':
      for (const s of [-1, 1]) g.add(mesh(new THREE.TorusGeometry(h * 0.12, h * 0.025, 8, 20), frame, s * h * 0.17, y, z));
      g.add(mesh(new THREE.BoxGeometry(h * 0.12, h * 0.03, h * 0.03), frame, 0, y, z));
      break;
    case '3d':
      g.add(mesh(new THREE.BoxGeometry(h * 0.8, h * 0.24, h * 0.04), std('#ffffff'), 0, y, z));
      g.add(mesh(new THREE.BoxGeometry(h * 0.26, h * 0.16, h * 0.02), std('#ff3d3d', { transparent: true, opacity: 0.85 }), -h * 0.18, y, z + h * 0.02));
      g.add(mesh(new THREE.BoxGeometry(h * 0.26, h * 0.16, h * 0.02), std('#3dc8ff', { transparent: true, opacity: 0.85 }), h * 0.18, y, z + h * 0.02));
      break;
    case 'shades':
      for (const s of [-1, 1]) g.add(mesh(new THREE.BoxGeometry(h * 0.3, h * 0.17, h * 0.04), std('#111111', { metalness: 0.5, roughness: 0.1 }), s * h * 0.18, y, z));
      g.add(mesh(new THREE.BoxGeometry(h * 0.84, h * 0.04, h * 0.04), frame, 0, y + h * 0.07, z));
      break;
    case 'monocle':
      g.add(mesh(new THREE.TorusGeometry(h * 0.13, h * 0.025, 8, 20), std('#ffd23f', { metalness: 0.7 }), h * 0.17, y, z));
      g.add(mesh(new THREE.BoxGeometry(h * 0.015, h * 0.4, h * 0.015), std('#ffd23f'), h * 0.28, y - h * 0.3, z));
      break;
    case 'visor':
      g.add(mesh(new THREE.BoxGeometry(h * 1.06, h * 0.2, h * 0.08), std(accent, { transparent: true, opacity: 0.75, emissive: accent, emissiveIntensity: 0.5 }), 0, y, z));
      break;
  }
  return g;
}

function buildNeck(type, d, accent) {
  const g = new THREE.Group();
  const top = d.legH + d.torsoH;
  const z = d.torsoD / 2;
  switch (type) {
    case 'bowtie':
      for (const s of [-1, 1]) { const c = mesh(new THREE.ConeGeometry(0.06, 0.13, 4), std(accent), s * 0.06, top - 0.06, z + 0.03); c.rotation.z = s * Math.PI / 2; g.add(c); }
      g.add(mesh(new THREE.BoxGeometry(0.04, 0.05, 0.04), std(accent), 0, top - 0.06, z + 0.03));
      break;
    case 'scarf': {
      g.add(mesh(new THREE.BoxGeometry(d.torsoW * 0.75, 0.12, d.torsoD + 0.08), std(accent, { roughness: 0.9 }), 0, top - 0.02, 0));
      const tail = mesh(new THREE.BoxGeometry(0.12, 0.34, 0.05), std(accent, { roughness: 0.9 }), d.torsoW * 0.18, top - 0.22, z + 0.04); tail.rotation.z = 0.1; g.add(tail);
      break;
    }
    case 'medal':
      g.add(mesh(new THREE.BoxGeometry(0.06, 0.24, 0.02), std('#4ea8ff'), -0.05, top - 0.12, z + 0.01));
      g.add(mesh(new THREE.BoxGeometry(0.06, 0.24, 0.02), std('#ff5470'), 0.05, top - 0.12, z + 0.01));
      { const m = mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.03, 16), std('#ffd23f', { metalness: 0.7, roughness: 0.25 }), 0, top - 0.28, z + 0.02); m.rotation.x = Math.PI / 2; g.add(m); }
      break;
    case 'chain': {
      const c = mesh(new THREE.TorusGeometry(d.torsoW * 0.28, 0.02, 6, 24, Math.PI), std('#ffd23f', { metalness: 0.8, roughness: 0.2 }), 0, top - 0.02, z + 0.01);
      c.rotation.z = Math.PI; g.add(c);
      g.add(mesh(new THREE.OctahedronGeometry(0.06), std('#ffd23f', { metalness: 0.8, roughness: 0.2 }), 0, top - d.torsoW * 0.28 - 0.05, z + 0.03));
      break;
    }
  }
  return g;
}

function buildBack(type, d, accent) {
  const g = new THREE.Group();
  const midY = d.legH + d.torsoH * 0.55, z = -d.torsoD / 2;
  switch (type) {
    case 'backpack':
      g.add(mesh(new RoundedBoxGeometry(d.torsoW * 0.7, d.torsoH * 0.8, 0.22, 2, 0.05), std(accent), 0, midY, z - 0.11));
      g.add(mesh(new THREE.BoxGeometry(d.torsoW * 0.5, d.torsoH * 0.3, 0.06), std(accent, { roughness: 0.9 }), 0, midY - d.torsoH * 0.18, z - 0.24));
      break;
    case 'cape': {
      const cape = mesh(new THREE.BoxGeometry(d.torsoW * 0.95, d.torsoH + d.legH * 0.8, 0.03), std(accent, { side: THREE.DoubleSide }), 0, 0, 0);
      cape.position.y = -(d.torsoH + d.legH * 0.8) / 2;
      const pivot = new THREE.Group(); pivot.position.set(0, d.legH + d.torsoH - 0.02, z - 0.03); pivot.add(cape); pivot.name = 'cape';
      g.add(pivot);
      break;
    }
    case 'sword': {
      const s = new THREE.Group();
      s.add(mesh(new THREE.BoxGeometry(0.1, 0.85, 0.03), std('#d8dee9', { metalness: 0.8, roughness: 0.2 }), 0, 0.2, 0));
      s.add(mesh(new THREE.BoxGeometry(0.32, 0.06, 0.06), std(accent), 0, -0.25, 0));
      s.add(mesh(new THREE.BoxGeometry(0.06, 0.22, 0.06), std('#5d4037'), 0, -0.38, 0));
      s.position.set(0, midY, z - 0.06); s.rotation.z = 0.7; g.add(s);
      break;
    }
    case 'guitar': {
      const gt = new THREE.Group();
      const body = mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.08, 20), std(accent), 0, -0.2, 0); body.rotation.x = Math.PI / 2; gt.add(body);
      const body2 = mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.08, 20), std(accent), 0, 0.05, 0); body2.rotation.x = Math.PI / 2; gt.add(body2);
      gt.add(mesh(new THREE.BoxGeometry(0.06, 0.6, 0.04), std('#5d4037'), 0, 0.4, 0));
      gt.position.set(0, midY, z - 0.08); gt.rotation.z = -0.6; g.add(gt);
      break;
    }
    case 'jetpack': {
      const metal = std('#b0b7c3', { metalness: 0.6, roughness: 0.35 });
      for (const s of [-1, 1]) {
        g.add(mesh(new THREE.CylinderGeometry(0.11, 0.11, d.torsoH * 0.8, 12), metal, s * 0.13, midY, z - 0.13));
        g.add(mesh(new THREE.ConeGeometry(0.11, 0.12, 12), std(accent), s * 0.13, midY + d.torsoH * 0.46, z - 0.13));
        const flame = mesh(new THREE.ConeGeometry(0.08, 0.3, 10), new THREE.MeshBasicMaterial({ color: '#ffb020' }), s * 0.13, midY - d.torsoH * 0.55, z - 0.13);
        flame.rotation.x = Math.PI; flame.name = 'flame'; g.add(flame);
      }
      break;
    }
    case 'wings':
      for (const s of [-1, 1]) {
        const pivot = new THREE.Group(); pivot.position.set(s * 0.08, midY + 0.1, z - 0.05); pivot.name = 'wing' + s;
        const shape = new THREE.Shape(); shape.moveTo(0, 0); shape.quadraticCurveTo(0.5, 0.5, 0.85, 0.35); shape.quadraticCurveTo(0.6, 0.05, 0.75, -0.25); shape.quadraticCurveTo(0.3, -0.15, 0, -0.1);
        const w = mesh(new THREE.ShapeGeometry(shape), std('#ffffff', { side: THREE.DoubleSide, emissive: accent, emissiveIntensity: 0.25 }), 0, 0, 0);
        w.scale.x = s; pivot.add(w); pivot.rotation.y = s * 0.5; g.add(pivot);
      }
      break;
  }
  return g;
}

// ---------------- emotes ----------------
export const EMOTES = [
  { icon: '👋', name: 'Wave' }, { icon: '🕺', name: 'Dance' }, { icon: '🎉', name: 'Cheer' }, { icon: '😂', name: 'Laugh' },
  { icon: '👍', name: 'Nice' }, { icon: '😡', name: 'Grr' }, { icon: '❤️', name: 'Love' }, { icon: '😴', name: 'Sleepy' },
];
function emojiSprite(icon) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = 'rgba(255,255,255,0.95)'; x.beginPath(); x.arc(64, 58, 50, 0, 7); x.fill();
  x.beginPath(); x.moveTo(50, 100); x.lineTo(64, 124); x.lineTo(78, 100); x.fill();
  x.font = `64px ${EMOJI_FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(icon, 64, 62);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  sp.scale.set(0.9, 0.9, 1); sp.renderOrder = 11;
  return sp;
}
// Chat speech bubble: white rounded box with a tail, word-wrapped to two lines.
function sayBubble(text) {
  const c = document.createElement('canvas'), x = c.getContext('2d');
  const F = `600 30px -apple-system, BlinkMacSystemFont, "Google Sans Flex", "Segoe UI", Roboto, sans-serif, ${EMOJI_FONT}`;
  x.font = F;
  const words = String(text).split(/\s+/), lines = [''];
  for (const w of words) { const t = lines[lines.length - 1] ? lines[lines.length - 1] + ' ' + w : w; if (x.measureText(t).width > 340 && lines[lines.length - 1]) { if (lines.length === 2) { lines[1] += '…'; break; } lines.push(w); } else lines[lines.length - 1] = t; }
  const w = Math.min(380, Math.max(...lines.map(l => x.measureText(l).width)) + 40), h = lines.length * 38 + 26;
  c.width = Math.ceil(w) + 8; c.height = h + 26;
  x.font = F; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillStyle = 'rgba(12, 18, 30, 0.88)'; x.strokeStyle = 'rgba(170, 195, 255, 0.45)'; x.lineWidth = 3;
  const r = 18, X = 4, Y = 4, W = c.width - 8, H = h - 4;
  x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + W, Y, X + W, Y + H, r); x.arcTo(X + W, Y + H, X, Y + H, r);
  x.lineTo(c.width / 2 + 12, Y + H); x.lineTo(c.width / 2, Y + H + 18); x.lineTo(c.width / 2 - 12, Y + H);
  x.arcTo(X, Y + H, X, Y, r); x.arcTo(X, Y, X + W, Y, r); x.closePath(); x.fill(); x.stroke();
  x.fillStyle = '#eef2fb';
  lines.forEach((l, i) => x.fillText(l, c.width / 2, Y + 13 + 19 + i * 38));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  const k = 0.0068; sp.scale.set(c.width * k, c.height * k, 1); sp.renderOrder = 12;
  sp.center.set(0.5, 0);
  return sp;
}
function bombMesh() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.34, 16, 12), new THREE.MeshStandardMaterial({ color: '#1e1e2e', roughness: 0.3, metalness: 0.3 }));
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.12, 10), new THREE.MeshStandardMaterial({ color: '#555' }));
  cap.position.y = 0.36;
  const fuse = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.22, 6), new THREE.MeshStandardMaterial({ color: '#c8a165' }));
  fuse.position.set(0.05, 0.5, 0); fuse.rotation.z = -0.4;
  const spark = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffb020' }));
  spark.position.set(0.1, 0.6, 0); spark.name = 'spark';
  g.add(body, cap, fuse, spark);
  g.userData.body = body;
  return g;
}

// ---------------- the character ----------------
export class Character {
  constructor({ name = 'Player', avatar = DEFAULT_AVATAR, showName = true, level = 0, verified = false } = {}) {
    this.root = new THREE.Group();
    this.rig = new THREE.Group();
    this.root.add(this.rig);
    this.name = name; this.level = level; this.verified = verified;
    this.showName = showName;
    this.t = Math.random() * 10;
    this.squash = 0; this.lastGround = true;
    this.emoteT = 0; this.emoteKind = 0;
    this.status = { bomb: false, shield: false, frozen: false };
    this.build(sanitizeAvatar(avatar, { trusted: true }));
  }
  build(av) {
    this.disposeParts();
    this.avatar = av;
    const d = BODIES[av.body] || BODIES.classic;
    this.dims = d;
    const R = this.rig;
    const skinM = std(av.skin, { roughness: 0.6 });
    // legs
    const legD = d.torsoD * 0.92;
    this.legs = [-1, 1].map(s => {
      const pivot = new THREE.Group(); pivot.position.set(s * d.legW / 2, d.legH, 0);
      const legTex = limbTex('leg', av.pants, av.pantsColor, av.skin, av.shirtColor2);
      const lm = new THREE.MeshStandardMaterial({ map: legTex, roughness: 0.7 });
      const leg = mesh(new THREE.BoxGeometry(d.legW * 0.98, d.legH - 0.1, legD), lm, 0, -(d.legH - 0.1) / 2, 0);
      const shoe = mesh(new THREE.BoxGeometry(d.legW * 1.04, 0.12, legD * 1.15), std(av.shoesColor), 0, -d.legH + 0.06, 0.03);
      pivot.add(leg, shoe); R.add(pivot); return pivot;
    });
    // torso
    const mk = (side) => new THREE.MeshStandardMaterial({ map: shirtTex(av.shirt, av.shirtColor, av.shirtColor2, side), roughness: 0.7 });
    const sideM = mk('side');
    const torso = mesh(new THREE.BoxGeometry(d.torsoW, d.torsoH, d.torsoD), [sideM, sideM, std(av.shirtColor), std(av.pantsColor), mk('front'), mk('back')], 0, d.legH + d.torsoH / 2, 0);
    R.add(torso);
    // arms
    this.arms = [-1, 1].map(s => {
      const pivot = new THREE.Group(); pivot.position.set(s * (d.torsoW / 2 + d.armW / 2 + 0.01), d.legH + d.torsoH - d.armW * 0.4, 0);
      const am = new THREE.MeshStandardMaterial({ map: limbTex('arm', av.shirt, av.shirtColor, av.skin, av.shirtColor2), roughness: 0.65 });
      pivot.add(mesh(new THREE.BoxGeometry(d.armW, d.torsoH, d.armW * 1.05), am, 0, -d.torsoH / 2 + d.armW * 0.4, 0));
      R.add(pivot); return pivot;
    });
    // head
    const h = d.head;
    this.headG = new THREE.Group(); this.headG.position.y = d.legH + d.torsoH + 0.01;
    this.headG.add(mesh(new RoundedBoxGeometry(h, h * 0.95, h * 0.95, 3, h * 0.16), skinM, 0, h * 0.48, 0));
    const face = new THREE.Mesh(new THREE.PlaneGeometry(h * 0.86, h * 0.86), new THREE.MeshStandardMaterial({ map: faceTex(av.face), transparent: true, roughness: 0.6, depthWrite: false }));
    face.position.set(0, h * 0.47, h * 0.476);
    this.headG.add(face);
    this.headG.add(buildHair(av.hair, h, av.hairColor));
    this.hatG = new THREE.Group(); this.headG.add(this.hatG);
    this.hatG.add(buildHat(av.hat, h, av.hatColor, av.accentColor));
    this.headG.add(buildGlasses(av.glasses, h, av.accentColor));
    R.add(this.headG);
    R.add(buildNeck(av.neck, d, av.accentColor));
    this.backG = buildBack(av.back, d, av.accentColor);
    R.add(this.backG);
    this.height = d.legH + d.torsoH + h;
    if (this.showName) this.makeTag();
    R.traverse(o => { if (o.isMesh) o.castShadow = true; });
    // status effect visuals (live on root so they don't tilt with the body)
    for (const k of ['bombG', 'shieldM', 'iceM']) if (this[k]) { this.root.remove(this[k]); }
    this.bombG = bombMesh(); this.bombG.position.y = this.height + 0.55; this.bombG.visible = this.status.bomb;
    this.shieldM = new THREE.Mesh(new THREE.SphereGeometry(1.05, 20, 14), new THREE.MeshBasicMaterial({ color: '#fff3a0', transparent: true, opacity: 0.28, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.shieldM.position.y = this.height / 2; this.shieldM.scale.y = this.height / 1.7; this.shieldM.visible = this.status.shield;
    this.iceM = new THREE.Mesh(new THREE.BoxGeometry(1.2, this.height + 0.2, 1.0), new THREE.MeshStandardMaterial({ color: '#bff4ff', transparent: true, opacity: 0.45, roughness: 0.05, metalness: 0.1, depthWrite: false }));
    this.iceM.position.y = this.height / 2; this.iceM.visible = this.status.frozen;
    this.root.add(this.bombG, this.shieldM, this.iceM);
  }
  setStatus(st) {
    Object.assign(this.status, st);
    if (this.bombG) { this.bombG.visible = !!this.status.bomb; this.shieldM.visible = !!this.status.shield; this.iceM.visible = !!this.status.frozen; }
  }
  emote(i) {
    this.emoteT = 2.6; this.emoteKind = i;
    if (this.bubble) { this.root.remove(this.bubble); this.bubble.material.map.dispose(); }
    this.bubble = emojiSprite(EMOTES[i]?.icon || '❓');
    this.bubble.position.y = this.height + (this.showName ? 1.05 : 0.7);
    this.root.add(this.bubble);
  }
  say(text) {
    if (this.sayS) { this.root.remove(this.sayS); this.sayS.material.map.dispose(); this.sayS.material.dispose(); }
    this.sayS = sayBubble(text); this.sayT = 4.5;
    this.sayS.position.y = this.height + (this.showName ? 0.8 : 0.45);
    this.root.add(this.sayS);
  }
  makeTag() {
    if (this.tag) { this.root.remove(this.tag); this.tag.material.map.dispose(); this.tag.material.dispose(); }
    this.tag = nameSprite(this.name, { level: this.level, verified: this.verified });
    this.tag.position.y = this.height + 0.45;
    this.root.add(this.tag);
  }
  setLook({ name, avatar, level, verified }) {
    const changed = (name && name !== this.name) || (level !== undefined && level !== this.level) || (verified !== undefined && verified !== this.verified);
    if (name) this.name = name;
    if (level !== undefined) this.level = level;
    if (verified !== undefined) this.verified = verified;
    if (avatar && JSON.stringify(avatar) !== JSON.stringify(this.avatar)) this.build(sanitizeAvatar(avatar, { trusted: true }));
    else if (changed && this.showName) this.makeTag();
  }
  crown(on) {
    this.hatG.clear();
    const av = this.avatar;
    this.hatG.add(buildHat(on ? 'crown' : av.hat, this.dims.head, av.hatColor, av.accentColor));
  }
  animate(dt, { grounded, diving, stunned, speed, boost = false, sit = 0 }) {
    this.t += dt;
    if (grounded && !this.lastGround) this.squash = 1;
    this.lastGround = grounded;
    this.squash = Math.max(0, this.squash - dt * 6);
    const run = Math.min(1, speed / 7);
    const cyc = this.t * 11;
    const k = Math.min(1, dt * 14);
    const L = THREE.MathUtils.lerp;
    let legA, armA, armZ = 0, pitch = 0;
    if (diving) { legA = 0.3; armA = -2.9; pitch = 1.35; }
    else if (!grounded) { legA = 0.45; armA = -2.6; armZ = 0.25; }
    else { const sw = Math.sin(cyc) * 0.95 * run; legA = sw; armA = -sw * 0.85 + Math.sin(this.t * 2) * 0.04 * (1 - run); }
    this.legs[0].rotation.x = L(this.legs[0].rotation.x, grounded ? legA : legA, k);
    this.legs[1].rotation.x = L(this.legs[1].rotation.x, grounded ? -legA : -legA * 0.6, k);
    this.arms[0].rotation.x = L(this.arms[0].rotation.x, grounded ? armA : armA, k);
    this.arms[1].rotation.x = L(this.arms[1].rotation.x, grounded ? -armA : armA, k);
    this.arms[0].rotation.z = L(this.arms[0].rotation.z, -armZ, k);
    this.arms[1].rotation.z = L(this.arms[1].rotation.z, armZ, k);
    this.rig.rotation.x = L(this.rig.rotation.x, pitch, k);
    this.rig.rotation.z = stunned ? Math.sin(this.t * 30) * 0.18 : L(this.rig.rotation.z, 0, k);
    this.rig.position.y = diving ? 0.35 : (grounded ? Math.abs(Math.sin(cyc)) * 0.05 * run : 0);
    const sy = 1 - this.squash * 0.15;
    this.rig.scale.set(1 / Math.sqrt(sy), sy, 1 / Math.sqrt(sy));
    this.headG.rotation.y = Math.sin(this.t * 0.7) * 0.08 * (1 - run);
    // sitting (1): legs forward, hands in lap. lying down (2): flat on your back
    if (sit) {
      const lie = sit === 2;
      for (const l of this.legs) l.rotation.x = L(l.rotation.x, lie ? 0 : -1.5, k);
      for (const a of this.arms) { a.rotation.x = L(a.rotation.x, lie ? 0 : -0.55, k); a.rotation.z = L(a.rotation.z, 0, k); }
      this.rig.rotation.x = L(this.rig.rotation.x, lie ? -1.5 : 0, k); this.rig.position.y = 0; this.rig.scale.set(1, 1, 1);
    }
    // emotes override the pose for a moment
    if (this.sayT > 0) {
      this.sayT -= dt;
      if (this.sayS) this.sayS.material.opacity = Math.min(1, this.sayT * 2);
      if (this.sayT <= 0 && this.sayS) { this.root.remove(this.sayS); this.sayS.material.map.dispose(); this.sayS.material.dispose(); this.sayS = null; }
    }
    if (this.emoteT > 0) {
      this.emoteT -= dt;
      const e = this.emoteKind, tt = this.t;
      const [la, ra] = this.arms;
      if (e === 0) { ra.rotation.x = -2.7; ra.rotation.z = 0.3 + Math.sin(tt * 10) * 0.35; }
      else if (e === 1) { la.rotation.x = -1.6 + Math.sin(tt * 8) * 1.2; ra.rotation.x = -1.6 - Math.sin(tt * 8) * 1.2; this.rig.rotation.y = Math.sin(tt * 4) * 0.5; this.legs[0].rotation.x = Math.sin(tt * 8) * 0.4; this.legs[1].rotation.x = -Math.sin(tt * 8) * 0.4; }
      else if (e === 2) { la.rotation.x = ra.rotation.x = -2.9; la.rotation.z = -0.4; ra.rotation.z = 0.4; this.rig.position.y = Math.abs(Math.sin(tt * 9)) * 0.35; }
      else if (e === 3) { la.rotation.x = ra.rotation.x = -0.6; this.rig.rotation.x = Math.sin(tt * 14) * 0.12 - 0.1; this.headG.rotation.x = -0.25; }
      else { this.rig.position.y = Math.max(0, Math.sin(tt * 6)) * 0.15; }
      if (this.emoteT <= 0) { this.rig.rotation.y = 0; this.headG.rotation.x = 0; if (this.bubble) { this.root.remove(this.bubble); this.bubble.material.map.dispose(); this.bubble = null; } }
      else if (this.bubble) this.bubble.position.y = this.height + (this.showName ? 1.05 : 0.7) + Math.sin(tt * 4) * 0.05;
    }
    if (this.bombG?.visible) {
      this.bombG.position.y = this.height + 0.55 + Math.sin(this.t * 6) * 0.06;
      const sp = this.bombG.getObjectByName('spark'); sp.scale.setScalar(0.7 + Math.random() * 0.8);
      const urgent = this.fuseLeft !== undefined && this.fuseLeft < 5;
      this.bombG.userData.body.material.emissive.set(urgent && Math.sin(this.t * 20) > 0 ? '#ff2200' : '#000000');
    }
    if (this.shieldM?.visible) this.shieldM.material.opacity = 0.22 + Math.sin(this.t * 8) * 0.08;
    // accessory animation
    const spin = this.rig.getObjectByName('spin'); if (spin) spin.rotation.y += dt * (8 + run * 20);
    const cape = this.rig.getObjectByName('cape'); if (cape) cape.rotation.x = L(cape.rotation.x, 0.08 + run * 0.6 + (grounded ? 0 : 0.5), k * 0.5);
    for (const s of [-1, 1]) { const w = this.rig.getObjectByName('wing' + s); if (w) w.rotation.y = s * (boost ? 1.1 + Math.sin(this.t * 4) * 0.08 : 0.5 + Math.sin(this.t * (grounded ? 3 : 14)) * (grounded ? 0.12 : 0.45)); }
    this.rig.traverse(o => { if (o.name === 'flame') { o.visible = boost; o.scale.y = 0.8 + Math.random() * 0.9; } });
    const halo = this.rig.getObjectByName('bob'); if (halo) halo.position.y += Math.sin(this.t * 3) * 0.0008;
  }
  disposeParts() {
    this.rig.traverse(o => {
      if (o.isMesh) {
        o.geometry.dispose();
        (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose()); // textures are cached/shared
      }
    });
    this.rig.clear();
    this.rig.rotation.set(0, 0, 0); this.rig.position.set(0, 0, 0);
  }
  dispose() {
    this.disposeParts();
    if (this.tag) { this.tag.material.map.dispose(); this.tag.material.dispose(); }
    this.root.removeFromParent();
  }
}

