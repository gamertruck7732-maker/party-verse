// PARTYVERSE website: game grid + filter, the hero TV, live counts and the leaderboard.
import { INFO } from './gameinfo.js';

const $ = (id) => document.getElementById(id);
const NEW = new Set(['doordash', 'hammerhill', 'blockparty']);
const ORDER = ['doordash', 'hammerhill', 'blockparty', 'gauntlet', 'skyhop', 'tiledrop', 'bumper', 'spin', 'lava', 'bombtag', 'coinrush'];
const TYPE = { race: 'Race', survival: 'Survival', score: 'Score' };
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---- nav turns solid once you scroll off the stage ----
const nav = $('nav');
const onScroll = () => nav.classList.toggle('scrolled', scrollY > 40);
addEventListener('scroll', onScroll, { passive: true }); onScroll();

// ---- game cards ----
const grid = $('gameGrid');
for (const id of ORDER) {
  const g = INFO[id];
  const li = document.createElement('li');
  li.className = 'game'; li.dataset.type = g.type; li.style.setProperty('--g', g.color);
  li.innerHTML = `${NEW.has(id) ? '<span class="new">New</span>' : ''}
    <img src="/img/maps/${id}.webp" width="800" height="500" loading="lazy" alt="">
    <div class="gb"><div class="gt"><span class="gi" aria-hidden="true">${g.icon}</span><h3></h3><span class="type-chip ${g.type}">${TYPE[g.type]}</span></div><p></p></div>`;
  li.querySelector('h3').textContent = g.name;
  li.querySelector('p').textContent = g.desc;
  li.querySelector('img').alt = `${g.name} gameplay`;
  grid.appendChild(li);
}
const tabs = [...$('gameFilter').querySelectorAll('button')];
tabs.forEach(b => b.onclick = () => {
  tabs.forEach(t => t.setAttribute('aria-selected', String(t === b)));
  for (const li of grid.children) li.hidden = b.dataset.f !== 'all' && li.dataset.type !== b.dataset.f;
});

// ---- the TV: bulbs round the bezel, channels flip through the games ----
const bezel = $('tvBezel');
const placeBulbs = () => {
  bezel.querySelectorAll('.bulb').forEach(b => b.remove());
  const w = bezel.offsetWidth, h = bezel.offsetHeight, gap = 34, inset = 9;
  const per = [Math.round(w / gap), Math.round(h / gap), Math.round(w / gap), Math.round(h / gap)];
  let k = 0;
  per.forEach((n, side) => {
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n, b = document.createElement('i'); b.className = 'bulb';
      const x = side === 0 ? f * w : side === 1 ? w - inset : side === 2 ? (1 - f) * w : inset;
      const y = side === 0 ? inset : side === 1 ? f * h : side === 2 ? h - inset : (1 - f) * h;
      if ((side === 0 || side === 2) && (x < 26 || x > w - 26)) continue;     // keep clear of the rounded corners
      if ((side === 1 || side === 3) && (y < 26 || y > h - 26)) continue;
      b.style.left = x + 'px'; b.style.top = y + 'px'; b.style.animationDelay = (k++ % 2) * 0.6 + 's';
      bezel.appendChild(b);
    }
  });
};
placeBulbs(); addEventListener('resize', () => { clearTimeout(placeBulbs.t); placeBulbs.t = setTimeout(placeBulbs, 150); });

const channels = ['citydrive', 'doordash', 'tiledrop', 'blockparty', 'gauntlet', 'bumper', 'hub'];
const big = new Set(['citydrive', 'hub', 'tiledrop', 'gauntlet', 'doordash', 'blockparty', 'bumper']);
const names = { citydrive: ['City Drive', 'Free roam'], hub: ['The lobby', 'Hang out'], ...Object.fromEntries(Object.entries(INFO).map(([k, g]) => [k, [g.name, TYPE[g.type]]])) };
channels.forEach(c => { const im = new Image(); im.src = `/img/maps/${c}${big.has(c) ? '-lg' : ''}.webp`; });   // warm the cache
let ch = 0;
const tv = document.querySelector('.tv');
const flip = () => {
  ch = (ch + 1) % channels.length;
  const id = channels[ch];
  tv.classList.add('switching');
  setTimeout(() => {
    $('tvImg').src = `/img/maps/${id}${big.has(id) ? '-lg' : ''}.webp`;
    $('tvImg').alt = `${names[id][0]} gameplay`;
    $('tvName').textContent = names[id][0];
    const type = INFO[id]?.type;
    $('tvType').textContent = names[id][1];
    $('tvType').className = 'type-chip ' + (type || '');
  }, 140);
  setTimeout(() => tv.classList.remove('switching'), 340);
};
if (!reduced) {
  let timer = setInterval(flip, 3200);
  document.addEventListener('visibilitychange', () => { clearInterval(timer); if (!document.hidden) timer = setInterval(flip, 3200); });
}
tv.addEventListener('click', flip);

// ---- live player count (only shown once there's a crowd) ----
fetch((globalThis.PV_API || '') + '/api/stats').then(r => r.json()).then(s => {
  if (s.online >= 8) { $('liveText').textContent = `${s.online} people playing right now`; $('live').classList.remove('hidden'); }
}).catch(() => {});

// ---- leaderboard ----
fetch((globalThis.PV_API || '') + '/api/leaderboard').then(r => r.json()).then(d => {
  const rows = (Array.isArray(d) ? d : d.rows || d.players || []).slice(0, 5);
  if (!rows.length) return;
  const ol = $('boardList');
  rows.forEach((p, i) => {
    const li = document.createElement('li');
    li.innerHTML = `<span class="rk">${['🥇', '🥈', '🥉'][i] || i + 1}</span><span class="nm"></span><span class="w"></span>`;
    li.querySelector('.nm').textContent = p.username || p.name || 'Player';
    li.querySelector('.w').textContent = `${p.wins ?? 0} win${p.wins === 1 ? '' : 's'}`;
    ol.appendChild(li);
  });
  $('board').classList.remove('hidden');
}).catch(() => {});
