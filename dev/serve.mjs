// Dev only: serves the whole project on :8099, with /xr = the app plus Meta's Quest emulator (IWER).
import http from 'node:http'; import { readFile } from 'node:fs/promises'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), T = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript' };
http.createServer(async (q, r) => {
  try {
    const p = new URL(q.url, 'http://x').pathname;
    if (p === '/xr') {
      const html = await readFile(path.join(root, 'app/index.html'), 'utf8');
      const emu = `<base href="/app/"><script>/* keep frames running even when the test window is covered */ window.requestAnimationFrame = (f) => setTimeout(() => f(performance.now()), 13); window.cancelAnimationFrame = clearTimeout;</script><script src="/dev/lib/iwer/package/build/iwer.min.js"></script><script>window.xrDevice = new IWER.XRDevice(IWER.metaQuest3S ?? IWER.metaQuest3); xrDevice.installRuntime({ forceInstall: true }); xrDevice.stereoEnabled = false;</script>`;
      return r.writeHead(200, { 'Content-Type': T['.html'] }).end(html.replace('<head>', '<head>' + emu));
    }
    const f = path.normalize(path.join(root, p)); if (!f.startsWith(root)) return r.writeHead(403).end();
    const b = await readFile(f); r.writeHead(200, { 'Content-Type': T[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' }).end(b);
  } catch { r.writeHead(404).end(); }
}).listen(8099, '127.0.0.1', () => console.log('dev on http://localhost:8099/xr'));
