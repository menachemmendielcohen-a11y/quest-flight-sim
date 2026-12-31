// Small static server with no dependencies.
//   node server.mjs         http://localhost:8080 (this computer, or the headset over USB)
//   node server.mjs --lan   also https on port 8443 for headsets on the same Wi-Fi
import http from 'node:http'; import https from 'node:https'; import { readFile, stat } from 'node:fs/promises'; import { readFileSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib'; import path from 'node:path'; import os from 'node:os'; import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, 'app');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.LICENSE': 'text/plain' };
const cache = new Map();

async function handler(req, res) {
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end();
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
    const file = path.normalize(path.join(root, p));
    if (!file.startsWith(root + path.sep)) return res.writeHead(403).end();
    const st = await stat(file), key = file + st.mtimeMs;
    if (!cache.has(key)) { const raw = await readFile(file); cache.set(key, { raw, gz: gzipSync(raw) }); }
    const { raw, gz } = cache.get(key), zip = /\bgzip\b/.test(req.headers['accept-encoding'] || ''), body = zip ? gz : raw;
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Content-Length': body.length, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', ...(zip && { 'Content-Encoding': 'gzip' }) });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch { res.writeHead(404).end('not found'); }
}

const PORT = +(process.env.PORT || 8080);
http.createServer(handler).listen(PORT, '127.0.0.1', () => console.log(`\n  On this computer:   http://localhost:${PORT}`)).on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `  Port ${PORT} is already in use, so the simulator is probably already running there.` : e.message);
  if (!process.argv.includes('--lan')) process.exit(1);   // Wi-Fi mode has its own port and can carry on
});

if (process.argv.includes('--lan')) {
  const key = path.join(here, 'cert', 'key.pem'), cert = path.join(here, 'cert', 'cert.pem');
  if (!existsSync(key) || !existsSync(cert)) console.error('  Missing cert/key.pem and cert/cert.pem, so Wi-Fi mode is off.');
  else https.createServer({ key: readFileSync(key), cert: readFileSync(cert) }, handler).listen(8443, '0.0.0.0', () => {
    for (const [n, list] of Object.entries(os.networkInterfaces())) for (const a of list) if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254')) console.log(`  In the headset:     https://${a.address}:8443   (${n})`);
    console.log('\n  The first visit shows a certificate warning: choose Advanced, then Proceed.\n  Press Ctrl+C to stop.\n');
  }).on('error', (e) => console.error('  Wi-Fi mode failed:', e.message));
}
