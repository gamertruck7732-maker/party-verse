// Registry of playable levels.
import { Hub } from './hub.js';
import { Gauntlet } from './gauntlet.js';
import { Skyhop } from './skyhop.js';
import { TileDrop } from './tiledrop.js';
import { Bumper } from './bumper.js';
import { Spin } from './spin.js';
import { Podium } from './podium.js';
import { Lava } from './lava.js';
import { BombTag } from './bombtag.js';
import { CoinRush } from './coinrush.js';

export const LEVELS = { hub: Hub, gauntlet: Gauntlet, skyhop: Skyhop, tiledrop: TileDrop, bumper: Bumper, spin: Spin, podium: Podium, lava: Lava, bombtag: BombTag, coinrush: CoinRush };

export const INFO = {
  gauntlet: { color: '#ff4fa3', name: 'Spin Gauntlet', icon: '🌀', type: 'race', desc: 'Dodge sweepers, ride sliding platforms and spinning discs, then bounce to the finish.' },
  skyhop:   { color: '#3ea6ff', name: 'Skyhop',        icon: '☁️', type: 'race', desc: 'Hop a floating sky path. The layout is different every round!' },
  tiledrop: { color: '#f5b400', name: 'Tile Drop',     icon: '⬡',  type: 'survival', desc: 'Tiles fall moments after you touch them. Three floors. Do not hit the bottom.' },
  bumper:   { color: '#ff7a2f', name: 'Bumper Brawl',  icon: '💥', type: 'survival', desc: 'The arena shrinks. Jump the arms and dive into rivals to knock them off.' },
  spin:     { color: '#1fc8b4', name: 'Spin Cycle',    icon: '🔄', type: 'survival', desc: 'Jump the sweeping bars. They get faster, and a second one joins in.' },
  lava:     { color: '#ff3d2e', name: 'Lava Climb',    icon: '🌋', type: 'survival', desc: 'Climb the spiral tower. The lava rises faster and faster. Do not touch it!' },
  bombtag:  { color: '#7a5cff', name: 'Bomb Tag',      icon: '💣', type: 'survival', desc: 'Got the bomb? Touch someone to pass it on before the fuse runs out!' },
  coinrush: { color: '#22b864', name: 'Coin Rush',     icon: '🪙', type: 'score', desc: 'Grab coins and gems. Dive into rivals to steal 2 coins. Lowest scores are out.' },
};
