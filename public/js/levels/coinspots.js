// Coin spawn spots for Coin Rush. Shared by the browser (to draw coins) and the server
// (to check that a pickup happened near the coin). No three.js here.
export const CORNER = 12, CORNER_TOP = 3.5, TOWER_TOP = 7;
export const COIN_SPOTS = (() => {
  const s = [];
  // ground ring (24)
  for (let i = 0; i < 24; i++) {
    const a = i / 24 * Math.PI * 2 + 0.13, r = i % 2 ? 9 : 16.5;
    s.push([Math.cos(a) * r, 0.9, Math.sin(a) * r]);
  }
  // corner platforms (3 each)
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    for (const [ox, oz] of [[0, 0], [2, -2], [-2, 2]]) s.push([sx * CORNER + ox, CORNER_TOP + 0.9, sz * CORNER + oz]);
  }
  // tower top (4)
  for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2; s.push([Math.cos(a) * 1.8, TOWER_TOP + 0.9, Math.sin(a) * 1.8]); }
  return s;
})();
