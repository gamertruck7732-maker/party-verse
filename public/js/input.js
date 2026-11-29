// Keyboard, mouse-orbit camera and touch controls.
export class Input {
  constructor(canvas) {
    this.keys = new Set();
    this.yaw = 0;           // camera yaw (radians)
    this.pitch = 0.35;      // camera pitch
    this.jumpPressed = false;
    this.divePressed = false;
    this.enabled = true;
    this.touch = { x: 0, y: 0, active: false };
    this.isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;

    addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
      this.keys.add(e.code);
      if (e.code === 'Space') { this.jumpPressed = true; e.preventDefault(); }
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyE') this.divePressed = true;
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());

    // mouse drag orbit
    let dragging = false, lx = 0, ly = 0;
    canvas.addEventListener('mousedown', (e) => { dragging = true; lx = e.clientX; ly = e.clientY; });
    addEventListener('mouseup', () => dragging = false);
    addEventListener('mousemove', (e) => {
      if (document.pointerLockElement === canvas) return this.look(e.movementX, e.movementY);
      if (!dragging) return;
      this.look(e.clientX - lx, e.clientY - ly);
      lx = e.clientX; ly = e.clientY;
    });
    canvas.addEventListener('dblclick', () => canvas.requestPointerLock?.());
    canvas.addEventListener('wheel', (e) => { this.zoom = Math.max(5, Math.min(18, (this.zoom || 9) + e.deltaY * 0.01)); }, { passive: true });

    if (this.isTouch) this.setupTouch(canvas);
  }
  look(dx, dy) {
    this.yaw -= dx * 0.005;
    this.pitch = Math.max(-0.2, Math.min(1.2, this.pitch + dy * 0.004));
  }
  setupTouch(canvas) {
    const pad = document.getElementById('touch');
    pad.classList.remove('hidden');
    const stick = document.getElementById('stick'), knob = document.getElementById('knob');
    let sid = null, cx = 0, cy = 0, lid = null, lx = 0, ly = 0;
    stick.addEventListener('touchstart', (e) => {
      const t = e.changedTouches[0]; sid = t.identifier;
      const r = stick.getBoundingClientRect(); cx = r.left + r.width / 2; cy = r.top + r.height / 2;
      e.preventDefault();
    }, { passive: false });
    addEventListener('touchmove', (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === sid) {
          let dx = (t.clientX - cx) / 50, dy = (t.clientY - cy) / 50;
          const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; }
          this.touch = { x: dx, y: dy, active: true };
          knob.style.transform = `translate(${dx * 40}px, ${dy * 40}px)`;
        } else if (t.identifier === lid) {
          this.look((t.clientX - lx) * 1.5, (t.clientY - ly) * 1.5);
          lx = t.clientX; ly = t.clientY;
        }
      }
    }, { passive: true });
    const end = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === sid) { sid = null; this.touch = { x: 0, y: 0, active: false }; knob.style.transform = ''; }
        if (t.identifier === lid) lid = null;
      }
    };
    addEventListener('touchend', end); addEventListener('touchcancel', end);
    canvas.addEventListener('touchstart', (e) => { const t = e.changedTouches[0]; lid = t.identifier; lx = t.clientX; ly = t.clientY; }, { passive: true });
    const jb = document.getElementById('btnJump');
    jb.addEventListener('touchstart', (e) => { this.jumpPressed = true; this.touchJump = true; e.preventDefault(); }, { passive: false });
    jb.addEventListener('touchend', () => { this.touchJump = false; });
    jb.addEventListener('touchcancel', () => { this.touchJump = false; });
    document.getElementById('btnDive').addEventListener('touchstart', (e) => { this.divePressed = true; e.preventDefault(); }, { passive: false });
  }
  // Movement in world space relative to camera: returns {x, z} with length <= 1
  move() {
    if (!this.enabled) return { x: 0, z: 0 };
    let f = 0, s = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) f += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) f -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) s += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) s -= 1;
    if (this.touch.active) { f = -this.touch.y; s = this.touch.x; }
    const l = Math.hypot(f, s); if (l > 1) { f /= l; s /= l; }
    // camera looks along (-sin yaw, -cos yaw)
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    return { x: fx * f + rx * s, z: fz * f + rz * s };
  }
  consume() {
    const j = this.enabled && this.jumpPressed, d = this.enabled && this.divePressed;
    this.jumpPressed = false; this.divePressed = false;
    return { jump: j, dive: d, jumpHeld: this.enabled && (this.keys.has('Space') || this.touchJump) };
  }
}
