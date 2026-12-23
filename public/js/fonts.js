// One font stack everywhere (CSS and canvas-drawn text):
// Apple devices render San Francisco via the system font stack (Apple's licence forbids self-hosting SF);
// everyone else gets Google Sans Flex (SIL OFL), self-hosted in /fonts.
export const UI_FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Google Sans Flex", "Google Sans", "Segoe UI Variable", "Segoe UI", Roboto, system-ui, sans-serif';
// Display text drawn in the 3D world (name tags, shirt numbers) uses the arcade face, Lilita One (SIL OFL).
export const DISPLAY_FONT = '"Lilita One", "Arial Rounded MT Bold", -apple-system, BlinkMacSystemFont, "Google Sans Flex", "Segoe UI", Roboto, system-ui, sans-serif';
export const EMOJI_FONT = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
export const font = (weight, px, display = false) => `${weight} ${px}px ${display ? DISPLAY_FONT : UI_FONT}`;

// Resolve once the web font is ready (or after a short timeout, so slow networks never block the game).
export function fontsReady(timeout = 1500) {
  if (!document.fonts) return Promise.resolve();
  return Promise.race([
    Promise.all([document.fonts.load('700 30px "Google Sans Flex"'), document.fonts.load('500 16px "Google Sans Flex"'), document.fonts.load('400 30px "Lilita One"')]).catch(() => {}),
    new Promise(r => setTimeout(r, timeout)),
  ]);
}
