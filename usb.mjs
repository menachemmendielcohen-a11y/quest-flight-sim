// Starts the local server, then opens the simulator inside a headset connected by USB.
import { spawn, spawnSync } from 'node:child_process'; import { existsSync } from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.dirname(fileURLToPath(import.meta.url)), PORT = 8080;
const adb = [process.env.ADB, path.join(process.env.LOCALAPPDATA || '', 'Android/Sdk/platform-tools/adb.exe'), 'adb'].find((p) => p && (p === 'adb' || existsSync(p)));
const run = (...a) => spawnSync(adb, a, { encoding: 'utf8' });
const up = await fetch(`http://localhost:${PORT}/`).then((r) => r.ok, () => false);
if (!up) spawn(process.execPath, [path.join(root, 'server.mjs')], { stdio: 'inherit' });
if (run('version').error) { console.error('adb was not found. Install Android platform-tools, or use the Wi-Fi launcher.'); process.exit(1); }
console.log('\n  Waiting for the headset. Connect the USB cable, put the headset on, and approve "Allow USB debugging".');
let told = false;
const timer = setInterval(() => {
  const list = run('devices').stdout.split('\n').slice(1).map((l) => l.trim().split(/\s+/)).filter((l) => l[0]);
  if (list.some((l) => l[1] === 'unauthorized') && !told) { told = true; console.log('  Headset found. Approve the USB debugging question inside it.'); }
  const dev = list.find((l) => l[1] === 'device'); if (!dev) return; clearInterval(timer);
  const fwd = run('-s', dev[0], 'reverse', `tcp:${PORT}`, `tcp:${PORT}`); if (fwd.status) { console.error('  Port forwarding failed:', fwd.stderr.trim()); process.exit(1); }
  run('-s', dev[0], 'shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', `http://localhost:${PORT}/`, 'com.oculus.browser');
  console.log('  Opened in the headset browser. Keep the cable connected and this window open while flying.');
}, 1000);
