// Tiny mesh builder: merges coloured primitives into one geometry (one draw call).
import * as THREE from '../vendor/three.module.js';

const _m = new THREE.Matrix4(), _n = new THREE.Matrix3(), _v = new THREE.Vector3(), _c = new THREE.Color();
export const xf = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(sx, sy, sz));

export class Geo {
  constructor() { this.p = []; this.n = []; this.c = []; this.i = []; }
  // colour: hex, a function (x, y, z) => hex evaluated per vertex, or null to keep the geometry's own
  add(g, m = null, color = 0xffffff) {
    const P = g.attributes.position, N = g.attributes.normal, own = color === null && g.attributes.color, base = this.p.length / 3;
    if (m) _n.getNormalMatrix(m);
    for (let k = 0; k < P.count; k++) {
      _v.fromBufferAttribute(P, k); if (m) _v.applyMatrix4(m); this.p.push(_v.x, _v.y, _v.z);
      own ? _c.fromBufferAttribute(own, k) : _c.set(typeof color === 'function' ? color(_v.x, _v.y, _v.z) : color); this.c.push(_c.r, _c.g, _c.b);
      _v.fromBufferAttribute(N, k); if (m) _v.applyMatrix3(_n).normalize(); this.n.push(_v.x, _v.y, _v.z);
    }
    if (g.index) for (const q of g.index.array) this.i.push(base + q); else for (let k = 0; k < P.count; k++) this.i.push(base + k);
    return this;
  }
  box(w, h, d, x, y, z, color, rx = 0, ry = 0, rz = 0) { return this.add(new THREE.BoxGeometry(w, h, d), xf(x, y, z, rx, ry, rz), color); }
  cyl(r0, r1, h, x, y, z, color, rx = 0, ry = 0, rz = 0, seg = 14, open = false) { return this.add(new THREE.CylinderGeometry(r0, r1, h, seg, 1, open), xf(x, y, z, rx, ry, rz), color); }
  ball(r, x, y, z, color, sx = 1, sy = 1, sz = 1, seg = 12) { return this.add(new THREE.SphereGeometry(r, seg, Math.ceil(seg * 0.7)), xf(x, y, z, 0, 0, 0, sx, sy, sz), color); }
  // rod between two points
  rod(a, b, r, color, seg = 8) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), l = d.length();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.divideScalar(l));
    return this.add(new THREE.CylinderGeometry(r, r, l, seg), new THREE.Matrix4().compose(A.add(B).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)), color);
  }
  quad(a, b, c, d, color) {          // counter-clockwise corners
    const A = new THREE.Vector3(...a), n = new THREE.Vector3(...b).sub(A).cross(new THREE.Vector3(...d).sub(A)).normalize(), k = this.p.length / 3;
    _c.set(color);
    for (const q of [a, b, c, d]) { this.p.push(...q); this.n.push(n.x, n.y, n.z); this.c.push(_c.r, _c.g, _c.b); }
    this.i.push(k, k + 1, k + 2, k, k + 2, k + 3); return this;
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i); g.computeBoundingSphere();
    return g;
  }
}

// Skin a sequence of rings (arrays of [x,y,z], same length). Faces point along
// (ring-to-ring direction) x (direction of travel round the ring). `skip(ring, k)` leaves holes.
export function loft(rings, { closed = true, capStart = false, capEnd = false, skip = null } = {}) {
  const n = rings[0].length, p = [], idx = [];
  for (const r of rings) for (const q of r) p.push(...q);
  const m = closed ? n : n - 1;
  for (let s = 0; s < rings.length - 1; s++) for (let k = 0; k < m; k++) {
    if (skip && skip(s, k)) continue;
    const a = s * n + k, b = s * n + ((k + 1) % n), c = a + n, d = b + n;
    idx.push(a, c, b, b, c, d);
  }
  const cap = (s, flip) => {
    const base = p.length / 3, r = rings[s], c = [0, 0, 0];
    for (const q of r) { p.push(...q); c[0] += q[0] / n; c[1] += q[1] / n; c[2] += q[2] / n; }
    p.push(...c);
    for (let k = 0; k < n; k++) { const a = base + k, b = base + ((k + 1) % n); flip ? idx.push(a, base + n, b) : idx.push(a, b, base + n); }
  };
  if (capStart) cap(0, false);
  if (capEnd) cap(rings.length - 1, true);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
