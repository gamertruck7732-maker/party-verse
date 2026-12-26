// Active powers. Runs locally for the player (and bots on the host). Effects on other players
// go to the server, which checks the power really belongs to the sender before relaying them.
import { POWERS } from './catalog.js';
import { JUMP_VEL } from './physics.js';

const AREA = {        // radius, knock strength, upward
  spin:  { r: 3.2, k: 14, up: 7, color: '#ffd23f' },
  shock: { r: 4.8, k: 10, up: 5, color: '#4ea8ff' },
  pound: { r: 4.2, k: 12, up: 8, color: '#ff9f43' },
};

export const canUse = (body) => body.powerCd <= 0 && body.stun <= 0 && body.frozenT <= 0;
export function tickPower(body, dt) { body.powerCd = Math.max(0, (body.powerCd || 0) - dt); }

// Returns true if the power fired. ctx: { ents, fx, send(msg), self: id }
export function usePower(kind, id, body, ctx) {
  const P = POWERS[kind];
  if (!P || !canUse(body)) return false;
  body.powerCd = P.cd;
  const fx = Math.sin(body.ry), fz = Math.cos(body.ry);
  const p = body.pos;
  const pos = { x: p.x, y: p.y, z: p.z };
  let targets = [];
  switch (kind) {
    case 'dash':     body.vel.x = fx * 16; body.vel.z = fz * 16; body.vel.y = Math.max(body.vel.y, 3); body.boostT = 0.22; body.diving = false; break;
    case 'herodash': body.vel.x = fx * 21; body.vel.z = fz * 21; body.vel.y = Math.max(body.vel.y, 3); body.boostT = 0.3; body.shieldT = Math.max(body.shieldT, 0.6); break;
    case 'leap':     body.vel.y = 20; body.onGround = false; body.ground = null; body.airJumpsLeft = body.stats?.airJumps || 0; break;
    case 'rocket':   body.vel.y = 15; body.vel.x = fx * 12; body.vel.z = fz * 12; body.boostT = 0.45; body.onGround = false; body.ground = null; break;
    case 'hop':      body.vel.y = JUMP_VEL * 1.65; body.onGround = false; body.ground = null; break;
    case 'blink':    p.x += fx * 5; p.z += fz * 5; body.vel.y = Math.max(body.vel.y, 0); body.onGround = false; body.ground = null; break;
    case 'float':    body.floatT = 3; if (body.onGround) { body.vel.y = 8; body.onGround = false; body.ground = null; } break;
    case 'sprint':   body.sprintT = 3; break;
    case 'shield':   body.shieldT = 3; body.frozenT = 0; break;
    case 'pound':    if (body.onGround) { body.vel.y = 9; body.onGround = false; body.ground = null; } body.pounding = true; break;
    case 'spin': case 'shock': targets = areaHit(kind, id, body, ctx); break;
    case 'lasso': case 'freeze': {
      const range = kind === 'lasso' ? 10 : 8;
      let best = null, bd = range;
      for (const e of ctx.ents) {
        if (e.id === id) continue;
        const d = Math.hypot(e.x - p.x, e.z - p.z);
        if (d < bd && Math.abs(e.y - p.y) < 4) { bd = d; best = e; }
      }
      if (best) {
        const d = [p.x - best.x, p.z - best.z];   // lasso pulls toward the caster
        if (best.body) applyFx(kind, best.body, d); else targets.push({ id: best.id, d });
        pos.tx = best.x; pos.ty = best.y; pos.tz = best.z;
      }
      break;
    }
  }
  playFx(ctx.fx, kind, pos, body);
  ctx.send({ t: 'power', id, kind, p: [pos.x, pos.y, pos.z].map(v => Math.round(v * 100) / 100), to: pos.tx !== undefined ? [pos.tx, pos.ty, pos.tz] : null, targets });
  return true;
}

// Ground pound landing (called when the body reports a 'pound' event).
export function poundImpact(id, body, ctx) {
  const targets = areaHit('pound', id, body, ctx);
  const p = body.pos;
  ctx.fx?.shock(p, AREA.pound.r, AREA.pound.color);
  ctx.send({ t: 'power', id, kind: 'pound', impact: true, p: [p.x, p.y, p.z], targets });
}

function areaHit(kind, id, body, ctx) {
  const A = AREA[kind], p = body.pos, out = [];
  for (const e of ctx.ents) {
    if (e.id === id) continue;
    const dx = e.x - p.x, dz = e.z - p.z, d = Math.hypot(dx, dz);
    if (d > A.r || Math.abs(e.y - p.y) > 2.2) continue;
    const dir = d > 0.05 ? [dx, dz] : [Math.random() - 0.5, Math.random() - 0.5];
    if (e.body) applyFx(kind, e.body, dir); else out.push({ id: e.id, d: dir });
  }
  return out;
}

// Apply a power's effect to a body we simulate (our player or our bots).
export function applyFx(kind, body, d) {
  if (kind === 'freeze') return body.freeze(1.5);
  if (kind === 'lasso') {   // pull strength scales with distance so the target lands ~1.5 m in front of the caster
    const dist = Math.hypot(d[0], d[1]);
    body.knock(d[0], d[1], Math.max(3, Math.min(16, Math.sqrt(30 * Math.max(0, dist - 1.5)))), 3);
    return;
  }
  const A = AREA[kind];
  if (A) body.knock(d[0], d[1], A.k, A.up);
}

// Visuals for a power, used for our own and other players' powers.
export function playFx(fx, kind, pos, body = null) {
  if (!fx) return;
  const at = { x: pos.x, y: pos.y, z: pos.z };
  switch (kind) {
    case 'dash': case 'herodash': fx.burst(at, { count: 14, color: kind === 'dash' ? '#ffffff' : '#ff5d73', speed: 3, up: 1, life: 0.4, big: kind === 'dash', grav: 0 }); break;
    case 'leap': case 'hop': fx.ring(at, 2.2, '#ffffff', 0.35); fx.dust(at); break;
    case 'rocket': fx.burst(at, { count: 30, color: '#ff8a00', speed: 2, up: -3, life: 0.6, grav: 0 }); break;
    case 'blink': fx.blink(at, body ? body.pos : at); break;
    case 'float': fx.burst(at, { count: 18, color: '#a7d8ff', speed: 1.5, up: 2, life: 0.9, grav: -1 }); break;
    case 'sprint': fx.burst(at, { count: 16, color: '#ffe156', speed: 3, up: 1, life: 0.4, grav: 0 }); break;
    case 'shield': fx.ring(at, 1.6, '#fff3a0', 0.5); break;
    case 'spin': case 'shock': fx.shock(at, AREA[kind].r, AREA[kind].color); break;
    case 'pound': fx.burst(at, { count: 10, color: '#ff9f43', speed: 1, up: 3, life: 0.3, grav: 0 }); break;
    case 'lasso': case 'freeze':
      if (pos.tx !== undefined) {
        const n = 10, col = kind === 'lasso' ? '#c8a165' : '#9ee8ff';
        for (let i = 0; i <= n; i++) {
          const k = i / n;
          fx.burst({ x: at.x + (pos.tx - at.x) * k, y: at.y + 0.8 + (pos.ty - at.y) * k, z: at.z + (pos.tz - at.z) * k }, { count: 2, color: col, speed: 0.4, up: 0.3, life: 0.5, grav: 0 });
        }
        if (kind === 'freeze') fx.burst({ x: pos.tx, y: pos.ty, z: pos.tz }, { count: 24, color: '#bff4ff', speed: 2, up: 3, life: 0.8, grav: 3 });
      }
      break;
  }
}
