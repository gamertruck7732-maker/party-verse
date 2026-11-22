// Podium: winner ceremony stage with confetti.
import * as THREE from 'three';
import { Level, PALETTE } from './kit.js';

export class Podium extends Level {
  constructor(scene, seed) {
    super(scene, seed);
    this.theme = ['#6a4cff', '#ffd6f0', '#ffe9a8'];
    this.cyl({ x: 0, y: -0.5, z: 0, r: 12, h: 1, color: PALETTE.purple, tex: 'stripe', segments: 48 });
    this.cyl({ x: 0, y: 0.75, z: 0, r: 2.2, h: 1.5, color: PALETTE.yellow });
    const n = 260;
    const geo = new THREE.PlaneGeometry(0.18, 0.3);
    const colors = ['#ff5d73', '#ffe156', '#4fc3f7', '#7ee081', '#9575cd', '#ff9f43'];
    this.confetti = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), n);
    this.parts = [];
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      this.parts.push({ x: (Math.random() - 0.5) * 16, y: 6 + Math.random() * 14, z: (Math.random() - 0.5) * 16, s: 1 + Math.random() * 2, r: Math.random() * 6 });
      this.confetti.setColorAt(i, c.set(colors[i % colors.length]));
    }
    this.add(this.confetti);
    const m = new THREE.Object3D();
    this.decor.push((t, dt) => {
      this.parts.forEach((p, i) => {
        p.y -= p.s * dt; p.r += dt * 4;
        if (p.y < 0) p.y = 14;
        m.position.set(p.x + Math.sin(p.r) * 0.3, p.y, p.z);
        m.rotation.set(p.r, p.r * 0.7, 0);
        m.updateMatrix();
        this.confetti.setMatrixAt(i, m.matrix);
      });
      this.confetti.instanceMatrix.needsUpdate = true;
    });
  }
  spawn(i, n) {
    if (i === 0) return { x: 0, y: 1.5, z: 0, ry: 0 };
    const side = i % 2 ? 1 : -1, k = Math.ceil(i / 2);
    return { x: side * (3.2 + k * 1.6), y: 0, z: -0.5 - k * 0.8, ry: 0 };
  }
}
