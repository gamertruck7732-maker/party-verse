// Live London: which city you're in (public London, or a private one for you and your friends), who's there,
// and inviting friends. The connections themselves are in core/peers.js.
import { Peers, MAX_PEERS } from './core/peers.js';
import { Friends, cleanFriendCode } from './friends.js';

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
  const friends = new Friends(peers, auth);
  globalThis.__friends = friends;
  const live = (name) => isPrivate() && peers.list().some(p => p.name === name) || friends.isFriendName(name);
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
      <section class="ll-friends"><h4>Friends</h4>
        <div class="ll-mycode"><span>Your friend code</span><b data-r="mycode"></b><button class="ll-mini" data-act="copycode">Copy</button></div>
        <ul class="ll-flist" data-r="friends"></ul>
        <form class="ll-join" data-act="addfriend"><input maxlength="6" placeholder="Add a friend by their code" autocapitalize="characters" autocomplete="off" spellcheck="false" aria-label="Friend code"><button class="ll-btn">Add</button></form>
      </section>
      <p class="ll-note small">Players connect straight to each other. A few school and office networks block this.</p>`;
    // only touch what changed, so buttons aren't swapped out from under a finger mid-tap
    const set = (sel, html) => { const el = sheet.querySelector(sel); if (el.__h !== html) { el.__h = html; el.innerHTML = html; } };
    const people = peers.list();
    sheet.querySelector('[data-r=name]').textContent = name;
    set('[data-r=body]', `
      <p class="ll-note">${isPrivate() ? 'Only people with your code can join this city.' : `Everyone playing Live London right now, up to ${MAX_PEERS} at a time.`}</p>
      <ul class="ll-people"><li><span class="dot me"></span>You</li>${people.map(p => `<li><span class="dot"></span>${esc(p.name)}${p.code && p.code !== friends.code && !friends.has(p.code) ? `<button class="ll-mini" data-act="befriend" data-code="${esc(p.code)}" data-name="${esc(p.name)}">Add friend</button>` : p.code && friends.has(p.code) ? '<em>Friend</em>' : ''}</li>`).join('')}</ul>
      ${isPrivate() ? `<div class="ll-code"><span>City code</span><b>${peers.city}</b></div>` : ''}
      <button class="ll-btn primary" data-act="invite">${isPrivate() ? 'Share invite link' : 'Make a private city and invite friends'}</button>`);
    sheet.querySelector('[data-r=mycode]').textContent = friends.code || '…';
    const fl = friends.list.map(f => ({ ...f, st: friends.status(f.code) })).sort((a, b) => b.st.online - a.st.online);
    set('[data-r=friends]', fl.length ? fl.map(f => {
      const nm = esc(f.st.name || f.name || f.code), where = !f.st.online ? 'Offline' : f.st.city === peers.city ? 'In your city' : f.st.city && f.st.city !== PUBLIC ? `In city ${esc(f.st.city)}` : 'In public London';
      const btns = f.st.online && f.st.city && f.st.city !== peers.city ? `<button class="ll-mini go" data-act="joinfriend" data-city="${esc(f.st.city)}">Join</button>` : '';
      return `<li><span class="dot ${f.st.online ? '' : 'off'}"></span><div><b>${nm}</b><small>${where}</small></div>${btns}<button class="ll-mini" data-act="invitefriend" data-code="${esc(f.code)}">Invite</button><button class="ll-mini x" data-act="unfriend" data-code="${esc(f.code)}" aria-label="Remove ${nm}">✕</button></li>`;
    }).join('') : '<li class="empty">No friends yet. Share your code, or add a friend by theirs.</li>');
    set('[data-r=foot]', isPrivate() ? '<button class="ll-btn ghost" data-act="public">Back to public London</button>' : '');
  };
  peers.onchange = paint;
  friends.onchange = () => { paint(); peers.remix?.(); };
  // a friend's invite: a card with Join
  friends.oninvite = (inv) => {
    if (inv.city === peers.city) return;
    const card = document.createElement('div'); card.className = 'll-invite'; card.setAttribute('role', 'alert');
    card.innerHTML = `<span>👋 <b>${esc(inv.name)}</b> invited you to ${inv.city === PUBLIC ? 'public London' : 'city ' + esc(inv.city)}</span><button class="ll-btn primary">Join</button><button class="ll-x" aria-label="Dismiss">✕</button>`;
    card.querySelector('.primary').onclick = () => { card.remove(); go(inv.city); };
    card.querySelector('.ll-x').onclick = () => card.remove();
    document.body.append(card); setTimeout(() => card.remove(), 45000);
    life?.sfx?.click?.();
  };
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
    friends.here();     // friends see where you are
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
    const btn = e.target.closest('[data-act]');
    if (a === 'copycode') navigator.clipboard?.writeText(friends.code).then(() => toast(`Friend code ${friends.code} copied`, 2500), () => toast(`Your friend code is ${friends.code}`, 5000));
    if (a === 'befriend') { const err = friends.add(btn.dataset.code, btn.dataset.name); toast(err || `${btn.dataset.name} is now your friend`, 2500); }
    if (a === 'unfriend') { friends.remove(btn.dataset.code); paint(); }
    if (a === 'joinfriend') go(btn.dataset.city);
    if (a === 'invitefriend') (async () => {
      if (!isPrivate()) { await go(newCode()); }         // invites go to a private city so it's just you and your friends
      await friends.invite(btn.dataset.code); toast('Invite sent', 2500);
    })();
  });
  sheet.addEventListener('submit', (e) => {
    e.preventDefault();
    if (e.target.dataset.act === 'addfriend') {
      const input = e.target.querySelector('input'), err = friends.add(input.value);
      if (!err) { input.value = ''; input.blur(); toast('Friend added. They show as online when they play.', 3000); } else toast(err, 2500);
      return paint();
    }
    const input = e.target.querySelector('input'), v = cleanCode(input.value);
    if (v.length === 5 || v === PUBLIC) { input.value = ''; input.blur(); toast(v === PUBLIC ? 'Back in public London' : `Joining city ${v}…`, 2500); go(v); }
    else toast('City codes are 5 letters', 2500);
  });
  // codes are letters only: tidy what's typed (spaces, lower case, numbers) as it goes in
  sheet.addEventListener('input', (e) => {
    if (!e.target.matches('.ll-join input')) return;
    e.target.value = e.target.closest('[data-act=addfriend]') ? cleanFriendCode(e.target.value) : e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5);
  });
  // the game's keys (WASD, E, M...) mustn't fire while typing a code
  sheet.addEventListener('keydown', (e) => e.stopPropagation());

  await auth.ensureSession();
  peers.friendCode = friends.code;
  if (peers.myInfo) { peers.myInfo.code = friends.code; peers.all({ t: 'hi', ...peers.myInfo }); }
  friends.start();
  await go(city || PUBLIC);
  setInterval(paint, 4000);
  return peers;
}
