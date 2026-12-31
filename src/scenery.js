// Everything standing on the island: trees, city, houses, airports, turbines, boats, balloons, rings.
import * as THREE from '../vendor/three.module.js';
import { AIRPORTS, CITY, TOWNS, runwayPoint, mulberry } from './world.js';
import { ATMO, OUT, atmoMaterial, solidMaterial, makeLights, U } from './atmosphere.js';
import { Geo, loft, xf } from './geo.js';

function instanced(geo, attrs, count, sphere) {
  const g = new THREE.InstancedBufferGeometry();
  g.index = geo.index; for (const k of ['position', 'normal', 'color']) if (geo.attributes[k]) g.setAttribute(k, geo.attributes[k]);
  for (const [k, [arr, size]] of Object.entries(attrs)) g.setAttribute(k, new THREE.InstancedBufferAttribute(arr, size));
  g.instanceCount = count; if (sphere) g.boundingSphere = sphere;
  return g;
}

// ---------- trees ----------
function treeGeometries() {
  const round = new Geo(), pine = new Geo();
  const blob = (r, y, sy, seed) => {
    const g = new THREE.IcosahedronGeometry(r, 1), p = g.attributes.position, q = mulberry(seed), seen = {};
    for (let i = 0; i < p.count; i++) { const k = `${p.getX(i).toFixed(2)},${p.getY(i).toFixed(2)},${p.getZ(i).toFixed(2)}`; const s = (seen[k] ??= 0.82 + q() * 0.3); p.setXYZ(i, p.getX(i) * s, p.getY(i) * s * sy, p.getZ(i) * s); }
    // smooth-ish normals pointing outward read better than facets at a distance
    const n = g.attributes.normal; for (let i = 0; i < p.count; i++) { const l = Math.hypot(p.getX(i), p.getY(i), p.getZ(i)); n.setXYZ(i, p.getX(i) / l, p.getY(i) / l, p.getZ(i) / l); }
    return [g, xf(0, y, 0)];
  };
  round.add(...blob(3.1, 5.6, 1.02, 3), (x, y) => (y > 6.4 ? 0x506c30 : y > 4 ? 0x3c5829 : 0x273e1d));
  round.cyl(0.22, 0.34, 3.4, 0, 1.5, 0, 0x5a4633, 0, 0, 0, 4, true);
  const cone = (r, h, y) => pine.add(new THREE.ConeGeometry(r, h, 7, 1, true), xf(0, y, 0, 0, y), (x, yy) => (yy > y + h * 0.3 ? 0x54774a : 0x2f4c31));
  cone(2.5, 5.2, 4.0); cone(1.8, 4.6, 7.0); cone(1.05, 3.4, 9.6);
  pine.cyl(0.2, 0.3, 2, 0, 0.8, 0, 0x4d3b2c, 0, 0, 0, 4, true);
  // cheap versions for trees more than a few hundred metres away
  const roundFar = new Geo().add(new THREE.IcosahedronGeometry(3.15, 0), xf(0, 5.5, 0, 0, 0.4), (x, y) => (y > 6.4 ? 0x506c30 : y > 4 ? 0x3c5829 : 0x273e1d));
  { const p = roundFar.p, n = roundFar.n; for (let i = 0; i < p.length; i += 3) { const l = Math.hypot(p[i], p[i + 1] - 5.5, p[i + 2]); n[i] = p[i] / l; n[i + 1] = (p[i + 1] - 5.5) / l; n[i + 2] = p[i + 2] / l; } }
  const pineFar = new Geo().add(new THREE.ConeGeometry(2.3, 10.4, 5, 1, true), xf(0, 6.2, 0), (x, y) => (y > 8 ? 0x54774a : 0x2f4c31));
  return [round, pine, roundFar, pineFar].map((g) => g.geometry());
}
function makeTrees(world) {
  const group = new THREE.Group(), [round, pine, roundFar, pineFar] = treeGeometries();
  const mat = atmoMaterial({
    vertexColors: true,
    vertexShader: /* glsl */`${ATMO} uniform float uTreeDist; attribute vec4 iA; attribute vec2 iB; varying vec3 vC; varying vec4 vF;
      void main() {
        vec3 v0 = iA.xyz - cameraPosition; float d = length(v0), s = iA.w * smoothstep(uTreeDist, uTreeDist * 0.78, d);
        float c = cos(iB.x), k = sin(iB.x); mat2 R = mat2(c, k, -k, c);
        vec3 p = position; p.xz = R * p.xz; vec3 n = normal; n.xz = R * n.xz;
        vec3 w = iA.xyz + p * s;
        vec3 tint = mix(vec3(0.62, 0.80, 0.68), vec3(1.08, 0.98, 0.70), iB.y);
        vC = color * tint * lambert(n, cloudShade(iA.xz)) * (0.6 + 0.4 * clamp(position.y / 6.0, 0.0, 1.0));
        vF = vec4(hazeColor(v0), hazeAmount(d));
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
      }`,
    fragmentShader: /* glsl */`varying vec3 vC; varying vec4 vF; void main() { gl_FragColor = vec4(mix(vC, vF.rgb, vF.a), 1.0); ${OUT} }`,
  });
  for (const ch of world.trees) for (const type of [0, 1]) {
    const a = [], b = []; let lo = 1e9, hi = -1e9;
    for (let i = 0; i < ch.data.length; i += 7) { const d = ch.data; if (d[i + 6] !== type) continue; a.push(d[i], d[i + 1], d[i + 2], d[i + 3]); b.push(d[i + 4], d[i + 5]); lo = Math.min(lo, d[i + 1]); hi = Math.max(hi, d[i + 1] + 16); }
    if (!a.length) continue;
    const c = new THREE.Vector3(ch.x0 + ch.size / 2, (lo + hi) / 2, ch.z0 + ch.size / 2);
    const near = instanced(type ? pine : round, { iA: [new Float32Array(a), 4], iB: [new Float32Array(b), 2] }, a.length / 4, new THREE.Sphere(c, Math.hypot(ch.size * 0.72, (hi - lo) / 2)));
    const far = instanced(type ? pineFar : roundFar, {}, near.instanceCount, near.boundingSphere); far.setAttribute('iA', near.attributes.iA); far.setAttribute('iB', near.attributes.iB);
    const m = new THREE.Mesh(near, mat);
    m.userData = { cx: c.x, cz: c.z, near, far }; m.matrixAutoUpdate = false; group.add(m);
  }
  return group;
}

// ---------- buildings ----------
function makeTowers(world) {
  const t = world.towers, a = new Float32Array(t.length * 3), b = new Float32Array(t.length * 3), c = new Float32Array(t.length * 2);
  t.forEach((q, i) => { a.set([q.x, q.y, q.z], i * 3); b.set([q.w, q.h, q.d], i * 3); c.set([q.tint, q.seed], i * 2); });
  const box = new THREE.BoxGeometry(1, 1, 1); box.translate(0, 0.5, 0);
  return new THREE.Mesh(instanced(box, { iP: [a, 3], iS: [b, 3], iT: [c, 2] }, t.length, new THREE.Sphere(new THREE.Vector3(CITY.x, 60, CITY.z), CITY.r * 1.2)), atmoMaterial({
    vertexShader: /* glsl */`${ATMO} attribute vec3 iP, iS; attribute vec2 iT; varying vec3 vL, vW, vN; varying vec2 vT; varying vec3 vS;
      void main() { vS = iS; vL = position * iS; vN = normal; vT = iT; vW = iP + vL; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`,
    fragmentShader: /* glsl */`${ATMO} varying vec3 vL, vW, vN, vS; varying vec2 vT;
      void main() {
        vec3 v = vW - cameraPosition; float dist = length(v), sh = cloudShade(vW.xz);
        vec3 wall = vT.x < 0.3 ? vec3(0.42, 0.40, 0.37) : vT.x < 0.55 ? vec3(0.50, 0.42, 0.33) : vT.x < 0.8 ? vec3(0.24, 0.28, 0.33) : vec3(0.36, 0.25, 0.20);
        vec3 L = lambert(vN, sh), col, emit = vec3(0.0);
        if (vN.y > 0.5) { vec2 e = abs(vL.xz) - vS.xz * 0.5 + 0.9; col = vec3(0.20, 0.20, 0.21) * (max(e.x, e.y) > 0.0 ? 1.5 : 1.0) * L; }
        else {
          float u = abs(vN.x) > 0.5 ? vL.z : vL.x; bool glass = vT.x > 0.55 && vT.x < 0.8;
          vec2 g = vec2(u / 3.1, vL.y / 3.4) + vT.y * 7.0, f = fract(g), id = floor(g), fw = fwidth(g);
          vec2 m = glass ? vec2(0.06, 0.10) : vec2(0.24, 0.26);
          vec2 e = smoothstep(m - fw, m + fw, f) * smoothstep(m - fw, m + fw, 1.0 - f);
          float win = mix(e.x * e.y, (1.0 - 2.0 * m.x) * (1.0 - 2.0 * m.y), smoothstep(0.45, 1.1, max(fw.x, fw.y)));
          float fres = pow(1.0 - abs(dot(v / dist, vN)), 3.0); vec3 r = reflect(v / dist, vN); r.y = abs(r.y);
          vec3 pane = mix(vec3(0.030, 0.045, 0.060) * L, skyColor(r), 0.22 + 0.5 * fres);
          col = mix(wall * L, pane, win);
          float lit = mix(step(0.56, hash(id + vT.y * 91.0 + vN.xz * 13.0)), 0.44, smoothstep(0.5, 1.2, max(fw.x, fw.y)));
          emit = mix(vec3(1.0, 0.72, 0.38), vec3(0.75, 0.88, 1.0), step(0.72, vT.y)) * lit * win * uNight * 0.75;
        }
        gl_FragColor = vec4(mix(col, hazeColor(v), hazeAmount(dist)) + emit * (1.0 - hazeAmount(dist)), 1.0); ${OUT}
      }`,
  }));
}
function makeHouses(world) {
  const g = new Geo();                     // red channel marks what gets which tint
  g.box(9, 4.6, 7.5, 0, 2.3, 0, 0x0000ff);
  const rf = 0xff0000, y0 = 4.4, y1 = 7.4, x = 5, z = 4.4;
  g.quad([-x, y0, z], [x, y0, z], [x, y1, 0], [-x, y1, 0], rf); g.quad([x, y0, -z], [-x, y0, -z], [-x, y1, 0], [x, y1, 0], rf);
  g.quad([4.5, y0, 3.75], [4.5, y0, -3.75], [4.5, y1 - 0.3, 0], [4.5, y1 - 0.3, 0.01], 0x0000ff); g.quad([-4.5, y0, -3.75], [-4.5, y0, 3.75], [-4.5, y1 - 0.3, 0], [-4.5, y1 - 0.3, -0.01], 0x0000ff);
  g.box(1, 2.2, 1, 2.4, 6.9, 1.4, 0x0000ff);
  const h = world.houses, a = new Float32Array(h.length * 4), b = new Float32Array(h.length * 3);
  h.forEach((q, i) => { a.set([q.x, q.y, q.z, q.s], i * 4); b.set([q.rot, q.tint, q.roof], i * 3); });
  const m = new THREE.Mesh(instanced(g.geometry(), { iA: [a, 4], iB: [b, 3] }, h.length), atmoMaterial({
    vertexColors: true,
    vertexShader: /* glsl */`${ATMO} attribute vec4 iA; attribute vec3 iB; varying vec3 vC, vP, vN; varying vec4 vF; varying float vR, vS;
      void main() {
        float c = cos(iB.x), k = sin(iB.x); mat2 R = mat2(c, k, -k, c); vec3 p = position, n = normal; p.xz = R * p.xz; n.xz = R * n.xz;
        vec3 w = iA.xyz + p * iA.w, v = w - cameraPosition;
        vec3 wall = mix(vec3(0.62, 0.57, 0.48), vec3(0.66, 0.66, 0.64), iB.y), roof = iB.z < 0.55 ? vec3(0.40, 0.135, 0.075) : iB.z < 0.8 ? vec3(0.27, 0.12, 0.08) : vec3(0.15, 0.16, 0.18);
        vC = (color.r > 0.5 ? roof : wall) * lambert(n, cloudShade(iA.xz)); vR = color.r; vP = position; vN = normal; vS = iB.y * 40.0 + iB.z;
        vF = vec4(hazeColor(v), hazeAmount(length(v))); gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
      }`,
    fragmentShader: /* glsl */`${ATMO} varying vec3 vC, vP, vN; varying vec4 vF; varying float vR, vS;
      void main() {
        vec3 col = vC;
        if (vR < 0.5 && abs(vN.y) < 0.5 && vP.y < 4.6) {
          float u = abs(vN.x) > 0.5 ? vP.z : vP.x; vec2 g = vec2(u / 2.5 + 0.5, vP.y / 4.6), f = fract(g);
          float w = step(0.3, f.x) * step(f.x, 0.7) * step(0.38, f.y) * step(f.y, 0.72);
          col = mix(col, vec3(0.03, 0.04, 0.05) + vec3(1.0, 0.68, 0.32) * uNight * 0.9 * step(0.35, hash(vec2(floor(g.x) + vS, vS))), w * smoothstep(0.75, 0.35, fwidth(g.x)));
        }
        gl_FragColor = vec4(mix(col, vF.rgb, vF.a), 1.0); ${OUT}
      }`,
  }));
  m.frustumCulled = false; return m;
}

// ---------- airports ----------
function digit(q, x, z, h, w, t, put) {       // seven-segment style runway numbers, but in blocky paint
  const seg = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' }[q];
  const S = { a: [0, h - t / 2, w, t], d: [0, t / 2, w, t], g: [0, h / 2, w, t], b: [w / 2 - t / 2, h * 0.75, t, h / 2], c: [w / 2 - t / 2, h * 0.25, t, h / 2], f: [-w / 2 + t / 2, h * 0.75, t, h / 2], e: [-w / 2 + t / 2, h * 0.25, t, h / 2] };
  for (const s of seg) { const [cx, cy, sw, sh] = S[s]; put(z + cy - sh / 2, z + cy + sh / 2, x + cx - sw / 2, x + cx + sw / 2); }
}

function makeAirports(world, planeGeo, lights) {
  const group = new THREE.Group();
  const flat = (offset) => atmoMaterial({
    vertexColors: true, polygonOffset: true, polygonOffsetFactor: -offset, polygonOffsetUnits: -offset * 6,
    vertexShader: /* glsl */`varying vec3 vC, vW; void main() { vC = color; vW = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`,
    fragmentShader: /* glsl */`${ATMO} varying vec3 vC, vW;
      void main() {
        vec3 v = vW - cameraPosition; float d = length(v), near = smoothstep(260.0, 10.0, d);
        float n = texture2D(uNoise, vW.xz * 0.031).r, g = texture2D(uNoise, vW.xz * 0.33).g;
        vec3 c = vC * (0.80 + 0.40 * n) * mix(1.0, 0.62 + 0.76 * g, near);
        c *= lambert(vec3(0.0, 1.0, 0.0), cloudShade(vW.xz));
        float spot = exp(-d * d * 0.00035) * uNight * 0.9; c += vC * vec3(1.0, 0.93, 0.8) * spot;    // landing light
        gl_FragColor = vec4(mix(c, hazeColor(v), hazeAmount(d)), 1.0); ${OUT}
      }`,
  });
  const m1 = flat(2), m2 = flat(4), solid = solidMaterial({ side: THREE.DoubleSide });
  for (const a of AIRPORTS) {
    const y = a.elev, L = a.length / 2, W = a.width / 2, asphalt = new Geo(), paint = new Geo(), big = new Geo();
    const P = (al, ac, h = 0) => { const q = runwayPoint(a, al, ac); return [q.x, y + h, q.z]; };
    const rect = (g, al0, al1, ac0, ac1, color, h) => g.quad(P(al0, ac0, h), P(al0, ac1, h), P(al1, ac1, h), P(al1, ac0, h), color);
    // surfaces, cut into strips so perspective and depth stay exact
    for (let s = -L; s < L; s += 100) rect(asphalt, s, Math.min(L, s + 100), -W, W, 0x4d4f52, 0.02);
    for (const e of [-1, 1]) rect(asphalt, Math.min(e * L, e * (L + 60)), Math.max(e * L, e * (L + 60)), -W, W, 0x3c3d40, 0.02);
    const T = W + 58;
    rect(asphalt, -L, L, T - 6, T + 6, 0x56575a, 0.02);
    for (const s of [-L + 8, -L * 0.33, L * 0.33, L - 8]) rect(asphalt, s - 8, s + 8, W, T - 6, 0x56575a, 0.02);
    rect(asphalt, -170, 190, T + 6, T + 86, 0x5e5f61, 0.02);
    const white = 0xf2f2ee, yellow = 0xe0b020, put = (a0, a1, c0, c1, col = white) => rect(paint, a0, a1, c0, c1, col, 0.03);
    for (let s = -L + 110; s < L - 110; s += 50) put(s, s + 30, -0.45, 0.45);
    put(-L + 4, L - 4, -W + 0.6, -W + 1.5); put(-L + 4, L - 4, W - 1.5, W - 0.6);
    for (const e of [-1, 1]) {
      const local = (a0, a1, c0, c1, col) => { const s0 = e * (-L + a0), s1 = e * (-L + a1), k0 = e * c0, k1 = e * c1; put(Math.min(s0, s1), Math.max(s0, s1), Math.min(k0, k1), Math.max(k0, k1), col); };
      const bars = Math.floor((W - 3) / 3.6); for (let b = 0; b < bars; b++) for (const q of [-1, 1]) { const c = q * (2.2 + b * 3.6); local(6, 36, c - 0.95, c + 0.95); }
      const hdg = (a.heading + (e < 0 ? 180 : 0) + 359) % 360 + 1, num = String(Math.round(hdg / 10)).padStart(2, '0');
      digit(num[0], -4.2, 48, 16, 6, 1.5, local); digit(num[1], 4.2, 48, 16, 6, 1.5, local);
      for (const q of [-1, 1]) { local(300, 345, q * 6 - 2.5, q * 6 + 2.5); for (let b = 0; b < 3; b++) local(150, 172, q * (5 + b * 2.6) - 0.8, q * (5 + b * 2.6) + 0.8); }
      // lights: threshold, approach, precision approach indicator
      for (let c = -W; c <= W; c += W / 5) { const q = P(e * (-L), c * e, 0.4); lights.push({ x: q[0], y: q[1], z: q[2], color: [0.1, 1, 0.35], size: 1.5, day: 0.25 }); }
      for (let k = 1; k <= 7; k++) for (const c of k === 4 ? [-9, -6, -3, 0, 3, 6, 9] : [-1.5, 0, 1.5]) { const q = P(e * (-L - k * 45), c * e); lights.push({ x: q[0], y: world.groundAt(q[0], q[2]) + 1.2, z: q[2], color: [1, 0.95, 0.8], size: 1.7, day: 0.3 }); }
      for (let k = 0; k < 4; k++) { const q = P(e * (-L + 200), e * (-W - 10 - k * 7), 0.7); lights.push({ x: q[0], y: q[1], z: q[2], color: [1, 1, 1], size: 3.4, day: 1, papi: ((2.6 + k * 0.47) * Math.PI) / 180 }); big.box(1.2, 0.7, 1.2, q[0], q[1] - 0.35, q[2], 0xd8622a); }
    }
    put(-L + 10, L - 10, T - 0.15, T + 0.15, yellow);
    for (let s = -L; s <= L; s += 60) for (const c of [-W - 1.2, W + 1.2]) { const q = P(s, c, 0.35); lights.push({ x: q[0], y: q[1], z: q[2], color: L - Math.abs(s) < 260 ? [1, 0.75, 0.3] : [1, 0.95, 0.85], size: 1.3, day: 0.12 }); }
    for (let s = -L; s <= L; s += 60) { const q = P(s, T + 7, 0.3); lights.push({ x: q[0], y: q[1], z: q[2], color: [0.15, 0.3, 1], size: 1.0, day: 0 }); }
    group.add(Object.assign(new THREE.Mesh(asphalt.geometry(), m1), { renderOrder: 3 }), Object.assign(new THREE.Mesh(paint.geometry(), m2), { renderOrder: 4 }));
    // hangars, terminal, control tower, windsock
    const yaw = (-(a.heading - 90) * Math.PI) / 180, at = (al, ac) => { const q = P(al, ac); return xf(q[0], q[1], q[2], 0, yaw); };
    const hangar = (al, ac, w, d, hgt, col) => {
      const M = at(al, ac), arc = (x) => { const r = []; for (let k = 0; k <= 12; k++) { const t = (k / 12) * Math.PI; r.push([Math.cos(t) * (w / 2) * 1, Math.pow(Math.sin(t), 0.75) * hgt, x]); } return r; };
      big.add(loft([arc(d / 2), arc(-d / 2)], { closed: false }), M, col);
      const face = (z, c) => { const s = new THREE.Shape(); arc(0).forEach(([x, yy], i) => (i ? s.lineTo(x, yy) : s.moveTo(x, yy))); const g = new THREE.ShapeGeometry(s); g.translate(0, 0, z); big.add(g, M, c); };
      face(-d / 2 + 0.6, 0x23272c); face(d / 2 - 0.1, col);
    };
    hangar(-120, T + 108, 34, 34, 11, 0xc9ced2); hangar(-76, T + 108, 34, 34, 11, 0x9fb3bf); hangar(-32, T + 108, 34, 34, 11, 0xc9ced2);
    const M = at(60, T + 104), B = (w, h, d, x, yy, z, c) => big.add(new THREE.BoxGeometry(w, h, d), M.clone().multiply(xf(x, yy, z)), c);
    B(70, 7, 18, 0, 3.5, 0, 0xe4dfd3); B(66, 3, 0.4, 0, 3.6, -9.1, 0x24394a); B(74, 0.8, 22, 0, 7.3, 0, 0x4c6a7a);
    const C = at(125, T + 100);
    big.add(new THREE.CylinderGeometry(3, 3.8, 20, 10), C.clone().multiply(xf(0, 10, 0)), 0xe9e6dd).add(new THREE.CylinderGeometry(5.6, 4.2, 4, 8), C.clone().multiply(xf(0, 22, 0)), 0x1f3b4b)
      .add(new THREE.CylinderGeometry(6.2, 6.2, 0.7, 8), C.clone().multiply(xf(0, 24.3, 0)), 0xd9552b).add(new THREE.CylinderGeometry(0.12, 0.12, 7, 5), C.clone().multiply(xf(0, 28, 0)), 0xdddddd);
    { const q = P(125, T + 100, 32); lights.push({ x: q[0], y: q[1], z: q[2], color: [1, 0.12, 0.05], size: 3, day: 0.2 }); }
    // parked aircraft
    if (planeGeo) [[-130, 0.2], [-104, -0.1], [-60, 0.1], [20, 0]].forEach(([al, r], i) => {
      const q = P(al, T + 50 + (i % 2) * 6, 1.13), g = planeGeo.clone(), c = g.attributes.color, k = [[1, 0.35, 0.3], [1, 0.95, 0.4], [0.5, 0.8, 1], [1, 1, 1]][i];
      for (let v = 0; v < c.count; v++) c.setXYZ(v, c.getX(v) * k[0], c.getY(v) * k[1], c.getZ(v) * k[2]);
      const m = new THREE.Mesh(g, solid); m.position.set(...q); m.rotation.y = yaw + r; group.add(m);
    });
    group.add(new THREE.Mesh(big.geometry(), solid));
  }
  return group;
}

function makeWindsocks() {
  const g = new Geo(), rings = []; for (let k = 0; k <= 5; k++) { const r = 0.75 - k * 0.09; rings.push(Array.from({ length: 10 }, (_, i) => [Math.cos(i * 0.628) * r, Math.sin(i * 0.628) * r, k * 1.1])); }
  for (let k = 0; k < 5; k++) g.add(loft([rings[k + 1], rings[k]]), null, k % 2 ? 0xffffff : 0xff4a12);
  const sock = g.geometry(), pole = new Geo().cyl(0.09, 0.14, 7, 0, 3.5, 0, 0xdddddd).geometry(), mat = solidMaterial({ side: THREE.DoubleSide }), group = new THREE.Group(); group.userData.socks = [];
  for (const a of AIRPORTS) for (const e of [-1, 1]) {
    const q = runwayPoint(a, e * (a.length / 2 - 180), -(a.width / 2 + 34)), p = new THREE.Mesh(pole, mat), s = new THREE.Mesh(sock, mat);
    p.position.set(q.x, a.elev, q.z); s.position.set(q.x, a.elev + 6.8, q.z); s.rotation.order = 'YXZ'; group.add(p, s); group.userData.socks.push(s);
  }
  return group;
}

function makeTurbines(world) {
  const t = new Geo().cyl(1.1, 2.1, 72, 0, 36, 0, 0xf1f1ee, 0, 0, 0, 10).box(3, 3, 8, 0, 73, 0.5, 0xf1f1ee).geometry(), b = new Geo();
  for (let k = 0; k < 3; k++) b.add(loft([[0, 1.6, 0.5], [8, 2.6, 0.35], [31, 0.5, 0.12]].map(([y, w, d]) => [[0, y, -d], [w * 0.7, y, 0], [0, y, d], [-w * 0.3, y, 0]])), xf(0, 0, 0, 0, 0, (k * 2 * Math.PI) / 3), 0xf6f6f3);
  b.ball(1.5, 0, 0, 0, 0xe9e9e6);
  const mat = solidMaterial({ side: THREE.DoubleSide }), rotor = b.geometry(), group = new THREE.Group(); group.userData.rotors = [];
  for (const q of world.turbines) {
    const n = new THREE.Group(); n.position.set(q.x, q.y, q.z);
    const r = new THREE.Mesh(rotor, mat); r.position.set(0, 73, -4.6); r.rotation.z = q.phase; n.add(new THREE.Mesh(t, mat), r); group.add(n); group.userData.rotors.push(r);
  }
  return group;
}

function makeBoats(world) {
  const hull = new Geo(), ring = (z, w, d) => [[-w, 1.1, z], [-w * 0.6, -d, z], [w * 0.6, -d, z], [w, 1.1, z]];
  hull.add(loft([ring(5, 1.5, 0.5), ring(1, 1.8, 0.6), ring(-3, 1.4, 0.5), ring(-6, 0.15, 0.1)], { capStart: true }), null, 0xf7f7f5);
  hull.box(2.6, 0.1, 8, 0, 1.05, 1, 0xb98552); hull.cyl(0.08, 0.1, 14, 0, 8, -1, 0xcccccc);
  hull.quad([0, 2, -0.8], [0, 2, 4.6], [0, 14.6, -0.8], [0, 14.6, -0.8], 0xffffff).quad([0, 1.4, -5.8], [0, 2, -1.2], [0, 13, -1.2], [0, 13, -1.2], 0xff7a3c);
  const wake = new Geo(); wake.quad([-1.2, 0.12, 5], [-7, 0.12, 55], [7, 0.12, 55], [1.2, 0.12, 5], 0x9fc6d2);
  const g = new THREE.Group(), mat = solidMaterial({ side: THREE.DoubleSide }), r = mulberry(31), hg = hull.geometry(), wg = wake.geometry();
  for (let k = 0, tries = 0; k < 14 && tries < 900; tries++) {
    const x = 3000 + r() * 5000, z = -1500 + r() * 8500; if (world.heightAt(x, z) > -14 || Math.hypot(x, z) > 9500) continue;
    const b = new THREE.Group(); b.position.set(x, 0, z); b.rotation.set(0, r() * 6.28, 0.07); b.add(new THREE.Mesh(hg, mat), new THREE.Mesh(wg, mat)); b.scale.setScalar(1.3 + r() * 1.2); g.add(b); k++;
  }
  return g;
}

function makeBalloons(world) {
  const group = new THREE.Group(), mat = solidMaterial(), sets = [[0xe8462e, 0xffd23f], [0x1c7ed6, 0xf5f5f5], [0xf08c00, 0x7b2d8b], [0x12a37a, 0xfff3bf]];
  [[600, 1500], [-1200, 3400], [3200, 1500], [2300, 4300]].forEach(([x, z], i) => {
    const pts = []; for (let k = 0; k <= 14; k++) { const t = k / 14, a = t * Math.PI * 0.86; pts.push([Math.sin(a) * 9 * (t > 0.55 ? 1 - (t - 0.55) * 0.35 : 1), 9 + Math.cos(a) * 9.6]); }
    const rings = pts.map(([rad, y]) => Array.from({ length: 24 }, (_, j) => [Math.cos((j * Math.PI) / 12) * Math.max(rad, 0.02), y, -Math.sin((j * Math.PI) / 12) * Math.max(rad, 0.02)]));
    const g = new Geo(); g.add(loft(rings), null, (px, py, pz) => sets[i][Math.floor(((Math.atan2(pz, px) + Math.PI + 0.01) / Math.PI) * 6) % 2]);
    g.box(2.2, 1.6, 2.2, 0, -5.5, 0, 0x7a4a24); for (const a of [-1, 1]) for (const b of [-1, 1]) g.rod([a, -4.8, b], [a * 2.6, 1.4, b * 2.6], 0.05, 0x333333, 4);
    const m = new THREE.Mesh(g.geometry(), mat); m.position.set(x, world.groundAt(x, z) + 230 + i * 55, z); m.scale.setScalar(1.25); m.userData.y = m.position.y; group.add(m);
  });
  return group;
}

// ---------- course rings and glide-path gates ----------
export class Rings {
  constructor(world) {
    this.list = world.rings; this.group = new THREE.Group();
    const geo = new THREE.TorusGeometry(26, 1.5, 10, 48);
    const mat = (col) => atmoMaterial({ uniforms: { uCol: { value: new THREE.Color(col) }, uPulse: { value: 0 } },
      vertexShader: /* glsl */`varying vec3 vN, vW; void main() { vN = normalize(mat3(modelMatrix) * normal); vW = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`,
      fragmentShader: /* glsl */`${ATMO} uniform vec3 uCol; uniform float uPulse; varying vec3 vN, vW;
        void main() { vec3 v = vW - cameraPosition; float d = length(v); vec3 c = uCol * (0.55 + 0.45 * max(dot(vN, uSunDir), 0.0)) * (1.0 + uPulse * 0.5) * mix(1.0, 0.75, uNight); gl_FragColor = vec4(mix(c, hazeColor(v), hazeAmount(d) * 0.5), 1.0); ${OUT} }` });
    this.next = mat(0xff5a00); this.later = mat(0x2a9fd6);
    this.meshes = this.list.map((r) => { const m = new THREE.Mesh(geo, this.later); m.position.set(r.x, r.y, r.z); m.rotation.y = Math.atan2(r.nx, r.nz); this.group.add(m); return m; });
    this.show(-1);
  }
  show(i) { this.group.visible = i >= 0; this.meshes.forEach((m, k) => { m.visible = k >= i && k < i + 3; m.material = k === i ? this.next : this.later; m.scale.setScalar(k === i ? 1 : 0.9); }); }
  update(t) { this.next.uniforms.uPulse.value = 0.5 + 0.5 * Math.sin(t * 5); }
}
export function makeGates(airport) {           // frames along a 3.3 degree path to the runway
  const g = new Geo();
  for (let k = 0; k < 10; k++) {
    const toGo = 420 + k * 330, h = airport.elev + toGo * 0.0577, q = runwayPoint(airport, -airport.length / 2 + 170 - toGo, 0), s = 15 + k * 1.6, w = 0.45;
    const M = xf(q.x, h, q.z, 0, (-airport.heading * Math.PI) / 180), b = (a, c, x, y) => g.add(new THREE.BoxGeometry(a, c, w), M.clone().multiply(xf(x, y, 0)), 0x46e0c0);
    b(s * 2, w, 0, s * 0.62); b(s * 2, w, 0, -s * 0.62); b(w, s * 1.24, s, 0); b(w, s * 1.24, -s, 0);
  }
  const m = new THREE.Mesh(g.geometry(), atmoMaterial({ vertexColors: true, transparent: true, depthWrite: false,
    vertexShader: 'varying vec3 vC; varying float vA; void main() { vec4 w = modelMatrix * vec4(position, 1.0); float d = length(w.xyz - cameraPosition); vC = color; vA = smoothstep(8.0, 90.0, d) * 0.85; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `varying vec3 vC; varying float vA; void main() { gl_FragColor = vec4(vC, vA); ${OUT} }` }));
  m.visible = false; m.renderOrder = 9; m.frustumCulled = false; return m;
}

export class Scenery {
  constructor(world, planeGeo) {
    this.group = new THREE.Group(); const lights = [];
    this.trees = makeTrees(world);
    this.airports = makeAirports(world, planeGeo, lights);
    this.socks = makeWindsocks(); this.turbines = makeTurbines(world); this.boats = makeBoats(world); this.balloons = makeBalloons(world);
    const r = mulberry(8);                       // street lamps
    for (const path of world.roadPaths) path.forEach(([x, z], i) => { if (i % 2) return; const y = world.heightAt(x, z); if (y > 1) lights.push({ x: x + 7, y: y + 7, z, color: [1, 0.62, 0.26], size: 2.2, day: 0 }); });
    for (const t of [CITY, ...TOWNS]) for (let k = 0; k < t.r * 0.45; k++) { const a = r() * 6.28, d = Math.sqrt(r()) * t.r, x = t.x + Math.cos(a) * d, z = t.z + Math.sin(a) * d, y = world.heightAt(x, z); if (y > 1) lights.push({ x, y: y + 7, z, color: r() < 0.7 ? [1, 0.64, 0.3] : [0.85, 0.92, 1], size: 2.4, day: 0 }); }
    for (const t of world.turbines) lights.push({ x: t.x, y: t.y + 76, z: t.z, color: [1, 0.08, 0.04], size: 4, day: 0.1 });
    for (const t of world.towers) if (t.h > 95) lights.push({ x: t.x, y: t.y + t.h + 2, z: t.z, color: [1, 0.08, 0.04], size: 3.4, day: 0.05 });
    this.rings = new Rings(world); this.gates = makeGates(AIRPORTS[0]);
    this.group.add(makeTowers(world), makeHouses(world), this.trees, this.airports, this.socks, this.turbines, this.boats, this.balloons, makeLights(lights), this.rings.group, this.gates);
  }
  update(t, dt, eye, wind) {
    const max = U.uTreeDist.value + 740;
    for (const m of this.trees.children) { const q = m.userData, d = Math.hypot(q.cx - eye.x, q.cz - eye.z); m.visible = d < max; m.geometry = Math.hypot(d, eye.y - q.near.boundingSphere.center.y) < 740 ? q.near : q.far; }
    const w = Math.hypot(wind.x, wind.z), dir = w > 0.2 ? Math.atan2(wind.x, wind.z) : 0.6, droop = Math.max(0.06, 1.25 - w * 0.16);
    for (const s of this.socks.userData.socks) s.rotation.set(droop + Math.sin(t * 3.1) * 0.05, dir + Math.sin(t * 0.9) * 0.12, 0);
    for (const r of this.turbines.userData.rotors) r.rotation.z += dt * (0.5 + w * 0.12);
    this.turbines.children.forEach((n) => { n.rotation.y = dir; });
    this.balloons.children.forEach((m, i) => { m.position.y = m.userData.y + Math.sin(t * 0.13 + i * 2) * 16; m.rotation.y = t * 0.04 + i; });
    this.boats.children.forEach((b, i) => { b.rotation.z = 0.07 + Math.sin(t * 0.8 + i) * 0.03; });
    this.rings.update(t);
  }
}
