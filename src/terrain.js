// The island mesh: 256 chunks with 4 levels of detail, and one baked 4096² colour map.
import * as THREE from '../vendor/three.module.js';
import { N, CELLS, STEP, HALF, SIZE } from './world.js';
import { ATMO, OUT, atmoMaterial, U } from './atmosphere.js';

const Q = 64, CHUNKS = CELLS / Q;   // 64 cells = 1024 m per chunk

function bakeColours(renderer, world, size) {
  const h = new THREE.DataTexture(world.height, N, N, THREE.RedFormat, THREE.FloatType); h.needsUpdate = true;
  const m = new THREE.DataTexture(world.mask, N, N); m.magFilter = m.minFilter = THREE.LinearFilter; m.needsUpdate = true;
  const rt = new THREE.WebGLRenderTarget(size, size, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 8 });
  const mat = new THREE.ShaderMaterial({
    uniforms: { uH: { value: h }, uM: { value: m }, uNoise: U.uNoise }, toneMapped: false,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */`
      precision highp float; precision highp sampler2D;
      uniform sampler2D uH, uM, uNoise; varying vec2 vUv;
      float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      float H(ivec2 i) { return texelFetch(uH, clamp(i, ivec2(0), ivec2(${CELLS})), 0).r; }
      float hAt(vec2 g) { ivec2 i = ivec2(floor(g)); vec2 f = fract(g); return mix(mix(H(i), H(i + ivec2(1, 0)), f.x), mix(H(i + ivec2(0, 1)), H(i + ivec2(1, 1)), f.x), f.y); }
      vec4 nz(vec2 p, float s) { return texture2D(uNoise, p * s); }
      vec3 field(vec2 p, out float edge) {
        vec2 rg = floor(p / 1300.0 + nz(p, 0.0002).rg * 0.5); float a = hash(rg + 5.0) * 3.14159, c = cos(a), s = sin(a);
        p = mat2(c, -s, s, c) * p;
        vec2 sz = mix(vec2(150.0, 90.0), vec2(270.0, 150.0), hash(rg + 9.0));
        vec2 g = p / sz; g.x += hash(vec2(floor(g.y), rg.x)) * 0.8; vec2 id = floor(g), f = fract(g);
        edge = min(min(f.x, 1.0 - f.x) * sz.x, min(f.y, 1.0 - f.y) * sz.y);
        float k = hash(id + rg * 17.0), rows = 0.90 + 0.10 * sin(p.y * 0.55) ;
        vec3 col = k < 0.22 ? vec3(0.43, 0.33, 0.12) : k < 0.40 ? vec3(0.15, 0.25, 0.055) : k < 0.58 ? vec3(0.085, 0.165, 0.035) : k < 0.72 ? vec3(0.23, 0.27, 0.085) : k < 0.86 ? vec3(0.22, 0.145, 0.085) : k < 0.92 ? vec3(0.55, 0.47, 0.05) : vec3(0.11, 0.20, 0.05);
        col = mix(vec3(dot(col, vec3(0.3, 0.6, 0.1))), col, 0.82); return col * rows * (0.62 + 0.3 * hash(id + 3.0));
      }
      void main() {
        vec2 p = (vUv - 0.5) * ${SIZE}.0, g = vUv * ${CELLS}.0;
        float h = hAt(g);
        vec2 sl = vec2(hAt(g + vec2(1, 0)) - hAt(g - vec2(1, 0)), hAt(g + vec2(0, 1)) - hAt(g - vec2(0, 1))) / ${2 * STEP}.0;
        float slope = length(sl);
        vec4 m = texture2D(uM, (g + 0.5) / ${N}.0);
        float n1 = nz(p, 0.0011).r, n2 = nz(p, 0.0071).r, n3 = nz(p, 0.041).g, n = n1 * 0.45 + n2 * 0.35 + n3 * 0.2;
        vec3 grass = mix(vec3(0.060, 0.105, 0.030), vec3(0.150, 0.170, 0.066), smoothstep(0.30, 0.70, n));
        grass = mix(grass, vec3(0.26, 0.23, 0.12), smoothstep(200.0, 620.0, h + (n - 0.5) * 260.0) * 0.75);
        float edge; vec3 fc = field(p, edge);
        float farm = smoothstep(0.13, 0.06, slope) * smoothstep(7.0, 13.0, h) * smoothstep(150.0, 95.0, h) * smoothstep(0.42, 0.50, n1 + smoothstep(500.0, 2200.0, p.y) * 0.20);
        vec3 col = mix(grass, mix(vec3(0.045, 0.085, 0.022), fc * (0.86 + 0.28 * n3), smoothstep(3.0, 6.5, edge)), farm);
        float forest = smoothstep(0.32, 0.55, m.g + (n2 - 0.5) * 0.35);
        col = mix(col, mix(vec3(0.026, 0.050, 0.018), vec3(0.058, 0.088, 0.030), n3), forest);
        float rock = smoothstep(0.55, 0.85, slope + (n2 - 0.5) * 0.35 + smoothstep(430.0, 820.0, h) * 0.45);
        vec3 stone = mix(vec3(0.115, 0.105, 0.095), vec3(0.30, 0.275, 0.245), n2 * 0.6 + n3 * 0.4) * (0.90 + 0.10 * sin(h * 0.045 + n1 * 16.0 + n2 * 5.0));
        col = mix(col, stone, rock);
        float snow = smoothstep(690.0, 830.0, h + (n - 0.5) * 220.0) * smoothstep(1.25, 0.75, slope);
        col = mix(col, vec3(0.80, 0.84, 0.90), snow);
        col = mix(vec3(0.52, 0.44, 0.29) * (0.88 + 0.24 * n3), col, smoothstep(2.6, 5.4, h + (n2 - 0.5) * 3.0));
        float urban = m.b;                                // streets on the same 62 m grid as the towers
        vec2 ct = p - vec2(4300.0, -300.0); bool city = length(ct) < 1300.0;
        vec2 st = abs(fract((city ? ct + 31.0 : p) / (city ? 62.0 : 54.0)) - 0.5) * (city ? 62.0 : 54.0);
        float street = city ? smoothstep(24.0, 25.5, max(st.x, st.y)) : smoothstep(23.0, 24.5, max(st.x, st.y));
        vec3 town = mix(mix(vec3(0.12, 0.15, 0.065), vec3(0.24, 0.225, 0.205), city ? 0.75 : 0.25), vec3(0.062, 0.062, 0.066), street) * (0.85 + 0.3 * n3);
        col = mix(col, town, smoothstep(0.35, 0.6, urban) * step(2.5, h));
        gl_FragColor = vec4(sqrt(clamp(col, 0.0, 1.0)), 1.0);
      }`,
  });
  const scene = new THREE.Scene(); scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat)); scene.children[0].frustumCulled = false;
  const old = renderer.getRenderTarget();
  // roads are drawn on top as ribbons: verge first, then asphalt
  const ribbon = (width, colour) => {
    const p = [], idx = [];
    for (const path of world.roadPaths) for (let i = 0; i < path.length; i++) {
      const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = (-(b[1] - a[1]) / l) * width, nz = ((b[0] - a[0]) / l) * width, k = p.length / 3;
      p.push((path[i][0] + nx) / HALF, (path[i][1] + nz) / HALF, 0, (path[i][0] - nx) / HALF, (path[i][1] - nz) / HALF, 0); if (i) idx.push(k - 2, k - 1, k, k, k - 1, k + 1);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(idx);
    const r = new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.DoubleSide, depthTest: false, uniforms: { c: { value: new THREE.Vector3(...colour.map(Math.sqrt)) } }, vertexShader: 'void main() { gl_Position = vec4(position, 1.0); }', fragmentShader: 'uniform vec3 c; void main() { gl_FragColor = vec4(c, 1.0); }' }));
    r.frustumCulled = false; r.renderOrder = scene.children.length; scene.add(r);
  };
  ribbon(8.5, [0.16, 0.15, 0.095]); ribbon(5.2, [0.062, 0.062, 0.068]);
  renderer.setRenderTarget(rt); renderer.render(scene, new THREE.Camera()); renderer.setRenderTarget(old);
  h.dispose(); m.dispose(); for (const o of scene.children) { o.geometry.dispose(); o.material.dispose(); }
  return rt.texture;
}

const FRAG = /* glsl */`${ATMO}
  uniform sampler2D uAlbedo; varying vec3 vW, vN; varying float vH;
  void main() {
    vec3 v = vW - cameraPosition; float dist = length(v); vec3 d = v / dist, col;
    float shade = cloudShade(vW.xz);
    if (vH > 0.0) {
      vec3 a = texture2D(uAlbedo, vW.xz / ${SIZE}.0 + 0.5).rgb; a *= a;
      vec4 n1 = texture2D(uNoise, vW.xz * 0.021), n2 = texture2D(uNoise, vW.xz * 0.17);
      float close = smoothstep(900.0, 60.0, dist);
      a *= 0.72 + 0.56 * n1.g; a *= mix(1.0, 0.45 + 1.1 * n2.g, close);
      vec3 n = normalize(vN + vec3(n1.b - 0.5, 0.0, n1.a - 0.5) * (0.25 + 0.7 * (1.0 - vN.y)));
      float wet = smoothstep(0.9, 0.0, vH); a *= 1.0 - 0.45 * wet;
      col = a * lambert(n, shade);
    } else {
      vec2 t = vec2(uTime * 0.011, uTime * 0.007);
      vec2 w = (texture2D(uNoise, vW.xz * 0.0045 + t).ba + texture2D(uNoise, vW.zx * 0.019 - t * 2.1).ba + texture2D(uNoise, vW.xz * 0.071 + t * 5.0).ba - 1.5) * 0.24;
      vec3 n = normalize(vec3(w.x, 1.0, w.y));
      float f = 0.02 + 0.98 * pow(1.0 - max(dot(-d, n), 0.0), 5.0); f = min(f, 0.72);
      vec3 r = reflect(d, n); r.y = abs(r.y);
      float depth = clamp(-vH / 16.0, 0.0, 1.0);
      vec3 body = mix(vec3(0.05, 0.27, 0.27), vec3(0.006, 0.045, 0.085), 1.0 - (1.0 - depth) * (1.0 - depth)) * (uSun * 0.28 * shade + uSkyAmb * 0.55);
      col = mix(body, skyColor(r), f);
      float g = max(dot(r, uSunDir), 0.0); g *= g; g *= g; g *= g; g *= g; g *= g; g *= g; g *= g;
      col += uSun * g * 1.6 * shade;
      float foam = smoothstep(-1.7, -0.1, vH + 0.7 * sin(uTime * 0.7 + vH * 3.0 + texture2D(uNoise, vW.xz * 0.006).r * 12.0) - 0.4) * smoothstep(0.42, 0.62, texture2D(uNoise, vW.xz * 0.05 + t * 2.0).g);
      col = mix(col, vec3(0.8) * lambert(vec3(0.0, 1.0, 0.0), shade), foam * 0.75);
    }
    gl_FragColor = vec4(mix(col, hazeColor(v), hazeAmount(dist)), 1.0); ${OUT}
  }`;

export class Terrain {
  constructor(renderer, world, bakeSize = 4096) {
    this.group = new THREE.Group();
    this.albedo = bakeColours(renderer, world, Math.min(bakeSize, renderer.capabilities.maxTextureSize));
    this.lodScale = 1;
    const mat = atmoMaterial({
      uniforms: { uAlbedo: { value: this.albedo } },
      vertexShader: /* glsl */`attribute float aH; varying vec3 vW, vN; varying float vH;
        void main() { vW = (modelMatrix * vec4(position, 1.0)).xyz; vN = normal; vH = aH; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`,
      fragmentShader: FRAG,
    });
    const index = [1, 2, 4, 8].map((s) => this.#index(s));
    this.chunks = [];
    for (let cj = 0; cj < CHUNKS; cj++) for (let ci = 0; ci < CHUNKS; ci++) this.chunks.push(this.#chunk(world, ci, cj, index, mat));
    // open sea out to the horizon
    const far = 90000, g = new THREE.BufferGeometry(), v = [], idx = [];
    const xs = [-far, -30000, -HALF, 0, HALF, 30000, far];
    for (const z of xs) for (const x of xs) v.push(x, 0, z);
    for (let j = 0; j < 6; j++) for (let i = 0; i < 6; i++) { if ((i === 2 || i === 3) && (j === 2 || j === 3)) continue; const k = j * 7 + i; idx.push(k, k + 7, k + 1, k + 1, k + 7, k + 8); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(v.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setAttribute('aH', new THREE.Float32BufferAttribute(new Array(49).fill(-45), 1)); g.setIndex(idx);
    const sea = new THREE.Mesh(g, mat); sea.frustumCulled = false; sea.renderOrder = 2; this.group.add(sea);
  }

  // Grid triangles for one detail level, plus a skirt that hides cracks between levels
  #index(s) {
    const W = Q + 1, out = [], sk = W * W;
    for (let j = 0; j < Q; j += s) for (let i = 0; i < Q; i += s) {
      const a = j * W + i, b = a + s, c = a + s * W, d = c + s;
      out.push(a, c, b, b, c, d);
    }
    const edge = (at, off, flip) => { for (let i = 0; i < Q; i += s) { const a = at(i), b = at(i + s), c = sk + off + i, d = sk + off + i + s; flip ? out.push(a, b, c, b, d, c) : out.push(a, c, b, b, c, d); } };
    edge((i) => i, 0, true); edge((i) => Q * W + i, W, false); edge((i) => i * W, 2 * W, false); edge((i) => i * W + Q, 3 * W, true);
    return new THREE.BufferAttribute(new Uint16Array(out), 1);
  }

  #chunk(world, ci, cj, index, mat) {
    const W = Q + 1, n = W * W + 4 * W, H = world.height;
    const pos = new Float32Array(n * 3), nor = new Int8Array(n * 4), ah = new Float32Array(n);
    let min = 1e9, max = -1e9;
    const put = (k, i, j, drop) => {
      const gi = ci * Q + i, gj = cj * Q + j, h = H[gj * N + gi], y = Math.max(h, 0);
      pos[k * 3] = i * STEP; pos[k * 3 + 1] = y - drop; pos[k * 3 + 2] = j * STEP; ah[k] = h;
      const at = (a, b) => Math.max(0, H[Math.min(CELLS, Math.max(0, b)) * N + Math.min(CELLS, Math.max(0, a))]);
      const dx = at(gi - 1, gj) - at(gi + 1, gj), dz = at(gi, gj - 1) - at(gi, gj + 1), l = Math.hypot(dx, 2 * STEP, dz);
      nor[k * 4] = (dx / l) * 127; nor[k * 4 + 1] = ((2 * STEP) / l) * 127; nor[k * 4 + 2] = (dz / l) * 127;
      min = Math.min(min, y); max = Math.max(max, y);
    };
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) put(j * W + i, i, j, 0);
    for (let i = 0; i < W; i++) { put(W * W + i, i, 0, 25); put(W * W + W + i, i, Q, 25); put(W * W + 2 * W + i, 0, i, 25); put(W * W + 3 * W + i, Q, i, 25); }
    const P = new THREE.BufferAttribute(pos, 3), No = new THREE.BufferAttribute(nor, 4, true), A = new THREE.BufferAttribute(ah, 1);
    const S = Q * STEP, sphere = new THREE.Sphere(new THREE.Vector3(S / 2, (min + max) / 2, S / 2), Math.hypot(S / 2, S / 2, (max - min) / 2 + 25));
    const lods = index.map((ix) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', P); g.setAttribute('normal', No); g.setAttribute('aH', A); g.setIndex(ix); g.boundingSphere = sphere; return g; });
    const mesh = new THREE.Mesh(lods[3], mat);
    mesh.position.set(ci * S - HALF, 0, cj * S - HALF); mesh.updateMatrixWorld(); mesh.matrixAutoUpdate = false; mesh.renderOrder = 1;
    this.group.add(mesh);
    return { mesh, lods, x: mesh.position.x + S / 2, z: mesh.position.z + S / 2, y: max };
  }

  update(eye) {
    const k = this.lodScale;
    for (const c of this.chunks) {
      const d = Math.hypot(Math.max(0, Math.abs(eye.x - c.x) - 512), Math.max(0, eye.y - c.y), Math.max(0, Math.abs(eye.z - c.z) - 512)) / k;
      c.mesh.geometry = c.lods[d < 700 ? 0 : d < 2200 ? 1 : d < 5200 ? 2 : 3];
    }
  }
}
