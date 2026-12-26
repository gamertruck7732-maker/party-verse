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
    // Phones/tablets: coarse pointer. Touch laptops switch to touch controls on their first touch.
    this.isTouch = matchMedia('(pointer: coarse)').matches;

    addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
      this.keys.add(e.code);
      if (e.code === 'Space') { this.jumpPressed = true; e.preventDefault(); }
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyE') this.divePressed = true;
      if (e.code === 'KeyQ' || e.code === 'KeyR') this.powerPressed = true;
      if (/^Digit[1-8]$/.test(e.code)) this.emotePressed = +e.code.slice(5) - 1;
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
    else addEventListener('touchstart', () => { if (!this.isTouch) { this.isTouch = true; this.setupTouch(canvas); } }, { once: true, passive: true });
  }
  look(dx, dy) {
    this.lookAt = performance.now();
    this.yaw -= dx * 0.005;
    this.pitch = Math.max(-0.2, Math.min(1.2, this.pitch + dy * 0.004));
  }
  // Game controllers (standard mapping: Xbox, PlayStation, Switch Pro and most others).
  // Left stick moves or steers, right stick looks, A jump/boost, B dive/drift, X power/horn, Y get in or out,
  // RT/LT accelerate/brake, LB switch car, RB fly, Start phone, Back quick chat, d-pad emotes.
  pollPad() {
    const now = performance.now(), dt = Math.min(0.05, (now - (this.padT || now)) / 1000); this.padT = now;
    const gp = [...(navigator.getGamepads?.() || [])].find(p => p && p.connected);
    if (!gp) { this.pad = null; this.padPrev = null; return; }
    const dz = (v) => Math.abs(v) < 0.16 ? 0 : (v - Math.sign(v) * 0.16) / 0.84;
    const b = (i) => !!gp.buttons[i]?.pressed, v = (i) => gp.buttons[i]?.value || 0;
    const P = this.pad = { lx: dz(gp.axes[0] || 0), ly: dz(gp.axes[1] || 0), rx: dz(gp.axes[2] || 0), ry: dz(gp.axes[3] || 0),
      a: b(0), b: b(1), x: b(2), y: b(3), lb: b(4), rb: b(5), lt: v(6), rt: v(7), back: b(8), start: b(9), up: b(12), down: b(13), left: b(14), right: b(15) };
    const prev = this.padPrev || {}, edge = (k) => P[k] && !prev[k];
    if (this.enabled) {
      if (edge('a')) this.jumpPressed = true;
      if (edge('b')) this.divePressed = true;
      if (edge('x')) this.powerPressed = true;
      ['up', 'right', 'down', 'left'].forEach((k, n) => { if (edge(k)) this.emotePressed = n; });
    }
    const tap = (code, key) => { dispatchEvent(new KeyboardEvent('keydown', { code, key })); setTimeout(() => dispatchEvent(new KeyboardEvent('keyup', { code, key })), 30); };
    if (edge('y')) tap('KeyE', 'e'); if (edge('start')) tap('KeyM', 'm'); if (edge('lb')) tap('KeyC', 'c'); if (edge('rb')) tap('KeyF', 'f'); if (edge('back')) tap('KeyT', 't');
    for (const k of ['a', 'b', 'x', 'y', 'start']) if (edge(k)) this.onPad?.(k);
    if (P.rx || P.ry) this.look(P.rx * 820 * dt, P.ry * 420 * dt);
    this.padPrev = P;
  }
  // Auto camera: swing round behind a character facing `ry` as it moves forward. Waits after you drag to look
  // around, never spins when you walk towards the camera, and barely turns while you strafe.
  autoFollow(ry, speed, dt) {
    if (this.autoCam === false || speed < 0.6 || performance.now() - (this.lookAt || 0) < 1600) return;
    let d = ry + Math.PI - this.yaw; d = ((d % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
    if (Math.abs(d) > 2.4) return;
    this.yaw += d * Math.max(0, Math.cos(d)) * Math.min(1, dt * 2.4 * Math.min(1, speed / 3.5));
  }
  // Touch: a floating joystick appears where the left thumb lands; the right side swipes the camera;
  // pinch with two fingers to zoom. Buttons on the right for jump / dive / chat.
  setupTouch(canvas) {
    document.body.classList.add('touch');
    const stick = document.getElementById('stick'), knob = document.getElementById('knob');
    const R = 55;                                    // joystick radius in px
    let sid = null, cx = 0, cy = 0;
    const looks = new Map();                         // touch id -> last {x, y}
    let pinch = null;
    const isUi = (el) => el.closest && el.closest('button, input, select, a, .modal, .editor, .menu-card, .lobby-card, #chat, .overlay .results-card, .home-top, .rail, .rooms, .play-zone, .emote-tray');
    const startStick = (t) => {
      sid = t.identifier; cx = t.clientX; cy = t.clientY;
      stick.style.left = (cx - R) + 'px'; stick.style.top = (cy - R) + 'px';
      stick.classList.add('active'); knob.style.transform = '';
    };
    const endStick = () => { sid = null; this.touch = { x: 0, y: 0, active: false }; knob.style.transform = ''; stick.classList.remove('active'); };
    addEventListener('touchstart', (e) => {
      if (!document.body.classList.contains('playing')) return;
      for (const t of e.changedTouches) {
        if (isUi(t.target)) continue;
        if (t.clientX < innerWidth * 0.42 && sid === null) startStick(t);
        else looks.set(t.identifier, { x: t.clientX, y: t.clientY });
      }
      if (looks.size === 2) {
        const [p1, p2] = [...looks.values()];
        pinch = { d: Math.hypot(p1.x - p2.x, p1.y - p2.y), zoom: this.zoom || 9 };
      }
    }, { passive: true });
    addEventListener('touchmove', (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === sid) {
          let dx = (t.clientX - cx) / R, dy = (t.clientY - cy) / R;
          const l = Math.hypot(dx, dy);
          if (l > 1) { dx /= l; dy /= l; }
          // small dead zone, then full speed quickly so phones feel responsive
          const mag = Math.min(1, Math.max(0, (Math.min(l, 1) - 0.12) / 0.7));
          const n = Math.hypot(dx, dy) || 1;
          this.touch = { x: dx / n * mag, y: dy / n * mag, active: true };
          knob.style.transform = `translate(${dx * R * 0.75}px, ${dy * R * 0.75}px)`;
        } else if (looks.has(t.identifier)) {
          const last = looks.get(t.identifier);
          if (looks.size === 1) {
            const k = 700 / Math.max(500, Math.min(innerWidth, innerHeight) * 1.4);   // similar feel on any screen size
            this.look((t.clientX - last.x) * 1.6 * k, (t.clientY - last.y) * 1.6 * k);
          }
          looks.set(t.identifier, { x: t.clientX, y: t.clientY });
        }
      }
      if (pinch && looks.size === 2) {
        const [p1, p2] = [...looks.values()];
        const d = Math.hypot(p1.x - p2.x, p1.y - p2.y);
        this.zoom = Math.max(5, Math.min(18, pinch.zoom * pinch.d / Math.max(30, d)));
      }
    }, { passive: true });
    const end = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === sid) endStick();
        looks.delete(t.identifier);
      }
      if (looks.size < 2) pinch = null;
    };
    addEventListener('touchend', end); addEventListener('touchcancel', end);
    this.releaseTouches = () => { endStick(); looks.clear(); pinch = null; this.touchJump = false; this.touchDive = false; };

    const hold = (id, down, up) => {
      const el = document.getElementById(id);
      el.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); el.classList.add('down'); down(); }, { passive: false });
      const rel = (e) => { e.preventDefault(); el.classList.remove('down'); up && up(); };
      el.addEventListener('touchend', rel, { passive: false }); el.addEventListener('touchcancel', rel, { passive: false });
    };
    hold('btnJump', () => { this.jumpPressed = true; this.touchJump = true; navigator.vibrate?.(8); }, () => { this.touchJump = false; });
    hold('btnDive', () => { this.divePressed = true; this.touchDive = true; navigator.vibrate?.(12); }, () => { this.touchDive = false; });
    hold('btnPower', () => { this.powerPressed = true; navigator.vibrate?.(20); });
    // stop iOS pinch-zoom / double-tap zoom / long-press menus on the game
    document.addEventListener('gesturestart', (e) => e.preventDefault());
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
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
    if (this.pad && (this.pad.lx || this.pad.ly)) { f = -this.pad.ly; s = this.pad.lx; }
    const l = Math.hypot(f, s); if (l > 1) { f /= l; s /= l; }
    // camera looks along (-sin yaw, -cos yaw)
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    return { x: fx * f + rx * s, z: fz * f + rz * s };
  }
  // City Drive: W/S or stick up/down = accelerate / brake & reverse, A/D or stick sideways = steer,
  // Space or Drift button = handbrake drift, Shift or Boost button = boost.
  drive() {
    if (!this.enabled) return { throttle: 0, steer: 0, brake: false, boost: false };
    let f = 0, s = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) f += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) f -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) s += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) s -= 1;
    if (this.touch.active) { f = Math.abs(this.touch.y) > 0.2 ? -this.touch.y : 0; s = Math.abs(this.touch.x) > 0.12 ? this.touch.x : 0; }
    const P = this.pad;
    if (P) { if (P.rt || P.lt) f = P.rt - P.lt; else if (Math.abs(P.ly) > 0.3) f = -P.ly; if (P.lx) s = P.lx; }
    const boost = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || !!this.touchJump || !!P?.a;
    if (this.touch.active || this.touchJump || P?.a) f = Math.max(f, boost ? 1 : f);
    const up = this.keys.has('Space') || !!this.touchJump || !!P?.a, down = this.keys.has('KeyX') || this.keys.has('ControlLeft') || this.keys.has('ControlRight') || !!this.touchDive || !!P?.b;
    return { throttle: Math.max(-1, Math.min(1, f)), steer: Math.max(-1, Math.min(1, s)), brake: this.keys.has('Space') || !!this.touchDive || !!P?.b, boost, up, down };
  }
  consume() {
    this.pollPad();
    const j = this.enabled && this.jumpPressed, d = this.enabled && this.divePressed, pw = this.enabled && this.powerPressed;
    const em = this.emotePressed ?? null;
    this.jumpPressed = false; this.divePressed = false; this.powerPressed = false; this.emotePressed = null;
    return { jump: j, dive: d, power: pw, emote: em, jumpHeld: this.enabled && (this.keys.has('Space') || this.touchJump || !!this.pad?.a) };
  }
}
