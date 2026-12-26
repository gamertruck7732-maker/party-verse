// Player accounts for solo mode (the City Drive website when the PARTYVERSE server is down): the same rules as
// server/accounts.js, with progress saved on this device instead of in Appwrite.
import { GIFT, REWARDS, levelFromXp, sanitizeAvatar, findItem, itemKey, DEFAULT_AVATAR, QUESTS, levelUpReward } from '../catalog.js';

// Solo mode keeps progress on this device. A signed-in player's first solo game starts from their real PARTYVERSE
// profile (read with their own Appwrite session, which may only read, never write).
const cfg = (globalThis.PV_CONFIG || {});
export const enabled = true;
export const publicConfig = () => ({ auth: !!cfg.endpoint, endpoint: cfg.endpoint, project: cfg.project });
const KEY = (id) => 'pv-solo-profile-' + id;
const store = {
  get(id) { try { return JSON.parse(localStorage.getItem(KEY(id))); } catch { return null; } },
  set(id, row) { try { localStorage.setItem(KEY(id), JSON.stringify(row)); } catch {} },
};
// Verify a browser-issued JWT and return the Appwrite user.
export async function verifyJWT() {
  const u = globalThis.__pvAuthUser;          // set by the page once it has signed in with Appwrite
  if (!u) throw new Error('not signed in');
  return u;
}

const clean = (s, n) => String(s || '').replace(/[<>]/g, '').trim().slice(0, n);
const parse = (s, d) => { try { return JSON.parse(s); } catch { return d; } };
const today = () => new Date().toISOString().slice(0, 10);

// Row fields are top-level in the SDK; accept a nested `data` shape too, just in case.
const fields = (r) => (r && r.data && typeof r.data === 'object' && !('username' in r)) ? { ...r.data, $id: r.$id } : r;
function fromRow(raw) {
  const r = fields(raw);
  return {
    id: r.$id, username: r.username, coins: r.coins ?? 0, xp: r.xp ?? 0, wins: r.wins ?? 0, shows: r.shows ?? 0,
    rounds: r.rounds ?? 0, qualified: r.qualified ?? 0, lastDaily: r.lastDaily || '',
    owned: parse(r.owned, []), avatar: parse(r.avatar, DEFAULT_AVATAR), quests: parse(r.quests, null),
    social: parse(r.social, { f: [], b: [] }), parental: parse(r.parental, null),
  };
}
function toRow(p) {
  return {
    username: p.username, coins: p.coins, xp: p.xp, wins: p.wins, shows: p.shows, rounds: p.rounds, qualified: p.qualified,
    lastDaily: p.lastDaily, owned: JSON.stringify(p.owned), avatar: JSON.stringify(p.avatar),
    quests: JSON.stringify(p.quests || null),
    social: JSON.stringify(p.social || { f: [], b: [] }), parental: JSON.stringify(p.parental || null),
  };
}
export const levelOf = (p) => levelFromXp(p.xp);
export const access = (p) => p ? { signedIn: true, owned: p.owned, level: levelOf(p) } : { signedIn: false };
// never send the parental PIN hash back to the browser
export const publicProfile = (p) => p && ({ ...p, level: levelOf(p), quests: dailyQuests(p), giftWait: giftWait(p), parental: p.parental ? { ...p.parental, pin: undefined, salt: undefined, locked: !!p.parental.pin } : null });

// ---------- daily quests: 3 per player per day, picked deterministically ----------
const QUEST_KEYS = Object.keys(QUESTS);
function hash(str) { let h = 2166136261; for (const ch of str) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
export function dailyQuests(p) {
  const d = today();
  if (p.quests && p.quests.date === d) return p.quests;
  const keys = [...QUEST_KEYS], list = [];
  let h = hash(p.id + d);
  while (list.length < 3) { list.push({ id: keys.splice(h % keys.length, 1)[0], n: 0, done: false }); h = Math.floor(h / 7) + 9973; }
  p.quests = { date: d, list, gift: p.quests?.gift || 0 };
  return p.quests;
}
// Advance a quest; completed quests pay out immediately. Returns [{name, reward}] for newly finished ones.
export function questProgress(p, key, amount = 1) {
  const q = dailyQuests(p), done = [];
  let changed = false;
  for (const it of q.list) {
    if (it.id !== key || it.done) continue;
    const Q = QUESTS[key];
    it.n = Math.min(Q.goal, it.n + amount); changed = true;
    if (it.n >= Q.goal) { it.done = true; p.coins += Q.reward; done.push({ name: Q.name, reward: Q.reward }); }
  }
  if (changed) save(p);
  return done;
}

// Load or create the profile row for a user. Returns { profile, rewards[] }.
export async function loadProfile(user) {
  let profile, rewards = [], row = null;
  // Live London: progress saved to the player's account first, then this device, then their PARTYVERSE profile
  if (globalThis.__llCloud) { try { row = await globalThis.__llCloud.get(user.$id); } catch { row = null; } }
  row ||= store.get(user.$id);
  if (!row && globalThis.__pvReadProfile) { try { row = await globalThis.__pvReadProfile(user.$id); } catch { row = null; } }
  if (row) profile = fromRow({ ...row, $id: user.$id });
  else {
    profile = { id: user.$id, username: clean(user.name, 16) || 'Player' + user.$id.slice(-4), coins: REWARDS.starting.coins, xp: 0, wins: 0, shows: 0, rounds: 0, qualified: 0, lastDaily: '', owned: [], avatar: DEFAULT_AVATAR };
    rewards.push(REWARDS.starting);
  }
  if (profile.lastDaily !== today()) { profile.lastDaily = today(); profile.coins += REWARDS.daily.coins; rewards.push(REWARDS.daily); }
  save(profile);
  profile.avatar = sanitizeAvatar(profile.avatar, access(profile));
  return { profile, rewards };
}

const CLOUD = ['username', 'coins', 'xp', 'wins', 'shows', 'rounds', 'qualified', 'lastDaily', 'owned', 'avatar', 'quests'];
let cloudTimer = null;
export function save(profile) {
  const row = toRow(profile);
  store.set(profile.id, row);
  if (!globalThis.__llCloud) return;
  clearTimeout(cloudTimer);       // a few seconds after the last change, so a busy shift doesn't save on every coin
  cloudTimer = setTimeout(() => {
    const data = {}; for (const k of CLOUD) data[k] = row[k];
    globalThis.__llCloud?.put(profile.id, data).catch(e => console.warn('[live] save failed', e?.message));
  }, 3000);
}

// Apply reward keys (from REWARDS) to a profile; returns a summary for the client.
export function award(profile, keys, stats = null) {
  const before = levelOf(profile);
  let coins = 0, xp = 0;
  const labels = [];
  for (const k of keys) { const r = REWARDS[k]; if (!r) continue; coins += r.coins; xp += r.xp; labels.push(r.label); }
  if (stats) {   // item boosters (Treasure Pack, Bling, Head Chef…)
    if (stats.coinMult > 1 && coins) { coins = Math.round(coins * stats.coinMult); labels.push(`${Math.round((stats.coinMult - 1) * 100)}% coin boost`); }
    if (stats.xpMult > 1 && xp) { xp = Math.round(xp * stats.xpMult); labels.push(`${Math.round((stats.xpMult - 1) * 100)}% XP boost`); }
  }
  profile.xp += xp;
  const after = levelOf(profile);
  for (let l = before + 1; l <= after; l++) { coins += levelUpReward(l); }      // level-up bonus coins
  if (after > before) labels.push(`Level ${after}! +${Array.from({ length: after - before }, (_, i) => levelUpReward(before + 1 + i)).reduce((a, b) => a + b, 0)} bonus`);
  profile.coins += coins;
  save(profile);
  return { coins, xp, labels, levelUp: after > before ? after : 0 };
}

// Free gift every GIFT.hours. Returns ms until the next one, or the summary when claimed.
export function claimGift(profile) {
  const q = dailyQuests(profile), wait = (q.gift || 0) + GIFT.hours * 3600e3 - Date.now();
  if (wait > 0) return { wait };
  q.gift = Date.now(); profile.coins += GIFT.coins; save(profile);
  return { coins: GIFT.coins, xp: 0, labels: ['Free gift'], levelUp: 0 };
}
export const giftWait = (profile) => Math.max(0, (dailyQuests(profile).gift || 0) + GIFT.hours * 3600e3 - Date.now());
// Coins a guest earned this session, banked on sign-in.
export function bank(profile, coins) { if (coins > 0) { profile.coins += coins; save(profile); } }

export function buy(profile, slot, id) {
  const it = findItem(slot, id);
  if (!it || !it.price) return 'That item is not for sale';
  const key = itemKey(slot, id);
  if (profile.owned.includes(key)) return 'You already own this';
  if (it.level && levelOf(profile) < it.level) return `Reach level ${it.level} to unlock this`;
  if (profile.coins < it.price) return 'Not enough coins';
  profile.coins -= it.price;
  profile.owned.push(key);
  save(profile);
  return null;
}

export async function leaderboard() { return []; }
