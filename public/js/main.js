// PARTYVERSE client: menu, hub, rounds, bots, networking glue.
import * as THREE from 'three';
import { World } from './world.js';
import { Net } from './net.js';
import { Input } from './input.js';
import { Body, step, separate } from './physics.js';
import { Character, EMOTES } from './character.js';
import { FX } from './fx.js';
import { fontsReady } from './fonts.js';
import { initTheme, THEMES, currentTheme, setTheme, currentGfx, setGfx } from './theme.js';
initTheme();
import { usePower, poundImpact, applyFx, playFx, tickPower } from './powers.js';
import { LEVELS, INFO } from './levels/index.js';
import { initAudio, sfx, setMuted } from './audio.js';
import { angleLerp } from './util.js';
import { sanitizeAvatar, randomAvatar, levelFromXp, xpForLevel, findItem, abilitiesOf, powerOf, POWERS, QUESTS } from './catalog.js';
import { COIN_SPOTS } from './levels/coinspots.js';
import { Auth } from './auth.js';
import { AvatarEditor } from './editor.js';

const $ = (id) => document.getElementById(id);
const world = new World($('game'));
const input = new Input(world.canvas);
const net = new Net();

// ---------------- profile ----------------
// Guests keep a local profile (free items only); signed-in players use their Appwrite profile.
const saved = JSON.parse(localStorage.getItem('pv-guest') || '{}');
const profile = {
  name: saved.name || 'Guest' + Math.floor(Math.random() * 9000 + 1000),
  avatar: sanitizeAvatar(saved.avatar || randomAvatar()),
};
const saveProfile = () => localStorage.setItem('pv-guest', JSON.stringify(profile));
const auth = new Auth();
let account = null;          // server-confirmed profile when signed in
const dotColor = (p) => p?.avatar?.shirtColor || '#999';

// ---------------- game state ----------------
const G = {
  mode: 'menu',          // menu | wait | hub | round | results | podium
  room: null,
  level: null,
  round: null,
  avatars: new Map(),    // id -> { char, target, speed, flags, visible }
  bots: new Map(),       // id -> { id, body, skill, mem, stuck, status }
  myStatus: 'hub',       // hub | alive | finished | out | spectator
  spectate: null,
  sendTimer: 0,
  hitMemo: new Map(),    // attackerId -> Set(targetIds) during a dive
  sentTiles: new Set(),
  levelLoadedAt: 0,
  lastCount: null,
  winnerId: null,
};
const me = { body: new Body(), char: new Character({ avatar: profile.avatar, showName: false }) };
world.scene.add(me.char.root);
const fx = new FX(world.scene, world.mobile);
world.setQuality(currentGfx());
me.body.powerCd = 0;
const isHost = () => G.room && G.room.hostId === net.id;
const playerInfo = (id) => G.room?.players.find(p => p.id === id);
const myName = () => account ? account.username : profile.name;
const nameOf = (id) => id === net.id ? myName() : (playerInfo(id)?.name || '???');

// ---------------- level management ----------------
function loadLevel(id, seed = 1) {
  if (G.level) G.level.dispose();
  G.level = new LEVELS[id](world.scene, seed);
  G.level.id = id;
  G.level.now = () => net.serverNow();
  G.level.fx = fx;
  G.bomb = { holders: new Set(), fuseAt: 0 };
  if (G.level.bomb) G.level.bomb.holders = G.bomb.holders;
  G.scores = new Map(); G.coinPending = new Set(); G.tagAt = new Map();
  world.setTheme(...G.level.theme);
  G.levelLoadedAt = performance.now();
  G.sentTiles.clear();
}

function ensureAvatar(p) {
  if (p.id === net.id) return null;
  let a = G.avatars.get(p.id);
  if (!a) {
    a = { char: new Character({ name: p.name, avatar: p.avatar, level: p.level, verified: p.verified }), target: null, speed: 0, flags: 1, visible: false };
    world.scene.add(a.char.root);
    a.char.root.visible = false;
    G.avatars.set(p.id, a);
  } else a.char.setLook(p);
  return a;
}
function pruneAvatars() {
  const ids = new Set((G.room?.players || []).map(p => p.id));
  for (const [id, a] of G.avatars) if (!ids.has(id)) { a.char.dispose(); G.avatars.delete(id); }
}
function snapAvatar(id, s) {
  const a = G.avatars.get(id);
  if (!a) return;
  a.target = { x: s.x, y: s.y, z: s.z, ry: s.ry || 0, a: 1 };
  a.char.root.position.set(s.x, s.y, s.z);
}

// ---------------- UI: menu ----------------
function buildMenu() {
  $('nameInput').value = profile.name;
  $('nameInput').addEventListener('input', (e) => { profile.name = e.target.value.trim().slice(0, 16) || 'Guest'; saveProfile(); sendHello(); });
  const openEditor = () => { initAudio(); sfx.click(); editor.open(currentAvatar()); };
  $('btnAvatar').onclick = openEditor;
  $('btnAvatar2').onclick = openEditor;
  $('btnBoard').onclick = showLeaderboard;
  document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => show(b.dataset.close, false));
  // auth modal
  let mode = 'signin';
  const setMode = (m) => {
    mode = m;
    document.querySelectorAll('#authTabs .tab').forEach(t => t.classList.toggle('sel', t.dataset.mode === m));
    show('authNameRow', m === 'signup');
    $('authSubmit').textContent = m === 'signup' ? 'Create account' : 'Sign in';
    $('authPass').autocomplete = m === 'signup' ? 'new-password' : 'current-password';
    $('authError').textContent = '';
  };
  document.querySelectorAll('#authTabs .tab').forEach(t => t.onclick = () => setMode(t.dataset.mode));
  G.openAuth = (m = 'signin') => { setMode(m); show('authModal', true); setTimeout(() => (m === 'signup' ? $('authName') : $('authEmail')).focus(), 50); };
  $('authForm').onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('authSubmit'); btn.disabled = true; $('authError').textContent = '';
    try {
      if (mode === 'signup') {
        const name = $('authName').value.trim();
        if (name.length < 2) throw new Error('Pick a display name (2+ characters).');
        await auth.signUp(name, $('authEmail').value.trim(), $('authPass').value);
      } else await auth.signIn($('authEmail').value.trim(), $('authPass').value);
      show('authModal', false); $('authPass').value = '';
      await sendAuth();
    } catch (err) { $('authError').textContent = err.message; }
    btn.disabled = false;
  };
  const go = (msg) => () => { initAudio(); sfx.click(); sendHello(); net.send(msg); };
  $('btnQuick').onclick = () => go({ t: 'quick', mode: G.quickMode })();
  $('btnCreate').onclick = go({ t: 'create' });
  $('btnJoin').onclick = () => { const code = $('codeInput').value.trim().toUpperCase(); if (code.length === 4) go({ t: 'join', code })(); else toast('Enter a 4-letter room code'); };
  $('codeInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btnJoin').click(); });
  const qs = new URLSearchParams(location.search).get('room');
  if (qs) $('codeInput').value = qs.toUpperCase();

  $('btnLeave').onclick = () => { net.send({ t: 'leave' }); };
  $('btnCopy').onclick = () => {
    const url = `${location.origin}/play?room=${G.room.code}`;
    navigator.clipboard?.writeText(url).then(() => toast('Invite link copied!'), () => toast(url));
  };
  $('btnStart').onclick = () => { initAudio(); net.send({ t: 'start' }); };
  $('playlist').onchange = (e) => net.send({ t: 'settings', playlist: e.target.value });
  $('fillBots').onchange = (e) => net.send({ t: 'settings', fillBots: e.target.checked });
  $('btnMute').onclick = () => { G.muted = !G.muted; setMuted(G.muted); $('btnMute').textContent = G.muted ? '🔇' : '🔊'; };
  // ---- marquee bulbs around the logo (the one ambient animation) ----
  const mq = $('marquee');
  const per = [9, 3, 9, 3];   // top, right, bottom, left
  let k = 0;
  per.forEach((n, side) => {
    for (let i = 0; i < n; i++) {
      const b = document.createElement('i'); b.className = 'bulb';
      const f = (i + 0.5) / n;
      const [x, y] = side === 0 ? [f, 0] : side === 1 ? [1, f] : side === 2 ? [1 - f, 1] : [0, 1 - f];
      b.style.left = `${x * 100}%`; b.style.top = `${y * 100}%`;
      b.style.animationDelay = `${(k++ % 2) * 0.6}s`;
      mq.appendChild(b);
    }
  });
  // ---- lineup board ----
  const ll = $('lineupList');
  for (const [id, g] of Object.entries(INFO)) {
    const li = document.createElement('li');
    li.style.setProperty('--game', g.color);
    li.innerHTML = `<span class="gi">${g.icon}</span><span class="gn"></span><span class="type-badge ${g.type}">${g.type === 'race' ? 'Race' : g.type === 'score' ? 'Score' : 'Survival'}</span>`;
    li.querySelector('.gn').textContent = g.name;
    li.title = g.desc;
    ll.appendChild(li);
  }
  // ---- mode picker for Quick Play ----
  G.quickMode = (() => { try { return localStorage.getItem('pv-mode') || 'show'; } catch { return 'show'; } })();
  const paintModes = () => $('modePick').querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.mode === G.quickMode)));
  $('modePick').querySelectorAll('button').forEach(b => b.onclick = () => { G.quickMode = b.dataset.mode; try { localStorage.setItem('pv-mode', G.quickMode); } catch {} paintModes(); sfx.click(); });
  const qm = new URLSearchParams(location.search).get('mode');
  if (qm && ['show', 'races', 'survival', 'chaos'].includes(qm)) G.quickMode = qm;
  paintModes();
  // ---- settings: theme + graphics ----
  const tg = $('themeGrid');
  const paintThemes = () => tg.querySelectorAll('.theme-opt').forEach(b => b.classList.toggle('sel', b.dataset.t === document.documentElement.dataset.theme));
  for (const t of THEMES) {
    const b = document.createElement('button'); b.className = 'theme-opt'; b.dataset.t = t.id;
    b.innerHTML = `<span class="sws">${t.swatch.map(c => `<i style="background:${c}"></i>`).join('')}</span><span></span>`;
    b.lastChild.textContent = t.name;
    b.onclick = () => { setTheme(t.id); paintThemes(); sfx.click(); };
    tg.appendChild(b);
  }
  const gfxHints = { auto: 'Auto picks the best setting for this device.', high: 'Sharpest picture and full shadows. Uses more battery.', low: 'Lower resolution, no shadows or clouds. Smoother on older phones.' };
  const paintGfx = () => { const g = currentGfx(); $('gfxSeg').querySelectorAll('button').forEach(b => b.classList.toggle('sel', b.dataset.gfx === g)); $('gfxHint').textContent = gfxHints[g]; };
  $('gfxSeg').querySelectorAll('button').forEach(b => b.onclick = () => { world.setQuality(setGfx(b.dataset.gfx)); paintGfx(); sfx.click(); });
  $('btnSettings').onclick = () => { paintThemes(); paintGfx(); show('settingsModal', true); };
  // ---- emotes ----
  const tray = $('emoteTray');
  EMOTES.forEach((e, i) => {
    const b = document.createElement('button');
    b.innerHTML = `${e.icon}<small>${i + 1} ${e.name}</small>`;
    b.onclick = () => doEmote(i);
    b.addEventListener('touchend', (ev) => { ev.preventDefault(); doEmote(i); });
    tray.appendChild(b);
  });
  $('btnEmote').addEventListener('click', () => show('emoteTray', $('emoteTray').classList.contains('hidden')));
  $('powerHud').addEventListener('click', () => { input.powerPressed = true; });
  // ---- mobile / tablet ----
  $('btnChat').addEventListener('click', () => {
    document.body.classList.add('chatting');
    const ci = $('chatInput'); ci.classList.remove('hidden'); ci.focus();
  });
  $('chatInput').addEventListener('blur', () => setTimeout(() => { document.body.classList.remove('chatting'); $('chatInput').classList.add('hidden'); }, 150));
  $('chatInput').placeholder = input.isTouch ? 'Type a message…' : 'Press Enter to chat';
  const fsOk = document.fullscreenEnabled || document.webkitFullscreenEnabled;
  const updateFs = () => show('btnFull', !!fsOk && document.body.classList.contains('touch') && !document.fullscreenElement);
  $('btnFull').onclick = async () => {
    try {
      const el = document.documentElement;
      await (el.requestFullscreen ? el.requestFullscreen({ navigationUI: 'hide' }) : el.webkitRequestFullscreen());
      await screen.orientation?.lock?.('landscape').catch(() => {});
    } catch { /* user can still play windowed */ }
    updateFs();
  };
  document.addEventListener('fullscreenchange', updateFs);
  addEventListener('touchstart', () => { initAudio(); updateFs(); }, { once: true, passive: true });
  updateFs();
  $('btnLobbyToggle').onclick = () => {
    const c = document.querySelector('.lobby-card'); c.classList.toggle('collapsed');
    $('btnLobbyToggle').textContent = c.classList.contains('collapsed') ? '▸' : '▾';
  };
  world.canvas.addEventListener('click', () => { initAudio(); if (G.mode === 'round' && G.myStatus !== 'alive') nextSpectate(); });
}
const sendHello = () => net.send({ t: 'hello', name: profile.name, avatar: currentAvatar() });
const currentAvatar = () => account ? account.avatar : profile.avatar;
// Apply the equipped items' abilities to the local player and show them in the HUD.
function refreshAbilities() {
  const st = abilitiesOf(currentAvatar());
  me.body.stats = st.list.length ? st : null;
  const el = $('abilities');
  el.innerHTML = '';
  for (const a of st.list) {
    const c = document.createElement('span'); c.className = 'chip'; c.title = a.desc;
    c.textContent = `${a.icon} ${a.name}`; el.appendChild(c);
  }
  show('abilities', st.list.length > 0 && G.mode !== 'menu');
  G.myPower = powerOf(currentAvatar());
  const P = POWERS[G.myPower];
  $('powerHud').querySelector('.ico').textContent = P.icon;
  $('powerHud').querySelector('.nm').textContent = P.name;
  $('powerHud').title = P.desc;
  $('btnPower').querySelector('.ico').textContent = P.icon;
}

// ---------- feed, emotes, quests ----------
function addFeed(text) {
  const el = document.createElement('div'); el.textContent = text;
  const f = $('feed'); f.appendChild(el);
  while (f.children.length > 5) f.firstChild.remove();
  setTimeout(() => el.remove(), 6000);
}
function doEmote(i) {
  me.char.emote(i); sfx.emote();
  net.send({ t: 'emote', e: i });
  show('emoteTray', false);
}
function renderQuests() {
  const box = $('questBox');
  const q = account?.quests;
  if (!q || !q.list) { show('questBox', false); return; }
  box.innerHTML = '<h4>Daily quests</h4>';
  for (const it of q.list) {
    const Q = QUESTS[it.id]; if (!Q) continue;
    const row = document.createElement('div'); row.className = 'q' + (it.done ? ' done' : '');
    row.innerHTML = `<span class="nm"></span><span class="bar"><i style="width:${Math.round(it.n / Q.goal * 100)}%"></i></span><span class="rw">${it.done ? '✓' : `${it.n}/${Q.goal}`} · 🪙${Q.reward}</span>`;
    row.querySelector('.nm').textContent = Q.name;
    box.appendChild(row);
  }
  show('questBox', true);
}
async function sendAuth() {
  if (!auth.user) return;
  try { net.send({ t: 'auth', jwt: await auth.jwt() }); }
  catch (e) { toast('Could not start your session. Please sign in again.'); await auth.signOut(); renderAccount(); }
}
async function signOut() {
  await auth.signOut();
  account = null;
  net.send({ t: 'logout', avatar: profile.avatar });
  me.char.setLook({ avatar: profile.avatar });
  renderAccount();
  refreshAbilities();
  toast('Signed out');
}

const access = () => account
  ? { signedIn: true, owned: account.owned, level: account.level, coins: account.coins }
  : { signedIn: false, owned: [], level: 1, coins: 0 };
const editor = new AvatarEditor({
  getAccess: access,
  onPreview: (av) => me.char.setLook({ avatar: av }),
  onSave: (av) => {
    sfx.qualify();
    if (account) net.send({ t: 'saveAvatar', avatar: av });
    else { profile.avatar = sanitizeAvatar(av); saveProfile(); sendHello(); refreshAbilities(); toast('Avatar saved on this device. Sign in to keep it everywhere.'); }
  },
  onBuy: (slot, id) => net.send({ t: 'buy', slot, id }),
  onSignIn: () => G.openAuth('signup'),
});

function renderAccount() {
  const el = $('account');
  show('guestName', !account);
  if (!auth.enabled) { el.innerHTML = '<div class="guest">Playing as guest<small>Accounts are not set up on this server yet.</small></div>'; return; }
  if (!account) {
    el.innerHTML = `<div class="guest">${auth.user ? 'Signing you in…' : 'Playing as guest'}<small>Sign in to save your avatar, earn coins and XP, and unlock shop items.</small></div>
      <div class="acts"><button class="btn primary" id="accIn">Sign in</button><button class="btn" id="accUp">Create account</button></div>`;
    $('accIn').onclick = () => G.openAuth('signin');
    $('accUp').onclick = () => G.openAuth('signup');
  } else {
    const lvl = account.level, base = xpForLevel(lvl), next = xpForLevel(lvl + 1);
    const pct = Math.round((account.xp - base) / (next - base) * 100);
    el.innerHTML = `<div class="who"><span class="lvl">Lv ${lvl}</span><span class="nm"></span><span class="verified">✔</span></div>
      <div class="xpbar"><div style="width:${pct}%"></div></div>
      <div class="stats"><span>🪙 ${account.coins}</span><span>🏆 ${account.wins} wins</span><span>🎮 ${account.shows} shows</span><span>✅ ${account.qualified} qualified</span></div>
      <div class="acts"><button class="btn" id="accRename">Rename</button><button class="btn" id="accOut">Sign out</button></div>`;
    el.querySelector('.nm').textContent = account.username;
    $('accOut').onclick = signOut;
    $('accRename').onclick = () => {
      const n = prompt('New display name (2-16 characters)', account.username);
      if (n && n.trim().length >= 2) net.send({ t: 'rename', name: n.trim() });
    };
  }
  renderQuests();
  const w = $('wallet');
  w.textContent = account ? `🪙 ${account.coins} · Lv ${account.level}` : '';
  show('wallet', !!account && G.mode !== 'menu');
}

async function showLeaderboard() {
  show('lbModal', true);
  const ol = $('lbList');
  ol.innerHTML = '<li>Loading…</li>';
  try {
    const rows = await fetch('/api/leaderboard').then(r => r.json());
    ol.innerHTML = '';
    if (!Array.isArray(rows) || !rows.length) { ol.innerHTML = '<li>No winners yet. Be the first!</li>'; return; }
    rows.forEach(r => {
      const li = document.createElement('li');
      li.textContent = r.name;
      const sp = document.createElement('span'); sp.textContent = `🏆 ${r.wins} · Lv ${r.level}`;
      li.appendChild(sp); ol.appendChild(li);
    });
  } catch { ol.innerHTML = '<li>Leaderboard unavailable.</li>'; }
}

let toastTimer;
function toast(text, ms = 2200) {
  const t = $('toast'); t.textContent = text; t.classList.remove('hidden');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), ms);
}
let bannerTimer;
function banner(text, cls = '', ms = 1400) {
  const b = $('banner');
  b.textContent = text; b.className = 'banner ' + cls;
  void b.offsetWidth; // restart animation
  clearTimeout(bannerTimer);
  if (ms) bannerTimer = setTimeout(() => b.classList.add('hidden'), ms);
}
const hideBanner = () => $('banner').classList.add('hidden');
const show = (id, on) => $(id).classList.toggle('hidden', !on);

function renderLobby() {
  const r = G.room;
  if (!r) return;
  $('roomCode').textContent = r.code;
  $('roomKind').textContent = r.public ? 'Public room' : 'Private room';
  const list = $('playerList');
  list.innerHTML = '';
  r.players.filter(p => !p.bot || r.state !== 'lobby').forEach(p => {
    const li = document.createElement('li');
    li.innerHTML = `<span class="dot" style="background:${dotColor(p)}"></span><span></span><span class="tagx"></span>`;
    li.children[1].textContent = p.name + (p.id === net.id ? ' (you)' : '');
    li.children[2].textContent = [p.verified ? `Lv ${p.level}` : '', p.id === r.hostId ? '★ host' : '', p.bot ? 'BOT' : '', p.wins ? `🏆${p.wins}` : ''].filter(Boolean).join(' ');
    list.appendChild(li);
  });
  show('hostControls', isHost() && !r.public && r.state === 'lobby');
  $('playlist').value = r.playlist;
  $('fillBots').checked = r.fillBots;
}
function lobbyStatusText() {
  const r = G.room;
  if (!r) return '';
  if (r.state !== 'lobby') return 'Show in progress…';
  if (r.public) {
    if (r.autoStartAt) return `Show starts in ${Math.max(0, Math.ceil((r.autoStartAt - net.serverNow()) / 1000))}s`;
    return 'Waiting for players…';
  }
  return isHost() ? "You're the host. Pick a mode or a single game, then press Start." : 'Waiting for the host to start…';
}

// ---------------- chat ----------------
function addChat(m) {
  const d = document.createElement('div');
  if (m.sys) { d.className = 'sys'; d.textContent = m.text; }
  else { const b = document.createElement('b'); b.style.color = m.color; b.textContent = m.name + ': '; d.append(b, document.createTextNode(m.text)); }
  const log = $('chatLog');
  log.appendChild(d);
  while (log.children.length > 8) log.firstChild.remove();
}
addEventListener('keydown', (e) => {
  const ci = $('chatInput');
  if (e.key === 'Enter' && G.mode !== 'menu') {
    if (ci.classList.contains('hidden')) { ci.classList.remove('hidden'); ci.focus(); input.keys.clear(); }
    else { if (ci.value.trim()) net.send({ t: 'chat', text: ci.value.trim() }); ci.value = ''; ci.classList.add('hidden'); ci.blur(); document.body.classList.remove('chatting'); }
    e.preventDefault();
  } else if (e.key === 'Escape') { ci.value = ''; ci.classList.add('hidden'); ci.blur(); document.body.classList.remove('chatting'); }
  else if (e.code === 'KeyF' && document.activeElement !== ci && G.mode === 'round' && G.myStatus !== 'alive') nextSpectate();
});

// ---------------- modes ----------------
function enterHub() {
  G.mode = 'hub';
  G.round = null;
  G.myStatus = 'hub';
  clearBots();
  loadLevel('hub', 7);
  const sp = G.level.spawn(Math.floor(Math.random() * 10));
  me.body.teleport(sp.x, sp.y, sp.z, sp.ry);
  me.char.root.visible = true;
  me.char.crown(false);
  for (const a of G.avatars.values()) a.char.crown(false);
  input.enabled = true;
  show('menu', false); show('lobby', true); show('hud', false); show('intro', false); show('results', false); show('podium', false); show('chat', true);
  hideBanner();
  show('special', false); show('emoteTray', false);
  renderLobby();
  renderAccount();
  refreshAbilities();
  // small touch screens: keep the lobby card out of the joystick's way (tap ▸ to expand)
  if (input.isTouch && (innerWidth <= 700 || innerHeight <= 500)) {
    document.querySelector('.lobby-card').classList.add('collapsed'); $('btnLobbyToggle').textContent = '▸';
  }
}
function enterMenu() {
  G.mode = 'menu';
  G.room = null;
  clearBots();
  for (const a of G.avatars.values()) a.char.dispose();
  G.avatars.clear();
  loadLevel('hub', 7);
  me.body.teleport(0, 1, 0, 0);
  show('menu', true); show('lobby', false); show('hud', false); show('intro', false); show('results', false); show('podium', false); show('chat', false);
  hideBanner();
  renderAccount();
}
function clearBots() { G.bots.clear(); G.hitMemo.clear(); }

function startRound(m) {
  G.mode = 'round';
  loadLevel(m.game, m.seed);
  G.round = { ...m, status: new Map(m.status), countdownShown: -1, went: false };
  const n = m.participants.length;
  const isPart = m.participants.includes(net.id);
  G.myStatus = isPart ? (G.round.status.get(net.id) || 'alive') : 'spectator';
  for (const a of G.avatars.values()) { a.char.crown(false); a.char.root.visible = false; }
  me.char.crown(false);
  clearBots();
  m.participants.forEach((id, i) => {
    const sp = G.level.spawn(i, n);
    if (id === net.id) { me.body.teleport(sp.x, sp.y, sp.z, sp.ry); me.body.bestZ = sp.z; me.body.bestNode = 0; me.body.chanceUsed = false; G.mySpawn = sp; input.yaw = sp.ry + Math.PI; input.pitch = 0.35; }
    else snapAvatar(id, sp);
  });
  if (isHost()) adoptBots(true);
  for (const [i, at] of m.tiles || []) G.level.setFall?.(i, at);
  // per-game state for late joiners and fresh rounds
  for (const [c, spot, v] of m.coins || []) G.level.addCoin?.(c, spot, v);
  G.scores = new Map(m.scores || []);
  if (m.bomb) setBomb(m.bomb.holders, m.bomb.fuseAt);
  me.body.powerCd = 0;
  for (const k of ['boostT', 'floatT', 'sprintT', 'shieldT', 'frozenT']) me.body[k] = 0;
  me.body.pounding = false;
  input.enabled = false;
  me.char.root.visible = isPart && G.myStatus === 'alive';
  if (!isPart) { G.spectate = null; const sp = G.level.spawn(0, n); input.yaw = sp.ry + Math.PI; }
  // intro card
  const info = INFO[m.game];
  $('introRound').textContent = (m.mode ? m.mode + ', ' : '') + (m.final ? (m.mode ? 'final round' : 'Single game') : `round ${m.round}`);
  const tw = TWIST_INFO[m.twist];
  $('introTwist').classList.toggle('hidden', !tw);
  if (tw) $('introTwist').innerHTML = `<b>${tw.icon} Twist: ${tw.name}</b> ${tw.desc}`;
  $('introIcon').textContent = info.icon;
  document.documentElement.style.setProperty('--game', info.color);
  $('introType').textContent = info.type === 'race' ? 'Race' : info.type === 'score' ? 'Score' : 'Survival';
  $('introType').className = 'type-badge ' + info.type;
  $('introName').textContent = info.name;
  $('introDesc').textContent = info.desc;
  $('introGoal').textContent = goalText(m);
  $('introCount').textContent = '';
  $('roundLabel').textContent = `${info.icon} ${info.name}`;
  show('menu', false); show('lobby', false); show('results', false); show('podium', false);
  show('intro', true); show('hud', true); show('chat', true);
  refreshAbilities();
  hideBanner();
  if (!isPart) toast('Show in progress — spectating until the next one');
  if (input.isTouch && innerHeight > innerWidth) { const r = $('rotate'); r.classList.remove('hidden'); r.style.animation = 'none'; void r.offsetWidth; r.style.animation = ''; setTimeout(() => r.classList.add('hidden'), 4000); }
}
function goalText(m) {
  if (m.type === 'race') return m.final ? 'Race to the finish! First one wins' : `First ${m.qualify} across the line qualify`;
  return m.final ? 'Last one standing wins!' : `Survive! ${m.qualify} will qualify`;
}

// Host simulates bots. fresh=true means place at spawn points, else take over from last known positions.
function adoptBots(fresh) {
  const r = G.round;
  if (!r) return;
  const n = r.participants.length;
  for (const b of r.bots || []) {
    if (G.bots.has(b.id)) continue;
    const st = r.status.get(b.id) || 'alive';
    const body = new Body();
    const i = r.participants.indexOf(b.id);
    const a = G.avatars.get(b.id);
    if (fresh || !a?.target) { const sp = G.level.spawn(i, n); body.teleport(sp.x, sp.y, sp.z, sp.ry); }
    else body.teleport(a.target.x, a.target.y + 0.2, a.target.z, a.target.ry);
    body.bestZ = body.pos.z; body.bestNode = 0;
    body.powerCd = 2 + Math.random() * 3;
    G.bots.set(b.id, { id: b.id, body, skill: b.skill, mem: {}, stuck: 0, status: st, think: 0, act: { x: 0, z: 0, jump: false, dive: false } });
  }
}

// ---------------- networking ----------------
net.on('room', (m) => {
  const wasHost = isHost();
  G.room = m;
  for (const p of m.players) ensureAvatar(p);
  pruneAvatars();
  if (G.mode === 'menu' || G.mode === 'wait') {
    if (m.state === 'lobby') enterHub();
    else { G.mode = 'wait'; show('menu', false); }
  }
  if (G.mode === 'round' && G.round) {
    if (isHost() && !wasHost) { adoptBots(false); toast('You are now the host'); }
    if (!isHost() && G.bots.size) clearBots();
  }
  renderLobby();
});
net.on('left', () => enterMenu());
net.on('error', (m) => { toast(m.text); editor.refresh(); });
net.on('chat', addChat);
net.on('profile', (m) => {
  const wasSignedIn = !!account;
  account = m.profile ? { ...m.profile } : null;
  if (m.avatar) me.char.setLook({ avatar: m.avatar });
  if (account) account.avatar = m.avatar || account.avatar;
  if (account && !wasSignedIn) toast(`Welcome, ${account.username}!`);
  renderAccount();
  refreshAbilities();
  editor.refresh();
});
net.on('reward', (m) => {
  if (m.profile) { account = { ...account, ...m.profile, avatar: account?.avatar || m.profile.avatar }; renderAccount(); editor.refresh(); }
  const bits = [m.coins ? `+${m.coins} 🪙` : '', m.xp ? `+${m.xp} XP` : ''].filter(Boolean).join('  ');
  if (bits) setTimeout(() => toast(`${m.labels.join(' · ')}  ${bits}`, 3200), 1600);
  if (m.levelUp) setTimeout(() => { banner(`LEVEL ${m.levelUp}!`, 'good', 2200); sfx.win(); }, 2600);
});
net.on('bought', (m) => { sfx.qualify(); toast(`Unlocked ${findItem(m.slot, m.id)?.name || 'item'}!`); });
net.on('authFailed', (m) => { toast(m.text); auth.signOut().then(renderAccount); });
net.on('signedOutElsewhere', () => { account = null; renderAccount(); toast('You signed in somewhere else, so this tab is now a guest.', 5000); });
net.on('lobby', () => enterHub());
net.on('roundIntro', startRound);
net.on('s', (m) => {
  if (G.mode === 'podium' || performance.now() - G.levelLoadedAt < 400) return; // ignore stale positions from the previous level
  for (const [id, x, y, z, ry, a] of m.l) {
    if (id === net.id || G.bots.has(id)) continue;
    const av = G.avatars.get(id);
    if (!av) continue;
    if (!av.target) av.char.root.position.set(x, y, z);
    av.target = { x, y, z, ry, a };
  }
});
net.on('finished', (m) => {
  if (!G.round) return;
  G.round.status.set(m.id, 'finished');
  const bot = G.bots.get(m.id); if (bot) bot.status = 'finished';
  if (m.id === net.id) {
    fx.confetti(me.body.pos);
    G.myStatus = 'finished'; me.char.root.visible = false;
    banner(`QUALIFIED! #${m.place}`, 'good', 2500); sfx.qualify();
  } else addFeed(`🏁 ${nameOf(m.id)} qualified #${m.place}`);
});
net.on('out', (m) => {
  if (!G.round) return;
  G.round.status.set(m.id, 'out');
  const bot = G.bots.get(m.id); if (bot) bot.status = 'out';
  if (m.id === net.id) { G.myStatus = 'out'; me.char.root.visible = false; banner('ELIMINATED', 'bad', 2500); sfx.out(); }
  else if (!G.bomb.holders.size || G.level?.id !== 'bombtag') addFeed(`❌ ${nameOf(m.id)} is out`);
});
net.on('tile', (m) => { G.level?.setFall?.(m.i, m.at); sfx.crack(); });

// ----- powers & emotes -----
const posOf = (id) => {
  if (id === net.id) return me.body.pos;
  const b = G.bots.get(id); if (b) return b.body.pos;
  const a = G.avatars.get(id); return a ? a.char.root.position : null;
};
net.on('power', (m) => {
  const p = { x: m.p[0], y: m.p[1], z: m.p[2] };
  if (m.to) { p.tx = m.to[0]; p.ty = m.to[1]; p.tz = m.to[2]; }
  if (m.impact) fx.shock(p, 4.2, '#ff9f43'); else playFx(fx, m.kind, p, { pos: posOf(m.id) || p });
  const mp = me.body.pos;
  if (Math.hypot(p.x - mp.x, p.z - mp.z) < 18) { if (m.impact || ['spin', 'shock'].includes(m.kind)) sfx.shock(); else if (m.kind === 'freeze') sfx.freeze(); }
});
net.on('fx', (m) => {
  const body = m.id === net.id ? me.body : G.bots.get(m.id)?.body;
  if (!body) return;
  applyFx(m.kind, body, m.d || [0, 1]);
  if (m.id === net.id) { if (m.kind === 'freeze') { sfx.freeze(); banner('🥶 FROZEN!', 'bad', 1000); } else sfx.hit(); }
});
net.on('emote', (m) => {
  if (m.id === net.id) return;
  G.avatars.get(m.id)?.char.emote(m.e);
});
// ----- Bomb Tag -----
function setBomb(holders, fuseAt) {
  G.bomb.holders.clear();
  for (const id of holders || []) G.bomb.holders.add(id);
  G.bomb.fuseAt = fuseAt;
}
net.on('bomb', (m) => {
  const had = G.bomb.holders.has(net.id);
  for (const id of m.boom || []) {
    const p = posOf(id);
    if (p) fx.boom(p);
    addFeed(`💥 ${nameOf(id)} exploded!`);
  }
  if ((m.boom || []).length) sfx.boom();
  setBomb(m.holders, m.fuseAt);
  const has = G.bomb.holders.has(net.id);
  if (m.pass) {
    addFeed(`💣 ${nameOf(m.pass[0])} → ${nameOf(m.pass[1])}`);
    if (m.pass[1] === net.id) { banner('💣 YOU HAVE THE BOMB!', 'bad', 1400); sfx.hit(); }
    else if (m.pass[0] === net.id) { banner('PASSED IT!', 'good', 900); sfx.qualify(); }
  } else if (has && !had) { banner('💣 YOU HAVE THE BOMB!', 'bad', 1600); sfx.hit(); }
  else if (m.wave && !has && G.myStatus === 'alive') banner('RUN!', 'good', 900);
});
// ----- Coin Rush -----
net.on('coinSpawn', (m) => G.level?.addCoin?.(m.c, m.s, m.v));
net.on('coinTaken', (m) => {
  const at = G.level?.removeCoin?.(m.c);
  G.coinPending.delete(m.c);
  G.scores.set(m.by, m.score);
  if (at) fx.coin({ x: at[0], y: at[1] - 0.5, z: at[2] });
  if (m.by === net.id) { m.v > 1 ? sfx.gem() : sfx.coin(); }
});
net.on('scores', (m) => {
  for (const [id, n] of m.s) G.scores.set(id, n);
  if (m.steal) { addFeed(`🪙 ${nameOf(m.steal.from)} stole ${m.steal.n} from ${nameOf(m.steal.to)}`); if (m.steal.to === net.id) banner(`-${m.steal.n} 🪙`, 'bad', 900); }
});
// ----- quests -----
net.on('quests', (m) => {
  if (m.profile && account) { account = { ...account, ...m.profile, avatar: account.avatar }; renderAccount(); }
  for (const d of m.done || []) { setTimeout(() => { toast(`✅ Quest complete: ${d.name}  +${d.reward} 🪙`, 3500); sfx.win(); }, 800); }
});
net.on('hit', (m) => {
  const d = m.d || [0, 1];
  const power = 11 * Math.min(1.5, Math.max(1, m.p || 1));
  if (m.id === net.id) { me.body.knock(d[0], d[1], power, 6); }
  else { const b = G.bots.get(m.id); if (b) b.body.knock(d[0], d[1], power, 6); }
});
net.on('roundEnd', (m) => {
  if (!G.round) return;
  G.mode = 'results';
  input.enabled = false;
  show('special', false);
  const iq = m.qualified.includes(net.id), part = G.round.participants.includes(net.id);
  $('resultsTitle').textContent = `${INFO[m.game].icon} ${INFO[m.game].name} is over`;
  const fill = (ul, ids) => {
    ul.innerHTML = '';
    ids.forEach((id, i) => {
      const p = playerInfo(id) || { name: nameOf(id) };
      const li = document.createElement('li');
      if (id === net.id) li.className = 'me';
      li.innerHTML = `<span class="dot" style="background:${dotColor(p)}"></span>`;
      const sc = m.scores ? ` · 🪙${(new Map(m.scores)).get(id) || 0}` : '';
      li.append(document.createTextNode(`${G.round.type === 'race' && ul.id === 'qualList' ? `#${i + 1} ` : ''}${id === net.id ? myName() + ' (you)' : p.name}${sc}`));
      ul.appendChild(li);
    });
  };
  const scoreOf = new Map(m.scores || []);
  const byScore = (ids) => m.scores ? [...ids].sort((x, y) => (scoreOf.get(y) || 0) - (scoreOf.get(x) || 0)) : ids;
  fill($('qualList'), byScore(m.qualified)); fill($('elimList'), byScore(m.eliminated));
  setTimeout(() => { if (G.mode === 'results') { show('intro', false); show('results', true); } }, 1200);
  if (part) { if (iq) { if (G.myStatus === 'alive') { banner('QUALIFIED!', 'good', 1800); sfx.qualify(); } } else if (G.myStatus !== 'out') { banner('ELIMINATED', 'bad', 1800); sfx.out(); } }
  else banner('ROUND OVER', '', 1500);
});
net.on('podium', (m) => {
  G.mode = 'podium';
  G.round = null;
  G.winnerId = m.winner;
  clearBots();
  loadLevel('podium', 1);
  show('results', false); show('hud', false); show('intro', false); show('lobby', false);
  for (const a of G.avatars.values()) a.char.root.visible = false;
  me.char.root.visible = false;
  const win = m.winner;
  if (win) {
    const sp = G.level.spawn(0, 1);
    if (win === net.id) { me.body.teleport(sp.x, sp.y, sp.z, 0); me.char.root.visible = true; me.char.crown(true); }
    else {
      const a = G.avatars.get(win);
      if (a) { snapAvatar(win, sp); a.target.a = 1; a.char.root.visible = true; a.char.crown(true); a.podium = true; }
      const s1 = G.level.spawn(1, 3); me.body.teleport(s1.x, s1.y, s1.z, 0); me.char.root.visible = true;
    }
  }
  $('winnerName').textContent = m.name || 'Nobody';
  show('podium', true);
  win === net.id ? sfx.win() : sfx.qualify();
  const wp = G.level.spawn(0, 1);
  for (let i = 0; i < 3; i++) setTimeout(() => fx.confetti({ x: wp.x, y: wp.y + 1, z: wp.z }, 80), i * 900);
  hideBanner();
});
net.on('close', () => { $('connStatus').textContent = 'Disconnected. Refresh to reconnect.'; toast('Disconnected from server', 5000); });

// ---------------- simulation helpers ----------------
function entities() {
  // everything with a position that can be bumped
  const list = [];
  const inRound = G.mode === 'round';
  if (me.char.root.visible && (G.mode === 'hub' || G.myStatus === 'alive')) list.push({ id: net.id, x: me.body.pos.x, y: me.body.pos.y, z: me.body.pos.z, body: me.body });
  for (const b of G.bots.values()) if (b.status === 'alive') list.push({ id: b.id, x: b.body.pos.x, y: b.body.pos.y, z: b.body.pos.z, body: b.body });
  for (const [id, a] of G.avatars) {
    if (G.bots.has(id) || !a.char.root.visible) continue;
    if (inRound && G.round?.status.get(id) !== 'alive') continue;
    const p = a.char.root.position;
    list.push({ id, x: p.x, y: p.y, z: p.z, body: null });
  }
  return list;
}

function physicsFor(id, body, move, act, dt, ents) {
  const holder = G.bomb?.holders.has(id);
  body.speedMult = holder ? 1.12 : 1;
  body.twist = G.mode === 'round' ? (G.round?.twist || null) : null;                // bomb carriers are a bit faster so they can catch up
  step(body, move, act, G.level.collidersFor ? G.level.collidersFor(body) : G.level.colliders, dt);
  for (const e of ents) if (e.id !== id) separate(body, e.x, e.y, e.z);
  // dive hits
  if (body.diving) {
    let memo = G.hitMemo.get(id);
    if (!memo) G.hitMemo.set(id, memo = new Set());
    for (const e of ents) {
      if (e.id === id || memo.has(e.id)) continue;
      const dx = e.x - body.pos.x, dz = e.z - body.pos.z;
      if (Math.hypot(dx, dz) < 1.15 && Math.abs(e.y - body.pos.y) < 1.3) {
        memo.add(e.id);
        const power = 11 * (body.stats ? body.stats.hitPower : 1);
        if (e.body) e.body.knock(dx, dz, power, 6);
        else net.send({ t: 'hit', id: e.id, from: id, d: [dx, dz] });   // server applies the attacker's real hit power
        if (id === net.id || e.id === net.id) sfx.hit();
      }
    }
  } else G.hitMemo.delete(id);
  // Bomb Tag: carriers pass the bomb by touching someone (server decides)
  if (holder && G.mode === 'round') {
    for (const e of ents) {
      if (e.id === id || G.bomb.holders.has(e.id)) continue;
      if (Math.hypot(e.x - body.pos.x, e.z - body.pos.z) < 1.25 && Math.abs(e.y - body.pos.y) < 1.5) {
        const last = G.tagAt.get(id) || 0;
        if (performance.now() - last > 300) { G.tagAt.set(id, performance.now()); net.send({ t: 'tag', from: id, to: e.id }); }
        break;
      }
    }
  }
  // Coin Rush pickups (server confirms)
  if (G.level.coins && G.mode === 'round') {
    for (const [c, k] of G.level.coins) {
      if (G.coinPending.has(c)) continue;
      const [x, y, z] = COIN_SPOTS[k.spot];
      if (Math.hypot(x - body.pos.x, z - body.pos.z) < 1.1 && Math.abs(y - 0.9 - body.pos.y) < 1.6) { G.coinPending.add(c); net.send({ t: 'coin', id, c }); }
    }
  }
  // tile drop triggers
  const g = body.ground;
  if (g && g.tile !== undefined && G.mode === 'round' && !G.sentTiles.has(g.tile)) {
    G.sentTiles.add(g.tile);
    net.send({ t: 'tile', i: g.tile });
  }
  if (g && g.node !== undefined) body.bestNode = Math.max(body.bestNode || 0, g.node);
  if (body.onGround) body.bestZ = Math.max(body.bestZ ?? -1e9, body.pos.z);
}

// Returns 'ok' | 'finish' | 'out' | 'respawn'
function checkBounds(body) {
  const L = G.level;
  if (G.mode === 'round' && G.round && L.type === 'race' && L.isFinished(body.pos, body)) return 'finish';
  if (body.pos.y < L.killY) {
    if (G.mode !== 'round' || L.type !== 'survival') {
      const sp = (G.mode === 'round' && L.respawnPoint(body, body.bestZ)) || L.spawn(Math.floor(Math.random() * 10), 10);
      body.teleport(sp.x, sp.y, sp.z, sp.ry);
      return 'respawn';
    }
    return 'out';
  }
  return 'ok';
}

function flagsOf(body) { return (body.onGround ? 1 : 0) | (body.diving ? 2 : 0) | (body.stun > 0 ? 4 : 0) | (body.jetting || body.gliding || body.boostT > 0 ? 8 : 0) | (body.shieldT > 0 ? 16 : 0) | (body.frozenT > 0 ? 32 : 0); }

function nextSpectate() {
  if (!G.round) return;
  const alive = G.round.participants.filter(id => G.round.status.get(id) === 'alive' && id !== net.id);
  if (!alive.length) return;
  const i = alive.indexOf(G.spectate);
  G.spectate = alive[(i + 1) % alive.length];
}

const TWIST_INFO = {
  lowgrav:  { icon: '🌙', name: 'Low gravity', desc: 'Everyone floats. Big jumps, slow landings.' },
  turbo:    { icon: '⚡', name: 'Turbo', desc: 'Everyone runs 30% faster.' },
  megajump: { icon: '🦘', name: 'Mega jump', desc: 'Jumps go 30% higher.' },
  slippery: { icon: '🧊', name: 'Slippery', desc: 'The floor is ice. Plan your stops.' },
};
// ---------------- main loop ----------------
const clock = new THREE.Clock();
let menuYaw = 0;
function simulate(h, t, act, inRound) {
  const ents = entities();
  // --- local player ---
  if (G.mode === 'hub' || (inRound && G.myStatus === 'alive') || G.mode === 'podium') {
    const mv = input.move();
    const ctx = { ents, fx, send: (msg) => net.send(msg) };
    tickPower(me.body, h);
    if (act.power && input.enabled && G.myPower) {
      if (usePower(G.myPower, net.id, me.body, ctx)) sfx.power();
    }
    if (act.emote !== null && act.emote !== undefined && G.mode !== 'menu') doEmote(act.emote);
    physicsFor(net.id, me.body, mv, act, h, ents);
    for (const e of me.body.events) {
      if (e === 'jump' || e === 'airjump') sfx.jump(); else if (e === 'land') { sfx.land(); fx.dust(me.body.pos); } else if (e === 'dive') sfx.dive();
      else if (e === 'bounce') sfx.bounce(); else if (e === 'hit') { sfx.hit(); fx.sparks(me.body.pos); }
      else if (e === 'pound') { poundImpact(net.id, me.body, ctx); sfx.shock(); }
      else if (e === 'blocked') fx.ring(me.body.pos, 1.4, '#fff3a0', 0.3);
    }
    me.body.events.length = 0;
    let res = checkBounds(me.body);
    if (res === 'out' && me.body.stats?.secondChance && !me.body.chanceUsed && G.mySpawn) {
      me.body.chanceUsed = true;                       // Halo: saved once per round
      const sp = G.mySpawn; me.body.teleport(sp.x, sp.y + 1, sp.z, sp.ry);
      banner('😇 SECOND CHANCE!', 'good', 1600); sfx.bounce(); res = 'ok';
    }
    if (res === 'respawn' && G.mode !== 'menu') sfx.respawn();
    if (inRound && G.myStatus === 'alive') {
      if (res === 'finish') { G.myStatus = 'finishing'; net.send({ t: 'finish', id: net.id }); }
      if (res === 'out') { G.myStatus = 'falling'; net.send({ t: 'out', id: net.id }); }
    }
  } else if (G.mode === 'menu' || G.mode === 'wait') {
    physicsFor(net.id, me.body, { x: 0, z: 0 }, { jump: Math.random() < 0.002, dive: false }, h, []);
    me.body.events.length = 0;
  }
  // --- bots (host only) ---
  if (inRound && isHost() && t >= 0) {
    for (const b of G.bots.values()) {
      if (b.status !== 'alive') continue;
      b.think -= h;
      if (b.think <= 0) {                     // bots re-think ~12x/s to feel less robotic
        b.act = G.level.botThink(b, t, { players: ents }) || b.act;
        b.think = 0.06 + Math.random() * 0.04;
      }
      const want = Math.hypot(b.act.x, b.act.z);
      const got = Math.hypot(b.body.vel.x, b.body.vel.z);
      b.stuck = want > 0.3 && got < 1 && b.body.onGround ? b.stuck + h : 0;
      tickPower(b.body, h);
      const bctx = { ents, fx, send: (msg) => net.send(msg) };
      if (b.act.power) { usePower('dash', b.id, b.body, bctx); b.act.power = false; }
      physicsFor(b.id, b.body, { x: b.act.x, z: b.act.z }, { jump: b.act.jump, dive: b.act.dive }, h, ents);
      b.act.jump = false; b.act.dive = false;
      for (const e of b.body.events) { if (e === 'hit') fx.sparks(b.body.pos); else if (e === 'pound') poundImpact(b.id, b.body, bctx); }
      b.body.events.length = 0;
      const res = checkBounds(b.body);
      if (res === 'finish') { b.status = 'finishing'; net.send({ t: 'finish', id: b.id }); }
      if (res === 'out') { b.status = 'falling'; net.send({ t: 'out', id: b.id }); }
      if (res === 'respawn') b.mem = {};
    }
  }
}

function frame() {
  updateTopbar();
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), 0.25);
  const now = net.serverNow();
  const L = G.level;
  const inRound = G.mode === 'round' && G.round;
  const t = inRound || G.mode === 'results' ? (now - (G.round?.startAt || now)) / 1000 : performance.now() / 1000;
  if (!L) return;

  const canMove = G.mode === 'hub' || (inRound && t >= 0 && G.myStatus === 'alive');
  input.enabled = canMove && !editor.isOpen && document.activeElement !== $('chatInput') && $('authModal').classList.contains('hidden');
  const act = input.consume();
  // fixed ~60 Hz sub-steps so physics stays fair at any frame rate
  const steps = Math.min(15, Math.max(1, Math.ceil(dt * 60 - 0.01)));
  const h = dt / steps;
  for (let i = 0; i < steps; i++) {
    const ts = t - (steps - 1 - i) * h;
    L.update(ts, h);
    simulate(h, ts, i === 0 ? act : { jump: false, dive: false, jumpHeld: act.jumpHeld }, inRound);
  }

  const hs = Math.hypot(me.body.vel.x, me.body.vel.z);
  me.char.root.position.set(me.body.pos.x, me.body.pos.y, me.body.pos.z);
  me.char.root.rotation.y = me.body.ry;
  me.char.setStatus({ bomb: G.bomb.holders.has(net.id), shield: me.body.shieldT > 0, frozen: me.body.frozenT > 0 });
  me.char.fuseLeft = G.bomb.fuseAt ? (G.bomb.fuseAt - now) / 1000 : undefined;
  me.char.animate(dt, { grounded: me.body.onGround, diving: me.body.diving, stunned: me.body.stun > 0, speed: me.body.onGround ? hs : 0, boost: me.body.jetting || me.body.gliding || me.body.boostT > 0 });
  if (me.body.boostT > 0 || me.body.sprintT > 0) fx.trail(me.body.pos, me.body.sprintT > 0 ? '#ffe156' : '#ffffff');
  // power cooldown HUD
  {
    const P = POWERS[G.myPower || 'dash'], left = me.body.powerCd || 0, frac = left / P.cd;
    $('powerHud').querySelector('.cd').style.transform = `scaleX(${frac})`;
    $('powerHud').classList.toggle('ready', left <= 0);
    $('btnPower').querySelector('.cd').style.setProperty('--cd', `${Math.round(frac * 100)}%`);
    show('powerHud', (G.mode === 'hub' || (G.mode === 'round' && G.myStatus === 'alive')) && !editor.isOpen);
  }

  // --- avatars ---
  for (const [id, a] of G.avatars) {
    let visible;
    if (G.mode === 'hub') visible = !playerInfo(id)?.bot && !!a.target;
    else if (G.mode === 'round' || G.mode === 'results') visible = G.round?.participants.includes(id) && G.round.status.get(id) === 'alive';
    else if (G.mode === 'podium') visible = id === G.winnerId;
    else visible = false;
    a.char.root.visible = !!visible;
    if (!visible) continue;
    const bot = G.bots.get(id);
    const root = a.char.root;
    let grounded, diving, stunned, speed;
    if (bot) {
      const b = bot.body;
      root.position.set(b.pos.x, b.pos.y, b.pos.z);
      root.rotation.y = b.ry;
      grounded = b.onGround; diving = b.diving; stunned = b.stun > 0;
      speed = grounded ? Math.hypot(b.vel.x, b.vel.z) : 0;
      a.char.setStatus({ shield: b.shieldT > 0, frozen: b.frozenT > 0 });
    } else if (a.target) {
      const tg = a.target;
      const px = root.position.x, pz = root.position.z;
      const k = 1 - Math.exp(-dt * 14);
      const far = Math.hypot(tg.x - px, tg.z - pz) > 6;
      root.position.set(far ? tg.x : px + (tg.x - px) * k, far ? tg.y : root.position.y + (tg.y - root.position.y) * k, far ? tg.z : pz + (tg.z - pz) * k);
      root.rotation.y = angleLerp(root.rotation.y, tg.ry, k);
      const inst = Math.hypot(root.position.x - px, root.position.z - pz) / Math.max(dt, 1e-3);
      a.speed += (inst - a.speed) * Math.min(1, dt * 8);
      grounded = !!(tg.a & 1); diving = !!(tg.a & 2); stunned = !!(tg.a & 4); a.boost = !!(tg.a & 8);
      a.char.setStatus({ shield: !!(tg.a & 16), frozen: !!(tg.a & 32) });
      speed = grounded ? a.speed : 0;
    }
    a.char.setStatus({ bomb: G.bomb.holders.has(id) });
    a.char.fuseLeft = G.bomb.fuseAt ? (G.bomb.fuseAt - now) / 1000 : undefined;
    a.char.animate(dt, { grounded, diving, stunned, speed, boost: !bot && a.boost });
  }

  // --- touch UI state ---
  const playing = (G.mode === 'hub' || (G.mode === 'round' && G.myStatus === 'alive')) && $('authModal').classList.contains('hidden');
  if (playing !== G.wasPlaying) { G.wasPlaying = playing; document.body.classList.toggle('playing', playing); if (!playing) input.releaseTouches?.(); }
  document.body.classList.toggle('editing', editor.isOpen);

  // --- camera ---
  const editing = editor.isOpen && (G.mode === 'menu' || G.mode === 'hub' || G.mode === 'wait');
  const wide = window.innerWidth > 700;
  world.setShift(editing && wide ? Math.min(460, window.innerWidth * 0.42) / 2 : 0);
  if (editing) {
    // close-up, character facing us, rendered left of the editor panel
    const yaw = me.body.ry + 0.3;
    world.follow({ x: me.body.pos.x, y: me.body.pos.y - (wide ? 0.55 : 1.1), z: me.body.pos.z }, yaw, 0.1, wide ? 4.6 : 5.2, dt);
  } else if (G.mode === 'menu' || G.mode === 'wait') {
    menuYaw += dt * 0.15;
    const off = window.innerWidth > 700 ? -2.2 : 0;
    world.follow({ x: me.body.pos.x + Math.cos(menuYaw) * off, y: me.body.pos.y - 0.4, z: me.body.pos.z - Math.sin(menuYaw) * off }, menuYaw, 0.18, 6.5, dt);
  } else if (G.mode === 'podium') {
    const w = G.level.spawn(0, 1);
    world.follow({ x: w.x, y: w.y, z: w.z }, 0, 0.25, 8, dt);
  } else {
    let focus = me.body.pos;
    const spectating = (inRound || G.mode === 'results') && G.myStatus !== 'alive' && G.myStatus !== 'finishing' && G.myStatus !== 'falling';
    if (spectating) {
      if (!G.spectate || G.round.status.get(G.spectate) !== 'alive') nextSpectate();
      const a = G.avatars.get(G.spectate);
      if (a && a.char.root.visible) focus = a.char.root.position;
      $('spectate').textContent = G.spectate ? `👀 Watching ${nameOf(G.spectate)}. Press F or tap to switch` : '👀 Watching';
    }
    show('spectate', !!spectating && G.mode === 'round');
    world.follow(focus, input.yaw, input.pitch, (input.zoom || 9) * (innerHeight > innerWidth ? 1.25 : 1), dt);
  }

  // --- round HUD & countdown ---
  if (inRound) updateRoundHud(t, now);
  if (G.mode === 'hub' && G.room) $('lobbyStatus').textContent = lobbyStatusText();

  // --- network send ---
  G.sendTimer -= dt;
  if (G.sendTimer <= 0 && G.room && (G.mode === 'hub' || G.mode === 'round')) {
    G.sendTimer = 0.066;
    const msg = { t: 'st' };
    if (G.mode === 'hub' || G.myStatus === 'alive') {
      msg.p = [me.body.pos.x, me.body.pos.y, me.body.pos.z].map(v => Math.round(v * 100) / 100);
      msg.r = Math.round(me.body.ry * 100) / 100;
      msg.a = flagsOf(me.body);
    }
    if (G.bots.size) msg.b = [...G.bots.values()].filter(b => b.status === 'alive')
      .map(b => [b.id, ...[b.body.pos.x, b.body.pos.y, b.body.pos.z, b.body.ry].map(v => Math.round(v * 100) / 100), flagsOf(b.body)]);
    if (msg.p || msg.b) net.send(msg);
  }

  fx.update(dt);
  world.update(dt);
  world.render();
}

// Top bar during races: how far along the course you are (best progress, so falls don't shrink it).
function updateTopbar() {
  const L = G.level, r = G.round;
  const racing = G.mode === 'round' && r && L?.type === 'race' && L.progress && !window.__pvBoot?.busy;
  document.body.classList.toggle('race-progress', !!racing);
  if (!racing) return;
  const f = G.myStatus === 'finishing' || r.status.get(net.id) === 'finished' ? 1 : Math.max(0, Math.min(1, L.progress(me.body)));
  $('topbarFill').style.transform = `scaleX(${f.toFixed(4)})`;
  $('topbar').setAttribute('aria-valuenow', Math.round(f * 100));
}
function updateRoundHud(t, now) {
  const r = G.round;
  // intro card then 3-2-1
  if (t < -3.2) show('intro', true);
  else if (t < 0) {
    show('intro', false);
    const c = Math.ceil(-t);
    if (c !== r.countdownShown) { r.countdownShown = c; banner(String(c), '', 900); sfx.beep(); }
  } else if (!r.went) {
    r.went = true; show('intro', false);
    banner('GO!', 'good', 900); sfx.go();
  }
  const left = Math.max(0, (r.endAt - now) / 1000);
  const tEl = $('timer');
  tEl.textContent = `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
  tEl.classList.toggle('low', left < 10 && t > 0);
  const st = [...r.status.values()];
  // game-specific banner line
  let special = '', danger = false;
  if (r.game === 'bombtag' && G.bomb.fuseAt && t >= 0) {
    const f = Math.max(0, (G.bomb.fuseAt - now) / 1000);
    const mine = G.bomb.holders.has(net.id);
    special = mine ? `💣 You have the bomb! Pass it on: ${f.toFixed(1)}s` : `💣 ${G.bomb.holders.size} bomb${G.bomb.holders.size > 1 ? 's' : ''} out, ${f.toFixed(1)}s left`;
    danger = mine;
    const sec = Math.ceil(f);
    if (mine && sec <= 5 && sec !== G.lastTick) { G.lastTick = sec; sfx.tick(); }
  } else if (r.game === 'coinrush' && t >= 0) {
    const mine = G.scores.get(net.id) || 0;
    const sorted = [...r.participants].map(id => G.scores.get(id) || 0).sort((a, b) => b - a);
    const rank = sorted.indexOf(mine) + 1;
    special = `🪙 ${mine} coin${mine === 1 ? '' : 's'}, rank ${rank} of ${sorted.length}`;
    danger = r.status.get(net.id) === 'alive' && rank > r.qualify;
  } else if (r.game === 'lava' && t >= 0) {
    const gap = me.body.pos.y - G.level.killY;
    special = G.myStatus === 'alive' ? `🌋 Lava is ${Math.max(0, gap).toFixed(1)} m below you` : '🌋 The lava keeps rising…';
    danger = G.myStatus === 'alive' && gap < 4;
  }
  $('special').textContent = special;
  $('special').classList.toggle('danger', danger);
  show('special', !!special);
  if (r.type === 'score') $('roundStat').textContent = `Top ${r.qualify} qualify`;
  else if (r.type === 'race') $('roundStat').textContent = `Qualified ${st.filter(s => s === 'finished').length}/${r.qualify}`;
  else $('roundStat').textContent = `${st.filter(s => s === 'alive').length} left, ` + (r.final ? 'last one wins' : `${r.qualify} qualify`);
}

// ---------------- boot ----------------
// wait (briefly) for the web font so name tags and signs drawn into 3D textures use it too
window.__pvBoot?.step(70);
await fontsReady();
buildMenu();
enterMenu();
frame();
window.__pvBoot?.step(85);
const authReady = auth.init().then(renderAccount);
net.connect().then(async () => {
  $('connStatus').textContent = 'Connected ✓';
  window.__pvBoot?.done();
  if (new URLSearchParams(location.search).get('create') === '1' && !new URLSearchParams(location.search).get('room')) {
    history.replaceState(null, '', '/play');
    setTimeout(() => $('btnCreate').click(), 300);     // "Play with friends" from the website
  }
  sendHello();
  await authReady;
  await sendAuth();
  window.__pv = { G, net, me, cam: world.camera, input, world };   // handy for debugging in the console
});
