// UI themes + graphics quality. Themes are CSS token sets switched by <html data-theme="...">.
export const THEMES = [
  { id: 'toybox',   name: 'Toybox',          swatch: ['#6c4bff', '#ff4fa3', '#ffc233', '#ffffff'] },
  { id: 'midnight', name: 'Midnight Arcade', swatch: ['#3ee6ff', '#ff4fd8', '#1d1940', '#0f0c26'] },
  { id: 'sunset',   name: 'Sunset Show',     swatch: ['#ff5a36', '#b83cff', '#ffb020', '#fff0e6'] },
  { id: 'mint',     name: 'Mint Fresh',      swatch: ['#10b989', '#ff6b9a', '#ffc233', '#e9fbf4'] },
];
const KEY = 'pv-theme', GFX = 'pv-gfx';
const systemDark = () => matchMedia('(prefers-color-scheme: dark)').matches;

export function currentTheme() { return localStorage.getItem(KEY) || (systemDark() ? 'midnight' : 'toybox'); }
export function applyTheme(id) {
  const t = THEMES.find(x => x.id === id) ? id : 'toybox';
  document.documentElement.dataset.theme = t;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = t === 'midnight' ? '#1d1940' : t === 'sunset' ? '#ff5a36' : t === 'mint' ? '#10b989' : '#6c4bff';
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
