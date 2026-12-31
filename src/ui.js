// In-world interface: the menu board, the message line, and full-view fades. All text is Hebrew (RTL).
import * as THREE from '../vendor/three.module.js';

const FONT = '"Segoe UI", "Noto Sans Hebrew", "Noto Sans", Arial, sans-serif';
const C = { bg: '#0b2f3a', card: '#134654', cardHi: '#1b6073', line: '#2b7388', on: '#f26a21', text: '#ffffff', soft: '#a9d2dd' };

export const MISSIONS = [
  { id: 'free', title: 'טיסה חופשית', sub: 'המראה מהמסלול, עם הדרכה' },
  { id: 'rings', title: 'מסלול הטבעות', sub: '14 טבעות סביב האי, נגד השעון' },
  { id: 'landing', title: 'אתגר נחיתה', sub: 'הובל את המטוס למסלול וקבל ציון' },
  { id: 'hill', title: 'משדה ההר', sub: 'מסלול קצר בגבעות, יעד: המפרץ' },
];
export const OPTIONS = [
  { id: 'time', label: 'שעה', values: [['day', 'יום'], ['sunset', 'שקיעה'], ['night', 'לילה']] },
  { id: 'wind', label: 'רוח', values: [['calm', 'רגועה'], ['breeze', 'קלה'], ['strong', 'חזקה']] },
  { id: 'control', label: 'היגוי', values: [['easy', 'קל'], ['real', 'מציאותי']] },
  { id: 'comfort', label: 'צמצום סחרחורת', values: [['on', 'פעיל'], ['off', 'כבוי']] },
  { id: 'sound', label: 'צליל', values: [['on', 'פעיל'], ['off', 'כבוי']] },
];

function board(w, h, mw, order) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(mw, (mw * h) / w), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
  mesh.renderOrder = order;
  const g = cv.getContext('2d'); g.direction = 'rtl'; g.textBaseline = 'middle';
  return { cv, g, tex, mesh };
}
const rr = (g, x, y, w, h, r, fill, stroke, lw = 3) => { g.beginPath(); g.roundRect(x, y, w, h, r); if (fill) { g.fillStyle = fill; g.fill(); } if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw; g.stroke(); } };

export class Menu {
  constructor(settings) {
    this.settings = settings; this.W = 1100; this.H = 900;
    Object.assign(this, board(this.W, this.H, 0.68, 100));
    this.mesh.position.set(0, 0.0, -0.72); this.mesh.visible = false; this.hover = null; this.running = false; this.inXR = false; this.best = {};
    this.items = [];
  }
  get open() { return this.mesh.visible; }
  show(on) { this.mesh.visible = on; this.hover = null; if (on) this.draw(); }
  #layout() {
    const it = [], W = this.W, pad = 44;
    MISSIONS.forEach((m, i) => { const w = (W - pad * 2 - 20) / 2; it.push({ id: 'go:' + m.id, x: i % 2 ? pad : pad + w + 20, y: 124 + Math.floor(i / 2) * 138, w, h: 122, m }); });
    OPTIONS.forEach((o, r) => { let x = W - pad - 268; const y = 424 + r * 72, w = 210; for (const [v, label] of o.values) { it.push({ id: `set:${o.id}:${v}`, x: x - w, y, w, h: 58, label, on: this.settings[o.id] === v }); x -= w + 14; } });
    const b = [['resume', 'המשך'], ['restart', 'התחלה מחדש'], ['exit', this.inXR ? 'יציאה מ-VR' : 'למסך הפתיחה']], bw = (W - pad * 2 - 40) / 3;
    b.forEach(([id, label], i) => { if (id !== 'exit' && !this.running) return; it.push({ id, x: W - pad - bw - i * (bw + 20), y: 800, w: bw, h: 68, label, btn: true }); });
    this.items = it;
  }
  draw() {
    this.#layout(); const { g, W, H } = this, pad = 44; g.clearRect(0, 0, W, H);
    rr(g, 4, 4, W - 8, H - 8, 40, C.bg, C.line, 4);
    g.textAlign = 'right'; g.fillStyle = C.text; g.font = `800 52px ${FONT}`; g.fillText('לאן טסים?', W - pad, 68);
    g.textAlign = 'left'; g.font = `500 28px ${FONT}`; g.fillStyle = C.soft; g.fillText('כוון ולחץ על ההדק', pad, 70);
    for (const o of this.items) {
      const hi = this.hover === o.id;
      if (o.m) {
        rr(g, o.x, o.y, o.w, o.h, 22, hi ? C.on : C.card, hi ? '#ffd9c2' : C.line);
        g.textAlign = 'right'; g.fillStyle = C.text; g.font = `700 38px ${FONT}`; g.fillText(o.m.title, o.x + o.w - 26, o.y + 42);
        g.font = `500 26px ${FONT}`; g.fillStyle = hi ? '#fff' : C.soft; g.fillText(o.m.sub, o.x + o.w - 26, o.y + 86);
        const best = this.best[o.m.id]; if (best) { g.textAlign = 'left'; g.font = `700 26px ${FONT}`; g.fillStyle = hi ? '#fff' : '#ffc79f'; g.fillText(best, o.x + 24, o.y + 42); }
      } else {
        rr(g, o.x, o.y, o.w, o.h, 18, o.on ? C.on : hi ? C.cardHi : C.card, hi ? '#ffd9c2' : o.on ? C.on : C.line);
        g.textAlign = 'center'; g.fillStyle = C.text; g.font = `${o.on || o.btn ? 700 : 500} 30px ${FONT}`; g.fillText(o.label, o.x + o.w / 2, o.y + o.h / 2 + 1);
      }
    }
    g.textAlign = 'right'; g.fillStyle = C.soft; g.font = `600 30px ${FONT}`; OPTIONS.forEach((o, r) => g.fillText(o.label, W - pad, 424 + r * 72 + 29));
    this.tex.needsUpdate = true;
  }
  // uv of the pointed-at spot, or null -> item id under it
  at(uv) { if (!uv) return null; const x = uv.x * this.W, y = (1 - uv.y) * this.H; return this.items.find((o) => x > o.x && x < o.x + o.w && y > o.y && y < o.y + o.h)?.id ?? null; }
  setHover(id) { if (id !== this.hover) { this.hover = id; this.draw(); return true; } return false; }
}

export class Message {
  constructor() { Object.assign(this, board(1200, 200, 0.80, 90)); this.mesh.position.set(0, 0.32, -1.2); this.mesh.visible = false; this.t = 0; this.key = ''; }
  say(text, secs = 4, tone = 'info', sub = '') {
    this.t = secs; const key = text + sub + tone; if (key === this.key && this.mesh.visible) return; this.key = key;
    const { g } = this, W = 1200, H = 200; g.clearRect(0, 0, W, H); g.textAlign = 'center';
    let size = 58; g.font = `700 ${size}px ${FONT}`; while (g.measureText(text).width > W - 110) g.font = `700 ${--size}px ${FONT}`;
    const w = Math.min(W - 8, Math.max(g.measureText(text).width + 110, sub ? 760 : 0));
    rr(g, (W - w) / 2, 8, w, H - 16, 40, tone === 'bad' ? 'rgba(122,24,16,0.88)' : tone === 'good' ? 'rgba(14,96,66,0.88)' : 'rgba(9,40,50,0.82)');
    g.fillStyle = '#fff'; g.fillText(text, W / 2, sub ? 74 : 102);
    if (sub) { let s = 38; g.font = `500 ${s}px ${FONT}`; while (g.measureText(sub).width > w - 70) g.font = `500 ${--s}px ${FONT}`; g.fillStyle = '#d6ecf2'; g.fillText(sub, W / 2, 142); }
    this.tex.needsUpdate = true; this.mesh.visible = true;
  }
  clear() { this.t = 0; }
  update(dt) { if (!this.mesh.visible) return; this.t -= dt; this.mesh.material.opacity = Math.max(0, Math.min(1, this.t * 2 + 1)); if (this.t < -0.5) { this.mesh.visible = false; this.key = ''; } }
}

// Black fade (whole view) and comfort vignette (edges only), both fixed to the head
export class Veil {
  constructor() {
    this.u = { uFade: { value: 0 }, uVig: { value: 0 } };
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(0.4, 32, 24), new THREE.ShaderMaterial({ uniforms: this.u, side: THREE.BackSide, transparent: true, depthTest: false, depthWrite: false,
      vertexShader: 'varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform float uFade, uVig; varying vec3 vD; void main() { float a = acos(clamp(-normalize(vD).z, -1.0, 1.0)); float lim = mix(1.25, 0.52, uVig); gl_FragColor = vec4(0.0, 0.0, 0.0, max(uFade, smoothstep(lim, lim + 0.2, a) * min(1.0, uVig * 4.0) * 0.94)); }' }));
    this.mesh.renderOrder = 80; this.mesh.frustumCulled = false; this.fade = 0; this.vig = 0;
  }
  update(dt, fade, vig) { const k = Math.min(1, dt * 5); this.fade += (fade - this.fade) * k; this.vig += (vig - this.vig) * Math.min(1, dt * 3); this.u.uFade.value = this.fade; this.u.uVig.value = this.vig; this.mesh.visible = this.fade > 0.01 || this.vig > 0.02; }
}
