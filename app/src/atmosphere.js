// Light, haze and sky shared by every outdoor material, plus clouds and light points.
import * as THREE from '../vendor/three.module.js';
import { mulberry, noise, SIZE } from './world.js';

const c = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace);

// one uniforms object, referenced by all materials, so a change of time of day is instant
export const U = {
  uSunDir: { value: new THREE.Vector3(0.4, 0.7, 0.5).normalize() },
  uSun: { value: c(1, 1, 1) }, uSkyAmb: { value: c(1, 1, 1) }, uGndAmb: { value: c(1, 1, 1) },
  uZenith: { value: c(0, 0, 1) }, uHorizon: { value: c(1, 1, 1) }, uGlow: { value: c(1, 1, 1) },
  uHaze: { value: 1 / 13000 }, uNight: { value: 0 }, uTime: { value: 0 },
  uNoise: { value: null }, uViewH: { value: 1000 }, uTreeDist: { value: 2600 },
};

export const TIMES = {
  day: { name: 'יום', az: 218, el: 46, sun: [3.1, 2.85, 2.5], sky: [0.62, 0.78, 1.05], gnd: [0.30, 0.29, 0.22], zenith: [0.085, 0.22, 0.60], horizon: [0.62, 0.79, 0.98], glow: [0.55, 0.45, 0.30], haze: 1 / 14500, night: 0 },
  sunset: { name: 'שקיעה', az: 262, el: 7.5, sun: [3.3, 1.45, 0.55], sky: [0.42, 0.42, 0.62], gnd: [0.20, 0.15, 0.13], zenith: [0.075, 0.12, 0.33], horizon: [0.80, 0.47, 0.33], glow: [1.5, 0.62, 0.16], haze: 1 / 12000, night: 0.35 },
  night: { name: 'לילה', az: 150, el: 38, sun: [0.13, 0.17, 0.27], sky: [0.030, 0.042, 0.080], gnd: [0.012, 0.014, 0.022], zenith: [0.0035, 0.006, 0.018], horizon: [0.018, 0.027, 0.055], glow: [0.02, 0.025, 0.035], haze: 1 / 15000, night: 1 },
};

export function setTime(id) {
  const t = TIMES[id], az = (t.az * Math.PI) / 180, el = (t.el * Math.PI) / 180;
  U.uSunDir.value.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
  const set = (u, v) => U[u].value.setRGB(v[0], v[1], v[2], THREE.LinearSRGBColorSpace);
  set('uSun', t.sun); set('uSkyAmb', t.sky); set('uGndAmb', t.gnd);
  set('uZenith', t.zenith); set('uHorizon', t.horizon); set('uGlow', t.glow);
  U.uHaze.value = t.haze; U.uNight.value = t.night;
  return t;
}

export const ATMO = /* glsl */`
uniform vec3 uSunDir, uSun, uSkyAmb, uGndAmb, uZenith, uHorizon, uGlow;
uniform float uHaze, uNight, uTime;
uniform sampler2D uNoise;
vec3 skyColor(vec3 d) {
  float h = clamp(d.y, 0.0, 1.0), t = 1.0 - h; t *= t; t *= t;
  float s = max(dot(d, uSunDir), 0.0), s2 = s * s, s4 = s2 * s2, s16 = s4 * s4 * s4 * s4;
  return mix(uZenith, uHorizon, t) + uGlow * (0.30 * s4 * (0.35 + 0.65 * t) + 0.55 * s16 * s16);
}
float hazeAmount(float dist) { float x = dist * uHaze; return 1.0 - exp(-x * sqrt(x)); }
vec3 hazeColor(vec3 v) { return skyColor(normalize(vec3(v.x, 0.02 * length(v.xz), v.z))); }
vec3 lambert(vec3 n, float shade) {
  return uSun * max(dot(n, uSunDir), 0.0) * shade + mix(uGndAmb, uSkyAmb, n.y * 0.5 + 0.5);
}
float cloudShade(vec2 xz) {
  float n = texture2D(uNoise, (xz + vec2(uTime * 9.0, uTime * 4.0)) * 0.000085).r;
  return 1.0 - 0.55 * smoothstep(0.54, 0.68, n) * (1.0 - uNight);
}
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
`;
export const OUT = /* glsl */`
#include <tonemapping_fragment>
#include <colorspace_fragment>
`;

export function atmoMaterial(opts) {
  const { uniforms = {}, ...rest } = opts;
  const m = new THREE.ShaderMaterial(rest);
  Object.assign(m.uniforms, U, uniforms);   // keep references, no cloning
  return m;
}

// Vertex-lit material for anything built from coloured triangles outdoors
export const solidMaterial = (extra = {}) => atmoMaterial({
  vertexColors: true, ...extra,
  vertexShader: /* glsl */`${ATMO}
    varying vec3 vC; varying vec4 vF;
    void main() {
      vec4 w = modelMatrix * vec4(position, 1.0);
      vec3 n = normalize(mat3(modelMatrix) * normal), v = w.xyz - cameraPosition;
      vC = color * lambert(n, 1.0);
      vF = vec4(hazeColor(v), hazeAmount(length(v)));
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: /* glsl */`
    varying vec3 vC; varying vec4 vF;
    void main() { gl_FragColor = vec4(mix(vC, vF.rgb, vF.a), 1.0); ${OUT} }`,
});

// Tileable noise: r = large blobs, g = fine grain, ba = slopes used for waves and bumps
export function makeNoiseTexture() {
  const S = 256, h = new Float32Array(S * S), g = new Float32Array(S * S), w = new Float32Array(S * S);
  const tile = (x, y, f, o) => {        // periodic noise, by walking a torus of blended copies
    const u = x / S, v = y / S, n = (a, b) => noise(a * f + o, b * f - o);
    const su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
    return (n(u, v) * (1 - su) + n(u - 1, v) * su) * (1 - sv) + (n(u, v - 1) * (1 - su) + n(u - 1, v - 1) * su) * sv;
  };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    h[i] = tile(x, y, 4, 1) * 0.55 + tile(x, y, 9, 5) * 0.28 + tile(x, y, 19, 9) * 0.17;
    g[i] = tile(x, y, 26, 13) * 0.5 + tile(x, y, 61, 17) * 0.5;
    w[i] = tile(x, y, 8, 21) * 0.5 + tile(x, y, 17, 27) * 0.3 + tile(x, y, 34, 31) * 0.2;
  }
  const d = new Uint8Array(S * S * 4), at = (a, x, y) => a[((y + S) % S) * S + ((x + S) % S)];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = (y * S + x) * 4, b = (v) => Math.max(0, Math.min(255, 127.5 + v * 127.5));
    d[i] = b(h[i / 4] * 1.25); d[i + 1] = b(g[i / 4] * 1.4);
    d[i + 2] = b((at(w, x + 1, y) - at(w, x - 1, y)) * 7); d[i + 3] = b((at(w, x, y + 1) - at(w, x, y - 1)) * 7);
  }
  const t = new THREE.DataTexture(d, S, S);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  U.uNoise.value = t;
  return t;
}

export function makeSky() {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), atmoMaterial({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: /* glsl */`varying vec3 vD;
      void main() { vD = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = p.xyww; gl_Position.z = p.w * 0.999999; }`,
    fragmentShader: /* glsl */`${ATMO} varying vec3 vD;
      void main() {
        vec3 d = normalize(vD), col = skyColor(d);
        float s = max(dot(d, uSunDir), 0.0);
        if (d.y > 0.015) {                           // thin high cloud
          vec2 p = d.xz / (d.y + 0.12);
          float n = texture2D(uNoise, p * 0.11 + uTime * 0.0004).r * 0.65 + texture2D(uNoise, p * vec2(0.42, 0.27)).r * 0.35;
          float k = smoothstep(0.50, 0.78, n) * smoothstep(0.015, 0.25, d.y) * 0.55;
          col = mix(col, uSkyAmb * 0.55 + uSun * (0.16 + 0.35 * pow(s, 6.0)), k);
        }
        if (uNight > 0.5) {                          // stars
          vec3 a = abs(d); vec2 q = a.y > a.x && a.y > a.z ? d.xz / a.y : a.x > a.z ? d.zy / a.x + 7.0 : d.xy / a.z + 13.0;
          vec2 g = q * 95.0, id = floor(g), f = fract(g) - 0.5; float h = hash(id);
          if (h > 0.965) { vec2 o = (vec2(hash(id + 3.1), hash(id + 7.7)) - 0.5) * 0.6; col += vec3(0.9, 0.95, 1.1) * smoothstep(0.16, 0.0, length(f - o)) * (h - 0.955) * 22.0 * smoothstep(0.0, 0.25, d.y); }
        }
        float disc = uNight > 0.5 ? smoothstep(0.99982, 0.99990, s) : smoothstep(0.99984, 0.99994, s);
        col += disc * (uNight > 0.5 ? vec3(1.6, 1.65, 1.7) : uSun * 9.0);
        gl_FragColor = vec4(col, 1.0); ${OUT}
      }`,
  }));
  m.frustumCulled = false; m.renderOrder = 5;
  return m;
}

function puffTexture() {
  const S = 128, d = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = (x / S) * 2 - 1, v = (y / S) * 2 - 1, r = Math.hypot(u, v);
    const n = noise(u * 1.7 + 3, v * 1.7) * 0.55 + noise(u * 3.6, v * 3.6 + 9) * 0.25 + noise(u * 7, v * 7) * 0.08;
    const a = Math.max(0, Math.min(1, (1 - r) * 1.45 + n * 0.7 - 0.12)), i = (y * S + x) * 4;
    d[i] = d[i + 1] = d[i + 2] = Math.max(0, Math.min(255, 170 + n * 120)); d[i + 3] = 255 * a * a * (3 - 2 * a) * Math.max(0, Math.min(1, (1 - r) * 3));
  }
  const t = new THREE.DataTexture(d, S, S);
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

// Cumulus built from soft camera-facing puffs. Puffs fade out as you fly into them,
// which keeps the pixel cost low exactly when they would fill the view.
export class Clouds {
  constructor() {
    const r = mulberry(9), puffs = [];
    for (let i = 0; i < 46; i++) {
      const x = (r() - 0.5) * 21000, z = (r() - 0.5) * 21000, base = 1150 + r() * 380, n = 5 + Math.floor(r() * 7), w = 260 + r() * 420;
      for (let k = 0; k < n; k++) {
        const a = r() * 6.283, d = Math.sqrt(r()) * w, up = Math.pow(1 - d / w, 1.2);
        const s = 150 + r() * 130 + up * 190;
        puffs.push({ x: x + Math.cos(a) * d * 1.4, y: base + s * 0.42 + up * r() * 260, z: z + Math.sin(a) * d, s, f: r(), h: up });
      }
    }
    this.puffs = puffs; this.n = puffs.length; this.timer = 0;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(this.n * 4), 4); this.b = new THREE.InstancedBufferAttribute(new Float32Array(this.n * 2), 2);
    g.setAttribute('iA', this.a); g.setAttribute('iB', this.b);
    g.instanceCount = this.n;
    this.mesh = new THREE.Mesh(g, atmoMaterial({
      transparent: true, depthWrite: false, uniforms: { uPuff: { value: puffTexture() } },
      vertexShader: /* glsl */`${ATMO} attribute vec4 iA; attribute vec2 iB; varying vec2 vUv; varying vec4 vF; varying float vA, vL;
        void main() {
          vec3 v = iA.xyz - cameraPosition; float d = length(v); vec3 f = v / d;
          vA = smoothstep(iA.w * 0.45, iA.w * 1.9, d) * 0.92;
          vec3 r = normalize(cross(f, vec3(0.0, 1.0, 0.0)) + vec3(1e-4, 0.0, 0.0)), u = cross(r, f);
          float a = iB.x * 6.283, ca = cos(a), sa = sin(a);
          vec2 q = position.xy; vUv = vec2(q.x * ca - q.y * sa, q.x * sa + q.y * ca) * 0.5 + 0.5;
          vL = clamp(0.35 + q.y * 0.42 + iB.y * 0.4, 0.0, 1.0);
          vF = vec4(hazeColor(v), hazeAmount(d * 0.8));
          vec3 p = iA.xyz + (r * q.x + u * q.y * 0.78) * iA.w * step(0.001, vA);
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */`${ATMO} uniform sampler2D uPuff; varying vec2 vUv; varying vec4 vF; varying float vA, vL;
        void main() {
          vec4 t = texture2D(uPuff, vUv); float a = t.a * vA; if (a < 0.01) discard;
          float l = clamp(vL + (t.r - 0.66) * 0.7, 0.0, 1.0);
          vec3 col = uSkyAmb * (0.38 + 0.26 * l) + uSun * (0.05 + 0.33 * l * l);
          gl_FragColor = vec4(mix(col, vF.rgb, vF.a), a); ${OUT}
        }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 10;
    this.update(new THREE.Vector3(), 1);
  }
  update(eye, dt) {
    if ((this.timer -= dt) > 0) return;        // re-sort back to front twice a second
    this.timer = 0.5;
    for (const p of this.puffs) p.d = (p.x - eye.x) ** 2 + (p.y - eye.y) ** 2 + (p.z - eye.z) ** 2;
    this.puffs.sort((p, q) => q.d - p.d);
    this.puffs.forEach((p, i) => { this.a.setXYZW(i, p.x, p.y, p.z, p.s); this.b.setXY(i, p.f, p.h); });
    this.a.needsUpdate = this.b.needsUpdate = true;
  }
}

// Runway, street and warning lights. `papi` > 0 makes the light switch red/white by viewing angle.
export function makeLights(list) {
  const n = list.length, g = new THREE.BufferGeometry();
  const p = new Float32Array(n * 3), col = new Float32Array(n * 3), s = new Float32Array(n * 3);
  list.forEach((l, i) => { p.set([l.x, l.y, l.z], i * 3); col.set(l.color, i * 3); s.set([l.size, l.papi || 0, l.day ?? 0.15], i * 3); });
  g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('aColor', new THREE.BufferAttribute(col, 3)); g.setAttribute('aS', new THREE.BufferAttribute(s, 3));
  const m = new THREE.Points(g, atmoMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`${ATMO} uniform float uViewH; attribute vec3 aColor, aS; varying vec4 vC;
      void main() {
        vec3 v = position - cameraPosition; float d = length(v);
        vec3 c = aColor;
        if (aS.y > 0.0) c = mix(vec3(1.0, 0.04, 0.02), vec3(1.0, 0.95, 0.85), smoothstep(aS.y - 0.0008, aS.y + 0.0008, asin(-v.y / d)));
        float px = aS.x * projectionMatrix[1][1] * uViewH * 0.5 / d, k = clamp(px / 3.0, 0.0, 1.0);
        vC = vec4(c, mix(aS.z, 1.0, uNight) * mix(0.38, 1.0, k * k) * (1.0 - hazeAmount(d) * 0.8));
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(px * 3.0, 3.0, 40.0);
      }`,
    fragmentShader: /* glsl */`varying vec4 vC;
      void main() { float r = length(gl_PointCoord - 0.5) * 2.0; float a = max(0.0, 1.0 - r); a = a * a * 0.7 + smoothstep(0.45, 0.2, r); gl_FragColor = vec4(vC.rgb * 1.6, a * vC.a); ${OUT} }`,
  }));
  m.frustumCulled = false; m.renderOrder = 8;
  return m;
}
