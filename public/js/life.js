// City life for City Drive: the car's battery and Superchargers, getting out and walking, going into
// shops and places, your home and address, a job with paid shifts, and a navigation assistant with
// turn-by-turn directions (spoken, if you like). The city itself is in levels/city.js.
import * as THREE from 'three';
import * as C from './real/compat.js';
import { MapRender } from './real/maprender.js';
import { SCALE } from './real/geo.js';
import { CARS, carOf, setFlying, FLY_CEIL, buildCar } from './vehicle.js';
import { buildInterior, roomKind, INSIDE_Y } from './interior.js';
import { setSiren } from './audio.js';

const MPH = 2.237;
const RANGE = 27000 * SCALE;   // game metres on a full battery: about 27 km on the map
// turn arrows, drawn like a maps app
function navArrow(dir, size = 34) {
  const P = { left: 'M15 30V17a5 5 0 0 0-5-5H6m0 0 5-5m-5 5 5 5', right: 'M9 30V17a5 5 0 0 1 5-5h4m0 0-5-5m5 5-5 5', u: 'M8 30V12a6 6 0 0 1 12 0v6m0 0-4-4m4 4 4-4', end: 'M12 3a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7z', straight: 'M12 30V5m0 0-6 6m6-6 6 6' }[dir] || 'M12 30V5m0 0-6 6m6-6 6 6';
  return `<svg viewBox="0 0 24 32" width="${size * 0.75}" height="${size}" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${dir === 'end' ? ' fill="currentColor"' : ''}><path d="${P}"${dir === 'end' ? ' fill="currentColor" stroke="none"' : ''}/>${dir === 'end' ? '<circle cx="12" cy="10" r="2.6" fill="#1a3d8f"/>' : ''}</svg>`;
}
const REMOTE_MPH = 25;             // top speed when you drive your car remotely               // metres on a full battery at normal speed
const WALK = 1.9, RUN = 4.8;      // m/s
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// game metres, shown as real distances (the game's London is SCALE times the real size)
const fmtDist = (g) => { const m = g / SCALE; return m < 950 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(m < 9500 ? 1 : 0)} km`; };
const LS = { get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };

const UI = `
<div id="lifeHud" class="life-hud">
  <div class="lf-where"><b id="lfStreet">…</b><span id="lfArea"></span><div class="lf-batt" id="lfBatt" title="Your car's battery"><i><b id="lfBattBar"></b></i><span id="lfBattTxt"></span></div></div>
  <div class="lf-nav hidden" id="lfNav"><div class="nv-main"><i id="lfArrow">⬆</i><div><b id="lfDist"></b><span id="lfStep"></span><small id="lfEta"></small></div><button id="lfNavX" aria-label="End route">✕</button></div><div class="nv-then hidden" id="nvThen"></div><div class="nv-cam hidden" id="nvCam"></div></div>
  <div class="nv-bar hidden" id="nvBar"><b id="nvMin"></b><span id="nvMeta"></span></div>
  <div class="limit-sign hidden" id="limitSign" aria-label="Speed limit"><b id="limitNum">30</b></div>
  <div class="lf-job hidden" id="lfJob"></div>
  <div class="lf-tow hidden" id="lfTow"><span>🪫 <b>Out of battery.</b> Get towed to the nearest Supercharger?</span><button id="lfTowBtn" class="btn small primary">🚚 Tow me · 5 🪙</button><button id="lfTowX" class="btn small" aria-label="No thanks">✕</button></div>
  <div class="lf-prompt hidden" id="lfPrompt"><span id="lfPromptText"></span><button id="lfPromptBtn" class="btn small primary">Go in</button></div>
  <div class="lf-btns"><button id="lfAuto" class="tbtn small" aria-label="Self-driving" title="Self-driving (P)">🤖</button><button id="lfPhone" class="tbtn small" aria-label="Phone: maps, jobs, home" title="Phone (M)">📱</button><button id="lfDoor" class="tbtn small" aria-label="Get out of the car" title="Get in or out (E)">🚪</button></div>
</div>
<div id="phone" class="modal hidden"><div class="modal-card phone-card ios">
  <div class="ios-frame" id="iosFrame">
    <i class="ios-island" aria-hidden="true"></i>
    <div class="ios-status"><b id="iosTime">9:41</b><span class="ios-sb"><span class="ios-sig" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span id="iosBattPct"></span><span class="ios-batt" aria-hidden="true"><i id="iosBattFill"></i></span></span></div>
    <div class="ios-home" id="iosHome">
      <section class="ios-xl" id="iosWidget" aria-label="Your car and where you are"></section>
      <div class="ios-side"><div class="ios-apps" role="list">
        <button data-app="maps" role="listitem"><i class="ic maps">🧭</i><span>Maps</span></button>
        <button data-app="jobs" role="listitem"><i class="ic jobs">💼</i><span>Jobs</span></button>
        <button data-app="home" role="listitem"><i class="ic home">🏠</i><span>Home</span></button>
        <button data-app="car" role="listitem"><i class="ic car">🚗</i><span>Car</span></button>
        <button data-app="bag" role="listitem"><i class="ic bag">🎒</i><span>Bag</span></button>
        <button data-app="style" role="listitem"><i class="ic style">👕</i><span>Wardrobe</span></button>
        <button data-app="friends" role="listitem" class="ios-friends hidden"><i class="ic pals">👥</i><span>Friends</span></button>
      </div>
      <button class="ios-search" id="iosSearch"><span aria-hidden="true">⌕</span> Search London</button></div>
    </div>
    <div class="ios-app hidden" id="iosApp">
      <header class="ios-nav"><button id="iosBack" aria-label="Back to the home screen">‹ Home</button></header>
      <h2 class="ios-title" id="iosTitle">Maps</h2>
      <div class="ph-batt" id="phBatt"></div>
      <div class="ph-tabs hidden" role="tablist"><button data-tab="maps" class="on">Maps</button><button data-tab="jobs">Jobs</button><button data-tab="home">Home</button><button data-tab="car">Car</button><button data-tab="bag">Bag</button></div>
  <section data-pane="maps">
    <input id="navQ" class="ph-q" placeholder="Search places, addresses, streets or districts" autocomplete="off">
    <div class="ph-chips" id="navChips"></div>
    <div class="ph-map"><canvas id="cityMap" width="720" height="720" aria-label="City map: tap to drop a pin"></canvas><div class="ph-zoom"><button id="mapIn" aria-label="Zoom in">+</button><button id="mapOut" aria-label="Zoom out">−</button></div></div>
    <ol class="ph-list" id="navResults"></ol>
    <label class="ph-voice"><input type="checkbox" id="navVoice"> Spoken directions</label>
  </section>
  <section data-pane="jobs" class="hidden"><div id="jobPane"></div></section>
  <section data-pane="car" class="hidden"><div id="carPane"></div></section>
  <section data-pane="bag" class="hidden"><div id="bagPane"></div></section>
  <section data-pane="home" class="hidden"><div id="homePane"></div></section>
    </div>
    <button class="ios-bar" id="iosBar" aria-label="Home screen"></button>
  </div>
  <button class="close ios-close" data-close="phone" aria-label="Put the phone away">✕</button>
</div></div>
<div id="lfCoach" class="lf-coach hidden" role="status"><small id="lcStep"></small><b id="lcTitle"></b><p id="lcText"></p><div class="lc-acts"><button id="lcSkip" class="btn small">Skip tutorial</button><button id="lcNext" class="btn small primary">Next</button></div></div>
<div id="tubeRide" class="tube-ride hidden"><div class="tr-roundel"><i></i><b id="trName"></b></div><p id="trLine"></p><small>Please mind the gap between the train and the platform.</small></div>
<div id="carCams" class="car-cams hidden" aria-label="Car cameras"><figure data-cam="front"><figcaption>Front</figcaption></figure><figure data-cam="rear"><figcaption>Rear</figcaption></figure><figure data-cam="left"><figcaption>Left</figcaption></figure><figure data-cam="right"><figcaption>Right</figcaption></figure></div>
<div id="rideAsk" class="ride-ask hidden" role="alertdialog" aria-live="assertive"><p id="rideAskText"></p><div><button class="btn primary" id="rideYes">Let them in</button><button class="btn" id="rideNo">No thanks</button></div></div>
<div id="summonCard" class="summon-card hidden" role="dialog" aria-label="Your car is coming">
  <div class="sm-head"><div><b id="smTitle">Your car is on its way</b><span id="smEta">Working out the route…</span></div><button class="close" id="smHide" aria-label="Hide">✕</button></div>
  <div class="sm-cams"><figure><canvas data-cam="front" width="336" height="189"></canvas><figcaption>Front</figcaption></figure><figure><canvas data-cam="rear" width="336" height="189"></canvas><figcaption>Rear</figcaption></figure></div>
  <div class="sm-bar"><i id="smBar"></i></div>
  <div class="sm-acts"><button class="btn" id="smTake">🎮 Take over</button><button class="btn" id="smCancel">Stop the car</button></div>
</div>
<div id="remoteUI" class="remote-ui hidden" aria-label="Remote driving">
  <div class="rm-top"><span class="rm-live">● LIVE</span><b id="rmTitle">Remote driving</b><span id="rmInfo"></span><button class="btn" id="rmExit">Stop driving</button></div>
  <div class="rm-pad" id="rmPad" aria-label="Joystick: push up to drive, down to reverse, left and right to steer"><i id="rmKnob"></i></div>
  <div class="rm-btns"><button class="btn" id="rmCam">📷 Chase</button><button class="btn" id="rmMaps">🗺️ Maps</button><button class="btn" id="rmHorn">📯 Horn</button><button class="btn" id="rmBrake">🛑 Stop</button></div>
  <div class="rm-speed"><b id="rmSpeed">0</b><small>mph</small></div>
</div>
<div id="policeBanner" class="police-banner hidden" role="alert">🚨 Police! Pull over and stop</div><div id="camFlash" class="cam-flash"></div>
<div id="rideChip" class="ride-chip hidden"></div><div id="basketChip" class="basket-chip hidden"></div>
<div id="placeModal" class="modal hidden"><div class="modal-card place-card">
  <button class="close" data-close="placeModal" aria-label="Close">✕</button>
  <div id="placeBody"></div>
</div></div>`;

const CHIPS = [['people', '👥 People'], ['home', '🏠 Home'], ['work', '💼 Work'], ['supercharger', '⚡ Supercharger'], ['tube', '🚇 Tube'], ['cafe', '☕ Café'], ['supermarket', '🛒 Supermarket'], ['food', '🍕 Food'], ['clothes', '👕 Clothes'], ['landmark', '🏛️ Sights'], ['park', '🌳 Parks'], ['fun', '🎬 Fun']];
const LANDMARK_INFO = {
  clock: 'Big Ben rings out over the Houses of Parliament beside the Thames. Its four clock faces show the real time.', abbey: 'Westminster Abbey, where kings and queens have been crowned for nearly a thousand years.',
  wheel: 'The London Eye turns slowly on the South Bank all day long.', spire: 'The Shard: a glass spire 230 metres high. The Roadster can fly round the top.',
  cathedral: 'St Paul\u2019s Cathedral and its great dome, at the top of Ludgate Hill.', gherkin: 'The Gherkin, the curvy glass tower in the City of London.',
  palace: 'Buckingham Palace, with the Victoria Memorial out front and the flag flying above.', trafalgar: 'Trafalgar Square: Nelson\u2019s Column, four bronze lions, fountains and the National Gallery.',
  piccadilly: 'Piccadilly Circus and its giant glowing screens, with Eros on his fountain.', britmus: 'The British Museum, with its columns and the glass roof over the Great Court.',
  museum: 'The Natural History Museum: dinosaurs, gems and a very long queue.', station: 'King\u2019s Cross St Pancras, with its glass train shed and red-brick clock tower.',
  camden: 'Camden Market: stalls, street food and everything you never knew you needed.', stadium: 'The London Stadium in the Olympic Park at Stratford.',
  power: 'Battersea Power Station and its four white chimneys.', bridgeT: 'The Tower of London, and Tower Bridge across the Thames.',
  canary: 'Canary Wharf, with the pyramid-topped tower whose light blinks over Docklands.', observatory: 'The Royal Observatory in Greenwich Park, home of the Prime Meridian.',
};
let SIGHTS = 30; C.ready.then(() => { SIGHTS = C.LANDMARK_PLACES.length; });
const PASSENGERS = ['Amara', 'Oliver', 'Priya', 'George', 'Mei', 'Kwame', 'Sophie', 'Ravi', 'Isla', 'Tom', 'Zara', 'Jack', 'Leila', 'Sam'];

export class Life {
  constructor({ world, $, show, toast, sfx, net, input, me, drive, getCode, coins, openAvatar, onAccount }) {
    Object.assign(this, { world, $, show, toast, sfx, net, input, me, drive, getCode, coins, openAvatar, onAccount });
    document.body.insertAdjacentHTML('beforeend', UI);
    this.on = false; this.onFoot = false; this.walker = { x: 0, y: 0, z: 0, vx: 0, vz: 0, vy: 0, ry: 0, onGround: true };
    this.battery = LS.get('pv-battery', 0.9); this.job = LS.get('pv-job', null); this.moves = LS.get('pv-home-move', 0); this.area = LS.get('pv-home-area', null);
    this.buffs = LS.get('pv-buffs', {}); this.visited = new Set(LS.get('pv-visited', []));
    this.voice = LS.get('pv-nav-voice', true); this.mapZoom = 1;
    this.path = null; this.dest = null; this.shift = null; this.warned = 1;
    this.passengers = new Map(); this.riding = null; this.sentry = []; this.sentrySeen = new Map(); this.sentryNew = 0;
    this.bind();
  }
  get home() { const a = this.area; return a ? C.homeIn(this.getCode() || 'guest', a.district, a.n) : C.homeOf(this.getCode() || 'guest', this.moves); }
  bind() {
    const $ = this.$;
    $('lfPhone').onclick = () => this.openPhone(null);
    // the phone's home screen
    document.querySelectorAll('#iosHome [data-app]').forEach(b => b.onclick = () => {
      const a = b.dataset.app;
      if (a === 'style') { this.show('phone', false); return this.openAvatar?.(); }
      if (a === 'friends') { this.show('phone', false); return globalThis.__liveOpen?.(); }
      this.openPhone(a);
    });
    $('iosBack').onclick = $('iosBar').onclick = () => this.springboard();
    $('iosSearch').onclick = () => { this.openPhone('maps'); setTimeout(() => $('navQ').focus(), 60); };
    $('lfAuto').onclick = () => this.toggleAuto();
    $('lfDoor').onclick = () => this.action(true);
    $('lfPromptBtn').onclick = () => this.near && (this.near.inSpot ? this.useSpot(this.near) : this.near.kind === 'ride' ? this.askRide(this.near) : this.goIn(this.near));
    $('rmExit').onclick = () => this.remoteDrive(false);
    $('rmCam').onclick = () => { const order = ['chase', 'front', 'rear']; this.remote.cam = order[(order.indexOf(this.remote.cam) + 1) % 3]; $('rmCam').textContent = `📷 ${this.remote.cam[0].toUpperCase() + this.remote.cam.slice(1)}`; };
    $('rmHorn').onclick = () => this.sfx.horn?.();
    $('rmMaps').onclick = () => this.openPhone('maps');
    $('rmBrake').onclick = () => { if (this.remote) this.remote.hold = 0.8; };
    // the joystick: drag the knob; up drives, down reverses, sideways steers
    { const pad = $('rmPad'), knob = $('rmKnob'); let id = null;
      const move = (e) => { const r = pad.getBoundingClientRect(), R = r.width / 2; let x = (e.clientX - r.left - R) / R, y = (e.clientY - r.top - R) / R; const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; } if (this.remote) { this.remote.jx = x; this.remote.jy = y; } knob.style.transform = `translate(${x * R * 0.62}px, ${y * R * 0.62}px)`; };
      pad.addEventListener('pointerdown', (e) => { id = e.pointerId; pad.setPointerCapture(id); move(e); e.preventDefault(); });
      pad.addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e); });
      const up = (e) => { if (e.pointerId !== id) return; id = null; if (this.remote) { this.remote.jx = 0; this.remote.jy = 0; } knob.style.transform = ''; };
      pad.addEventListener('pointerup', up); pad.addEventListener('pointercancel', up); }
    $('smHide').onclick = () => this.show('summonCard', false); $('smCancel').onclick = () => this.endSummon(false); $('smTake').onclick = () => this.remoteDrive(true);
    $('rideYes').onclick = () => this.answerRide(true); $('rideNo').onclick = () => this.answerRide(false);
    $('lfNavX').onclick = () => { if (this.auto) this.toggleAuto(false); this.clearRoute(); };
    $('lfTowBtn').onclick = () => this.tow();
    $('lfTowX').onclick = () => { this.towDismissed = true; this.show('lfTow', false); };
    document.querySelectorAll('#phone .ph-tabs button').forEach(b => b.onclick = () => this.tab(b.dataset.tab));
    $('navQ').addEventListener('input', () => this.search($('navQ').value));
    $('navQ').addEventListener('keydown', (e) => e.stopPropagation());
    $('navVoice').checked = this.voice; $('navVoice').onchange = () => { this.voice = $('navVoice').checked; LS.set('pv-nav-voice', this.voice); };
    $('navChips').innerHTML = CHIPS.map(([k, l]) => `<button data-k="${k}">${l}</button>`).join('');
    $('navChips').querySelectorAll('button').forEach(b => b.onclick = () => this.chip(b.dataset.k));
    $('mapIn').onclick = () => { this.mapZoom = Math.min(256, this.mapZoom * 2); this.drawMap(); };
    $('mapOut').onclick = () => { this.mapZoom = Math.max(1, this.mapZoom / 2); this.drawMap(); };
    $('cityMap').addEventListener('click', (e) => this.mapTap(e));
    $('lcNext').onclick = () => this.coachNext(true);
    $('lcSkip').onclick = () => this.coachEnd(true);
    this.net.on('jobState', (m) => this.onJob(m));
    this.net.on('spent', (m) => this.onSpent(m));
  }

  // ---------- start / stop ----------
  start(level) {
    this.level = level; this.on = true; this.onFoot = false; this.parked = null;
    document.body.classList.add('life');
    if (!this.home) { C.ready.then(() => { if (this.on && this.level === level) { this.on = false; this.start(level); } }); return; }   // the place index is still loading
    this.mapR = new MapRender(C.map, null); C.ready.then(g => { this.mapR.gaz = g; }); this.mapR.onLoad = () => { if (!this.$('phone').classList.contains('hidden')) this.drawMap(); };
    const h = this.home; level.setHome(h);
    // start outside your front door, facing along your street
    const k = C.kerbOf(h), c = this.drive.car;
    if (c) { c.x = k.x; c.z = k.z; c.ry = k.ry ?? 0; c.vx = c.vz = 0; this.drive.camYaw = c.ry + Math.PI; c.battery = this.battery; }
    this.applyQuality();
    level.stream(c.x, c.z, 10);
    this.toast(`🏠 You live at ${h.address}, ${h.district}. Press M for maps and jobs, E to get out.`, 5200);
    this.paintDoor();
    this.drawMapBase = null;
    if (!LS.get('pv-tut-done', false)) setTimeout(() => this.coachStart(), 1500);
  }
  // how far the city streams in, and how busy the streets are, follow the graphics setting
  applyQuality() {
    const q = this.q = this.world.qualityKey, L = this.level;
    L.radius = { ultra: 1500, high: 1200, balanced: 950, saver: 700 }[q] || 1000;
    L.pedFrac = q === 'saver' ? 0.4 : q === 'balanced' ? 0.7 : 1;
    L.trafficFrac = q === 'saver' ? 0.45 : q === 'balanced' ? 0.7 : 1;
    this.fogBase = null;
  }
  stop() {
    if (!this.on) return;
    if (this.inside) this.goOut(true);
    if (this.summon) this.endSummon(false); this.show('summonCard', false); if (this.remote) this.remoteDrive(false); this.endPolice(); this.show('limitSign', false);
    if (this.riding) this.endRide(); for (const id of this.passengers.keys()) this.net.send({ t: 'car', k: 'out', to: id }); this.passengers.clear(); this.paintRideChip();
    this.world.extraViews = null; this.camMode = null; this.show('carCams', false); this.show('rideAsk', false);
    this.on = false; this.onFoot = false; this.parked = null; this.shift = null; this.clearRoute(true); if (this.coach) { this.coach = null; this.show('lfCoach', false); }
    document.body.classList.remove('life', 'on-foot');
    this.show('phone', false); this.show('placeModal', false);
    this.me.char.root.scale.setScalar(1);
    LS.set('pv-battery', this.battery);
  }

  // ---------- per physics step ----------
  // car: battery drain and charging. Returns nothing; changes the car in place.
  carStep(c, h) {
    const moved = c.speed * h;
    let use = c.flying ? moved / RANGE * 1.4 * (c.boosting ? 1.6 : 1) + h * 0.00015 + Math.max(0, c.vy) * h / RANGE * 2
      : moved / RANGE * (c.boosting ? 2.4 : 1) * (1 + Math.max(0, c.speed - 30) / 60);
    this.battery = Math.max(0, this.battery - use);
    // Superchargers and your home charger
    const ch = c.speed < 2 && !c.flying ? this.level.chargerAt(c.x, c.z) : null, home = this.home, hk = home ? C.kerbOf(home) : { x: 1e9, z: 1e9 };
    const atHome = Math.hypot(c.x - hk.x, c.z - hk.z) < 9;
    c.charging = false;
    if (c.speed < 1.5 && !c.flying && (ch || atHome) && this.battery < 1) { this.battery = Math.min(1, this.battery + h * (ch ? (ch.super ? 0.055 : 0.028) : 0.02)); c.charging = ch ? (ch.super ? 'super' : 'public') : 'home'; }
    // boost refills by itself, but an empty battery means no boost and a crawl
    if (!c.boosting) c.boost = Math.min(1, c.boost + h * 0.1);
    if (this.battery <= 0) {
      c.boost = 0;
      if (c.flying) {
        if (!this.glideToast) { this.glideToast = true; this.toast('🪫 Battery flat. Gliding down on the reserve', 3000); }
        c.vy = Math.min(c.vy, -6);
        if (c.y <= (c.ground || 0) + 0.05) { setFlying(c, false); this.drive.paintFly(); this.glideToast = false; }
      }
      const sp = Math.hypot(c.vx, c.vz); if (sp > 3.5) { c.vx *= 3.5 / sp; c.vz *= 3.5 / sp; }
    }
    // keep out of the river (bridges are fine)
    if (!c.flying && c.y < 1.5 && C.overWater(c.x, c.z)) {
      if (!this.splashAt || performance.now() - this.splashAt > 1500) { this.splashAt = performance.now(); this.toast('🌊 Splash! Towed back to the bank.', 2200); this.sfx.bump?.(); }
      const back = this.lastDry || { x: c.x, z: c.z }; c.x = back.x; c.z = back.z; c.vx = -c.vx * 0.2; c.vz = -c.vz * 0.2;
    } else if (!c.flying) this.lastDry = { x: c.x - c.vx * 0.15, z: c.z - c.vz * 0.15 };
    c.battery = this.battery;
  }
  // walking: move the avatar, collide with buildings, cars and the river
  walkStep(h, act) {
    if (this.riding) return this.rideStep(h);
    if (this.remote) { const w = this.walker; w.vx = w.vz = 0; w.speed = 0; return; }
    const w = this.walker, inp = this.input, mv = inp.move();
    if (this.sitting) {
      const st = this.sitting;
      if (Math.hypot(mv.x, mv.z) > 0.3 || act.jump) return this.standUp();
      const hip = this.me.char.dims?.legH ?? 0.8;
      Object.assign(w, { x: st.x, z: st.z, y: st.y - (st.lie ? -0.12 : hip), ry: st.ry, vx: 0, vz: 0, vy: 0, speed: 0, onGround: true });
      return;
    }
    const run = (inp.keys?.has('ShiftLeft') || inp.keys?.has('ShiftRight') || Math.hypot(mv.x, mv.z) > 0.92 && (inp.touch?.active || inp.pad) || inp.pad?.rt > 0.5) ? 1 : 0;
    const buff = (this.buffs.run > Date.now() ? 1.25 : 1) * (this.buffs.fit > Date.now() ? 1.15 : 1);
    const sp = (run ? RUN : WALK) * buff;
    const k = Math.min(1, h * 10);
    w.vx += (mv.x * sp - w.vx) * k; w.vz += (mv.z * sp - w.vz) * k;
    if (act.jump && w.onGround) { w.vy = 5.2; w.onGround = false; this.sfx.jump?.(); }
    w.vy -= 18 * h;
    let nx = w.x + w.vx * h, nz = w.z + w.vz * h;
    const ins = this.inside;
    if (!ins) { if (C.overWater(nx, w.z)) nx = w.x; if (C.overWater(nx, nz)) nz = w.z; const lim = C.HALF - 1; nx = Math.max(-lim, Math.min(lim, nx)); nz = Math.max(-lim, Math.min(lim, nz)); }
    // buildings and parked cars: push out of boxes taller than a step
    const r = 0.38;
    const boxes = ins ? ins.boxes : this.level.world.boxes, movers = ins ? [] : this.level.world.movers;
    let floor = ins ? ins.Y : this.slabAt(nx, nz);
    for (const list of [boxes, movers]) for (const b of list) {
      const cs = Math.cos(b.ry || 0), sn = Math.sin(b.ry || 0), lx = (nx - b.x) * cs - (nz - b.z) * sn, lz = (nx - b.x) * sn + (nz - b.z) * cs;
      if (Math.abs(lx) > b.hx + r || Math.abs(lz) > b.hz + r) continue;
      const top = b.top ?? 99;
      if (w.y >= top - 0.35) { if (Math.abs(lx) < b.hx && Math.abs(lz) < b.hz) floor = Math.max(floor, top); continue; }
      const qx = Math.max(-b.hx, Math.min(b.hx, lx)), qz = Math.max(-b.hz, Math.min(b.hz, lz));
      let dx = lx - qx, dz = lz - qz, d = Math.hypot(dx, dz);
      if (d >= r) continue;
      if (d < 1e-4) { if (b.hx - Math.abs(lx) < b.hz - Math.abs(lz)) { dx = Math.sign(lx) || 1; dz = 0; } else { dx = 0; dz = Math.sign(lz) || 1; } d = 0; } else { dx /= d; dz /= d; }
      const pen = r - d, wx = dx * cs + dz * sn, wz = -dx * sn + dz * cs;
      if (b.push && ins) {   // light furniture: it slides away instead of stopping you
        const hw = ins.I.W / 2 - 0.5, hd = ins.I.D / 2 - 0.5;
        b.x = Math.max(ins.ox - hw, Math.min(ins.ox + hw, b.x - wx * pen * 1.05)); b.z = Math.max(ins.oz - hd, Math.min(ins.oz + hd, b.z - wz * pen * 1.05));
        b.push.position.x = b.x - ins.ox; b.push.position.z = b.z - ins.oz; b.push.rotation.y += (Math.random() - 0.5) * 0.02;
        if (!this.scrapeAt || performance.now() - this.scrapeAt > 600) { this.scrapeAt = performance.now(); this.sfx.bump?.(); }
        continue;
      }
      nx += wx * pen; nz += wz * pen;
    }
    w.x = nx; w.z = nz; w.y += w.vy * h;
    if (w.y <= floor) { if (floor - w.y < 0.5) { w.y = floor; w.vy = 0; w.onGround = true; } else { w.y = floor; w.vy = 0; w.onGround = true; } } else if (w.y > floor + 0.05) w.onGround = false;
    const s = Math.hypot(w.vx, w.vz);
    if (s > 0.3) { let d = Math.atan2(w.vx, w.vz) - w.ry; d = ((d % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI; w.ry += d * Math.min(1, h * 12); }
    w.speed = s;
  }
  slabAt() { return 0; }

  // ---------- self-driving: every car drives itself at full speed, stops to charge when it needs to,
  // and the Roadster takes to the sky when flying is the quicker way ----------
  toggleAuto(on = !this.auto) {
    const c = this.drive.car;
    if (on) {
      if (this.onFoot) return this.toast('Get in your car first', 1800);
      if (!this.dest || !this.path) { this.toast('🤖 Pick a destination in Maps, then turn on self-driving', 2800); this.openPhone('maps'); return; }
    }
    this.auto = on;
    this.ap = on ? { final: { ...this.dest }, mode: null, check: 0, stuck: 0, used: [] } : null;
    if (!on && c?.flying && c.y > 1) this.toast('🤖 Self-driving off: you\u2019re flying. Hold X to come down', 2800);
    else this.toast(on ? `🤖 Self-driving to ${this.dest.name}. Steer or brake to take over` : '🤖 Self-driving off', 2600);
    if (on) this.say(`Self-driving engaged. Heading to ${this.dest.name}.`);
    this.paintAuto();
  }
  paintAuto() {
    const b = this.$('lfAuto'), c = this.drive.car;
    b.classList.toggle('on', !!this.auto); b.style.display = !this.onFoot && c ? '' : 'none';
    document.body.classList.toggle('self-driving', !!this.auto);
  }
  autoOff(msg) { this.auto = false; this.ap = null; this.paintAuto(); if (msg) this.toast(msg, 2800); }
  // metres of driving left, and the battery that takes at self-driving speeds (a margin for boost and hills)
  autoNeed(m) { return m * 1.6 / RANGE; }
  autoRemaining(T) {
    const c = this.drive.car, pts = this.path;
    if (this.ap.mode === 'air' || !pts) return this.ap.mode === 'air' ? Math.hypot(T.x - c.x, T.z - c.z) * 1.3 + 600 : Math.hypot(T.x - c.x, T.z - c.z) * 1.05;   // flying: a bit more per metre, plus the climb
    let L = 0; for (let k = Math.max(0, this.pidx || 0); k < pts.length - 1; k++) L += Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]);
    return L;
  }
  // the Supercharger that gets you furthest towards where you're going, that you can still reach,
  // and that isn't one you've just charged at
  autoCharger(final) {
    const c = this.drive.car, air = this.ap.mode === 'air', k = air ? 1.3 : 1.35;
    const reach = this.battery / this.autoNeed(1) / k - 150;
    const here = Math.hypot(final.x - c.x, final.z - c.z), used = this.ap.used;
    const all = C.placesNear(c.x, c.z, 'supercharger', 200, 120);
    let best = null, bs = Infinity;
    for (const ch of all) {
      if (used.includes(ch.id)) continue;
      const d = Math.hypot(ch.x - c.x, ch.z - c.z), left = Math.hypot(final.x - ch.x, final.z - ch.z);
      if (d > reach) continue;
      if (left > here - 300 && left > 400) continue;      // must move you meaningfully closer
      const score = left + d * 0.15;                     // furthest along, without a big detour
      if (score < bs) { bs = score; best = ch; }
    }
    if (best) return best;
    // nothing along the way in range: the nearest one you haven't just used
    return all.filter(ch => !used.includes(ch.id)).sort((a, b) => Math.hypot(a.x - c.x, a.z - c.z) - Math.hypot(b.x - c.x, b.z - c.z))[0] || null;
  }
  // points every 2 m along the route ahead, offset into a lane (positive = left-hand lane)
  autoTrack(pts, bi, bt, len, lane) {
    const out = []; let i = bi, t = bt, s = 0;
    while (s <= len && i < pts.length - 1) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1], L = Math.hypot(bx - ax, bz - az) || 1, dx = (bx - ax) / L, dz = (bz - az) / L;
      const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      out.push({ x: x + dz * lane, z: z - dx * lane, dx, dz, s });
      t += 2 / L; s += 2; if (t >= 1) { i++; t = 0; }
    }
    return out;
  }
  // everything that could be in the way: traffic, other players' cars and people, pedestrians, street furniture and parked cars
  autoObstacles(c, R) {
    const o = [], near = (x, z) => Math.abs(x - c.x) < R && Math.abs(z - c.z) < R;
    for (const v of this.level.traffic) if (v.active && near(v.x, v.z)) o.push({ x: v.x, z: v.z, r: v.kind === 'bus' ? 1.6 : 1.2, len: v.kind === 'bus' ? 5.5 : 2.4, ry: v.ry, vx: Math.sin(v.ry) * v.speed, vz: Math.cos(v.ry) * v.speed, kind: 'car' });
    for (const p of this.players?.() || []) if (near(p.x, p.z)) o.push({ x: p.x, z: p.z, r: p.walking ? 0.5 : 1.2, len: p.walking ? 0.5 : 2.4, ry: 0, vx: 0, vz: 0, kind: p.walking ? 'ped' : 'car' });
    for (const p of this.level.peds?.list || []) if (p.i >= 0 && near(p.x, p.z)) o.push({ x: p.x, z: p.z, r: 0.45, len: 0.45, ry: 0, vx: 0, vz: 0, kind: 'ped' });
    for (const b of this.level.world.boxes) if (b.top != null && b.top > 0.4 && b.top < 6 && Math.max(b.hx, b.hz) < 4 && near(b.x, b.z)) o.push({ x: b.x, z: b.z, box: b, r: Math.min(b.hx, b.hz), kind: 'thing', vx: 0, vz: 0 });
    return o;
  }
  // the first obstacle the car would hit driving this track; its distance along, size and speed along the track
  autoScan(track, obs, half) {
    let best = null;
    for (const ob of obs) {
      for (const p of track) {
        let d;
        if (ob.box) { const b = ob.box, cs = Math.cos(b.ry || 0), sn = Math.sin(b.ry || 0), lx = (p.x - b.x) * cs - (p.z - b.z) * sn, lz = (p.x - b.x) * sn + (p.z - b.z) * cs; d = Math.hypot(Math.max(0, Math.abs(lx) - b.hx), Math.max(0, Math.abs(lz) - b.hz)); }
        else {
          // cars are long: measure to the line through their length
          const fx = Math.sin(ob.ry || 0), fz = Math.cos(ob.ry || 0), u = Math.max(-ob.len, Math.min(ob.len, (p.x - ob.x) * fx + (p.z - ob.z) * fz));
          d = Math.hypot(p.x - (ob.x + fx * u), p.z - (ob.z + fz * u)) - ob.r;
        }
        if (d < half) {
          const v = ob.vx * p.dx + ob.vz * p.dz;          // its speed along our way (negative = coming towards us)
          if (!best || p.s < best.s) best = { s: p.s, r: ob.box ? 0.5 : ob.len * 0.5, v, kind: ob.kind };
          break;
        }
      }
    }
    return best;
  }
  // the tallest building in a corridor ahead, and how far away it starts
  skyline(x, z, dx, dz, len, half = 14) {
    let top = 0, dist = 1e9;
    const test = (b) => {
      if (b.top == null || b.top < 20) return;
      const ox = b.x - x, oz = b.z - z, u = ox * dx + oz * dz, r = Math.max(b.hx, b.hz);
      if (u < -r || u > len + r) return;
      if (Math.abs(ox * dz - oz * dx) > r + half) return;
      if (b.top > top) top = b.top;
      dist = Math.min(dist, Math.max(0, u - r));
    };
    for (const ch of this.level.chunks.values()) if (Math.abs(ch.cx - x) < len + 260 && Math.abs(ch.cz - z) < len + 260) for (const b of ch.boxes) test(b);
    for (const b of this.level.lmBoxes || []) test(b);
    return { top, dist };
  }
  autoCtrl(user, h) {
    const c = this.drive.car, ap = this.ap, spec = carOf(c.type), TOP = spec.top / 3.6;
    if (!this.auto || !ap) return user;
    const BRAKE = { throttle: 0, steer: 0, brake: true, boost: false, up: false, down: false };
    // taking over: steer or brake (on the ground), or climb / dive (in the air)
    if (Math.abs(user.steer) > 0.35 || user.throttle < -0.3 || (!c.flying && user.brake && !user.up) || (c.flying && (user.down || (user.up && !ap.climbing)))) { this.toggleAuto(false); return user; }
    if (this.onFoot && !this.summoning) { this.autoOff(); return user; }
    const steerTo = (x, z) => { let w = Math.atan2(x - c.x, z - c.z) - c.ry; w = ((w % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI; return w; };

    // charging in a bay: wait until there's enough for the rest of the trip, then carry on
    if (ap.phase === 'charge') {
      const k = 1.35;
      const need = Math.min(1, this.autoNeed(Math.hypot(ap.final.x - c.x, ap.final.z - c.z) * k + 700));
      if (this.battery >= 0.995) {                     // always charge to full before leaving a Supercharger
        ap.used.push(ap.toCharger.id); if (ap.used.length > 6) ap.used.shift();
        ap.check = 8;                                    // give it a moment before checking again
        ap.phase = null; ap.toCharger = null; ap.mode = null;
        this.toast(need >= 0.999 ? `🔋 Charged to 100%. ${ap.final.name} is a long way, so I'll stop again on the way` : `🔋 Charged to 100%. Continuing to ${ap.final.name}`, 3400);
        this.say(`Charged. Continuing to ${ap.final.name}.`);
        this.setDest(ap.final);
      }
      return BRAKE;
    }
    // drive into a free charging bay at the Supercharger
    if (ap.phase === 'bay') {
      ap.bayT += h;
      const b = ap.bay, d = Math.hypot(b.x - c.x, b.z - c.z);
      if (d < 1.6 || ap.bayT > 9) {
        if (d >= 1.6) { c.x = b.x; c.z = b.z; c.ry = b.ry + Math.PI; }    // couldn't get round something: park it for you
        c.vx = c.vz = 0; c.speed = 0; ap.phase = 'charge';
        this.toast(`⚡ Parked at ${ap.toCharger.name}. Charging…`, 2800);
        return BRAKE;
      }
      const w = steerTo(b.x, b.z), v = Math.min(4, d * 0.8);
      return { throttle: c.speed < v ? 0.45 : 0, steer: Math.max(-1, Math.min(1, -w * 2.4)), brake: c.speed > v + 1.5, boost: false };
    }

    // where we're going
    if (this.dest) ap.target = { ...this.destPoint(), name: this.dest.name };
    const T = ap.target;
    if (!T) { this.autoOff(); return BRAKE; }
    const straight = Math.hypot(T.x - c.x, T.z - c.z);

    // battery check every couple of seconds: not enough to get there? stop at the nearest Supercharger first
    ap.check -= h;
    if (ap.check <= 0 && this.dest && !ap.toCharger && !ap.noCharge) {
      ap.check = 2;
      const left = this.autoRemaining(T);
      if (this.battery < this.autoNeed(left + 400) && this.battery < 0.4) {   // drive on, then charge on the way
        const ch = this.autoCharger(ap.final);
        if (ch) {
          ap.toCharger = ch; ap.mode = null;
          this.toast(`🔋 Not enough charge to reach ${ap.final.name}. Stopping on the way at ${ch.name}`, 3600);
          this.say(`Battery low. Stopping at ${ch.name} to charge.`);
          this.setDest(ch); return BRAKE;
        }
      }
    }

    // nearly flat in the air: come down now, over the nearest street (not onto a roof)
    if (c.flying && this.battery < 0.04 && !ap.landNow) {
      const r = C.map.snap(c.x, c.z); ap.landNow = { x: r ? r.x : c.x, z: r ? r.z : c.z, name: 'the street below' };
      this.toast('🪫 Battery very low. Landing on the street below', 3000);
    }
    if (ap.landNow) ap.target = ap.landNow;
    // stuck up on a roof (landed there, or the battery ran out): the Roadster takes off again, anything else gets towed
    if (!c.flying && (c.roof || 0) > 2 && c.y >= c.roof - 0.1 && c.speed < 1) {
      if (spec.flies && this.battery > 0.03) ap.mode = 'air';
      else { this.autoOff('🤖 Self-driving off: stuck on a roof. Tow to a Supercharger for 5 coins'); this.show('lfTow', true); return BRAKE; }
    }
    // road or sky? only the Roadster can fly; it flies when the trip is long, the roads go the long way round, or it's stuck
    if (!ap.mode) {
      const road = this.dest && this.path ? this.autoRemaining(T) : straight;
      ap.mode = c.flying || (spec.flies && (straight > 450 || road > straight * 1.5 + 150)) ? 'air' : 'road';   // already up: fly there and land
      if (ap.mode === 'air') this.toast('✈️ Flying there: it\u2019s quicker than the roads', 2400);
    }
    if (ap.mode === 'road' && spec.flies && straight > 60) {
      ap.stuck = c.speed < 1 && !ap.waiting ? ap.stuck + h : 0;
      if (ap.stuck > 4) { ap.mode = 'air'; ap.stuck = 0; this.toast('✈️ Blocked in, so taking off', 2200); }
    }

    // ---- arrived (the route has finished) ----
    if (!this.dest && !(ap.mode === 'air' && c.flying)) {
      if (c.speed > 1.2) return BRAKE;
      if (ap.toCharger) {
        const b = C.chargerBay(ap.toCharger);
        ap.bay = { x: b.x, z: b.z, ry: b.ry + Math.PI }; ap.bayT = 0; ap.phase = 'bay'; return BRAKE;
      }
      this.autoOff(`🤖 Self-driving: arrived at ${ap.final?.name || 'your destination'}`);
      return BRAKE;
    }

    // ---- flying ----
    if (ap.mode === 'air') {
      if (!c.flying) { setFlying(c, true); this.drive.paintFly(); }
      const D = straight, w = steerTo(T.x, T.z);
      const over = D < 10;                                  // right above the spot: come straight down
      // above the destination: stop flying and drop to the street in about a second, easing in at the bottom
      if (over && c.speed < 6 && c.y > 1) {
        if (!ap.drop) { ap.drop = { y0: c.y, t: 0 }; this.toast('🛬 Landing', 1400); }
        const dr = ap.drop; dr.t += h;
        const T1 = Math.min(1.6, 0.6 + dr.y0 / 250), k = Math.min(1, dr.t / T1), e = 1 - Math.pow(1 - k, 3);
        c.y = Math.max(0, dr.y0 * (1 - e)); c.vy = 0; c.vx *= 0.8; c.vz *= 0.8;
        c.x += (T.x - c.x) * Math.min(1, h * 3); c.z += (T.z - c.z) * Math.min(1, h * 3);
        if (k >= 1) { c.y = 0; ap.drop = null; setFlying(c, false); this.drive.paintFly(); c.events?.push('land'); ap.mode = 'road'; }
        return BRAKE;
      }
      // look ahead along the way for towers and spires, and fly high enough to clear them
      ap.scanT = (ap.scanT || 0) - h;
      if (ap.scanT <= 0) { ap.scanT = 0.25; ap.obs = this.skyline(c.x, c.z, (T.x - c.x) / (D || 1), (T.z - c.z) / (D || 1), Math.min(D + 20, 300)); }
      const obs = ap.obs || { top: 0, dist: 1e9 };
      if (c.speed < 1 && !over && c.y > 2) { ap.airStuck = (ap.airStuck || 0) + h; if (ap.airStuck > 1.5) { ap.extra = Math.min(120, (ap.extra || 0) + 40); ap.airStuck = 0; } } else ap.airStuck = 0;
      const ALT = Math.min(FLY_CEIL - 4, Math.max(70, obs.top + 18) + (ap.extra || 0));
      ap.climbing = !over && c.y < ALT - 3;
      const up = ap.climbing, down = over && c.speed < 3.5 || (!over && c.y > ALT + 6);
      // not high enough yet for what's ahead: slow down so you clear it while climbing
      const short = obs.top + 8 - c.y;
      let v = Math.min(TOP * 1.15, Math.sqrt(2 * 6 * Math.max(0, D - 6)));
      if (short > 0) v = Math.min(v, Math.max(1.5, (obs.dist - 12) / (short / 12)));
      const high = short <= 0;
      if (Math.abs(w) > 0.6) v = Math.min(v, 8);
      const boost = false;   // boost in the air burns the battery: self-driving cruises instead
      // touchdown
      if (over && c.y < 0.4 && (c.ground || 0) < 0.2) { setFlying(c, false); this.drive.paintFly(); c.vx = c.vz = 0; ap.mode = 'road'; return BRAKE; }
      return { throttle: c.speed < v ? 1 : c.speed > v + 2 ? -0.6 : 0, steer: Math.max(-1, Math.min(1, -w * 2)), brake: false, boost, up, down };
    }

    // ---- driving: follow the route in the left lane, flat out on straights ----
    const pts = this.path;
    if (!pts) return BRAKE;
    const seg = (i) => Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    let bi = 0, bt = 0, bd = Infinity;
    for (let i = Math.max(0, (this.pidx || 0) - 1); i < Math.min(pts.length - 1, (this.pidx || 0) + 4); i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1], dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((c.x - ax) * dx + (c.z - az) * dz) / L)), d = Math.hypot(ax + dx * t - c.x, az + dz * t - c.z);
      if (d < bd) { bd = d; bi = i; bt = t; }
    }
    const look = 7 + c.speed * 0.45;
    let i = bi, along = seg(bi) * bt + look;
    while (i < pts.length - 2 && along > seg(i)) { along -= seg(i); i++; }
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], L = seg(i) || 1, dx = (bx - ax) / L, dz = (bz - az) / L, f = Math.min(1, along / L);
    // which lane we're in: our own (left), or the other one while passing something stopped
    ap.laneT = ap.laneT ?? C.LANE; ap.lane = ap.lane ?? C.LANE;
    ap.lane += (ap.laneT - ap.lane) * Math.min(1, h * 1.6);
    ap.odo = (ap.odo || 0) + c.speed * h;
    const last = i === pts.length - 2 && f > 0.6, lane = last ? 0 : ap.lane;
    const w = steerTo(ax + (bx - ax) * f + dz * lane, az + (bz - az) * f - dx * lane);
    // the car's own top speed, braking in time for corners and the end of the trip
    const lawful = LS.get('pv-ap-lawful', true);
    let target = lawful ? Math.min(TOP, C.speedLimit(c.x, c.z) / 2.237) : TOP, toTurn = seg(bi) * (1 - bt), turnAhead = false;
    for (let k = bi + 1; k < pts.length - 1; k++) {
      const a1 = [pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]], a2 = [pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]];
      const ang = Math.abs(Math.atan2(a1[0] * a2[1] - a1[1] * a2[0], a1[0] * a2[0] + a1[1] * a2[1]));
      if (ang > 0.4) { target = Math.min(target, Math.sqrt(36 + 2 * 8 * Math.max(0, toTurn - 14))); turnAhead = toTurn < 250; break; }
      toTurn += seg(k); if (toTurn > 400) break;
    }
    let toEnd = seg(bi) * (1 - bt); for (let k = bi + 1; k < pts.length - 1; k++) toEnd += seg(k);
    target = Math.min(target, Math.sqrt(2 * 7 * Math.max(0, toEnd - 8)));
    if (Math.abs(w) > 0.8) target = Math.min(target, 5);
    // ---- obstacles: look along the track we're actually about to drive, not just straight ahead ----
    const Lmax = Math.min(110, 18 + c.speed * c.speed / 10 + c.speed);
    const track = this.autoTrack(pts, bi, bt, Lmax, ap.lane);
    const obs = this.autoObstacles(c, Lmax + 6);
    const hit = this.autoScan(track, obs, 1.15);
    ap.waiting = false;
    if (hit) {
      const room = hit.s - hit.r - 3.5;                      // stop a car's length short of it
      const vLead = Math.max(0, hit.v);
      const safe = room <= 0 ? 0 : Math.min(TOP, vLead + Math.sqrt(2 * 6 * room));
      if (safe < target) { target = safe; ap.waiting = safe < 0.5; }
      if (hit.kind === 'ped' && hit.s < 30) target = Math.min(target, 4 + hit.s * 0.2);
    }
    // traffic lights: stop at the line on red, and on amber if there's room
    if (lawful) {
      const here = C.inJunction(c.x, c.z), hk = here ? here[0] + ',' + here[1] : '';
      for (const p of track) {
        const j = C.inJunction(p.x, p.z); if (!j) continue;
        if (j[0] + ',' + j[1] === hk) continue;
        if (C.lightAt(j[0], j[1])) {
          const st = C.lightState(j[0], j[1], p.dx, p.dz);
          if (st === 'r' || (st === 'a' && p.s > c.speed * 1.3 + 4)) { const room = p.s - 2.5, safe = room <= 0 ? 0 : Math.sqrt(2 * 6 * room); if (safe < target) { target = safe; if (safe < 0.5) ap.waiting = true; } }
        }
        break;
      }
    }
    // people near the edge of the road: ease off
    if (obs.some(o => o.kind === 'ped' && Math.hypot(o.x - c.x, o.z - c.z) < 14 && Math.abs((o.x - c.x) * Math.sin(c.ry) + (o.z - c.z) * Math.cos(c.ry)) > 0)) target = Math.min(target, Math.max(9, target * 0.85));
    // blocked by something that isn't moving: pass it in the other lane when that's clear
    const stuckBehind = hit && hit.v < 0.5 && hit.kind !== 'ped' && hit.s < 26 && c.speed < 3;
    ap.blockT = stuckBehind ? (ap.blockT || 0) + h : 0;
    if (ap.laneT > 0 && ap.blockT > 1.2) {
      const other = this.autoTrack(pts, bi, bt, hit.s + 45, -C.LANE);
      const clear = !this.autoScan(other, obs, 1.2);
      if (clear) { ap.laneT = -C.LANE; ap.passUntil = ap.odo + hit.s + hit.r + 14; ap.blockT = 0; this.toast('🤖 Going round', 1200); }
    }
    if (ap.laneT < 0) {
      target = Math.min(target, 9);                          // pass slowly
      const back = this.autoTrack(pts, bi, bt, 22, C.LANE);
      if (ap.odo > ap.passUntil && !this.autoScan(back, obs, 1.15)) ap.laneT = C.LANE;
      const ahead = this.autoTrack(pts, bi, bt, 30, -C.LANE), onc = this.autoScan(ahead, obs, 1.2);
      if (onc && onc.s < 18) target = 0;                     // something coming the other way: wait
    }
    // wedged against something (a wall, a bollard): back up a little and try again
    if (ap.rev > 0) { ap.rev -= h; return { throttle: -0.8, steer: ap.revSteer, brake: false, boost: false, up: false, down: false }; }
    ap.wedgeT = target > 3 && c.speed < 0.4 && !ap.waiting ? (ap.wedgeT || 0) + h : 0;
    if (ap.wedgeT > 2.2) { ap.wedgeT = 0; ap.rev = 1.1; ap.revSteer = w > 0 ? 1 : -1; }
    const dv = target - c.speed;
    const boost = !turnAhead && toTurn > 150 && toEnd > 200 && Math.abs(w) < 0.08 && dv > 0 && c.speed > 15 && this.battery > 0.15;
    return { throttle: dv > 0 ? 1 : dv < -1.5 ? -1 : 0, steer: Math.max(-1, Math.min(1, -w * 2.4)), brake: dv < -8, boost, up: false, down: false };
  }

  // ---------- get in / out, go in ----------
  action(doorOnly = false) {
    if (!this.on) return;
    const c = this.drive.car;
    if (this.riding) return this.endRide();
    if (this.remote) this.remoteDrive(false);
    if (!doorOnly && this.onFoot && this.near) return this.near.inSpot ? this.useSpot(this.near) : this.near.kind === 'ride' ? this.askRide(this.near) : this.goIn(this.near);
    if (this.onFoot) {
      this.sentryReport();
      if (this.inside) this.goOut(true);
      const p = this.parked; if (!p) return;
      // too far to walk back? your car pulls up on the street beside you
      if (this.summon) { this.show('summonCard', true); return this.toast(`🚗 Your car is on its way: ${this.$('smEta').textContent}`, 2200); }
      if (Math.hypot(this.walker.x - p.x, this.walker.z - p.z) > 16) return this.startSummon();
      this.onFoot = false; this.parked = null; this.level.extra = []; this.level.boxesAt = null;
      c.x = p.x; c.z = p.z; c.ry = p.ry; c.vx = c.vz = 0; c.y = 0;
      this.drive.camYaw = this.input.yaw;
      document.body.classList.remove('on-foot'); this.paintDoor(); this.sfx.click?.();
      if (this.dest) this.reroute();
      return;
    }
    if (this.auto) this.autoOff();
    if (c.speed > 3 || c.flying || c.y > 0.6) { this.toast('Stop the car first', 1500); return; }
    for (const id of this.passengers.keys()) this.net.send({ t: 'car', k: 'out', to: id });
    this.passengers.clear(); this.paintRideChip(); this.sentryArm();
    // step out on the kerb side (left in London)
    this.parked = { x: c.x, z: c.z, ry: c.ry, type: c.type };
    const lx = Math.cos(c.ry), lz = -Math.sin(c.ry);   // the car's left
    // step out towards the nearest pavement (left side first: London kerbs)
    let ox = c.x + lx * 1.9, oz = c.z + lz * 1.9;
    found: for (const s of [1, -1]) for (let d = 1.9; d <= 7.5; d += 0.4) { const px = c.x + s * lx * d, pz = c.z + s * lz * d; if (this.slabAt(px, pz) > 0 && !this.level.world.boxes.some(b => Math.abs(px - b.x) < b.hx + 0.4 && Math.abs(pz - b.z) < b.hz + 0.4)) { ox = px; oz = pz; break found; } }
    if (C.overWater(ox, oz)) { ox = c.x - lx * 1.9; oz = c.z - lz * 1.9; }
    Object.assign(this.walker, { x: ox, y: this.slabAt(ox, oz), z: oz, vx: 0, vz: 0, vy: 0, ry: c.ry, onGround: true, speed: 0 });
    this.onFoot = true; c.vx = c.vz = 0;
    this.level.extra = [{ x: c.x, z: c.z, hx: 1, hz: 2.4, ry: c.ry, top: 1.7 }]; this.level.boxesAt = null;
    this.input.yaw = this.drive.camYaw; this.input.pitch = 0.3;
    document.body.classList.add('on-foot'); this.paintDoor(); this.sfx.click?.();
    if (this.dest) this.reroute();
  }
  paintDoor() {
    const b = this.$('lfDoor'); b.textContent = this.onFoot ? '🚗' : '🚪'; b.setAttribute('aria-label', this.onFoot ? 'Get in your car' : 'Get out of the car');
    if (this.onFoot) { const j = this.$('btnJump'); if (j) j.textContent = 'Jump'; } else this.drive.paintFly();
    this.paintAuto();
  }
  pos() { return this.onFoot && !this.remote ? { x: this.walker.x, z: this.walker.z } : { x: this.drive.car.x, z: this.drive.car.z }; }

  // ---------- per frame ----------
  frame(dt) {
    this.camsTick();
    if (!this.on) return;
    this.lawTick(dt);
    if (this.world.qualityKey !== this.q) this.applyQuality();
    // high in the sky: see further (thinner haze, more of the city loaded)
    { const f = this.world.scene.fog, cy = this.onFoot || !this.drive.car ? 0 : Math.max(0, this.drive.car.y || 0);
      if (!this.fogBase || this.fogBase.q !== this.q) this.fogBase = { q: this.q, near: f.near, far: f.far, r: this.level.radius };
      const up = Math.min(1, cy / 220);
      f.near = this.fogBase.near + up * 600; f.far = this.fogBase.far + up * 2600;
      const cam = this.world.camera, want = Math.max(3000, f.far + 200); if (Math.abs(cam.far - want) > 60) { cam.far = want; cam.updateProjectionMatrix(); }
      this.level.radius = this.fogBase.r + up * 1600; }
    if (this.drive.car && this.lastType !== this.drive.car.type) { this.lastType = this.drive.car.type; if (this.ap) this.ap.mode = null; this.paintAuto(); }
    const c = this.drive.car, P = this.remote ? { x: c.x, z: c.z } : this.pos();
    this.level.player.x = P.x; this.level.player.z = P.z; this.level.player.speed = this.onFoot ? this.walker.speed || 0 : c.speed; this.level.player.car = !this.onFoot;
    this.level.focus2 = this.remote ? { x: this.walker.x, z: this.walker.z } : this.summon ? { x: c.x, z: c.z } : this.camView && this.parked ? this.parked : null;
    if (this.remote) this.remoteTick();
    this.level.stream(P.x, P.z, this.level.focus2 ? 2 : 1);
    if (this.inside) { const I = this.inside; I.I.update(dt, { x: this.walker.x - I.ox, z: this.walker.z - I.oz }); for (const s of I.I.spots) if (s.wprop) { s.x = s.wprop.x - I.ox; s.z = s.wprop.z - I.oz; } }
    this.t = (this.t || 0) + dt;
    if (this.t > 0.25) { this.t = 0; this.slow(P); }
    this.guide(P);
    this.stepDog(dt);
    this.coachTick();
    // HUD
    const pct = Math.round(this.battery * 100);
    this.$('chargeTag').textContent = c.flying ? `✈️ ${Math.round(c.y)} m up · 🔋 ${pct}%` : c.charging ? `⚡ ${c.charging === 'super' ? 'Supercharging' : c.charging === 'public' ? 'Charging' : 'Charging at home'} · ${pct}%` : `🔋 ${pct}% · ${fmtDist(this.battery * RANGE)}`;
    this.$('boostFill').style.transform = `scaleX(${this.battery.toFixed(3)})`;
    this.$('speedo').classList.toggle('low-batt', this.battery < 0.15);
    // the battery chip: always on screen, in the car or on foot, on every device
    this.$('lfBattBar').style.width = `${Math.max(2, pct)}%`;
    // the same battery, big, in the speedometer (phones show it there)
    const sb = this.$('spBattBar'); if (sb) { sb.style.width = `${Math.max(2, pct)}%`; sb.className = pct < 20 ? 'low' : pct < 40 ? 'mid' : ''; this.$('spBattTxt').innerHTML = c.charging ? `<b>⚡ ${pct}%</b> charging` : `<b>${pct}%</b> ${fmtDist(this.battery * RANGE)}`; }
    this.$('lfBattTxt').textContent = c.charging ? `⚡ ${pct}% · charging` : `${pct}% · ${fmtDist(this.battery * RANGE)}${this.onFoot ? ' (car)' : ''}`;
    const bt = this.$('lfBatt'); bt.classList.toggle('low', this.battery < 0.2); bt.classList.toggle('crit', this.battery < 0.08); bt.classList.toggle('chg', !!c.charging);
    this.$('speedo').classList.toggle('charging', !!c.charging);
    if (!this.onFoot && this.battery < this.warned - 0.05 && [0.2, 0.1, 0.05].some(v => this.battery < v && this.warned >= v)) {
      this.warned = this.battery;
      this.toast(this.battery < 0.06 ? '🪫 Battery almost empty! Tap ⚡ in Maps to find a Supercharger' : `🔋 Battery at ${pct}%. Find a Supercharger soon`, 3600);
      if (this.battery < 0.12 && !this.dest) this.chip('supercharger', true);
    }
    if (this.battery > this.warned + 0.1) this.warned = Math.min(1, this.battery);
    const flat = this.battery <= 0.005 && !c.charging;
    if (!flat) this.towDismissed = false;
    this.show('lfTow', flat && !this.towDismissed);
    if (Math.random() < dt * 0.2) LS.set('pv-battery', this.battery);
  }
  // floating signs over the shops, cafés, pubs and stations near you, and a door marker on the nearest building
  // you can walk into, so places are easy to find (4x a second)
  signs(P) {
    const scene = this.world.scene;
    if (!this.signPool) {
      this.signPool = []; this.signTex = new Map();
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.25, 32), new THREE.MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: 0.85, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2; ring.visible = false; scene.add(ring); this.doorRing = ring;
    }
    const tex = (pl) => {
      const key = pl.icon + pl.name; let t = this.signTex.get(key); if (t) return t;
      const c = document.createElement('canvas'); c.width = 512; c.height = 128; const g = c.getContext('2d');
      g.font = '600 46px system-ui, sans-serif'; const name = pl.name.length > 22 ? pl.name.slice(0, 21) + '…' : pl.name;
      const w = Math.min(500, 120 + g.measureText(name).width);
      g.fillStyle = 'rgba(12,16,30,.86)'; g.beginPath(); g.roundRect((512 - w) / 2, 14, w, 92, 46); g.fill();
      g.font = '54px system-ui, sans-serif'; g.textBaseline = 'middle'; g.fillText(pl.icon || '📍', (512 - w) / 2 + 22, 62);
      g.font = '600 46px system-ui, sans-serif'; g.fillStyle = '#fff'; g.fillText(name, (512 - w) / 2 + 92, 63);
      t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
      if (this.signTex.size > 120) { for (const v of this.signTex.values()) v.dispose(); this.signTex.clear(); }
      this.signTex.set(key, t); return t;
    };
    const hide = this.inside || this.remote || (!this.onFoot && (this.drive.car.y || 0) > 6);
    const list = hide ? [] : C.placesNear(P.x, P.z, null, 14, 1).filter(p => p.dist < (this.onFoot ? 110 : 170) && p.kind !== 'charger' && p.name);
    while (this.signPool.length < list.length) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, depthTest: true }));
      sp.center.set(0.5, 0); sp.renderOrder = 5; scene.add(sp); this.signPool.push(sp);
    }
    this.signPool.forEach((sp, i) => {
      const pl = list[i]; sp.visible = !!pl; if (!pl) return;
      const m = sp.material, t = tex(pl); if (m.map !== t) { m.map = t; m.needsUpdate = true; }
      const k = pl.dist < 25 ? 1 : 1 + (pl.dist - 25) / 60;            // a little bigger further away so the name stays readable
      const f = this.front(pl);
      sp.scale.set(4.6 * k, 1.15 * k, 1); sp.position.set(f.x, 2.9 + (i % 3) * 0.15, f.z);
      m.opacity = Math.min(1, 1.6 - pl.dist / 120);
    });
    // the door of the building you'd walk into
    const bd = this.onFoot && !hide ? C.buildingDoorNear(P.x, P.z, 14) : null;
    const target = this.near && this.near.x != null ? this.near : bd;
    this.doorRing.visible = !!target && !hide;
    if (target) { const f = target.kind === 'building' || target.kind === 'home' ? target : this.front(target); this.doorRing.position.set(f.x, 0.12, f.z); }
  }
  // a point on the pavement just outside a place's front door (map points sit inside the building)
  front(pl) {
    if (pl.side == null || !C.kerbOf) return pl;
    const k = C.kerbOf(pl), dx = k.x - pl.x, dz = k.z - pl.z, d = Math.hypot(dx, dz) || 1;
    const out = Math.max(0, d - 2.2);              // 2.2 m back from the kerb, on the pavement
    return { x: pl.x + dx / d * out, z: pl.z + dz / d * out };
  }
  // 4x a second: where am I, what's near, job stops
  slow(P) {
    this.sentryTick();
    try { this.signs(P); } catch (e) { if (!this.signErr) { this.signErr = 1; console.warn('signs', e); } }
    if (this.summon) this.paintSummon();
    const L = C.locate(P.x, P.z);
    this.$('lfStreet').textContent = L.park || (L.ref && !L.street.startsWith(L.ref) ? `${L.street} · ${L.ref}` : L.street); this.$('lfArea').textContent = L.district;
    // things you can go into
    if (this.inside) {
      const I = this.inside, lx = P.x - I.ox, lz = P.z - I.oz;
      let best = null; for (const s of I.I.spots) { const d = Math.hypot(s.x - lx, s.z - lz); if (d < s.r && (!best || d < best.d)) best = { ...s, d }; }
      this.$('lfStreet').textContent = `Inside ${I.p.name}`;
      if (this.sitting) best = { act: 'stand', icon: '🧍', label: this.sitting.lie ? 'Get up' : 'Stand up', d: 0 };
      // office work: sit at a free desk on a floor of your company's building
      const sh = this.shift, cur = sh?.stops[sh.i];
      if (cur?.kind === 'task' && cur.office === I.p.id) {
        if (I.I.kind === 'officefloor' && this.sitting) best = { act: 'work', icon: cur.icon, label: cur.label, d: 0, task: cur.task };
        else if (!best && (!this.workHint || performance.now() - this.workHint > 9000)) { this.workHint = performance.now(); this.toast(I.I.kind === 'officefloor' ? '💼 Sit at a free desk to start work' : '💼 Take the lift up to your desk', 2600); }
      }
      if (best?.act === 'pay') { const n = this.basket?.length || 0; best = { ...best, label: n ? `Pay for ${n} ${n === 1 ? 'thing' : 'things'} (${this.basket.reduce((a, b) => a + b.price, 0)} 🪙)` : 'Pay at the till (your basket is empty)' }; }
      for (const st of I.I.staff) if (!st.said && Math.hypot(st.x - lx, st.z - lz) < 4.5) { st.said = true; const G2 = { cafe: 'Hiya! What can I get you?', food: 'Hello! Eat in or take away?', pub: 'Evening! What are you having?', supermarket: 'Morning! Need a hand finding anything?', clothes: 'Hi there, shout if you want a different size', cardealer: 'Welcome in! Fancy a test drive?', corporate: `Good morning, welcome to ${I.p.company || 'the office'}. Who are you here to see?`, flats: 'Morning! Visiting someone?', arcade: 'Prizes at the counter when you\u2019re done!', cinema: 'Tickets and snacks here!', jobcentre: 'Looking for work? Take a seat', office: 'Here for a shift?', books: 'Let me know if you\u2019re after anything in particular' }; this.toast(`💬 "${G2[I.I.kind] || 'Hello! Let me know if you need anything'}"`, 2600); }
      this.near = best ? { inSpot: true, ...best, name: best.label } : null;
      this.show('lfPrompt', !!best);
      if (best) { this.$('lfPromptText').textContent = `${best.icon} ${best.label}`; this.$('lfPromptBtn').textContent = { exit: 'Go out', work: 'Work', sit: 'Sit', stand: 'Stand', pick: 'Pick up', fridge: 'Open', pay: 'Pay', lights: 'Switch', tv: 'Switch', arcade: 'Play', brew: 'Make', avatar: 'Try on', cook: 'Cook', rest: 'Lie down' }[best.act] || 'Go'; }
      return;
    }
    if (this.remote) { this.near = null; this.show('lfPrompt', false); return; }
    if (this.riding) { this.near = null; this.show('lfPrompt', true); this.$('lfPromptText').textContent = `🚗 Riding with ${this.riding.name}`; this.$('lfPromptBtn').textContent = 'Get out'; return; }
    const R = this.onFoot ? 7 : 10, c = this.drive.car;
    let near = null;
    if (this.onFoot) {
      let best = null; for (const q of this.players?.() || []) { if (q.bot || q.walking || q.riding) continue; const d = Math.hypot(q.x - P.x, q.z - P.z); if (d < 4.5 && (!best || d < best.d)) best = { ...q, d }; }
      if (best) var rideNear = { kind: 'ride', id: best.owner || best.id, who: best.name, name: `${best.name}'s car`, label: best.friend ? 'Friend' : '', icon: '🚗', friend: best.friend, d: best.d };
    }
    if (this.onFoot || c.speed < 2.5) {
      const cands = C.placesNear(P.x, P.z, null, 6, 1);
      const h = this.home; cands.push({ ...h, kind: 'home', icon: '🏠', name: 'Your home', label: h.address, dist: Math.hypot(h.x - P.x, h.z - P.z) });
      for (const t of C.TUBE_PLACES) if (Math.abs(t.x - P.x) < 12 && Math.abs(t.z - P.z) < 12) cands.push(t);
      if (this.onFoot) {
        const bd = C.buildingDoorNear(P.x, P.z, 6); if (bd) cands.push(bd);
        // a friend's front door (anyone in your session whose home this is)
        const hd = C.houseDoorNear(P.x, P.z, 3.5);
        if (hd && hd.id !== h.id) { const who = (this.players?.() || []).find(q => q.home === hd.id && !q.detached); if (who) cands.push({ ...hd, kind: 'friendhome', owner: who.id, who: who.name, friend: who.friend, icon: '🏡', name: `${who.name}'s house`, label: hd.address }); }
      }
      for (const p of cands) { const d = Math.min(Math.hypot(p.x - P.x, p.z - P.z), p.side != null ? Math.hypot(C.kerbOf(p).x - P.x, C.kerbOf(p).z - P.z) : 1e9); if (d < R && (!near || d < near.d)) near = { ...p, d }; }
      if (near?.kind === 'charger') near = null;     // you charge by parking, not by going in
    }
    if (rideNear && (!near || rideNear.d < 3.6)) near = rideNear;   // a car right next to you wins over the shop behind it
    this.near = near;
    this.show('lfPrompt', !!near);
    if (near) { this.$('lfPromptText').textContent = `${near.icon} ${near.name}${near.label && near.kind !== 'home' ? ` · ${near.label}` : ''}`; this.$('lfPromptBtn').textContent = near.kind === 'home' ? 'Go home' : near.kind === 'tube' ? 'Take the Tube' : near.kind === 'ride' ? 'Get in' : near.kind === 'friendhome' ? 'Knock' : 'Go in'; }
    // job progress
    const s = this.shift;
    if (s && s.stops[s.i]) {
      const st = s.stops[s.i], d = Math.min(Math.hypot(st.x - P.x, st.z - P.z), Math.hypot(st.kx - P.x, st.kz - P.z));
      const foot = C.JOBS[this.shift.job]?.foot, ok = foot ? this.onFoot : (this.onFoot || c.speed < 2.5);
      if (d < 12 && ok && (!this.arriveAt || performance.now() - this.arriveAt > 1200)) { this.arriveAt = performance.now(); this.net.send({ t: 'job', a: 'arrive' }); }
      else if (d < 12 && !ok && foot && (!this.hint || performance.now() - this.hint > 6000)) { this.hint = performance.now(); this.toast(`${C.JOBS[this.shift.job].icon} This job is on foot: get out (E) and walk to the door`, 2600); }
    }
    this.paintJob(P);
    // first visit to a sight
    for (const L2 of C.LANDMARK_PLACES) if (L2.cat === 'landmark' && !this.visited.has(L2.lm) && Math.hypot(L2.x - P.x, L2.z - P.z) < 40) { this.visited.add(L2.lm); LS.set('pv-visited', [...this.visited]); this.toast(`📸 You visited ${L2.name} (${this.visited.size} of ${SIGHTS} sights)`, 3200); }
  }

  // ---------- places ----------
  enter(p) {
    if (p.kind === 'tube') return this.station(p);
    const $ = this.$, body = $('placeBody');
    let html = `<div class="pl-head"><span class="pl-ico">${p.icon}</span><div><h2>${esc(p.name)}</h2><p>${esc(p.kind === 'home' ? `${p.address}, ${p.district}` : `${p.label || ''}${p.address ? ' · ' + p.address : ''}${p.district ? ', ' + p.district : ''}`)}</p></div></div>`;
    const items = C.SHOP_ITEMS[p.cat];
    if (p.kind === 'home') {
      html += `<p class="hint">Home sweet home. Park outside to charge your car from your own charger.</p>
        <div class="pl-acts"><button class="btn primary" data-a="rest">😴 Have a rest</button><button class="btn" data-a="share">📤 Share my address</button><button class="btn" data-a="move">🚚 Move house</button></div>`;
    } else if (p.cat === 'clothes') html += `<p class="hint">Racks of jackets, trainers and hats. Everything here goes on your avatar.</p><div class="pl-acts"><button class="btn primary" data-a="avatar">👕 Browse the clothes</button></div>`;
    else if (p.cat === 'cardealer') html += `<p class="hint">Pick a car and drive it away. Test drives are free.</p><div class="pl-cars">${CARS.map((k, i) => `<button class="btn${i === this.drive.type ? ' primary' : ''}" data-car="${i}"><b>${esc(k.name)}</b><small>${Math.round(k.top / 1.609)} mph${k.flies ? ' · flies' : ''}</small></button>`).join('')}</div>`;
    else if (p.cat === 'jobcentre') html += `<p class="hint">Find work in the city. Every shift pays coins.</p>${this.jobsHTML()}`;
    else if (p.kind === 'landmark' && ['depot', 'taxi', 'post', 'bus'].includes(p.cat)) html += this.shiftHTML(Object.values(C.JOBS).find(j => j.where === p.cat), true);
    else if (p.kind === 'landmark') html += `<p class="hint">${esc(LANDMARK_INFO[p.lm] || 'One of the sights of the city.')}</p><div class="pl-acts"><button class="btn primary" data-a="photo">📸 Take a photo</button></div>`;
    const shopJob = Object.values(C.JOBS).find(j => j.shop && j.shop === p.cat) || (p.cat === 'landmark' && this.job === 'tour' ? C.JOBS.tour : null);
    if (shopJob && (this.job === shopJob.id || p.kind === 'shop')) html += this.shiftHTML(shopJob, false);
    if (items) html += `<div class="pl-items">${items.map(([id, name, price, fx]) => `<button class="pl-item" data-buy="${id}"><span>${esc(name)}${fx === 'run' ? '<small>Run faster for 3 min</small>' : fx === 'fit' ? '<small>Run faster for 10 min</small>' : ''}</span><b>${price} 🪙</b></button>`).join('')}</div><p class="pl-wallet">You have ${this.coins()} 🪙</p>`;
    if (p.cat === 'arcade' || p.cat === 'cinema') html += `<p class="hint">Fancy a party game? It takes you out of the city and into a Party Show.</p><div class="pl-acts"><button class="btn" data-a="party">🏆 Play the Party Show</button></div>`;
    body.innerHTML = html; this.place = p;
    body.querySelectorAll('[data-buy]').forEach(b => b.onclick = () => this.net.send({ t: 'spend', cat: p.cat, item: b.dataset.buy }));
    body.querySelectorAll('[data-car]').forEach(b => b.onclick = () => { this.drive.setType(+b.dataset.car); this.toast(`🚗 You're driving the ${CARS[+b.dataset.car].name} now`, 2200); this.enter(p); });
    body.querySelectorAll('[data-apply]').forEach(b => b.onclick = () => { this.apply(b.dataset.apply); this.enter(p); });
    body.querySelectorAll('[data-a]').forEach(b => b.onclick = () => this.placeAction(b.dataset.a, p));
    this.show('placeModal', true); this.sfx.click?.();
  }
  // ---------- the Underground ----------
  station(p) {
    if (!this.onFoot) this.action(true);
    const here = C.TUBE_BY_ID[p.tube], chip = (l) => `<i class="tl" style="--c:${C.TUBE_LINES[l].color}">${C.TUBE_LINES[l].name}</i>`;
    const trips = C.TUBE.filter(s => s.id !== here.id).map(s => ({ s, t: C.tubeTrip(here.id, s.id) })).filter(x => x.t).sort((a, b) => a.s.name.localeCompare(b.s.name));
    this.$('placeBody').innerHTML = `<div class="pl-head"><span class="pl-ico tube-ico"><i></i></span><div><h2>${esc(here.name)}</h2><p>${here.lines.map(chip).join(' ')}</p></div></div>
      <input class="ph-q" id="tubeQ" placeholder="Where to?" autocomplete="off">
      <ol class="tube-list" id="tubeList">${trips.map(({ s, t }) => `<li><button data-to="${s.id}"><b>${esc(s.name)}</b><span>${t.lines.map(chip).join(' ')}</span><em>${t.stops} stop${t.stops === 1 ? '' : 's'}${t.lines.length > 1 ? ` · ${t.lines.length - 1} change${t.lines.length > 2 ? 's' : ''}` : ''}</em></button></li>`).join('')}</ol>
      <p class="hint">Your car stays parked here. Tap 🚗 when you come out and it will drive itself to you.</p>`;
    const q = this.$('tubeQ'); q.addEventListener('keydown', (e) => e.stopPropagation());
    q.addEventListener('input', () => { const v = q.value.toLowerCase(); this.$('tubeList').querySelectorAll('li').forEach(li => { li.style.display = li.textContent.toLowerCase().includes(v) ? '' : 'none'; }); });
    this.$('placeBody').querySelectorAll('[data-to]').forEach(b => b.onclick = () => this.ride(here, C.TUBE_BY_ID[b.dataset.to]));
    this.place = p; this.show('placeModal', true); this.sfx.click?.();
  }
  ride(from, to) {
    const t = C.tubeTrip(from.id, to.id); if (!t) return;
    this.show('placeModal', false);
    const el = this.$('tubeRide'), line = C.TUBE_LINES[t.lines[0]];
    el.style.setProperty('--c', line.color); this.$('trName').textContent = to.name;
    this.$('trLine').textContent = t.lines.length > 1 ? `${line.name} line, then ${t.lines.slice(1).map(l => C.TUBE_LINES[l].name).join(' and ')} · ${t.stops} stops` : `${line.name} line · ${t.stops} stop${t.stops === 1 ? '' : 's'}`;
    this.show('tubeRide', true); this.riding = true;
    this.say(`This is a ${line.name} line train to ${to.name}. Mind the gap.`);
    const ms = Math.min(6500, 1600 + t.stops * 650);
    setTimeout(() => {
      const w = this.walker, out = this.pavementBy(to.x, to.z); w.x = out.x; w.z = out.z; w.y = 0; w.vx = w.vz = w.vy = 0; w.ry = out.ry;
      this.level.boxesAt = null; this.level.stream(w.x, w.z, 9);
      this.input.yaw = Math.PI;
      setTimeout(() => { this.show('tubeRide', false); this.riding = false; this.say(`${to.name}. Please take all your belongings with you.`); this.toast(`🚇 ${to.name}`, 2200); if (this.dest) this.reroute(); }, 500);
    }, ms);
  }
  // bring the car to the nearest street lane beside you
  // a spot on the pavement beside the nearest street (for coming out of stations and buildings)
  pavementBy(x, z) {
    const r = C.map.snap(x, z); if (!r) return { x, z, ry: 0 };
    const dx = x - r.x, dz = z - r.z, d = Math.hypot(dx, dz) || 1, out = r.w / 2 + 1.4;
    return { x: r.x + dx / d * out, z: r.z + dz / d * out, ry: Math.atan2(-dx, -dz) };
  }
  fetched(quiet) {
    const w = this.walker, k = C.kerbOf({ x: w.x, z: w.z }), p = { x: k.x, z: k.z, ry: k.ry ?? 0 };
    const c = this.drive.car; c.x = p.x; c.z = p.z; c.ry = p.ry; c.vx = c.vz = 0; c.y = 0;
    this.parked = { x: p.x, z: p.z, ry: p.ry, type: c.type }; this.level.extra = [{ x: p.x, z: p.z, hx: 1, hz: 2.4, ry: p.ry, top: 1.7 }]; this.level.boxesAt = null;
    this.toast(quiet ? '🚗 Your car pulled up beside you' : '🚗 Your car is waiting on the street next to you', 2400);
  }
  placeAction(a, p) {
    if (a === 'avatar') { this.show('placeModal', false); this.openAvatar(); }
    else if (a === 'photo') { this.toast(`📸 Lovely shot of ${p.name}`, 2200); this.sfx.win?.(); }
    else if (a === 'rest') { this.buffs.fit = Date.now() + 5 * 60e3; LS.set('pv-buffs', this.buffs); this.toast('😴 You feel rested. You run faster for 5 minutes', 2600); this.show('placeModal', false); }
    else if (a === 'share') { const h = this.home, t = `My ${globalThis.LL ? 'Live London' : 'PARTYVERSE'} address is ${h.address}, ${h.district}. Come round!`; navigator.clipboard?.writeText(t).then(() => this.toast('Address copied', 1800), () => this.toast(t, 4000)); }
    else if (a === 'move') this.moveHouse();
    else if (a === 'startShift') { this.net.send({ t: 'job', a: 'start', job: this.job }); this.show('placeModal', false); }
    else if (a === 'quit') { this.net.send({ t: 'job', a: 'quit' }); this.show('placeModal', false); }
    else if (a === 'party') { this.show('placeModal', false); this.onAccount?.({ party: true }); }
  }
  // moving house: choose the area, then you get a house there
  moveHouse() {
    const cur = this.home.district, KIND = { houses: 'Quiet streets of terraced houses', mixed: 'Houses, flats and offices', shops: 'Busy streets with shops', towers: 'Right in the city' };
    const body = this.$('placeBody');
    body.innerHTML = `<div class="pl-head"><span class="pl-ico">🚚</span><div><h2>Where do you want to live?</h2><p>You live in ${esc(cur)} now. Pick an area and we'll find you a house there.</p></div></div>
      <div class="areas">${C.HOME_AREAS.map(a => `<button class="area${a.name === cur ? ' cur' : ''}" data-area="${esc(a.name)}"><b>${esc(a.name)}</b><small>${a.name === cur ? 'You live here' : KIND[a.kind] || ''}</small></button>`).join('')}</div>
      <div class="pl-acts"><button class="btn" data-area="*">🎲 Surprise me</button></div>`;
    body.querySelectorAll('[data-area]').forEach(b => b.onclick = () => this.moveTo(b.dataset.area === '*' ? C.HOME_AREAS[Math.floor(Math.random() * C.HOME_AREAS.length)].name : b.dataset.area));
    this.show('phone', false); this.show('placeModal', true);
  }
  moveTo(district) {
    // a different house each time you pick the same area
    const counts = LS.get('pv-home-n', {}), n = counts[district] = (counts[district] ?? -1) + 1; LS.set('pv-home-n', counts);
    this.area = { district, n }; LS.set('pv-home-area', this.area);
    const h = this.home; this.level.setHome(h);
    this.show('placeModal', false); this.sfx.win?.();
    this.toast(`🚚 Welcome to ${h.district}! Your new address is ${h.address}`, 4200);
    this.setDest({ ...h, icon: '🏠', name: 'Your new home' });
  }
  // the tow truck: pay 5 coins (checked by the server), then you're dropped in a Supercharger bay
  tow() {
    if (this.towing) return;
    this.towing = true; setTimeout(() => { this.towing = false; }, 3000);
    this.net.send({ t: 'spend', cat: 'service', item: 'tow' });
  }
  towed() {
    const P = this.pos(), ch = C.placesNear(P.x, P.z, 'supercharger', 1, 60)[0];
    if (!ch) return this.toast('No Supercharger found nearby', 2400);
    if (this.onFoot) { this.onFoot = false; this.parked = null; this.level.extra = []; document.body.classList.remove('on-foot'); this.paintDoor(); }
    const st = C.chargerBay(ch), c = this.drive.car;
    c.x = st.x; c.z = st.z; c.y = 0; c.vx = c.vz = c.vy = 0; c.speed = 0; c.flying = false; c.ry = st.ry;
    this.drive.camYaw = c.ry + Math.PI; this.drive.paintFly();
    this.level.boxesAt = null; this.level.stream(c.x, c.z, 8);
    this.show('lfTow', false);
    if (this.dest) this.reroute();
    this.toast(`🚚 Towed to ${ch.name}. Stay parked here while it charges`, 4200);
  }
  onSpent(m) {
    if (m.err && this.paying) { this.basket = this.payItems.filter((it, i) => i >= this.paid.length); this.paying = 0; this.paintBasket(); return this.toast(`${m.err}. Your basket is still full`, 3200); }
    if (m.err && this.payingFine) { this.payingFine = false; const pts = (LS.get('pv-points', 0) || 0) + 3; LS.set('pv-points', pts); return this.toast(`🪪 You couldn't pay the fine, so you've got 3 points on your licence (${pts} in all)`, 3800); }
    if (m.err) { this.towing = false; return this.toast(m.err, 3000); }
    if (m.fx === 'fine') { this.payingFine = false; this.onAccount?.(m); this.sfx.coin?.(); return this.toast(`🧾 Fine paid: ${m.price} 🪙`, 2400); }
    if (m.fx === 'tow') { this.onAccount?.(m); this.sfx.coin?.(); return this.towed(); }
    this.onAccount?.(m);
    const now = Date.now();
    if (this.paying > 0) { this.paying--; this.addBag(m); this.paid.push(m.name); this.sfx.coin?.(); if (!this.paying) this.toast(`🧾 Paid for ${this.paid.length} ${this.paid.length === 1 ? 'thing' : 'things'}. They're in your 🎒 bag`, 2800); return; }
    if (m.item === 'tokens' && this.arcading) { this.arcading = false; const sc = Math.round(500 + Math.random() * 9500) * 10; this.sfx.win?.(); return this.toast(`🕹️ Game over! You scored ${sc.toLocaleString()}${sc > 80000 ? '. New high score!' : ''}`, 3000); }
    if (m.item === 'flatwhite' && this.brewing) { this.brewing = false; this.buffs.run = now + 3 * 60e3; LS.set('pv-buffs', this.buffs); this.sfx.coin?.(); return this.toast('☕ A perfect flat white. You run faster for 3 minutes', 2800); }
    if (m.fx === 'run' || m.fx == null) { this.addBag(m); this.toast(`🎒 ${m.name} is in your bag. Open 📱 Bag to ${m.fx === 'run' ? 'eat or drink it' : 'use it'}`, 3000); }
    else if (m.fx === 'fit') { this.buffs.fit = now + 10 * 60e3; this.toast(`💪 Good workout! You run faster for 10 minutes`, 3000); }
    else this.toast(`🛍️ You bought ${m.name.toLowerCase().startsWith('a') ? '' : 'a '}${m.name.toLowerCase()}`, 2400);
    LS.set('pv-buffs', this.buffs); this.sfx.coin?.();
    if (this.place) this.enter(this.place);
  }

  // ---------- jobs ----------
  shiftHTML(J, staffOnly) {
    if (this.job === J.id) return this.shift ? `<p class="hint">You're on shift as a ${esc(J.name.toLowerCase())}. ${this.shift.stops.length - this.shift.i} to go.</p><div class="pl-acts"><button class="btn" data-a="quit">End shift early</button></div>`
      : `<p class="hint">Ready for work, ${esc(J.name.toLowerCase())}?</p><div class="pl-acts"><button class="btn primary" data-a="startShift">${J.icon} Start my shift</button></div>`;
    return `<p class="hint">${staffOnly ? 'Staff only. ' : ''}${esc(J.name)}s work here. ${esc(J.desc)}</p><div class="pl-acts"><button class="btn${staffOnly ? ' primary' : ''}" data-apply="${J.id}">${J.icon} Become a ${esc(J.name.toLowerCase())}</button></div>`;
  }
  jobsHTML() {
    return `<div class="jobs">${Object.values(C.JOBS).map(J => `<div class="job${this.job === J.id ? ' mine' : ''}"><span class="ji">${J.icon}</span><div><b>${J.name}</b><p>${J.desc}</p></div>${this.job === J.id ? '<em>Your job</em>' : `<button class="btn small" data-apply="${J.id}">Apply</button>`}</div>`).join('')}</div>`;
  }
  apply(id) {
    this.job = id; LS.set('pv-job', id);
    const J = C.JOBS[id], P = this.pos(), wp = C.workplaceOf(id, P.x, P.z);
    this.toast(`🎉 You got the job! You're a ${J.name.toLowerCase()}. Head to ${wp.name} to start a shift.`, 4200);
    this.sfx.win?.();
    this.setDest(wp);
  }
  paintJobPane() {
    const P = this.pos(), J = this.job && C.JOBS[this.job];
    let html = '';
    if (J) {
      const wp = C.workplaceOf(J.id, P.x, P.z);
      html += `<div class="pj-mine"><span class="ji">${J.icon}</span><div><b>You're a ${esc(J.name.toLowerCase())}</b><p>${this.shift ? `On shift: stop ${this.shift.i + 1} of ${this.shift.stops.length}. Earned ${this.shift.earned} 🪙 so far.` : `Your workplace: ${esc(wp.name)}, ${esc(wp.district)} (${fmtDist(Math.hypot(wp.x - P.x, wp.z - P.z))}).`}</p></div></div>
        <div class="pl-acts">${this.shift ? '<button class="btn" data-j="quit">End shift</button>' : Math.min(Math.hypot(wp.x - P.x, wp.z - P.z), Math.hypot(C.kerbOf(wp).x - P.x, C.kerbOf(wp).z - P.z)) < 30 ? `<button class="btn primary" data-j="start">${J.icon} Start my shift</button>` : `<button class="btn primary" data-j="go">🧭 Go to work</button>`}</div>`;
    }
    if (J) html += `<div class="pl-acts"><button class="btn" data-j="tut">🎓 How this job works</button></div>`;
    html += `<h3 class="ph-h">${J ? 'Change job' : 'Choose a job'}</h3>${this.jobsHTML()}<p class="hint">Shifts pay coins for every stop, with a bonus at the end. You can also apply at the Job Centre in Soho.</p>`;
    const el = this.$('jobPane'); el.innerHTML = html;
    el.querySelectorAll('[data-apply]').forEach(b => b.onclick = () => { this.apply(b.dataset.apply); this.paintJobPane(); });
    el.querySelectorAll('[data-j]').forEach(b => b.onclick = () => { const a = b.dataset.j; if (a === 'go') { this.setDest(C.workplaceOf(J.id, P.x, P.z)); this.show('phone', false); } else if (a === 'tut') { this.show('phone', false); this.jobTutorial(J.id, true); } else if (a === 'start') { this.net.send({ t: 'job', a: 'start', job: J.id }); this.show('phone', false); } else this.net.send({ t: 'job', a: 'quit' }); });
  }
  onJob(m) {
    if (m.wait) { this.toast(`🧐 ${m.err} (${m.wait}s)`, 2200); clearTimeout(this.workT); this.workT = setTimeout(() => this.net.send({ t: 'job', a: 'arrive' }), m.wait * 1000 + 300); return; }
    if (m.err) { this.toast(m.err, 3000); return; }
    if (m.paid) { this.toast(`💷 +${m.paid} 🪙 ${m.label || ''}`, 2600); this.sfx.coin?.(); }
    this.shift = m.active ? m : null;
    if (m.done) { this.toast(`✅ Shift complete! You earned ${m.earned} 🪙 today.`, 4200); this.sfx.win?.(); this.clearRoute(true); }
    if (this.shift) {
      const st = this.shift.stops[this.shift.i];
      if (st.kind === 'task') { if (!this.inside) this.setDest({ x: st.x, z: st.z, side: st.side, name: `${C.JOBS.office.icon} Your office`, icon: '🏢', address: st.address, job: true }); else this.clearRoute(true); if (m.paid) this.toast(`${st.icon} Next: ${st.label}`, 2400); }
      else this.setDest({ x: st.x, z: st.z, side: st.side, name: st.label, icon: st.icon, address: st.address, district: st.district, job: true });
      if (this.shift.i === 0 && !m.paid) { this.toast(`${C.JOBS[this.shift.job].icon} Shift started: ${st.label}`, 3600); this.jobTutorial(this.shift.job); }
      this.passenger(st.kind === 'pickup' && this.shift.job === 'taxi' ? st : null);
      this.dog(this.shift.job === 'dogs' && this.shift.i >= 1);
    } else { this.passenger(null); this.dog(false); }
    if (!this.$('phone').classList.contains('hidden')) this.paintJobPane();
  }
  paintJob(P) {
    const s = this.shift, el = this.$('lfJob');
    this.show('lfJob', !!s);
    if (!s) return;
    const st = s.stops[s.i]; if (!st) return;
    el.innerHTML = `<b>${C.JOBS[s.job].icon} ${esc(C.JOBS[s.job].name)} · ${s.i + 1} of ${s.stops.length}</b><span>${esc(st.label)}</span><small>${fmtDist(Math.hypot(st.x - P.x, st.z - P.z))} · ${st.pay ? `pays ${st.pay} 🪙` : 'pick-up'}</small>`;
  }
  // a waiting taxi passenger, waving at the kerb
  passenger(st) {
    if (this.pax) { this.pax.removeFromParent(); this.pax = null; }
    if (!st) return;
    const g = new THREE.Group(), m = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 });
    const box = (w, h, d, c, x, y, z) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m(c)); o.position.set(x, y, z); o.castShadow = true; g.add(o); return o; };
    box(0.46, 0.62, 0.26, '#ffb020', 0, 1.42, 0); box(0.26, 0.28, 0.26, '#e0b08e', 0, 1.9, 0); box(0.36, 0.82, 0.2, '#24344f', 0, 0.56, 0);
    const arm = box(0.13, 0.62, 0.15, '#ffb020', 0.32, 2.0, 0); this.paxArm = arm;
    const halo = new THREE.Mesh(new THREE.RingGeometry(1.2, 1.5, 32), new THREE.MeshBasicMaterial({ color: '#ffcc00', transparent: true, opacity: 0.7, side: THREE.DoubleSide })); halo.rotation.x = -Math.PI / 2; halo.position.y = 0.2; g.add(halo);
    g.position.set(st.x, 0.15, st.z); this.level.add(g); this.pax = g;
  }

  dog(on) {
    if (!on) { if (this.dogMesh) { this.dogMesh.removeFromParent(); this.dogMesh = null; } return; }
    if (this.dogMesh) return;
    const g = new THREE.Group(), fur = new THREE.MeshStandardMaterial({ color: ['#b07a45', '#2a2420', '#e8dcc6', '#8a8a8a'][Math.floor(Math.random() * 4)], roughness: 0.9 });
    const box = (w, h, d, x, y, z) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), fur); o.position.set(x, y, z); o.castShadow = true; g.add(o); return o; };
    box(0.32, 0.3, 0.7, 0, 0.42, 0); box(0.26, 0.26, 0.3, 0, 0.62, 0.42); box(0.1, 0.12, 0.08, -0.08, 0.8, 0.4); box(0.1, 0.12, 0.08, 0.08, 0.8, 0.4);
    g.legs = [[-0.1, 0.25], [0.1, 0.25], [-0.1, -0.25], [0.1, -0.25]].map(([x, z]) => box(0.08, 0.28, 0.08, x, 0.14, z));
    g.tail = box(0.06, 0.06, 0.28, 0, 0.55, -0.45);
    const w = this.walker; g.position.set(w.x - 1, w.y, w.z - 1); this.level.add(g); this.dogMesh = g;
  }
  stepDog(dt) {
    const g = this.dogMesh; if (!g) return;
    const P = this.onFoot ? this.walker : { x: this.drive.car.x, y: 0.6, z: this.drive.car.z };
    const ry = this.onFoot ? this.walker.ry : this.drive.car.ry, tx = P.x - Math.sin(ry) * 1.2 + Math.cos(ry) * 0.7, tz = P.z - Math.cos(ry) * 1.2 - Math.sin(ry) * 0.7;
    const dx = tx - g.position.x, dz = tz - g.position.z, d = Math.hypot(dx, dz);
    if (d > 25) g.position.set(tx, P.y, tz);
    else if (d > 0.2) { const s = Math.min(d, dt * Math.max(2, d * 3)); g.position.x += dx / d * s; g.position.z += dz / d * s; g.rotation.y = Math.atan2(dx, dz); }
    g.position.y += ((P.y ?? 0.15) - g.position.y) * Math.min(1, dt * 8);
    const t = performance.now() / 120, mv = d > 0.3 ? 1 : 0;
    g.legs.forEach((l, i) => { l.rotation.x = Math.sin(t + (i % 2 ? Math.PI : 0) + (i > 1 ? Math.PI : 0)) * 0.6 * mv; });
    g.tail.rotation.y = Math.sin(t * 1.6) * 0.6;
  }
  // ---------- the tutorial: one step at a time, each waits for you to try it ----------
  coachSteps() {
    const touch = document.body.classList.contains('touch'), h = this.home;
    return [
      { t: 'Welcome to London!', x: `This is your car, parked outside your house at ${h.address}, ${h.district}. Let's learn the basics.`, btn: 'Let\u2019s go' },
      { t: 'Drive', x: touch ? 'Drag the stick on the left to drive and steer. Hold Boost to go faster.' : 'Hold W to drive, S to brake or reverse, A and D to steer. Shift boosts.', done: () => Math.hypot(this.drive.car.x - this.cs.x, this.drive.car.z - this.cs.z) > 25 },
      { t: 'Your battery', x: 'This shows how much charge your car has and how far it will go. Charge at a ⚡ Supercharger, or park outside your house.', hl: 'lfBatt', btn: 'Got it' },
      { t: 'Open your phone', x: touch ? 'Tap 📱 to open your phone: maps, jobs and your home.' : 'Press M (or click 📱) to open your phone: maps, jobs and your home.', hl: 'lfPhone', done: () => !this.$('phone').classList.contains('hidden') },
      { t: 'Find a Supercharger', x: 'Tap ⚡ Supercharger, then pick one from the list to get directions. You can search any address too.', done: () => !!this.dest },
      { t: 'Follow the directions', x: 'Close the phone and follow the blue line. The card at the top tells you where to turn.', hl: 'lfNav', btn: 'Got it' },
      { t: 'Get out and walk', x: touch ? 'Stop the car, then tap 🚪 to get out.' : 'Stop the car, then press E (or click 🚪) to get out.', hl: 'lfDoor', done: () => this.onFoot },
      { t: 'Walk about', x: touch ? 'Use the stick to walk. Shops, cafés and 🚇 Tube stations show a Go in button when you\u2019re close.' : 'WASD to walk, Shift to run, Space to jump. Shops, cafés and 🚇 Tube stations show a Go in button when you\u2019re close.', done: () => Math.hypot(this.walker.x - this.cs.x, this.walker.z - this.cs.z) > 10 },
      { t: 'Earn coins', x: 'Open 📱 Jobs and pick a job, like bus driver or dog walker. Every shift pays coins you can spend in the shops.', btn: 'Got it' },
      { t: 'You\u2019re all set!', x: touch ? 'Tap 🚗 to get back in. If you\u2019ve walked away, your car comes to you. Have fun exploring London!' : 'Press E (or click 🚗) to get back in. If you\u2019ve walked away, your car comes to you. Have fun exploring London!', btn: 'Finish' },
    ];
  }
  coachStart(steps = this.coachSteps(), key = 'tut') { if (!this.on) return; if (this.coach) this.coachEnd(true); this.coach = { i: -1, steps, key }; this.coachNext(); }
  // a short tutorial for each job, shown the first time you start a shift in it
  jobSteps(job) {
    const J = C.JOBS[job], touch = document.body.classList.contains('touch'), out = touch ? 'tap 🚪' : 'press E';
    const TIP = {
      delivery: ['Delivering parcels', 'Stop next to the kerb outside each front door. You can stay in the car: the parcel counts once you stop there.'],
      taxi: ['Picking up passengers', 'Your passenger waits at the kerb in a yellow ring, waving. Stop beside them, then drive them to where they want to go.'],
      postie: ['Delivering letters', `Postal rounds are on foot. Park, ${out} to get out, then walk each letter to the front door.`],
      bus: ['Driving the bus', 'Pull in and stop at every bus stop on the route. The next stop appears once you\u2019ve stopped at this one.'],
      pizza: ['Delivering pizzas', 'Drive to each address and stop at the door. Be quick: nobody likes a cold pizza!'],
      barista: ['Serving coffee', `Coffee orders go out on foot. ${touch ? 'Tap 🚪' : 'Press E'} to leave the car and walk each cup to the shop that ordered it.`],
      tour: ['Showing the sights', 'Drive your tourists to each landmark and stop outside so they can take photos.'],
      tech: ['Fixing Superchargers', 'Drive to each Supercharger and stop in the car park to fix the stalls. Charge up while you\u2019re there!'],
      dogs: ['Walking dogs', `Dog walks are on foot. ${touch ? 'Tap 🚪' : 'Press E'} to get out, collect the dog from its owner, walk it to the park, then take it home. It follows you all the way.`],
    }[job];
    return [
      { t: `${J.icon} Your first shift as a ${J.name.toLowerCase()}`, x: `${J.desc} Every stop pays coins, and finishing the shift pays a bonus.`, btn: 'Got it' },
      { t: 'Head to your first stop', x: `The job card shows where to go, and the blue line shows the way${J.foot ? '. This job is on foot' : ''}.`, hl: 'lfJob', done: () => !!this.shift && this.shift.job === job && this.shift.i >= 1, btn: this.shift?.job === job ? null : 'Next' },
      { t: TIP[0], x: TIP[1], btn: 'Got it' },
      { t: 'Keep going', x: 'Finish the rest of the stops for the shift bonus. You can end a shift early from 📱 Jobs.', btn: 'Finish' },
    ];
  }
  jobTutorial(job, force) {
    const seen = LS.get('pv-jobtut', []);
    if (!force && (seen.includes(job) || this.coach)) return;
    this.coachStart(this.jobSteps(job), 'job:' + job);
  }
  coachNext(clicked) {
    const c = this.coach; if (!c) return;
    const cur = c.steps[c.i];
    if (clicked && cur && !cur.btn) return;          // steps without a button wait for you to do the thing
    if (cur?.hl) this.$(cur.hl)?.classList.remove('coach-hl');
    c.i++;
    if (c.i >= c.steps.length) return this.coachEnd(false);
    const s = c.steps[c.i], P = this.pos();
    this.cs = { x: P.x, z: P.z };
    if (this.onFoot) this.cs = { x: this.walker.x, z: this.walker.z };
    this.$('lcStep').textContent = `${c.key === 'tut' ? 'Tutorial' : 'Job tutorial'} · ${c.i + 1} of ${c.steps.length}`; this.$('lcTitle').textContent = s.t; this.$('lcText').textContent = s.x;
    this.$('lcNext').textContent = s.btn || 'Waiting for you…'; this.$('lcNext').disabled = !s.btn;
    if (s.hl) this.$(s.hl)?.classList.add('coach-hl');
    this.show('lfCoach', true); this.sfx.click?.();
  }
  coachTick() {
    const c = this.coach; if (!c) return;
    const s = c.steps[c.i];
    if (s?.done && s.done()) { this.sfx.coin?.(); this.coachNext(); }
  }
  coachEnd(skipped) {
    const c = this.coach; if (c) { const s = c.steps[c.i]; if (s?.hl) this.$(s.hl)?.classList.remove('coach-hl'); }
    const key = c?.key || 'tut';
    this.coach = null; this.show('lfCoach', false);
    if (key === 'tut') { LS.set('pv-tut-done', true); if (!skipped) this.toast('🎓 Tutorial complete. Replay it any time from 📱 Home', 3000); }
    else { const seen = LS.get('pv-jobtut', []), job = key.slice(4); if (!seen.includes(job)) LS.set('pv-jobtut', [...seen, job]); }
  }
  // ---------- home ----------
  paintHomePane() {
    const h = this.home, P = this.pos();
    this.$('homePane').innerHTML = `<div class="pj-mine"><span class="ji">🏠</span><div><b>${esc(h.address)}</b><p>${esc(h.district)} · ${fmtDist(Math.hypot(h.x - P.x, h.z - P.z))} away</p></div></div>
      <div class="pl-acts"><button class="btn primary" data-h="go">🧭 Take me home</button><button class="btn" data-h="share">📤 Share address</button><button class="btn" data-h="move">🚚 Move house</button></div>
      <p class="hint">Park outside your front door to charge from your home charger. Your home is picked from your friend code, so it's the same on every device and friends can visit.</p>
      <div class="pl-acts"><button class="btn" data-h="tut">🎓 Replay the tutorial</button></div>
      <h3 class="ph-h">Sights visited</h3><p class="hint">${this.visited.size} of ${SIGHTS}. ${this.visited.size < SIGHTS ? 'Tap 🏛️ Sights in Maps to find the rest.' : 'You\u2019ve seen them all!'}</p>`;
    this.$('homePane').querySelectorAll('[data-h]').forEach(b => b.onclick = () => { const a = b.dataset.h; if (a === 'go') { this.setDest({ ...h, icon: '🏠', name: 'Home' }); this.show('phone', false); } else if (a === 'tut') { this.show('phone', false); this.coachStart(); } else if (a === 'share') this.placeAction('share'); else this.moveHouse(); });
  }

  // ---------- phone ----------
  // tab: an app to open straight away, or null for the home screen
  openPhone(tab = 'maps') {
    const pct = Math.round(this.battery * 100);
    this.$('phBatt').textContent = `Car battery ${pct}% · about ${fmtDist(this.battery * RANGE)} of range`;
    this.$('iosBattPct').textContent = pct; this.$('iosBattFill').style.width = pct + '%';
    this.$('iosBattFill').classList.toggle('low', pct < 20);
    const d = new Date(); this.$('iosTime').textContent = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
    document.querySelector('#iosHome .ios-friends')?.classList.toggle('hidden', !globalThis.__liveOpen);
    this.show('phone', true);
    if (tab) this.tab(tab); else this.springboard();
  }
  springboard() {
    this.camView = false;
    const $ = this.$, pct = Math.round(this.battery * 100), job = this.job && C.JOBS[this.job];
    const street = $('lfStreet')?.textContent || 'London', area = $('lfArea')?.textContent || '';
    const R = 26, L = 2 * Math.PI * R;
    $('iosWidget').innerHTML = `
      <div class="xl-top"><div><small>You're on</small><b>${street}</b><span>${area}</span></div>
        <svg class="xl-ring" viewBox="0 0 64 64" aria-label="Car battery ${pct}%"><circle cx="32" cy="32" r="${R}" class="trk"/><circle cx="32" cy="32" r="${R}" class="val${pct < 20 ? ' low' : ''}" stroke-dasharray="${L * pct / 100} ${L}"/><text x="32" y="37">${pct}%</text></svg></div>
      <div class="xl-rows">
        <button data-go="maps"><i>⚡</i><span><b>${fmtDist(this.battery * RANGE)} of range</b><small>Find a Supercharger</small></span></button>
        <button data-go="maps"><i>📍</i><span><b>${this.dest ? 'Heading to ' + (this.dest.name || 'your pin') : 'No route set'}</b><small>${this.dest ? 'Open directions' : 'Search for somewhere to go'}</small></span></button>
        <button data-go="jobs"><i>${job ? job.icon || '💼' : '💼'}</i><span><b>${job ? job.name : 'No job yet'}</b><small>${this.shift ? 'On shift now' : job ? 'Start a shift for coins' : 'Pick a job to earn coins'}</small></span></button>
        <button data-go="home"><i>🏠</i><span><b>${this.home?.address || 'Your home'}</b><small>Charge for free outside</small></span></button>
      </div>`;
    $('iosWidget').querySelectorAll('[data-go]').forEach(b => b.onclick = () => this.openPhone(b.dataset.go));
    $('iosApp').classList.add('hidden'); $('iosHome').classList.remove('hidden');
    $('iosFrame').classList.remove('in-app');
  }
  tab(t) {
    this.$('iosHome').classList.add('hidden'); this.$('iosApp').classList.remove('hidden'); this.$('iosFrame').classList.add('in-app');
    this.$('iosTitle').textContent = { maps: 'Maps', jobs: 'Jobs', home: 'Home', car: 'Car', bag: 'Bag' }[t] || '';
    this.$('iosApp').scrollTop = 0;
    document.querySelectorAll('#phone .ph-tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
    document.querySelectorAll('#phone [data-pane]').forEach(s => s.classList.toggle('hidden', s.dataset.pane !== t));
    if (t === 'maps') { this.drawMap(); if (!this.$('navResults').children.length) this.chip('supercharger', false, true); }
    else if (t === 'jobs') this.paintJobPane(); else if (t === 'car') this.paintCarPane(); else if (t === 'bag') this.paintBagPane(); else this.paintHomePane();
    if (t !== 'car') this.camView = false;
  }
  chip(k, go = false, quiet = false) {
    const P = this.pos();
    let list = [];
    if (k === 'people') { list = this.peopleList(); if (!list.length) { this.results([]); this.$('navResults').innerHTML = '<li class="empty">Nobody else is in your city right now. Invite friends from 👥 Friends, and they drop straight in.</li>'; return; } this.results(list); return; }
    if (k === 'home') { const h = this.home; list = [{ ...h, icon: '🏠', name: 'Home', label: h.address }]; }
    else if (k === 'work') { if (!this.job) { this.tab('jobs'); return; } list = [C.workplaceOf(this.job, P.x, P.z)]; }
    else if (k === 'landmark') list = C.LANDMARK_PLACES.filter(p => p.cat === 'landmark');
    else if (k === 'park') list = C.PARK_PLACES;
    else if (k === 'tube') list = C.TUBE_PLACES.slice();
    else if (k === 'food') list = ['pizza', 'chippy', 'bakery', 'icecream'].flatMap(c => C.placesNear(P.x, P.z, c, 3));
    else if (k === 'fun') list = ['cinema', 'arcade', 'toys', 'books', 'gym'].flatMap(c => C.placesNear(P.x, P.z, c, 2));
    else list = C.placesNear(P.x, P.z, k, 8, 60);
    for (const p of list) p.dist = Math.hypot(p.x - P.x, p.z - P.z);
    list.sort((a, b) => a.dist - b.dist);
    if (go && list[0]) { this.setDest(list[0]); if (!quiet) this.toast(`🧭 Directions to ${list[0].name}`, 2200); return; }
    this.results(list.slice(0, 10));
  }
  // everyone else in this City Drive session, friends first
  peopleList() {
    const P = this.pos();
    return (this.players?.() || []).filter(p => !p.detached).map(p => {
      const L = C.locate(p.x, p.z);
      return { kind: 'person', id: 'P' + p.id, follow: p.id, icon: p.friend ? '🤝' : p.bot ? '🤖' : '🧑', name: p.name, label: `${p.friend ? 'Friend · ' : ''}${p.walking ? 'walking' : 'driving'} on ${L.street}`, district: L.district, x: p.x, z: p.z, dist: Math.hypot(p.x - P.x, p.z - P.z), friend: p.friend };
    }).sort((a, b) => (b.friend - a.friend) || a.dist - b.dist);
  }
  // directions to a player by name (from the friends panel); check=true only asks whether they are here
  navigateTo(name, check) {
    const p = (this.players?.() || []).find(q => q.name === name);
    if (check) return this.on && !!p;
    if (!p) { this.toast(`${name} isn't in your city right now`, 2200); return false; }
    this.setDest(this.peopleList().find(q => q.follow === p.id)); this.toast(`🧭 Directions to ${name}`, 1800); return true;
  }
  search(q) {
    q = q.trim(); if (!q) return this.results([]);
    const P = this.pos(), lq = q.toLowerCase();
    const near = C.placesNear(P.x, P.z, null, 200, 30).filter(p => `${p.name} ${p.label || ''}`.toLowerCase().includes(lq));
    const out = [...near, ...C.searchAddress(q, 16)], seen = new Set(), list = [];
    for (const p of out) { const k = p.name + Math.round(p.x / 40) + ',' + Math.round(p.z / 40); if (seen.has(k)) continue; seen.add(k); p.dist = Math.hypot(p.x - P.x, p.z - P.z); list.push(p); }
    const rank = (p) => (p.name.toLowerCase() === lq ? 0 : p.name.toLowerCase().startsWith(lq) ? 1 : 2);
    list.sort((a, b) => rank(a) - rank(b) || a.dist - b.dist);
    this.results(list.slice(0, 14));
  }
  results(list) {
    const el = this.$('navResults');
    const canSend = this.onFoot && !this.riding && this.parked && !this.inside;
    el.innerHTML = list.map((p, i) => `<li class="${canSend && !p.follow ? 'can-send' : ''}"><button data-i="${i}"><span class="ri">${p.icon || '📍'}</span><span class="rt"><b>${esc(p.name)}</b><small>${esc([p.label, p.address, p.district].filter(v => v && v !== p.name).join(' · '))}</small></span><em>${fmtDist(p.dist ?? 0)}</em></button>${canSend && !p.follow ? `<button class="send-car" data-send="${i}" title="Send your car here without you">🚗 Send car</button>` : ''}</li>`).join('') || '<li class="empty">Nothing found. Try an address like 12 Baker Street, a shop name or a district.</li>';
    el.querySelectorAll('button[data-i]').forEach(b => b.onclick = () => { this.setDest(list[+b.dataset.i]); this.show('phone', false); });
    el.querySelectorAll('button[data-send]').forEach(b => b.onclick = () => { this.sendCar(list[+b.dataset.send]); this.show('phone', false); });
    this.drawMap(list);
  }

  // ---------- the city map ----------
  mapView() {
    const P = this.pos(), cv = this.$('cityMap'), W = cv.width, span = 90000 / this.mapZoom;   // zoom 1 shows London to Reading
    const cx = this.mapZoom <= 1 ? -26000 : P.x, cz = this.mapZoom <= 1 ? 2000 : P.z;
    return { cx, cz, span, W, toPx: (x, z) => [(x - cx) / span * W + W / 2, (z - cz) / span * W + W / 2], toW: (px, py) => [(px - W / 2) / W * span + cx, (py - W / 2) / W * span + cz] };
  }
  drawMap(marks = this.marks) {
    this.marks = marks;
    const cv = this.$('cityMap'), x = cv.getContext('2d'), V = this.mapView();
    this.mapR.draw(x, V.W, V.cx, V.cz, V.span);
    x.textAlign = 'center'; x.textBaseline = 'middle';
    if (this.path) { x.strokeStyle = '#1a73e8'; x.lineWidth = 6; x.lineJoin = 'round'; x.lineCap = 'round'; x.beginPath(); this.path.forEach(([a, b], i) => { const [px, py] = V.toPx(a, b); i ? x.lineTo(px, py) : x.moveTo(px, py); }); x.stroke(); }
    for (const p of marks || []) { const [px, py] = V.toPx(p.x, p.z); x.font = '20px sans-serif'; x.fillText(p.icon || '📍', px, py); }
    const h = this.home; if (h) { const [hx, hy] = V.toPx(h.x, h.z); x.font = '22px sans-serif'; x.fillText('🏠', hx, hy); }
    for (const q of this.players?.() || []) { const [qx, qy] = V.toPx(q.x, q.z); x.fillStyle = q.friend ? '#0f9d58' : '#5f6368'; x.strokeStyle = '#ffffff'; x.lineWidth = 2; x.beginPath(); x.arc(qx, qy, 6, 0, 7); x.fill(); x.stroke(); if (q.friend || this.mapZoom > 8) { x.font = '600 13px sans-serif'; x.fillStyle = '#202124'; x.fillText(q.name, qx, qy - 13); } }
    if (this.dest) { const [dx, dy] = V.toPx(this.dest.x, this.dest.z); x.font = '26px sans-serif'; x.fillText('📍', dx, dy - 10); }
    const P = this.pos(), [px, py] = V.toPx(P.x, P.z), ry = this.onFoot ? this.walker.ry : this.drive.car.ry;
    x.save(); x.translate(px, py); x.rotate(-ry + Math.PI); x.fillStyle = '#1a73e8'; x.strokeStyle = '#ffffff'; x.lineWidth = 3; x.beginPath(); x.moveTo(0, -11); x.lineTo(8, 8); x.lineTo(0, 4); x.lineTo(-8, 8); x.closePath(); x.stroke(); x.fill(); x.restore();
    x.fillStyle = 'rgba(255,255,255,.85)'; x.fillRect(0, V.W - 18, 300, 18); x.fillStyle = '#5f6368'; x.font = '10px sans-serif'; x.textAlign = 'left'; x.fillText('© OpenStreetMap contributors · OpenFreeMap', 6, V.W - 9);
  }
  mapTap(e) {
    const cv = this.$('cityMap'), r = cv.getBoundingClientRect(), V = this.mapView();
    const [wx, wz] = V.toW((e.clientX - r.left) / r.width * V.W, (e.clientY - r.top) / r.height * V.W);
    const near = C.placesNear(wx, wz, null, 1, 2)[0], V2 = this.mapView(), rr = V2.span / V2.W * 14;
    const snap = C.map.snap(wx, wz), L = C.locate(wx, wz);
    const p = near && near.dist < Math.max(30, rr) ? near : { x: snap && snap.d < 200 ? snap.x : wx, z: snap && snap.d < 200 ? snap.z : wz, icon: '📍', name: 'Dropped pin', label: L.street, district: L.district };
    // out of your car: drop the pin and choose — walk there, or send your car there on its own
    if (this.onFoot && !this.riding && this.parked && !this.inside) {
      const P = this.pos(), pin = { ...p, dist: Math.hypot(p.x - P.x, p.z - P.z) };
      this.results([pin]); this.toast('📍 Pin dropped. Get directions, or tap 🚗 Send car', 2200);
      return;
    }
    this.setDest(p); this.drawMap();
    this.toast(`🧭 Directions to ${p.name}`, 1800);
  }

  // ---------- navigation ----------
  setDest(p) {
    if (!p) return;
    this.dest = { x: p.x, z: p.z, side: p.side, name: p.name, icon: p.icon, address: p.address, district: p.district, job: p.job, follow: p.follow };
    this.spoken = new Set(); this.reroute(true);
    this.say(`Starting route to ${p.name}.`);
  }
  destPoint() { const d = this.dest; if (!this.onFoot && d.side != null) return C.kerbOf(d); return { x: d.x, z: d.z }; }
  reroute(first) {
    if (!this.dest) return;
    const s = this.pos(), t = this.destPoint(), far = Math.hypot(t.x - s.x, t.z - s.z);
    let nodes = far < 40 ? [] : C.route(s.x, s.z, t.x, t.z);
    // the destination isn't on the streets loaded around you yet: plan it in the background, follow a straight line meanwhile
    if (far >= 40 && (nodes.length <= 1 || !C.map.has(t.x, t.z))) {
      const ask = this.routeAsk = (this.routeAsk || 0) + 1, dest = this.dest;
      C.routeAsync(s.x, s.z, t.x, t.z).then(n => { if (n && this.dest === dest && this.routeAsk === ask) this.applyRoute(this.pos(), this.destPoint(), n, first); });
      if (nodes.length <= 1) { this.$('lfStep') && (this.$('lfStep').textContent = 'Finding the best route…'); nodes = []; }
    }
    this.applyRoute(s, t, nodes, first);
  }
  applyRoute(s, t, nodes, first) {
    // don't double back to a junction behind you (or overshoot one past the destination)
    const between = (p, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz || 1, u = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / L; return u > 0 && u < 1 && Math.hypot(a[0] + dx * u - p[0], a[1] + dz * u - p[1]) < 14; };
    if (nodes.length >= 2 && between([s.x, s.z], nodes[0], nodes[1])) nodes.shift();
    if (nodes.length >= 2 && between([t.x, t.z], nodes[nodes.length - 2], nodes[nodes.length - 1])) nodes.pop();
    const pts = [[s.x, s.z], ...nodes, [t.x, t.z]];
    // drop points in a straight line
    const out = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) { const a = out[out.length - 1], b = pts[i], c = pts[i + 1]; if (Math.abs((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])) > 1) out.push(b); }
    out.push(pts[pts.length - 1]);
    this.path = out; this.pidx = 0; this.rerouteAt = performance.now();
    this.ribbon(); if (!first) this.say('Rerouting.');
    this.show('lfNav', true);
  }
  clearRoute(quiet) {
    this.dest = null; this.path = null; this.show('lfNav', false); this.show('nvBar', false); this.show('nvThen', false); this.show('nvCam', false);
    if (this.ribbonMesh) { this.ribbonMesh.removeFromParent(); this.ribbonMesh.geometry.dispose(); this.ribbonMesh = null; }
    if (this.beacon) { this.beacon.removeFromParent(); this.beacon = null; }
    void quiet;
  }
  ribbon() {
    if (this.ribbonMesh) { this.ribbonMesh.removeFromParent(); this.ribbonMesh.geometry.dispose(); }
    const p = [], idx = [], W = this.onFoot ? 0.32 : 1.1;
    this.path.forEach(([x, z], i) => {
      if (i === this.path.length - 1) return;
      const [x2, z2] = this.path[i + 1], dx = x2 - x, dz = z2 - z, l = Math.hypot(dx, dz) || 1, nx = -dz / l * W, nz = dx / l * W, o = p.length / 3, y = this.onFoot ? 0.17 : 0.04;
      p.push(x + nx, y, z + nz, x - nx, y, z - nz, x2 - nx, y, z2 - nz, x2 + nx, y, z2 + nz); idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
    });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(idx);
    this.ribbonMesh = new THREE.Mesh(g, this.ribbonMat ||= new THREE.MeshBasicMaterial({ color: '#4f8cff', transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    this.ribbonMesh.renderOrder = 2; this.level.add(this.ribbonMesh);
    if (!this.beacon) {
      this.beacon = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 90, 24, 1, true), new THREE.MeshBasicMaterial({ color: '#5b8cff', transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending }));
      this.level.add(this.beacon);
    }
    const t = this.destPoint(); this.beacon.position.set(t.x, 45, t.z);
  }
  // flying: no roads, just a straight line to the destination and which way to turn to face it
  guideAir(P, car) {
    const $ = this.$, d = this.dest, t = this.destPoint();
    this.show('nvBar', false); this.show('nvThen', false); this.show('nvCam', false);
    if (!this.airNav) { this.airNav = true; this.say(`Flying direct to ${d.name}.`); }
    this.path = [[P.x, P.z], [t.x, t.z]]; this.pidx = 0;
    if (this.ribbonMesh) this.ribbonMesh.visible = false;
    const D = Math.hypot(t.x - P.x, t.z - P.z);
    let w = Math.atan2(t.x - P.x, t.z - P.z) - car.ry; w = ((w % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
    if (D < 14) {
      if (car.y < 6 && !d.job) { this.say(`You have arrived at ${d.name}.`); this.toast(`🏁 You've arrived at ${d.name}`, 2400); return this.clearRoute(); }
      $('lfArrow').textContent = '⬇'; $('lfDist').textContent = `${Math.round(car.y)} m up`; $('lfStep').textContent = `You're above ${d.name}. Come down to land`;
      $('lfEta').textContent = this.auto ? '🤖 Landing…' : 'Hold X to descend';
      return;
    }
    const a = Math.abs(w), side = w > 0 ? 'left' : 'right';
    const arrow = a < 0.3 ? '⬆' : a > 2.5 ? '⬇' : a < 1.2 ? (w > 0 ? '↖' : '↗') : (w > 0 ? '⬅' : '➡');
    const step = a < 0.3 ? `Fly straight to ${d.name}` : a > 2.5 ? `${d.name} is behind you. Turn round` : `Turn ${side} towards ${d.name}`;
    $('lfArrow').textContent = arrow; $('lfDist').textContent = fmtDist(D); $('lfStep').textContent = step;
    $('lfEta').textContent = `✈️ ${fmtDist(D)} as the crow flies · ${Math.max(1, Math.round(D / 40 / 60))} min flight`;
  }
  guide(P) {
    if (!this.path || !this.dest) return;
    const d0 = this.dest;
    if (d0.follow) {
      const who = (this.players?.() || []).find(q => q.id === d0.follow);
      if (!who) { this.toast(`${d0.name} has left the city`, 2400); return this.clearRoute(); }
      if (Math.hypot(who.x - P.x, who.z - P.z) < (this.onFoot ? 6 : 14)) { this.say(`You've found ${d0.name}.`); this.toast(`🤝 You found ${d0.name}`, 2400); return this.clearRoute(); }
      if (Math.hypot(who.x - d0.x, who.z - d0.z) > 30 && performance.now() - (this.rerouteAt || 0) > 1500) { d0.x = who.x; d0.z = who.z; return this.reroute(true); }
      if (this.beacon) this.beacon.position.set(who.x, 45, who.z);
    }
    const car = this.drive.car;
    if (!this.onFoot && car?.flying) return this.guideAir(P, car);
    if (this.airNav) { this.airNav = false; if (this.ribbonMesh) this.ribbonMesh.visible = true; return this.reroute(true); }   // landed: back to road directions
    return this.guideRoad(P);
  }
  // road directions: next turn with its street (and A-road number), the turn after it, ETA with arrival time,
  // speed cameras on the way, and spoken prompts staged by distance
  guideRoad(P) {
    const pts = this.path, foot = this.onFoot && !this.remote, c = this.drive.car;
    let best = this.pidx || 0, bd = Infinity, prog = 0;
    for (let i = Math.max(0, (this.pidx || 0) - 1); i < Math.min(pts.length - 1, (this.pidx || 0) + 6); i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1], dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((P.x - ax) * dx + (P.z - az) * dz) / L)), d = Math.hypot(ax + dx * t - P.x, az + dz * t - P.z);
      if (d < bd) { bd = d; best = i; prog = t; }
    }
    this.pidx = best;
    if (bd > (foot ? 18 : 30) && performance.now() - (this.rerouteAt || 0) > 2500) return this.reroute();
    const seg = (i) => Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    let toEnd = seg(best) * (1 - prog); for (let i = best + 1; i < pts.length - 1; i++) toEnd += seg(i);
    // the next two turns
    const turns = []; let run = seg(best) * (1 - prog);
    for (let i = best + 1; i < pts.length - 1 && turns.length < 2; i++) {
      const a = [pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]], b = [pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]];
      const ang = Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]);
      if (Math.abs(ang) > 0.5) {
        const mid = [(pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2], L = C.locate(mid[0], mid[1]);
        turns.push({ i, at: run, dir: Math.abs(ang) > 2.6 ? 'u' : ang > 0 ? 'right' : 'left', slight: Math.abs(ang) < 1.1, street: L.street, ref: L.ref || '' });
      }
      run += seg(i);
    }
    const $ = this.$, arrive = toEnd < (foot ? 8 : 14);
    if (arrive) {
      const d = this.dest;
      if (!d.job) { this.say(`You have arrived at ${d.name}.`, true); this.toast(`🏁 You've arrived at ${d.name}`, 2400); this.clearRoute(); }
      else { $('lfDist').textContent = 'Here'; $('lfStep').textContent = C.JOBS[this.shift?.job]?.foot || foot ? 'Walk to the door' : 'Stop here'; }
      return;
    }
    const t0 = turns[0], onto = (t) => `onto ${t.street}${t.ref && !t.street.startsWith(t.ref) ? `, the ${t.ref}` : ''}`;
    const verb = (t) => t.dir === 'u' ? 'make a U-turn' : `turn ${t.slight ? 'slight ' : ''}${t.dir}`;
    const spokenDist = (d) => d >= 950 ? `${(Math.round(d / 100) / 10).toString().replace(/\.0$/, '')} kilometres` : `${Math.max(50, Math.round(d / 50) * 50)} metres`;
    let dist, html, arrow;
    if (t0 && t0.at < toEnd - 15) {
      dist = t0.at; arrow = t0.dir;
      html = `${t0.dir === 'u' ? 'Make a U-turn' : `Turn ${t0.slight ? 'slight ' : ''}${t0.dir}`} onto <b>${esc(t0.street)}</b>${t0.ref && !t0.street.startsWith(t0.ref) ? ` <em class="aref">${t0.ref}</em>` : ''}`;
      // voice: early warning, a reminder, then "now" (with "then…" when the next turn comes straight after)
      const sp = foot ? 1.5 : Math.max(8, c.speed), key = `${t0.i}${t0.dir}`, t1 = turns[1], soon = t1 && t1.at - t0.at < 140;
      const far = foot ? 120 : sp > 15 ? 600 : 350, mid = foot ? 40 : Math.max(120, sp * 7), now = foot ? 12 : Math.max(28, sp * 2.4);
      if (dist < far && dist > mid + 40 && !this.spoken.has(key + 'f')) { this.spoken.add(key + 'f'); this.say(`In ${spokenDist(dist)}, ${verb(t0)} ${onto(t0)}.`); }
      else if (dist < mid && dist > now + 15 && !this.spoken.has(key + 'm')) { this.spoken.add(key + 'm'); this.spoken.add(key + 'f'); this.say(`In ${spokenDist(dist)}, ${verb(t0)}${soon ? `, then ${verb(t1)}` : ''}.`); }
      else if (dist < now && !this.spoken.has(key + 'n')) { this.spoken.add(key + 'n'); this.spoken.add(key + 'm'); this.say(`${verb(t0).replace(/^./, m => m.toUpperCase())} ${dist < 15 ? 'now' : onto(t0)}${soon ? `. Then ${verb(t1)}` : ''}.`, true); }
    } else {
      const [lx, lz] = pts[pts.length - 2], [tx, tz] = pts[pts.length - 1], d = this.dest;
      const cr = (tx - lx) * (d.z - tz) - (tz - lz) * (d.x - tx);
      dist = toEnd; arrow = 'end';
      html = `<b>${esc(d.name)}</b>${Math.abs(cr) > 2 ? ` on your ${cr > 0 ? 'right' : 'left'}` : ''}`;
      if (dist < (foot ? 60 : 160) && !this.spoken.has('end')) { this.spoken.add('end'); this.say(`Your destination is ahead${Math.abs(cr) > 2 ? `, on the ${cr > 0 ? 'right' : 'left'}` : ''}.`); }
    }
    $('lfArrow').innerHTML = navArrow(arrow); $('lfDist').textContent = fmtDist(dist); $('lfStep').innerHTML = html; $('lfEta').textContent = '';
    // the turn after
    const t1 = turns[1], showThen = t0 && t1 && t1.at - t0.at < 320 && t0.at < toEnd - 15;
    $('nvThen').innerHTML = showThen ? `Then ${navArrow(t1.dir, 16)} <span>${t1.dir === 'u' ? 'U-turn' : t1.dir}</span>` : ''; this.show('nvThen', !!showThen);
    // ETA, arrival time and traffic: worked out once a second
    const now = performance.now();
    if (!this.etaAt || now - this.etaAt > 1000) {
      this.etaAt = now;
      let secs = 0, lights = 0, jam = 0;
      for (let i = best; i < pts.length - 1; i++) {
        const L = i === best ? seg(i) * (1 - prog) : seg(i), mx = (pts[i][0] + pts[i + 1][0]) / 2, mz = (pts[i][1] + pts[i + 1][1]) / 2;
        secs += foot ? L / 1.5 : L / (C.speedLimit(mx, mz) / 2.237 * 0.82);
        if (!foot && i > best) { const j = C.inJunction(pts[i][0], pts[i][1]); if (j && C.lightAt(j[0], j[1])) lights++; }
      }
      if (!foot) { for (const v of this.level.traffic) if (v.active) for (let i = best; i < Math.min(pts.length - 1, best + 8); i++) { const [ax, az] = pts[i], [bx, bz] = pts[i + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1, u = Math.max(0, Math.min(1, ((v.x - ax) * dx + (v.z - az) * dz) / L2)); if (Math.hypot(ax + dx * u - v.x, az + dz * u - v.z) < 9) { jam++; break; } } secs += lights * 8 + jam * 6; }
      const base = Math.max(1, toEnd / (foot ? 1.5 : 13)), level = foot ? 0 : (secs - base) / base;
      const arr = new Date(Date.now() + secs * 1000), hhmm = `${String(arr.getHours()).padStart(2, '0')}:${String(arr.getMinutes()).padStart(2, '0')}`;
      const min = Math.max(1, Math.round(secs / 60));
      $('nvMin').textContent = `${min} min`; $('nvMin').className = foot || level < 0.35 ? 'ok' : level < 0.8 ? 'slow' : 'jam';
      $('nvMeta').textContent = `${fmtDist(toEnd)} · ${hhmm}${foot ? ' · walking' : lights ? ` · ${lights} traffic light${lights > 1 ? 's' : ''}` : ''}${!foot && jam > 1 ? ' · busy' : ''}`;
      this.show('nvBar', true);
    }
    // speed cameras on the way
    if (!foot) {
      const cam = C.camsNear(P.x, P.z, 420).map(k => ({ k, d: Math.hypot(k.x - P.x, k.z - P.z), along: (k.x - P.x) * Math.sin(c.ry) + (k.z - P.z) * Math.cos(c.ry) })).filter(o => o.along > 0 && Math.abs((o.k.x - P.x) * Math.cos(c.ry) - (o.k.z - P.z) * Math.sin(c.ry)) < 14).sort((a, b) => a.d - b.d)[0];
      $('nvCam').textContent = cam ? `📸 Speed camera in ${fmtDist(cam.d)} · ${cam.k.limit} limit` : ''; this.show('nvCam', !!cam);
      if (cam && cam.d < 380 && !this.spoken.has('cam' + cam.k.x + cam.k.z)) { this.spoken.add('cam' + cam.k.x + cam.k.z); this.say(`Speed camera ahead. The limit is ${cam.k.limit}.`); }
    } else this.show('nvCam', false);
    this.beacon && (this.beacon.material.opacity = 0.16 + Math.sin(performance.now() / 300) * 0.06);
  }
  // a clear British voice, queued rather than cut off (except for "now" prompts)
  say(text, urgent) {
    if (!this.voice || !('speechSynthesis' in window)) return;
    try {
      const vs = speechSynthesis.getVoices();
      if (!this.voicePick || !vs.includes(this.voicePick)) {
        const pref = ['Google UK English Female', 'Microsoft Sonia', 'Microsoft Libby', 'Serena', 'Kate', 'Martha', 'Google UK English Male', 'Microsoft Ryan', 'Daniel', 'Arthur'];
        this.voicePick = pref.map(n => vs.find(v => v.name.includes(n))).find(Boolean) || vs.find(v => v.lang === 'en-GB') || vs.find(v => v.lang?.startsWith('en')) || null;
      }
      if (text === this.lastSaid && performance.now() - (this.lastSaidAt || 0) < 4000) return;
      this.lastSaid = text; this.lastSaidAt = performance.now();
      const u = new SpeechSynthesisUtterance(text); u.lang = 'en-GB'; u.rate = 1.0; u.pitch = 1; if (this.voicePick) u.voice = this.voicePick;
      if (urgent || speechSynthesis.pending) speechSynthesis.cancel();
      speechSynthesis.speak(u);
    } catch {}
  }

  // ---------- the rules of the road: limits, speed cameras, red lights, and the police ----------
  lawTick(dt) {
    const c = this.drive.car, driving = this.on && (!this.onFoot || this.remote) && !this.riding;
    const $ = this.$;
    if (!driving || c.flying) { this.show('limitSign', false); $('speedo')?.classList.remove('over'); this.policeTick(dt, null); return; }
    const limit = C.speedLimit(c.x, c.z), mph = c.speed * 2.237;
    $('limitNum').textContent = limit; this.show('limitSign', true);
    const over = mph > limit + 4; $('speedo')?.classList.toggle('over', over);
    this.overT = over ? (this.overT || 0) + dt : 0;
    if (this.overT > 3 && performance.now() - (this.overSaidAt || 0) > 25000) { this.overSaidAt = performance.now(); this.say(`You're over the speed limit. It's ${limit} here.`); }
    // speed cameras: flash when you pass one too fast
    for (const k of C.camsNear(c.x, c.z, 14)) {
      const rx = c.x - k.x, rz = c.z - k.z, onRoad = Math.abs(rx * k.dz - rz * k.dx) < 9, passing = Math.abs(rx * k.dx + rz * k.dz) < 5;
      const id = k.x + ',' + k.z;
      if (onRoad && passing && (this.camSeen?.get(id) || 0) < performance.now() - 30000) {
        (this.camSeen = this.camSeen || new Map()).set(id, performance.now());
        if (mph > k.limit + 3) this.offence('speeding', `Speed camera: ${Math.round(mph)} mph in a ${k.limit}`);
      }
    }
    // red lights: entering a junction against a red
    const j = C.inJunction(c.x, c.z), key = j ? j[0] + ',' + j[1] : null;
    if (key && key !== this.lastJn && c.speed > 3 && C.lightAt(j[0], j[1])) {
      if (C.lightState(j[0], j[1], c.vx, c.vz) === 'r') this.offence('redlight', 'You went through a red light');
    }
    this.lastJn = key;
    this.policeTick(dt, c);
  }
  offence(kind, text) {
    const f = this.$('camFlash'); f.classList.remove('on'); void f.offsetWidth; f.classList.add('on'); this.sfx.click?.();
    this.toast(`📸 ${text}`, 3200);
    if (this.police) { this.police.kinds.add(kind); return; }
    setTimeout(() => { if (!this.police && this.on) this.spawnPolice(kind); }, 1400);
  }
  spawnPolice(kind) {
    const c = this.drive.car, fx = Math.sin(c.ry), fz = Math.cos(c.ry);
    // appear on the road behind you
    let sx = c.x - fx * 160, sz = c.z - fz * 160;
    const r0 = C.map.snap(sx, sz); if (r0) { sx = r0.x; sz = r0.z; }
    const mesh = buildCar(1, '#f5f7fa');
    const bar = new THREE.Group(), blue = new THREE.MeshBasicMaterial({ color: 0x1e5bff, toneMapped: false }), red = new THREE.MeshBasicMaterial({ color: 0x1e5bff, toneMapped: false });
    const b1 = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.16, 0.32), blue), b2 = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.16, 0.32), red);
    b1.position.set(-0.32, 0, 0); b2.position.set(0.32, 0, 0); bar.add(b1, b2); bar.position.set(0, 1.62, -0.1); mesh.add(bar);
    // Battenburg sides: blue and yellow squares
    for (const s of [-1, 1]) for (let q = 0; q < 6; q++) { const sq = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.26, 0.5), new THREE.MeshStandardMaterial({ color: q % 2 ? 0x1e4bb8 : 0xf2d21b, roughness: 0.4 })); sq.position.set(s * 0.93, 0.72, -1.3 + q * 0.5); mesh.add(sq); }
    mesh.traverse(o => { if (o.isMesh) o.castShadow = true; });
    this.level.add(mesh);
    this.police = { mesh, b1, b2, blue, red, x: sx, z: sz, ry: c.ry, speed: 0, path: null, re: 0, t: 0, stopT: 0, kinds: new Set([kind]), far: 0 };
    this.show('policeBanner', true);
    this.say('Police. Pull over safely and stop.', true);
  }
  policeTick(dt, c) {
    const P = this.police; if (!P) return;
    P.t += dt;
    const car = this.drive.car, d = Math.hypot(car.x - P.x, car.z - P.z);
    // flashing lights and the siren
    const ph = Math.floor(P.t * 6) % 2; P.blue.color.setHex(ph ? 0x1e5bff : 0x0a1840); P.red.color.setHex(ph ? 0x0a1840 : 0x1e5bff);
    setSiren(P.done ? 0 : Math.max(0, 1 - d / 400));
    if (P.done) { P.doneT -= dt; if (P.doneT <= 0) this.endPolice(); return; }
    // drive towards you along the roads
    P.re -= dt;
    if (P.re <= 0 || !P.path) { P.re = 1.2; P.path = this.summonPath({ x: P.x, z: P.z }, { x: car.x, z: car.z }); P.pi = 1; }
    const want = d < 14 ? Math.min(car.speed, 4) : d < 40 ? Math.max(car.speed, 8) : Math.min(46, 14 + d * 0.12);
    P.speed += Math.max(-14 * dt, Math.min(9 * dt, want - P.speed));
    let move = P.speed * dt;
    while (move > 0 && P.path && P.pi < P.path.length) {
      const [tx, tz] = P.path[P.pi], dx = tx - P.x, dz = tz - P.z, L = Math.hypot(dx, dz);
      if (L <= move) { P.x = tx; P.z = tz; P.pi++; move -= L; } else { P.x += dx / L * move; P.z += dz / L * move; move = 0; }
      if (L > 0.3) { let a = Math.atan2(dx, dz) - P.ry; a = ((a % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI; P.ry += a * Math.min(1, dt * 6); }
    }
    if (d < 9) { const ax = P.x - car.x, az = P.z - car.z, L = Math.hypot(ax, az) || 1; P.x = car.x + ax / L * 9; P.z = car.z + az / L * 9; }   // never closer than a car's length
    P.mesh.position.set(P.x, 0, P.z); P.mesh.rotation.y = P.ry;
    // pulled over: stopped near the police (or got out)
    const stopped = (this.onFoot && !this.remote) || (car.speed < 1 && d < 40);
    P.stopT = stopped ? P.stopT + dt : 0;
    if (P.stopT > 2.2) return this.ticket(false);
    // got away: far for a while, or a long chase. The fine is posted to you
    P.far = d > 650 || car.flying ? P.far + dt : 0;
    if (P.far > 10 || P.t > 150) return this.ticket(true);
  }
  ticket(posted) {
    const P = this.police; if (!P || P.done) return;
    const chased = P.t > 25;                  // didn't stop straight away
    const item = chased || posted ? 'chase' : P.kinds.has('speeding') ? 'speeding' : 'redlight';
    const fine = C.SHOP_ITEMS.fines.find(f => f[0] === item);
    P.done = true; P.doneT = 4;
    this.show('policeBanner', false);
    this.payingFine = true; this.net.send({ t: 'spend', cat: 'fines', item });
    const what = [...P.kinds].map(k => k === 'speeding' ? 'speeding' : 'going through a red light').join(' and ');
    if (posted) { this.toast(`👮 The police lost you, but they know your number plate. A ${fine[2]} 🪙 fine for ${what} has been posted to you`, 4200); this.say('The police have posted you a fine.'); }
    else { this.toast(`👮 "You were stopped for ${what}. That's a ${fine[2]} coin fine${item === 'chase' ? ', and more for not stopping straight away' : ''}. Drive safely!"`, 4600); this.say(`You were stopped for ${what}. That's a ${fine[2]} coin fine. Drive safely.`); }
  }
  endPolice() { const P = this.police; if (!P) return; P.mesh.removeFromParent(); this.police = null; setSiren(0); this.show('policeBanner', false); }

  // ---------- minimap: the streets around you, your route and stops ----------
  drawMini(x, cv, players) {
    const tnow = performance.now(); if (this.miniAt && tnow - this.miniAt < 80) return; this.miniAt = tnow;
    const S = cv.width, P = this.pos(), span = this.onFoot ? 170 : 300 + Math.min(220, this.drive.car.speed * 8);
    if (!this.mapR) return;
    const toPx = this.mapR.draw(x, S, P.x, P.z, span, { labels: false });
    if (this.path) { x.strokeStyle = '#1a73e8'; x.lineWidth = 4; x.lineJoin = 'round'; x.lineCap = 'round'; x.beginPath(); this.path.forEach(([a, b], i) => { const [px, py] = toPx(a, b); i ? x.lineTo(px, py) : x.moveTo(px, py); }); x.stroke(); }
    x.fillStyle = '#80868b'; for (const t of this.level.traffic) if (t.active) { const [px, py] = toPx(t.x, t.z); x.fillRect(px - 1.5, py - 1.5, 3, 3); }
    for (const p of players) { const [px, py] = toPx(p.x, p.z); x.fillStyle = p.color; x.beginPath(); x.arc(px, py, 3.2, 0, 7); x.fill(); }
    x.font = '13px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    for (const s2 of C.TUBE) { const [px, py] = toPx(s2.x, s2.z); if (px > 0 && py > 0 && px < S && py < S) { x.fillStyle = '#dc241f'; x.beginPath(); x.arc(px, py, 5, 0, 7); x.fill(); x.fillStyle = '#0019a8'; x.fillRect(px - 7, py - 1.5, 14, 3); } }
    const h = this.home; if (h) { const [hx, hy] = toPx(h.x, h.z); if (hx > -8 && hy > -8 && hx < S + 8 && hy < S + 8) x.fillText('🏠', hx, hy); }
    if (this.parked) { const [px, py] = toPx(this.parked.x, this.parked.z); x.fillText('🚗', px, py); }
    if (this.dest) { let [dx, dy] = toPx(this.dest.x, this.dest.z); dx = Math.max(8, Math.min(S - 8, dx)); dy = Math.max(8, Math.min(S - 8, dy)); x.fillText('📍', dx, dy); }
    const ry = this.onFoot ? this.walker.ry : this.drive.car.ry;
    x.save(); x.translate(S / 2, S / 2); x.rotate(-ry + Math.PI); x.fillStyle = '#1a73e8'; x.strokeStyle = '#ffffff'; x.lineWidth = 2;
    x.beginPath(); x.moveTo(0, -7); x.lineTo(5, 5); x.lineTo(0, 2.5); x.lineTo(-5, 5); x.closePath(); x.stroke(); x.fill(); x.restore();
    x.fillStyle = 'rgba(60,64,67,.8)'; x.font = '600 10px sans-serif'; x.fillText('N', S / 2, 8);
  }
  // walking camera: behind and above you, steered by mouse or finger drag
  camera(dt) {
    if (this.remote) {
      const c = this.drive.car, cam = this.world.camera, fx = Math.sin(c.ry), fz = Math.cos(c.ry), y = Math.max(0, c.y);
      const P = this.remote.cam === 'chase' ? [c.x - fx * 8.5, y + 3.6, c.z - fz * 8.5, c.x + fx * 6, y + 1, c.z + fz * 6] : this.remote.cam === 'front' ? [c.x + fx * 2.5, y + 1, c.z + fz * 2.5, c.x + fx * 30, y + 0.8, c.z + fz * 30] : [c.x - fx * 2.7, y + 1.1, c.z - fz * 2.7, c.x - fx * 20, y + 0.2, c.z - fz * 20];
      const k = 1 - Math.exp(-dt * 10); this.remote.cp = this.remote.cp || P.slice();
      for (let i = 0; i < 6; i++) this.remote.cp[i] += (P[i] - this.remote.cp[i]) * (this.remote.cam === 'chase' ? k : 1);
      cam.position.set(this.remote.cp[0], this.remote.cp[1], this.remote.cp[2]); cam.lookAt(this.remote.cp[3], this.remote.cp[4], this.remote.cp[5]);
      if (this.world.sunDir) { this.world.sun.position.set(c.x + this.world.sunDir.x * 260, this.world.sunDir.y * 260, c.z + this.world.sunDir.z * 260); this.world.sun.target.position.set(c.x, 0, c.z); }
      return;
    }
    const w = this.walker; this.input.autoFollow(w.ry, w.speed || 0, dt);
    let pitch = Math.max(-0.35, Math.min(1.2, this.input.pitch ?? 0.3)), dist = this.input.zoom || 5.5;
    if (this.riding) { dist = Math.max(dist, 10); pitch = Math.max(0.12, pitch); }
    const I = this.inside;
    if (I) {
      pitch = Math.max(-0.1, Math.min(0.32, pitch));
      const yaw = this.input.yaw, ox = Math.sin(yaw) * Math.cos(pitch), oz = Math.cos(yaw) * Math.cos(pitch);
      const lx = w.x - I.ox, lz = w.z - I.oz, hw = I.I.W / 2 - 0.35, hd = I.I.D / 2 - 0.35;
      let m = Math.min(dist, 4.6);
      if (ox > 0.01) m = Math.min(m, (hw - lx) / ox); if (ox < -0.01) m = Math.min(m, (-hw - lx) / ox);
      if (oz > 0.01) m = Math.min(m, (hd - lz) / oz); if (oz < -0.01) m = Math.min(m, (-hd - lz) / oz);
      dist = Math.max(0.6, m);
    }
    this.world.follow({ x: w.x, y: w.y - 0.2, z: w.z }, this.input.yaw, pitch, dist, dt);
  }
  // ---------- remote driving: steer your parked car through its cameras, from wherever you are ----------
  remoteDrive(on) {
    const c = this.drive.car;
    if (on) {
      if (!this.onFoot || !this.parked || this.riding) return this.toast('Park and get out first, then drive it remotely from your phone', 2600);
      if (this.inside) this.goOut(true);
      if (this.summon) this.endSummon(false, '');
      this.show('summonCard', false);
      this.remote = { cam: 'chase', jx: 0, jy: 0, hold: 0 };
      this.level.extra = []; this.level.boxesAt = null;
      if (c.flying) { setFlying(c, false); this.drive.paintFly(); }
      document.body.classList.add('remote-driving'); this.show('remoteUI', true);
      this.$('rmTitle').textContent = `Driving your ${CARS[c.type]?.name || 'car'} remotely`; this.$('rmCam').textContent = '📷 Chase';
      this.toast(`🎮 You're driving your car remotely. ${document.body.classList.contains('touch') ? 'Use the joystick' : 'Use WASD or the joystick'}. Max ${REMOTE_MPH} mph`, 3000); this.sfx.click?.();
    } else if (this.remote) {
      this.remote = null; c.vx = c.vz = 0; c.speed = 0;
      this.parked = { x: c.x, z: c.z, ry: c.ry, type: c.type };
      this.level.extra = [{ x: c.x, z: c.z, hx: 1, hz: 2.4, ry: c.ry, top: 1.7 }]; this.level.boxesAt = null;
      document.body.classList.remove('remote-driving'); this.show('remoteUI', false);
      this.toast('🅿️ Parked. Your car stays where you left it', 2200);
    }
  }
  // controls for the car while you drive it remotely: the joystick, or keys / a controller
  remoteCtrl() {
    const R = this.remote, c = this.drive.car, k = this.input.drive();
    let throttle = -R.jy, steer = R.jx;
    if (Math.abs(R.jx) < 0.05 && Math.abs(R.jy) < 0.05) { throttle = k.throttle; steer = k.steer; }
    const cap = REMOTE_MPH / 2.237, fwd = c.vx * Math.sin(c.ry) + c.vz * Math.cos(c.ry);
    if (R.hold > 0) return { throttle: 0, steer: 0, brake: true, boost: false };
    if (fwd > cap && throttle > 0) throttle = 0;               // speed limit for remote driving
    if (fwd < -cap * 0.5 && throttle < 0) throttle = 0;
    return { throttle, steer: Math.max(-1, Math.min(1, steer)), brake: false, boost: false, up: false, down: false };
  }
  remoteTick() {
    const R = this.remote, c = this.drive.car, w = this.walker;
    if (R.hold > 0) R.hold -= 1 / 60;
    this.$('rmSpeed').textContent = Math.round(c.speed * 2.237);
    this.$('rmInfo').textContent = `${fmtDist(Math.hypot(c.x - w.x, c.z - w.z))} from you · 🔋 ${Math.round(this.battery * 100)}%`;
    if (this.battery <= 0.005) { this.remoteDrive(false); this.toast('🪫 Battery flat: remote driving stopped', 2600); }
  }

  // ---------- summoning your car: it drives (or flies) itself to you ----------
  summonTarget() {
    const w = this.walker, k = C.kerbOf({ x: w.x, z: w.z });
    return { x: k.x, z: k.z };
  }
  summonPath(c, t) {
    const nodes = Math.hypot(t.x - c.x, t.z - c.z) < 40 ? [] : C.route(c.x, c.z, t.x, t.z);
    const pts = [[c.x, c.z], ...nodes, [t.x, t.z]], out = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) { const a = out[out.length - 1], b = pts[i], d = pts[i + 1]; if (Math.abs((b[0] - a[0]) * (d[1] - b[1]) - (b[1] - a[1]) * (d[0] - b[0])) > 1) out.push(b); }
    out.push(pts[pts.length - 1]); return out;
  }
  // send your car somewhere on its own: same brain as summoning, but to a fixed place, and it parks there
  sendCar(p) {
    if (!p) return;
    if (!this.onFoot || !this.parked) return this.toast('Get out of your car first, then send it on its own', 2400);
    if (this.summon) this.endSummon(false, '');
    const k = p.kind === 'charger' || p.cat === 'supercharger' ? C.chargerBay(p) : C.kerbOf(p);
    const charge = p.kind === 'charger' || p.cat === 'supercharger';
    this.startSummon({ x: k.x, z: k.z, name: p.name, charge, at: p });
  }
  startSummon(to) {
    const c = this.drive.car, t = to ? { x: to.x, z: to.z } : this.summonTarget();
    if (this.inside) this.goOut(true);
    this.summon = { tgt: t, path: this.summonPath(c, t), pidx: 0, re: 2, ap: { final: { ...t, name: to?.name || 'you' }, mode: null, check: 0, stuck: 0, used: [], noCharge: true }, dist0: 0, wasFlying: !!c.flying, to };
    this.summon.dist0 = this.summonLeft();
    this.level.extra = []; this.level.boxesAt = null;
    this.$('smTitle').textContent = to ? `Your ${CARS[c.type]?.name || 'car'} is driving to ${to.name}` : `Your ${CARS[c.type]?.name || 'car'} is on its way`;
    this.show('summonCard', true); this.paintSummon();
    this.toast(to ? `📲 Sending your car to ${to.name}, ${fmtDist(this.summon.dist0)} away` : `📲 Summoning your car. It's ${fmtDist(this.summon.dist0)} away`, 2400); this.sfx.click?.();
    // live cameras in the card: one camera per frame, drawn before the main view
    const cvs = [...this.$('summonCard').querySelectorAll('canvas')]; let i = 0;
    const tick = () => {
      if (!this.summon) return;
      if (!this.$('summonCard').classList.contains('hidden')) { const cv = cvs[i++ % cvs.length]; try { this.world.snapshotTo(this.carCam(cv.dataset.cam), cv); } catch {} }
      this.world.beforeRender = tick;
    };
    this.world.beforeRender = tick;
  }
  summonLeft() {
    const S = this.summon, c = this.drive.car, pts = S.path;
    if (c.flying || S.ap.mode === 'air') return Math.hypot(S.tgt.x - c.x, S.tgt.z - c.z);
    let L = 0, i = S.pidx; const a = pts[i]; if (!a) return 0;
    L += Math.hypot(pts[Math.min(i + 1, pts.length - 1)][0] - c.x, pts[Math.min(i + 1, pts.length - 1)][1] - c.z);
    for (let k = i + 1; k < pts.length - 1; k++) L += Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]);
    return L;
  }
  // called every physics step while you're on foot and the car is coming
  summonCtrl(h) {
    const S = this.summon, c = this.drive.car, w = this.walker;
    // you moved: meet you where you are now
    S.re -= h;
    if (S.re <= 0 && !S.to) { S.re = 2; const t = this.summonTarget(); if (Math.hypot(t.x - S.tgt.x, t.z - S.tgt.z) > 25) { S.tgt = t; S.ap.final = { ...t, name: 'you' }; S.path = this.summonPath(c, t); S.pidx = 0; } }
    if (S.wasFlying && !c.flying) { S.path = this.summonPath(c, S.tgt); S.pidx = 0; }   // just landed: a fresh, short route
    S.wasFlying = !!c.flying;
    // progress along the route
    const pts = S.path; let best = S.pidx, bd = Infinity;
    for (let i = Math.max(0, S.pidx - 1); i < Math.min(pts.length - 1, S.pidx + 5); i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1], dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz || 1;
      const u = Math.max(0, Math.min(1, ((c.x - ax) * dx + (c.z - az) * dz) / L)), d = Math.hypot(ax + dx * u - c.x, az + dz * u - c.z);
      if (d < bd) { bd = d; best = i; }
    }
    S.pidx = best;
    if (bd > 30 && !c.flying) { S.path = this.summonPath(c, S.tgt); S.pidx = 0; }
    // drive it with the self-driving brain, on its own route
    const save = [this.path, this.pidx, this.dest, this.ap, this.auto];
    this.path = S.path; this.pidx = S.pidx; this.dest = { x: S.tgt.x, z: S.tgt.z, name: 'you' }; this.ap = S.ap; this.auto = true; this.summoning = true;
    let ctrl;
    try { ctrl = this.autoCtrl({ throttle: 0, steer: 0, brake: false, boost: false, up: false, down: false }, h); }
    finally { const still = this.auto; S.ap = this.ap || S.ap; [this.path, this.pidx, this.dest, this.ap, this.auto] = save; this.summoning = false; if (!still && this.summon && !S.done) S.gaveUp = true; }
    const d = Math.hypot(S.tgt.x - c.x, S.tgt.z - c.z);
    if (d < 14 && c.speed < 1.5 && !c.flying && c.y < 0.5) { this.endSummon(true); return { throttle: 0, steer: 0, brake: true, boost: false }; }
    if (S.gaveUp && c.speed < 0.5) { this.endSummon(false, '🚗 Your car couldn\u2019t find a way through. It\u2019s parked where it stopped'); }
    return ctrl || { throttle: 0, steer: 0, brake: true, boost: false };
  }
  paintSummon() {
    const S = this.summon; if (!S) return;
    const c = this.drive.car, left = this.summonLeft(), v = c.flying ? 38 : Math.max(10, c.speed * 0.7 + 6);
    const secs = left / v, eta = secs < 50 ? `${Math.max(5, Math.round(secs / 5) * 5)} s` : `${Math.round(secs / 60)} min`;
    this.$('smEta').textContent = `${c.flying ? '✈️ Flying' : '🤖 Driving'} at ${Math.round(c.speed * 2.237)} mph · ${fmtDist(left)} · arriving in about ${eta}`;
    this.$('smBar').style.width = `${Math.round(100 * Math.max(0, Math.min(1, 1 - left / Math.max(1, S.dist0))))}%`;
  }
  endSummon(arrived, msg) {
    const S = this.summon; if (!S) return; S.done = true;
    const c = this.drive.car;
    this.summon = null; this.world.beforeRender = null;
    c.vx = c.vz = 0; c.speed = 0;
    this.parked = { x: c.x, z: c.z, ry: c.ry, type: c.type };
    this.level.extra = [{ x: c.x, z: c.z, hx: 1, hz: 2.4, ry: c.ry, top: 1.7 }]; this.level.boxesAt = null;
    if (arrived && S.to) {
      if (S.to.charge && S.to.at) {
        const st = C.chargerBay(S.to.at);
        c.x = st.x; c.z = st.z; c.ry = st.ry; c.y = 0;
        this.parked = { x: c.x, z: c.z, ry: c.ry, type: c.type }; this.level.extra = [{ x: c.x, z: c.z, hx: 1, hz: 2.4, ry: c.ry, top: 1.7 }]; this.level.boxesAt = null;
      }
      this.$('smTitle').textContent = `Your car has parked at ${S.to.name}`;
      this.$('smEta').textContent = S.to.charge ? '⚡ It\u2019s charging. Summon it back any time' : 'Summon it back any time: press E or tap 🚗'; this.$('smBar').style.width = '100%';
      this.toast(S.to.charge ? `⚡ Your car is charging at ${S.to.name}` : `🅿️ Your car has parked at ${S.to.name}`, 3000); this.sfx.coin?.();
      setTimeout(() => { if (!this.summon) this.show('summonCard', false); }, 3200);
    } else if (arrived) {
      this.$('smTitle').textContent = 'Your car is here'; this.$('smEta').textContent = `${document.body.classList.contains('touch') ? 'Tap 🚗' : 'Press E'} to get in`; this.$('smBar').style.width = '100%';
      this.toast(`🚗 Your car is here. ${document.body.classList.contains('touch') ? 'Tap 🚗' : 'Press E'} to get in`, 2800); this.sfx.coin?.();
      setTimeout(() => { if (!this.summon) this.show('summonCard', false); }, 2600);
    } else { this.show('summonCard', false); if (msg !== '') this.toast(msg || '🛑 Your car has stopped. Summon it again any time', 2600); }
  }

  // ---------- riding in a friend's car ----------
  carLock() { return LS.get('pv-carlock', 'friends'); }       // 'friends' | 'ask' | 'locked'
  askRide(n) {
    if (this.riding || this.askingRide) return;
    this.askingRide = n.id; this.net.send({ t: 'car', k: 'ask', to: n.id });
    this.toast(`🚗 Asking ${n.who} if you can get in…`, 2400);
    clearTimeout(this.askT); this.askT = setTimeout(() => { if (this.askingRide === n.id) { this.askingRide = null; this.toast(`${n.who} didn't answer`, 2200); } }, 16000);
  }
  onCar(m) {
    if (!this.on) return;
    if (m.k === 'ask') {
      if ((this.onFoot && !this.parked) || this.riding) return this.net.send({ t: 'car', k: 'no', to: m.from, why: 'is not near their car' });
      const lock = this.carLock(), friend = !!this.isFriend?.(m.name);
      if (lock === 'locked') { this.toast(`🔒 ${m.name} tried to get in. Your car is locked`, 3000); this.sentryEvent(`${m.name} tried to open your locked car`, this.drive.car, m.from); return this.net.send({ t: 'car', k: 'no', to: m.from, why: 'has locked their car' }); }
      if (this.passengers.size >= 3) return this.net.send({ t: 'car', k: 'no', to: m.from, why: 'has a full car' });
      if (friend && !this.rideAsk) return this.letIn(m.from, m.name);
      if (lock === 'ask' && !this.rideAsk) {
        this.rideAsk = m; this.$('rideAskText').textContent = `🚗 ${m.name}${friend ? ' (friend)' : ''} wants to get in your car`; this.show('rideAsk', true); this.sfx.click?.();
        clearTimeout(this.rideAskT); this.rideAskT = setTimeout(() => this.answerRide(false), 15000);
        return;
      }
      return this.net.send({ t: 'car', k: 'no', to: m.from, why: friend ? 'is busy' : 'only lets friends in' });
    }
    if (m.k === 'visit') {
      if (this.rideAsk) return this.net.send({ t: 'car', k: 'visitno', to: m.from, why: 'is busy' });
      this.rideAsk = { ...m, visit: true }; this.$('rideAskText').textContent = `🏡 ${m.name}${this.isFriend?.(m.name) ? ' (friend)' : ''} is knocking at your door. Let them in?`;
      this.$('rideYes').textContent = 'Let them in'; this.show('rideAsk', true); this.sfx.click?.(); this.say(`${m.name} is at your door.`);
      clearTimeout(this.rideAskT); this.rideAskT = setTimeout(() => this.answerRide(false), 20000);
      return;
    }
    if (m.k === 'visitok' && this.knocking?.owner === m.from) { const p = this.knocking; this.knocking = null; clearTimeout(this.knockT); this.toast(`🏡 ${m.name} let you in`, 2000); return this.goIn({ ...p, allowed: true }); }
    if (m.k === 'visitno' && this.knocking?.owner === m.from) { this.knocking = null; clearTimeout(this.knockT); return this.toast(`🚪 ${m.name} ${m.why || "can't have visitors right now"}`, 2600); }
    if (m.k === 'ok' && this.askingRide === m.from) return this.startRide(m.from, m.name);
    if (m.k === 'no' && this.askingRide === m.from) { this.askingRide = null; return this.toast(`🚫 ${m.name} ${m.why || 'said no'}`, 2800); }
    if (m.k === 'leave' && this.passengers.has(m.from)) { this.passengers.delete(m.from); this.toast(`👋 ${m.name} got out`, 2000); return this.paintRideChip(); }
    if ((m.k === 'out' || m.k === 'kick') && this.riding?.id === m.from) return this.endRide(true, m.k === 'kick' ? `${m.name} asked you to get out` : `${m.name} got out, so you did too`);
  }
  letIn(id, name) {
    this.passengers.set(id, name); this.net.send({ t: 'car', k: 'ok', to: id });
    this.toast(`👋 ${name} got in your car`, 2400); this.sfx.click?.(); this.paintRideChip();
    if (this.$('carPane') && !this.$('phone').classList.contains('hidden')) this.paintCarPane();
  }
  answerRide(yes) {
    const m = this.rideAsk; if (!m) return;
    this.rideAsk = null; clearTimeout(this.rideAskT); this.show('rideAsk', false); this.$('rideYes').textContent = 'Let them in';
    if (m.visit) { this.net.send({ t: 'car', k: yes ? 'visitok' : 'visitno', to: m.from, why: yes ? undefined : 'didn\u2019t answer the door' }); if (yes) this.toast(`🏡 You let ${m.name} into your house`, 2200); return; }
    if (yes && (!this.onFoot || this.parked)) this.letIn(m.from, m.name); else this.net.send({ t: 'car', k: 'no', to: m.from, why: 'said no' });
  }
  startRide(id, name) {
    this.askingRide = null; clearTimeout(this.askT);
    if (this.inside) this.goOut(true);
    this.riding = { id, name };
    this.sentryArm();
    this.toast(`🚗 You're riding with ${name}. ${document.body.classList.contains('touch') ? 'Tap Get out' : 'Press E'} to get out`, 3200); this.sfx.click?.();
    this.paintRideChip();
  }
  rideStep() {
    const r = this.riding, t = this.rideTarget?.(r.id), w = this.walker;
    if (!t) return this.endRide(true, `${r.name} has left the city`);
    if (!t.driving) return this.endRide(true, `${r.name} got out, so you did too`);
    Object.assign(w, { x: t.x, y: Math.max(0, t.y) + 0.4, z: t.z, ry: t.ry, vx: 0, vz: 0, vy: 0, speed: 0, onGround: true });
  }
  endRide(quiet, msg) {
    const r = this.riding; if (!r) return;
    this.riding = null;
    if (!quiet) this.net.send({ t: 'car', k: 'leave', to: r.id });
    // step out onto the pavement side
    const w = this.walker, lx = Math.cos(w.ry), lz = -Math.sin(w.ry);
    let ox = w.x + lx * 2.3, oz = w.z + lz * 2.3;
    found: for (const s of [1, -1]) for (let d = 2.3; d <= 7.5; d += 0.5) { const px = w.x + s * lx * d, pz = w.z + s * lz * d; if (this.slabAt(px, pz) > 0) { ox = px; oz = pz; break found; } }
    Object.assign(w, { x: ox, z: oz, y: this.slabAt(ox, oz), vx: 0, vz: 0, vy: 0, onGround: true });
    this.toast(msg || '🚪 You got out', 2400);
    this.paintRideChip();
  }
  paintRideChip() {
    const el = this.$('rideChip');
    const txt = this.riding ? `🚗 Riding with ${this.riding.name}` : this.passengers.size ? `👥 ${[...this.passengers.values()].join(', ')}` : '';
    el.textContent = txt; this.show('rideChip', !!txt);
  }

  // ---------- car cameras ----------
  camsTick() {
    const c = this.drive.car, el = this.$('carCams');
    if (!el || !c) return;
    const driving = !this.onFoot && !this.riding && this.on;
    const fwd = c.vx * Math.sin(c.ry) + c.vz * Math.cos(c.ry);
    const all = driving && LS.get('pv-cams', false) && this.world.qualityKey !== 'saver';
    const rear = driving && !all && LS.get('pv-rearcam', true) && fwd < -0.4;
    const mode = all ? 'all' : rear ? 'rear' : null;
    if (mode !== this.camMode) {
      this.camMode = mode; el.classList.toggle('hidden', !mode); el.classList.toggle('rear-only', mode === 'rear');
      this.world.extraViews = mode ? () => this.renderCams() : null;
    }
  }
  carCam(which, src = this.drive.car) {
    this.camObjs = this.camObjs || {};
    const K = this.camObjs[which] || (this.camObjs[which] = new THREE.PerspectiveCamera(which === 'rear' ? 100 : 75, 16 / 9, 0.1, 900));
    const fx = Math.sin(src.ry), fz = Math.cos(src.ry), lx = fz, lz = -fx, y = Math.max(0, src.y || 0);
    const at = (f, l, h) => [src.x + fx * f + lx * l, y + h, src.z + fz * f + lz * l];
    const P = { front: [at(2.55, 0, 0.95), at(30, 0, 0.8)], rear: [at(-2.7, 0, 1.0), at(-20, 0, 0.1)], left: [at(0.7, 1.2, 1.05), at(-22, 4, 0.8)], right: [at(0.7, -1.2, 1.05), at(-22, -4, 0.8)] }[which];
    K.position.set(...P[0]); K.lookAt(...P[1]);
    return K;
  }
  renderCams() {
    const views = [];
    for (const f of this.$('carCams').querySelectorAll('figure')) {
      if (f.offsetParent === null) continue;
      const r = f.getBoundingClientRect(); if (r.width < 10) continue;
      views.push({ cam: this.carCam(f.dataset.cam), x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) });
    }
    if (views.length) this.world.renderViews(views);
  }

  // ---------- Sentry Mode: your parked car keeps watch ----------
  sentryArm() { this.sentrySeen.clear(); this.sentryNew = 0; }
  sentryTick() {
    if (!LS.get('pv-sentry', true) || !this.parked || this.remote || !(this.onFoot || this.riding)) return;
    const car = this.parked, now = performance.now();
    const seen = (key, text, who, cool = 25000) => { if (now - (this.sentrySeen.get(key) || -1e9) < cool) return; this.sentrySeen.set(key, now); this.sentryEvent(text, car, who); };
    for (const q of this.players?.() || []) { if (q.id === this.riding?.id || q.detached) continue; const d = Math.hypot(q.x - car.x, q.z - car.z); if (d < 4.5) seen('p' + q.id, q.walking ? `${q.name} walked up to your car` : `${q.name} drove right up to your car`, q); }
    (this.level.traffic || []).forEach((v, i) => { if (v.active && Math.hypot(v.x - car.x, v.z - car.z) < 3) seen('t' + i, v.kind === 'bus' ? 'A bus brushed past your car' : 'A car came very close to your car', v, 40000); });
    for (const [i, p] of (this.level.peds?.list || []).entries()) if (p.i >= 0 && Math.hypot(p.x - car.x, p.z - car.z) < 1.4) { seen('w' + i, 'Someone stopped right next to your car', p, 90000); break; }
  }
  // record it: a still from the car camera that faces them
  sentryEvent(text, car, who) {
    const tx = who?.x ?? car.x + Math.sin(car.ry || 0) * 5, tz = who?.z ?? car.z + Math.cos(car.ry || 0) * 5;
    const ang = Math.atan2(tx - car.x, tz - car.z) - (car.ry || 0), a = ((ang % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
    const which = Math.abs(a) < Math.PI / 4 ? 'front' : Math.abs(a) > Math.PI * 3 / 4 ? 'rear' : a > 0 ? 'left' : 'right';
    const cam = this.carCam(which, { x: car.x, y: 0, z: car.z, ry: car.ry || 0 });
    cam.lookAt(tx, 1, tz);
    const item = { at: new Date(), text, cam: which, img: null };
    this.sentry.unshift(item); if (this.sentry.length > 12) this.sentry.pop();
    const prev = this.world.beforeRender;
    this.world.beforeRender = () => { this.world.beforeRender = prev; try { item.img = this.world.snapshot(cam); } catch {} if (!this.$('phone').classList.contains('hidden')) this.paintCarPane(); prev?.(); };
    if (this.parked && (this.onFoot || this.riding)) this.sentryNew++;
    this.toast(`🛡️ Sentry Mode: ${text}`, 2800); this.sfx.click?.();
  }
  sentryReport() {
    if (this.sentryNew > 0) this.toast(`🛡️ ${this.sentryNew} Sentry ${this.sentryNew === 1 ? 'recording' : 'recordings'} while you were away. See 📱 Car`, 3600);
    this.sentryNew = 0;
  }
  paintCarPane() {
    const lock = this.carLock(), opt = (v, icon, t, sub) => `<button class="car-opt${lock === v ? ' on' : ''}" data-lock="${v}" aria-pressed="${lock === v}"><b>${icon} ${t}</b><small>${sub}</small></button>`;
    const tog = (k, d, t, sub) => `<label class="car-tog"><input type="checkbox" data-set="${k}"${LS.get(k, d) ? ' checked' : ''}><span><b>${t}</b><small>${sub}</small></span></label>`;
    const pas = [...this.passengers.entries()];
    let live = this.parked && (this.onFoot || this.riding)
      ? `<button class="btn primary" data-x="watch">📹 Watch my car live</button><div id="phCams" class="ph-cams hidden">${['front', 'rear', 'left', 'right'].map(c => `<figure><canvas data-cam="${c}" width="320" height="180"></canvas><figcaption>${c[0].toUpperCase() + c.slice(1)}</figcaption></figure>`).join('')}</div>`
      : '';
    if (live) live = `<h3 class="ph-h">Your car, live</h3>` + live;
    let html = live + `<h3 class="ph-h">Who can get in</h3><div class="car-opts">
      ${opt('friends', '🤝', 'Friends', 'Friends get straight in. Others can\u2019t')}
      ${opt('ask', '✋', 'Ask me', 'Friends get straight in. Anyone else has to ask')}
      ${opt('locked', '🔒', 'Locked', 'Nobody else gets in')}</div>`;
    html += `<h3 class="ph-h">Passengers</h3>` + (this.riding ? `<p class="hint">You're riding in ${esc(this.riding.name)}'s car. <button class="btn" data-x="getout">Get out</button></p>`
      : pas.length ? `<ul class="car-pas">${pas.map(([id, n]) => `<li>👤 ${esc(n)} <button class="btn" data-kick="${id}">Ask to get out</button></li>`).join('')}</ul>`
      : `<p class="hint">Nobody's in your car. Friends can walk up to it while you're in it and get in.</p>`);
    if (!live) html += `<p class="hint">Park and walk away, and you can watch your car's cameras live from here.</p>`;
    if (this.parked && this.onFoot && !this.riding) html += `<h3 class="ph-h">Send it somewhere</h3><div class="pl-acts"><button class="btn" data-x="sendhome">🏠 Send it home</button><button class="btn" data-x="sendcharge">⚡ Send it to charge</button><button class="btn" data-x="summon">📲 Bring it to me</button><button class="btn primary" data-x="remote">🎮 Drive it remotely</button></div><p class="hint">Or search for any place in 📱 Maps and tap 🚗 Send car.</p>`;
    html += `<h3 class="ph-h">Self-driving</h3>${tog('pv-ap-lawful', true, '🚦 Keep to the speed limits and stop at red lights', 'Switch off to drive flat out (the police may fine you)')}`;
    html += `<h3 class="ph-h">Cameras</h3>${tog('pv-cams', false, '📹 Show all four cameras', 'Front, rear and both sides, live while you drive')}${tog('pv-rearcam', true, '🔙 Rear camera when reversing', 'Comes on by itself when you back up')}`;
    html += `<h3 class="ph-h">Sentry Mode</h3>${tog('pv-sentry', true, '🛡️ Sentry Mode', 'Your parked car watches while you\u2019re away, and records a still if anyone gets close')}`;
    html += this.sentry.length ? `<ul class="sentry-list">${this.sentry.map(e => `<li>${e.img ? `<img src="${e.img}" alt="${esc(e.cam)} camera still">` : '<i class="sentry-pending">📹</i>'}<div><b>${esc(e.text)}</b><small>${e.at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · ${e.cam} camera</small></div></li>`).join('')}</ul><button class="btn" data-x="clear">Clear recordings</button>` : `<p class="hint">No recordings yet. Sentry Mode starts when you park and walk away.</p>`;
    const el = this.$('carPane'); el.innerHTML = html;
    el.querySelectorAll('[data-lock]').forEach(b => b.onclick = () => { LS.set('pv-carlock', b.dataset.lock); this.paintCarPane(); });
    el.querySelectorAll('[data-set]').forEach(b => b.onchange = () => { LS.set(b.dataset.set, b.checked); this.camMode = undefined; });
    el.querySelectorAll('[data-kick]').forEach(b => b.onclick = () => { const id = b.dataset.kick; this.net.send({ t: 'car', k: 'kick', to: id }); this.passengers.delete(id); this.paintRideChip(); this.paintCarPane(); });
    el.querySelector('[data-x="getout"]')?.addEventListener('click', () => { this.show('phone', false); this.endRide(); });
    el.querySelector('[data-x="clear"]')?.addEventListener('click', () => { this.sentry = []; this.paintCarPane(); });
    el.querySelector('[data-x="sendhome"]')?.addEventListener('click', () => { this.show('phone', false); this.sendCar({ ...this.home, name: 'your home', side: this.home.side }); });
    el.querySelector('[data-x="sendcharge"]')?.addEventListener('click', () => { const P = this.parked, ch = C.placesNear(P.x, P.z, 'supercharger', 1, 60)[0]; this.show('phone', false); if (ch) this.sendCar(ch); else this.toast('No Supercharger found nearby', 2000); });
    el.querySelector('[data-x="summon"]')?.addEventListener('click', () => { this.show('phone', false); this.startSummon(); });
    el.querySelector('[data-x="remote"]')?.addEventListener('click', () => { this.show('phone', false); this.remoteDrive(true); });
    el.querySelector('[data-x="watch"]')?.addEventListener('click', (e) => { const on = !this.camView; this.phoneCams(on); e.target.textContent = on ? '⏹ Stop watching' : '📹 Watch my car live'; });
    if (this.camView) { this.phoneCams(true); const wb = el.querySelector('[data-x="watch"]'); if (wb) wb.textContent = '⏹ Stop watching'; }
  }

  // ---------- going inside buildings ----------
  fade(fn) {
    let f = this.$('lfFade'); if (!f) { f = document.createElement('div'); f.id = 'lfFade'; document.body.appendChild(f); }
    f.classList.add('on'); setTimeout(() => { fn(); this.world.camTarget?.set(this.walker.x, this.walker.y + 1.4, this.walker.z); setTimeout(() => f.classList.remove('on'), 120); }, 220);
  }
  goIn(p) {
    if (p.kind === 'friendhome' && !p.allowed) return this.knock(p);
    const kind = roomKind(p);
    if (!kind) return this.enter(p);
    if (!this.onFoot) this.action(true);
    if (!this.onFoot || this.inside || this.goingIn) return;
    this.goingIn = true;
    this.fade(() => {
      this.goingIn = false;
      const qk = this.world.qualityKey, I = buildInterior(p, { low: qk === 'saver', hq: qk === 'ultra', cars: CARS.length, cat: p.cat });
      const ox = p.x, oz = p.z; I.group.position.x = ox; I.group.position.z = oz;
      if (kind === 'cardealer') CARS.forEach((k, i) => { const m = buildCar(i, ['#e9edf2', '#c0392b', '#1f2937', '#2463b6'][i % 4]); m.position.set(-I.W / 2 + I.W * (i + 0.5) / CARS.length, 0.12, -I.D / 2 + 6); m.rotation.y = 0.6; m.traverse(o => { if (o.isMesh) o.castShadow = true; }); I.group.add(m); I.boxes.push({ x: m.position.x, z: m.position.z, hx: 1.9, hz: 1.9, top: 1.6 }); });
      this.level.add(I.group);
      const w = this.walker;
      const wb = new Map(), wboxes = I.boxes.map(b => { const w2 = { ...b, x: b.x + ox, z: b.z + oz, top: b.top + INSIDE_Y }; wb.set(b, w2); return w2; });
      for (const s of I.spots) if (s.prop) s.wprop = wb.get(s.prop);
      this.inside = { p, I, ox, oz, Y: INSIDE_Y, boxes: wboxes, from: { x: w.x, y: w.y, z: w.z, ry: w.ry }, light: [this.world.sun.intensity, this.world.hemi.intensity], fog: this.world.scene.fog ? [this.world.scene.fog.near, this.world.scene.fog.far] : null };
      if (this.world.scene.fog) { this.world.scene.fog.near = 400; this.world.scene.fog.far = 900; }
      this.inside.env = this.world.scene.environmentIntensity; this.inside.envMap = this.world.scene.environment;
      if (qk !== 'saver') { this.world.scene.environment = this.world.roomEnv(); this.world.scene.environmentIntensity = 0.32; } else this.world.scene.environmentIntensity = 0.12;
      this.world.sun.intensity *= 0.18; this.world.hemi.intensity *= 0.15;
      Object.assign(w, { x: ox + I.spawn.x, z: oz + I.spawn.z, y: INSIDE_Y, vx: 0, vz: 0, vy: 0, ry: I.spawn.ry, onGround: true });
      this.input.yaw = 0; this.input.pitch = 0.22;
      document.body.classList.add('indoors'); this.hideNav = true;
      this.toast(`${p.icon || '🚪'} You're inside ${p.name}`, 2200); this.sfx.click?.();
    });
  }
  goOut(now) {
    const I = this.inside; if (!I) return;
    const done = () => {
      I.I.group.removeFromParent(); I.I.group.traverse(o => { if (o.isMesh) { o.geometry?.dispose?.(); o.material?.map?.dispose(); o.material?.dispose?.(); } });
      [this.world.sun.intensity, this.world.hemi.intensity] = I.light;
      if (I.env != null) { this.world.scene.environmentIntensity = I.env; this.world.scene.environment = I.envMap; }
      if (this.sitting) this.sitting = null;
      if (this.basket?.length) { this.toast('🧺 You put the things in your basket back on the shelves', 2600); this.basket = []; this.paintBasket(); }
      if (I.fog && this.world.scene.fog) [this.world.scene.fog.near, this.world.scene.fog.far] = I.fog;
      const w = this.walker; Object.assign(w, { ...I.from, vx: 0, vz: 0, vy: 0, ry: I.from.ry + Math.PI, onGround: true });
      this.input.yaw = w.ry + Math.PI;
      this.inside = null; this.near = null; this.show('lfPrompt', false);
      document.body.classList.remove('indoors');
    };
    if (now) return done();
    this.fade(done);
  }
  // ---------- office work: a little screen for each task ----------
  openWork(task) {
    const T = C.OFFICE_TASKS.find(t => t[0] === task) || C.OFFICE_TASKS[0], co = this.inside?.p.company || 'the company';
    let m = this.$('workModal');
    if (!m) { m = document.createElement('div'); m.id = 'workModal'; m.className = 'modal'; m.innerHTML = `<div class="card work-card" role="dialog" aria-modal="true" aria-labelledby="wkTitle"><button class="close" id="wkClose" aria-label="Close">✕</button><h2 id="wkTitle"></h2><p class="hint" id="wkSub"></p><div id="wkBody"></div><div class="wk-bar"><i id="wkBar"></i></div><button class="btn primary" id="wkDone" disabled>Hand it in</button></div>`; document.body.appendChild(m); m.querySelector('#wkClose').onclick = () => m.classList.add('hidden'); }
    m.classList.remove('hidden');
    const $ = (id) => m.querySelector('#' + id), body = $('wkBody'), done = $('wkDone');
    $('wkTitle').textContent = `${T[1]} ${T[2]}`; $('wkSub').textContent = `${co} · take your time, your manager checks it`;
    let prog = 0; const set = (v) => { prog = Math.min(1, v); $('wkBar').style.width = `${Math.round(prog * 100)}%`; done.disabled = prog < 1; if (prog >= 1) done.focus(); };
    set(0);
    done.onclick = () => { m.classList.add('hidden'); this.sfx.coin?.(); this.toast('📤 Sent to your manager', 1600); this.net.send({ t: 'job', a: 'arrive' }); };
    const typing = (el, n, cb) => { let k = 0; el.textContent = ''; const txt = 'Thanks for getting in touch. I\u2019ve looked into this and it\u2019s all sorted now. Best wishes'; const iv = setInterval(() => { k += 3; el.textContent = txt.slice(0, k); if (k >= txt.length) { clearInterval(iv); cb(); } }, 60); };
    if (task === 'emails') {
      const mails = [['Sam (Finance)', 'Invoices for March'], ['Priya', 'Lunch on Friday?'], ['Client: Acme Ltd', 'Delivery date'], ['IT Helpdesk', 'Password reset'], ['Boss', 'Quick question']];
      body.innerHTML = `<ul class="wk-mail">${mails.map((x, i) => `<li><span><b>${x[0]}</b><small>${x[1]}</small></span><button class="btn" data-i="${i}">Reply</button><em class="wk-type" id="wkT${i}"></em></li>`).join('')}</ul>`;
      let left = mails.length;
      body.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { b.disabled = true; b.textContent = 'Typing…'; typing(body.querySelector('#wkT' + b.dataset.i), 0, () => { b.textContent = 'Sent ✓'; left--; set(1 - left / mails.length); }); });
    } else if (task === 'report') {
      body.innerHTML = `<p>Tap <b>Type</b> (or press any key) to write the report.</p><pre class="wk-doc" id="wkDoc"></pre><button class="btn" id="wkType">⌨️ Type</button>`;
      const txt = 'SALES REPORT\nSales this quarter went up by 12%, thanks to the new\nelectric scooters. The north office did best. Next quarter we plan to\nopen two more shops and hire a new team in Camden.';
      let k = 0; const step = () => { k = Math.min(txt.length, k + 6); $('wkDoc').textContent = txt.slice(0, k); set(k / txt.length); };
      $('wkType').onclick = step; m.onkeydown = (e) => { if (e.key.length === 1) step(); };
    } else if (task === 'bug') {
      const lines = ['function addPoints(score, points) {', '  if (points < 0) return score;', '  let total = score + points;', '  if (total = 100) celebrate();', '  return total;', '}'];
      body.innerHTML = `<p>One line has a bug. Tap it to fix it.</p><pre class="wk-code">${lines.map((l, i) => `<button data-l="${i}">${esc(l)}</button>`).join('')}</pre><p class="hint" id="wkMsg"></p>`;
      body.querySelectorAll('[data-l]').forEach(b => b.onclick = () => {
        if (+b.dataset.l === 3) { b.textContent = '  if (total === 100) celebrate();'; b.classList.add('ok'); $('wkMsg').textContent = 'Fixed! Running the tests…'; let t = 0; const iv = setInterval(() => { t += 0.1; set(t); if (t >= 1) { clearInterval(iv); $('wkMsg').textContent = '✅ All 24 tests pass'; } }, 300); }
        else { b.classList.add('no'); $('wkMsg').textContent = 'That line looks fine. Look for a single = where it should check ==='; }
      });
    } else if (task === 'call') {
      const Q = [['"Hi, when will my order arrive?"', ['By Thursday', 'Never!', 'Ask someone else']], ['"Can I change the colour to blue?"', ['Of course, no problem', 'No', 'Why blue?']], ['"Thanks, you\u2019ve been really helpful!"', ['You\u2019re welcome, have a lovely day', 'Bye', '…']]];
      let q = 0; const show = () => { if (q >= Q.length) { body.innerHTML = '<p>📞 Call ended. The client was very happy.</p>'; return; } body.innerHTML = `<p class="wk-q">${Q[q][0]}</p><div class="wk-opts">${Q[q][1].map((o, i) => `<button class="btn" data-o="${i}">${o}</button>`).join('')}</div>`; body.querySelectorAll('[data-o]').forEach(b => b.onclick = () => { if (+b.dataset.o === 0) { q++; set(q / Q.length); show(); } else { b.disabled = true; this.toast('📞 Hmm, maybe be a bit friendlier', 1600); } }); };
      show();
    } else if (task === 'logo') {
      const pick = { shape: null, colour: null, word: null };
      body.innerHTML = `<div class="wk-logo"><div class="wk-prev" id="wkPrev">?</div><div><p>Shape</p><div class="wk-opts">${['●', '■', '▲', '★'].map(x => `<button class="btn" data-k="shape" data-v="${x}">${x}</button>`).join('')}</div><p>Colour</p><div class="wk-opts">${['#e63946', '#2a9d8f', '#3a6ff7', '#f4a261'].map(x => `<button class="btn sw" data-k="colour" data-v="${x}" style="background:${x}" aria-label="colour ${x}"></button>`).join('')}</div><p>Name</p><div class="wk-opts">${[co.split(',')[0], 'Bolt', 'Zing'].map(x => `<button class="btn" data-k="word" data-v="${esc(x)}">${esc(x)}</button>`).join('')}</div></div></div>`;
      body.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { pick[b.dataset.k] = b.dataset.v; const p2 = $('wkPrev'); p2.innerHTML = `<span style="color:${pick.colour || '#555'};font-size:48px">${pick.shape || '?'}</span><b>${esc(pick.word || '')}</b>`; set(Object.values(pick).filter(Boolean).length / 3); });
    } else {
      body.innerHTML = `<p>🗓️ The meeting is about next month's plans. Nod along and take notes.</p><div class="wk-opts"><button class="btn" id="wkNod">🙂 Nod</button><button class="btn" id="wkNote">📝 Take a note</button></div><ul class="wk-notes" id="wkNotes"></ul>`;
      const notes = ['New office plants', 'Team lunch on Friday', 'Launch date: next month', 'Hire two more people', 'Fix the coffee machine'];
      let n = 0; const tick = () => { n++; set(n / 8); };
      $('wkNod').onclick = tick; $('wkNote').onclick = () => { $('wkNotes').insertAdjacentHTML('beforeend', `<li>${notes[n % notes.length]}</li>`); tick(); };
    }
  }
  // offices: ride the lift between the lobby and a floor of desks (and back)
  changeFloor() {
    const I = this.inside; if (!I) return;
    const p = I.p, up = !p.floor, n = up ? 2 + Math.floor(Math.random() * Math.max(2, (p.floors || 12) - 2)) : 0;
    this.goOut(true);
    this.goIn({ ...p, floor: n });
    this.toast(up ? `🛗 Floor ${n} · ${p.company}` : '🛗 Ground floor · reception', 2000);
    this.sfx.click?.();
  }
  // a friend's house: knock, and they choose whether to let you in
  knock(p) {
    if (this.knocking) return;
    this.knocking = p; this.net.send({ t: 'car', k: 'visit', to: p.owner });
    this.toast(`🚪 Knock knock… waiting for ${p.who} to answer`, 2600); this.sfx.click?.();
    clearTimeout(this.knockT); this.knockT = setTimeout(() => { if (this.knocking === p) { this.knocking = null; this.toast(`Nobody came to the door. ${p.who} might be busy`, 2600); } }, 20000);
  }
  sitDown(s) {
    const I = this.inside, st = s.wprop ? { x: s.wprop.x, z: s.wprop.z } : { x: I.ox + s.seat.x, z: I.oz + s.seat.z };
    this.sitting = { ...st, ry: s.seat.ry, y: I.Y + s.seat.y, lie: !!s.seat.lie, prop: s.wprop };
    this.input.yaw = s.seat.ry + Math.PI; this.sfx.click?.();
  }
  standUp() {
    const st = this.sitting; if (!st) return; this.sitting = null;
    const w = this.walker; Object.assign(w, { x: st.x + Math.sin(st.ry) * 0.85, z: st.z + Math.cos(st.ry) * 0.85, y: this.inside ? this.inside.Y : 0, vy: 0 });
  }
  paintBasket() {
    const b = this.basket || [], el = this.$('basketChip');
    el.textContent = b.length ? `🧺 ${b.length} · ${b.reduce((a, x) => a + x.price, 0)} 🪙` : ''; this.show('basketChip', !!b.length);
  }
  payBasket() {
    const b = this.basket || [];
    if (!b.length) return this.toast('🧺 Your basket is empty. Pick something off the shelves first', 2400);
    if (this.paying) return;
    this.paying = b.length; this.paid = []; this.payItems = b.slice(); for (const it of b) this.net.send({ t: 'spend', cat: it.cat, item: it.id });
    this.basket = []; this.paintBasket();
  }

  // ---------- your bag: everything you buy ----------
  bag() { return LS.get('pv-bag', {}); }
  addBag(m, cat) {
    const bag = this.bag(), k = m.item; bag[k] = bag[k] || { name: m.name, fx: m.fx, n: 0 }; bag[k].n++; LS.set('pv-bag', bag);
    if (!this.$('phone').classList.contains('hidden') && !this.$('bagPane').closest('section').classList.contains('hidden')) this.paintBagPane();
  }
  useBag(k) {
    const bag = this.bag(), it = bag[k]; if (!it) return;
    const now = Date.now(), kind = this.inside?.I.kind, park = !!C.locate(this.pos().x, this.pos().z).park;
    const USE = {
      ticket: () => kind === 'cinema' ? '🎬 You hand over your ticket and settle in for the film' : null,
      map: () => { this.openPhone('maps'); return '🗺️ You open the A–Z'; },
      kite: () => park ? '🪁 You fly your kite high over the park' : null,
      flowers: () => '💐 They smell lovely',
      novel: () => '📖 You read a chapter. Whodunnit?', comic: () => '💥 Ka-pow! A great read',
      teddy: () => '🧸 A big cuddle', rccar: () => '🏎️ You whizz it round in circles', loaf: () => '🍞 Still warm',
      popcorn: () => '🍿 Crunch', snacks: () => '🥨 Road-trip snacks: sorted',
    };
    let msg;
    if (it.fx === 'run') { this.buffs.run = now + 3 * 60e3; LS.set('pv-buffs', this.buffs); msg = `😋 ${it.name}. You run faster for 3 minutes`; }
    else if (USE[k]) { msg = USE[k](); if (msg === null) return this.toast(k === 'ticket' ? '🎟️ Use your ticket inside a cinema' : '🪁 Take your kite to a park', 2400); }
    else msg = `✨ You use the ${it.name.toLowerCase()}`;
    const keep = ['map', 'kite', 'teddy', 'rccar', 'novel', 'comic', 'flowers'].includes(k);
    if (!keep) { it.n--; if (it.n <= 0) delete bag[k]; LS.set('pv-bag', bag); }
    this.toast(msg, 2600); this.sfx.click?.(); this.paintBagPane();
  }
  paintBagPane() {
    const bag = Object.entries(this.bag()), ICON = { flatwhite: '☕', croissant: '🥐', hotchoc: '🍫', sausageroll: '🌭', doughnut: '🍩', loaf: '🍞', meal: '🥪', snacks: '🥨', flowers: '💐', margherita: '🍕', pepperoni: '🍕', fishchips: '🐟', chips: '🍟', novel: '📕', comic: '📗', map: '🗺️', ticket: '🎟️', popcorn: '🍿', kite: '🪁', teddy: '🧸', rccar: '🏎️', cone: '🍦', sundae: '🍨' };
    const verb = (k, it) => it.fx === 'run' ? (/coffee|white|choc/i.test(it.name) ? 'Drink' : 'Eat') : 'Use';
    this.$('bagPane').innerHTML = bag.length
      ? `<h3 class="ph-h">Your bag</h3><ul class="bag-list">${bag.map(([k, it]) => `<li><span class="bag-ico">${ICON[k] || '🛍️'}</span><span><b>${esc(it.name)}</b><small>${it.n > 1 ? `× ${it.n}` : ''}${it.fx === 'run' ? `${it.n > 1 ? ' · ' : ''}Run faster for 3 min` : ''}</small></span><button class="btn" data-use="${k}">${verb(k, it)}</button></li>`).join('')}</ul>`
      : `<p class="hint">Your bag is empty. Everything you buy in the city's shops ends up here.</p>`;
    this.$('bagPane').querySelectorAll('[data-use]').forEach(b => b.onclick = () => this.useBag(b.dataset.use));
  }
  // ---------- live car cameras on your phone ----------
  phoneCams(on) {
    this.camView = on && !!this.parked;
    const el = this.$('phCams'); if (!el) return;
    el.classList.toggle('hidden', !this.camView);
    if (!this.camView) { this.world.beforeRender = null; return; }
    const cvs = [...el.querySelectorAll('canvas')]; let i = 0;
    const tick = () => {
      if (!this.camView || this.$('phone').classList.contains('hidden') || el.closest('section').classList.contains('hidden')) { this.camView = false; el.classList.add('hidden'); this.world.beforeRender = null; this.level.boxesAt = null; return; }
      const c = this.parked, cv = cvs[i % cvs.length]; i++;
      try { this.world.snapshotTo(this.carCam(cv.dataset.cam, { x: c.x, y: 0, z: c.z, ry: c.ry }), cv); } catch {}
      this.world.beforeRender = tick;
    };
    this.world.beforeRender = tick;
  }
  useSpot(s) {
    const I = this.inside; if (!I) return;
    const p = I.p;
    if (s.act === 'exit') return this.goOut();
    if (s.act === 'menu') return this.enter(p);
    if (s.act === 'stand') return this.standUp();
    if (s.act === 'work') return this.openWork(s.task);
    if (s.act === 'lift') return this.changeFloor();
    if (s.act === 'reception') return this.toast(`💬 "Here's a visitor pass for ${p.company}. Take the lift up to any floor!"`, 3000);
    if (s.act === 'meeting') { this.sitDown({ ...s, seat: { x: s.x + 0.6, z: s.z + 1.3, ry: 0, y: 0.48 } }); return this.toast(['🗓️ "Right, next slide please…"', '🗓️ "Let\u2019s take that offline."', '🗓️ "Can everyone see my screen?"'][Math.floor(Math.random() * 3)], 2600); }
    if (s.act === 'post') return this.toast(['📬 No post for you today', '📬 A leaflet for a pizza place', '📬 Someone else\u2019s parcel. You leave it be'][Math.floor(Math.random() * 3)], 2200);
    if (s.act === 'concierge') return this.toast(`💬 "Morning! Lovely day. Let me know if you're expecting a delivery."`, 2600);
    if (s.act === 'flatlift') return this.toast('🛗 The lift needs a resident\u2019s fob. Knock on a friend\u2019s door instead', 2600);
    if (s.act === 'notice') return this.toast(['📌 "Bin day is Tuesday"', '📌 "Summer party on the roof terrace!"', '📌 "Lost: one grey cat, answers to Biscuit"'][Math.floor(Math.random() * 3)], 2600);
    if (s.act === 'menu' && p.kind === 'friendhome') return this.toast(`🏡 This is ${p.who}'s home. Make yourself comfortable`, 2400);
    if (s.act === 'sit') return this.sitDown(s);
    if (s.act === 'tv') { const on = I.I.fx.tv?.(); this.toast(on ? [globalThis.LL ? '📺 London Live News is on' : '📺 PARTYVERSE News is on', '📺 The football is on. Nil-nil', '📺 A cooking show. Now you\u2019re hungry'][Math.floor(Math.random() * 3)] : '📺 TV off', 2200); this.sfx.click?.(); return; }
    if (s.act === 'lights') { const on = I.I.fx.lights(); this.toast(on ? '💡 Lights on' : '🌑 Lights off', 1400); this.sfx.click?.(); return; }
    if (s.act === 'brew') { this.brewing = true; I.I.fx.steam?.(); this.net.send({ t: 'spend', cat: 'cafe', item: 'flatwhite' }); this.toast('☕ The machine hisses…', 1600); return; }
    if (s.act === 'pick' || s.act === 'fridge') {
      if (s.act === 'fridge') s.open?.();
      const cat = C.SHOP_ITEMS[I.I.shopCat] ? I.I.shopCat : (I.I.kind === 'books' ? 'books' : 'supermarket');
      const list = C.SHOP_ITEMS[cat].filter(x => !['tow', 'tokens', 'session'].includes(x[0])); const it = list[Math.floor(Math.random() * list.length)];
      this.basket = this.basket || []; if (this.basket.length >= 8) return this.toast('🧺 Your basket is full. Pay at the till first', 2200);
      this.basket.push({ cat, id: it[0], name: it[1], price: it[2] }); this.paintBasket(); this.sfx.click?.();
      return this.toast(`🧺 ${it[1]} (${it[2]} 🪙) in your basket. Pay at the till`, 2200);
    }
    if (s.act === 'pay') return this.payBasket();
    if (s.act === 'arcade') { this.arcading = true; this.net.send({ t: 'spend', cat: 'arcade', item: 'tokens' }); return; }
    if (s.act === 'cook') { this.buffs.run = Date.now() + 3 * 60e3; LS.set('pv-buffs', this.buffs); return this.toast(['🍳 Beans on toast. You run faster for 3 minutes', '🍳 A fry-up. You run faster for 3 minutes', '🍳 Pasta for one. You run faster for 3 minutes'][Math.floor(Math.random() * 3)], 2600); }
    if (s.act === 'rest' && s.seat) { this.sitDown(s); return this.placeAction('rest', p); }
    if (s.act.startsWith('car:')) { const i = +s.act.slice(4); this.drive.setType(i); this.toast(`🚗 Your ${CARS[i].name} is waiting outside`, 2400); return; }
    this.placeAction(s.act, p);
  }
  speedLabel() { return this.onFoot ? `${(this.walker.speed * MPH).toFixed(0)}` : null; }
}
