// Live London: which city you're in (public London, or a private one for you and your friends), who's there,
// and inviting friends. The connections themselves are in core/peers.js.
import { Peers, MAX_PEERS } from './core/peers.js';

export const PUBLIC = 'LONDON';
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const newCode = () => Array.from({ length: 5 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('');
const cleanCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 6);
const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export async function startLive({ net, auth, toast, social, life, city }) {
  const peers = new Peers(net, auth);
  net.mix = peers;
  globalThis.__live = peers;
  const isPrivate = () => peers.city && peers.city !== PUBLIC;
  // people in your private city count as friends (they can get in your car and knock on your door)
  const was = social?.isFriend?.bind(social) || (() => false);
  const live = (name) => isPrivate() && peers.list().some(p => p.name === name);
  if (social) social.isFriend = (n) => was(n) || live(n);
  life && (life.isFriend = (n) => was(n) || live(n));

  // ---- the city pill and its sheet ----
  const pill = document.createElement('button');
  pill.id = 'llCity'; pill.className = 'll-city'; pill.setAttribute('aria-haspopup', 'dialog');
  const sheet = document.createElement('div');
  sheet.id = 'llSheet'; sheet.className = 'll-sheet hidden'; sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-label', 'Your city');
  document.body.append(pill, sheet);
  const link = () => `${location.origin}/play?city=${peers.city}`;
  const paint = () => {
    const n = peers.count + 1, name = isPrivate() ? `City ${peers.city}` : 'Public London';
    pill.innerHTML = `<i class="${peers.count ? 'on' : ''}"></i><b>${name}</b><span>${n === 1 ? 'Just you' : n + ' here'}</span>`;
    if (sheet.classList.contains('hidden')) return;
    // the sheet is built once; only its changing parts are redrawn, so a code being typed is never wiped
    if (!sheet.firstChild) sheet.innerHTML = `
      <div class="ll-grab"></div>
      <header><h3 data-r="name"></h3><button class="ll-x" data-act="close" aria-label="Close">✕</button></header>
      <div data-r="body"></div>
      <form class="ll-join" data-act="join"><input maxlength="5" placeholder="Friend's city code" autocapitalize="characters" autocomplete="off" spellcheck="false" aria-label="City code"><button class="ll-btn">Join</button></form>
      <div data-r="foot"></div>
      <p class="ll-note small">Players connect straight to each other. A few school and office networks block this.</p>`;
    const people = peers.list();
    sheet.querySelector('[data-r=name]').textContent = name;
    sheet.querySelector('[data-r=body]').innerHTML = `
      <p class="ll-note">${isPrivate() ? 'Only people with your code can join this city.' : `Everyone playing Live London right now, up to ${MAX_PEERS} at a time.`}</p>
      <ul class="ll-people"><li><span class="dot me"></span>You</li>${people.map(p => `<li><span class="dot"></span>${esc(p.name)}</li>`).join('')}</ul>
      ${isPrivate() ? `<div class="ll-code"><span>City code</span><b>${peers.city}</b></div>` : ''}
      <button class="ll-btn primary" data-act="invite">${isPrivate() ? 'Share invite link' : 'Make a private city and invite friends'}</button>`;
    sheet.querySelector('[data-r=foot]').innerHTML = isPrivate() ? '<button class="ll-btn ghost" data-act="public">Back to public London</button>' : '';
  };
  peers.onchange = paint;
  const open = (v) => { sheet.classList.toggle('hidden', !v); paint(); };
  pill.onclick = () => open(sheet.classList.contains('hidden'));
  globalThis.__liveOpen = () => open(true);
  globalThis.__liveInvite = () => invite();     // the phone's Friends app
  async function go(code) {
    code = cleanCode(code) || PUBLIC;
    try { localStorage.setItem('ll-city', code); } catch {}
    history.replaceState(null, '', location.pathname + (code === PUBLIC ? '' : '?city=' + code) + location.hash);
    if (!await peers.join(code)) toast('Could not reach Live London. Check your connection.', 4000);
    peers.remix();      // the room card and player list show the new city
    paint();
  }
  async function invite() {
    if (!isPrivate()) { await go(newCode()); toast(`You're in your own city now: ${peers.city}`, 3000); }
    const url = link(), text = `Come drive round London with me. My city code is ${peers.city}`;
    try { if (navigator.share) return await navigator.share({ title: 'Live London', text, url }); } catch { return; }
    navigator.clipboard?.writeText(url).then(() => toast('Invite link copied', 2500), () => toast(url, 6000));
  }
  sheet.addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]')?.dataset.act;
    if (a === 'close') open(false);
    if (a === 'invite') invite();
    if (a === 'public') go(PUBLIC);
  });
  sheet.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = e.target.querySelector('input'), v = cleanCode(input.value);
    if (v.length === 5 || v === PUBLIC) { input.value = ''; input.blur(); toast(v === PUBLIC ? 'Back in public London' : `Joining city ${v}…`, 2500); go(v); }
    else toast('City codes are 5 letters', 2500);
  });
  // codes are letters only: tidy what's typed (spaces, lower case, numbers) as it goes in
  sheet.addEventListener('input', (e) => { if (e.target.matches('.ll-join input')) e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5); });
  // the game's keys (WASD, E, M...) mustn't fire while typing a code
  sheet.addEventListener('keydown', (e) => e.stopPropagation());

  await auth.ensureSession();
  await go(city || PUBLIC);
  setInterval(paint, 4000);
  return peers;
}
