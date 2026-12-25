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
import { DoorDash } from './doordash.js';
import { BlockParty } from './blockparty.js';
import { HammerHill } from './hammerhill.js';
import { CityDrive } from './realcity.js';

export const LEVELS = { hub: Hub, gauntlet: Gauntlet, skyhop: Skyhop, tiledrop: TileDrop, bumper: Bumper, spin: Spin, podium: Podium, lava: Lava, bombtag: BombTag, coinrush: CoinRush, doordash: DoorDash, blockparty: BlockParty, hammerhill: HammerHill, citydrive: CityDrive };

export { INFO } from '../gameinfo.js';
