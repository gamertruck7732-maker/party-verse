// Appwrite-backed player accounts: JWT verification, profiles, rewards, shop, leaderboard.
// All writes happen here on the game server with an API key; browsers can only read their own profile.
import { Client, Account, TablesDB, Query, Permission, Role } from 'node-appwrite';
import { GIFT, REWARDS, levelFromXp, sanitizeAvatar, findItem, itemKey, DEFAULT_AVATAR, QUESTS, levelUpReward } from '../public/js/catalog.js';

const cfg = {
  endpoint: process.env.APPWRITE_ENDPOINT,
  project: process.env.APPWRITE_PROJECT_ID,
  key: process.env.APPWRITE_API_KEY,
  db: process.env.APPWRITE_DATABASE_ID || 'partyverse',
  table: process.env.APPWRITE_PROFILES_TABLE || 'profiles',
};
export const enabled = !!(cfg.endpoint && cfg.project && cfg.key);
export const publicConfig = () => enabled ? { auth: true, endpoint: cfg.endpoint, project: cfg.project } : { auth: false };

let tables = null;
if (enabled) {
  const admin = new Client().setEndpoint(cfg.endpoint).setProject(cfg.project).setKey(cfg.key);
  tables = new TablesDB(admin);
}

// Verify a browser-issued JWT and return the Appwrite user.
export async function verifyJWT(jwt) {
  const c = new Client().setEndpoint(cfg.endpoint).setProject(cfg.project).setJWT(String(jwt));
  return new Account(c).get();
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
  let profile, rewards = [];
  try {
    profile = fromRow(await tables.getRow({ databaseId: cfg.db, tableId: cfg.table, rowId: user.$id }));
  } catch (e) {
    if (e.code !== 404) throw e;
    profile = {
      id: user.$id, username: clean(user.name, 16) || 'Player' + user.$id.slice(-4),
      coins: REWARDS.starting.coins, xp: 0, wins: 0, shows: 0, rounds: 0, qualified: 0, lastDaily: '', owned: [], avatar: DEFAULT_AVATAR,
    };
    rewards.push(REWARDS.starting);
    await tables.createRow({
      databaseId: cfg.db, tableId: cfg.table, rowId: user.$id, data: toRow(profile),
      permissions: [Permission.read(Role.user(user.$id))],      // only the owner can read; nobody but the server can write
    });
  }
  if (profile.lastDaily !== today()) {
    profile.lastDaily = today();
    profile.coins += REWARDS.daily.coins;
    rewards.push(REWARDS.daily);
    save(profile);
  }
  profile.avatar = sanitizeAvatar(profile.avatar, access(profile));
  return { profile, rewards };
}

// Serialised, coalesced writes per profile.
const queues = new Map();
export function save(profile) {
  const q = queues.get(profile.id) || { running: false, dirty: false };
  queues.set(profile.id, q);
  q.dirty = true;
  if (q.running) return;
  q.running = true;
  (async () => {
    while (q.dirty) {
      q.dirty = false;
      try { await tables.updateRow({ databaseId: cfg.db, tableId: cfg.table, rowId: profile.id, data: toRow(profile) }); }
      catch (e) { console.error('[appwrite] save failed', profile.id, e.message); }
    }
    q.running = false;
  })();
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

let lbCache = { at: 0, data: [] };
export async function leaderboard() {
  if (!enabled) return [];
  if (Date.now() - lbCache.at < 30000) return lbCache.data;
  const res = await tables.listRows({
    databaseId: cfg.db, tableId: cfg.table,
    queries: [Query.orderDesc('wins'), Query.orderDesc('xp'), Query.limit(20), Query.select(['username', 'wins', 'xp', 'shows'])],
  });
  lbCache = { at: Date.now(), data: res.rows.map(fields).map(r => ({ name: r.username, wins: r.wins, level: levelFromXp(r.xp), shows: r.shows })) };
  return lbCache.data;
}
