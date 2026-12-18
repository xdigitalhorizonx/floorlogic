// 127.0.0.1-only static server for the compositor page and its inputs.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listenInRange } from '../harness/ports.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const VIDEO = path.resolve(HERE, '..');
const SITE = path.resolve(VIDEO, '..', '..');           // this checkout (never another one)
const MOUNTS = {
  '/comp/': HERE,
  '/stills/': path.join(VIDEO, 'capture', 'stills'),
  '/capture/': path.join(VIDEO, 'capture'),
  '/fonts/': path.join(SITE, 'public', 'fonts'),
  '/brand/': path.join(SITE, 'public', 'brand'),
  '/gsap/': path.join(SITE, 'node_modules', 'gsap', 'dist'),
};
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

export function startCompServer(port = null) {
  const server = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    // the song fitted to the cut (audio/fit_music.py): the timeline sizes its end card from it
    if (p === '/out/music-fit.js') {
      const f = path.join(VIDEO, 'out', 'music-fit.json');
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end('window.__FIT = ' + (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : 'null') + ';');
    }
    if (p === '/capture/manifest.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end('window.__MANIFEST = ' + fs.readFileSync(path.join(VIDEO, 'capture', 'manifest.json'), 'utf8') + ';');
    }
    const m = Object.keys(MOUNTS).find((k) => p.startsWith(k));
    if (!m) { res.writeHead(404); return res.end(); }
    const f = path.join(MOUNTS[m], p.slice(m.length));
    if (!path.resolve(f).startsWith(path.resolve(MOUNTS[m])) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('nf ' + p); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(f).pipe(res);
  });
  return (port ? listenInRange(server, [port, port]) : listenInRange(server)).then((p) => ({ server, port: p }));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startCompServer(+(process.argv[2] || 0) || null).then(({ port }) => console.log(`comp on http://127.0.0.1:${port}/comp/index.html`));
}
