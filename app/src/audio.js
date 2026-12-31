// All sound is synthesised: engine, wind, stall horn, wheels, chimes. No audio files.
import { clamp } from './world.js';

export class Audio {
  constructor() { this.ctx = null; this.on = true; }
  // must be called from a user gesture
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    const x = (this.ctx = new C()), g = (v, to) => { const n = x.createGain(); n.gain.value = v; n.connect(to); return n; };
    this.master = g(0, x.destination);
    const noise = x.createBuffer(1, x.sampleRate * 3, x.sampleRate), d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noise = noise;
    const loop = () => { const s = x.createBufferSource(); s.buffer = noise; s.loop = true; s.start(0, Math.random() * 3); return s; };
    const filt = (type, f, q, to) => { const n = x.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; n.connect(to); return n; };
    // engine: firing-order pulses with a few detuned harmonics, through a cabin-like low-pass
    this.engGain = g(0.0, this.master); this.engLp = filt('lowpass', 500, 0.8, this.engGain);
    const shape = x.createWaveShaper(), curve = new Float32Array(257); for (let i = 0; i < 257; i++) curve[i] = Math.tanh((i / 128 - 1) * 2.4); shape.curve = curve; shape.connect(this.engLp);
    this.osc = [[0.5, 'sawtooth', 0.30], [1, 'sawtooth', 0.42], [1.006, 'square', 0.14], [2, 'triangle', 0.24], [3.01, 'sawtooth', 0.08]].map(([mul, type, vol]) => { const o = x.createOscillator(); o.type = type; o.connect(g(vol, shape)); o.start(); return { o, mul }; });
    this.engNoise = g(0.05, this.engLp); loop().connect(filt('bandpass', 240, 0.6, this.engNoise));
    // prop wash and wind
    this.windGain = g(0, this.master); this.windF = filt('bandpass', 500, 0.45, this.windGain); loop().connect(this.windF);
    this.hissGain = g(0, this.master); loop().connect(filt('highpass', 2600, 0.3, this.hissGain));
    this.rollGain = g(0, this.master); this.rollF = filt('lowpass', 130, 1.2, this.rollGain); loop().connect(this.rollF);
    // stall horn
    this.hornGain = g(0, this.master); const h = x.createOscillator(); h.type = 'square'; h.frequency.value = 880; h.connect(filt('bandpass', 1100, 2, this.hornGain)); h.start();
    this.flapGain = g(0, this.master); const fm = x.createOscillator(); fm.type = 'sawtooth'; fm.frequency.value = 210; fm.connect(filt('lowpass', 900, 1, this.flapGain)); fm.start();
  }
  update(ac, active, outside) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, set = (p, v, k = 0.06) => p.setTargetAtTime(v, t, k), V = ac.ias, live = active && !ac.crashed;
    set(this.master.gain, this.on && active ? 0.62 : 0, 0.12);
    const f = (ac.rpm / 60) * 2; for (const { o, mul } of this.osc) set(o.frequency, f * mul, 0.04);
    set(this.engLp.frequency, (outside ? 900 : 260) + ac.power * (outside ? 1500 : 620) + ac.rpm * 0.05); set(this.engGain.gain, live ? 0.10 + ac.power * 0.17 : 0);
    const w = clamp((V - 8) / 75, 0, 1.3); set(this.windGain.gain, live ? w * w * 0.42 : 0); set(this.windF.frequency, 260 + V * 9); set(this.hissGain.gain, live ? w * w * 0.045 : 0);
    set(this.rollGain.gain, live && ac.onGround ? clamp(ac.wheelSpeed / 30, 0, 1) * 0.8 : 0); set(this.rollF.frequency, 70 + ac.wheelSpeed * 5);
    const lim = 0.215 + (ac.flap || 0) * -0.01; set(this.hornGain.gain, live && !ac.onGround && V > 14 && ac.alpha > lim ? 0.13 : 0, 0.02);
    set(this.flapGain.gain, live && Math.abs(ac.flap - ac.input.flaps) > 0.01 ? 0.05 : 0, 0.03);
  }
  #tone(freq, at, len, vol, type = 'sine') { const x = this.ctx, o = x.createOscillator(), g = x.createGain(), t = x.currentTime + at; o.type = type; o.frequency.value = freq; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0008, t + len); o.connect(g).connect(x.destination); o.start(t); o.stop(t + len + 0.05); }
  #burst(freq, len, vol, type = 'bandpass') { const x = this.ctx, s = x.createBufferSource(), f = x.createBiquadFilter(), g = x.createGain(), t = x.currentTime; s.buffer = this.noise; f.type = type; f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(freq * 0.4, t + len); f.Q.value = 1.2; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + len); s.connect(f).connect(g).connect(x.destination); s.start(t, Math.random()); s.stop(t + len); }
  play(name, k = 1) {
    if (!this.ctx || !this.on) return;
    if (name === 'ring') { this.#tone(880, 0, 0.5, 0.16); this.#tone(1318, 0.07, 0.7, 0.14); }
    else if (name === 'miss') { this.#tone(300, 0, 0.3, 0.14, 'triangle'); this.#tone(220, 0.12, 0.4, 0.14, 'triangle'); }
    else if (name === 'good') [659, 784, 988, 1318].forEach((f, i) => this.#tone(f, i * 0.09, 0.8, 0.12));
    else if (name === 'click') this.#tone(620, 0, 0.07, 0.10, 'triangle');
    else if (name === 'hover') this.#tone(420, 0, 0.04, 0.035, 'triangle');
    else if (name === 'touch') { this.#burst(1500, 0.22, 0.10 + k * 0.12); this.#burst(110, 0.30, 0.25 + k * 0.4, 'lowpass'); }
    else if (name === 'crash') { this.#burst(900, 1.0, 0.7, 'lowpass'); this.#burst(90, 1.6, 0.9, 'lowpass'); }
  }
}
