// Arcade EV driving: instant torque, grippy tyres, a drift on handbrake, boost, ramps for air time.
// Crashes just bounce you off. Pure functions over a plain car state so the host can drive bots too.
import * as THREE from 'three';

// The garage. Shapes are inspired by modern EVs; names are generic.
export const CARS = [
  { id: 'roadster', name: 'Roadster',     top: 140, accel: 26, grip: 9.0, len: 4.3, wid: 1.95, h: 1.15, body: 'roadster' },
  { id: 'sedan',    name: 'Sedan',        top: 125, accel: 22, grip: 8.4, len: 4.7, wid: 1.9,  h: 1.45, body: 'sedan' },
  { id: 'suv',      name: 'Crossover',    top: 118, accel: 20, grip: 7.8, len: 4.8, wid: 2.0,  h: 1.65, body: 'suv' },
  { id: 'pickup',   name: 'Cyber Pickup', top: 112, accel: 18, grip: 7.4, len: 5.6, wid: 2.2,  h: 1.8,  body: 'pickup' },
];
export const carOf = (i) => CARS[((i | 0) % CARS.length + CARS.length) % CARS.length];
const KMH = 3.6, GRAV = -24, RADIUS = 1.25;

export function newCar(x, z, ry, type = 0) {
  return { x, y: 0, z, ry, vx: 0, vz: 0, vy: 0, speed: 0, steer: 0, type, boost: 1, boosting: false, air: 0, airT: 0, drift: 0, bump: 0, events: [] };
}

// ctrl: { throttle -1..1, steer -1..1, brake bool (handbrake / drift), boost bool }
// world: { boxes: [{x,z,hx,hz}], movers: [{x,z,hx,hz,ry}] , ramps: [{x,z,ry}], half }
export function stepCar(c, ctrl, world, dt) {
  const C = carOf(c.type), fwdX = Math.sin(c.ry), fwdZ = Math.cos(c.ry);
  const grounded = c.y <= 0.001;
  // longitudinal: speed along the car's nose
  let fwd = c.vx * fwdX + c.vz * fwdZ, side = c.vx * fwdZ - c.vz * fwdX;
  const top = C.top / KMH * (c.boosting ? 1.3 : 1);
  if (grounded) {
    const thr = ctrl.throttle || 0;
    if (thr > 0) fwd += C.accel * thr * dt * (1 - Math.max(0, fwd) / top * 0.85);
    else if (thr < 0) fwd += (fwd > 1 ? -C.accel * 1.8 : -C.accel * 0.6) * -thr * dt;   // brake, then reverse
    else fwd -= Math.sign(fwd) * Math.min(Math.abs(fwd), 6 * dt);                        // regen coast-down
    fwd = Math.max(-top * 0.35, Math.min(top, fwd));
    // boost drains while held, refills slowly
    c.boosting = !!ctrl.boost && c.boost > 0.02 && fwd > 3;
    if (c.boosting) { fwd += 14 * dt; c.boost = Math.max(0, c.boost - dt * 0.33); } else c.boost = Math.min(1, c.boost + dt * 0.08);
    // steering: sharper at low speed, gentler at high speed
    const want = (ctrl.steer || 0);
    c.steer += (want - c.steer) * Math.min(1, dt * 9);
    const sp = Math.abs(fwd), turn = c.steer * Math.min(1, sp / 6) * (2.3 - Math.min(1.2, sp / 40)) * (ctrl.brake ? 1.45 : 1);
    c.ry -= turn * Math.sign(fwd || 1) * dt;
    // grip: kill sideways slip (less on handbrake = drift)
    const grip = ctrl.brake && sp > 8 ? 1.6 : C.grip;
    side *= Math.exp(-grip * dt);
    c.drift = Math.abs(side) > 3 ? Math.min(1, c.drift + dt * 4) : Math.max(0, c.drift - dt * 3);
    if (ctrl.brake) fwd *= Math.exp(-0.7 * dt);
  } else {
    c.boosting = false;
  }
  const nX = Math.sin(c.ry), nZ = Math.cos(c.ry);
  c.vx = nX * fwd + nZ * side; c.vz = nZ * fwd - nX * side;
  // ramps: a launch when you hit one going forwards with speed
  if (grounded) for (const r of world.ramps) {
    const dx = c.x - r.x, dz = c.z - r.z, rx = Math.sin(r.ry), rz = Math.cos(r.ry);
    const along = dx * rx + dz * rz, across = dx * rz - dz * rx;
    if (Math.abs(across) < 3.2 && along > -0.3 && along < 0.9 && (c.vx * rx + c.vz * rz) > 9) {
      c.vy = Math.min(14, 4 + Math.hypot(c.vx, c.vz) * 0.32); c.y = 0.01; c.events.push('launch');
    }
  }
  // integrate
  c.x += c.vx * dt; c.z += c.vz * dt;
  if (c.y > 0 || c.vy > 0) {
    c.vy += GRAV * dt; c.y += c.vy * dt; c.airT += dt;
    if (c.y <= 0) { c.y = 0; if (c.vy < -6) c.events.push('land'); c.vy = 0; if (c.airT > 0.6) c.events.push('air:' + c.airT.toFixed(1)); c.airT = 0; }
  }
  // buildings and traffic: push out and bounce (softly)
  c.bump = Math.max(0, c.bump - dt);
  const hit = (b, moving) => {
    const cs = Math.cos(b.ry || 0), sn = Math.sin(b.ry || 0);
    const lx = (c.x - b.x) * cs - (c.z - b.z) * sn, lz = (c.x - b.x) * sn + (c.z - b.z) * cs;
    const qx = Math.max(-b.hx, Math.min(b.hx, lx)), qz = Math.max(-b.hz, Math.min(b.hz, lz));
    let dx = lx - qx, dz = lz - qz, d = Math.hypot(dx, dz);
    if (d >= RADIUS) return;
    if (b.top != null && c.y > b.top) return;
    if (d < 1e-4) { if (b.hx - Math.abs(lx) < b.hz - Math.abs(lz)) { dx = Math.sign(lx) || 1; dz = 0; } else { dx = 0; dz = Math.sign(lz) || 1; } d = 0; }
    else { dx /= d; dz /= d; }
    const wx = dx * cs + dz * sn, wz = -dx * sn + dz * cs, pen = RADIUS - d;
    c.x += wx * pen; c.z += wz * pen;
    const vn = c.vx * wx + c.vz * wz;
    if (vn < 0) {
      c.vx -= vn * wx * 1.5; c.vz -= vn * wz * 1.5;                 // bounce back a little
      c.vx *= 0.75; c.vz *= 0.75;
      if (moving) { c.vx += wx * 6; c.vz += wz * 6; }
      if (-vn > 6 && c.bump <= 0) { c.bump = 0.4; c.events.push('bump'); }
    }
  };
  for (const b of world.boxes) hit(b, false);
  for (const b of world.movers) hit(b, true);
  // city edge
  const H = world.half - 1.5;
  if (Math.abs(c.x) > H) { c.x = Math.sign(c.x) * H; c.vx *= -0.4; }
  if (Math.abs(c.z) > H) { c.z = Math.sign(c.z) * H; c.vz *= -0.4; }
  c.speed = Math.hypot(c.vx, c.vz);
}

// soft car-vs-car push (other players, bots): no damage, just a nudge
export function pushCars(c, others) {
  for (const o of others) {
    const dx = c.x - o.x, dz = c.z - o.z, d = Math.hypot(dx, dz);
    if (d > 0.01 && d < 2.6 && Math.abs((c.y || 0) - (o.y || 0)) < 1.5) {
      const k = (2.6 - d) / d * 0.5;
      c.x += dx * k; c.z += dz * k; c.vx += dx / d * 3; c.vz += dz / d * 3;
      if (!c.bump) { c.bump = 0.4; c.events.push('bump'); }
    }
  }
}

// ---------------- car meshes ----------------
const mats = new Map();
const M = (color, o = {}) => {
  const k = color + JSON.stringify(o);
  if (!mats.has(k)) mats.set(k, new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.25, ...o }));
  return mats.get(k);
};
const GLASS = () => M('#0d1726', { roughness: 0.08, metalness: 0.6 });
const BLACK = () => M('#15171c', { roughness: 0.7, metalness: 0.1 });
function box(w, h, d, mat, x, y, z, parent) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; }
// smooth body from a side profile (z, y) pairs, extruded across the width
function profile(pts, wid, mat, parent, bevel = 0.18) {
  const s = new THREE.Shape(); s.moveTo(pts[0][0], pts[0][1]); for (const p of pts.slice(1)) s.lineTo(p[0], p[1]);
  const g = new THREE.ExtrudeGeometry(s, { depth: wid - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 6 });
  g.translate(0, 0, -(wid - bevel * 2) / 2); g.rotateY(-Math.PI / 2);
  const m = new THREE.Mesh(g, mat); m.castShadow = true; parent.add(m); return m;
}

export function buildCar(type, paint = '#e9edf2') {
  const C = carOf(type), g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const P = M(paint, { metalness: 0.55, roughness: 0.28 }), L = C.len / 2 - 0.18, W = C.wid - 0.42;   // body shell sits inside the wheels; bevels add 0.18
  if (C.body === 'roadster') {
    profile([[-L, 0.3], [-L, 0.78], [-L + 0.6, 0.86], [-0.5, 0.92], [0.1, 1.12], [0.75, 1.15], [1.05, 0.85], [L - 0.3, 0.68], [L, 0.5], [L, 0.3]], W, P, body);
    box(W - 0.55, 0.06, 1.0, GLASS(), 0, 1.0, -0.45, body).rotation.x = 0.55;            // windscreen
    box(W - 0.4, 0.35, 1.2, BLACK(), 0, 0.98, 0.25, body);                              // open cockpit
  } else if (C.body === 'pickup') {
    // flat, angular stainless panels
    const steel = M('#b9c0c8', { metalness: 0.9, roughness: 0.32 });
    const s = paint === '#e9edf2' ? steel : P;
    profile([[-L, 0.42], [-L, 1.05], [-0.4, 1.12], [0.55, 1.8], [L - 0.25, 1.0], [L, 0.95], [L, 0.42]], W, s, body, 0.04);
    box(W - 0.3, 0.05, 1.5, GLASS(), 0, 1.47, 0.9, body).rotation.x = -0.43;
    box(W - 0.2, 0.04, 0.06, M('#ffffff', { emissive: '#ffffff', emissiveIntensity: 1.5 }), 0, 0.98, L + 0.02, body);   // light bar
  } else {
    const tall = C.body === 'suv' ? 0.22 : 0;
    profile([[-L, 0.3], [-L, 0.95 + tall * 0.5], [-L + 0.5, 1.0 + tall], [-0.95, 1.42 + tall], [0.55, 1.45 + tall], [1.35, 0.98 + tall * 0.3], [L - 0.2, 0.82], [L, 0.62], [L, 0.3]], W, P, body);
    box(W + 0.02, 0.42 + tall * 0.6, 2.5, GLASS(), 0, 1.16 + tall * 0.7, -0.15, body);    // glass roof + side windows
    box(W - 0.3, 0.05, 1.1, GLASS(), 0, 1.15 + tall * 0.55, -L + 0.75, body).rotation.x = 0.62;   // rear window
  }
  // wheels with aero covers
  const wheel = new THREE.CylinderGeometry(0.42, 0.42, 0.34, 20); wheel.rotateZ(Math.PI / 2);
  const cap = new THREE.CylinderGeometry(0.3, 0.3, 0.36, 20); cap.rotateZ(Math.PI / 2);
  g.wheels = [];
  for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const wg = new THREE.Group(); wg.position.set(x * (W / 2 + 0.12), 0.42, z * (L - 0.85));
    const t = new THREE.Mesh(wheel, BLACK()); t.castShadow = true; wg.add(t);
    wg.add(new THREE.Mesh(cap, M('#8d96a3', { metalness: 0.8, roughness: 0.3 })));
    body.add(wg); g.wheels.push(wg);
  }
  // lights: a thin LED strip front, a full-width light bar at the back
  box(W, 0.07, 0.06, M('#ffffff', { emissive: '#dff3ff', emissiveIntensity: 2 }), 0, C.body === 'pickup' ? 0.98 : 0.72, L + 0.2, body);
  box(W + 0.1, 0.09, 0.06, M('#ff2b3a', { emissive: '#ff1a2a', emissiveIntensity: 1.8 }), 0, C.body === 'roadster' ? 0.7 : C.body === 'pickup' ? 1.0 : 0.92, -L - 0.2, body);
  // rear diffuser and side skirts in gloss black
  box(W + 0.2, 0.18, 0.3, BLACK(), 0, 0.32, -L - 0.08, body);
  for (const sx of [-1, 1]) box(0.06, 0.16, C.len - 2.1, BLACK(), sx * (W / 2 + 0.19), 0.36, 0, body);
  // underglow so cars pop at night (also tells cars apart)
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.1, C.len * 1.05), new THREE.MeshBasicMaterial({ color: paint, transparent: true, opacity: 0.35, depthWrite: false }));
  glow.rotation.x = -Math.PI / 2; glow.position.y = 0.03; g.add(glow);
  g.body = body; g.spec = C;
  return g;
}
// per-frame: wheels spin and steer, body leans in turns and pitches on boost
export function animateCar(g, c, dt) {
  const spin = (c.vx * Math.sin(c.ry) + c.vz * Math.cos(c.ry)) / 0.4 * dt;
  g.wheels.forEach((w, i) => { w.children[0].rotation.x += spin; w.children[1].rotation.x += spin; if (i < 2) w.rotation.y = -c.steer * 0.45; });
  g.body.rotation.z += ((c.steer || 0) * Math.min(1, c.speed / 25) * 0.06 - g.body.rotation.z) * Math.min(1, dt * 6);
  g.body.rotation.x += ((c.boosting ? -0.04 : 0) + (c.y > 0 ? -c.vy * 0.01 : 0) - g.body.rotation.x) * Math.min(1, dt * 6);
}
