// Flight dynamics of a light low-wing aircraft (about 720 kg, 200 hp).
// Every wing/tail panel gets its own local airflow, lift, drag and stall, so roll damping,
// adverse yaw, spins, ground roll and propwash all come out of the same model.
// Axes: body x = right, y = up, z = backwards (nose is -z). SI units. No rendering, no DOM.
import { Vector3, Quaternion } from '../vendor/three.module.js';
import { clamp, lerp, smooth } from './world.js';

export const KT = 1.943844;   // m/s -> knots
export const FT = 3.28084;    // m -> feet
const G = 9.81, RHO0 = 1.225, DT = 1 / 240;
const MASS = 720;
const IX = 1250, IY = 2000, IZ = 950;          // pitch, yaw, roll inertia
const POWER = 118000, THRUST0 = 2650;          // useful shaft power, static thrust
const DISC = 2.7;                              // propeller disc area
export const WHEEL_R = 0.19;

const S = Math.sin((5 * Math.PI) / 180), C = Math.cos((5 * Math.PI) / 180);
// pos, area, normal, slope a, zero-lift offset a0, stall angle, ctl effect
const SURFACES = [
  { id: 'wri', p: [1.25, -0.28, 0.07], area: 2.9, n: [-S, C, 0], a: 4.75, a0: 0.085, st: 0.28, flap: 1 },
  { id: 'wli', p: [-1.25, -0.28, 0.07], area: 2.9, n: [S, C, 0], a: 4.75, a0: 0.085, st: 0.28, flap: 1 },
  { id: 'wro', p: [3.05, -0.16, 0.09], area: 2.35, n: [-S, C, 0], a: 4.75, a0: 0.073, st: 0.30, ail: -1 },
  { id: 'wlo', p: [-3.05, -0.16, 0.09], area: 2.35, n: [S, C, 0], a: 4.75, a0: 0.073, st: 0.30, ail: 1 },
  { id: 'tail', p: [0, 0.18, 3.75], area: 2.1, n: [0, 1, 0], a: 3.9, a0: 0, st: 0.30, wash: 0.75, tail: 1 },
  { id: 'fin', p: [0, 0.72, 3.8], area: 1.15, n: [1, 0, 0], a: 2.9, a0: 0, st: 0.34, wash: 0.6, fin: 1 },
];
const WHEELS = [
  { p: [0, -1.18, -1.5], k: 24000, c: 2600, nose: true },
  { p: [1.1, -1.2, 0.36], k: 40000, c: 5200 },
  { p: [-1.1, -1.2, 0.36], k: 40000, c: 5200 },
];
// body points that must never touch anything
const HARD = [[0, 0.1, -2.75], [0, -0.45, -1.2], [0, -0.45, 0.6], [0, 0.12, 4.1], [0, 1.45, 4.1], [0, 1.1, 0.3], [4.05, -0.05, 0.4], [-4.05, -0.05, 0.4]];

export class Aircraft {
  constructor(world) {
    this.world = world;
    this.pos = new Vector3(); this.quat = new Quaternion();
    this.vel = new Vector3(); this.omega = new Vector3();   // omega in body axes
    this.prevPos = new Vector3(); this.prevQuat = new Quaternion();
    this.input = { pitch: 0, roll: 0, yaw: 0, throttle: 0, brake: 0, flaps: 0, trim: 0 }; // pitch + = pull, roll/yaw + = right
    this.easy = true;
    this.wind = new Vector3(); this.turbulence = 0;
    this.gust = new Vector3(); this.gustRoll = 0; this.time = 0;
    this.events = [];
    this.reset({ x: 0, y: 500, z: 0, heading: 0, speed: 60 });
  }

  reset({ x, y, z, heading = 0, speed = 0, throttle = 0, flaps = 0, ground = false, pitch = 0 }) {
    const h = (-heading * Math.PI) / 180;
    this.quat.setFromAxisAngle(new Vector3(0, 1, 0), h).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), pitch));
    this.pos.set(x, ground ? this.world.groundAt(x, z) + 1.115 : y, z);
    this.vel.set(-Math.sin(h) * speed, 0, -Math.cos(h) * speed);
    this.omega.set(0, 0, 0);
    this.prevPos.copy(this.pos); this.prevQuat.copy(this.quat);
    Object.assign(this.input, { pitch: 0, roll: 0, yaw: 0, throttle, brake: 0, flaps, trim: 0 });
    this.power = throttle; this.rpm = 700 + throttle * 1900;
    this.flap = flaps; this.ctl = { e: 0, a: 0, r: 0 };
    this.eInt = 0; this.cl = 0.3; this.acc = 0;
    this.onGround = ground; this.wheelsDown = ground ? 3 : 0; this.airTime = 0; this.groundTime = ground ? 10 : 0;
    this.crashed = null; this.tas = this.ias = speed; this.alpha = 0; this.beta = 0; this.g = 1; this.stall = 0;
    this.gust.set(0, 0, 0); this.gustRoll = 0; this.compress = [0.09, 0.09, 0.09]; this.wheelSpeed = 0;
    this.events.length = 0;
    this.#telemetry();
  }

  // Advances by dt with a fixed internal step; prevPos/pos + alphaT let the renderer interpolate.
  update(dt) {
    this.acc += Math.min(dt, 0.1);
    while (this.acc >= DT) {
      this.prevPos.copy(this.pos); this.prevQuat.copy(this.quat);
      if (!this.crashed) this.step(DT);
      this.acc -= DT;
    }
    this.blend = this.acc / DT;
    this.#telemetry();
  }

  step(dt) {
    const { pos, quat, vel, omega, input } = this;
    this.time += dt;
    const rho = RHO0 * Math.exp(-pos.y / 9000);
    const inv = _q.copy(quat).conjugate();
    const ground = this.world.groundAt(pos.x, pos.z), agl = pos.y - ground;

    // ----- moving air -----
    const windScale = lerp(0.35, 1, smooth(2, 90, agl));
    this.#gusts(dt, agl);
    const air = _air.copy(this.wind).multiplyScalar(windScale).add(this.gust);
    const vb = _vb.copy(vel).sub(air).applyQuaternion(inv);   // airspeed in body axes
    const V = Math.max(0.1, vb.length());
    this.tas = V; this.ias = V * Math.sqrt(rho / RHO0);
    this.alpha = V > 3 ? Math.atan2(-vb.y, -vb.z) : 0;
    this.beta = V > 3 ? Math.asin(clamp(vb.x / V, -1, 1)) : 0;

    // ----- engine -----
    this.power += clamp(input.throttle - this.power, -dt * 1.1, dt * 0.9);
    const p = 0.035 + 0.965 * this.power;
    const fwd = Math.max(0, -vb.z);
    const P = POWER * p * Math.pow(rho / RHO0, 1.1);
    let thrust = P / Math.sqrt(fwd * fwd + (POWER / THRUST0) ** 2);
    thrust -= (1 - p) * 0.075 * fwd * fwd;                       // windmilling propeller drag
    const rpm = 650 + 1750 * Math.sqrt(p) * (0.86 + 0.14 * p) + fwd * 3.6;
    this.rpm += (Math.min(rpm, 2780) - this.rpm) * Math.min(1, dt * 3.5);
    const slip = thrust > 0 ? Math.sqrt(fwd * fwd + (2 * thrust) / (rho * DISC)) - fwd : 0;

    // ----- controls -----
    this.#fly(dt, V);
    this.flap += clamp(input.flaps - this.flap, -dt * 0.35, dt * 0.35);
    const { e, a, r } = this.ctl;

    const F = _F.set(0, 0, -thrust), M = _M.set(0, 0, this.easy ? 0 : (P / 270) * 0.12);

    // ----- wing and tail panels -----
    const span = Math.max(0.05, (agl - 0.3) / 8.1), ge = (16 * span) ** 2, induced = ge / (1 + ge);
    const downwash = (2 * this.cl) / (Math.PI * 5.9);
    let clSum = 0, sepSum = 0;
    for (const s of SURFACES) {
      const [x, y, z] = s.p, [nx, ny] = s.n;
      // airflow at this panel: v + omega x r
      let ux = vb.x + omega.y * z - omega.z * y;
      let uy = vb.y + omega.z * x - omega.x * z;
      let uz = vb.z + omega.x * y - omega.y * x;
      if (s.wash) uz -= slip * s.wash;
      if (!s.tail && !s.fin) uy += this.gustRoll * x;
      const w = -(ux * nx + uy * ny), f = -uz, v2 = w * w + f * f, sp = Math.sqrt(v2);
      if (sp < 0.5) continue;
      const al = Math.atan2(w, f);
      let eff = al + s.a0, st = s.st, cd0 = 0.0085, k = induced / (Math.PI * 5.9 * 0.8);
      if (s.flap) { eff += 0.155 * this.flap; st += 0.115 * this.flap; cd0 += 0.055 * this.flap * this.flap + 0.012 * this.flap; }
      if (s.ail) { eff += a * s.ail * 0.115; cd0 += 0.004 * a * a; }
      if (s.tail) { eff += -downwash * 0.8 - e * 0.36 + 0.018; k = 0.09; }
      if (s.fin) { eff += -r * 0.3; k = 0.12; }
      const sep = smooth(st, st + 0.12, Math.abs(eff));
      const lin = clamp(s.a * eff, -1.45, 2.05);
      const cl = (1 - sep) * lin + sep * 1.05 * Math.sin(2 * al);
      const cd = (1 - sep) * (cd0 + k * lin * lin) + sep * (0.05 + 1.7 * Math.sin(al) ** 2);
      if (!s.tail && !s.fin) { clSum += cl * 0.25; sepSum += sep * 0.25; }
      const q = 0.5 * rho * sp * s.area;                  // one factor of speed is in w,f below
      const L = q * cl, D = q * cd;
      const fn = L * f + D * w, fz = -L * w + D * f;      // along panel normal, and backwards
      const fx = fn * nx, fy = fn * ny;
      F.x += fx; F.y += fy; F.z += fz;
      M.x += y * fz - z * fy; M.y += z * fx - x * fz; M.z += x * fy - y * fx;
    }
    this.cl += (clSum - this.cl) * Math.min(1, dt * 12);
    this.stall = sepSum;

    // ----- fuselage -----
    const dyn = 0.5 * rho * V;
    const sx = -dyn * 2.4 * vb.x, sy = -dyn * 1.8 * vb.y, sz = -dyn * 0.165 * vb.z;
    F.x += sx; F.y += sy; F.z += sz;
    M.x += -0.25 * sy; M.y += 0.25 * sx;

    // ----- wheels -----
    this.#gear(F, M, inv, dt);
    if (this.crashed) return;

    // ----- integrate -----
    this.g = F.y / (MASS * G);
    const acc = _a.copy(F).applyQuaternion(quat).multiplyScalar(1 / MASS);
    acc.y -= G;
    vel.addScaledVector(acc, dt);
    pos.addScaledVector(vel, dt);
    omega.x += (dt * (M.x - (IZ - IY) * omega.y * omega.z)) / IX;
    omega.y += (dt * (M.y - (IX - IZ) * omega.z * omega.x)) / IY;
    omega.z += (dt * (M.z - (IY - IX) * omega.x * omega.y)) / IZ;
    const h = dt / 2;
    _dq.set(omega.x * h, omega.y * h, omega.z * h, 1).normalize();
    quat.multiply(_dq).normalize();

    // ----- collisions -----
    for (const b of HARD) {
      _p.set(...b).applyQuaternion(quat).add(pos);
      if (_p.y < this.world.groundAt(_p.x, _p.z)) return this.#crash(this.world.isWater(_p.x, _p.z) ? 'water' : 'ground');
    }
    if (agl < 220 && this.world.hitsBuilding(pos.x, pos.y - 0.5, pos.z)) return this.#crash('building');
    const lim = 15000;
    if (Math.abs(pos.x) > lim || Math.abs(pos.z) > lim) this.events.push({ type: 'far' });
    if (pos.y > 4600 && vel.y > 0) vel.y *= 1 - dt * 0.5;
    if (!Number.isFinite(pos.x + quat.x + omega.x)) this.#crash('ground');
  }

  // Pilot inputs -> control surfaces. In easy mode a small autopilot sits in between:
  // the stick asks for a climb angle and a bank angle, and letting go flies straight and level.
  #fly(dt, V) {
    const { input, omega, ctl } = this;
    let e, a, r;
    if (this.easy && this.onGround && V > 18 && input.pitch > 0.05) {
      // rotate to a set nose-up angle instead of over-rotating into a tail strike
      this.#telemetry();
      e = clamp(3.2 * (input.pitch * 0.2 - this.pitch) - 1.6 * omega.x + 0.25, -0.5, 1);
      a = input.roll * 0.4; r = input.yaw;
      this.eInt = 0;
    } else if (this.easy && !this.onGround && V > 12) {
      this.#telemetry();
      const qbar = clamp((55 / V) ** 2, 0.3, 4);
      const phi = this.bank, p = -omega.z, q = omega.x;
      const bankT = input.roll * 1.05;                                   // up to 60 deg
      const pT = clamp(2.4 * (bankT - phi), -1.5, 1.5);
      a = clamp((pT - p) * 0.4 * qbar + pT * 0.32 * Math.sqrt(qbar), -1, 1);
      // trade climb for speed when slow, so holding the stick back ends in a glide, not a stall
      const gammaT = Math.min(input.pitch * (input.pitch > 0 ? 0.42 : 0.5), (V - 30.5 + 3 * this.flap) * 0.05);
      const turn = Math.abs(phi) < 1.3 ? (G / V) * Math.sin(phi) * Math.tan(phi) : 0;
      let qT = clamp(1.7 * (gammaT - this.gamma), -0.45, 0.45) * Math.cos(phi) + clamp(turn, 0, 0.7);
      qT = Math.min(qT, 5 * (0.215 - this.alpha));                       // never pull into a stall
      const err = qT - q;
      this.eInt = clamp(this.eInt + err * dt * 1.6 * qbar, -0.9, 0.9);
      e = clamp(err * 0.75 * qbar + this.eInt, -1, 1);
      r = clamp(input.yaw * 0.6 + this.beta * 2.6 + omega.y * 0.5 + (G / V) * Math.sin(phi) * 0.5, -1, 1);
    } else {
      const expo = (v) => v * (0.45 + 0.55 * v * v);
      // the stick gets heavier with speed: full deflection is only available when slow
      const feel = lerp(0.40, 1, smooth(40, 28, V)) * clamp(66 / Math.max(V, 1), 0.5, 1);
      e = expo(input.pitch) * (input.pitch > 0 ? 1 : 0.8) * feel + input.trim * 0.35 + 0.01;
      a = 0.35 * input.roll + 0.65 * expo(input.roll); r = input.yaw;
      this.eInt = lerp(this.eInt, clamp(e, -0.3, 0.3), Math.min(1, dt * 4));
    }
    const rate = dt * 7;
    ctl.e += clamp(clamp(e, -1, 1) - ctl.e, -rate, rate);
    ctl.a += clamp(clamp(a, -1, 1) - ctl.a, -rate, rate);
    ctl.r += clamp(clamp(r, -1, 1) - ctl.r, -rate, rate);
  }

  #gear(F, M, inv, dt) {
    const { pos, quat, vel, omega, input } = this;
    let down = 0, sink = 0;
    this.wheelSpeed = 0;
    for (let i = 0; i < 3; i++) {
      const w = WHEELS[i];
      const r = _r.set(...w.p).applyQuaternion(quat);
      const gx = pos.x + r.x, gz = pos.z + r.z, gy = pos.y + r.y;
      const gh = this.world.groundAt(gx, gz), depth = gh - gy;
      this.compress[i] = clamp(depth, 0, 0.3);
      if (depth <= 0) continue;
      if (this.world.isWater(gx, gz)) return this.#crash('water');
      down++;
      this.world.normalAt(gx, gz, _n);
      const n = _nv.set(_n[0], _n[1], _n[2]);
      const pv = _pv.copy(omega).applyQuaternion(quat).cross(r).add(vel);
      const vn = pv.dot(n); sink = Math.max(sink, -vn);
      if (-vn > 5.2 || depth > 0.42) return this.#crash(-vn > 9 ? 'ground' : 'hard');
      const N0 = clamp(w.k * depth * n.y - w.c * vn, 0, 42000);
      // rolling direction of this wheel, along the ground
      const steer = w.nose ? (input.yaw * 0.42) / (1 + (this.tas / 14) ** 2) : 0;   // + = right
      const f = _f.set(Math.sin(steer), 0, -Math.cos(steer)).applyQuaternion(quat);
      f.addScaledVector(n, -f.dot(n)).normalize();
      const s = _s.crossVectors(f, n);
      const vf = pv.dot(f), vs = pv.dot(s);
      const paved = this.world.runwayAt(gx, gz, 90) !== null;
      const brake = w.nose ? 0 : input.brake;
      const Ff = -N0 * ((paved ? 0.018 : 0.055) * Math.tanh(vf / 0.25) + brake * 0.5 * Math.tanh(vf / 0.6));
      const Fs = -N0 * (w.nose ? 0.7 : 0.85) * Math.tanh(vs / 0.55);
      this.wheelSpeed = Math.max(this.wheelSpeed, Math.abs(vf));
      this.skid = Math.abs(vs) * N0;
      const W = _w.copy(n).multiplyScalar(N0).addScaledVector(f, Ff).addScaledVector(s, Fs).applyQuaternion(inv);
      const b = _r.set(...w.p);
      F.add(W); M.add(b.cross(W));
    }
    this.wheelsDown = down;
    if (down) {
      if (this.airTime > 0.7) {
        const p = this.world.runwayAt(pos.x, pos.z, 2);
        this.events.push({ type: 'touchdown', sink: Math.max(sink, 0), runway: p, bank: this.bank, speed: this.ias, x: pos.x, z: pos.z });
      }
      this.onGround = true; this.airTime = 0; this.groundTime += dt;
    } else {
      this.airTime += dt;
      if (this.airTime > 0.25 && this.onGround) { this.onGround = false; this.groundTime = 0; this.events.push({ type: 'airborne' }); }
    }
  }

  #gusts(dt, agl) {
    const k = this.turbulence * lerp(0.35, 1, smooth(5, 150, agl));
    const g = this.gust, d = Math.min(1, dt * 0.9), n = Math.sqrt(dt) * k * 1.9;
    if (k === 0) { g.set(0, 0, 0); this.gustRoll = 0; return; }
    g.x += -g.x * d + (Math.random() - 0.5) * n * 2.4;
    g.y += -g.y * d * 1.3 + (Math.random() - 0.5) * n * 2.6;
    g.z += -g.z * d + (Math.random() - 0.5) * n * 2.4;
    this.gustRoll += -this.gustRoll * dt * 2 + (Math.random() - 0.5) * n * 0.55;
  }

  #crash(reason) { if (!this.crashed) { this.crashed = reason; this.events.push({ type: 'crash', reason }); } }

  #telemetry() {
    const { quat, vel } = this;
    const f = _f.set(0, 0, -1).applyQuaternion(quat), u = _s.set(0, 1, 0).applyQuaternion(quat), r = _r.set(1, 0, 0).applyQuaternion(quat);
    this.pitch = Math.asin(clamp(f.y, -1, 1));
    this.bank = Math.atan2(-r.y, u.y);
    this.heading = (Math.atan2(f.x, -f.z) * 180 / Math.PI + 360) % 360;
    this.gamma = Math.atan2(vel.y, Math.max(1, Math.hypot(vel.x, vel.z)));
    this.vs = vel.y;
    this.agl = this.pos.y - this.world.groundAt(this.pos.x, this.pos.z) - 1.1;
  }
}

const _q = new Quaternion(), _dq = new Quaternion();
const [_air, _vb, _F, _M, _a, _p, _r, _nv, _pv, _f, _s, _w] = Array.from({ length: 12 }, () => new Vector3());
const _n = [0, 1, 0];
