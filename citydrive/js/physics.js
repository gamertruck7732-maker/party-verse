// Character controller: vertical cylinder vs. boxes (with yaw) and cylinders.
// Colliders are plain objects updated by levels each frame:
//   { kind:'box', x,y,z, hx,hy,hz, ry, active, bounce, push, conveyor:{x,z}, tile, kill, breakable }
//   { kind:'cyl', x,y,z, r, hy, ry, ...same flags }
// Levels call snapshot(col) before moving it so riders can be carried.

export const GRAVITY = -30;
export const RUN_SPEED = 7.2;
export const JUMP_VEL = 11.2;
export const RADIUS = 0.45;
export const HEIGHT = 1.5;

export function snapshot(c) {
  c.px = c.x; c.py = c.y; c.pz = c.z; c.pry = c.ry || 0;
}

export class Body {
  constructor(x = 0, y = 0, z = 0) {
    this.pos = { x, y, z };
    this.vel = { x: 0, y: 0, z: 0 };
    this.ry = 0;
    this.onGround = false;
    this.ground = null;
    this.coyote = 0;
    this.jumpBuffer = 0;
    this.diving = false;
    this.stun = 0;
    this.events = [];     // 'jump','land','dive','bounce','hit'
    this.airTime = 0;
    this.stats = null;     // item abilities (see catalog.abilitiesOf); null = none
    this.airJumpsLeft = 0;
    this.fuel = 0;
    // power effect timers (seconds left)
    this.boostT = 0; this.floatT = 0; this.sprintT = 0; this.shieldT = 0; this.frozenT = 0;
    this.pounding = false;
    this.speedMult = 1;
    this.twist = null;     // Chaos mode: 'lowgrav' | 'turbo' | 'megajump' | 'slippery'    // game modifiers (e.g. bomb holders run faster)
  }
  freeze(secs) { if (this.shieldT > 0) return false; this.frozenT = secs; this.vel.x = 0; this.vel.z = 0; this.diving = false; this.events.push('frozen'); return true; }
  teleport(x, y, z, ry = this.ry) {
    Object.assign(this.pos, { x, y, z });
    Object.assign(this.vel, { x: 0, y: 0, z: 0 });
    this.ry = ry; this.diving = false; this.stun = 0; this.ground = null; this.onGround = false;
  }
  knock(dx, dz, strength, up = 6) {
    if (this.shieldT > 0) { this.events.push('blocked'); return; }
    const st = this.stats;
    if (st) { strength *= 1 - st.knockResist; up *= 1 - st.knockResist * 0.5; }
    const l = Math.hypot(dx, dz) || 1;
    this.vel.x = dx / l * strength;
    this.vel.z = dz / l * strength;
    this.vel.y = Math.max(this.vel.y, up);
    this.onGround = false; this.ground = null;
    this.stun = 0.55 * (st ? st.stunMult : 1);
    this.events.push('hit');
  }
}

// One physics step. move: {x,z} desired dir (len<=1); act: {jump, dive}
export function step(b, move, act, colliders, dt) {
  // 1. ride moving platforms
  const g = b.ground;
  if (g && b.onGround && g.active !== false && g.px !== undefined) {
    const dry = (g.ry || 0) - g.pry;
    let lx = b.pos.x - g.px, lz = b.pos.z - g.pz;
    if (dry) {
      // three.js-style yaw rotation (about +Y)
      const nx = lx * Math.cos(dry) + lz * Math.sin(dry);
      const nz = -lx * Math.sin(dry) + lz * Math.cos(dry);
      lx = nx; lz = nz;
      b.ry += dry;
    }
    b.pos.x = g.x + lx; b.pos.z = g.z + lz;
    b.pos.y += g.y - g.py;
    if (g.conveyor) { b.pos.x += g.conveyor.x * dt; b.pos.z += g.conveyor.z * dt; }
  }

  const st = b.stats;
  if (b.onGround && st) { b.airJumpsLeft = st.airJumps; b.fuel = st.jetpack; }
  // 2. timers
  b.stun = Math.max(0, b.stun - dt);
  for (const k of ['boostT', 'floatT', 'sprintT', 'shieldT', 'frozenT']) if (b[k] > 0) b[k] = Math.max(0, b[k] - dt);
  b.coyote = b.onGround ? 0.1 : Math.max(0, b.coyote - dt);
  b.jumpBuffer = act.jump ? 0.12 : Math.max(0, b.jumpBuffer - dt);

  // 3. horizontal control
  const ml = Math.hypot(move.x, move.z);
  const control = b.diving ? 0.15 : b.stun > 0 ? 0.25 : 1;
  const accel = (b.onGround ? (b.twist === 'slippery' ? 9 : 60) : 22) * control;
  const run = RUN_SPEED * (st ? st.speed : 1) * (b.sprintT > 0 ? 1.4 : 1) * b.speedMult * (b.twist === 'turbo' ? 1.3 : 1);
  const tx = move.x * run, tz = move.z * run;
  if (b.frozenT > 0) { const f = Math.exp(-8 * dt); b.vel.x *= f; b.vel.z *= f; }
  else if (!b.diving && b.boostT <= 0) {
    const dvx = tx - b.vel.x, dvz = tz - b.vel.z;
    const dl = Math.hypot(dvx, dvz);
    const maxDv = accel * dt;
    // in the air with no input keep momentum
    if (b.onGround || ml > 0.05) {
      if (dl <= maxDv) { b.vel.x = tx; b.vel.z = tz; } else { b.vel.x += dvx / dl * maxDv; b.vel.z += dvz / dl * maxDv; }
    }
  }
  if (ml > 0.1 && !b.diving && b.stun <= 0 && b.frozenT <= 0 && b.boostT <= 0) {
    const target = Math.atan2(move.x, move.z);
    let d = target - b.ry;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    b.ry += d * Math.min(1, dt * 14);
  }

  // 4. jump / dive
  const jv = JUMP_VEL * (st ? st.jump : 1) * (b.twist === 'megajump' ? 1.3 : 1);
  if (b.jumpBuffer > 0 && b.coyote > 0 && !b.diving && b.stun <= 0 && b.frozenT <= 0) {
    b.vel.y = jv; b.onGround = false; b.ground = null; b.coyote = 0; b.jumpBuffer = 0;
    b.events.push('jump');
  } else if (act.jump && !b.onGround && b.coyote <= 0 && b.airJumpsLeft > 0 && b.stun <= 0 && !b.diving) {
    b.vel.y = jv * 0.9; b.airJumpsLeft--; b.jumpBuffer = 0;           // double jump
    b.events.push('airjump');
  }
  if (act.dive && !b.diving && b.stun <= 0 && b.frozenT <= 0) {
    b.diving = true;
    const fx = Math.sin(b.ry), fz = Math.cos(b.ry);
    const dv = 11 * (st ? st.diveBoost : 1);
    b.vel.x = fx * dv; b.vel.z = fz * dv;
    b.vel.y = b.onGround ? 6 : Math.max(b.vel.y, 3.5);
    b.onGround = false; b.ground = null;
    b.events.push('dive');
  }

  // 5. integrate
  b.vel.y += GRAVITY * dt * (b.floatT > 0 ? 0.35 : 1) * (b.twist === 'lowgrav' ? 0.55 : 1);
  if (b.pounding && !b.onGround && b.vel.y < 3) b.vel.y = -28;    // ground pound slam
  if (st && !b.onGround && act.jumpHeld && !b.diving) {
    if (st.jetpack && b.fuel > 0 && b.airTime > 0.15) {        // jetpack thrust
      b.vel.y = Math.min(b.vel.y + 42 * dt, 3.5); b.fuel -= dt; b.jetting = true;
    } else b.jetting = false;
    if (st.glide && b.vel.y < -st.glide) b.vel.y = -st.glide;  // glide / hover
    b.gliding = !!st.glide && b.vel.y <= -st.glide + 0.01;
  } else { b.jetting = false; b.gliding = false; }
  if (b.vel.y < -40) b.vel.y = -40;
  b.pos.x += b.vel.x * dt;
  b.pos.y += b.vel.y * dt;
  b.pos.z += b.vel.z * dt;

  // 6. collide
  const wasGround = b.onGround;
  b.onGround = false;
  let newGround = null;
  for (const c of colliders) {
    if (c.active === false) continue;
    const r = c.kind === 'box' ? collideBox(b, c) : collideCyl(b, c);
    if (r === 'ground') newGround = c;
  }
  if (newGround) {
    b.ground = newGround;
    if (newGround.bounce) {
      b.vel.y = newGround.bounce; b.onGround = false; b.ground = newGround; b.diving = false; // ground kept for one step so progress registers
      b.events.push('bounce');
    } else {
      b.onGround = true;
      if (!wasGround && b.airTime > 0.15) b.events.push('land');
      if (b.pounding) { b.pounding = false; b.events.push('pound'); }
      if (b.diving) { b.diving = false; if (!(st && st.blink)) { b.stun = 0.35; b.vel.x *= 0.4; b.vel.z *= 0.4; } }
    }
  } else b.ground = null;
  b.airTime = b.onGround ? 0 : b.airTime + dt;
}

function landOrBonk(b, c, top, bottom, insideTop) {
  // returns 'ground' | 'bonk' | null
  const feet = b.pos.y;
  if (insideTop && feet >= top - 0.45 && b.vel.y <= 0.5) {
    b.pos.y = top;
    if (b.vel.y < 0) b.vel.y = 0;
    return 'ground';
  }
  if (insideTop && feet + HEIGHT <= bottom + 0.4 && b.vel.y > 0) {
    b.pos.y = bottom - HEIGHT;
    b.vel.y = 0;
    return 'bonk';
  }
  return null;
}

function pushReact(b, c, nx, nz) {
  // remove velocity into the surface
  const vn = b.vel.x * nx + b.vel.z * nz;
  if (vn < 0) { b.vel.x -= vn * nx; b.vel.z -= vn * nz; }
  if (c.push && b.stun < 0.3) b.knock(nx, nz, c.push, 7);
}

function collideBox(b, c) {
  const top = c.y + c.hy, bottom = c.y - c.hy;
  if (b.pos.y > top + 0.01 || b.pos.y + HEIGHT < bottom) return null;
  const ry = c.ry || 0;
  const cs = Math.cos(ry), sn = Math.sin(ry);
  const dx = b.pos.x - c.x, dz = b.pos.z - c.z;
  // world -> local (inverse yaw)
  const lx = dx * cs - dz * sn;
  const lz = dx * sn + dz * cs;
  const cx = Math.max(-c.hx, Math.min(c.hx, lx));
  const cz = Math.max(-c.hz, Math.min(c.hz, lz));
  const ex = lx - cx, ez = lz - cz;
  const d2 = ex * ex + ez * ez;
  if (d2 > RADIUS * RADIUS) return null;
  const insideTop = !c.push && Math.abs(lx) <= c.hx + RADIUS * 0.6 && Math.abs(lz) <= c.hz + RADIUS * 0.6;
  const lb = landOrBonk(b, c, top, bottom, insideTop);
  if (lb === 'ground') return 'ground';
  if (lb === 'bonk') return null;
  if (b.pos.y >= top - 0.05) return null;   // level with the top (e.g. a seam between platforms): not a wall
  // horizontal push out
  let nlx, nlz, pen;
  if (d2 > 1e-8) {
    const d = Math.sqrt(d2);
    nlx = ex / d; nlz = ez / d; pen = RADIUS - d;
  } else {
    const px = c.hx - Math.abs(lx), pz = c.hz - Math.abs(lz);
    if (px < pz) { nlx = Math.sign(lx) || 1; nlz = 0; pen = px + RADIUS; }
    else { nlx = 0; nlz = Math.sign(lz) || 1; pen = pz + RADIUS; }
  }
  // local -> world
  const nx = nlx * cs + nlz * sn;
  const nz = -nlx * sn + nlz * cs;
  b.pos.x += nx * pen; b.pos.z += nz * pen;
  pushReact(b, c, nx, nz);
  if (c.breakable) { c.active = false; c.brokeAt = performance.now(); b.events.push('smash'); }   // Door Dash: real doors give way
  return 'wall';
}

function collideCyl(b, c) {
  const top = c.y + c.hy, bottom = c.y - c.hy;
  if (b.pos.y > top + 0.01 || b.pos.y + HEIGHT < bottom) return null;
  const dx = b.pos.x - c.x, dz = b.pos.z - c.z;
  const d = Math.hypot(dx, dz);
  if (d > c.r + RADIUS) return null;
  const lb = landOrBonk(b, c, top, bottom, !c.push && d <= c.r + RADIUS * 0.6);
  if (lb === 'ground') return 'ground';
  if (lb === 'bonk') return null;
  if (b.pos.y >= top - 0.05) return null;
  const nx = d > 1e-6 ? dx / d : 1, nz = d > 1e-6 ? dz / d : 0;
  const pen = c.r + RADIUS - d;
  b.pos.x += nx * pen; b.pos.z += nz * pen;
  pushReact(b, c, nx, nz);
  return 'wall';
}

// Soft push between two characters (applied to body a only).
export function separate(a, ox, oy, oz) {
  if (Math.abs(a.pos.y - oy) > HEIGHT) return false;
  const dx = a.pos.x - ox, dz = a.pos.z - oz;
  const d = Math.hypot(dx, dz), min = RADIUS * 2;
  if (d >= min || d < 1e-5) return false;
  const p = (min - d) * 0.5;
  a.pos.x += dx / d * p; a.pos.z += dz / d * p;
  return true;
}
