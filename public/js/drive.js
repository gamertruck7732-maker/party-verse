// City Drive client: your car, bots' cars, everyone else's cars, the chase cam, speedometer and minimap.
import { CARS, carOf, newCar, stepCar, pushCars, buildCar, animateCar, setFlying } from './vehicle.js';
import { BLOCKS, HALF, roadAt, ROAD, CITY_SPOTS, DROP_FROM, RING_FROM } from './levels/citylayout.js';

const MPH = 2.237;
// network: car info rides in the state flags (bit 6 driving, bits 8-9 type, 10-13 steer, 14 boost, 15 drift)
export function carFlags(c) {
  const s = Math.max(0, Math.min(15, Math.round((c.steer + 1) * 7.5)));
  return 64 | (c.flying ? 128 : 0) | ((c.type & 3) << 8) | (s << 10) | (c.boosting ? 1 << 14 : 0) | (c.drift > 0.3 ? 1 << 15 : 0);
}
const unpack = (a) => ({ type: (a >> 8) & 3, steer: ((a >> 10) & 15) / 7.5 - 1, boosting: !!(a & (1 << 14)), drift: a & (1 << 15) ? 1 : 0, flying: !!(a & 128) });

export class Drive {
  constructor({ world, fx, sfx, $, paintOf }) {
    this.world = world; this.fx = fx; this.sfx = sfx; this.$ = $; this.paintOf = paintOf;
    this.meshes = new Map();      // id -> { mesh, type, paint }
    this.car = null; this.level = null; this.camYaw = 0; this.type = +(localStorage.getItem('pv-car') ?? 0) || 0;
    this.mini = $('minimap'); this.mctx = this.mini?.getContext('2d');
  }
  get on() { return !!this.level; }
  start(level, sp) {
    this.level = level;
    this.car = newCar(sp.x, sp.z, sp.ry, this.type);
    this.camYaw = sp.ry + Math.PI;
    this.fov0 = this.world.camera.fov;
    document.body.classList.add('driving');
    this.paintCarPicker();
    this.paintFly();
    // touch buttons become car controls
    const L = { btnJump: 'Boost', btnDive: 'Drift', btnPower: '📯', btnEmote: '🚗', stickHint: 'Drag to steer' };
    this.saved = {};
    for (const [id, t] of Object.entries(L)) { const b = this.$(id); if (!b) continue; this.saved[id] = b.innerHTML; const ico = b.querySelector('.ico'); if (ico) ico.textContent = t; else b.textContent = t; }
    const em = this.$('btnEmote'); if (em) { this.emoteClick = (e) => { e.stopImmediatePropagation(); e.preventDefault(); this.setType(this.type + 1); }; em.addEventListener('click', this.emoteClick, true); em.addEventListener('pointerdown', this.emoteClick, true); }
    this.baseMap = null;
  }
  stop() {
    for (const m of this.meshes.values()) m.mesh.removeFromParent();
    this.meshes.clear(); this.level = null; this.car = null;
    for (const [id, html] of Object.entries(this.saved || {})) { const b = this.$(id); if (b) b.innerHTML = html; }
    this.saved = null;
    const em = this.$('btnEmote'); if (em && this.emoteClick) { em.removeEventListener('click', this.emoteClick, true); em.removeEventListener('pointerdown', this.emoteClick, true); this.emoteClick = null; }
    if (this.fov0) { this.world.camera.fov = this.fov0; this.world.camera.updateProjectionMatrix(); this.fov0 = null; }
    document.body.classList.remove('driving', 'can-fly', 'flying');
  }
  botCar(bot, sp) { bot.car = newCar(sp.x, sp.z, sp.ry, Math.floor(Math.random() * CARS.length)); }
  setType(t) {
    this.type = ((t % CARS.length) + CARS.length) % CARS.length;
    try { localStorage.setItem('pv-car', this.type); } catch {}
    if (this.car) { if (this.car.flying && !carOf(this.type).flies) setFlying(this.car, false); this.car.type = this.type; }
    this.paintCarPicker(); this.sfx.click(); this.paintFly();
  }
  // Roadster only: take off / land
  toggleFly() {
    const c = this.car; if (!c) return;
    if (!carOf(c.type).flies) { this.onNote?.('Only the Roadster can fly. Press C to switch to it.'); return; }
    setFlying(c, !c.flying); this.paintFly();
  }
  paintFly() {
    const c = this.car, can = !!c && !!carOf(c.type).flies;
    document.body.classList.toggle('can-fly', can);
    document.body.classList.toggle('flying', !!c?.flying);
    const fb = this.$('btnFly'); if (fb) fb.textContent = c?.flying ? '🛬' : '✈️';
    if (this.saved) {   // touch buttons: climb / descend while flying
      const j = this.$('btnJump'), d = this.$('btnDive');
      if (j) j.textContent = c?.flying ? 'Up' : 'Boost';
      if (d) d.textContent = c?.flying ? 'Down' : 'Drift';
    }
  }
  paintCarPicker() {
    const C = carOf(this.type), el = this.$('carName');
    if (el) el.textContent = C.name;
    const st = this.$('carStats'); if (st) st.textContent = `${Math.round(C.top / 1.609)} mph top speed`;
  }
  // one physics step for the local car; returns events for sound/fx
  stepLocal(ctrl, others, h) {
    const c = this.car, L = this.level;
    stepCar(c, ctrl, L.world, h);
    pushCars(c, others);
    if (L.inHub(c.x, c.z) && c.speed < 6) { c.boost = Math.min(1, c.boost + h * 0.5); c.charging = true; } else c.charging = false;
    return c;
  }
  stepBot(bot, act, others, h) {
    stepCar(bot.car, act, this.level.world, h);
    pushCars(bot.car, others);
    if (this.level.inHub(bot.car.x, bot.car.z)) bot.car.boost = Math.min(1, bot.car.boost + h * 0.5);
  }
  // draw a car at a position for any player id
  place(id, x, y, z, ry, info, char, dt) {
    let m = this.meshes.get(id);
    const paint = this.paintOf(id);
    if (!m || m.type !== info.type || m.paint !== paint) {
      if (m) m.mesh.removeFromParent();
      const mesh = buildCar(info.type, paint); this.world.scene.add(mesh);
      m = { mesh, type: info.type, paint, st: { vx: 0, vz: 0, ry, steer: 0, speed: 0, y: 0, vy: 0 }, lx: x, lz: z };
      this.meshes.set(id, m);
    }
    m.mesh.visible = true;
    m.mesh.position.set(x, y, z); m.mesh.rotation.y = ry;
    // remote cars: derive speed from movement for wheel spin
    const st = m.st; st.vx = (x - m.lx) / Math.max(dt, 1e-3); st.vz = (z - m.lz) / Math.max(dt, 1e-3); m.lx = x; m.lz = z;
    st.ry = ry; st.speed = Math.hypot(st.vx, st.vz); st.steer = info.steer ?? 0; st.boosting = info.boosting; st.y = y; st.vy = info.vy || 0; st.flying = !!info.flying;
    animateCar(m.mesh, st, dt);
    if (info.boosting && Math.random() < 0.5) this.fx.trail({ x: x - Math.sin(ry) * 2.4, y: y + 0.5, z: z - Math.cos(ry) * 2.4 }, '#7fd8ff');
    if (info.drift && st.speed > 8 && Math.random() < 0.35) this.fx.dust({ x: x - Math.sin(ry) * 1.8, y, z: z - Math.cos(ry) * 1.8 });
    // the driver: your avatar, shrunk into the seat
    if (char) {
      const seat = carOf(info.type).body === 'pickup' ? 0.45 : 0.2;
      char.root.visible = true;
      char.root.scale.setScalar(0.5);
      char.root.position.set(x + Math.sin(ry) * seat, y + 0.42, z + Math.cos(ry) * seat);
      char.root.rotation.y = ry;
    }
  }
  hide(id) { const m = this.meshes.get(id); if (m) m.mesh.visible = false; }
  info(a) { return unpack(a | 0); }
  // chase camera: swings behind the car, pulls back with speed
  camera(dt, dragYaw) {
    const c = this.car;
    const behind = c.ry + Math.PI + (c.speed < 1 && Math.abs((c.vx * Math.sin(c.ry) + c.vz * Math.cos(c.ry))) < 0.5 ? 0 : 0);
    let d = behind - this.camYaw; d = ((d % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
    this.camYaw += d * Math.min(1, dt * (c.speed > 2 ? 3.2 : 1.2)) + (dragYaw || 0);
    const dist = 9.5 + Math.min(6, c.speed * 0.12) + (c.boosting ? 1.5 : 0) + (c.flying ? 3 : 0);
    this.world.follow({ x: c.x, y: c.y - 0.6, z: c.z }, this.camYaw, c.flying ? 0.3 - Math.max(-0.2, Math.min(0.2, c.vy * 0.012)) : 0.22 + (c.y > 0.5 ? 0.12 : 0), dist, dt);
    if (this.world.camera.fov !== undefined) {
      const fov = (this.fov0 || 60) + Math.min(14, c.speed * 0.18) + (c.boosting ? 6 : 0);
      this.world.camera.fov += (fov - this.world.camera.fov) * Math.min(1, dt * 3); this.world.camera.updateProjectionMatrix();
    }
  }
  // HUD: speed, boost, charging, minimap
  hud(players) {
    const c = this.car, $ = this.$;
    $('speedNum').textContent = Math.round(c.speed * MPH);
    $('boostFill').style.transform = `scaleX(${c.boost.toFixed(3)})`;
    $('speedo').classList.toggle('boosting', c.boosting);
    $('speedo').classList.toggle('charging', !!c.charging);
    $('chargeTag').textContent = c.flying ? `✈️ ${Math.round(c.y)} m up` : c.charging ? '⚡ Charging' : c.boost < 0.15 ? 'Low boost: charge at ⚡ hub' : '';
    $('speedo').classList.toggle('flying', !!c.flying);
    this.drawMini(players);
  }
  drawMini(players) {
    const cv = this.mini, x = this.mctx; if (!cv || !x) return;
    const S = cv.width, k = S / (HALF * 2), P = (v) => (v + HALF) * k;
    if (!this.baseMap) {
      // roads drawn once
      const b = document.createElement('canvas'); b.width = b.height = S; const g = b.getContext('2d');
      g.fillStyle = '#0d1422'; g.fillRect(0, 0, S, S);
      g.fillStyle = '#28354d';
      for (let n = 0; n <= BLOCKS; n++) { const r = P(roadAt(n)) - ROAD * k / 2; g.fillRect(r, 0, ROAD * k, S); g.fillRect(0, r, S, ROAD * k); }
      const hub = this.level.hub; if (hub) { g.fillStyle = '#ff334488'; g.fillRect(P(hub.x - hub.hx), P(hub.z - hub.hz), hub.hx * 2 * k, hub.hz * 2 * k); }
      this.baseMap = b;
    }
    x.drawImage(this.baseMap, 0, 0);
    for (const k2 of this.level.coins.values()) {
      const [px, , pz] = CITY_SPOTS[k2.spot], ring = k2.spot >= RING_FROM, drop = !ring && k2.spot >= DROP_FROM;
      x.fillStyle = ring ? '#c58bff' : drop ? '#57d8ff' : '#ffd23f';
      if (ring) { x.strokeStyle = '#c58bff'; x.lineWidth = 1.5; x.beginPath(); x.arc(P(px), P(pz), 3.2, 0, 7); x.stroke(); continue; }
      x.beginPath(); x.arc(P(px), P(pz), drop ? 3.6 : 1.4, 0, 7); x.fill();
    }
    x.fillStyle = '#6b778a';
    for (const t of this.level.traffic) x.fillRect(P(t.col.x) - 1.5, P(t.col.z) - 1.5, 3, 3);
    for (const p of players) { x.fillStyle = p.color; x.beginPath(); x.arc(P(p.x), P(p.z), 3, 0, 7); x.fill(); }
    // you: an arrow
    const c = this.car;
    x.save(); x.translate(P(c.x), P(c.z)); x.rotate(-c.ry + Math.PI);
    x.fillStyle = '#ffffff'; x.strokeStyle = '#0d1422'; x.lineWidth = 2;
    x.beginPath(); x.moveTo(0, -7); x.lineTo(5, 5); x.lineTo(0, 2.5); x.lineTo(-5, 5); x.closePath(); x.stroke(); x.fill();
    x.restore();
  }
}
