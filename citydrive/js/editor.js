// Avatar editor panel: tabs of items + colour pickers, try-on preview, shop purchases.
import { SLOTS, COLOR_SLOTS, SKIN_TONES, QUICK_COLORS, findItem, itemKey, isFree, canWear, randomAvatar, abilityFor, abilitiesOf, powerForItem, powerOf, POWERS } from './catalog.js';

const TABS = [
  { id: 'body', label: '🧍 Body', slots: ['body'], colors: ['skin'] },
  { id: 'face', label: '🙂 Face', slots: ['face'], colors: [] },
  { id: 'hair', label: '💇 Hair', slots: ['hair'], colors: ['hairColor'] },
  { id: 'hat', label: '🎩 Hats', slots: ['hat'], colors: ['hatColor', 'accentColor'] },
  { id: 'shirt', label: '👕 Shirt', slots: ['shirt'], colors: ['shirtColor', 'shirtColor2'] },
  { id: 'pants', label: '👖 Pants', slots: ['pants'], colors: ['pantsColor', 'shoesColor'] },
  { id: 'extras', label: '🎒 Extras', slots: ['back', 'glasses', 'neck'], colors: ['accentColor'] },
];
const ICONS = {
  body: { classic: '🧍', slim: '🕴️', chunky: '🧱', tall: '🦒', mini: '🐣' },
  face: { smile: '🙂', grin: '😁', content: '😊', wink: '😉', surprised: '😮', determined: '😤', sleepy: '😴', angry: '😠', tongue: '😜', cat: '😺', starry: '🤩', robot: '🤖' },
  hair: { none: '🥚', short: '💇', spiky: '🦔', long: '👩', swoop: '🌊', bob: '💁', ponytail: '🎀', buns: '🍡', afro: '☁️', mohawk: '🤘' },
  hat: { none: '🚫', cap: '🧢', beanie: '🧶', party: '🥳', chef: '👨‍🍳', tophat: '🎩', headphones: '🎧', cowboy: '🤠', propeller: '🚁', bunny: '🐰', viking: '⚔️', wizard: '🧙', halo: '😇', crown: '👑' },
  shirt: { plain: '👕', stripes: '〰️', tank: '🎽', star: '⭐', jersey: '🏀', checker: '🏁', hoodie: '🧥', lightning: '⚡', suit: '👔' },
  pants: { plain: '👖', shorts: '🩳', cargo: '🎒', stripe: '🏃' },
  back: { none: '🚫', backpack: '🎒', cape: '🦸', sword: '🗡️', guitar: '🎸', jetpack: '🚀', wings: '🪽' },
  glasses: { none: '🚫', round: '👓', '3d': '🎬', shades: '🕶️', monocle: '🧐', visor: '🥽' },
  neck: { none: '🚫', bowtie: '🎀', scarf: '🧣', medal: '🏅', chain: '⛓️' },
};

export class AvatarEditor {
  // hooks: getAccess() -> {signedIn, owned, level, coins}, onPreview(av), onSave(av), onBuy(slot,id), onSignIn()
  constructor(hooks) {
    this.h = hooks;
    this.el = document.getElementById('editor');
    this.tab = 'body';
    document.getElementById('edClose').onclick = () => this.close(true);
    document.getElementById('edSave').onclick = () => this.save();
    document.getElementById('edReset').onclick = () => { this.draft = { ...this.original }; this.changed(); };
    document.getElementById('edRandom').onclick = () => {
      const acc = this.h.getAccess();
      const r = randomAvatar();
      // signed-in players also roll from what they own
      if (acc.signedIn) for (const slot of Object.keys(SLOTS)) {
        const pool = SLOTS[slot].filter(i => canWear(slot, i.id, acc));
        r[slot] = pool[Math.floor(Math.random() * pool.length)].id;
      }
      this.draft = r; this.changed();
    };
    const tabs = document.getElementById('edTabs');
    TABS.forEach(t => {
      const b = document.createElement('button');
      b.className = 'tab'; b.textContent = t.label; b.dataset.tab = t.id;
      b.onclick = () => { this.tab = t.id; this.render(); };
      tabs.appendChild(b);
    });
  }
  get isOpen() { return !this.el.classList.contains('hidden'); }
  open(avatar) {
    this.original = { ...avatar };
    this.draft = { ...avatar };
    this.el.classList.remove('hidden');
    this.hidden = ['menu', 'lobby'].filter(id => !document.getElementById(id).classList.contains('hidden'));
    this.hidden.forEach(id => document.getElementById(id).classList.add('hidden'));
    this.render();
  }
  close(revert) {
    if (revert) this.h.onPreview(this.original);
    this.el.classList.add('hidden');
    (this.hidden || []).forEach(id => document.getElementById(id).classList.remove('hidden'));
    this.hidden = [];
  }
  changed() { this.h.onPreview(this.draft); this.render(); }
  save() {
    const acc = this.h.getAccess();
    const locked = this.lockedItems(acc);
    if (locked.length) {
      document.getElementById('edNote').textContent = `Unlock ${locked.map(l => l.name).join(', ')} first, or swap them out.`;
      return;
    }
    this.h.onSave(this.draft);
    this.original = { ...this.draft };
    this.close(false);
  }
  lockedItems(acc) {
    return Object.keys(SLOTS).filter(s => !canWear(s, this.draft[s], acc)).map(s => findItem(s, this.draft[s]));
  }
  // called when profile/coins/ownership change
  refresh() { if (this.isOpen) this.render(); }
  render() {
    const acc = this.h.getAccess();
    document.getElementById('edCoins').textContent = acc.signedIn ? `🪙 ${acc.coins}` : 'Guest';
    document.querySelectorAll('#edTabs .tab').forEach(b => b.classList.toggle('sel', b.dataset.tab === this.tab));
    const tab = TABS.find(t => t.id === this.tab);
    const body = document.getElementById('edBody');
    body.innerHTML = '';
    for (const slot of tab.slots) {
      if (tab.slots.length > 1) { const h = document.createElement('h4'); h.textContent = slot; body.appendChild(h); }
      const grid = document.createElement('div'); grid.className = 'grid';
      for (const it of SLOTS[slot]) grid.appendChild(this.tile(slot, it, acc));
      body.appendChild(grid);
    }
    for (const c of tab.colors) body.appendChild(this.colorRow(c));
    // abilities the current outfit gives
    const st = abilitiesOf(this.draft);
    const box = document.createElement('div'); box.className = 'ed-abils';
    const pw = POWERS[powerOf(this.draft)];
    box.innerHTML = `<h4>Outfit abilities</h4><div class="pw">⚡ Q power: ${pw.icon} ${pw.name}: ${pw.desc}</div>`;
    if (!st.list.length) box.insertAdjacentHTML('beforeend', '<div>None yet. Items with a ⚡ ability badge give special powers.</div>');
    for (const a of st.list) { const r = document.createElement('div'); r.textContent = `${a.icon} ${a.name}: ${a.desc}`; box.appendChild(r); }
    body.appendChild(box);
    const locked = this.lockedItems(acc);
    document.getElementById('edNote').textContent = locked.length
      ? `Trying on: ${locked.map(l => l.name).join(', ')}. ${acc.signedIn ? 'Buy to keep.' : 'Sign in to unlock.'}` : '';
  }
  tile(slot, it, acc) {
    const d = document.createElement('div');
    d.className = 'item' + (this.draft[slot] === it.id ? ' sel' : '');
    d.innerHTML = `<span class="ico">${ICONS[slot]?.[it.id] || '✨'}</span><span class="nm"></span>`;
    d.querySelector('.nm').textContent = it.name;
    const owned = acc.signedIn && acc.owned.includes(itemKey(slot, it.id));
    const lvlLocked = it.level && (!acc.signedIn || acc.level < it.level);
    const tag = document.createElement('span'); tag.className = 'price';
    if (isFree(it)) tag.textContent = '';
    else if (owned) { tag.textContent = '✓ Owned'; tag.classList.add('own'); }
    else if (!acc.signedIn) { tag.textContent = it.price ? `🔒 🪙${it.price}` : `🔒 Lv ${it.level}`; tag.classList.add('lock'); }
    else if (lvlLocked) { tag.textContent = `🔒 Level ${it.level}`; tag.classList.add('lock'); }
    else if (it.price) tag.textContent = `🪙 ${it.price}`;
    if (tag.textContent) d.appendChild(tag);
    const ab = abilityFor(slot, it.id);
    if (ab) { const a = document.createElement('span'); a.className = 'abil'; a.textContent = `${ab.icon} ${ab.desc}`; d.appendChild(a); d.title = `${ab.name}: ${ab.desc}`; }
    const pw = powerForItem(slot, it.id);
    if (pw) { const a = document.createElement('span'); a.className = 'abil power'; a.textContent = `⚡ Power: ${POWERS[pw].name}`; d.appendChild(a); d.title = (d.title ? d.title + ' · ' : '') + `Q power: ${POWERS[pw].desc}`; }
    if (it.price && !owned && acc.signedIn && !lvlLocked) {
      const b = document.createElement('button'); b.className = 'buy'; b.textContent = acc.coins >= it.price ? 'Buy' : 'Need coins';
      b.disabled = acc.coins < it.price;
      b.onclick = (e) => { e.stopPropagation(); this.h.onBuy(slot, it.id); };
      d.appendChild(b);
    }
    d.onclick = () => {
      if (!isFree(it) && !acc.signedIn && this.draft[slot] === it.id) this.h.onSignIn();
      this.draft[slot] = it.id; this.changed();
    };
    return d;
  }
  colorRow(key) {
    const wrap = document.createElement('div');
    const h = document.createElement('h4'); h.textContent = COLOR_SLOTS[key] + ' colour'; wrap.appendChild(h);
    const row = document.createElement('div'); row.className = 'colors';
    const list = key === 'skin' ? SKIN_TONES : QUICK_COLORS;
    for (const c of list) {
      const s = document.createElement('div');
      s.className = 'sw' + (this.draft[key] === c ? ' sel' : '');
      s.style.background = c;
      s.onclick = () => { this.draft[key] = c; this.changed(); };
      row.appendChild(s);
    }
    const pick = document.createElement('input'); pick.type = 'color'; pick.value = this.draft[key]; pick.title = 'Any colour';
    pick.oninput = (e) => { this.draft[key] = e.target.value; this.h.onPreview(this.draft); };
    pick.onchange = () => this.render();
    row.appendChild(pick);
    wrap.appendChild(row);
    return wrap;
  }
}
