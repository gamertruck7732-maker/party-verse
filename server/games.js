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
};

export const OPENERS = ['gauntlet', 'skyhop', 'coinrush'];
export const FINALS = Object.values(GAMES).filter(g => g.final).map(g => g.id);
const ALL = Object.keys(GAMES);

const pick = (arr, avoid = []) => {
  const pool = arr.filter(a => !avoid.includes(a));
  const src = pool.length ? pool : arr;
  return src[Math.floor(Math.random() * src.length)];
};

// Decide the next round of a show given who is still in.
export function planRound({ roundIndex, aliveCount, maxRounds, played, playlist }) {
  if (playlist !== 'show') {
    const g = GAMES[playlist];
    return { game: g.id, final: true, qualify: g.type === 'race' ? aliveCount : 1 };
  }
  const isFinal = aliveCount <= 4 || roundIndex >= maxRounds - 1;
  let game;
  if (isFinal) game = pick(FINALS, played);
  else if (roundIndex === 0) game = pick(OPENERS);
  else game = pick(ALL, played);
  const g = GAMES[game];
  let qualify;
  if (isFinal) qualify = 1;
  else if (g.type === 'race') qualify = Math.max(2, Math.ceil(aliveCount * 0.62));
  else qualify = Math.max(2, Math.ceil(aliveCount * 0.55));
  qualify = Math.min(qualify, aliveCount - 1 || 1);
  return { game, final: isFinal, qualify };
}
