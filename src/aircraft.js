// The visible aircraft: airframe, moving surfaces, cockpit, instruments and pilot gloves.
import * as THREE from '../vendor/three.module.js';
import { N, STEP, SIZE, AIRPORTS, runwayPoint, clamp } from './world.js';
import { Geo, loft, xf } from './geo.js';
import { KT, FT, WHEEL_R } from './physics.js';

export const EYE = new THREE.Vector3(0, 0.81, 0.44);
const WHITE = 0xf4f3ee, TEAL = 0x0f5c6e, ORANGE = 0xf26a21, DARK = 0x2b3036, PANEL = 0x4a525b, TRIM = 0x3d444c, LEATHER = 0x8c5a34;

// ---------- airframe ----------
//            z     half-w  top   bottom centre
const BODY = [
  [-2.52, 0.24, 0.16, 0.22, 0.10], [-2.46, 0.33, 0.20, 0.31, 0.10], [-2.25, 0.40, 0.23, 0.38, 0.09], [-1.7, 0.46, 0.28, 0.47, 0.07], [-1.1, 0.49, 0.335, 0.52, 0.06],
  [-0.72, 0.505, 0.39, 0.54, 0.05], [-0.42, 0.515, 0.46, 0.55, 0.05], [0.0, 0.52, 0.47, 0.55, 0.05], [0.5, 0.51, 0.47, 0.54, 0.05], [1.0, 0.47, 0.50, 0.50, 0.06],
  [1.5, 0.40, 0.46, 0.43, 0.08], [2.2, 0.29, 0.36, 0.33, 0.12], [3.0, 0.18, 0.25, 0.22, 0.17], [3.7, 0.09, 0.15, 0.13, 0.21], [4.15, 0.03, 0.08, 0.07, 0.23],
];
const RN = 28, OPEN0 = 6, OPEN1 = 8;                         // cockpit is open between body rings 6 and 9
const ring = ([z, w, t, b, c], k = 1, dir = -1) => Array.from({ length: RN }, (_, i) => {
  const a = (dir * i * 2 * Math.PI) / RN, C = Math.cos(a), S = Math.sin(a), e = 0.77;
  return [Math.sign(C) * Math.abs(C) ** e * w * k, c + Math.sign(S) * Math.abs(S) ** e * (S > 0 ? t : b) * k, z];
});
const cockpitHole = (s, k) => s >= OPEN0 && s <= OPEN1 && k >= RN / 2 + 2 && k <= RN - 3;

const foil = (u, t) => 5 * t * (0.2969 * Math.sqrt(u) - 0.126 * u - 0.3516 * u * u + 0.2843 * u ** 3 - 0.1036 * u ** 4);
// Panel cross-section between chord fractions u0..u1; order: top back -> leading edge -> bottom back
function section(le, chord, t, u0, u1, n = 9) {
  const top = [], bot = [];
  for (let i = 0; i <= n; i++) { const q = i / n, u = u0 + (u1 - u0) * (u0 === 0 ? q * q : q), y = foil(u, t) * chord, z = le + u * chord; top.unshift([y * 1.12, z]); bot.push([-y * 0.88, z]); }
  return [...top, ...(u0 === 0 ? bot.slice(1) : bot)];
}
const paint = (x, y, z) => {
  const line = 0.10 + (z + 2.5) * 0.028;
  return y > line + 0.045 ? WHITE : y > line - 0.03 ? ORANGE : TEAL;
};

function buildAirframe() {
  const hull = new Geo(), parts = {};
  // finer rings so the painted stripe has a clean edge
  hull.add(loft(BODY.map((b) => ring(b)), { capStart: true, skip: cockpitHole }), null, paint);
  // wings: fixed part in front of a straight hinge line, flaps inboard, ailerons outboard
  const HZ = 0.84, wing = (x) => { const s = (Math.abs(x) - 0.45) / 3.6; return { le: -0.33 + 0.28 * s, te: 1.2 - 0.12 * s, y: -0.36 + (Math.abs(x) - 0.45) * 0.0875, t: 0.15 - 0.03 * s }; };
  const slab = (xs, u0hinge) => loft(xs.map((x) => { const w = wing(x), c = w.te - w.le, h = (HZ - w.le) / c; return section(w.le, c, w.t, u0hinge ? h : 0, u0hinge ? 1 : h, u0hinge ? 3 : 10).map(([y, z]) => [x, w.y + y, z]); }), { capStart: true, capEnd: true });
  const wcol = (x, y, z) => (Math.abs(x) > 3.55 ? ORANGE : Math.abs(x) > 3.35 ? WHITE : Math.abs(x) > 3.18 ? TEAL : WHITE);
  for (const s of [-1, 1]) {
    const span = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => s * (a + ((b - a) * i) / n)).sort((p, q) => p - q);
    hull.add(slab([...span(0.3, 3.15, 5), ...span(3.18, 3.35, 1), ...span(3.37, 3.55, 1), ...span(3.57, 4.05, 2)].sort((p, q) => p - q), false), null, wcol);
    hull.ball(0.5, s * 4.05, wing(4.05).y + 0.005, 0.36, ORANGE, 0.16, 0.13, 1.0, 14);          // rounded tip
    hull.add(slab(span(3.95, 4.05, 1), true), null, ORANGE);
    for (const [name, a, b] of [['flap', 0.52, 2.1], ['ail', 2.13, 3.93]]) {
      const g = slab(span(a, b, 3), true), y0 = wing(a).y + 0.02;
      g.translate(-s * a, -y0, -HZ);
      parts[name + (s > 0 ? 'R' : 'L')] = { geo: new Geo().add(g, null, (x) => (name === 'ail' ? (Math.abs(x) > 1.4 ? ORANGE : WHITE) : 0xe6e5df)).geometry(), at: [s * a, y0, HZ], rz: s * 0 };
    }
    hull.box(0.02, 0.012, 0.3, s * 2.12, wing(2.12).y - 0.07, 0.95, DARK);
  }
  // tailplane and fin
  const tail = (xs, back) => loft(xs.map((x) => { const q = Math.abs(x) / 1.4, le = 3.32 + 0.22 * q, te = 4.12 - 0.02 * q, c = te - le, h = (3.82 - le) / c; return section(le, c, 0.10, back ? h : 0, back ? 1 : h, back ? 3 : 7).map(([y, z]) => [x, 0.24 + y, z]); }), { capStart: true, capEnd: true });
  hull.add(tail([-1.4, -0.7, 0, 0.7, 1.4], false), null, (x) => (Math.abs(x) > 1.1 ? ORANGE : WHITE));
  const el = tail([-1.4, -0.7, -0.05, 0.05, 0.7, 1.4], true); el.translate(0, -0.24, -3.82);
  parts.elev = { geo: new Geo().add(el, null, (x) => (Math.abs(x) > 1.1 ? ORANGE : WHITE)).geometry(), at: [0, 0.24, 3.82] };
  const fin = (ys, back) => loft(ys.map((y) => { const q = (y - 0.25) / 1.2, le = 3.05 + 0.62 * q, te = 4.22, c = te - le, h = (3.86 - le) / c; return section(le, c, 0.10, back ? h : 0, back ? 1 : h, back ? 3 : 7).map(([t, z]) => [-t, y, z]); }), { capStart: true, capEnd: true });
  const fcol = (x, y) => (y > 1.0 ? ORANGE : y > 0.7 ? WHITE : TEAL);
  hull.add(fin([0.25, 0.68, 0.72, 0.98, 1.02, 1.45], false), null, fcol);
  const ru = fin([0.3, 0.68, 0.72, 0.98, 1.02, 1.45], true); ru.translate(0, 0, -3.86);
  parts.rudder = { geo: new Geo().add(ru, null, fcol).geometry(), at: [0, 0, 3.86] };
  // undercarriage with streamlined wheel covers
  const leg = (x, y, z, tx, ty, tz) => { hull.rod([x, y, z], [tx, ty, tz], 0.035, 0xd8d8d4); hull.ball(0.2, tx, ty + 0.05, tz + 0.05, WHITE, 0.62, 0.8, 1.75, 14); hull.add(new THREE.TorusGeometry(WHEEL_R - 0.055, 0.055, 8, 18), xf(tx, ty, tz, 0, Math.PI / 2), 0x17181a); };
  leg(0.42, -0.42, 0.3, 1.1, -1.2 + WHEEL_R, 0.36); leg(-0.42, -0.42, 0.3, -1.1, -1.2 + WHEEL_R, 0.36); leg(0, -0.4, -1.5, 0, -1.18 + WHEEL_R, -1.5);
  // cowling details
  for (const s of [-1, 1]) { hull.ball(0.1, s * 0.2, 0.14, -2.5, 0x101214, 1.1, 0.7, 0.35); hull.rod([s * 0.24, -0.42, -1.5], [s * 0.26, -0.52, -1.15], 0.032, 0x6b6257); }
  hull.box(0.3, 0.1, 0.1, 0, -0.22, -2.45, 0x101214); hull.rod([0, 0.5, 1.7], [0, 0.95, 1.95], 0.008, 0x222222);
  return { hull, parts };
}

function buildCanopy() {
  const arc = (z, h, w = 0.475, y0 = 0.31) => Array.from({ length: 25 }, (_, i) => { const a = (i / 24) * Math.PI; return [Math.cos(a) * w, y0 + Math.sin(a) ** 0.8 * (h - y0), z]; });
  const glass = loft([arc(1.5, 0.56, 0.36, 0.45), arc(0.98, 0.98), arc(0.4, 1.13), arc(-0.12, 1.09), arc(-0.45, 0.80, 0.48), arc(-0.72, 0.455, 0.42, 0.38)], { closed: false });
  const frame = new Geo(), tube = (pts, r, c) => { for (let i = 0; i < pts.length - 1; i++) { frame.rod(pts[i], pts[i + 1], r, c, 8); frame.ball(r, ...pts[i], c, 1, 1, 1, 8); } };
  tube(arc(-0.12, 1.09), 0.0095, TRIM); tube(arc(0.98, 0.98), 0.014, TRIM);
  for (const s of [-1, 1]) tube([[s * 0.42, 0.40, -0.70], [s * 0.475, 0.325, -0.42], [s * 0.482, 0.315, 0.0], [s * 0.475, 0.315, 0.5], [s * 0.44, 0.33, 0.98]], 0.014, TRIM);
  return { glass, frame };
}

// ---------- instruments ----------
const TILE = 341.33, DEG = Math.PI / 180;
const FONT = '"Segoe UI", "Noto Sans Hebrew", Arial, sans-serif';
function drawDials() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1024; const g = cv.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, 1024, 1024);
  const tile = (i, fn) => { g.save(); g.translate(((i % 3) + 0.5) * TILE, (Math.floor(i / 3) + 0.5) * TILE); const R = 160; g.beginPath(); g.arc(0, 0, R + 8, 0, 7); g.fillStyle = '#0c0e10'; g.fill(); g.textAlign = 'center'; g.textBaseline = 'middle'; fn(R); g.restore(); };
  const tick = (a, r0, r1, w, c = '#fff') => { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(Math.sin(a) * r0, -Math.cos(a) * r0); g.lineTo(Math.sin(a) * r1, -Math.cos(a) * r1); g.stroke(); };
  const arc = (a0, a1, r, w, c) => { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.arc(0, 0, r, a0 - Math.PI / 2, a1 - Math.PI / 2); g.stroke(); };
  const txt = (s, x, y, size, c = '#fff', w = 700) => { g.fillStyle = c; g.font = `${w} ${size}px ${FONT}`; g.fillText(s, x, y); };
  const at = (s, a, r, size) => txt(s, Math.sin(a) * r, -Math.cos(a) * r, size);
  tile(0, (R) => {                                 // airspeed, knots
    const f = (v) => v * 1.7 * DEG; arc(f(48), f(90), R - 6, 9, '#fff'); arc(f(54), f(130), R - 16, 9, '#25c254'); arc(f(130), f(165), R - 16, 9, '#ffd21f'); tick(f(165), R - 26, R, 8, '#ff3b30');
    for (let v = 0; v <= 200; v += 10) tick(f(v), R - (v % 20 ? 30 : 42), R - 22, v % 20 ? 3 : 5);
    for (let v = 40; v <= 200; v += 40) at(v, f(v), R - 66, 40); at('0', 0, R - 62, 34); txt('מהירות', 0, 44, 33, '#9fd8ff', 700); txt('קשר', 0, 72, 20, '#8a949c', 600);
  });
  tile(2, (R) => {                                 // altitude, feet
    for (let v = 0; v < 50; v++) tick(v * 7.2 * DEG, R - (v % 5 ? 16 : 30), R - 2, v % 5 ? 3 : 5); for (let v = 0; v < 10; v++) at(v, v * 36 * DEG, R - 52, 42);
    txt('גובה', 0, 40, 33, '#9fd8ff', 700); txt('×100 רגל', 0, 66, 19, '#8a949c', 600);
  });
  tile(3, (R) => {                                 // turn coordinator
    for (const s of [-1, 1]) { tick(s * 90 * DEG, R - 26, R - 2, 7); tick(s * 110 * DEG, R - 26, R - 2, 7); } txt('L', -R + 36, 74, 28); txt('R', R - 36, 74, 28); txt('פנייה', 0, -88, 33, '#9fd8ff', 700);
    g.fillStyle = '#1c2024'; g.strokeStyle = '#555'; g.lineWidth = 2; g.beginPath(); g.roundRect(-82, 84, 164, 38, 19); g.fill(); g.stroke(); g.strokeStyle = '#fff'; g.lineWidth = 3; for (const x of [-21, 21]) { g.beginPath(); g.moveTo(x, 84); g.lineTo(x, 122); g.stroke(); }
  });
  tile(4, (R) => {                                 // heading card (rotates)
    for (let v = 0; v < 72; v++) tick(v * 5 * DEG, R - (v % 2 ? 18 : 30), R - 6, v % 2 ? 2.5 : 4.5); for (let v = 0; v < 12; v++) { g.save(); g.rotate(v * 30 * DEG); txt(['N', '3', '6', 'E', '12', '15', 'S', '21', '24', 'W', '30', '33'][v], 0, -R + 54, v % 3 ? 34 : 44, v % 3 ? '#fff' : '#ffb02e'); g.restore(); }
  });
  tile(5, (R) => {                                 // vertical speed
    const f = (v) => (-90 + v * 0.085) * DEG; for (let v = -2000; v <= 2000; v += 100) tick(f(v), R - (v % 500 ? 16 : 32), R - 3, v % 500 ? 3 : 5);
    for (const v of [0, 500, 1000, 1500, -500, -1000, -1500]) at(Math.abs(v) / 100, f(v), R - 56, 36); at('20', 80 * DEG + 0.17, R - 58, 34); txt('טיפוס', 22, -26, 33, '#9fd8ff', 700); txt('×100 רגל/דק׳', 24, 32, 17, '#8a949c', 600);
  });
  tile(6, (R) => {                                 // engine rpm
    const f = (v) => (-125 + v / 12) * DEG; arc(f(1900), f(2600), R - 8, 10, '#25c254'); tick(f(2750), R - 26, R, 8, '#ff3b30'); for (let v = 0; v <= 3000; v += 100) tick(f(v), R - (v % 500 ? 24 : 36), R - 14, v % 500 ? 3 : 5);
    for (let v = 0; v <= 3000; v += 500) at(v / 100, f(v), R - 60, 36); txt('סל״ד', 0, 62, 33, '#9fd8ff', 700); txt('×100', 0, 90, 19, '#8a949c', 600);
  });
  tile(7, (R) => {                                 // g meter
    const f = (v) => (-90 + (v - 1) * 30) * DEG; arc(f(-3), f(6), R - 8, 8, '#25c254'); arc(f(6), f(7.6), R - 8, 8, '#ff3b30'); for (let v = -3; v <= 7; v++) { tick(f(v), R - 34, R - 14, 5); at(v, f(v), R - 58, 34); } txt('עומס G', 0, 60, 33, '#9fd8ff', 700);
  });
  g.fillStyle = '#fff'; g.fillRect(2 * TILE + 8, 2 * TILE + 8, 60, 60);                                       // solid patches for needles
  g.fillStyle = '#ff9d1e'; g.fillRect(2 * TILE + 88, 2 * TILE + 8, 60, 60); g.fillStyle = '#0c0e10'; g.fillRect(2 * TILE + 168, 2 * TILE + 8, 60, 60);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

const DR = 0.052;                                   // dial radius, metres
const DIALS = { asi: [-0.118, 0.066, 0], ai: [0, 0.066, 1], alt: [0.118, 0.066, 2], turn: [-0.118, -0.054, 3], hdg: [0, -0.054, 4], vsi: [0.118, -0.054, 5], rpm: [-0.252, 0.066, 6], g: [-0.252, -0.054, 7] };
const OUTC = 'gl_FragColor.rgb *= uB;\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';

class Instruments {
  constructor(world) {
    this.group = new THREE.Group(); this.bright = { value: 1 };
    const tex = { value: drawDials() }, V = { p: [], uv: [], c: [], k: [], i: [] };
    const quad = (corners, uvs, centre, key) => { const b = V.p.length / 3; corners.forEach(([x, y, z = 0], q) => { V.p.push(x, y, z); V.uv.push(...uvs[q]); V.c.push(centre[0], centre[1]); V.k.push(key); }); for (let q = 1; q < corners.length - 1; q++) V.i.push(b, b + q, b + q + 1); };
    const tileUv = (i, x, y) => [((i % 3) + 0.5 + x * 0.485) / 3, 1 - (Math.floor(i / 3) + 0.5 - y * 0.485) / 3];
    const patch = (n) => [(2 * TILE + 38 + n * 80) / 1024, 1 - (2 * TILE + 38) / 1024];
    const disc = (centre, i, key, z, r = DR) => { const c = [], u = []; for (let q = 0; q < 28; q++) { const a = (q / 28) * 2 * Math.PI; c.push([Math.cos(a) * r, Math.sin(a) * r, z]); u.push(tileUv(i, Math.cos(a), Math.sin(a))); } quad(c, u, centre, key); };
    for (const [k, [x, y, i]] of Object.entries(DIALS)) if (k !== 'ai') disc([x, y], i, k === 'hdg' ? 4 : 0, 0.001);
    const needle = (d, key, len, w, tail, z, n = 0) => { const u = patch(n); quad([[-w, -tail, z], [w, -tail, z], [w * 0.8, len * 0.8, z], [0, len, z], [-w * 0.8, len * 0.8, z]], [u, u, u, u, u], DIALS[d], key); hub(d, z + 0.0004); };
    const hub = (d, z) => { const c = [], u = []; for (let q = 0; q < 12; q++) { const a = (q / 12) * 2 * Math.PI; c.push([Math.cos(a) * 0.0065, Math.sin(a) * 0.0065, z]); u.push(patch(2)); } quad(c, u, DIALS[d], 0); };
    needle('asi', 1, 0.043, 0.0021, 0.012, 0.004); needle('alt', 3, 0.027, 0.0038, 0.008, 0.003); needle('alt', 2, 0.044, 0.0020, 0.012, 0.005);
    needle('vsi', 5, 0.043, 0.0020, 0.012, 0.004); needle('rpm', 6, 0.042, 0.0021, 0.012, 0.004); needle('g', 7, 0.042, 0.0021, 0.012, 0.004);
    const bar = (d, key, x0, x1, y0, y1, z, n) => { const u = patch(n); quad([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], [u, u, u, u], DIALS[d], key); };
    bar('turn', 8, -0.036, 0.036, -0.0016, 0.0016, 0.004, 0); bar('turn', 8, -0.006, 0.006, -0.006, 0.006, 0.0042, 0); bar('turn', 8, -0.001, 0.001, 0, 0.013, 0.004, 0);
    { const c = [], u = []; for (let q = 0; q < 14; q++) { const a = (q / 14) * 2 * Math.PI; c.push([Math.cos(a) * 0.0052, -0.0325 + Math.sin(a) * 0.0052, 0.004]); u.push(patch(0)); } quad(c, u, DIALS.turn, 9); }
    bar('hdg', 0, -0.0012, 0.0012, -0.028, 0.032, 0.004, 1); bar('hdg', 0, -0.017, 0.017, -0.001, 0.0025, 0.004, 1); bar('hdg', 0, -0.007, 0.007, -0.023, -0.0205, 0.004, 1);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(V.p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(V.uv, 2)); g.setAttribute('aC', new THREE.Float32BufferAttribute(V.c, 2)); g.setAttribute('aK', new THREE.Float32BufferAttribute(V.k, 1)); g.setIndex(V.i);
    this.angles = { value: new Float32Array(10) };
    const dials = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { uTex: tex, uA: this.angles, uB: this.bright },
      vertexShader: `attribute vec2 aC; attribute float aK; uniform float uA[10]; varying vec2 vUv; void main() { vUv = uv; vec3 p = position; int k = int(aK + 0.5); float a = uA[k]; if (k == 9) p.x += a; else { float c = cos(a), s = sin(a); p.xy = vec2(p.x * c + p.y * s, -p.x * s + p.y * c); } p.xy += aC; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
      fragmentShader: `uniform sampler2D uTex; uniform float uB; varying vec2 vUv; void main() { gl_FragColor = vec4(texture2D(uTex, vUv).rgb, 1.0); ${OUTC} }` }));
    dials.frustumCulled = false;
    // artificial horizon
    this.att = { value: new THREE.Vector2() };
    const ai = new THREE.Mesh(new THREE.CircleGeometry(DR, 32), new THREE.ShaderMaterial({ uniforms: { uAtt: this.att, uB: this.bright }, vertexShader: 'varying vec2 vP; void main() { vP = position.xy / ' + DR + '; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */`uniform vec2 uAtt; uniform float uB; varying vec2 vP;
        float box(vec2 p, vec2 b) { vec2 d = abs(p) - b; return max(d.x, d.y); }
        void main() {
          float c = cos(uAtt.y), s = sin(uAtt.y); vec2 p = vec2(vP.x * c - vP.y * s, vP.x * s + vP.y * c); float r = length(vP), w = fwidth(vP.x) * 1.2;
          float y = p.y + uAtt.x * 1.35; vec3 col = mix(vec3(0.20, 0.095, 0.035), vec3(0.03, 0.22, 0.62), smoothstep(-w, w, y));
          col = mix(col, vec3(1.0), smoothstep(0.022 + w, 0.022, abs(y)));
          float deg = y / 1.35 * 57.2958, m = round(deg / 10.0); if (m != 0.0 && abs(m) < 9.0) { float half_ = mod(m, 2.0) == 0.0 ? 0.34 : 0.2; col = mix(col, vec3(1.0), smoothstep(w, 0.0, box(vec2(p.x, (deg - m * 10.0) / 57.2958 * 1.35), vec2(half_, 0.012)))); }
          if (r > 0.80) { col = vec3(0.045, 0.05, 0.055); float a = atan(p.x, p.y); for (int i = -3; i <= 3; i++) { float t = float(i) * 0.5236; if (abs(i) == 3) t = float(sign(i)) * 1.5708 ; vec2 q = vec2(p.x * cos(t) - p.y * sin(t), p.x * sin(t) + p.y * cos(t)); if (q.y > 0.0) col = mix(col, vec3(1.0), smoothstep(w, 0.0, box(q - vec2(0.0, 0.89), vec2(0.018, 0.08)))); } }
          float tri = max(abs(vP.x) * 1.7 + (vP.y - 0.79), 0.62 - vP.y); col = mix(col, vec3(1.0, 0.45, 0.02), smoothstep(w, 0.0, tri));
          float wing = min(box(vec2(abs(vP.x) - 0.40, vP.y), vec2(0.17, 0.030)), length(vP) - 0.045); col = mix(col, vec3(1.0, 0.45, 0.02), smoothstep(w, 0.0, wing));
          gl_FragColor = vec4(col, 1.0); ${OUTC} }` }));
    ai.position.set(DIALS.ai[0], DIALS.ai[1], 0.001);
    // moving map
    this.map = { uMap: { value: this.#mapTexture(world) }, uPos: { value: new THREE.Vector2() }, uHdg: { value: 0 }, uTarget: { value: new THREE.Vector3() }, uB: this.bright };
    const map = new THREE.Mesh(new THREE.PlaneGeometry(0.19, 0.166), new THREE.ShaderMaterial({ uniforms: this.map, vertexShader: 'varying vec2 vP; void main() { vP = position.xy / 0.095; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */`uniform sampler2D uMap; uniform vec2 uPos; uniform float uHdg, uB; uniform vec3 uTarget; varying vec2 vP;
        void main() {
          const float R = 3000.0; vec2 q = vP + vec2(0.0, 0.25); float c = cos(uHdg), s = sin(uHdg); vec2 d = vec2(q.x * c + q.y * s, q.x * s - q.y * c) * R, w = uPos + d;
          vec2 uv = w / ${SIZE}.0 + 0.5; vec3 col = (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) ? vec3(0.015, 0.06, 0.16) : texture2D(uMap, uv).rgb;
          float r = length(q), e = fwidth(r); col += vec3(0.25) * smoothstep(e * 1.5, 0.0, abs(r - 0.6));
          if (uTarget.z > 0.0) { vec2 t = uTarget.xy - uPos; float l = length(t); t *= min(1.0, R * 0.68 / l); float k = length(d - t) / R; vec3 mc = vec3(1.0, 0.33, 0.0); col = mix(col, mc, smoothstep(0.075, 0.06, k) * smoothstep(0.030, 0.042, k)); vec2 n = normalize(t); float al = dot(d, n), ac = abs(d.x * n.y - d.y * n.x); if (al > 0.0 && al < length(t) - R * 0.07) col = mix(col, mc, 0.8 * smoothstep(R * 0.014, R * 0.008, ac)); }
          float a = max(abs(q.x) * 2.1 + q.y * 0.9 - 0.055, -q.y * 1.0 - 0.045 + abs(q.x) * -0.6); col = mix(col, vec3(1.0), smoothstep(0.012, 0.0, a - 0.008));
          gl_FragColor = vec4(col, 1.0); ${OUTC} }` }));
    map.position.set(0.285, 0.036, 0.002);
    // digital readout
    this.cv = document.createElement('canvas'); this.cv.width = 512; this.cv.height = 184; this.ctx = this.cv.getContext('2d');
    this.txt = new THREE.CanvasTexture(this.cv); this.txt.colorSpace = THREE.SRGBColorSpace; this.txt.anisotropy = 4;
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(0.19, 0.0683), new THREE.ShaderMaterial({ uniforms: { uT: { value: this.txt }, uB: this.bright }, vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: `uniform sampler2D uT; uniform float uB; varying vec2 vUv; void main() { gl_FragColor = vec4(texture2D(uT, vUv).rgb, 1.0); ${OUTC} }` }));
    strip.position.set(0.285, -0.084, 0.002);
    this.group.add(dials, ai, map, strip); this.last = ''; this.next = 0; this.turn = 0; this.gs = 1;
  }
  #mapTexture(world) {
    const S = 512, d = new Uint8Array(S * S * 4), H = world.height, M = world.mask;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const k = y * 2 * N + x * 2, h = H[k], o = (y * S + x) * 4; let c;
      if (h < 0) c = [18, 74 + Math.max(-40, h), 128 + Math.max(-60, h * 1.5)];
      else { const sh = clamp(1 + (H[k] - H[k + 2 * N + 2]) * -0.012, 0.55, 1.4), t = clamp(h / 900, 0, 1); c = [70 + t * 130, 116 + t * 40, 62 + t * 70].map((v) => v * sh * (1 - M[k * 4 + 1] / 700)); if (M[k * 4 + 2] > 128) c = [170, 160, 150]; if (M[k * 4] < 50) c = [205, 190, 120]; }
      d.set([...c, 255], o);
    }
    for (const a of AIRPORTS) for (let s = -a.length / 2 - 60; s <= a.length / 2 + 60; s += 8) for (let w = -50; w <= 50; w += 10) { const q = runwayPoint(a, s, w), i = (Math.floor((q.z / SIZE + 0.5) * S) * S + Math.floor((q.x / SIZE + 0.5) * S)) * 4; d.set(Math.abs(w) < 30 ? [255, 255, 255, 255] : [20, 20, 20, 255], i); }
    const t = new THREE.DataTexture(d, S, S); t.colorSpace = THREE.SRGBColorSpace; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
  }
  update(ac, dt, target, info) {
    const A = this.angles.value, kt = ac.ias * KT, ft = ac.pos.y * FT, k = Math.min(1, dt * 6);
    A[1] = clamp(kt, 0, 208) * 1.7 * DEG; A[2] = ((ft % 1000) / 1000) * 2 * Math.PI; A[3] = ((ft % 10000) / 10000) * 2 * Math.PI; A[4] = -ac.heading * DEG;
    A[5] += ((-90 + clamp(ac.vs * FT * 60, -2050, 2050) * 0.085) * DEG - A[5]) * k; A[6] = (-125 + ac.rpm / 12) * DEG;
    this.gs += (ac.g - this.gs) * k; A[7] = (-90 + (clamp(this.gs, -3.4, 7.5) - 1) * 30) * DEG;
    this.turn += (-ac.omega.y - this.turn) * k; A[8] = clamp(this.turn / 0.0524, -2, 2) * 20 * DEG; A[9] += (clamp(-ac.beta * 0.10, -0.021, 0.021) - A[9]) * k;
    this.att.value.set(ac.pitch, ac.bank);
    this.map.uPos.value.set(ac.pos.x, ac.pos.z); this.map.uHdg.value = ac.heading * DEG;
    target ? this.map.uTarget.value.set(target.x, target.z, 1) : this.map.uTarget.value.setZ(0);
    if ((this.next -= dt) < 0) {
      this.next = 0.25;
      const s = [Math.round(kt), Math.round(ft / 10) * 10, Math.round(ac.power * 100), ['0', '½', 'מלא'][Math.round(ac.input.flaps * 2)], info || ''].join('|');
      if (s !== this.last) { this.last = s; this.#strip(...s.split('|')); }
    }
  }
  #strip(kt, ft, pw, fl, info) {
    const g = this.ctx; g.fillStyle = '#05080a'; g.fillRect(0, 0, 512, 184); g.textAlign = 'center'; g.textBaseline = 'middle';
    const cell = (x, label, v, c = '#fff') => { g.font = `600 24px ${FONT}`; g.fillStyle = '#7fb8d8'; g.fillText(label, x, 20); g.font = `700 52px ${FONT}`; g.fillStyle = c; g.fillText(v, x, 68); };
    cell(446, 'מהירות', kt); cell(316, 'גובה', ft); cell(180, 'גז', pw + '%', pw > 90 ? '#7dffa0' : '#fff'); cell(66, 'מדפים', fl, fl === '0' ? '#fff' : '#ffd24a');
    g.fillStyle = '#12303f'; g.fillRect(0, 106, 512, 78); g.font = `700 36px ${FONT}`; g.fillStyle = '#ffb35c'; g.direction = 'rtl'; g.fillText(info, 256, 147); g.direction = 'ltr'; this.txt.needsUpdate = true;
  }
}

// ---------- cockpit ----------
function buildCockpit() {
  const c = new Geo();
  const inner = BODY.slice(4, 11).map((b) => ring(b, 0.955, 1));
  c.add(loft(inner, { skip: (s, k) => s >= 2 && s <= 4 && k >= 2 && k <= RN / 2 - 3 }), null, (x, y) => (y > 0.2 ? 0x4b535b : y > -0.05 ? 0x59626a : 0x353b41));
  for (const z of [-0.15, 0.2, 0.55]) for (const s of [-1, 1]) c.box(0.02, 0.36, 0.03, s * 0.478, 0.1, z, 0x3f464d);
  c.box(0.92, 0.02, 2.2, 0, -0.40, 0.1, 0x23272b);                                       // floor
  for (let k = 0; k < 7; k++) c.box(0.5, 0.006, 0.02, 0, -0.386, -0.55 + k * 0.12, 0x474e55);
  for (const s of [-1, 1]) { c.box(0.12, 0.30, 1.0, s * 0.42, -0.02, 0.12, 0x31373d); c.box(0.125, 0.012, 1.0, s * 0.42, 0.135, 0.12, 0x1d2125); c.box(0.10, 0.05, 0.34, s * 0.43, 0.16, 0.58, LEATHER); }
  // seat
  c.box(0.46, 0.12, 0.46, 0, -0.22, 0.52, LEATHER, 0.08); c.box(0.46, 0.80, 0.1, 0, 0.18, 0.84, LEATHER, 0.16); c.box(0.26, 0.17, 0.09, 0, 0.70, 0.95, 0x6d4528, 0.12);
  for (const s of [-1, 1]) { c.box(0.06, 0.13, 0.48, s * 0.235, -0.21, 0.52, 0x6d4528, 0.08); c.box(0.045, 0.55, 0.012, s * 0.11, 0.24, 0.775, 0x1a1c1e, 0.16); }
  // rudder pedals
  for (const s of [-1, 1]) { c.box(0.1, 0.15, 0.02, s * 0.13, -0.26, -0.72, 0x9aa2a8, -0.4); c.rod([s * 0.13, -0.36, -0.68], [s * 0.13, -0.3, -0.72], 0.012, 0x555b60); }
  // glare shield over the panel, wrapped in dark leather
  const lip = (z, y, w) => Array.from({ length: 13 }, (_, i) => { const a = (i / 12) * Math.PI; return [Math.cos(a) * w, y - 0.12 + Math.sin(a) ** 0.6 * 0.12, z]; });
  c.add(loft([lip(-0.262, 0.522, 0.468), lip(-0.30, 0.533, 0.476), lip(-0.45, 0.515, 0.492), lip(-0.78, 0.445, 0.49)], { closed: false }), null, 0x15181b);
  c.add(loft([lip(-0.30, 0.505, 0.45), lip(-0.262, 0.522, 0.468)], { closed: false }), null, 0x3a3f45);
  // quadrant for the throttle
  c.box(0.075, 0.07, 0.24, -0.40, 0.165, 0.02, 0x1b1e21); c.box(0.012, 0.004, 0.2, -0.385, 0.202, 0.02, 0x6a7178);
  for (const [i, col] of [[0, 0xd33a2c], [1, 0x2f6fd0]].entries()) c.rod([-0.425, 0.19, 0.0 + i * 0.05], [-0.425, 0.265, -0.02 + i * 0.05], 0.004, 0x888888) && c.ball(0.013, -0.425, 0.272, -0.022 + i * 0.05, col[1]);
  // right side: switches and radio-like boxes
  for (let k = 0; k < 6; k++) { c.box(0.018, 0.008, 0.026, 0.40, 0.145, -0.24 + k * 0.05, 0x0f1113); c.rod([0.40, 0.147, -0.24 + k * 0.05], [0.40, 0.172, -0.247 + k * 0.05 + (k % 3) * 0.004], 0.0035, 0xcfd4d8, 6); }
  c.cyl(0.018, 0.02, 0.02, 0.41, 0.152, 0.12, 0xd9d9d6); c.cyl(0.018, 0.02, 0.02, 0.41, 0.152, 0.18, 0xd9d9d6);
  return c;
}
function buildPanel() {
  const p = new Geo(), sh = new THREE.Shape();
  sh.moveTo(-0.455, -0.17); sh.lineTo(0.455, -0.17); sh.lineTo(0.462, 0.08); sh.quadraticCurveTo(0.42, 0.185, 0.22, 0.192); sh.lineTo(-0.22, 0.192); sh.quadraticCurveTo(-0.42, 0.185, -0.462, 0.08); sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.02, bevelEnabled: false }); g.translate(0, 0, -0.022); p.add(g, null, PANEL);
  for (const [x, y] of Object.values(DIALS)) { p.add(new THREE.TorusGeometry(DR + 0.003, 0.0042, 8, 32), xf(x, y, 0.002), 0x0b0c0e); for (const a of [0.785, 2.356, 3.927, 5.498]) p.cyl(0.0032, 0.0032, 0.003, x + Math.cos(a) * 0.0745, y + Math.sin(a) * 0.0745 * 0.98, 0, 0x8b9299, Math.PI / 2, 0, 0, 8); }
  const fr = (x, y, w, h) => { p.box(w + 0.02, 0.008, 0.012, x, y + h / 2 + 0.004, 0.003, 0x0b0c0e); p.box(w + 0.02, 0.008, 0.012, x, y - h / 2 - 0.004, 0.003, 0x0b0c0e); for (const s of [-1, 1]) p.box(0.009, h, 0.012, x + s * (w / 2 + 0.005), y, 0.003, 0x0b0c0e); };
  fr(0.285, 0.0025, 0.19, 0.241);
  for (let k = 0; k < 8; k++) { p.box(0.016, 0.020, 0.004, -0.15 + k * 0.043, -0.138, 0.001, 0x101214); p.rod([-0.15 + k * 0.043, -0.138, 0.002], [-0.15 + k * 0.043, -0.130 + (k % 3 === 1 ? -0.014 : 0), 0.02], 0.0032, 0xd7dbde, 6); }
  p.cyl(0.013, 0.013, 0.012, -0.26, -0.138, 0.006, 0xb9bec2, Math.PI / 2); p.box(0.004, 0.022, 0.01, -0.26, -0.138, 0.014, 0x33383d);
  p.box(0.10, 0.018, 0.003, -0.37, 0.06, 0.001, ORANGE); p.box(0.07, 0.012, 0.003, -0.385, 0.03, 0.001, 0x9aa2a8);
  return p;
}
function buildStick() {
  const s = new Geo(); s.cyl(0.012, 0.014, 0.36, 0, 0.18, 0, 0x8d9499); s.cyl(0.05, 0.075, 0.05, 0, 0.02, 0, 0x1b1d20);
  s.cyl(0.019, 0.022, 0.13, 0, 0.42, 0, 0x16181a); s.ball(0.024, 0, 0.488, 0, 0x16181a, 1, 0.8, 1.15); s.cyl(0.007, 0.007, 0.012, 0, 0.51, -0.004, 0xd93a2b); s.box(0.012, 0.03, 0.012, 0, 0.465, -0.026, 0xb8332a);
  return s;
}
function buildThrottle() { const s = new Geo(); s.box(0.012, 0.15, 0.018, 0, 0.075, 0, 0x9aa1a7); s.cyl(0.017, 0.019, 0.085, 0, 0.175, 0, 0x16181a); s.ball(0.021, 0, 0.222, 0, ORANGE, 1, 0.8, 1); return s; }

// Glove closed round a grip; rod axis along z with the thumb at -z (WebXR grip space)
function buildGlove(side) {
  const g = new Geo(), s = side === 'right' ? 1 : -1, L = 0x6b4a30, D = 0x4c3422;
  g.ball(0.05, s * 0.030, 0.012, 0.0, L, 0.42, 1.0, 0.92, 14);
  for (let k = 0; k < 4; k++) {
    const z = -0.033 + k * 0.0215, r = 0.0108 - (k === 3 ? 0.0015 : 0), p = [[s * 0.034, -0.022, z], [s * 0.014, -0.046, z], [s * -0.016, -0.040, z], [s * -0.027, -0.014, z]];
    for (let q = 0; q < 3; q++) { g.rod(p[q], p[q + 1], r, q ? L : D, 8); g.ball(r, ...p[q], q ? L : D, 1, 1, 1, 8); } g.ball(r, ...p[3], L, 1, 1, 1, 8);
  }
  const t = [[s * 0.030, 0.012, -0.040], [s * 0.006, -0.012, -0.052], [s * -0.020, -0.022, -0.046]]; for (let q = 0; q < 2; q++) { g.rod(t[q], t[q + 1], 0.0125, L, 8); g.ball(0.0125, ...t[q], L, 1, 1, 1, 8); } g.ball(0.0125, ...t[2], L, 1, 1, 1, 8);
  // the sleeve is separate so the wrist can bend; its origin is the wrist
  const cuff = new Geo(); cuff.ball(0.029, 0, 0, 0, D, 1, 1, 1, 12); cuff.cyl(0.033, 0.028, 0.05, 0, 0.025, 0, D, 0, 0, 0, 14); cuff.cyl(0.040, 0.034, 0.13, 0, 0.11, 0, TEAL, 0, 0, 0, 16);
  return { hand: g, cuff, wrist: [s * 0.024, 0.050, 0.004] };
}

export class PlaneModel {
  constructor(world) {
    this.root = new THREE.Group();
    const { hull, parts } = buildAirframe(), { glass, frame } = buildCanopy();
    const paintMat = new THREE.MeshPhongMaterial({ vertexColors: true, specular: 0x555555, shininess: 60 }), matte = new THREE.MeshLambertMaterial({ vertexColors: true });
    const mesh = (g, m, cast = true) => { const o = new THREE.Mesh(g, m); o.castShadow = cast; o.receiveShadow = true; return o; };
    const parked = new Geo().add(hull.geometry(), null, null);
    this.root.add(mesh(hull.geometry(), paintMat)); this.parts = {};
    for (const [k, p] of Object.entries(parts)) { const m = mesh(p.geo, paintMat); m.position.set(...p.at); this.root.add(m); this.parts[k] = m; parked.add(p.geo, xf(...p.at), null); }
    parked.add(glass, null, 0x1d2f3a);
    this.parkedGeometry = parked.geometry();
    this.root.add(mesh(frame.geometry(), matte));
    // propeller
    this.prop = new THREE.Group(); this.prop.position.set(0, 0.10, -2.56);
    const bl = new Geo(); for (const a of [0, 1, 2]) bl.add(loft([[0.1, 0.05, 0.03], [0.35, 0.085, 0.022], [0.7, 0.075, 0.012], [0.93, 0.03, 0.006]].map(([r, w, d], i) => { const tw = 0.9 - i * 0.22, C = Math.cos(tw), S = Math.sin(tw); return [[0, -d], [w, 0], [0, d], [-w, 0]].map(([u, v]) => [u * C - v * S, r, u * S + v * C]); })), xf(0, 0, 0, 0, 0, a * 2.0944), (x, y) => (Math.hypot(x, y) > 0.82 ? 0xffd21f : 0x1a1c1e));
    this.blades = mesh(bl.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true }), false);
    const spin = new Geo(); spin.add(new THREE.LatheGeometry([[0.001, -0.34], [0.07, -0.30], [0.14, -0.19], [0.185, -0.05], [0.19, 0.05]].map(([r, z]) => new THREE.Vector2(r, z)), 20), xf(0, 0, 0, Math.PI / 2), 0xf26a21);
    this.prop.add(this.blades, mesh(spin.geometry(), new THREE.MeshPhongMaterial({ vertexColors: true, side: THREE.DoubleSide, specular: 0x666666, shininess: 80 })));
    this.discU = { uK: { value: 0 }, uL: { value: new THREE.Color(1, 1, 1) } };
    this.disc = new THREE.Mesh(new THREE.CircleGeometry(0.94, 40), new THREE.ShaderMaterial({ uniforms: this.discU, transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexShader: 'varying vec2 vP; void main() { vP = position.xy / 0.94; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float uK; uniform vec3 uL; varying vec2 vP; void main() { float r = length(vP), a = atan(vP.y, vP.x); float s = 0.75 + 0.25 * sin(a * 3.0 + 1.0) ; vec3 c = r > 0.88 ? vec3(0.8, 0.6, 0.05) : vec3(0.05); gl_FragColor = vec4(c * uL, uK * s * (r > 0.88 ? 0.07 : 0.07) * smoothstep(1.0, 0.985, r));\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n }` }));
    this.disc.position.set(0, 0.10, -2.62); this.disc.renderOrder = 20; this.root.add(this.prop, this.disc);
    // cockpit
    this.cockpit = new THREE.Group(); this.root.add(this.cockpit);
    this.cockpit.add(mesh(buildCockpit().geometry(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
    const panel = new THREE.Group(); panel.position.set(0, 0.315, -0.335); panel.rotation.x = -0.2; this.cockpit.add(panel);
    this.instruments = new Instruments(world); panel.add(mesh(buildPanel().geometry(), matte, false), this.instruments.group);
    this.stick = mesh(buildStick().geometry(), matte); this.stick.position.set(0, -0.37, 0.06);
    this.throttle = mesh(buildThrottle().geometry(), matte); this.throttle.position.set(-0.385, 0.19, 0.02); this.cockpit.add(this.stick, this.throttle);
    // seen only from outside: glass and a pilot
    this.outside = new THREE.Group(); this.root.add(this.outside);
    const gl = new THREE.Mesh(glass, new THREE.MeshPhongMaterial({ color: 0x9fd0e0, transparent: true, opacity: 0.28, specular: 0xffffff, shininess: 140, side: THREE.DoubleSide, depthWrite: false })); gl.renderOrder = 19;
    const pi = new Geo(); pi.ball(0.125, 0, 0.78, 0.5, 0xf5f5f2, 1, 1.05, 1.1, 18); pi.ball(0.108, 0, 0.765, 0.435, 0x14181c, 0.92, 0.72, 0.85, 16); pi.ball(0.2, 0, 0.36, 0.55, 0x39506b, 1.1, 1.25, 0.8, 16); pi.rod([0.2, 0.42, 0.5], [0.12, 0.18, 0.25], 0.05, 0x39506b); pi.rod([-0.2, 0.42, 0.5], [-0.34, 0.3, 0.12], 0.05, 0x39506b);
    this.outside.add(gl, mesh(pi.geometry(), matte));
    // gloves: one set rides the controllers, and snaps onto the stick / throttle when gripping
    this.gloves = {}; for (const s of ['left', 'right']) { const { hand, cuff, wrist } = buildGlove(s), g = mesh(hand.geometry(), matte), c = mesh(cuff.geometry(), matte); c.position.set(...wrist); g.add(c); g.userData.cuff = c; this.gloves[s] = g; }
    // soft contact shadow used near the ground
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(9.5, 8.5), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -40, uniforms: { uA: { value: 0 }, uS: { value: 0.1 } }, vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float uA, uS; varying vec2 vP; float b(vec2 p, vec2 h) { vec2 d = abs(p) - h; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
        void main() { float d = min(min(b(vP - vec2(0.0, -0.4), vec2(3.95, 0.5)), b(vP - vec2(0.0, -0.75), vec2(0.28, 3.1))), b(vP - vec2(0.0, -3.6), vec2(1.25, 0.25))); gl_FragColor = vec4(0.0, 0.0, 0.0, uA * smoothstep(uS, -uS * 0.6, d)); }` }));
    this.shadow.rotation.order = 'YXZ'; this.shadow.renderOrder = 6;
  }
  setNight(n) { this.instruments.bright.value = n > 0.5 ? 0.34 : 0.85; }
  setExternal(on) { this.outside.visible = on; this.cockpit.visible = true; }
  update(ac, dt, world, night) {
    const { e, a, r } = ac.ctl, p = this.parts, i = ac.input;
    p.elev.rotation.x = -e * 0.42; p.rudder.rotation.y = r * 0.4; p.ailR.rotation.x = -a * 0.38; p.ailL.rotation.x = a * 0.38; p.flapL.rotation.x = p.flapR.rotation.x = ac.flap * 0.6;
    const k = Math.min(1, dt * 18);
    this.stick.rotation.x += (i.pitch * 0.30 - this.stick.rotation.x) * k; this.stick.rotation.z += (-i.roll * 0.32 - this.stick.rotation.z) * k; this.throttle.rotation.x += (0.42 - i.throttle * 0.9 - this.throttle.rotation.x) * k;
    const blur = clamp((ac.rpm - 500) / 700, 0, 1);
    this.prop.rotation.z -= Math.min(ac.rpm * 0.10472, 38) * dt; this.blades.material.opacity = 1 - blur * 0.95; this.discU.uK.value = blur; this.discU.uL.value.setScalar(1 - night * 0.8);
    const g = world.groundAt(ac.pos.x, ac.pos.z), h = ac.pos.y - g, s = this.shadow;
    s.visible = h < 120 && night < 0.9; if (s.visible) { const n = world.normalAt(ac.pos.x, ac.pos.z, [0, 0, 0]); s.position.set(ac.pos.x, g + 0.05, ac.pos.z); s.rotation.set(-Math.PI / 2 + Math.asin(clamp(n[2], -1, 1)), (-ac.heading * Math.PI) / 180, 0); s.material.uniforms.uA.value = 0.62 * (1 - h / 120) * (1 - night); s.material.uniforms.uS.value = 0.12 + h * 0.03; }
  }
}
