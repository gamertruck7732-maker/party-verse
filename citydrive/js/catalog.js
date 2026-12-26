// Shared avatar catalogue + progression rules. Imported by both the browser and the Node server,
// so keep it free of DOM / three.js code.
//
// price 0  = free for everyone (guests too)
// price >0 = buy with coins (signed-in players only)
// level    = also requires this account level (signed-in players only)

export const SLOTS = {
  body: [
    { id: 'classic', name: 'Classic' }, { id: 'slim', name: 'Slim' }, { id: 'chunky', name: 'Chunky' },
    { id: 'tall', name: 'Tall' }, { id: 'mini', name: 'Mini' },
  ],
  face: [
    { id: 'smile', name: 'Smile' }, { id: 'grin', name: 'Big Grin' }, { id: 'content', name: 'Content' },
    { id: 'wink', name: 'Wink' }, { id: 'surprised', name: 'Surprised' }, { id: 'determined', name: 'Determined', price: 60 },
    { id: 'sleepy', name: 'Sleepy', price: 60 }, { id: 'angry', name: 'Grumpy', price: 80 }, { id: 'tongue', name: 'Cheeky', price: 100 },
    { id: 'cat', name: 'Kitty', price: 150 }, { id: 'starry', name: 'Starstruck', price: 200 }, { id: 'robot', name: 'Robo Visor', price: 250, level: 5 },
  ],
  hair: [
    { id: 'none', name: 'Bald' }, { id: 'short', name: 'Short' }, { id: 'spiky', name: 'Spiky' }, { id: 'long', name: 'Long' },
    { id: 'swoop', name: 'Swoop', price: 100 }, { id: 'bob', name: 'Bob', price: 80 }, { id: 'ponytail', name: 'Ponytail', price: 80 },
    { id: 'buns', name: 'Space Buns', price: 150 }, { id: 'afro', name: 'Afro', price: 150 }, { id: 'mohawk', name: 'Mohawk', price: 200, level: 3 },
  ],
  hat: [
    { id: 'none', name: 'None' }, { id: 'cap', name: 'Cap' }, { id: 'beanie', name: 'Beanie' }, { id: 'party', name: 'Party Hat' },
    { id: 'chef', name: 'Chef', price: 120 }, { id: 'tophat', name: 'Top Hat', price: 150 }, { id: 'headphones', name: 'Headphones', price: 180 },
    { id: 'cowboy', name: 'Cowboy', price: 200 }, { id: 'propeller', name: 'Propeller', price: 250 }, { id: 'bunny', name: 'Bunny Ears', price: 300 },
    { id: 'viking', name: 'Viking', price: 300, level: 4 }, { id: 'wizard', name: 'Wizard', price: 400, level: 6 },
    { id: 'halo', name: 'Halo', price: 500, level: 8 }, { id: 'crown', name: 'Royal Crown', price: 1000, level: 10 },
  ],
  shirt: [
    { id: 'plain', name: 'Plain Tee' }, { id: 'stripes', name: 'Stripes' }, { id: 'tank', name: 'Tank Top' },
    { id: 'star', name: 'Star Tee', price: 50 }, { id: 'jersey', name: 'Jersey', price: 80 }, { id: 'checker', name: 'Checker', price: 100 },
    { id: 'hoodie', name: 'Hoodie', price: 120 }, { id: 'lightning', name: 'Lightning', price: 200 }, { id: 'suit', name: 'Suit & Tie', price: 250, level: 3 },
  ],
  pants: [
    { id: 'plain', name: 'Trousers' }, { id: 'shorts', name: 'Shorts' }, { id: 'cargo', name: 'Cargo', price: 80 },
    { id: 'stripe', name: 'Track Pants', price: 100 },
  ],
  back: [
    { id: 'none', name: 'None' }, { id: 'backpack', name: 'Backpack', price: 100 }, { id: 'cape', name: 'Cape', price: 250 },
    { id: 'sword', name: 'Sword', price: 300 }, { id: 'guitar', name: 'Guitar', price: 350 }, { id: 'jetpack', name: 'Jetpack', price: 400, level: 5 },
    { id: 'wings', name: 'Wings', price: 600, level: 8 },
  ],
  glasses: [
    { id: 'none', name: 'None' }, { id: 'round', name: 'Round Specs', price: 80 }, { id: '3d', name: '3D Glasses', price: 100 },
    { id: 'shades', name: 'Shades', price: 120 }, { id: 'monocle', name: 'Monocle', price: 150 }, { id: 'visor', name: 'Cyber Visor', price: 250, level: 4 },
  ],
  neck: [
    { id: 'none', name: 'None' }, { id: 'bowtie', name: 'Bow Tie', price: 80 }, { id: 'scarf', name: 'Scarf', price: 100 },
    { id: 'medal', name: 'Gold Medal', price: 0, level: 3 }, { id: 'chain', name: 'Gold Chain', price: 300, level: 5 },
  ],
};

export const SLOT_LABELS = { body: 'Body', face: 'Face', hair: 'Hair', hat: 'Hat', shirt: 'Shirt', pants: 'Pants', back: 'Back', glasses: 'Glasses', neck: 'Neck' };

// Colour slots: any hex colour is allowed; these are just quick picks.
export const COLOR_SLOTS = {
  skin: 'Skin', hairColor: 'Hair', hatColor: 'Hat', shirtColor: 'Shirt', shirtColor2: 'Shirt detail',
  pantsColor: 'Pants', shoesColor: 'Shoes', accentColor: 'Accessories',
};
export const SKIN_TONES = ['#ffe0c7', '#f9d1b0', '#f2c79b', '#e0ac7e', '#c68a5c', '#a86b42', '#8a5232', '#5e3a22', '#ffd24d', '#a7d8ff', '#b8f2b0', '#e3c6ff'];
export const QUICK_COLORS = ['#ffffff', '#1e1e2e', '#ff5d73', '#ff9f43', '#ffd93d', '#6bdb7b', '#36d1c4', '#4ea8ff', '#3b4a8c', '#9b7bff', '#f48fb1', '#8d6e63', '#4a2f1d', '#c0c0c0'];

export const DEFAULT_AVATAR = {
  body: 'classic', face: 'smile', hair: 'short', hat: 'none', shirt: 'plain', pants: 'plain', back: 'none', glasses: 'none', neck: 'none',
  skin: '#f2c79b', hairColor: '#4a2f1d', hatColor: '#ff5d73', shirtColor: '#4ea8ff', shirtColor2: '#ffffff',
  pantsColor: '#3b4a8c', shoesColor: '#1e1e2e', accentColor: '#ffd93d',
};

const HEX = /^#[0-9a-f]{6}$/i;
export const findItem = (slot, id) => SLOTS[slot]?.find(i => i.id === id) || null;
export const itemKey = (slot, id) => `${slot}:${id}`;
export const isFree = (it) => !it.price && !it.level;

// Can this player wear the item? owned: array of "slot:id"
// trusted: skip ownership checks (used for rendering avatars the server already validated).
export function canWear(slot, id, { signedIn = false, owned = [], level = 1, trusted = false } = {}) {
  const it = findItem(slot, id);
  if (!it) return false;
  if (isFree(it) || trusted) return true;
  if (!signedIn) return false;
  if (it.level && level < it.level) return false;
  if (it.price && !owned.includes(itemKey(slot, id))) return false;
  return true;
}

// Clean an avatar from an untrusted source: unknown or locked items fall back to defaults.
export function sanitizeAvatar(a, access = {}) {
  const out = { ...DEFAULT_AVATAR };
  if (!a || typeof a !== 'object') return out;
  for (const slot of Object.keys(SLOTS)) if (typeof a[slot] === 'string' && canWear(slot, a[slot], access)) out[slot] = a[slot];
  for (const c of Object.keys(COLOR_SLOTS)) if (typeof a[c] === 'string' && HEX.test(a[c])) out[c] = a[c].toLowerCase();
  return out;
}

export function randomAvatar(rand = Math.random) {
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const a = {};
  for (const slot of Object.keys(SLOTS)) a[slot] = pick(SLOTS[slot].filter(isFree)).id;
  if (rand() < 0.6) a.hat = 'none';
  a.skin = pick(SKIN_TONES.slice(0, 8));
  for (const c of ['hairColor', 'hatColor', 'shirtColor', 'shirtColor2', 'pantsColor', 'shoesColor', 'accentColor']) a[c] = pick(QUICK_COLORS);
  a.hairColor = pick(['#4a2f1d', '#1e1e2e', '#d9a441', '#b5552b', '#8d6e63', '#ff5d73', '#4ea8ff']);
  return sanitizeAvatar(a);
}

// ---------- progression ----------
export const levelFromXp = (xp) => Math.floor(Math.sqrt(Math.max(0, xp) / 60)) + 1;
export const xpForLevel = (lvl) => (lvl - 1) * (lvl - 1) * 60;

export const REWARDS = {
  playRound: { coins: 20, xp: 10, label: 'Played a round' },
  qualify: { coins: 40, xp: 25, label: 'Qualified' },
  winShow: { coins: 300, xp: 150, label: 'Won the show!' },
  daily: { coins: 150, xp: 0, label: 'Daily login bonus' },
  starting: { coins: 500, xp: 0, label: 'Welcome bonus' },
  guest: { coins: 0, xp: 0, label: 'Coins you earned as a guest' },
};
// Free gift: claim every GIFT_HOURS from the menu.
export const GIFT = { coins: 120, hours: 4 };
export const GUEST_BANK_MAX = 3000;

// ---------- item abilities ----------
// Premium items grant gameplay perks. Effects stack across slots (with caps) via abilitiesOf().
export const ABILITIES = {
  'hat:bunny':      { icon: '🐰', name: 'Bunny Hop', desc: 'Jump 15% higher', jump: 1.15 },
  'hat:propeller':  { icon: '🚁', name: 'Hover', desc: 'Hold Jump while falling to float down', glide: 4 },
  'hat:cowboy':     { icon: '🤠', name: 'Lasso Dive', desc: 'Dive 30% farther', diveBoost: 1.3 },
  'hat:viking':     { icon: '⚔️', name: 'Sturdy', desc: 'Take 40% less knockback', knockResist: 0.4 },
  'hat:wizard':     { icon: '🧙', name: 'Blink Dive', desc: 'Dive farther and never stumble after a dive', diveBoost: 1.15, blink: true },
  'hat:halo':       { icon: '😇', name: 'Second Chance', desc: 'Saved once per round from falling out', secondChance: true },
  'hat:crown':      { icon: '👑', name: 'Royalty', desc: '+10% speed and jump', speed: 1.1, jump: 1.1 },
  'hat:headphones': { icon: '🎧', name: 'In the Zone', desc: 'Recover from hits twice as fast', stunMult: 0.5 },
  'hat:chef':       { icon: '👨‍🍳', name: 'Head Chef', desc: '+25% XP from rounds', xpMult: 1.25 },
  'hat:tophat':     { icon: '🎩', name: 'Fancy', desc: '+15% coins from rounds', coinMult: 1.15 },
  'back:wings':     { icon: '🪽', name: 'Wings', desc: 'Double jump, and hold Jump to glide', airJumps: 1, glide: 3 },
  'back:jetpack':   { icon: '🚀', name: 'Jetpack', desc: 'Hold Jump in the air for a short boost (refuels on landing)', jetpack: 0.7 },
  'back:cape':      { icon: '🦸', name: 'Hero Glide', desc: 'Hold Jump while falling to glide', glide: 5 },
  'back:sword':     { icon: '🗡️', name: 'Power Strike', desc: 'Your dives knock others 40% harder', hitPower: 1.4 },
  'back:guitar':    { icon: '🎸', name: 'Power Chord', desc: 'Your dives knock others 20% harder', hitPower: 1.2 },
  'back:backpack':  { icon: '🎒', name: 'Treasure Pack', desc: '+25% coins from rounds', coinMult: 1.25 },
  'shirt:lightning':{ icon: '⚡', name: 'Lightning', desc: 'Run 8% faster', speed: 1.08 },
  'shirt:jersey':   { icon: '🏀', name: 'Athlete', desc: '+3% speed, +5% jump', speed: 1.03, jump: 1.05 },
  'shirt:suit':     { icon: '👔', name: 'Business', desc: '+10% coins from rounds', coinMult: 1.1 },
  'pants:stripe':   { icon: '🏃', name: 'Track Star', desc: 'Run 5% faster', speed: 1.05 },
  'glasses:shades': { icon: '🕶️', name: 'Cool Head', desc: 'Recover from hits 30% faster', stunMult: 0.7 },
  'glasses:visor':  { icon: '🥽', name: 'Targeting', desc: 'Dive 15% farther', diveBoost: 1.15 },
  'glasses:monocle':{ icon: '🧐', name: 'Scholar', desc: '+10% XP from rounds', xpMult: 1.1 },
  'neck:medal':     { icon: '🏅', name: 'Champion', desc: '+10% XP from rounds', xpMult: 1.1 },
  'neck:chain':     { icon: '⛓️', name: 'Bling', desc: '+20% coins from rounds', coinMult: 1.2 },
  'neck:scarf':     { icon: '🧣', name: 'Bundled Up', desc: 'Take 15% less knockback', knockResist: 0.15 },
  'face:robot':     { icon: '🤖', name: 'Armour Plating', desc: 'Take 20% less knockback', knockResist: 0.2 },
  'face:starry':    { icon: '🤩', name: 'Starstruck', desc: 'Jump 5% higher', jump: 1.05 },
};
export const abilityFor = (slot, id) => ABILITIES[itemKey(slot, id)] || null;

export const BASE_STATS = { speed: 1, jump: 1, airJumps: 0, glide: 0, jetpack: 0, knockResist: 0, diveBoost: 1, hitPower: 1, stunMult: 1, blink: false, secondChance: false, coinMult: 1, xpMult: 1 };

// Combined stats for an avatar (caps keep stacked builds fair).
export function abilitiesOf(avatar) {
  const s = { ...BASE_STATS, list: [] };
  if (!avatar) return s;
  for (const slot of Object.keys(SLOTS)) {
    const a = abilityFor(slot, avatar[slot]);
    if (!a) continue;
    s.list.push(a);
    for (const k of ['speed', 'jump', 'diveBoost', 'hitPower', 'stunMult', 'coinMult', 'xpMult']) if (a[k]) s[k] *= a[k];
    if (a.knockResist) s.knockResist += a.knockResist;
    if (a.airJumps) s.airJumps += a.airJumps;
    if (a.glide) s.glide = s.glide ? Math.min(s.glide, a.glide) : a.glide;
    if (a.jetpack) s.jetpack = Math.max(s.jetpack, a.jetpack);
    if (a.blink) s.blink = true;
    if (a.secondChance) s.secondChance = true;
  }
  s.speed = Math.min(s.speed, 1.2); s.jump = Math.min(s.jump, 1.25); s.diveBoost = Math.min(s.diveBoost, 1.45);
  s.hitPower = Math.min(s.hitPower, 1.5); s.stunMult = Math.max(s.stunMult, 0.35); s.knockResist = Math.min(s.knockResist, 0.6);
  s.airJumps = Math.min(s.airJumps, 1); s.coinMult = Math.min(s.coinMult, 2); s.xpMult = Math.min(s.xpMult, 1.5);
  return s;
}


// ---------- active powers (Q key / ⚡ button) ----------
// Everyone has Dash. Some premium items replace it with a stronger signature power.
// cd = cooldown in seconds. `targets` powers affect other players and are validated by the server.
export const POWERS = {
  dash:     { icon: '💨', name: 'Dash',            cd: 5,  desc: 'Burst forward' },
  leap:     { icon: '🪽', name: 'Sky Leap',        cd: 8,  desc: 'Launch high into the air' },
  rocket:   { icon: '🚀', name: 'Rocket Boost',    cd: 9,  desc: 'Blast up and forward' },
  herodash: { icon: '🦸', name: 'Hero Dash',       cd: 6,  desc: 'Long dash that shrugs off hits' },
  hop:      { icon: '🐰', name: 'Mega Hop',        cd: 5,  desc: 'A giant bunny jump' },
  blink:    { icon: '🧙', name: 'Blink',           cd: 7,  desc: 'Teleport 5 m forward' },
  float:    { icon: '🚁', name: 'Float',           cd: 9,  desc: 'Low gravity for 3 seconds' },
  sprint:   { icon: '⚡', name: 'Sprint',          cd: 10, desc: '+40% speed for 3 seconds' },
  shield:   { icon: '😇', name: 'Guardian Shield', cd: 14, desc: 'Immune to knockback and freezes for 3 seconds' },
  pound:    { icon: '⚔️', name: 'Ground Pound',    cd: 9,  desc: 'Slam down and knock away everyone nearby', targets: true },
  spin:     { icon: '🗡️', name: 'Spin Strike',     cd: 10, desc: 'Knock back everyone around you', targets: true },
  shock:    { icon: '🎸', name: 'Shockwave',       cd: 9,  desc: 'Wide push on everyone nearby', targets: true },
  lasso:    { icon: '🤠', name: 'Lasso',           cd: 10, desc: 'Yank the nearest player toward you', targets: true },
  freeze:   { icon: '👑', name: 'Royal Freeze',    cd: 14, desc: 'Freeze the nearest player for 1.5 s', targets: true },
};
const POWER_ITEMS = [   // priority order: first match wins
  ['back', 'wings', 'leap'], ['back', 'jetpack', 'rocket'], ['back', 'cape', 'herodash'], ['back', 'sword', 'spin'], ['back', 'guitar', 'shock'],
  ['hat', 'crown', 'freeze'], ['hat', 'halo', 'shield'], ['hat', 'wizard', 'blink'], ['hat', 'viking', 'pound'], ['hat', 'cowboy', 'lasso'],
  ['hat', 'headphones', 'shock'], ['hat', 'propeller', 'float'], ['hat', 'bunny', 'hop'], ['shirt', 'lightning', 'sprint'],
];
export const powerForItem = (slot, id) => POWER_ITEMS.find(([s, i]) => s === slot && i === id)?.[2] || null;
export function powerOf(avatar) {
  if (avatar) for (const [s, i, p] of POWER_ITEMS) if (avatar[s] === i) return p;
  return 'dash';
}

// ---------- daily quests ----------
export const QUESTS = {
  play3:    { name: 'Play 3 rounds',            goal: 3,  reward: 120 },
  qualify2: { name: 'Qualify 2 times',          goal: 2,  reward: 160 },
  win1:     { name: 'Win a show',               goal: 1,  reward: 300 },
  coins10:  { name: 'Grab 10 coins in Coin Rush', goal: 10, reward: 140 },
  power5:   { name: 'Use your power 5 times',   goal: 5,  reward: 100 },
  tag3:     { name: 'Pass the bomb 3 times',    goal: 3,  reward: 120 },
  lava1:    { name: 'Survive Lava Climb',       goal: 1,  reward: 160 },
  race1:    { name: 'Finish a race',            goal: 1,  reward: 100 },
};
export const levelUpReward = (lvl) => 100 * lvl;

// ---------- chat ----------
// Quick chat: one tap on touch screens. Sent by index so they're always safe to show.
export const QUICK_CHAT = ['GG! 🎉', 'Good luck! 🍀', 'Nice one! 👏', 'Let\'s go! 🔥', 'Oops 😅', 'Wait for me!', 'Rematch? 🔁', 'Thanks! 🙌', 'So close! 😩', 'Follow me! 🏃'];
export const QUICK_EMOJI = ['😂', '😎', '😭', '😡', '👍', '❤️', '🤯', '👑'];
