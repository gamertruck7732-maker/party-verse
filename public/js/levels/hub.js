// Hub plaza: free-roam lobby with toys to play on while waiting.
import * as THREE from 'three';
import { Level, PALETTE } from './kit.js';

export class Hub extends Level {
  constructor(scene, seed) {
    super(scene, seed);
    this.killY = -20;
    const P = PALETTE;
    // main island
    this.cyl({ x: 0, y: -1, z: 0, r: 26, h: 2, color: '#8fe3a0', segments: 48 });
    this.cyl({ x: 0, y: -3.5, z: 0, r: 24, h: 3, color: '#c9a27e', segments: 48, noCollide: true });
    // centre stage
    this.cyl({ x: 0, y: 0.25, z: 0, r: 6, h: 0.5, color: P.purple, tex: 'stripe' });
    this.cyl({ x: 0, y: 0.75, z: 0, r: 3.5, h: 0.5, color: P.yellow });

    // ring of bouncy pads
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * Math.PI * 2 + 0.3;
      this.cyl({ x: Math.cos(a) * 15, y: 0.15, z: Math.sin(a) * 15, r: 1.4, h: 0.3, color: P.pink, bounce: 19 });
    }
    // floating sky ring reachable from the bounce pads
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * Math.PI * 2;
      const it = this.box({ x: Math.cos(a) * 15, y: 7 + (i % 2) * 1.2, z: Math.sin(a) * 15, w: 3.4, h: 0.6, d: 3.4, ry: -a, color: [P.blue, P.teal, P.orange][i % 3] });
      it.base = it.col.y;
      const ph = i * 0.7;
      this.movers.push((t) => { it.col.y = it.base + Math.sin(t * 1.2 + ph) * 0.5; });
    }
    // spinning disc playground
    const disc = this.cyl({ x: -11, y: 0.3, z: -7, r: 3.5, h: 0.6, color: P.orange, tex: 'stripe' });
    this.movers.push((t) => { disc.col.ry = t * 0.8; });
    // a little obby staircase to a lookout
    for (let i = 0; i < 7; i++) {
      this.box({ x: 12 + (i % 2) * 2.5, y: 0.6 + i * 1.3, z: -10 + i * 2.2, w: 2.4, h: 0.6, d: 2.4, color: i % 2 ? P.green : P.yellow });
    }
    this.cyl({ x: 13, y: 9.6, z: 6.5, r: 3, h: 0.6, color: P.red });
    // sweeping bar to jump over
    const pole = this.cyl({ x: 8, y: 1.2, z: 12, r: 0.5, h: 2.4, color: P.dark });
    const bar = this.box({ x: 8, y: 0.55, z: 12, w: 9, h: 0.5, d: 0.5, color: P.red, push: 11 });
    this.movers.push((t) => { bar.col.ry = t * 1.6; });
    void pole;

    // portal-style signs (decor) describing games
    const games = [['Spin Gauntlet', P.pink], ['Skyhop', P.blue], ['Tile Drop', P.yellow], ['Bumper Brawl', P.orange], ['Spin Cycle', P.teal], ['Lava Climb', P.red], ['Bomb Tag', P.purple], ['Coin Rush', P.green]];
    games.forEach(([name, color], i) => {
      const a = Math.PI + (i - 3.5) * 0.3;
      const g = this.arch(Math.cos(a) * 21, 0, Math.sin(a) * 21, 4.5, color, name);
      g.lookAt(0, 0, 0);
    });

    // trees
    const trunkM = this.mat('#a0704a'), leafM = this.mat('#5fcf73');
    for (let i = 0; i < 14; i++) {
      const a = this.rand() * Math.PI * 2, r = 19 + this.rand() * 5;
      const tr = new THREE.Group();
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.4, 2), trunkM); trunk.position.y = 1;
      const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(1.5, 0), leafM); leaf.position.y = 2.8;
      trunk.castShadow = leaf.castShadow = true;
      tr.add(trunk, leaf); tr.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
      if (Math.abs(Math.atan2(tr.position.z, tr.position.x) - Math.PI) < 0.9 || Math.abs(Math.atan2(tr.position.z, tr.position.x) + Math.PI) < 0.9) continue;
      this.add(tr);
      this.colliders.push({ kind: 'cyl', x: tr.position.x, y: 1.5, z: tr.position.z, r: 0.4, hy: 1.5, active: true, px: tr.position.x, py: 1.5, pz: tr.position.z, pry: 0 });
    }
    // drop the decorative underside from collisions
    this.colliders = this.colliders.filter(c => !c.noCollide);
  }
  spawn(i) {
    const a = i * 2.4 + Math.random();
    return { x: Math.cos(a) * 9, y: 0.5, z: Math.sin(a) * 9, ry: a + Math.PI };
  }
}
