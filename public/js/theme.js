// UI themes + graphics quality. Themes are CSS token sets switched by <html data-theme="...">.
export const THEMES = [
  { id: 'toybox',   name: 'Signal',  swatch: ['#5b8cff', '#9a6bff', '#0a0f1a', '#e9eef9'] },
  { id: 'midnight', name: 'Aurora',  swatch: ['#2ee6c8', '#4f8cff', '#0a0f1a', '#e9eef9'] },
  { id: 'sunset',   name: 'Ember',   swatch: ['#ff8a45', '#ff3d6e', '#0a0f1a', '#e9eef9'] },
  { id: 'mint',     name: 'Mono',    swatch: ['#f2f5fb', '#a8b4c8', '#0a0f1a', '#66748f'] },
];
const KEY = 'pv-theme', GFX = 'pv-gfx';
const systemDark = () => matchMedia('(prefers-color-scheme: dark)').matches;

export function currentTheme() { return localStorage.getItem(KEY) || 'toybox'; }
export function applyTheme(id) {
  const t = THEMES.find(x => x.id === id) ? id : 'toybox';
  document.documentElement.dataset.theme = t;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = '#0a0f1a';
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
