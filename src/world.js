// The island: heights, airports, roads, towns, forests and ring course.
// Pure data (no rendering, no DOM) so it can also run under Node for tests.

export const SIZE = 16384;          // metres per side
export const CELLS = 1024;          // height grid cells per side
export const STEP = SIZE / CELLS;   // 16 m
export const N = CELLS + 1;
export const HALF = SIZE / 2;

export function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// ---------- simplex noise ----------
const perm = new Uint8Array(512);
{
  const r = mulberry(20261);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
}
const GX = new Float32Array(16), GY = new Float32Array(16);
for (let i = 0; i < 16; i++) {
  GX[i] = Math.cos((i / 16) * Math.PI * 2);
  GY[i] = Math.sin((i / 16) * Math.PI * 2);
}
const F2 = 0.5 * (Math.sqrt(3) - 1), G2 = (3 - Math.sqrt(3)) / 6;

export function noise(x, y) {
  const s = (x + y) * F2;
  const i = Math.floor(x + s), j = Math.floor(y + s);
  const t = (i + j) * G2;
  const x0 = x - i + t, y0 = y - j + t;
  const i1 = x0 > y0 ? 1 : 0, j1 = 1 - i1;
  const x1 = x0 - i1 + G2, y1 = y0 - j1 + G2;
  const x2 = x0 - 1 + 2 * G2, y2 = y0 - 1 + 2 * G2;
  const ii = i & 255, jj = j & 255;
  let n = 0;
  let a = 0.5 - x0 * x0 - y0 * y0;
  if (a > 0) { const g = perm[ii + perm[jj]] & 15; a *= a; n += a * a * (GX[g] * x0 + GY[g] * y0); }
  a = 0.5 - x1 * x1 - y1 * y1;
  if (a > 0) { const g = perm[ii + i1 + perm[jj + j1]] & 15; a *= a; n += a * a * (GX[g] * x1 + GY[g] * y1); }
  a = 0.5 - x2 * x2 - y2 * y2;
  if (a > 0) { const g = perm[ii + 1 + perm[jj + 1]] & 15; a *= a; n += a * a * (GX[g] * x2 + GY[g] * y2); }
  return 99 * n;
}
export function fbm(x, y, oct) {
  let s = 0, a = 0.5, n = 0;
  for (let o = 0; o < oct; o++) { s += a * noise(x, y); n += a; x = x * 2.03 + 17.1; y = y * 2.03 - 9.7; a *= 0.5; }
  return s / n;
}
function ridged(x, y, oct) {
  let s = 0, a = 0.5, w = 1, n = 0;
  for (let o = 0; o < oct; o++) {
    let r = 1 - Math.abs(noise(x, y));
    r *= r * w;
    w = clamp(r * 1.6, 0, 1);
    s += r * a; n += a;
    x = x * 2.07 + 31.7; y = y * 2.07 + 11.3; a *= 0.5;
  }
  return s / n;
}

// ---------- places ----------
// heading: compass degrees of the "primary" runway direction (north = -z, east = +x)
export const AIRPORTS = [
  { id: 'main', name: 'שדה המפרץ', x: 1500, z: 3300, heading: 90, length: 1400, width: 32, elev: 16, margin: 620 },
  { id: 'hill', name: 'שדה ההר', x: -3050, z: 900, heading: 140, length: 900, width: 24, elev: 0, margin: 620 },
];
for (const a of AIRPORTS) {
  const h = (a.heading * Math.PI) / 180;
  a.dx = Math.sin(h); a.dz = -Math.cos(h);  // unit vector along the runway
}
export const CITY = { x: 4300, z: -300, r: 950 };
export const TOWNS = [
  { x: -700, z: 4300, r: 420 },
  { x: 2700, z: -3300, r: 380 },
  { x: -4700, z: 2100, r: 330 },
];

// position in runway coordinates: along (+ = primary heading), across (+ = right)
export function runwayLocal(a, x, z) {
  const rx = x - a.x, rz = z - a.z;
  return { along: rx * a.dx + rz * a.dz, across: -rx * a.dz + rz * a.dx };
}
export function runwayPoint(a, along, across) {
  return { x: a.x + a.dx * along - a.dz * across, z: a.z + a.dz * along + a.dx * across };
}

function rawHeight(x, z) {
  const wx = x + 420 * noise(x * 0.00023 + 5.2, z * 0.00023 - 1.3);
  const wz = z + 420 * noise(x * 0.00023 - 8.1, z * 0.00023 + 4.4);
  const r = Math.hypot(wx * 0.97, wz * 1.06) / 7300;
  const bay = (bx, bz, br) => Math.exp(-(((wx - bx) ** 2 + (wz - bz) ** 2) / (br * br)));
  const c = 0.93 - r + 0.13 * fbm(x / 3600 + 3, z / 3600 - 7, 3)   // > 0 is land
    - 0.55 * bay(6500, 500, 1500) - 0.62 * bay(4300, 5300, 1500);
  if (c < -0.12) return -45;
  let h = c > 0 ? 2.2 * smooth(0, 0.012, c) + 20 * smooth(0.01, 0.22, c) : c * 420;
  if (c > 0) {
    const hill = 0.5 + 0.5 * fbm(x / 1700 - 4, z / 1700 + 9, 4);
    const calm = smooth(1500, 3000, z) * 0.75;  // farmland in the south stays gentle
    h += smooth(0.02, 0.28, c) * hill * hill * 190 * (1 - calm);
    const md = Math.hypot((x + 1900) / 4300, (z + 2500) / 3300);
    const m = smooth(1.05, 0.15, md) * smooth(0.0, 0.2, c);
    if (m > 0) h += m * Math.pow(ridged(x / 3000 + 1.7, z / 3000 + 6.1, 6), 1.25) * 1500;
    h += fbm(x / 260, z / 260, 2) * (1.5 + h * 0.018) * smooth(0, 0.05, c);
    // a lake in the bowl between the mountains
    const ld = Math.hypot(wx + 2650, (wz + 2500) * 1.25) / 720 + 0.25 * noise(x / 420, z / 420);
    h = lerp(-14, h, smooth(0.45, 1.5, ld));
  }
  return h;
}

function flattenAirports(x, z, h) {
  for (const a of AIRPORTS) {
    const p = runwayLocal(a, x, z);
    const d = Math.hypot(
      Math.max(0, Math.abs(p.along) - a.length / 2 - 170),
      Math.max(0, Math.abs(p.across - 40) - 170),
    );
    if (d < a.margin) h = lerp(a.elev, h, smooth(0, a.margin, d));
    // keep the approach paths clear: cap terrain below a shallow surface off each end
    const off = Math.abs(p.along) - a.length / 2 - 150;
    if (off > 0 && off < 3200) {
      const side = Math.max(0, Math.abs(p.across) - 160 - off * 0.10);
      const cap = a.elev + off * 0.035 + side * 0.45;
      if (h > cap) h = cap + (h - cap) * smooth(0, 700, side);
    }
  }
  return h;
}

// ---------- roads (polylines); stored in a distance field ----------
const ROADS = [
  [[1450, 3620], [900, 3800], [200, 4050], [-700, 4300], [-1900, 3900], [-3200, 3000], [-4100, 2450], [-4700, 2100]],
  [[1450, 3620], [2300, 3650], [3100, 3000], [3500, 2000], [3800, 900], [4300, -300]],
  [[4300, -300], [4250, -1300], [3700, -2400], [2700, -3300]],
  [[-4700, 2100], [-4000, 1700], [-3350, 1080]],
  [[200, 4050], [400, 2900], [900, 1900], [2200, 1100], [3800, 900]],
];
function catmull(points, spacing) {
  const out = [];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)], p1 = points[i], p2 = points[i + 1], p3 = points[Math.min(points.length - 1, i + 2)];
    const n = Math.max(2, Math.round(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / spacing));
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      const f = (d) => 0.5 * (2 * p1[d] + (p2[d] - p0[d]) * t + (2 * p0[d] - 5 * p1[d] + 4 * p2[d] - p3[d]) * t2 + (3 * p1[d] - p0[d] - 3 * p2[d] + p3[d]) * t3);
      out.push(p1.map((_, d) => f(d)));
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

export class World {
  constructor() {
    this.height = new Float32Array(N * N);
    this.mask = new Uint8Array(N * N * 4);   // r: road distance, g: forest, b: urban, a: unused
    this.trees = [];       // per 1024 m chunk
    this.houses = [];
    this.towers = [];
    this.turbines = [];
    this.blockers = new Map();  // collision boxes, hashed on a 128 m grid
  }

  // Generator: yields progress 0..1 so the page can draw a progress bar.
  *build() {
    AIRPORTS[1].elev = Math.round(rawHeight(AIRPORTS[1].x, AIRPORTS[1].z));
    for (let j = 0; j < N; j++) {
      const z = j * STEP - HALF;
      for (let i = 0; i < N; i++) {
        const x = i * STEP - HALF;
        let h = rawHeight(x, z);
        if (h > -40) {
          h = flattenAirports(x, z, h);
          for (const t of [CITY, ...TOWNS]) {
            const d = Math.hypot(x - t.x, z - t.z);
            if (d < t.r * 1.7 && h > 0) h = lerp(Math.max(6, 6 + (h - 6) * 0.25), h, smooth(t.r * 0.8, t.r * 1.7, d));
          }
        }
        this.height[j * N + i] = h;
      }
      if (j % 32 === 0) yield (j / N) * 0.75;
    }
    this.#roads(); yield 0.8;
    this.#masks(); yield 0.88;
    this.#placeBuildings(); yield 0.92;
    this.#placeTrees(); yield 0.97;
    this.#placeRings(); yield 1;
  }

  buildSync() { for (const _ of this.build()); return this; }

  heightAt(x, z) {
    const fx = (x + HALF) / STEP, fz = (z + HALF) / STEP;
    if (fx < 0 || fz < 0 || fx >= CELLS || fz >= CELLS) return -45;
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    const k = j * N + i, H = this.height;
    // same triangle split as the rendered mesh, so wheels sit exactly on it
    return u + v < 1
      ? H[k] + (H[k + 1] - H[k]) * u + (H[k + N] - H[k]) * v
      : H[k + N + 1] + (H[k + N] - H[k + N + 1]) * (1 - u) + (H[k + 1] - H[k + N + 1]) * (1 - v);
  }
  groundAt(x, z) { return Math.max(0, this.heightAt(x, z)); }
  isWater(x, z) { return this.heightAt(x, z) < 0; }

  normalAt(x, z, out) {
    const e = 4;
    const dx = this.groundAt(x + e, z) - this.groundAt(x - e, z);
    const dz = this.groundAt(x, z + e) - this.groundAt(x, z - e);
    const l = Math.hypot(dx, 2 * e, dz);
    out[0] = -dx / l; out[1] = (2 * e) / l; out[2] = -dz / l;
    return out;
  }

  // Which runway (if any) is under this point
  runwayAt(x, z, slack = 0) {
    for (const a of AIRPORTS) {
      const p = runwayLocal(a, x, z);
      if (Math.abs(p.along) < a.length / 2 + slack && Math.abs(p.across) < a.width / 2 + slack) return { airport: a, ...p };
    }
    return null;
  }

  #roads() {
    this.roadPaths = ROADS.map((r) => catmull(r, 40));
    const R = 60, field = new Float32Array(N * N).fill(255);
    for (const path of this.roadPaths) {
      for (let s = 0; s < path.length - 1; s++) {
        const [ax, az] = path[s], [bx, bz] = path[s + 1];
        const i0 = Math.floor((Math.min(ax, bx) - R + HALF) / STEP), i1 = Math.ceil((Math.max(ax, bx) + R + HALF) / STEP);
        const j0 = Math.floor((Math.min(az, bz) - R + HALF) / STEP), j1 = Math.ceil((Math.max(az, bz) + R + HALF) / STEP);
        const ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez;
        for (let j = Math.max(0, j0); j <= Math.min(N - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(N - 1, i1); i++) {
          const px = i * STEP - HALF - ax, pz = j * STEP - HALF - az;
          const t = clamp((px * ex + pz * ez) / l2, 0, 1);
          const d = Math.hypot(px - ex * t, pz - ez * t), k = j * N + i;
          if (d < field[k]) field[k] = d;
        }
      }
    }
    for (let k = 0; k < N * N; k++) this.mask[k * 4] = Math.min(255, field[k] * 4);
  }

  #masks() {
    const H = this.height;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i, h = H[k], x = i * STEP - HALF, z = j * STEP - HALF;
      let urban = 0;
      for (const t of [CITY, ...TOWNS]) urban = Math.max(urban, smooth(t.r * 1.15, t.r * 0.8, Math.hypot(x - t.x, z - t.z) + 60 * noise(x / 300, z / 300)));
      let forest = 0;
      if (h > 4 && h < 760) {
        const slope = i && j && i < CELLS && j < CELLS ? Math.hypot(H[k + 1] - H[k - 1], H[k + N] - H[k - N]) / (2 * STEP) : 0;
        forest = smooth(-0.02, 0.22, fbm(x / 1500 + 40, z / 1500 - 21, 3) + smooth(60, 260, h) * 0.35 - 0.12)
          * smooth(1.0, 0.6, slope) * smooth(760, 560, h) * smooth(4, 9, h) * (1 - urban);
        for (const a of AIRPORTS) {
          const p = runwayLocal(a, x, z);
          if (Math.abs(p.along) < a.length / 2 + 700 && Math.abs(p.across - 40) < 260) forest = 0;
        }
      }
      this.mask[k * 4 + 1] = forest * 255;
      this.mask[k * 4 + 2] = urban * 255;
      this.mask[k * 4 + 3] = 255;
    }
  }
  maskAt(x, z, ch) {
    const i = clamp(Math.round((x + HALF) / STEP), 0, CELLS), j = clamp(Math.round((z + HALF) / STEP), 0, CELLS);
    return this.mask[(j * N + i) * 4 + ch];
  }

  #block(x, z, hw, hd, top) {
    const key = `${Math.floor(x / 128)},${Math.floor(z / 128)}`;
    if (!this.blockers.has(key)) this.blockers.set(key, []);
    this.blockers.get(key).push([x, z, hw, hd, top]);
  }
  hitsBuilding(x, y, z) {
    const cx = Math.floor(x / 128), cz = Math.floor(z / 128);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const list = this.blockers.get(`${cx + a},${cz + b}`);
      if (list) for (const q of list) if (y < q[4] && Math.abs(x - q[0]) < q[2] && Math.abs(z - q[1]) < q[3]) return true;
    }
    return false;
  }

  #placeBuildings() {
    const r = mulberry(77);
    // downtown: a street grid, tall in the middle
    for (let gx = -CITY.r; gx <= CITY.r; gx += 62) for (let gz = -CITY.r; gz <= CITY.r; gz += 62) {
      const x0 = CITY.x + gx, z0 = CITY.z + gz, d = Math.hypot(gx, gz) / CITY.r;
      if (d > 0.95 || r() < 0.1 + d * 0.22) continue;
      if (this.heightAt(x0, z0) < 3 || this.maskAt(x0, z0, 0) < 40) continue;
      const tall = Math.pow(1 - d, 2.1);
      const n = tall > 0.32 ? 1 : 2;
      for (let k = 0; k < n; k++) {
        const w = n === 1 ? 26 + r() * 14 : 16 + r() * 6, dd = n === 1 ? 26 + r() * 14 : 20 + r() * 16;
        const x = x0 + (n === 1 ? 0 : k * 25 - 12.5), z = z0;
        const h = 9 + r() * 9 + tall * (45 + r() * 115), y = this.groundAt(x, z) - 3;
        this.towers.push({ x, y, z, w, d: dd, h: h + 3, tint: r(), seed: r() });
        this.#block(x, z, w / 2 + 1, dd / 2 + 1, y + h + 3);
      }
    }
    const house = (x, z, rot) => {
      const h = this.heightAt(x, z);
      if (h < 3 || this.maskAt(x, z, 0) < 44) return;
      for (const a of AIRPORTS) { const p = runwayLocal(a, x, z); if (Math.abs(p.along) < a.length / 2 + 900 && Math.abs(p.across) < 330) return; }
      this.houses.push({ x, y: h - 0.4, z, rot, s: 0.85 + r() * 0.5, tint: r(), roof: r() });
    };
    for (const t of TOWNS) for (let q = 0; q < t.r * 0.62; q++) {
      const a = r() * 6.283, d = Math.pow(r(), 0.7) * t.r;
      const gx = Math.round((Math.cos(a) * d) / 27) * 27, gz = Math.round((Math.sin(a) * d) / 34) * 34;
      house(t.x + gx + r() * 5, t.z + gz + r() * 5, (Math.floor(r() * 4) * Math.PI) / 2);
    }
    // suburbs round the city, farmhouses in the fields
    for (let q = 0; q < 420; q++) { const a = r() * 6.283, d = CITY.r * (0.98 + r() * 0.45); house(CITY.x + Math.cos(a) * d, CITY.z + Math.sin(a) * d, r() * 6.28); }
    for (let q = 0; q < 150; q++) { const x = -3500 + r() * 8000, z = 1500 + r() * 3600; if (this.maskAt(x, z, 1) < 40) { const a = r() * 6.28; house(x, z, a); house(x + 24, z + 9, a + 1.57); } }
    // wind turbines along a ridge near the farmland
    for (let q = 0; q < 9; q++) { const x = -1700 + q * 330, z = 1750 + Math.sin(q * 1.3) * 160, h = this.heightAt(x, z); if (h > 4) { this.turbines.push({ x, y: h, z, phase: r() * 6.28 }); this.#block(x, z, 4, 4, h + 74); } }
    // de-duplicate houses that landed on the same plot
    const seen = new Set();
    this.houses = this.houses.filter((h) => { const k = `${Math.round(h.x / 14)},${Math.round(h.z / 14)}`; if (seen.has(k)) return false; seen.add(k); return true; });
  }

  #placeTrees() {
    const r = mulberry(4242), C = 16, S = SIZE / C;
    this.treeChunkSize = S;
    for (let cj = 0; cj < C; cj++) for (let ci = 0; ci < C; ci++) {
      const list = [], x0 = ci * S - HALF, z0 = cj * S - HALF;
      for (let q = 0; q < 1700; q++) {
        const x = x0 + r() * S, z = z0 + r() * S, s = r(), tint = r(), rot = r();
        const f = this.maskAt(x, z, 1) / 255;
        // dense in the forests, a few lone trees between the fields
        if (r() > f * 0.85 + 0.008) continue;
        const h = this.heightAt(x, z);
        if (h < 4 || h > 780 || this.maskAt(x, z, 0) < 40 || this.maskAt(x, z, 2) > 120) continue;
        const nearField = AIRPORTS.some((a) => { const p = runwayLocal(a, x, z); return Math.abs(p.along) < a.length / 2 + 900 && Math.abs(p.across - 40) < 240; });
        if (nearField) continue;
        list.push(x, h - 0.3, z, 0.9 + s * 0.85, rot * 6.283, tint, h > 190 + tint * 120 ? 1 : 0);
      }
      if (list.length) this.trees.push({ x0, z0, size: S, data: new Float32Array(list) });
    }
  }

  // Ring course: over the bay, round the city, up through the mountains and back
  #placeRings() {
    const pts = [
      [2900, 3300, 150], [3900, 2600, 130], [4700, 1500, 110], [5150, 200, 120], [4700, -1300, 140],
      [3500, -2300, 170], [2200, -2600, 180], [900, -2100, 190], [-300, -1300, 170], [-1500, -700, 160],
      [-2500, 200, 170], [-2700, 1500, 170], [-1500, 2500, 140], [-300, 3050, 100],
    ];
    const rings = pts.map(([x, z, agl]) => {
      let g = 0;
      for (let a = 0; a < 6.28; a += 0.6) g = Math.max(g, this.groundAt(x + Math.cos(a) * 60, z + Math.sin(a) * 60));
      return { x, y: g + agl, z };
    });
    // Raise rings until every leg clears the ridges, then limit the climb between
    // rings so a light plane can follow the course.
    for (let pass = 0; pass < 6; pass++) {
      for (let i = 1; i < rings.length; i++) {
        const a = rings[i - 1], b = rings[i];
        for (let k = 1; k < 30; k++) {
          const t = k / 30, lack = this.groundAt(lerp(a.x, b.x, t), lerp(a.z, b.z, t)) + 70 - lerp(a.y, b.y, t);
          if (lack > 0) { a.y += lack; b.y += lack; }
        }
      }
      for (let i = rings.length - 2; i >= 0; i--) {
        const a = rings[i], b = rings[i + 1], d = Math.hypot(b.x - a.x, b.z - a.z);
        a.y = Math.max(a.y, b.y - d * 0.09);
      }
      for (let i = 1; i < rings.length; i++) {
        const a = rings[i - 1], b = rings[i], d = Math.hypot(b.x - a.x, b.z - a.z);
        b.y = Math.max(b.y, a.y - d * 0.13);
      }
    }
    rings.forEach((p, i) => {
      const a = rings[Math.max(0, i - 1)], b = rings[Math.min(rings.length - 1, i + 1)];
      const l = Math.hypot(b.x - a.x, b.z - a.z);
      p.nx = (b.x - a.x) / l; p.nz = (b.z - a.z) / l;
    });
    this.rings = rings;
  }
}
