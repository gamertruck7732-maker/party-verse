// Friends, invites and parental controls on the client.
// Guests keep their friends, blocks and parental settings on this device; signed-in players keep them on the server.
const KEY = 'pv-social';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
const today = () => new Date().toISOString().slice(0, 10);
async function sha(pin, salt) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + ':' + pin));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}

export class Social {
  constructor({ net, $, show, toast, sfx, isSignedIn, onJoin, playerName }) {
    Object.assign(this, { net, $, show, toast, sfx, isSignedIn, onJoin, playerName });
    this.store = load();
    if (!this.store.gid) this.store.gid = (crypto.randomUUID?.() || Math.random().toString(36).slice(2) + Date.now().toString(36)).replace(/[^\w-]/g, '');
    this.store.friends ||= []; this.store.blocked ||= [];
    this.store.par ||= { settings: { chat: 'full', voice: true, friends: true, publicPlay: true, limit: 0 } };
    this.save();
    this.state = { list: [], reqs: [], blocked: [], code: '' };
    this.bind();
  }
  save() { try { localStorage.setItem(KEY, JSON.stringify(this.store)); } catch {} }
  usedToday() { const u = this.store.used; return u && u.d === today() ? u.m : 0; }
  helloFields() { return { gid: this.store.gid, friends: this.store.friends, blocked: this.store.blocked, parental: this.store.par.settings, usedToday: this.usedToday() }; }
  get settings() { return this.state.parental || { ...this.store.par.settings, locked: !!this.store.par.pin, account: false }; }

  bind() {
    const { net, $ } = this;
    net.on('friends', (m) => {
      this.state = m;
      if (!m.parental?.account) {
        // guests: remember friends on this device (names refresh when they come online)
        this.store.friends = m.list.map(f => ({ u: f.u, n: f.n })); this.store.blocked = m.blocked; this.save();
      }
      this.render();
    });
    net.on('friendReq', (m) => { this.sfx.emote?.(); this.notify(`👋 ${m.n} wants to be friends`, [['Accept', () => net.send({ t: 'frAccept', u: m.u })], ['Not now', () => net.send({ t: 'frDecline', u: m.u })]]); });
    net.on('invited', (m) => { this.sfx.emote?.(); this.notify(`🎮 ${m.n} invited you to play (${m.status.toLowerCase()})`, [['Join', () => this.onJoin(m.code)], ['Later', null]]); });
    net.on('socialOk', (m) => this.toast(m.text));
    net.on('socialErr', (m) => this.toast(m.text));
    net.on('parentalOk', (m) => { if (m.check) return this.unlocked(); this.state.parental = m.parental; this.toast('Parental controls saved'); this.renderParental(); });
    net.on('parentalErr', (m) => { $('parErr').textContent = m.text; });
    net.on('timesUp', () => this.timesUp());
    $('frAddBtn').onclick = () => this.addByCode();
    $('frAddIn').addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') this.addByCode(); });
    $('frCodeBtn').onclick = () => { navigator.clipboard?.writeText(this.state.code); this.toast('Your friend code is copied'); };
    $('frShare').onclick = () => this.openShare();
    $('shareNative').onclick = () => navigator.share?.({ title: 'Add me on PARTYVERSE', text: this.shareText(false), url: this.shareLink() }).catch(() => {});
    $('shareCopyLink').onclick = () => this.copy(this.shareLink(), 'Link copied');
    $('shareCopyMsg').onclick = () => this.copy(this.shareText(true), 'Message copied');
    $('shareWa').onclick = () => window.open('https://wa.me/?text=' + encodeURIComponent(this.shareText(true)), '_blank', 'noopener');
    // play-time counter: one tick a minute while in a room
    setInterval(() => {
      if (!this.inRoom?.()) return;
      this.store.used = { d: today(), m: this.usedToday() + 1 }; this.save();
      net.send({ t: 'tick' });
      const s = this.settings;
      if (s.limit && this.usedToday() >= s.limit) this.timesUp();
    }, 60000);
  }
  shareLink() { return `${location.origin}/play?friend=${this.state.code}&n=${encodeURIComponent(String(this.playerName()).slice(0, 24))}`; }
  shareText(withLink) { return `Add me as a friend on PARTYVERSE so we can play together! My friend code is ${this.state.code}.` + (withLink ? ` ${this.shareLink()}` : ''); }
  copy(text, msg) {
    const done = () => this.toast(msg);
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done, () => this.copyFallback(text, done)); else this.copyFallback(text, done);
  }
  copyFallback(text, done) { const t = document.createElement('textarea'); t.value = text; t.style.position = 'fixed'; t.style.opacity = '0'; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); done(); } catch {} t.remove(); }
  openShare() {
    const code = this.state?.code; if (!code) return this.toast('Connecting, try again in a moment');
    this.$('shareQr').src = `/api/qr/${code}.svg`; this.$('shareCode').textContent = code;
    this.$('shareLinkText').textContent = this.shareLink().replace(/^https?:\/\//, '');
    this.show('shareNative', !!navigator.share);
    this.show('shareModal', true);
  }
  // someone opened a friend link (/play?friend=CODE)
  fromLink(code, name) {
    code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length !== 6) return;
    if (code === this.state?.code) return this.toast("That's your own friend link. Share it with a friend!");
    const who = String(name || '').replace(/[^\w .'-]/g, '').slice(0, 24) || 'A player';
    this.notify(`👋 ${who} wants to be friends on PARTYVERSE`, [['Add friend', () => this.net.send({ t: 'frAdd', code })], ['No thanks', null]]);
  }
  addByCode() {
    const v = this.$('frAddIn').value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (v.length !== 6) return this.toast('Friend codes are 6 letters and numbers');
    this.net.send({ t: 'frAdd', code: v }); this.$('frAddIn').value = '';
  }
  addPlayer(id) { this.net.send({ t: 'frAdd', id }); }
  isFriend(name) { return this.state.list.some(f => f.n === name); }
  // small action cards that stack in the corner
  notify(text, actions) {
    const box = this.$('notes'), d = document.createElement('div');
    d.className = 'note';
    const p = document.createElement('p'); p.textContent = text; d.appendChild(p);
    const row = document.createElement('div'); row.className = 'note-acts';
    for (const [label, fn] of actions) { const b = document.createElement('button'); b.className = 'btn small' + (fn && actions[0][0] === label ? ' primary' : ''); b.textContent = label; b.onclick = () => { fn?.(); d.remove(); }; row.appendChild(b); }
    d.appendChild(row); box.appendChild(d);
    setTimeout(() => d.remove(), 30000);
  }
  render() {
    const { $ } = this, s = this.state;
    $('frCode').textContent = s.code || '······';
    const on = s.list.filter(f => f.online).length;
    $('frCount').textContent = s.list.length ? `${on} of ${s.list.length} online` : 'No friends yet';
    $('navFriendsBadge').textContent = s.reqs.length; this.show('navFriendsBadge', s.reqs.length > 0);
    // requests
    const rq = $('frReqs'); rq.innerHTML = '';
    for (const r of s.reqs) {
      const li = document.createElement('li'); li.className = 'fr req';
      li.innerHTML = `<span class="av">👋</span><span class="nm"></span><span class="acts"><button class="btn small primary">Accept</button><button class="btn small">✕</button></span>`;
      li.querySelector('.nm').textContent = `${r.n} wants to be friends`;
      const [a, x] = li.querySelectorAll('button');
      a.onclick = () => this.net.send({ t: 'frAccept', u: r.u }); x.onclick = () => this.net.send({ t: 'frDecline', u: r.u });
      rq.appendChild(li);
    }
    // friends
    const ul = $('frList'); ul.innerHTML = '';
    if (!s.list.length) { const li = document.createElement('li'); li.className = 'fr empty'; li.innerHTML = 'Share your code, or tap <b>Add friend</b> next to someone in a room.'; ul.appendChild(li); }
    for (const f of s.list) {
      const li = document.createElement('li'); li.className = 'fr' + (f.online ? ' on' : '');
      li.innerHTML = `<span class="av">${f.n.slice(0, 1).toUpperCase()}<i></i></span><span class="who"><b></b><small></small></span><span class="acts"></span>`;
      li.querySelector('b').textContent = f.n; li.querySelector('small').textContent = (f.voice ? '🎙 ' : '') + f.status;
      const acts = li.querySelector('.acts');
      const btn = (t, cls, fn, title) => { const b = document.createElement('button'); b.className = 'btn small ' + cls; b.textContent = t; if (title) b.title = title; b.onclick = (e) => { e.stopPropagation(); fn(); }; acts.appendChild(b); };
      if (f.online && f.code && f.code === this.roomCode?.()) { if (this.onNavigate?.(f.n, true)) btn('🧭', 'primary', () => this.onNavigate(f.n), `Directions to ${f.n}`); else { const h = document.createElement('span'); h.className = 'here'; h.textContent = 'With you'; acts.appendChild(h); } }
      else if (f.online && f.code) btn('Join', 'primary', () => this.onJoin(f.code));
      if (f.online && this.inRoom?.()) btn('Invite', '', () => this.net.send({ t: 'invite', u: f.u }));
      btn('⋯', 'ghost', () => this.menu(f), 'More');
      ul.appendChild(li);
    }
  }
  menu(f) {
    this.notify(`${f.n}`, [['Remove friend', () => this.net.send({ t: 'frRemove', u: f.u })], ['Block', () => this.net.send({ t: 'frBlock', u: f.u })], ['Cancel', null]]);
  }
  // ---------------- parental controls ----------------
  openParental() {
    const s = this.settings;
    this.$('parErr').textContent = '';
    this.show('parentalModal', true);
    if (s.locked || this.store.par.pin) { this.show('parGate', true); this.show('parForm', false); this.$('parPin').value = ''; setTimeout(() => this.$('parPin').focus(), 50); }
    else this.unlocked();
  }
  async checkPin() {
    const pin = this.$('parPin').value.trim();
    this.pinTyped = pin;
    if (this.settings.account) return this.net.send({ t: 'parental', check: true, pin });
    if (await sha(pin, this.store.par.salt || '') === this.store.par.pin) this.unlocked();
    else this.$('parErr').textContent = 'That PIN is not right.';
  }
  unlocked() { this.show('parGate', false); this.show('parForm', true); this.renderParental(); }
  renderParental() {
    const s = this.settings, $ = this.$;
    $('parChat').value = s.chat; $('parVoice').checked = s.voice; $('parFriends').checked = s.friends; $('parPublic').checked = s.publicPlay; $('parLimit').value = String(s.limit || 0);
    $('parWhere').textContent = s.account ? 'Saved to this account, so they apply on every device.' : 'Saved on this device. Sign in to lock them to the account instead.';
    $('parUsed').textContent = `Played today: ${this.usedToday()} min${s.limit ? ` of ${s.limit}` : ''}`;
    $('parPinState').textContent = s.locked || this.store.par.pin ? 'A PIN is set. Enter a new one to change it.' : 'No PIN yet. Set one so only a parent can change these.';
  }
  async saveParental() {
    const $ = this.$;
    const settings = { chat: $('parChat').value, voice: $('parVoice').checked, friends: $('parFriends').checked, publicPlay: $('parPublic').checked, limit: +$('parLimit').value };
    const newPin = $('parNewPin').value.trim();
    if (newPin && !/^\d{4,8}$/.test(newPin)) { $('parErr').textContent = 'Use 4 to 8 digits for the PIN.'; return; }
    $('parErr').textContent = ''; $('parNewPin').value = '';
    if (this.settings.account) return this.net.send({ t: 'parental', pin: this.pinTyped || '', settings, ...(newPin ? { newPin } : {}) });
    if (newPin) { this.store.par.salt = Math.random().toString(36).slice(2); this.store.par.pin = await sha(newPin, this.store.par.salt); }
    this.store.par.settings = settings; this.save();
    this.net.send({ t: 'parental', settings });
  }
  timesUp() {
    if (this.shownUp === today()) return;
    this.shownUp = today();
    this.show('timesUpModal', true);
    this.onTimesUp?.();
  }
}
