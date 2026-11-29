// Bomb Tag: some players carry a ticking bomb. Touch someone to pass it on. When the fuse
// runs out, everyone still holding a bomb is eliminated. The server owns who has the bomb.
import { Level, PALETTE, steer } from './kit.js';

const HALF = 17;

export class BombTag extends Level {
  constructor(scene, seed) {
    super(scene, seed);
    const P = PALETTE, R = this.rand;
    this.type = 'survival';
    this.theme = ['#30244f', '#f6a6c1', '#ffd6a5'];
    this.killY = -12;
    this.box({ x: 0, y: -0.5, z: 0, w: HALF * 2, h: 1, d: HALF * 2, color: '#fff4e0', tex: 'checker', color2: '#ffd8e8' });
    // central two-step stage
    this.box({ x: 0, y: 0.5, z: 0, w: 9, h: 1, d: 9, color: P.purple });
    this.box({ x: 0, y: 1.5, z: 0, w: 4.5, h: 1, d: 4.5, color: P.pink });
    // pillars and low walls to juke around
    const spots = [[-10, -10], [10, -10], [-10, 10], [10, 10]];
    spots.forEach(([x, z], i) => this.cyl({ x, y: 1.5, z, r: 1.3, h: 3, color: [P.blue, P.teal, P.orange, P.green][i] }));
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * Math.PI * 2 + R() * 0.3, r = 11 + R() * 3;
      this.box({ x: Math.cos(a) * r, y: 0.45, z: Math.sin(a) * r, w: 3.6, h: 0.9, d: 0.8, ry: a, color: P.yellow });
    }
    // bounce pads for escapes
    for (const [x, z] of [[0, -13], [0, 13], [-13, 0], [13, 0]]) this.cyl({ x, y: 0.15, z, r: 1.2, h: 0.3, color: P.red, bounce: 16 });
    this.bomb = { holders: new Set() };
  }
  spawn(i, n) {
    const cols = Math.ceil(Math.sqrt(n)), row = Math.floor(i / cols), col = i % cols;
    const s = 22 / Math.max(1, cols - 1);
    return { x: -11 + col * s, y: 0.2, z: -11 + row * s + (row % 2) * 1.5, ry: 0 };
  }
  botThink(bot, t, ctx) {
    const b = bot.body, p = b.pos, m = bot.mem;
    const holders = this.bomb.holders;
    const iHold = holders.has(bot.id);
    let tx = p.x, tz = p.z, dive = false, jump = false, power = false;
    if (iHold) {   // chase the nearest player without a bomb
      let best = null, bd = Infinity;
      for (const o of ctx.players) {
        if (o.id === bot.id || holders.has(o.id)) continue;
        const d = Math.hypot(o.x - p.x, o.z - p.z);
        if (d < bd) { bd = d; best = o; }
      }
      if (best) {
        tx = best.x; tz = best.z;
        if (bd < 2.4 && b.onGround && Math.random() < 0.12 * bot.skill) dive = true;
        if (bd < 7 && bd > 3 && Math.random() < 0.05 * bot.skill) power = true;
        if (best.y > p.y + 0.8 && bd < 4) jump = true;
      }
    } else {        // run from the nearest bomb, but stay on the arena
      let threat = null, bd = Infinity;
      for (const o of ctx.players) {
        if (!holders.has(o.id)) continue;
        const d = Math.hypot(o.x - p.x, o.z - p.z);
        if (d < bd) { bd = d; threat = o; }
      }
      if (threat && bd < 11) {
        let ax = p.x - threat.x, az = p.z - threat.z;
        const l = Math.hypot(ax, az) || 1; ax /= l; az /= l;
        // bend away from the edges
        ax -= p.x / HALF * 0.9; az -= p.z / HALF * 0.9;
        tx = p.x + ax * 5; tz = p.z + az * 5;
        if (bd < 3 && Math.random() < 0.06 * bot.skill) power = true;
        if (bd < 2.2 && b.onGround && Math.random() < 0.2) jump = true;
      } else {
        m.wander ??= { x: 0, z: 0, until: 0 };
        if (t > m.wander.until) m.wander = { x: (Math.random() - 0.5) * 22, z: (Math.random() - 0.5) * 22, until: t + 2 + Math.random() * 2 };
        tx = m.wander.x; tz = m.wander.z;
      }
    }
    if (Math.abs(p.x) > HALF - 2 || Math.abs(p.z) > HALF - 2) { tx = p.x * 0.5; tz = p.z * 0.5; dive = false; power = false; }
    if (bot.stuck > 0.5 && b.onGround) { jump = true; bot.stuck = 0; }
    const mv = steer(p, tx, tz, 0.5);
    const sp = 0.75 + bot.skill * 0.25;
    return { x: mv.x * sp, z: mv.z * sp, jump, dive, power };
  }
}
