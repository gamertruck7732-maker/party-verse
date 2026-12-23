// UI themes + graphics quality. Themes are CSS token sets switched by <html data-theme="...">.
export const THEMES = [
  { id: 'toybox',   name: 'Arcade Blue', swatch: ['#2f7bff', '#1a49d6', '#ffc400', '#36d147'] },
  { id: 'midnight', name: 'Galaxy',      swatch: ['#6a3cff', '#4321c4', '#3ee6ff', '#ff4fa3'] },
  { id: 'sunset',   name: 'Lava',        swatch: ['#ff6a3d', '#e0402a', '#ffc400', '#9c1f22'] },
  { id: 'mint',     name: 'Jungle',      swatch: ['#17c48c', '#0d9a72', '#ffc400', '#ff4fa3'] },
];
const KEY = 'pv-theme', GFX = 'pv-gfx';
const systemDark = () => matchMedia('(prefers-color-scheme: dark)').matches;

export function currentTheme() { return localStorage.getItem(KEY) || 'toybox'; }
export function applyTheme(id) {
  const t = THEMES.find(x => x.id === id) ? id : 'toybox';
  document.documentElement.dataset.theme = t;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = t === 'midnight' ? '#4321c4' : t === 'sunset' ? '#e0402a' : t === 'mint' ? '#0d9a72' : '#1a49d6';
  return t;
}
export function setTheme(id) { localStorage.setItem(KEY, id); return applyTheme(id); }
export function initTheme() {
  applyTheme(currentTheme());
  // follow the device's light/dark switch until the player picks a theme
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => { if (!localStorage.getItem(KEY)) applyTheme(currentTheme()); });
}
export const currentGfx = () => localStorage.getItem(GFX) || 'auto';
export const setGfx = (g) => { localStorage.setItem(GFX, g); return g; };
