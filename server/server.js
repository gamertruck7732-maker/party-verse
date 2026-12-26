// PARTYVERSE server: static files and WebSockets. The game itself (rooms, shows, City Drive) is in public/js/core/servercore.js.
import 'dotenv/config';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { createSocial } from './social.js';
import QRCode from 'qrcode';
import * as acct from './accounts.js';
import { createCore } from '../public/js/core/servercore.js';
const core = createCore({ acct, createSocial });

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const THREE_DIR = path.join(ROOT, 'node_modules', 'three', 'build');
const ADDONS_DIR = path.join(ROOT, 'node_modules', 'three', 'examples', 'jsm');
const PORT = Number(process.env.PORT) || 3000;

// ---------------- static file server ----------------
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.mp4': 'video/mp4', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };

const server = http.createServer((req, res) => {
  let url = decodeURIComponent(req.url.split('?')[0]);
  if (url === '/healthz') { res.writeHead(200); return res.end('ok'); }
  if (url === '/api/config') return json(res, acct.publicConfig());
  { const q = /^\/api\/qr\/([A-Z0-9]{6})\.svg$/.exec(url);   // QR code for a friend link (only our own links, so it can't be used as a general QR service)
    if (q) {
      const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0], host = String(req.headers.host || 'localhost').replace(/[^\w.:-]/g, '');
      QRCode.toString(`${proto}://${host}/play?friend=${q[1]}`, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0a0f1aff', light: '#ffffffff' } })
        .then(svg => { res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=86400' }); res.end(svg); }, () => { res.writeHead(500); res.end(); });
      return;
    } }
  if (url === '/api/stats') return json(res, { online: core.clients.size, rooms: core.rooms.size });
  if (url === '/api/leaderboard') return acct.leaderboard().then(d => json(res, d), (e) => json(res, { error: e.message }, 500));
  let base = PUBLIC;
  if (url.startsWith('/lib/three/')) { base = THREE_DIR; url = url.slice('/lib/three'.length); }
  else if (url.startsWith('/lib/addons/')) { base = ADDONS_DIR; url = url.slice('/lib/addons'.length); }
  if (url === '/' && /[?&]room=/.test(req.url)) { res.writeHead(302, { Location: '/play' + req.url.slice(1) }); return res.end(); }   // old invite links
  if (url === '/play/') { res.writeHead(301, { Location: '/play' + (req.url.split('?')[1] ? '?' + req.url.split('?')[1] : '') }); return res.end(); }
  if (url === '/') url = '/index.html';
  if (url === '/play') url = '/play.html';
  const file = path.normalize(path.join(base, url));
  if (!file.startsWith(base)) { res.writeHead(403); return res.end(); }
  if (file.endsWith('.mp4')) {
    // videos stream with range requests, so they can seek and play on iPhone
    return fs.stat(file, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(404); return res.end('Not found'); }
      const head = { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Cache-Control': 'public, max-age=86400', 'Access-Control-Allow-Origin': '*', 'Cross-Origin-Resource-Policy': 'cross-origin' };
      const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
      if (!m) { res.writeHead(200, { ...head, 'Content-Length': st.size }); return fs.createReadStream(file).pipe(res); }
      let start = m[1] === '' ? Math.max(0, st.size - +m[2]) : +m[1], end = m[1] !== '' && m[2] !== '' ? Math.min(+m[2], st.size - 1) : st.size - 1;
      if (start > end || start >= st.size) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
      res.writeHead(206, { ...head, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': end - start + 1 });
      fs.createReadStream(file, { start, end }).pipe(res);
    });
  }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    const cache = file.endsWith('.woff2') ? 'public, max-age=31536000, immutable' : /\.(webp|jpg)$/.test(file) ? 'public, max-age=86400' : 'no-cache';   // fonts never change
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': cache });
    res.end(data);
  });
});

function json(res, data, code = 200) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache', 'Access-Control-Allow-Origin': '*' });   // the City Drive website reads these too
  res.end(JSON.stringify(data));
}

// ---------------- connections ----------------
const wss = new WebSocketServer({ server, path: '/ws' });
wss.on('connection', (ws) => core.connect(ws));

server.listen(PORT, () => console.log(`PARTYVERSE running at http://localhost:${PORT}  (accounts: ${acct.enabled ? 'Appwrite enabled' : 'off, guest play only'})`));
