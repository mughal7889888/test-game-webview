/**
 * Pure-data terrain: height grid, trail and surface masks.
 * No rendering code, so the same object drives the mesh, the physics heightfield,
 * vegetation placement, cameras and the Node unit tests.
 */
import { WORLD, FALLS, BRIDGE, FORD_Z, TRAIL_POINTS, TRAIL_HALF_WIDTH, riverX, riverLevel, riverHalfWidth, riverRim } from './layout.js';
import { clamp, lerp, smoothstep, fbm, noise2, ridged } from '../core/math.js';

export const CONTROL_SIZE = 1024;
const N = WORLD.cells + 1;

function catmullLoop(points, spacing) {
  const n = points.length, raw = [];
  for (let i = 0; i < n; i++) {
    const [a, b, c, d] = [-1, 0, 1, 2].map((k) => points[(i + k + n) % n]);
    for (let s = 0; s < 40; s++) {
      const t = s / 40, t2 = t * t, t3 = t2 * t;
      raw.push([0, 1].map((k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t2 + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t3)));
    }
  }
  // resample to even spacing
  const out = [];
  let acc = 0;
  for (let i = 0; i < raw.length; i++) {
    const p = raw[i], q = raw[(i + 1) % raw.length];
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    while (acc < L) {
      out.push([lerp(p[0], q[0], acc / L), lerp(p[1], q[1], acc / L)]);
      acc += spacing;
    }
    acc -= L;
  }
  return out;
}

function baseHeight(x, z) {
  const hills = fbm(x * 0.0085, z * 0.0085, 4) * 15 + fbm(x * 0.045 + 40, z * 0.045, 3) * 2.2;
  const inland = smoothstep(262, 205, z + noise2(x * 0.015, 3.3) * 14);
  let h = lerp(-15, lerp(4.5, 32, smoothstep(205, -70, z)) + hills * lerp(0.3, 1, smoothstep(210, 120, z)), inland);

  // northern escarpment the river falls from
  const ax = Math.abs(x);
  const edge = FALLS.z + 4 - ax * 0.05 + noise2(x * 0.03, 7.7) * 9 * smoothstep(12, 50, ax);
  const wall = smoothstep(edge + 7 + ax * 0.12, edge - 7 - ax * 0.12, z);
  h += wall * (FALLS.top + 1.5 - 32 + ridged(x * 0.02, z * 0.02, 3) * 14 * smoothstep(10, 45, ax));
  h += smoothstep(-225, -384, z) * (45 + ridged(x * 0.011, z * 0.011, 4) * 90);
  // flanks close the valley in
  h += smoothstep(175, 350, ax + noise2(z * 0.012, 1.1) * 26) * (35 + ridged(x * 0.012 + 9, z * 0.012, 4) * 105) * lerp(0.25, 1, smoothstep(250, 90, z)) * inland;
  return h;
}

export class TerrainData {
  constructor() {
    this.heights = new Float32Array(N * N);
    this.trail = [];
    /** r trail strength, g signed lateral offset (m), b puddle, a canopy */
    this.control = new Float32Array(CONTROL_SIZE * CONTROL_SIZE * 4);
  }

  /** Runs in slices so a loading bar can update. */
  async build(onProgress = () => {}) {
    const H = this.heights, { cell, half } = WORLD;
    for (let j = 0; j < N; j++) {
      const z = j * cell - half;
      for (let i = 0; i < N; i++) {
        const x = i * cell - half;
        H[j * N + i] = this.#carveRiver(x, z, baseHeight(x, z));
      }
      if (j % 48 === 0) await onProgress((j / N) * 0.6);
    }
    this.#buildTrail();
    await onProgress(0.7);
    this.#flattenTrail();
    await onProgress(0.8);
    this.#buildControl();
    await onProgress(1);
    return this;
  }

  #carveRiver(x, z, h) {
    const d = Math.abs(x - riverX(z)), w0 = riverHalfWidth(z), w1 = riverRim(z);
    if (d >= w1) return h;
    const bed = riverLevel(z) - 1.5 * (1 - smoothstep(w0 * 0.3, w0, d) * 0.8);
    if (h < bed) return h;
    let t = smoothstep(w0, w1, d + noise2(x * 0.09, z * 0.09) * 2.4);
    t = lerp(t, smoothstep(0.1, 0.75, t), 0.6);          // steeper gorge walls
    const ledges = noise2(x * 0.16, z * 0.16) * 2.2 * t * (1 - t) * 4;
    return lerp(bed, h, t) + ledges;
  }

  #buildTrail() {
    const spacing = 1.5;
    const pts = catmullLoop(TRAIL_POINTS, spacing);
    const n = pts.length;
    const t = pts.map(([x, z]) => ({ x, z, y: this.heightAt(x, z), bridge: false, pin: null }));
    const rim = (this.heightAt(BRIDGE.x0 - 4, BRIDGE.z) + this.heightAt(BRIDGE.x1 + 4, BRIDGE.z)) / 2;
    this.deckY = rim + 0.6;
    for (const p of t) {
      if (Math.abs(p.z - BRIDGE.z) < 4 && p.x > BRIDGE.x0 - 3 && p.x < BRIDGE.x1 + 3) {
        p.pin = this.deckY;
        p.bridge = p.x > BRIDGE.x0 && p.x < BRIDGE.x1;
      } else if (Math.abs(p.z - FORD_Z) < 12 && Math.abs(p.x - riverX(p.z)) < riverHalfWidth(p.z)) {
        p.pin = riverLevel(p.z) - 0.34;
        p.ford = true;
      }
    }
    // smooth the profile, keeping bridge and ford heights pinned
    let y = Float64Array.from(t, (p) => p.pin ?? p.y);
    for (let k = 0; k < 420; k++) {
      const q = y.slice();
      for (let i = 0; i < n; i++) {
        if (t[i].pin !== null) continue;
        const avg = (y[(i + n - 1) % n] + y[(i + 1) % n]) / 2;
        q[i] = lerp(y[i], avg, 0.9) + (t[i].y - y[i]) * 0.0015;
      }
      y = q;
    }
    // cap the gradient so every section is drivable
    const maxStep = 0.2 * spacing;
    for (let pass = 0; pass < 6; pass++) {
      for (let k = 0; k < n * 2; k++) {
        const i = pass % 2 ? (n * 2 - 1 - k) % n : k % n, prev = pass % 2 ? (i + 1) % n : (i + n - 1) % n;
        if (t[i].pin === null) y[i] = clamp(y[i], y[prev] - maxStep, y[prev] + maxStep);
      }
    }
    for (let i = 0; i < n; i++) {
      const a = t[(i + n - 1) % n], b = t[(i + 1) % n], L = Math.hypot(b.x - a.x, b.z - a.z);
      t[i].y = y[i];
      t[i].tx = (b.x - a.x) / L;
      t[i].tz = (b.z - a.z) / L;
    }
    this.trail = t;
    // spatial hash for nearest-trail queries
    this.hash = new Map();
    this.hashCell = 16;
    t.forEach((p, i) => {
      const k = `${Math.floor(p.x / 16)},${Math.floor(p.z / 16)}`;
      if (!this.hash.has(k)) this.hash.set(k, []);
      this.hash.get(k).push(i);
    });
  }

  /** Nearest trail info within ~16 m, or null. `side` is the signed lateral offset. */
  nearestTrail(x, z) {
    const cx = Math.floor(x / 16), cz = Math.floor(z / 16);
    let best = -1, bd = 1e9;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const l = this.hash.get(`${cx + a},${cz + b}`);
      if (l) for (const i of l) {
        const d = (this.trail[i].x - x) ** 2 + (this.trail[i].z - z) ** 2;
        if (d < bd) { bd = d; best = i; }
      }
    }
    if (best < 0) return null;
    const p = this.trail[best], n = this.trail.length;
    const dx = x - p.x, dz = z - p.z;
    const along = dx * p.tx + dz * p.tz;
    const side = dx * -p.tz + dz * p.tx;
    const q = this.trail[(best + (along > 0 ? 1 : n - 1)) % n];
    return { index: best, dist: Math.abs(along) > 1.6 ? Math.sqrt(bd) : Math.abs(side), side, y: lerp(p.y, q.y, clamp(Math.abs(along) / 1.5)), bridge: p.bridge, ford: !!p.ford, p };
  }

  #flattenTrail() {
    const H = this.heights, { cell, half } = WORLD;
    const seen = new Uint8Array(N * N), R = 15;
    for (const s of this.trail) {
      const i0 = Math.max(0, Math.floor((s.x - R + half) / cell)), i1 = Math.min(N - 1, Math.ceil((s.x + R + half) / cell));
      const j0 = Math.max(0, Math.floor((s.z - R + half) / cell)), j1 = Math.min(N - 1, Math.ceil((s.z + R + half) / cell));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const k = j * N + i;
        if (seen[k]) continue;
        seen[k] = 1;
        const x = i * cell - half, z = j * cell - half;
        const t = this.nearestTrail(x, z);
        if (!t) continue;
        if (t.bridge) { H[k] = Math.min(H[k], this.deckY - 0.45 + Math.max(0, t.dist - 3.4) * 0.7); continue; }      // keep the banks out of the deck
        const w = 1 - smoothstep(TRAIL_HALF_WIDTH + 0.9, 13, t.dist);
        const bumps = noise2(x * 0.32, z * 0.32) * 0.13 + noise2(x * 0.11, z * 0.11) * 0.16;
        const nearBridge = Math.abs(z - BRIDGE.z) < 9 && x > BRIDGE.x0 - 9 && x < BRIDGE.x1 + 9;
        H[k] = lerp(H[k], t.y + (nearBridge ? 0 : bumps * (t.ford ? 0.4 : 1)) + 0.05 * smoothstep(1.5, 3.5, t.dist), w);
      }
    }
  }

  #buildControl() {
    const S = CONTROL_SIZE, C = this.control, px = WORLD.size / S;
    for (let j = 0; j < S; j++) {
      const z = (j + 0.5) * px - WORLD.half;
      for (let i = 0; i < S; i++) {
        const x = (i + 0.5) * px - WORLD.half, k = (j * S + i) * 4;
        const forest = smoothstep(-0.45, 0.25, fbm(x * 0.012 + 70, z * 0.012, 3)) * smoothstep(6, 26, Math.abs(x - riverX(z)) - riverHalfWidth(z));
        C[k + 3] = forest;
        C[k + 1] = 8;
        const t = this.nearestTrail(x, z);
        if (!t || t.dist > 13) continue;
        C[k + 3] = forest * smoothstep(2, 12, t.dist);
        if (t.bridge) continue;
        C[k] = 1 - smoothstep(TRAIL_HALF_WIDTH - 0.9, TRAIL_HALF_WIDTH + 1.7, t.dist + noise2(x * 0.5, z * 0.5) * 0.7);
        C[k + 1] = clamp(t.side, -8, 8);
        C[k + 2] = this.puddleAt(x, z, t);
      }
    }
  }

  puddleAt(x, z, t = this.nearestTrail(x, z)) {
    if (!t || t.bridge || t.ford || t.dist > TRAIL_HALF_WIDTH + 0.6) return 0;
    const n = noise2(x * 0.085 + 5, z * 0.085) + noise2(x * 0.31, z * 0.31) * 0.3;
    const rut = Math.exp(-(((Math.abs(t.side) - 0.85) / 0.62) ** 2));
    return smoothstep(0.22, 0.42, n + rut * 0.22) * smoothstep(TRAIL_HALF_WIDTH + 0.6, TRAIL_HALF_WIDTH - 0.8, t.dist);
  }

  heightAt(x, z) {
    const u = clamp((x + WORLD.half) / WORLD.cell, 0, WORLD.cells - 1e-3), v = clamp((z + WORLD.half) / WORLD.cell, 0, WORLD.cells - 1e-3);
    const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = j * N + i, H = this.heights;
    return lerp(lerp(H[k], H[k + 1], a), lerp(H[k + N], H[k + N + 1], a), b);
  }

  normalAt(x, z, e = WORLD.cell) {
    const nx = this.heightAt(x - e, z) - this.heightAt(x + e, z), nz = this.heightAt(x, z - e) - this.heightAt(x, z + e), ny = 2 * e;
    const l = Math.hypot(nx, ny, nz);
    return { x: nx / l, y: ny / l, z: nz / l };
  }

  /** Water surface height at a point, or -Infinity on dry land. */
  waterAt(x, z) {
    if (z > 215) return 0;
    return Math.abs(x - riverX(z)) < riverRim(z) ? riverLevel(z) : -Infinity;
  }

  /** What a tyre is touching: used for grip, audio and particles. */
  surfaceAt(x, z, y) {
    const t = this.nearestTrail(x, z);
    if (t?.bridge && Math.abs(y - this.deckY) < 1.5) return { type: 'wood', grip: 0.9, wet: 0.2, roll: 0.015 };
    const depth = this.waterAt(x, z) - y;
    if (depth > 0.02) return { type: 'water', grip: 0.66, wet: 1, depth, roll: 0.05 };
    if (t && t.dist < TRAIL_HALF_WIDTH + 1.2) {
      const p = this.puddleAt(x, z, t);
      return p > 0.4 ? { type: 'puddle', grip: 0.52, wet: 1, roll: 0.085 } : { type: 'mud', grip: 0.68, wet: 0.5, roll: 0.055 };
    }
    return this.normalAt(x, z).y < 0.74 ? { type: 'rock', grip: 0.95, wet: 0.2, roll: 0.02 } : { type: 'ground', grip: 0.78, wet: 0.3, roll: 0.04 };
  }
}
