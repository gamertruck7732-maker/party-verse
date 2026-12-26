// Builds Live London (the citydrive/ folder, published on Netlify): the City Drive game on its own site, with no game
// server. The game runs in each player's page; friends connect browser to browser (js/core/peers.js), and accounts
// are the same Appwrite accounts as PARTYVERSE.  Run after changing the game:  npm run build:citydrive
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUB = path.join(ROOT, 'public'), OUT = path.join(ROOT, 'citydrive');
const CONFIG = { auth: true, live: true, endpoint: 'https://fra.cloud.appwrite.io/v1', project: '6b031a51002c29e9fa6c', db: 'partyverse', table: 'profiles' };

const copyDir = (from, to, keep = false) => {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, e.name), b = path.join(to, e.name);
    if (e.isDirectory()) copyDir(a, b, keep);
    else if (!(keep && fs.existsSync(b))) fs.copyFileSync(a, b);
  }
};
// the game's code and data (replaced each build), and its fonts and pictures (the site's own files win)
for (const d of ['js', 'css', 'data', 'vendor']) { fs.rmSync(path.join(OUT, d), { recursive: true, force: true }); copyDir(path.join(PUB, d), path.join(OUT, d)); }
for (const d of ['fonts', 'img']) copyDir(path.join(PUB, d), path.join(OUT, d), true);
for (const f of ['favicon-32.png', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png']) if (!fs.existsSync(path.join(OUT, f))) fs.copyFileSync(path.join(PUB, f), path.join(OUT, f));

// three.js, and only the add-ons the game imports (with everything they import)
const T = path.join(ROOT, 'node_modules', 'three');
fs.rmSync(path.join(OUT, 'lib'), { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'lib', 'three'), { recursive: true });
for (const f of fs.readdirSync(path.join(T, 'build'))) if (/^three\.(module|core)(\.min)?\.js$/.test(f)) fs.copyFileSync(path.join(T, 'build', f), path.join(OUT, 'lib', 'three', f));
const want = new Set(), JSM = path.join(T, 'examples', 'jsm');
const walk = (dir) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p); else if (p.endsWith('.js')) for (const m of fs.readFileSync(p, 'utf8').matchAll(/three\/addons\/([\w/.-]+\.js)/g)) want.add(m[1]); } };
walk(path.join(PUB, 'js'));
const done = new Set();
const addon = (rel) => {
  if (done.has(rel)) return; done.add(rel);
  const src = path.join(JSM, rel), dst = path.join(OUT, 'lib', 'addons', rel);
  fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.copyFileSync(src, dst);
  for (const m of fs.readFileSync(src, 'utf8').matchAll(/from\s+['"](\.{1,2}\/[^'"]+)['"]/g)) addon(path.posix.normalize(path.posix.join(path.posix.dirname(rel), m[1])));
};
for (const r of want) addon(r);

// the game page, with the connection settings built in
let html = fs.readFileSync(path.join(PUB, 'play.html'), 'utf8');
const inject = `<script>window.PV_CONFIG = ${JSON.stringify(CONFIG)}; window.PV_LOCAL = true; window.PV_SOLO = true; window.LL = true;</script>\n`;
html = html.replace(/(<script[^>]*src="\/js\/main\.js")/, inject + '$1');
if (!html.includes('PV_LOCAL')) throw new Error('could not add the settings to the game page');
// Live London's name, icon, colours and phone
html = html.replace(/<title>[^<]*<\/title>/, '<title>Live London</title>').replace('content="PARTYVERSE"', 'content="Live London"')
  .replace('content="#0a0f1a"', 'content="#0d1220"').replace('<body', '<body class="ll"')
  .replace('<li>🏆 Get on the global leaderboard</li>', '<li>🔑 PARTYVERSE accounts work here too</li>')
  .replace(/About PARTYVERSE/g, 'About Live London').replace('<a href="/" class="btn ghost small">', '<a href="/" target="_top" class="btn ghost small">')
  .replace('<link rel="stylesheet" href="/css/style.css">', '<link rel="stylesheet" href="/css/style.css">\n  <link rel="stylesheet" href="/ll.css">');
fs.writeFileSync(path.join(OUT, 'game.html'), html);
console.log(`City Drive site built: ${want.size} add-ons (${done.size} files with their imports)`);
