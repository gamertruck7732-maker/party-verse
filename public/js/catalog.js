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
  playRound: { coins: 5, xp: 10, label: 'Played a round' },
  qualify: { coins: 15, xp: 25, label: 'Qualified' },
  winShow: { coins: 100, xp: 150, label: 'Won the show!' },
  daily: { coins: 50, xp: 0, label: 'Daily login bonus' },
  starting: { coins: 150, xp: 0, label: 'Welcome bonus' },
};
