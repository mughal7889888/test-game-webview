export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const easeInOut = (t) => t * t * t * (t * (t * 6 - 15) + 10);
/** Frame-rate independent smoothing factor. */
export const damp = (rate, dt) => 1 - Math.exp(-rate * dt);

/** Small deterministic PRNG so the world is identical on every device. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const perm = new Uint8Array(512);
{
  const r = rng(1337);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
}
const GX = new Float32Array(16).map((_, i) => Math.cos((i / 16) * Math.PI * 2));
const GY = new Float32Array(16).map((_, i) => Math.sin((i / 16) * Math.PI * 2));

/** 2D gradient noise in roughly -1..1. */
export function noise2(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10);
  const v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
  const X = xi & 255, Y = yi & 255;
  const g = (ix, iy, dx, dy) => {
    const h = perm[perm[ix & 255] + (iy & 255)] & 15;
    return GX[h] * dx + GY[h] * dy;
  };
  const a = g(X, Y, xf, yf), b = g(X + 1, Y, xf - 1, yf);
  const c = g(X, Y + 1, xf, yf - 1), d = g(X + 1, Y + 1, xf - 1, yf - 1);
  return 1.5 * lerp(lerp(a, b, u), lerp(c, d, u), v);
}

export function fbm(x, y, octaves = 4) {
  let s = 0, a = 0.5;
  for (let i = 0; i < octaves; i++) {
    s += a * noise2(x, y);
    x = x * 2.03 + 17.1; y = y * 2.03 + 9.7; a *= 0.5;
  }
  return s;
}

export function ridged(x, y, octaves = 4) {
  let s = 0, a = 0.5;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(noise2(x, y));
    s += a * n * n;
    x = x * 2.07 + 31.7; y = y * 2.07 + 5.3; a *= 0.5;
  }
  return s;
}
