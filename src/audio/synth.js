/** Offline sound synthesis: every sample is generated here, so there are no audio downloads or licences. */
import { rng, clamp } from '../core/math.js';

function buffer(ctx, seconds, fill) {
  const b = ctx.createBuffer(1, Math.floor(seconds * ctx.sampleRate), ctx.sampleRate);
  fill(b.getChannelData(0), ctx.sampleRate);
  return b;
}

function normalise(d, peak = 0.9) {
  let m = 0;
  for (let i = 0; i < d.length; i++) m = Math.max(m, Math.abs(d[i]));
  for (let i = 0; i < d.length; i++) d[i] *= peak / (m || 1);
}

/** Seamless noise loop. colour 0 = white, 1 = brown. */
export const noise = (ctx, seconds, colour, seed = 1) => buffer(ctx, seconds, (d) => {
  const r = rng(seed), n = d.length;
  let l = 0;
  const k = colour * 0.985;
  for (let i = -20000; i < n; i++) { l = l * k + (r() * 2 - 1) * (1 - k * 0.9); if (i >= 0) d[i] = l; }
  const f = 4000;
  for (let i = 0; i < f; i++) { const t = i / f; d[i] = d[i] * t + d[n - f + i] * (1 - t); }
  for (let i = 0; i < f; i++) d[n - f + i] *= 1;
  normalise(d);
});

export const ENGINE_BASE_RPM = 1500;

/** Four-cylinder diesel loop: decaying firing pulses with per-cylinder variation, wrapped to loop cleanly. */
export const engine = (ctx, bright) => {
  const pulses = 32, spacing = 60 / ENGINE_BASE_RPM / 2;
  return buffer(ctx, pulses * spacing, (d, sr) => {
    const r = rng(12), n = d.length, cyl = [1, 0.82, 0.94, 0.76];
    for (let p = 0; p < pulses; p++) {
      const at = Math.floor(p * spacing * sr + (r() - 0.5) * 18), amp = cyl[p % 4] * (0.93 + r() * 0.14);
      const modes = [[52, 26, 1], [104, 34, 0.75], [171, 48, 0.5], [318, 75, 0.30 * bright], [640, 130, 0.17 * bright], [1480, 260, 0.09 * bright]];
      for (let i = 0; i < sr * 0.13; i++) {
        const t = i / sr;
        let s = 0;
        for (const [f, dec, a] of modes) s += Math.sin(6.2832 * f * t) * Math.exp(-dec * t) * a;
        s += (r() * 2 - 1) * Math.exp(-140 * t) * 0.28 * bright;
        d[(at + i + n) % n] += s * amp;
      }
    }
    for (let i = 0; i < n; i++) d[i] = Math.tanh(d[i] * 1.1);
    normalise(d);
  });
};

/** Starter motor whirr, three compressions, then the engine catching and settling. */
export const starter = (ctx) => buffer(ctx, 2.3, (d, sr) => {
  const r = rng(4);
  let ph = 0, fire = 0, lp = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / sr, crank = t < 1.05;
    let s = 0;
    if (crank) {
      const load = 0.5 + 0.5 * Math.sin(6.2832 * 6.4 * t), f = 235 - 75 * load;
      ph += f / sr;
      s = ((ph % 1) - 0.5) * 0.45 + Math.sin(6.2832 * ph * 3) * 0.18 + (r() * 2 - 1) * 0.10;
      s *= (0.55 + 0.45 * load) * clamp(t * 40) * clamp((1.05 - t) * 25);
      if (t < 0.03) s += (r() * 2 - 1) * 0.8 * (1 - t / 0.03);
    }
    if (t > 0.86) {
      const u = t - 0.86, rpm = 400 + 2000 * Math.min(1, u * 3.5) - 1300 * clamp((u - 0.35) * 2);
      fire += rpm / 60 * 2 / sr;
      const q = fire % 1;
      s += (Math.sin(6.2832 * 62 * q * 0.03) + Math.exp(-q * 7) * (r() * 2 - 1) * 0.5 + Math.sin(q * 6.2832 * 2) * Math.exp(-q * 4)) * 0.75 * clamp(u * 8) * clamp((2.3 - t) * 3);
    }
    lp += (s - lp) * 0.35;
    d[i] = lp;
  }
  normalise(d);
});

/** A golden eagle's thin, falling "kee-ya" calls. */
export const eagleCry = (ctx) => buffer(ctx, 1.9, (d, sr) => {
  const r = rng(6), calls = [[0, 0.62, 1], [0.66, 0.38, 0.7], [1.08, 0.34, 0.6], [1.46, 0.30, 0.42]];
  for (const [at, len, amp] of calls) {
    let ph = 0;
    for (let i = 0; i < len * sr; i++) {
      const t = i / (len * sr), f = 2350 + 900 * Math.sin(Math.min(1, t * 5) * 1.57) - 1250 * t ** 1.3 + Math.sin(t * len * 6.2832 * 31) * 70;
      ph += f / sr;
      const e = Math.min(1, t * 14) * (1 - t) ** 1.2;
      const s = Math.sin(6.2832 * ph) + 0.42 * Math.sin(12.566 * ph) + 0.2 * Math.sin(18.85 * ph) + (r() * 2 - 1) * 0.22;
      d[Math.floor(at * sr) + i] += s * e * amp;
    }
  }
  normalise(d);
});

export const wingBeat = (ctx) => buffer(ctx, 0.34, (d, sr) => {
  const r = rng(2);
  let l = 0;
  for (let i = 0; i < d.length; i++) { const t = i / d.length; l += ((r() * 2 - 1) - l) * (0.05 + 0.10 * Math.sin(t * 3.14)); d[i] = l * Math.sin(t * 3.14159) ** 2; }
  void sr;
  normalise(d);
});

/** Convolution impulse for the gorge echo. */
export const gorgeImpulse = (ctx) => {
  const b = ctx.createBuffer(2, ctx.sampleRate * 2.6, ctx.sampleRate);
  for (let c = 0; c < 2; c++) { const r = rng(20 + c), d = b.getChannelData(c); let l = 0; for (let i = 0; i < d.length; i++) { const t = i / d.length; l += ((r() * 2 - 1) - l) * 0.35; d[i] = l * (1 - t) ** 3.2; } }
  return b;
};

/** Collision: a chassis thud with ringing sheet metal (metal = 1), or a dull knock for stones and landings (0). */
export const crash = (ctx, metal) => buffer(ctx, metal ? 1.1 : 0.4, (d, sr) => {
  const r = rng(31 + metal), modes = [[58, 9, 1], [92, 13, 0.7], [310, 16, 0.32 * metal], [742, 13, 0.24 * metal], [1190, 17, 0.17 * metal], [2130, 22, 0.12 * metal], [3370, 26, 0.07 * metal]];
  let lp = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / sr;
    let s = 0;
    for (const [f, k, a] of modes) s += Math.sin(6.2832 * f * t * (1 - 0.12 * t)) * Math.exp(-k * t) * a;
    lp += ((r() * 2 - 1) - lp) * (0.16 + 0.5 * metal * Math.exp(-9 * t));
    s += lp * (Math.exp(-22 * t) * 1.3 + metal * 0.35 * Math.exp(-6 * t) * (r() < 0.12 ? 1 : 0.35));
    d[i] = Math.tanh(s * 1.4) * Math.min(1, (d.length - i) / 900);
  }
  normalise(d);
});

/** Loop of tiny stone clicks for tyres on gravel and hard ground. */
export const crackle = (ctx) => buffer(ctx, 2.2, (d, sr) => {
  const r = rng(77), n = d.length;
  for (let k = 0; k < 620; k++) {
    const at = Math.floor(r() * n), a = r() ** 3, f = 1400 + r() * 4200, len = Math.floor(sr * (0.002 + r() * 0.007));
    for (let i = 0; i < len; i++) d[(at + i) % n] += Math.sin((6.2832 * f * i) / sr) * Math.exp((-5 * i) / len) * a;
  }
  normalise(d);
});
