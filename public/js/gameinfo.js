// Display info for every game. Kept free of three.js so the website can import it too.
export const INFO = {
  gauntlet: { color: '#ff4fa3', name: 'Spin Gauntlet', icon: '🌀', type: 'race', desc: 'Dodge sweepers, ride sliding platforms and spinning discs, then bounce to the finish.' },
  skyhop:   { color: '#3ea6ff', name: 'Skyhop',        icon: '☁️', type: 'race', desc: 'Hop a floating sky path. The layout is different every round!' },
  tiledrop: { color: '#f5b400', name: 'Tile Drop',     icon: '⬡',  type: 'survival', desc: 'Tiles fall moments after you touch them. Three floors. Do not hit the bottom.' },
  bumper:   { color: '#ff7a2f', name: 'Bumper Brawl',  icon: '💥', type: 'survival', desc: 'The arena shrinks. Jump the arms and dive into rivals to knock them off.' },
  spin:     { color: '#1fc8b4', name: 'Spin Cycle',    icon: '🔄', type: 'survival', desc: 'Jump the sweeping bars. They get faster, and a second one joins in.' },
  lava:     { color: '#ff3d2e', name: 'Lava Climb',    icon: '🌋', type: 'survival', desc: 'Climb the spiral tower. The lava rises faster and faster. Do not touch it!' },
  bombtag:  { color: '#7a5cff', name: 'Bomb Tag',      icon: '💣', type: 'survival', desc: 'Got the bomb? Touch someone to pass it on before the fuse runs out!' },
  doordash: { color: '#6c5cff', name: 'Door Dash',    icon: '🚪', type: 'race', desc: 'Every row has real doors and solid fakes. Pick fast, smash through and keep running.' },
  hammerhill: { color: '#13a89a', name: 'Hammer Hill', icon: '🔨', type: 'race', desc: 'Climb backwards conveyors, dodge the swinging hammers and launch to the top.' },
  blockparty: { color: '#ff8a3d', name: 'Block Party', icon: '🧱', type: 'survival', desc: 'Walls slide across the stage. Jump the low ones, find the gap in the tall ones.' },
  citydrive: { color: '#2f6bff', name: globalThis.LL ? 'Live London' : 'City Drive', icon: '🚗', type: 'score', desc: 'Free-roam the city in an electric car. Grab coins, hit delivery beacons and launch off ramps.' },
  coinrush: { color: '#22b864', name: 'Coin Rush',     icon: '🪙', type: 'score', desc: 'Grab coins and gems. Dive into rivals to steal 2 coins. Lowest scores are out.' },
};
