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
import { initAudio, sfx, setMuted, setHum } from './audio.js';
import { Drive, carFlags } from './drive.js';
import { CARS } from './vehicle.js';
import { Social } from './social.js';
import { Voice } from './voice.js';
import { Life } from './life.js';
import { angleLerp } from './util.js';
import { sanitizeAvatar, randomAvatar, levelFromXp, xpForLevel, findItem, abilitiesOf, powerOf, POWERS, QUESTS, REWARDS, GIFT, QUICK_CHAT, QUICK_EMOJI, levelUpReward } from './catalog.js';
import { COIN_SPOTS } from './levels/coinspots.js';
import { Auth } from './auth.js';
import { AvatarEditor } from './editor.js';
const LL_CITY = new URLSearchParams(location.search).get('city');   // Live London: a friend's city from an invite link

const $ = (id) => document.getElementById(id);
const world = new World($('game'));
const input = new Input(world.canvas);
const net = new Net();
// the City Drive website falls back to solo mode when the PARTYVERSE server is down
if (!globalThis.LL) net.on('solo', () => setTimeout(() => { try { toast('Solo mode: the PARTYVERSE server is offline right now, so you\'re playing on your own. Coins and progress are saved on this device.', 9000); } catch {} document.body.classList.add('solo'); }, 2500));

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
// City Drive controller (cars, chase cam, speedo, minimap)
let drive = null, social = null, voice = null, life = null;
const initDrive = () => { drive = new Drive({ world, fx, sfx, $, paintOf: (id) => (id = String(id).replace(/:car$/, '')) === net.id || id === 'parked' ? (currentAvatar().shirtColor || '#e9edf2') : (playerInfo(id)?.avatar?.shirtColor || '#e9edf2') }); };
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
  if (life?.on) life.stop();
  if (drive?.on) { drive.stop(); setHum(null); for (const a of G.avatars.values()) a.char.root.scale.setScalar(1); me.char.root.scale.setScalar(1); }
  if (G.level) G.level.dispose();
  G.level = new LEVELS[id](world.scene, seed);
  world.setCityMode(!!G.level.city);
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
  $('nameInput').addEventListener('input', (e) => { profile.name = e.target.value.trim().slice(0, 16) || 'Guest'; saveProfile(); sendHello(); $('pName').textContent = profile.name; });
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
      { const f = G.afterAuth; G.afterAuth = null; f?.(); }
    } catch (err) { $('authError').textContent = err.message; }
    btn.disabled = false;
  };
  const go = (msg) => () => { initAudio(); sfx.click(); sendHello(); net.send(msg); };
  $('btnQuick').onclick = () => go({ t: 'quick', mode: G.quickMode })();
  $('btnCreate').onclick = () => go({ t: 'create', playlist: G.quickMode === 'drive' ? 'citydrive' : G.quickMode })();
  $('btnJoin').onclick = () => { const code = $('codeInput').value.trim().toUpperCase(); if (code.length === 4) go({ t: 'join', code })(); else toast('Enter a 4-letter room code'); };
  $('codeInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btnJoin').click(); });
  const qs = new URLSearchParams(location.search).get('room');
  if (qs) $('codeInput').value = qs.toUpperCase();

  $('btnLeave').onclick = () => { net.send({ t: 'leave' }); };
  $('btnCopy').onclick = () => {
    if (globalThis.__liveInvite) return globalThis.__liveInvite();
    const url = `${location.origin}/play?room=${G.room.code}`;
    navigator.clipboard?.writeText(url).then(() => toast('Invite link copied!'), () => toast(url));
  };
  $('btnStart').onclick = () => { initAudio(); net.send({ t: 'start' }); };
  $('playlist').onchange = (e) => net.send({ t: 'settings', playlist: e.target.value });
  $('fillBots').onchange = (e) => net.send({ t: 'settings', fillBots: e.target.checked });
  const toggleMute = () => { G.muted = !G.muted; setMuted(G.muted); $('btnMute').textContent = $('btnMuteHome').textContent = G.muted ? '🔇' : '🔊'; };
  $('btnMute').onclick = toggleMute; $('btnMuteHome').onclick = toggleMute;
  // ---- home screen rail + top bar ----
  $('btnQuests').onclick = () => { renderQuests(); show('questsModal', true); sfx.click(); };
  $('btnGames').onclick = () => { show('gamesModal', true); sfx.click(); };
  const openProfile = () => { if (auth.enabled && !account && !auth.user) G.openAuth('signup'); else show('profileModal', true); sfx.click(); };
  $('profileCard').onclick = openProfile;
  $('profileCard').onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openProfile(); } };
  $('coinPill').onclick = () => { renderEarn(); show('coinsModal', true); sfx.click(); };
  $('btnGift').onclick = () => { initAudio(); net.send({ t: 'gift' }); };
  setInterval(paintGift, 1000);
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
  G.quickMode = (() => { try { return localStorage.getItem('pv-mode') || 'drive'; } catch { return 'drive'; } })();
  const MODES = [
    { id: 'drive', icon: '🚗', name: globalThis.LL ? 'Live London' : 'City Drive', art: 'citydrive', desc: 'Live in the real London, out to Reading. Drive electric cars with real batteries down real streets, charge at Superchargers, get out and walk, go shopping, find your own house and work shifts as a courier, cabbie or postie. The Roadster flies.', short: 'A whole city to live in', meta: ['Real London to Reading', 'Walk and drive', 'Real shops and jobs', 'Your own home'], isNew: true },
    { id: 'show', icon: '🏆', name: 'Party Show', art: 'gauntlet', desc: 'Eleven mini-games, a few rounds, one crown. Race, dodge and outlast everyone until one player is left.', short: 'Every mini-game', meta: ['Up to 16 players', 'Elimination', '11 games'] },
    { id: 'races', icon: '🏁', name: 'Race Rush', art: 'doordash', desc: 'Races only. Smash through the right doors, dodge hammers and hop the clouds. First across the line in the final wins.', short: 'Races only', meta: ['Up to 16 players', 'Races', '4 courses'] },
    { id: 'survival', icon: '🛡️', name: 'Survival', art: 'tiledrop', desc: 'No finish lines. Falling tiles, rising lava, sliding walls and bombs. The last one standing takes it.', short: 'Last one standing', meta: ['Up to 16 players', 'Survival', '7 arenas'] },
    { id: 'chaos', icon: '🌀', name: 'Chaos', art: 'bumper', desc: 'Any game, plus a twist every round: low gravity, turbo speed, mega jumps or an icy floor.', short: 'A twist every round', meta: ['Up to 16 players', 'Random twists'] },
  ];
  G.MODES = MODES;
  for (const m of MODES) {
    const b = document.createElement('button');
    b.className = 'mode-card lit' + (m.isNew ? ' new' : ''); b.setAttribute('role', 'radio'); b.dataset.mode = m.id;
    b.style.setProperty('--art', `url(/img/maps/${m.art}.webp)`);
    b.innerHTML = `<span class="art"></span><span class="shade"></span><span class="tl"><i>${m.icon}</i><b></b><small></small></span>`;
    b.querySelector('b').textContent = m.name; b.querySelector('small').textContent = m.short;
    b.onclick = () => { G.quickMode = m.id; try { localStorage.setItem('pv-mode', G.quickMode); } catch {} paintModes(); sfx.click(); };
    $('modePick').appendChild(b);
  }
  // developer programme tile
  { const d = document.createElement('button'); d.className = 'mode-card lit dev'; d.id = 'btnDev'; d.innerHTML = '<span class="shade"></span><span class="tl"><i>🛠️</i><b>Make a game</b><small>Apply to be a developer</small></span>'; d.onclick = () => show('devModal', true); $('modePick').appendChild(d); }
  const paintModes = () => {
    const m = MODES.find(x => x.id === G.quickMode) || MODES[0];
    $('modeName').textContent = m.name; $('modeDesc').textContent = m.short;
    $('heroArt').style.setProperty('--art', `url(/img/maps/${m.art}-lg.webp), url(/img/maps/${m.art}.webp)`);
    $('heroName').textContent = m.name; $('heroDesc').textContent = m.desc;
    $('heroTag').textContent = m.id === 'drive' ? 'Featured' : 'Game';
    $('heroMeta').innerHTML = ''; for (const t of m.meta) { const sp = document.createElement('span'); sp.textContent = t; $('heroMeta').appendChild(sp); }
    $('modePick').querySelectorAll('.mode-card').forEach(b => b.setAttribute('aria-checked', String(b.dataset.mode === m.id)));
  };
  G.stepMode = (d) => { const k = Math.max(0, MODES.findIndex(m => m.id === G.quickMode)); G.quickMode = MODES[(k + d + MODES.length) % MODES.length].id; try { localStorage.setItem('pv-mode', G.quickMode); } catch {} paintModes(); sfx.click(); };
  G.paintModes = paintModes;
  const qm = new URLSearchParams(location.search).get('mode');
  if (qm && ['show', 'races', 'survival', 'chaos', 'drive'].includes(qm)) G.quickMode = qm;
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
  const gfxHints = { auto: 'Auto picks High on computers and Balanced on phones and tablets.', ultra: 'Everything on: glow, colour grading, anti-aliasing, 4K shadows, full resolution. For fast computers.', high: 'Glow, colour grading, anti-aliasing and sharp shadows.', balanced: 'Reflections and shadows, no post-processing. Smooth on most phones.', saver: 'No shadows, effects or clouds, lower resolution, capped at 30 fps. Saves battery and keeps devices cool.' };
  const paintGfx = () => { const g = currentGfx() === 'low' ? 'saver' : currentGfx(); $('gfxSeg').querySelectorAll('button').forEach(b => b.classList.toggle('sel', b.dataset.gfx === g)); $('gfxHint').textContent = gfxHints[g]; };
  $('gfxSeg').querySelectorAll('button').forEach(b => b.onclick = () => { world.setQuality(setGfx(b.dataset.gfx)); paintGfx(); sfx.click(); });
  $('btnSettings').onclick = $('btnSettingsHome').onclick = () => { paintThemes(); paintGfx(); show('settingsModal', true); };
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
  buildChat();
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
    $('btnLobbyToggle').firstChild.textContent = c.classList.contains('collapsed') ? '▸' : '▾';
  };
  world.canvas.addEventListener('click', () => { initAudio(); if (G.mode === 'round' && G.myStatus !== 'alive') nextSpectate(); });
}
const sendHello = () => net.send({ t: 'hello', name: profile.name, avatar: currentAvatar(), ...(social?.helloFields() || {}) });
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
  $('btnPower').querySelector('.ico').textContent = drive?.on ? '📯' : P.icon;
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
  if (!q || !q.list) {
    box.innerHTML = `<p class="quests-empty">${auth.enabled ? 'Sign in to get 3 new quests every day. Each one pays coins when you finish it.' : 'Daily quests need an account, and accounts are not set up on this server yet.'}</p>`;
    if (auth.enabled && !account) { const b = document.createElement('button'); b.className = 'btn green wide'; b.innerHTML = '<span>Sign in</span>'; b.onclick = () => { show('questsModal', false); G.openAuth('signin'); }; box.appendChild(b); }
    show('questBadge', false); return;
  }
  box.innerHTML = '';
  let open = 0;
  for (const it of q.list) {
    const Q = QUESTS[it.id]; if (!Q) continue;
    if (!it.done) open++;
    const row = document.createElement('div'); row.className = 'q' + (it.done ? ' done' : '');
    row.innerHTML = `<span class="nm"></span><span class="rw">${it.done ? '✓ Done' : `🪙 ${Q.reward}`}</span><span class="bar"><i style="width:${Math.round(it.n / Q.goal * 100)}%"></i></span>`;
    row.querySelector('.nm').textContent = `${Q.name} (${Math.min(it.n, Q.goal)} of ${Q.goal})`;
    box.appendChild(row);
  }
  $('questBadge').textContent = open; show('questBadge', open > 0);
}
// "Get coins": every way to earn, with the gift claimable right here.
function renderEarn() {
  const qSum = account?.quests?.list?.reduce((a, it) => a + (QUESTS[it.id]?.reward || 0), 0) || 0;
  const ways = [
    ['🎁', 'Free gift', `Every ${GIFT.hours} hours`, `+${GIFT.coins}`, 'gift'],
    ['📅', 'Daily bonus', 'First time you play each day', `+${REWARDS.daily.coins}`],
    ['📋', 'Daily quests', '3 new goals every day', qSum ? `+${qSum}` : 'up to +700'],
    ['🎮', 'Play a round', 'Every round you play', `+${REWARDS.playRound.coins}`],
    ['✅', 'Qualify', 'Make it to the next round', `+${REWARDS.qualify.coins}`],
    ['👑', 'Win the show', 'Take the crown', `+${REWARDS.winShow.coins}`],
    ['⭐', 'Level up', 'More XP, bigger reward', `+${levelUpReward((account?.level || 1) + 1)}`],
  ];
  if (auth.enabled && !account) ways.unshift(['🎉', 'Create an account', 'Welcome bonus, once', `+${REWARDS.starting.coins}`, 'signup']);
  const el = $('earnList'); el.innerHTML = '';
  for (const [ic, nm, sub, amt, act] of ways) {
    const d = document.createElement('div'); d.className = 'way';
    d.innerHTML = `<span class="wi">${ic}</span><span><b></b><small></small></span>`;
    d.querySelector('b').textContent = nm; d.querySelector('small').textContent = sub;
    if (act === 'gift') {
      const b = document.createElement('button'); b.className = 'btn green small'; b.id = 'earnGift';
      b.innerHTML = `<span>${giftReady() ? `Claim ${amt}` : giftLeft()}</span>`; b.disabled = !giftReady();
      b.onclick = () => { initAudio(); net.send({ t: 'gift' }); };
      d.appendChild(b);
    } else if (act === 'signup') {
      const b = document.createElement('button'); b.className = 'btn yellow small'; b.innerHTML = `<span>${amt}</span>`;
      b.onclick = () => { show('coinsModal', false); G.openAuth('signup'); }; d.appendChild(b);
    } else { const a = document.createElement('span'); a.className = 'amt'; a.textContent = amt; d.appendChild(a); }
    el.appendChild(d);
  }
  $('earnNote').textContent = account ? 'Coins buy outfits in the Avatar shop. Some items give you abilities too.'
    : G.pending ? `You have ${G.pending} coins waiting. Sign in or create an account to keep them.`
    : 'Guests earn coins too. Sign in before you leave and they are added to your account.';
}
// ---- free gift timer ----
G.giftAt = 0;   // time the next gift unlocks (ms since epoch)
const giftReady = () => Date.now() >= G.giftAt;
function giftLeft() {
  const s = Math.max(0, Math.ceil((G.giftAt - Date.now()) / 1000)), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60);
  return h ? `${h}h ${m}m` : m ? `${m}m` : `${s}s`;
}
function paintGift() {
  const r = giftReady();
  $('btnGift').classList.toggle('ready', r);
  $('giftTime').textContent = r ? 'Free!' : giftLeft();
  const eb = $('earnGift'); if (eb) { eb.disabled = !r; eb.firstChild.textContent = r ? `Claim +${GIFT.coins}` : giftLeft(); }
}
async function sendAuth() {
  if (!auth.user) return;
  try { net.send({ t: 'auth', jwt: await auth.jwt() }); }
  catch (e) { toast('Could not start your session. Please sign in again.'); await auth.signOut(); renderAccount(); }
}
async function signOut() {
  await auth.signOut();
  account = null;
  net.send({ t: 'logout', avatar: profile.avatar, ...(social?.helloFields() || {}) });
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
  // top-left profile card
  const lvl = account?.level || 1;
  $('lvlNum').textContent = lvl;
  $('pName').textContent = account ? account.username : (profile.name || 'Guest');
  if (account) { const base = xpForLevel(lvl), next = xpForLevel(lvl + 1); $('xpFill').style.width = Math.round((account.xp - base) / (next - base) * 100) + '%'; }
  else $('xpFill').style.width = '0%';
  $('pSub').textContent = account ? `${account.wins} wins, ${account.shows} shows` : auth.enabled ? 'Tap to sign in and keep your coins' : 'Playing as a guest';
  // wallet: real coins, or a guest's unbanked coins
  $('coinNum').textContent = account ? account.coins : (G.pending || 0);
  $('coinPend').textContent = !account && G.pending ? 'to keep' : '';
  if (account && account.giftWait != null) G.giftAt = Date.now() + account.giftWait;
  paintGift();
  // profile modal
  if (!auth.enabled) el.innerHTML = '<div class="guest">Playing as a guest<small>Accounts are not set up on this server yet, so coins and outfits are not saved.</small></div>';
  else if (!account) {
    el.innerHTML = `<div class="guest">${auth.user ? 'Signing you in…' : 'Playing as a guest'}<small>Sign in to save your avatar, coins and level.${G.pending ? ` Your ${G.pending} guest coins come with you.` : ''}</small></div>
      <div class="acts"><button class="btn green" id="accIn"><span>Sign in</span></button><button class="btn yellow" id="accUp"><span>Create account</span></button></div>`;
    $('accIn').onclick = () => { show('profileModal', false); G.openAuth('signin'); };
    $('accUp').onclick = () => { show('profileModal', false); G.openAuth('signup'); };
  } else {
    el.innerHTML = `<div class="acct-stats"><div><b>${account.coins}</b>coins</div><div><b>Lv ${lvl}</b>level</div><div><b>${account.wins}</b>wins</div><div><b>${account.qualified}</b>rounds qualified</div></div>
      <div class="acts"><button class="btn" id="accRename"><span>Rename</span></button><button class="btn red" id="accOut"><span>Sign out</span></button></div>`;
    $('accOut').onclick = () => { show('profileModal', false); signOut(); };
    $('accRename').onclick = () => {
      const n = prompt('New display name (2-16 characters)', account.username);
      if (n && n.trim().length >= 2) net.send({ t: 'rename', name: n.trim() });
    };
  }
  renderQuests();
  const w = $('wallet');
  w.textContent = account ? `🪙 ${account.coins}   Lv ${account.level}` : G.pending ? `🪙 ${G.pending}` : '';
  show('wallet', (!!account || !!G.pending) && G.mode !== 'menu');
}

async function showLeaderboard() {
  show('lbModal', true);
  const ol = $('lbList');
  ol.innerHTML = '<li>Loading…</li>';
  try {
    const rows = await fetch((globalThis.PV_API || '') + '/api/leaderboard').then(r => r.json());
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
  const L = globalThis.__live;     // Live London: the room is the city you're in, not the game's own room
  if (L) { const pub = !L.city || L.city === 'LONDON'; $('roomCode').textContent = pub ? 'Public' : L.city; $('roomKind').textContent = pub ? 'Public London' : 'Private city code'; }
  else { $('roomCode').textContent = r.code; $('roomKind').textContent = r.public ? 'Public room' : 'Private room'; }
  const list = $('playerList');
  list.innerHTML = '';
  r.players.filter(p => !p.bot || r.state !== 'lobby').forEach(p => {
    const li = document.createElement('li');
    li.innerHTML = `<span class="dot" style="background:${dotColor(p)}"></span><span></span><span class="tagx"></span>`;
    li.children[1].textContent = p.name + (p.id === net.id ? ' (you)' : '');
    li.children[2].textContent = [p.verified ? `Lv ${p.level}` : '', p.id === r.hostId ? '★ host' : '', p.bot ? 'BOT' : '', p.wins ? `🏆${p.wins}` : ''].filter(Boolean).join(' ');
    if (voice?.peers.has(p.id) || (p.id === net.id && voice?.on)) { const v = document.createElement('span'); v.className = 'vc' + (voice.speaking.has(p.id === net.id ? 'me' : p.id) ? ' talk' : ''); v.textContent = '🎙'; li.insertBefore(v, li.children[2]); }
    if (!p.bot && p.id !== net.id && social && !social.isFriend(p.name)) { const b = document.createElement('button'); b.className = 'btn small addf'; b.textContent = '+ Friend'; b.title = `Send ${p.name} a friend request`; b.onclick = () => social.addPlayer(p.id); li.appendChild(b); }
    list.appendChild(li);
  });
  show('hostControls', isHost() && !r.public && r.state === 'lobby');
  $('playlist').value = r.playlist;
  $('fillBots').checked = r.fillBots;
  const city = r.playlist === 'citydrive';
  document.body.classList.toggle('room-city', city);
  $('btnStart').querySelector('span').textContent = city ? '🚗 Drive into the city' : 'Start';
  show('lobbyCity', city && r.state === 'lobby');
}
function lobbyStatusText() {
  const r = G.room;
  if (!r) return '';
  if (r.state !== 'lobby') return 'Show in progress…';
  if (r.public) {
    if (r.autoStartAt) return `Show starts in ${Math.max(0, Math.ceil((r.autoStartAt - net.serverNow()) / 1000))}s`;
    return 'Waiting for players…';
  }
  if (r.playlist === 'citydrive') return isHost() ? 'Wait for your friends to join, then head into the city together.' : 'Waiting for the host to head into the city…';
  return isHost() ? "You're the host. Pick a mode or a single game, then press Start." : 'Waiting for the host to start…';
}

// ---------------- chat ----------------
const chatOpen = () => document.body.classList.contains('chat-open');
function openChat(focus = true) {
  if (G.mode === 'menu') return;
  document.body.classList.add('chat-open'); input.keys?.clear?.(); input.releaseTouches?.();
  G.unread = 0; $('chatBadge').classList.add('hidden');
  if (focus && !input.isTouch) $('chatInput').focus();
  const log = $('chatLog'); log.scrollTop = log.scrollHeight;
}
function closeChat() { document.body.classList.remove('chat-open'); $('chatInput').blur(); $('chatInput').value = ''; }
function sendChat(text) {
  text = String(text || '').trim();
  if (text) net.send({ t: 'chat', text });
}
function buildChat() {
  const q = $('quickChat');
  QUICK_CHAT.forEach((t, i) => { const b = document.createElement('button'); b.innerHTML = `<span class="qk">${(i + 1) % 10}</span>`; b.append(t); b.onclick = () => { net.send({ t: 'chat', q: i }); sfx.click(); if (input.isTouch) closeChat(); }; q.appendChild(b); });
  QUICK_EMOJI.forEach((e) => { const b = document.createElement('button'); b.className = 'emo'; b.textContent = e; b.onclick = () => { sendChat(e); sfx.click(); if (input.isTouch) closeChat(); }; q.appendChild(b); });
  $('chatSend').onclick = () => { sendChat($('chatInput').value); $('chatInput').value = ''; if (input.isTouch) closeChat(); else $('chatInput').focus(); };
  $('chatClose').onclick = closeChat;
  $('btnChat').addEventListener('click', () => chatOpen() ? closeChat() : openChat(false));
  $('chatInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); sendChat($('chatInput').value); closeChat(); }
    else if (e.key === 'Escape') { e.preventDefault(); closeChat(); }
    e.stopPropagation();
  });
  $('chatHint').textContent = 'Enter to chat, T for quick chat';
}
function addChat(m) {
  const d = document.createElement('div');
  if (m.sys) { d.className = 'msg sys'; d.textContent = m.text; }
  else {
    d.className = 'msg' + (m.id === net.id ? ' mine' : '') + (m.quick ? ' quick' : '');
    const b = document.createElement('span'); b.className = 'who'; b.style.color = `color-mix(in srgb, ${m.color} 55%, #ffffff)`; b.textContent = m.name;
    d.append(b, document.createTextNode(m.text));
    // speech bubble over the sender's head
    const ch = m.id === net.id ? me.char : (G.avatars.get(m.id)?.char || G.bots.get(m.id)?.char);
    ch?.say?.(m.text);
    if (m.id !== net.id) sfx.click?.();
    if (input.isTouch && !chatOpen() && m.id !== net.id) { G.unread = (G.unread || 0) + 1; $('chatBadge').textContent = G.unread > 9 ? '9+' : G.unread; $('chatBadge').classList.remove('hidden'); }
  }
  const log = $('chatLog');
  log.appendChild(d);
  while (log.children.length > 40) log.firstChild.remove();
  log.scrollTop = log.scrollHeight;
}
addEventListener('keydown', (e) => {
  const typing = document.activeElement && ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName);
  if (typing || G.mode === 'menu' || editor.isOpen) return;
  if (e.key === 'Enter') { e.preventDefault(); openChat(true); }
  else if (e.code === 'KeyT') { e.preventDefault(); chatOpen() ? closeChat() : openChat(false); }
  else if (e.key === 'Escape' && chatOpen()) closeChat();
  else if (/^Digit[0-9]$/.test(e.code) && chatOpen() && !e.repeat) {
    const i = (+e.code.slice(5) + 9) % 10; if (QUICK_CHAT[i]) { net.send({ t: 'chat', q: i }); closeChat(); e.stopImmediatePropagation(); }
  }
  else if (e.code === 'KeyF' && G.mode === 'round' && G.myStatus !== 'alive') nextSpectate();
  else if (e.code === 'KeyE' && life?.on && G.mode === 'round') life.action();
  else if (e.code === 'KeyM' && life?.on) { if ($('phone').classList.contains('hidden')) life.openPhone(); else show('phone', false); }
  else if (e.code === 'KeyP' && life?.on && G.mode === 'round') life.toggleAuto();
  else if (e.code === 'KeyC' && drive?.on && !life?.onFoot) drive.setType(drive.type + 1);
  else if (e.code === 'KeyF' && drive?.on && G.myStatus === 'alive' && !life?.onFoot) drive.toggleFly();
}, true);

// ---------------- modes ----------------
function enterHub() {
  G.mode = 'hub';
  document.body.classList.remove('home');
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
    document.querySelector('.lobby-card').classList.add('collapsed'); $('btnLobbyToggle').firstChild.textContent = '▸';
  }
}
function enterMenu() {
  G.mode = 'menu';
  document.body.classList.add('home'); closeChat();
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
    if (id === net.id) { me.body.teleport(sp.x, sp.y, sp.z, sp.ry); me.body.bestZ = sp.z; me.body.bestNode = 0; me.body.chanceUsed = false; G.mySpawn = sp; input.yaw = sp.ry + Math.PI; input.pitch = 0.35; if (G.level.drive) drive.start(G.level, sp); if (G.level.city) life.start(G.level); }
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
  if (G.level?.drive) return 'Free roam: drive, walk, shop, work and explore. Press M for maps and jobs, E to get in or out';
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
    const bot = { id: b.id, body, skill: b.skill, mem: {}, stuck: 0, status: st, think: 0, act: { x: 0, z: 0, jump: false, dive: false } };
    if (G.level.drive) drive.botCar(bot, { x: body.pos.x, z: body.pos.z, ry: body.ry });
    G.bots.set(b.id, bot);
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
net.on('giftWait', (m) => { G.giftAt = Date.now() + m.wait; paintGift(); toast(`Your next free gift is ready in ${giftLeft()}.`); });
net.on('chatSlow', (m) => addChat({ sys: true, text: m.text || 'Slow down a little, then try again.' }));
net.on('reward', (m) => {
  if (m.quiet) { if (m.profile) account = { ...account, ...m.profile, avatar: account?.avatar || m.profile.avatar }; if (m.guest) G.pending = m.pending; renderAccount(); return; }
  if (m.labels?.includes('Free gift')) { G.giftAt = Date.now() + GIFT.hours * 3600e3; sfx.win(); paintGift(); renderEarn(); toast(`🎁 Free gift: +${m.coins} 🪙${m.guest ? '. Sign in to keep it' : ''}`, 3200); }
  if (m.guest) { G.pending = m.pending; renderAccount(); if (!m.labels?.includes('Free gift')) setTimeout(() => toast(`+${m.coins} 🪙 ${auth.enabled ? '(sign in to keep them)' : ''}`, 3000), 1600); return; }
  if (m.labels?.includes('Free gift')) { if (m.profile) { account = { ...account, ...m.profile, avatar: account?.avatar || m.profile.avatar }; renderAccount(); editor.refresh(); } return; }
  if (m.labels?.includes(REWARDS.guest.label)) G.pending = 0;
  if (m.profile) { account = { ...account, ...m.profile, avatar: account?.avatar || m.profile.avatar }; renderAccount(); editor.refresh(); }
  const bits = [m.coins ? `+${m.coins} 🪙` : '', m.xp ? `+${m.xp} XP` : ''].filter(Boolean).join('  ');
  if (bits) setTimeout(() => toast(`${m.labels.join(', ')}: ${bits}`, 3200), 1600);
  if (m.levelUp) setTimeout(() => { banner(`LEVEL ${m.levelUp}!`, 'good', 2200); sfx.win(); }, 2600);
});
net.on('bought', (m) => { sfx.qualify(); toast(`Unlocked ${findItem(m.slot, m.id)?.name || 'item'}!`); });
net.on('authFailed', (m) => { toast(m.text); auth.signOut().then(renderAccount); });
net.on('signedOutElsewhere', () => { account = null; renderAccount(); toast('You signed in somewhere else, so this tab is now a guest.', 5000); });
net.on('lobby', () => enterHub());
net.on('roundIntro', startRound);
net.on('s', (m) => {
  if (G.mode === 'podium' || performance.now() - G.levelLoadedAt < 400) return; // ignore stale positions from the previous level
  for (const [id, x, y, z, ry, a, car, home] of m.l) {
    if (id === net.id || G.bots.has(id)) continue;
    const av = G.avatars.get(id);
    if (!av) continue;
    av.carT = Array.isArray(car) ? car : null;   // their car, when they're out of it
    av.home = typeof home === 'string' ? home : null;   // which house is theirs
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
net.on('coinGone', (m) => { G.level?.removeCoin?.(m.c); G.coinPending.delete(m.c); });
net.on('joinRound', (m) => { const r = G.round; if (!r) return; if (!r.participants.includes(m.id)) r.participants.push(m.id); r.status.set(m.id, 'alive'); });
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
  pickups(id, body);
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
// Coin Rush and City Drive pickups (the server confirms them)
function pickups(id, body) {
  const L = G.level;
  if (!L.coins || G.mode !== 'round') return;
  const spots = L.spots || COIN_SPOTS, R = L.pickR || 1.1;
  for (const [c, k] of L.coins) {
    if (G.coinPending.has(c)) continue;
    const [x, y, z] = spots[k.spot];
    const ring = L.drive && k.spot >= (L.ringFrom ?? Infinity);
    const r = ring ? 3.6 : L.drive && k.spot >= (L.dropFrom ?? Infinity) ? R + 1.6 : R;
    const yok = ring ? Math.abs(y - body.pos.y - 0.6) < 3.4 : L.drive ? body.pos.y < 4 : Math.abs(y - 0.9 - body.pos.y) < 1.6;
    if (Math.hypot(x - body.pos.x, z - body.pos.z) < r && yok) { G.coinPending.add(c); net.send({ t: 'coin', id, c }); }
  }
}
// everyone else's car position, for car-on-car nudges
function otherCars(exceptId) {
  const out = [];
  for (const [id, a] of G.avatars) if (id !== exceptId && a.char.root.visible !== undefined && a.target && (a.target.a & 64) && !G.bots.has(id)) out.push({ x: a.char.root.position.x, y: 0, z: a.char.root.position.z });
  for (const b of G.bots.values()) if (b.car && b.id !== exceptId && b.status === 'alive') out.push(b.car);
  for (const a of G.avatars.values()) if (a.carT && a.dcx != null) out.push({ x: a.dcx, y: a.dcy || 0, z: a.dcz });
  if (exceptId !== net.id && drive?.car) out.push(drive.car);
  return out;
}
function driveTick(h, t, act, inRound) {
  const live = inRound && G.myStatus === 'alive' && t >= 0;
  const c = drive.car;
  if (life?.on && life.onFoot) {
    if (live) life.walkStep(h, act);
    const w = life.walker;
    me.body.pos.x = w.x; me.body.pos.y = w.y; me.body.pos.z = w.z; me.body.ry = w.ry; me.body.vel.x = w.vx; me.body.vel.z = w.vz;
    if (life.remote && live) { drive.stepLocal(life.remoteCtrl(), otherCars(net.id), h); life.carStep(c, h); for (const e of c.events) if (e === 'bump') sfx.bump(); }   // you, driving it remotely
    else if (life.summon && live) { drive.stepLocal(life.summonCtrl(h), otherCars(net.id), h); life.carStep(c, h); }   // your car, driving itself to you
    else { c.vx = c.vz = 0; c.speed = 0; if (life.parked) life.carStep(c, h); }
    c.events.length = 0;
    if (live) pickups(net.id, me.body);
    return driveBots(h, t, inRound);
  }
  const ctrl = live ? (life?.auto ? life.autoCtrl(input.drive(), h) : input.drive()) : { throttle: 0, steer: 0, brake: true, boost: false };
  drive.stepLocal(ctrl, otherCars(net.id), h);
  if (life?.on) life.carStep(c, h);
  me.body.pos.x = c.x; me.body.pos.y = c.y; me.body.pos.z = c.z; me.body.ry = c.ry;
  me.body.vel.x = c.vx; me.body.vel.z = c.vz;
  if (act.power && live) sfx.horn();
  for (const e of c.events) {
    if (e === 'bump') { sfx.bump(); fx.sparks({ x: c.x, y: 0.8, z: c.z }); navigator.vibrate?.(15); }
    else if (e === 'launch') sfx.launch();
    else if (e === 'land') { sfx.land(); fx.dust(me.body.pos); }
    else if (e.startsWith('air:')) { banner(`✈️ ${e.slice(4)}s air time`, 'good', 1100); }
    else if (e === 'takeoff') { sfx.launch(); toast('✈️ Flying. Space to climb, X to dive, F to land', 2600); }
    else if (e === 'landing') sfx.respawn();
  }
  c.events.length = 0;
  if (live) pickups(net.id, me.body);
  driveBots(h, t, inRound);
}
function driveBots(h, t, inRound) {
  // bots (host only)
  if (inRound && isHost() && t >= 0) for (const b of G.bots.values()) {
    if (b.status !== 'alive' || !b.car) continue;
    b.think -= h;
    if (b.think <= 0) { b.act = G.level.botThink(b, t) || b.act; b.think = 0.08; }
    drive.stepBot(b, b.act, otherCars(b.id), h);
    b.car.events.length = 0;
    b.body.pos.x = b.car.x; b.body.pos.y = b.car.y; b.body.pos.z = b.car.z; b.body.ry = b.car.ry;
    pickups(b.id, b.body);
  }
}
function simulate(h, t, act, inRound) {
  if (drive?.on && G.mode === 'round') return driveTick(h, t, act, inRound);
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
  requestAnimationFrame(frame);
  if (world.skipFrame()) return;           // battery saver: 30 fps
  updateTopbar();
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
  if (!(drive?.on && (G.mode === 'round' || G.mode === 'results'))) {
  me.char.root.position.set(me.body.pos.x, me.body.pos.y, me.body.pos.z);
  me.char.root.rotation.y = me.body.ry;
  me.char.setStatus({ bomb: G.bomb.holders.has(net.id), shield: me.body.shieldT > 0, frozen: me.body.frozenT > 0 });
  me.char.fuseLeft = G.bomb.fuseAt ? (G.bomb.fuseAt - now) / 1000 : undefined;
  me.char.animate(dt, { grounded: me.body.onGround, diving: me.body.diving, stunned: me.body.stun > 0, speed: me.body.onGround ? hs : 0, boost: me.body.jetting || me.body.gliding || me.body.boostT > 0 });
  if (me.body.boostT > 0 || me.body.sprintT > 0) fx.trail(me.body.pos, me.body.sprintT > 0 ? '#ffe156' : '#ffffff');
  }
  // power cooldown HUD
  {
    const P = POWERS[G.myPower || 'dash'], left = me.body.powerCd || 0, frac = left / P.cd;
    $('powerHud').querySelector('.cd').style.transform = `scaleX(${frac})`;
    $('powerHud').classList.toggle('ready', left <= 0);
    $('btnPower').querySelector('.cd').style.setProperty('--cd', `${Math.round(frac * 100)}%`);
    show('powerHud', (G.mode === 'hub' || (G.mode === 'round' && G.myStatus === 'alive')) && !editor.isOpen && !drive?.on);
  }

  // --- City Drive: everyone in cars ---
  if (drive?.on && (G.mode === 'round' || G.mode === 'results')) {
    const c = drive.car;
    const meIn = G.round?.status.get(net.id) === 'alive' || G.mode === 'results';
    const walking = life?.on && life.onFoot;
    if (meIn) drive.place(net.id, c.x, c.y, c.z, c.ry, { type: c.type, steer: c.steer, boosting: c.boosting, drift: c.drift, vy: c.vy, flying: c.flying }, walking ? null : me.char, dt); else drive.hide(net.id);
    if (walking) { const w = life.walker; me.char.root.visible = !life.riding; me.char.root.scale.setScalar(1); me.char.root.position.set(w.x, w.y, w.z); me.char.root.rotation.y = w.ry; }
    const dots = [];
    for (const [id, a] of G.avatars) {
      const bot = G.bots.get(id);
      const alive = G.round?.participants.includes(id) && G.round.status.get(id) === 'alive';
      if (!alive) { drive.hide(id); drive.hide(id + ':car'); a.char.root.visible = false; continue; }
      if (a.carT && !bot) {
        const [qx, qy, qz, qr, qt] = a.carT, k2 = 1 - Math.exp(-dt * 10), jump = a.dcx == null || Math.hypot(qx - a.dcx, qz - a.dcz) > 25;
        a.dcx = jump ? qx : a.dcx + (qx - a.dcx) * k2; a.dcz = jump ? qz : a.dcz + (qz - a.dcz) * k2; a.dcy = jump ? qy : a.dcy + (qy - a.dcy) * k2; a.dcr = jump ? qr : angleLerp(a.dcr, qr, k2);
        drive.place(id + ':car', a.dcx, a.dcy, a.dcz, a.dcr, { type: qt | 0, steer: 0, boosting: false, drift: 0, vy: 0, flying: a.dcy > 1 }, null, dt);
      } else { drive.hide(id + ':car'); a.dcx = null; }
      let x, y, z, ry, info;
      if (bot?.car) { const k = bot.car; x = k.x; y = k.y; z = k.z; ry = k.ry; info = { type: k.type, steer: k.steer, boosting: k.boosting, drift: k.drift }; }
      else if (a.target) {
        const tg = a.target, root = a.char.root, kk = 1 - Math.exp(-dt * 12);
        const far = Math.hypot(tg.x - root.position.x, tg.z - root.position.z) > 25;
        a.cx = far || a.cx == null ? tg.x : a.cx + (tg.x - a.cx) * kk; a.cz = far || a.cz == null ? tg.z : a.cz + (tg.z - a.cz) * kk;
        a.cy = a.cy == null ? tg.y : a.cy + (tg.y - a.cy) * kk; a.cr = a.cr == null ? tg.ry : angleLerp(a.cr, tg.ry, kk);
        x = a.cx; y = a.cy; z = a.cz; ry = a.cr; info = drive.info(tg.a);
        if (tg.a === 2) { drive.hide(id); a.char.root.visible = false; continue; }   // a passenger in someone's car
        if (!(tg.a & 64)) {   // out of their car, walking about
          drive.hide(id); const root = a.char.root; root.visible = true; root.scale.setScalar(1); root.position.set(x, y, z); root.rotation.y = ry;
          const sp = a.wx == null ? 0 : Math.hypot(x - a.wx, z - a.wz) / Math.max(dt, 1e-3); a.wx = x; a.wz = z; a.wsp = (a.wsp || 0) + (sp - (a.wsp || 0)) * Math.min(1, dt * 6);
          a.char.animate(dt, { grounded: true, diving: false, stunned: false, speed: a.wsp });
          dots.push({ x, z, color: playerInfo(id)?.avatar?.shirtColor || '#ff4fa3' });
          continue;
        }
      } else { drive.hide(id); continue; }
      drive.place(id, x, y, z, ry, info, a.char, dt);
      a.char.animate(dt, { grounded: true, diving: false, stunned: false, speed: 0 });
      dots.push({ x, z, color: playerInfo(id)?.avatar?.shirtColor || '#ff4fa3' });
    }
    me.char.animate(dt, walking ? { grounded: life.walker.onGround, diving: false, stunned: false, speed: life.walker.speed || 0, sit: life.sitting ? (life.sitting.lie ? 2 : 1) : 0 } : { grounded: true, diving: false, stunned: false, speed: 0 });
    life?.frame(dt);
    drive.hud(dots);
    setHum(G.muted || walking ? null : c.speed, c.boosting);
  }
  // --- avatars ---
  for (const [id, a] of G.avatars) {
    if (drive?.on && (G.mode === 'round' || G.mode === 'results')) break;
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
  document.body.classList.toggle('home', G.mode === 'menu');
  document.body.classList.toggle('in-lobby', G.mode === 'hub');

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
    if (drive?.on && !spectating && life?.on && life.onFoot) { life.camera(dt); G.lastYaw = input.yaw; }
    else if (drive?.on && !spectating) { drive.camera(dt, (input.yaw - (G.lastYaw ?? input.yaw))); G.lastYaw = input.yaw; }
    else {
      if (!spectating && (G.mode === 'hub' || (inRound && G.myStatus === 'alive')) && me.body.onGround !== false) input.autoFollow(me.body.ry, hs, dt);
      world.follow(focus, input.yaw, input.pitch, (input.zoom || 9) * (innerHeight > innerWidth ? 1.25 : 1), dt);
    }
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
      msg.a = drive?.on ? (life?.onFoot ? (life.riding ? 2 : 1) : carFlags(drive.car)) : flagsOf(me.body);
    }
    if (msg.p && life?.on && life.home?.id) msg.hm = life.home.id;
    if (msg.p && drive?.on && life?.on && life.onFoot && life.parked) { const k = drive.car; msg.c = [k.x, k.y, k.z, k.ry].map(v => Math.round(v * 100) / 100).concat(k.type | 0); }
    if (G.bots.size) msg.b = [...G.bots.values()].filter(b => b.status === 'alive')
      .map(b => [b.id, ...[b.body.pos.x, b.body.pos.y, b.body.pos.z, b.body.ry].map(v => Math.round(v * 100) / 100), b.car ? carFlags(b.car) : flagsOf(b.body)]);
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
  if (r.game === 'citydrive') { const d = new Date(); tEl.textContent = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; tEl.classList.remove('low'); }
  else { tEl.textContent = `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`; tEl.classList.toggle('low', left < 10 && t > 0); }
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
  } else if ((r.game === 'coinrush' || r.game === 'citydrive') && t >= 0) {
    const mine = G.scores.get(net.id) || 0;
    const sorted = [...r.participants].map(id => G.scores.get(id) || 0).sort((a, b) => b - a);
    const rank = sorted.indexOf(mine) + 1;
    special = r.game === 'citydrive' ? (mine ? `🪙 ${mine} collected on the streets` : '') : `🪙 ${mine} coin${mine === 1 ? '' : 's'}, rank ${rank} of ${sorted.length}`;
    danger = r.game === 'coinrush' && r.status.get(net.id) === 'alive' && rank > r.qualify;
  } else if (r.game === 'lava' && t >= 0) {
    const gap = me.body.pos.y - G.level.killY;
    special = G.myStatus === 'alive' ? `🌋 Lava is ${Math.max(0, gap).toFixed(1)} m below you` : '🌋 The lava keeps rising…';
    danger = G.myStatus === 'alive' && gap < 4;
  }
  $('special').textContent = special;
  $('special').classList.toggle('danger', danger);
  show('special', !!special);
  if (r.game === 'citydrive') $('roundStat').textContent = 'Free roam';
  else if (r.type === 'score') $('roundStat').textContent = r.qualify === 1 ? 'Most points wins' : `Top ${r.qualify} qualify`;
  else if (r.type === 'race') $('roundStat').textContent = `Qualified ${st.filter(s => s === 'finished').length}/${r.qualify}`;
  else $('roundStat').textContent = `${st.filter(s => s === 'alive').length} left, ` + (r.final ? 'last one wins' : `${r.qualify} qualify`);
}

// ---------------- boot ----------------
// wait (briefly) for the web font so name tags and signs drawn into 3D textures use it too
initDrive();
// ---------------- tech UI: pointer glow, ripples, live status, palette, shortcuts ----------------
document.addEventListener('pointermove', (e) => {
  const el = e.target.closest?.('.lit, .btn');
  if (!el) return;
  const r = el.getBoundingClientRect();
  el.style.setProperty('--mx', `${e.clientX - r.left}px`); el.style.setProperty('--my', `${e.clientY - r.top}px`);
}, { passive: true });
for (const el of document.querySelectorAll('.panel, .rail button, .profile, .modal-card, .lobby-card')) el.classList.add('lit');
document.addEventListener('pointerdown', (e) => {
  const b = e.target.closest?.('.btn, .play-btn');
  if (!b) return;
  const r = b.getBoundingClientRect(), d = Math.max(r.width, r.height) * 2, rp = document.createElement('span');
  rp.className = 'ripple'; rp.style.width = rp.style.height = d + 'px';
  rp.style.left = (e.clientX - r.left - d / 2) + 'px'; rp.style.top = (e.clientY - r.top - d / 2) + 'px';
  b.appendChild(rp); setTimeout(() => rp.remove(), 600);
});
// live status chip: players online and your ping
const pollStats = () => fetch((globalThis.PV_API || '') + '/api/stats').then(r => r.json()).then(st => { G.online = st.online; }).catch(() => {});
if (!globalThis.PV_LOCAL) { pollStats(); setInterval(pollStats, 15000); }   // Live London has no server to ask
setInterval(() => {
  const ok = !!net.id, rtt = Math.round(net.rtt || 0);
  $('liveChip').classList.toggle('bad', !ok);
  $('liveText').innerHTML = ok ? `<b>${Math.max(1, G.online || 0)}</b> online, <b>${rtt}</b> ms` : 'Offline';
}, 1000);
// command palette (Ctrl/Cmd + K)
const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
$('cmdkKey').textContent = isMac ? '⌘ K' : 'Ctrl K';
const COMMANDS = () => [
  { i: '▶', t: `Play ${G.MODES.find(m => m.id === G.quickMode)?.name || 'Classic'}`, k: 'Enter', run: () => $('btnQuick').click() },
  ...G.MODES.map(m => ({ i: m.icon, t: `Play ${m.name}`, s: m.desc, run: () => { G.quickMode = m.id; G.paintModes(); $('btnQuick').click(); } })),
  { i: '➕', t: 'Create a private room', run: () => $('btnCreate').click() },
  { i: '🎨', t: 'Edit avatar', k: 'A', run: () => $('btnAvatar').click() },
  { i: '🎁', t: 'Claim free gift', run: () => $('btnGift').click() },
  { i: '🪙', t: 'Ways to get coins', run: () => $('coinPill').click() },
  { i: '📋', t: 'Daily quests', k: 'Q', run: () => $('btnQuests').click() },
  { i: '🏆', t: 'Leaderboard', k: 'L', run: () => $('btnBoard').click() },
  { i: '🎮', t: 'All games', k: 'G', run: () => $('btnGames').click() },
  { i: '⚙️', t: 'Settings and themes', run: () => $('btnSettingsHome').click() },
  { i: '👥', t: 'Friends', k: 'F', run: () => $('navFriends').click() },
  { i: '🛡️', t: 'Parental controls', run: () => social.openParental() },
  { i: '🛠️', t: 'Make a game for PARTYVERSE', run: () => show('devModal', true) },
  { i: '✉️', t: 'Contact us', s: 'partyverse@agentmail.to', run: () => { location.href = 'mailto:partyverse@agentmail.to'; } },
  { i: '👤', t: account ? 'Profile' : 'Sign in', run: () => $('profileCard').click() },
];
let palSel = 0, palItems = [];
function paintPalette() {
  const q = $('palIn').value.trim().toLowerCase();
  const code = /^[a-z0-9]{4}$/i.test(q) ? [{ i: '🔑', t: `Join room ${q.toUpperCase()}`, run: () => { $('codeInput').value = q.toUpperCase(); $('btnJoin').click(); } }] : [];
  palItems = [...code, ...COMMANDS().filter(c => !q || (c.t + ' ' + (c.s || '')).toLowerCase().includes(q))];
  palSel = Math.min(palSel, Math.max(0, palItems.length - 1));
  const ul = $('palList'); ul.innerHTML = '';
  palItems.forEach((c, n) => {
    const li = document.createElement('li'); li.setAttribute('role', 'option'); li.className = n === palSel ? 'on' : '';
    li.innerHTML = `<i>${c.i}</i><span></span>${c.s ? '<small></small>' : ''}${c.k ? `<kbd>${c.k}</kbd>` : ''}`;
    li.querySelector('span').textContent = c.t; if (c.s) li.querySelector('small').textContent = c.s;
    li.onmouseenter = () => { palSel = n; ul.querySelectorAll('li').forEach((x, m) => x.className = m === n ? 'on' : ''); };
    li.onclick = () => runPal(n);
    ul.appendChild(li);
  });
}
function openPalette() { if (G.mode !== 'menu' && G.mode !== 'hub') return; show('palette', true); $('palIn').value = ''; palSel = 0; paintPalette(); setTimeout(() => $('palIn').focus(), 10); }
function closePalette() { show('palette', false); $('palIn').blur(); }
function runPal(n) { const c = palItems[n]; closePalette(); c?.run(); }
$('btnCmdk').onclick = openPalette;
$('palIn').addEventListener('input', () => { palSel = 0; paintPalette(); });
$('palIn').addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.key === 'ArrowDown') { e.preventDefault(); palSel = (palSel + 1) % Math.max(1, palItems.length); paintPalette(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); palSel = (palSel - 1 + palItems.length) % Math.max(1, palItems.length); paintPalette(); }
  else if (e.key === 'Enter') { e.preventDefault(); runPal(palSel); }
  else if (e.key === 'Escape') closePalette();
});
$('palette').addEventListener('pointerdown', (e) => { if (e.target.id === 'palette') closePalette(); });
// home-screen shortcuts
addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.code === 'KeyK') { e.preventDefault(); $('palette').classList.contains('hidden') ? openPalette() : closePalette(); return; }
  const typing = document.activeElement && ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName);
  if (typing || G.mode !== 'menu' || editor.isOpen || !$('palette').classList.contains('hidden') || document.querySelector('.modal:not(.hidden)')) return;
  if (e.key === 'ArrowRight') G.stepMode(1); else if (e.key === 'ArrowLeft') G.stepMode(-1);
  else if (e.key === 'Enter') $('btnQuick').click();
  else if (e.code === 'KeyA') $('btnAvatar').click(); else if (e.code === 'KeyQ') $('btnQuests').click();
  else if (e.code === 'KeyL') $('btnBoard').click(); else if (e.code === 'KeyG') $('btnGames').click();
  else if (e.code === 'KeyF') $('navFriends').click(); else if (e.code === 'KeyH') $('navHome').click();
});
$('carBtn').onclick = () => drive.setType(drive.type + 1);
$('btnFly').onclick = () => drive.toggleFly();
// ---------------- platform: friends, voice, parental controls, developer programme ----------------
social = new Social({ net, $, show, toast, sfx, isSignedIn: () => !!account,
  onJoin: (code) => { initAudio(); sendHello(); net.send({ t: 'join', code }); document.body.classList.remove('show-friends'); },
  playerName: () => profile.name });
social.inRoom = () => G.mode === 'hub' || G.mode === 'round' || G.mode === 'results' || G.mode === 'podium';
social.roomCode = () => G.room?.code;
life = new Life({ world, $, show, toast, sfx, net, input, me, drive, getCode: () => social?.state?.code,
  coins: () => account ? account.coins : (G.pending || 0), openAvatar: () => $('btnAvatar').click(),
  onAccount: (m) => {
    if (m.party) { net.send({ t: 'leave' }); setTimeout(() => { G.quickMode = 'show'; G.paintModes?.(); $('btnQuick').click(); }, 900); return; }
    if (m.profile) { account = { ...account, ...m.profile, avatar: account?.avatar || m.profile.avatar }; } else if (m.pending != null) G.pending = m.pending;
    renderAccount();
  } });
drive.life = life;
// who else is in the city: for directions to friends (and anyone else) in your session
life.players = () => {
  const out = [];
  if (!G.round || G.round.game !== 'citydrive') return out;
  for (const [id, a] of G.avatars) {
    if (id === net.id || G.round.status.get(id) !== 'alive') continue;
    const info = playerInfo(id); if (!info) continue;
    const b = G.bots.get(id), x = b?.car ? b.car.x : a.cx ?? a.target?.x, z = b?.car ? b.car.z : a.cz ?? a.target?.z;
    if (x == null) continue;
    out.push({ id, name: info.name, x, z, bot: !!info.bot, friend: !!social?.isFriend(info.name), walking: !b && a.target && !(a.target.a & 64) && a.target.a !== 2, riding: a.target?.a === 2, home: a.home });
    if (a.carT && a.dcx != null) out.push({ id: id + ':car', owner: id, name: info.name, x: a.dcx, z: a.dcz, bot: false, friend: !!social?.isFriend(info.name), walking: false, riding: false, detached: true });
  }
  return out;
};
life.isFriend = (name) => !!social?.isFriend(name);
life.rideTarget = (id) => {
  const a = G.avatars.get(id); if (!a?.target || G.round?.status.get(id) !== 'alive') return null;
  if (a.carT && a.dcx != null) return { x: a.dcx, y: a.dcy, z: a.dcz, ry: a.dcr, driving: true };   // their car, without them in it
  if (a.cx == null) return null;
  return { x: a.cx, y: a.cy, z: a.cz, ry: a.cr, driving: !!(a.target.a & 64) };
};
net.on('car', (m) => life?.onCar(m));
social.onNavigate = (name, check) => { if (!check) { show('phone', false); document.body.classList.remove('show-friends'); } return life.navigateTo(name, check); };
// game controllers: say hello, and A on the home screen starts a game
addEventListener('gamepadconnected', (e) => toast(`🎮 ${/xbox|xinput/i.test(e.gamepad.id) ? 'Xbox controller' : /playstation|dualshock|dualsense|054c/i.test(e.gamepad.id) ? 'PlayStation controller' : 'Controller'} connected. Left stick moves, A jumps or boosts, Y gets in and out, Start opens the phone`, 4200));
input.onPad = (k) => {
  if (G.mode === 'menu' && k === 'a' && $('authModal').classList.contains('hidden')) $('btnQuick').click();
  else if (G.mode === 'menu' && k === 'start') $('btnSettingsHome')?.click();
  else if (k === 'b') document.querySelector('.modal:not(.hidden) [data-close]')?.click();
};
social.onTimesUp = () => { if (G.room) net.send({ t: 'leave' }); };
voice = new Voice({ net, toast, onChange: () => paintVoice() });
function paintVoice() {
  const inRoom = !!G.room && G.mode !== 'menu';
  const strip = $('voiceStrip');
  show('voiceStrip', voice.on && inRoom);
  if (voice.on && inRoom) {
    strip.innerHTML = '';
    const add = (name, cls, icon) => { const s = document.createElement('span'); s.className = cls; s.innerHTML = `<i>${icon}</i>`; s.append(name); strip.appendChild(s); };
    add(voice.mode === 'open' ? 'You (open mic)' : voice.live ? 'You (talking)' : input.isTouch ? 'You (hold 🎙)' : 'You (hold V)', 'me' + (voice.live ? ' live' : '') + (voice.speaking.has('me') ? ' talk' : ''), voice.live ? '🎙' : '🔇');
    for (const id of voice.peers.keys()) add(G.room?.players.find(p => p.id === id)?.name || 'Friend', (voice.speaking.has(id) ? 'talk' : '') + (voice.muted.has(id) ? ' muted' : ''), voice.muted.has(id) ? '🔇' : '🔊');
    if (!voice.peers.size) add('No friends on voice yet', '', '·');
  }
  show('btnMic', voice.on && inRoom && voice.mode === 'ptt' && input.isTouch);
  const vb = $('btnVoiceRoom'); if (vb) vb.firstChild.textContent = voice.on ? '🎙 Voice on' : '🎙 Voice off';
  $('voiceSeg').querySelectorAll('button').forEach(b => b.classList.toggle('sel', b.dataset.v === (voice.on ? voice.mode : 'off')));
  renderLobby();
}
const startVoice = async (mode) => { if (mode) voice.setMode(mode); if (!voice.on) await voice.enable(true); paintVoice(); };
$('btnVoiceRoom').onclick = () => voice.on ? voice.enable(false) : startVoice();
$('voiceSeg').querySelectorAll('button').forEach(b => b.onclick = () => b.dataset.v === 'off' ? voice.enable(false) : startVoice(b.dataset.v));
addEventListener('keydown', (e) => { if (e.code === 'KeyV' && !e.repeat && voice.on && !['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) voice.setTalking(true); });
addEventListener('keyup', (e) => { if (e.code === 'KeyV' && voice.on) voice.setTalking(false); });
const mic = $('btnMic');
mic.addEventListener('pointerdown', (e) => { e.preventDefault(); mic.classList.add('down'); voice.setTalking(true); });
for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) mic.addEventListener(ev, () => { mic.classList.remove('down'); voice.setTalking(false); });
// parental controls
// camera: turns with you (default) or only when you drag
{ const paint = () => $('camSeg').querySelectorAll('button').forEach(b => b.classList.toggle('sel', (b.dataset.cam === 'on') === (input.autoCam !== false)));
  try { input.autoCam = localStorage.getItem('pv-autocam') !== 'off'; } catch { input.autoCam = true; }
  $('camSeg').querySelectorAll('button').forEach(b => b.onclick = () => { input.autoCam = b.dataset.cam === 'on'; try { localStorage.setItem('pv-autocam', b.dataset.cam); } catch {} paint(); sfx.click(); });
  paint(); }
$('btnParental').onclick = () => { show('settingsModal', false); social.openParental(); };
$('parUnlock').onclick = () => social.checkPin();
$('parPin').addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') social.checkPin(); });
$('parSave').onclick = () => social.saveParental();
// navigation
const setNav = (id) => document.querySelectorAll('.rail button').forEach(b => b.classList.toggle('on', b.id === id));
const openFriends = () => { if (globalThis.__liveOpen) return globalThis.__liveOpen();   // Live London: its own friends
  const sheet = innerWidth <= 980 || innerHeight <= 520 || G.mode !== 'menu';
  if (sheet) document.body.classList.add('show-friends');
  else { $('friendsPanel').animate([{ boxShadow: '0 0 0 3px rgba(91,140,255,.8)' }, { boxShadow: '0 0 0 0 rgba(91,140,255,0)' }], 700); $('frAddIn').focus(); }
  setNav('navFriends');
};
$('navFriends').onclick = openFriends;
$('btnFriendsRoom').onclick = () => globalThis.__liveOpen ? globalThis.__liveOpen() : openFriends();   // Live London has its own friends
$('navHome').onclick = () => { document.body.classList.remove('show-friends'); setNav('navHome'); $('dash').scrollTo({ top: 0, behavior: 'smooth' }); };
$('frClose').onclick = () => { document.body.classList.remove('show-friends'); setNav('navHome'); };

drive.onNote = (t) => toast(t, 2400);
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
    history.replaceState(null, '', globalThis.PV_SOLO ? location.pathname : '/play');
    setTimeout(() => $('btnCreate').click(), 300);     // "Play with friends" from the website
  }
  sendHello();
  await authReady;
  await sendAuth();
  // links from the City Drive website (?mode=drive&go=1) start the game straight away
  { const qp = new URLSearchParams(location.search), wantAuth = qp.get('auth');
    if (qp.get('go') === '1' && !qp.get('room')) {
      history.replaceState(null, '', globalThis.PV_SOLO ? location.pathname : '/play');
      const start = () => setTimeout(() => { if (G.mode === 'menu') $('btnQuick').click(); }, 400);
      // from the City Drive website: sign in or create a PARTYVERSE account first, then drive
      if ((wantAuth === 'signin' || wantAuth === 'signup') && auth.enabled && !account) {
        G.afterAuth = start; G.openAuth(wantAuth);
        document.querySelector('#authModal [data-close]')?.addEventListener('click', () => { const f = G.afterAuth; G.afterAuth = null; if (f) { toast('Playing as a guest. Sign in any time from your profile', 3000); f(); } }, { once: true });
      } else start();
    } }
  { const qp = new URLSearchParams(location.search), fc = qp.get('friend');   // friend link or QR code
    if (fc) {
      history.replaceState(null, '', globalThis.PV_SOLO ? location.pathname : '/play');
      const t0 = Date.now(), wait = () => (social.state?.code || Date.now() - t0 > 6000) ? social.fromLink(fc, qp.get('n')) : setTimeout(wait, 150);
      wait();
    } }
  // Live London: other players connect browser to browser
  if (globalThis.PV_LOCAL) import('./live.js').then(({ startLive }) => startLive({ net, auth, toast, social, life, city: LL_CITY })).catch(e => console.warn('live failed', e));
  window.__pv = { G, net, me, cam: world.camera, input, world, social, voice, life, drive };   // handy for debugging in the console
});
