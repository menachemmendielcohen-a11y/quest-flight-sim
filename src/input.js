// Reads Quest controllers, keyboard/mouse or a gamepad and turns them into flight controls and actions.
import * as THREE from '../vendor/three.module.js';
import { clamp } from './world.js';

const dead = (v, d = 0.13) => (Math.abs(v) < d ? 0 : (v - Math.sign(v) * d) / (1 - d));
const _q = new THREE.Quaternion(), _v = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);

export class Input {
  constructor(dom) {
    this.keys = new Set(); this.actions = []; this.look = { yaw: 0, pitch: 0 }; this.pointer = new THREE.Vector2(9, 9);
    this.hands = { left: this.#hand(), right: this.#hand() }; this.kb = { pitch: 0, roll: 0, yaw: 0 }; this.padWas = [];
    addEventListener('keydown', (e) => {
      if (e.target.closest?.('button, a, summary') && (e.code === 'Space' || e.code === 'Enter')) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      if (e.repeat) return; this.keys.add(e.code);
      const a = { KeyM: 'menu', Escape: 'menu', KeyC: 'camera', KeyF: 'flapsDown', KeyV: 'flapsUp', KeyR: 'restart', KeyH: 'recenter' }[e.code]; if (a) this.actions.push(a);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code)); addEventListener('blur', () => this.keys.clear());
    let drag = null, moved = 0;
    dom.addEventListener('pointerdown', (e) => { drag = [e.clientX, e.clientY]; moved = 0; dom.setPointerCapture(e.pointerId); });
    dom.addEventListener('pointermove', (e) => {
      this.pointer.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2);
      if (drag) { const dx = e.clientX - drag[0], dy = e.clientY - drag[1]; moved += Math.abs(dx) + Math.abs(dy); this.look.yaw += dx * 0.004; this.look.pitch = clamp(this.look.pitch + dy * 0.004, -1.3, 1.3); drag = [e.clientX, e.clientY]; }
    });
    dom.addEventListener('pointerup', () => { drag = null; if (moved < 8) this.actions.push('click'); });
  }
  #hand() { return { present: false, pos: new THREE.Vector3(), quat: new THREE.Quaternion(), rayPos: new THREE.Vector3(), rayQuat: new THREE.Quaternion(), grip: false, trigger: 0, was: {}, ref: new THREE.Quaternion(), refZ: 0, ref0: 0, haptic: null, buzz: 0 }; }

  // Fills `out` (the aircraft's input block). `rigQuat` turns tracking space into cockpit space.
  update(dt, out, { frame, refSpace, session, rigQuat, menuOpen }) {
    if (session && frame && refSpace) this.#xr(dt, out, frame, refSpace, session, rigQuat, menuOpen);
    else { for (const h of Object.values(this.hands)) h.present = false; this.#desktop(dt, out, menuOpen); }
  }

  #xr(dt, out, frame, refSpace, session, rigQuat, menuOpen) {
    const { left, right } = this.hands; left.present = right.present = false;
    let L = null, R = null;
    for (const src of session.inputSources) {
      const h = this.hands[src.handedness]; if (!h || !src.gamepad) continue;
      const ray = frame.getPose(src.targetRaySpace, refSpace), pose = src.gripSpace ? frame.getPose(src.gripSpace, refSpace) : ray; if (!pose) continue;
      h.present = true; h.pos.copy(pose.transform.position); h.quat.copy(pose.transform.orientation);
      if (ray) { h.rayPos.copy(ray.transform.position); h.rayQuat.copy(ray.transform.orientation); }
      const gp = src.gamepad, b = (i) => gp.buttons[i]?.value ?? 0, ax = gp.axes.length >= 4 ? 2 : 0;
      const s = { x: gp.axes[ax] ?? 0, y: gp.axes[ax + 1] ?? 0, trigger: b(0), grip: b(1) > (h.grip ? 0.35 : 0.55), stick: b(3) > 0.5, a: b(4) > 0.5, b: b(5) > 0.5 };
      const hit = (k) => { const now = !!s[k], was = !!h.was[k]; h.was[k] = now; return now && !was; };
      h.trigger = s.trigger; h.haptic = gp.hapticActuators?.[0] ?? null;
      const trig = s.trigger > (h.was.trigOn ? 0.4 : 0.6), pressed = trig && !h.was.trigOn; h.was.trigOn = trig;
      if (pressed) this.actions.push('select:' + src.handedness);
      if (src.handedness === 'left') { if (hit('b')) this.actions.push('menu'); if (hit('a')) this.actions.push('camera'); if (hit('stick')) this.actions.push('recenter'); }
      else { if (hit('b')) this.actions.push('flapsUp'); if (hit('a')) this.actions.push('flapsDown'); if (hit('stick')) this.actions.push('recenter'); }
      s.gripOn = s.grip && !h.grip; h.grip = s.grip;
      if (src.handedness === 'left') L = s; else R = s;
    }
    if (menuOpen) { left.grip = right.grip = false; return; }
    // right hand: hold the grip and tilt the wrist like a real stick, or use the thumbstick
    let pitch = 0, roll = 0;
    if (R) {
      const q = _q.copy(rigQuat).multiply(right.quat);
      if (R.gripOn) right.ref.copy(q);
      if (right.grip) {
        const t = _v.copy(UP).applyQuaternion(q.multiply(_q2.copy(right.ref).invert()));
        pitch = clamp(dead(Math.atan2(t.z, Math.hypot(t.y, t.x)) / 0.50, 0.05), -1, 1); roll = clamp(dead(Math.atan2(t.x, t.y) / 0.62, 0.05), -1, 1);
        out.trim = clamp(out.trim + dead(R.y, 0.4) * dt * 0.35, -1, 1);
      } else { pitch = dead(R.y); roll = dead(R.x); pitch *= 0.35 + 0.65 * Math.abs(pitch); roll *= 0.35 + 0.65 * Math.abs(roll); }
    }
    const k = Math.min(1, dt * 14); out.pitch += (pitch - out.pitch) * k; out.roll += (roll - out.roll) * k;
    // left hand: hold the grip and slide forward/back for throttle, or push the thumbstick
    let yaw = 0;
    if (L) {
      const z = _v.copy(left.pos).applyQuaternion(rigQuat).z;
      if (L.gripOn) { left.refZ = z; left.ref0 = out.throttle; }
      if (left.grip) out.throttle = clamp(left.ref0 + (left.refZ - z) / 0.20, 0, 1);
      else out.throttle = clamp(out.throttle - dead(L.y, 0.25) * dt * 0.75, 0, 1);
      yaw = dead(L.x, 0.18);
    }
    out.yaw += (yaw * Math.abs(yaw) ** 0.4 - out.yaw) * k;
    out.brake = Math.max(L?.trigger ?? 0, R?.trigger ?? 0); if (out.brake < 0.1) out.brake = 0;
  }

  #desktop(dt, out, menuOpen) {
    if (menuOpen) return;
    const K = (...c) => c.some((k) => this.keys.has(k)), ax = (neg, pos) => (pos ? 1 : 0) - (neg ? 1 : 0);
    const go = (cur, to, up = 2.4, back = 4.5) => cur + clamp(to - cur, -dt * (to === 0 || to * cur < 0 ? back : up), dt * (to === 0 || to * cur < 0 ? back : up));
    this.kb.pitch = go(this.kb.pitch, ax(K('ArrowUp'), K('ArrowDown'))); this.kb.roll = go(this.kb.roll, ax(K('ArrowLeft'), K('ArrowRight'))); this.kb.yaw = go(this.kb.yaw, ax(K('KeyA', 'KeyQ'), K('KeyD', 'KeyE')));
    let { pitch, roll, yaw } = this.kb, brake = K('KeyB', 'Space') ? 1 : 0, thr = ax(K('KeyS', 'PageDown'), K('KeyW', 'PageUp')) * 0.55;
    const gp = [...(navigator.getGamepads?.() ?? [])].find((g) => g && g.mapping === 'standard');
    if (gp) {
      const b = (i) => gp.buttons[i]?.value ?? 0, hit = (i, a) => { const n = b(i) > 0.5; if (n && !this.padWas[i]) this.actions.push(a); this.padWas[i] = n; };
      pitch = clamp(pitch + dead(gp.axes[3]), -1, 1); roll = clamp(roll + dead(gp.axes[2]), -1, 1); yaw = clamp(yaw + dead(gp.axes[0]), -1, 1); thr -= dead(gp.axes[1], 0.25) * 0.75; brake = Math.max(brake, b(6), b(7));
      hit(0, 'flapsDown'); hit(1, 'flapsUp'); hit(2, 'camera'); hit(9, 'menu');
    }
    out.pitch = pitch; out.roll = roll; out.yaw = yaw; out.brake = brake; out.throttle = clamp(out.throttle + thr * dt, 0, 1);
    out.trim = clamp(out.trim + ax(K('BracketLeft'), K('BracketRight')) * dt * 0.35, -1, 1);
  }

  buzz(strength, ms = 40, only = null) {
    const now = performance.now();
    for (const [n, h] of Object.entries(this.hands)) { if (!h.present || !h.haptic || (only && only !== n) || (now < h.buzz && strength < 0.6)) continue; h.buzz = now + ms * 0.9; try { h.haptic.pulse(clamp(strength, 0, 1), ms)?.catch?.(() => {}); } catch { /* no haptics */ } }
  }
  take() { return this.actions.splice(0); }
}
const _q2 = new THREE.Quaternion();
