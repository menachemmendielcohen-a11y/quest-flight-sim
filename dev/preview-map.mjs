// Renders a top-down PNG of the generated island: node dev/preview-map.mjs out.png
import { World, N, AIRPORTS, STEP, HALF } from '../app/src/world.js';
import { deflateSync } from 'node:zlib'; import { writeFileSync } from 'node:fs';
const t0 = performance.now(); const w = new World().buildSync(); console.log('build ms', Math.round(performance.now() - t0));
const px = Buffer.alloc(N * (N * 3 + 1)); let max = 0;
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const k = j * N + i, h = w.height[k], o = j * (N * 3 + 1) + 1 + i * 3; max = Math.max(max, h);
  const sh = 1 + ((h - (w.height[k + 1] ?? 0)) + (h - (w.height[k + N] ?? 0))) * -0.02;
  let c = h < 0 ? [30, 90 + h, 150 + h] : h < 4 ? [220, 205, 150] : h < 400 ? [90 + h * .15, 140 - h * .05, 70] : h < 850 ? [130, 120, 105] : [240, 240, 245];
  const f = w.mask[k * 4 + 1] / 255; if (h > 0) c = c.map((v) => v * (1 - f * .45)); if (w.mask[k * 4 + 2] > 128) c = [170, 160, 155]; if (w.mask[k * 4] < 32) c = [60, 60, 60];
  if (w.runwayAt(i * STEP - HALF, j * STEP - HALF, 12)) c = [255, 0, 0];
  for (let q = 0; q < 3; q++) px[o + q] = Math.max(0, Math.min(255, c[q] * (h < 0 ? 1 : Math.max(.4, Math.min(1.6, sh)))));
}
const dot = (x, z, c, r = 5) => { for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) { const i = Math.round((x + HALF) / STEP) + a, j = Math.round((z + HALF) / STEP) + b; if (i >= 0 && j >= 0 && i < N && j < N) c.forEach((v, q) => px[j * (N * 3 + 1) + 1 + i * 3 + q] = v); } };
w.rings.forEach(r => dot(r.x, r.z, [255, 140, 0])); w.turbines.forEach(r => dot(r.x, r.z, [255, 255, 255], 2));
const crcT = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]); let c = 0xffffffff; for (const v of b) c = crcT[(c ^ v) & 255] ^ (c >>> 8); const l = Buffer.alloc(4), e = Buffer.alloc(4); l.writeUInt32BE(d.length); e.writeUInt32BE((c ^ 0xffffffff) >>> 0); return Buffer.concat([l, b, e]); };
const ih = Buffer.alloc(13); ih.writeUInt32BE(N, 0); ih.writeUInt32BE(N, 4); ih[8] = 8; ih[9] = 2;
writeFileSync(process.argv[2], Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', deflateSync(px)), chunk('IEND', Buffer.alloc(0))]));
console.log({ max, trees: w.trees.reduce((s, c) => s + c.data.length / 7, 0), houses: w.houses.length, towers: w.towers.length, turbines: w.turbines.length, elev: AIRPORTS.map(a => a.elev) });
console.log('rings', w.rings.map(r => `${Math.round(r.y)}m agl${Math.round(r.y - w.groundAt(r.x, r.z))}`).join(' | '));
for (const a of AIRPORTS) for (const s of [-1, 1]) console.log(a.id, s, [0, 300, 600, 1000, 1500, 2000, 3000].map(d => { const q = s * (a.length / 2 + d); return Math.round(w.heightAt(a.x + a.dx * q, a.z + a.dz * q) - a.elev); }).join(' '));
