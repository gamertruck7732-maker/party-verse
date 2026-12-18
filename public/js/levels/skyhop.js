// Skyhop: a procedurally generated sky path of floating platforms (new layout each round).
import { Level, PALETTE, steer, timeToBar } from './kit.js';

export class Skyhop extends Level {
  constructor(scene, seed) {
    super(scene, seed);
    const P = PALETTE, R = this.rand;
    this.type = 'race';
    this.killY = -18;
    this.theme = ['#ff8fb1', '#ffe0ec', '#b9a6ff'];
    this.nodes = [];
    const colors = [P.blue, P.teal, P.green, P.orange, P.purple, P.yellow];

    // start pad
    const start = this.box({ x: 0, y: -0.5, z: 0, w: 14, h: 1, d: 12, color: P.floor, tex: 'checker', color2: '#ffe0ec' });
    start.col.node = 0;
    this.nodes.push({ x: 0, y: 0, z: 0, r: 6, col: start.col, checkpoint: true, kind: 'start' });

    let x = 0, y = 0, z = 6, heading = 0, prevR = 0;
    const COUNT = 26;
    for (let i = 1; i <= COUNT; i++) {
      const last = i === COUNT;
      const checkpoint = !last && i % 7 === 0;
      let kind = last ? 'finish' : checkpoint ? 'checkpoint' : ['static', 'static', 'bob', 'slide', 'spin', 'pad'][Math.floor(R() * 6)];
      if (this.nodes[i - 1].kind === 'pad') kind = checkpoint ? 'checkpoint' : 'static';
      if (this.nodes[i - 1].kind === 'bob' && kind === 'pad') kind = 'static';
      const r = kind === 'finish' ? 7 : kind === 'checkpoint' ? 4 : kind === 'spin' ? 3.2 : kind === 'pad' ? 1.6 : 2 + R() * 0.8;
      heading = Math.max(-0.7, Math.min(0.7, heading + (R() - 0.5) * 0.9));
      const prev = this.nodes[i - 1];
      let gap = 1.3 + R() * 1.1;
      let dy = [-1, 0, 0, 1][Math.floor(R() * 4)];
      if (prev.kind === 'pad') { dy = 4; gap = 2.2; }
      if (kind === 'pad' || prev.kind === 'bob') dy = Math.min(dy, 0);
      const dist = (i === 1 ? 0 : prevR) + r + gap;
      x += Math.sin(heading) * dist; z += Math.cos(heading) * dist;
      y += dy;
      prevR = r;
      const color = kind === 'finish' ? P.yellow : kind === 'checkpoint' ? P.floor : kind === 'pad' ? P.pink : colors[Math.floor(R() * colors.length)];
      const it = this.cyl({ x, y: y - 0.4, z, r, h: 0.8, color, tex: kind === 'spin' || kind === 'checkpoint' ? 'stripe' : null, bounce: kind === 'pad' ? 18 : 0 });
      it.col.node = i;
      const node = { x, y, z, r, col: it.col, kind, checkpoint: checkpoint || last };
      const ph = R() * Math.PI * 2, sp = 0.8 + R() * 0.8;
      if (kind === 'bob') {
        const by = it.col.y;
        this.movers.push((t) => { it.col.y = by + Math.sin(t * sp + ph) * 0.6 - 0.6; });
      } else if (kind === 'slide') {
        const bx = x, bz = z, px = Math.cos(heading), pz = -Math.sin(heading);
        this.movers.push((t) => { const s = Math.sin(t * sp + ph) * 2.2; it.col.x = bx + px * s; it.col.z = bz + pz * s; });
      } else if (kind === 'spin') {
        const s = (R() < 0.5 ? -1 : 1) * (0.8 + R() * 0.6);
        this.movers.push((t) => { it.col.ry = t * s; });
        // sweeper arm on spinning discs
        const post = this.cyl({ x, y: y + 0.6, z, r: 0.5, h: 1.2, color: P.dark });
        const L = r - 0.6;
        const arm = this.box({ x, y: y + 0.35, z, w: L, h: 0.5, d: 0.4, color: P.red, push: 8 });
        this.movers.push((t) => {
          const a = -t * s * 1.2;
          arm.col.ry = a; arm.col.y = it.col.y + 0.75; post.col.y = it.col.y + 1;
          arm.col.x = x + Math.cos(a) * (0.5 + L / 2); arm.col.z = z - Math.sin(a) * (0.5 + L / 2);
        });
        node.arm = { s, w: -s * 1.2 };
      }
      this.nodes.push(node);
      if (last) {
        this.finishNode = i;
        this.arch(x, y, z - Math.cos(heading) * (r - 1.5), r * 1.6, P.pink, 'FINISH').rotation.y = heading;
      }
    }
    this.finish = this.nodes[this.nodes.length - 1];
    this.killY = Math.min(...this.nodes.map(n => n.y)) - 16;
  }
  spawn(i) {
    const cols = 5, row = Math.floor(i / cols), col = i % cols;
    return { x: (col - 2) * 2.4, y: 0.2, z: -4 + row * 2.4, ry: 0 };
  }
  respawnPoint(body) {
    const best = body.bestNode || 0;
    const cp = [...this.nodes].reverse().find(n => n.checkpoint && n.col.node <= best && n.kind !== 'finish') || this.nodes[0];
    return { x: cp.col.x + (Math.random() - 0.5) * 2, y: cp.y + 1, z: cp.col.z + (Math.random() - 0.5) * 2, ry: 0 };
  }
  progress(body) { return (body.bestNode || 0) / this.finishNode; }
  isFinished(pos, body) { return body.ground && body.ground.node === this.finishNode; }

  botThink(bot, t) {
    this.t = t;
    const b = bot.body, p = b.pos;
    const cur = b.ground?.node ?? bot.mem.node ?? 0;
    if (b.ground?.node !== undefined) bot.mem.node = b.ground.node;
    const next = this.nodes[Math.min(this.nodes.length - 1, (bot.mem.node ?? 0) + 1)];
    let tx = next.col.x, tz = next.col.z;
    const dEdge = Math.hypot(tx - p.x, tz - p.z) - next.r;
    let jump = false;
    const here = this.nodes[cur];
    if (b.onGround && here && here.kind !== 'pad') {
      const fromCentre = Math.hypot(p.x - here.col.x, p.z - here.col.z);
      const atEdge = fromCentre > here.r - 0.9 || dEdge < 1.6;
      if (atEdge && dEdge < 3.2 + bot.skill * 0.6) jump = true;
      // don't leap onto a spinning disc while its arm is about to sweep the landing spot
      if (jump && next.arm) {
        const d = Math.hypot(tx - p.x, tz - p.z) || 1;
        const lx = p.x + (tx - p.x) / d * (dEdge + 1.2), lz = p.z + (tz - p.z) / d * (dEdge + 1.2);
        const tt = timeToBar(lx, lz, next.col.x, next.col.z, next.arm.w * this.t, next.arm.w, 0.75, true);
        if (tt < 1.1 + (1 - bot.skill) * 0.3) { jump = false; tx = p.x; tz = p.z; }
      }
    }
    // spinning arm: hop over it when it comes round
    for (const n of [here, next]) {
      if (!n?.arm || !b.onGround) continue;
      if (Math.hypot(p.x - n.col.x, p.z - n.col.z) > n.r + 0.8) continue;
      const onIt = b.ground === n.col;
      const w = onIt ? n.arm.w - n.arm.s : n.arm.w;
      const tt = timeToBar(p.x, p.z, n.col.x, n.col.z, n.arm.w * this.t, w, 0.75, true);
      if (tt > 0.02 && tt < 0.24 + (Math.random() - 0.5) * (1 - bot.skill) * 0.4) jump = true;
    }
    const mv = steer(p, tx, tz, 0.3);
    const sp = 0.8 + bot.skill * 0.2;
    return { x: mv.x * sp, z: mv.z * sp, jump, dive: false };
  }
}
