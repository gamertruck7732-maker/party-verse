// Game catalogue shared by the server's show logic.
// type: 'race'     -> first N across the finish line qualify
//       'survival' -> last players standing qualify
//       'score'    -> highest scores when time runs out qualify
export const GAMES = {
  gauntlet: { id: 'gauntlet', name: 'Spin Gauntlet', type: 'race',     duration: 120, final: false },
  skyhop:   { id: 'skyhop',   name: 'Skyhop',        type: 'race',     duration: 120, final: false },
  tiledrop: { id: 'tiledrop', name: 'Tile Drop',     type: 'survival', duration: 120, final: true },
  bumper:   { id: 'bumper',   name: 'Bumper Brawl',  type: 'survival', duration: 100, final: true },
  spin:     { id: 'spin',     name: 'Spin Cycle',    type: 'survival', duration: 90,  final: true },
  lava:     { id: 'lava',     name: 'Lava Climb',    type: 'survival', duration: 110, final: true },
  bombtag:  { id: 'bombtag',  name: 'Bomb Tag',      type: 'survival', duration: 150, final: true },
  coinrush: { id: 'coinrush', name: 'Coin Rush',     type: 'score',    duration: 70,  final: true },
  doordash: { id: 'doordash', name: 'Door Dash',     type: 'race',     duration: 110, final: false },
  hammerhill: { id: 'hammerhill', name: 'Hammer Hill', type: 'race',   duration: 130, final: false },
  blockparty: { id: 'blockparty', name: 'Block Party', type: 'survival', duration: 100, final: true },
  citydrive: { id: 'citydrive', name: 'City Drive', type: 'score', duration: 3600, final: true, solo: true, free: true },   // free roam for an hour; you can join any time   // its own mode, never in a show
};

export const OPENERS = ['gauntlet', 'skyhop', 'coinrush', 'doordash', 'hammerhill'];
export const FINALS = Object.values(GAMES).filter(g => g.final).map(g => g.id);
const ALL = Object.keys(GAMES).filter(id => !GAMES[id].solo);
const OF = (...types) => ALL.filter(id => types.includes(GAMES[id].type));

// Show modes: which games a show draws from, and whether rounds get a random twist.
export const MODES = {
  show:     { name: 'Classic Show',      games: ALL },
  races:    { name: 'Race Rush',         games: OF('race') },
  survival: { name: 'Survival Showdown', games: OF('survival', 'score') },
  chaos:    { name: 'Chaos',             games: ALL, twists: true },
};
export const TWISTS = ['lowgrav', 'turbo', 'megajump', 'slippery'];

const pick = (arr, avoid = []) => {
  const pool = arr.filter(a => !avoid.includes(a));
  const src = pool.length ? pool : arr;
  return src[Math.floor(Math.random() * src.length)];
};

// Decide the next round of a show given who is still in.
export function planRound({ roundIndex, aliveCount, maxRounds, played, playlist }) {
  const mode = MODES[playlist];
  if (!mode) {
    const g = GAMES[playlist];
    return { game: g.id, final: true, qualify: g.type === 'race' ? aliveCount : 1 };
  }
  const isFinal = aliveCount <= 4 || roundIndex >= maxRounds - 1;
  let game;
  const pool = mode.games;
  const finals = pool.filter(id => GAMES[id].final);
  const openers = pool.filter(id => OPENERS.includes(id));
  if (isFinal) game = pick(finals.length ? finals : pool, played);
  else if (roundIndex === 0) game = pick(openers.length ? openers : pool);
  else game = pick(pool, played);
  const g = GAMES[game];
  let qualify;
  if (isFinal) qualify = 1;
  else if (g.type === 'race') qualify = Math.max(2, Math.ceil(aliveCount * 0.62));
  else qualify = Math.max(2, Math.ceil(aliveCount * 0.55));
  qualify = Math.min(qualify, aliveCount - 1 || 1);
  const twist = mode.twists ? TWISTS[Math.floor(Math.random() * TWISTS.length)] : null;
  return { game, final: isFinal, qualify, twist };
}
