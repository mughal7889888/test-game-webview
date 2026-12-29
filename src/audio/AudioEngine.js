import { noise, engine, starter, eagleCry, wingBeat, gorgeImpulse, crash, crackle, ENGINE_BASE_RPM } from './synth.js';
import { Music } from './Music.js';
import { clamp } from '../core/math.js';

const KEY = 'himalayan-offroad.volume';
const read = (k) => { try { return localStorage.getItem(`wildroam.${k}`); } catch { return null; } };
const save = (k, v) => { try { localStorage.setItem(`wildroam.${k}`, v ? '1' : '0'); } catch { /* storage blocked */ } };

/** WebAudio mixer. Created on the first user gesture; safe to call before that (calls are ignored). */
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.volume = 0.8;
    this.soundOn = read('sound') !== '0';
    this.musicOn = read('music') !== '0';
    try { const v = parseFloat(localStorage.getItem(KEY)); if (v >= 0 && v <= 1) this.volume = v; } catch { /* storage blocked */ }
  }

  /** Must be called from a user gesture. */
  async unlock() {
    if (this.ctx) return this.ctx.resume();
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return undefined;
    const c = (this.ctx = new Ctx());
    this.master = c.createGain();
    this.master.gain.value = this.volume;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 5;
    this.master.connect(comp).connect(c.destination);
    this.reverb = c.createConvolver();
    this.reverb.buffer = gorgeImpulse(c);
    const wet = c.createGain(); wet.gain.value = 0.5;
    this.sfx = c.createGain();                       // every sound effect; music has its own bus
    this.sfx.gain.value = this.soundOn ? 1 : 0;
    this.sfx.connect(this.master);
    this.reverb.connect(wet).connect(this.sfx);
    const hall = c.createConvolver(); hall.buffer = this.reverb.buffer; hall.connect(this.master);
    this.music = new Music(c, this.master, hall);
    this.music.setLevel(this.musicOn ? 0.55 : 0);

    const white = noise(c, 4, 0, 3), brown = noise(c, 5, 1, 5);
    this.loops = {
      rain: this.#loop(white, 'bandpass', 2600, 0.35),
      wind: this.#loop(brown, 'lowpass', 420, 0.7),
      falls: this.#loop(brown, 'lowpass', 1500, 0.4),
      fallsHiss: this.#loop(white, 'bandpass', 1500, 0.4),
      surf: this.#loop(brown, 'lowpass', 700, 0.5),
      tyres: this.#loop(brown, 'bandpass', 520, 0.8),
      gravel: this.#loop(crackle(c), 'highpass', 900, 0.4),
      splash: this.#loop(white, 'bandpass', 1100, 0.5),
      low: this.#loop(engine(c, 0.35), 'lowpass', 520, 0.6),
      high: this.#loop(engine(c, 1.5), 'lowpass', 1500, 0.6),
    };
    this.samples = { starter: starter(c), eagle: eagleCry(c), wing: wingBeat(c), crash: crash(c, 1), knock: crash(c, 0) };
    return c.resume();
  }

  #loop(buffer, type, freq, q) {
    const s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    s.buffer = buffer; s.loop = true;
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    g.gain.value = 0;
    s.connect(f).connect(g).connect(this.sfx);
    s.start(0, Math.random() * buffer.duration);
    return { s, f, g };
  }

  play(name, { gain = 1, rate = 1, pan = 0, echo = 0 } = {}) {
    if (!this.ctx) return;
    const s = this.ctx.createBufferSource(), g = this.ctx.createGain(), p = this.ctx.createStereoPanner();
    s.buffer = this.samples[name]; s.playbackRate.value = rate; g.gain.value = gain; p.pan.value = clamp(pan, -1, 1);
    s.connect(g).connect(p).connect(this.sfx);
    if (echo) { const e = this.ctx.createGain(); e.gain.value = echo; g.connect(e).connect(this.reverb); }
    s.start();
  }

  #to(param, v, t = 0.12) { param.setTargetAtTime(v, this.ctx.currentTime, t); }

  setVolume(v) {
    this.volume = v;
    try { localStorage.setItem(KEY, String(v)); } catch { /* storage blocked */ }
    if (this.ctx) this.#to(this.master.gain, v, 0.03);
  }

  setSound(on) { this.soundOn = on; save('sound', on); if (this.ctx) this.#to(this.sfx.gain, on ? 1 : 0, 0.03); }
  setMusic(on) { this.musicOn = on; save('music', on); this.music?.setLevel(on ? 0.55 : 0); }

  /** Metal and thud, scaled by how hard the hit was (impulse in N·s). */
  impact(kind, impulse) {
    const k = clamp(impulse / 24000);
    this.play(kind === 'ground' || k < 0.12 ? 'knock' : 'crash', { gain: 0.25 + 0.75 * k, rate: 1.25 - 0.35 * k + Math.random() * 0.1 });
  }

  /** Per-frame ambience from the listener position. */
  ambience(eye, rain, windiness = 0.3) {
    if (!this.ctx) return;
    const L = this.loops, d = Math.hypot(eye.x, eye.y - 25, eye.z + 180);
    const near = 1 / (1 + (d / 55) ** 2);
    this.#to(L.falls.g.gain, near * 0.85, 0.3);
    this.#to(L.falls.f.frequency, 350 + near * 2200, 0.3);
    this.#to(L.fallsHiss.g.gain, near * near * 0.13, 0.3);
    this.#to(L.rain.g.gain, rain * 0.085, 0.5);
    this.#to(L.wind.g.gain, 0.05 + windiness * 0.4, 0.4);
    this.#to(L.surf.g.gain, clamp((eye.z - 130) / 160) * (0.24 + 0.12 * Math.sin(this.ctx.currentTime * 0.55)), 0.4);
  }

  vehicle(sim, inside) {
    if (!this.ctx) return;
    const L = this.loops, on = sim.engineOn ? 1 : 0, load = Math.max(sim.input.throttle, sim.input.reverse) * (sim.enabled ? 1 : 0), rate = sim.rpm / ENGINE_BASE_RPM;
    const r = clamp((sim.rpm - 800) / 3200);
    this.#to(L.low.s.playbackRate, rate, 0.05); this.#to(L.high.s.playbackRate, rate, 0.05);
    this.#to(L.low.g.gain, on * (0.42 - 0.12 * r), 0.09);
    this.#to(L.high.g.gain, on * (0.04 + 0.22 * load + 0.14 * r), 0.09);
    this.#to(L.low.f.frequency, (inside ? 300 : 520) + 500 * load, 0.1);
    this.#to(L.high.f.frequency, (inside ? 650 : 1300) + 2200 * load * (0.4 + r), 0.1);
    const v = Math.abs(sim.speed);
    let grounded = 0, wet = 0, slip = 0, loose = 0;
    for (const w of sim.wheels) if (w.contact) { grounded += 0.25; if (w.surface.wet > 0.8) wet += 0.25; else if (w.surface.type !== 'wood') loose += w.surface.type === 'mud' ? 0.1 : 0.25; slip = Math.max(slip, w.slip); }
    this.#to(L.tyres.g.gain, grounded * clamp(v / 14) * 0.5 + slip * 0.10 * grounded, 0.08);
    this.#to(L.tyres.f.frequency, 260 + v * 45, 0.1);
    this.#to(L.gravel.g.gain, loose * clamp(v / 10 + slip * 0.6) * 0.34, 0.06);
    this.#to(L.gravel.s.playbackRate, 0.7 + clamp(v / 22) * 0.8, 0.1);
    this.#to(L.splash.g.gain, wet * clamp(v / 8) * 0.38, 0.05);
  }

  silenceVehicle() { if (this.ctx) for (const k of ['low', 'high', 'tyres', 'gravel', 'splash']) this.#to(this.loops[k].g.gain, 0, 0.1); }
  suspend() { this.ctx?.suspend(); }
  resume() { this.ctx?.resume(); }
}
