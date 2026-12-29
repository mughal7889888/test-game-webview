/** Procedural plant geometry. Each species returns { wood, leaf } BufferGeometries. */
import * as THREE from 'three';
import { rng, lerp, noise2, fbm } from '../core/math.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
export const CELL = { broad: 0, bamboo: 1, fern: 2, big: 3, grass: 4, pine: 5, palm: 6, bush: 7 };

class Builder {
  constructor() { this.p = []; this.n = []; this.uv = []; this.c = []; this.s = []; this.i = []; }

  vert(p, n, u, v, c, sway) {
    this.p.push(p.x, p.y, p.z); this.n.push(n.x, n.y, n.z); this.uv.push(u, v);
    this.c.push(c, c, c); this.s.push(sway);
    return this.p.length / 3 - 1;
  }

  /** Tapered tube through points [{p, r, sway}]. */
  tube(pts, sides, vScale = 0.35, shade = 1) {
    const rings = [];
    let ref = null, len = 0;
    pts.forEach((q, k) => {
      const a = pts[Math.max(0, k - 1)].p, b = pts[Math.min(pts.length - 1, k + 1)].p, t = b.clone().sub(a).normalize();
      ref ??= Math.abs(t.y) > 0.9 ? V(1, 0, 0) : V(0, 1, 0);
      ref = ref.clone().addScaledVector(t, -ref.dot(t)).normalize();
      const bi = t.clone().cross(ref);
      if (k) len += q.p.distanceTo(pts[k - 1].p);
      const ring = [];
      for (let i = 0; i <= sides; i++) {
        const an = (i / sides) * Math.PI * 2, n = ref.clone().multiplyScalar(Math.cos(an)).addScaledVector(bi, Math.sin(an));
        const r = q.r * (q.lobes ? 1 + q.lobes * Math.pow(Math.abs(Math.sin(an * 2.5)), 3) : 1);
        ring.push(this.vert(q.p.clone().addScaledVector(n, r), n, (i / sides) * Math.max(1, Math.round(q.r * 5 + 0.5)), len * vScale, (q.shade ?? 1) * shade, q.sway));
      }
      rings.push(ring);
    });
    for (let k = 0; k < rings.length - 1; k++) for (let i = 0; i < sides; i++) {
      const [a, b, c, d] = [rings[k][i], rings[k][i + 1], rings[k + 1][i], rings[k + 1][i + 1]];
      this.i.push(a, b, c, b, d, c);
    }
  }

  /** Textured card from the foliage atlas, optionally bent along its length. */
  card(cell, base, dir, side, L, W, { center, sway = [0.5, 1], shade = [0.7, 1], bend = 0, seg = 1, fold = 0 } = {}) {
    const u0 = (cell % 4) / 4 + 0.004, u1 = u0 + 0.242, v0 = 1 - Math.floor(cell / 4) * 0.5 - 0.496, v1 = v0 + 0.492;
    const d = dir.clone().normalize(), s = side.clone().addScaledVector(d, -side.dot(d)).normalize(), up = s.clone().cross(d).normalize();
    if (up.y < 0) up.negate();
    const cols = fold ? [-1, 0, 1] : [-1, 1];
    let prev = null;
    for (let k = 0; k <= seg; k++) {
      const t = k / seg, row = [];
      const c = base.clone().addScaledVector(d, L * t).add(V(0, -bend * L * t * t, 0));
      for (const q of cols) {
        const p = c.clone().addScaledVector(s, (q * W) / 2).addScaledVector(up, Math.abs(q) * fold * W);
        const n = center ? p.clone().sub(center).normalize().lerp(up, 0.25).normalize() : up.clone().lerp(V(0, 1, 0), 0.5).normalize();
        row.push(this.vert(p, n, lerp(u0, u1, (q + 1) / 2), lerp(v0, v1, t), lerp(shade[0], shade[1], t), lerp(sway[0], sway[1], t)));
      }
      if (prev) for (let q = 0; q < cols.length - 1; q++) this.i.push(prev[q], prev[q + 1], row[q], prev[q + 1], row[q + 1], row[q]);
      prev = row;
    }
  }

  build() {
    if (!this.i.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('aSway', new THREE.Float32BufferAttribute(this.s, 1));
    g.setIndex(this.i);
    return g;
  }
}

const dirOf = (yaw, pitch) => V(Math.cos(yaw) * Math.cos(pitch), Math.sin(pitch), Math.sin(yaw) * Math.cos(pitch));

function broadleaf(seed, H, spread, cards) {
  const r = rng(seed), w = new Builder(), l = new Builder();
  const lean = V((r() - 0.5) * 0.18, 1, (r() - 0.5) * 0.18), fork = H * 0.5;
  const at = (y) => V(lean.x * y + Math.sin(y * 0.35 + seed) * 0.22, y, lean.z * y + Math.cos(y * 0.3 + seed) * 0.22);
  const R = H * 0.021;
  w.tube([-0.6, 0.25, 1.1, 2.4, fork * 0.6, fork, H * 0.68].map((y, k) => ({ p: at(y), r: R * [2.1, 1.7, 1.2, 1, 0.86, 0.72, 0.32][k], lobes: [0.7, 0.55, 0.25, 0, 0, 0, 0][k], sway: (y / H) ** 2 * 0.4, shade: k < 2 ? 0.6 : 0.9 })), 10);
  const center = at(H * 0.70), tips = [];
  const limbs = 7;
  for (let i = 0; i < limbs; i++) {
    const yaw = (i / limbs) * 6.283 + r() * 0.8, y0 = lerp(fork * 0.78, H * 0.66, i / limbs), p0 = at(y0);
    const len = spread * lerp(1.05, 0.6, i / limbs) * (0.8 + r() * 0.4), d = dirOf(yaw, 0.35 + r() * 0.45);
    const p1 = p0.clone().addScaledVector(d, len * 0.5), p2 = p1.clone().addScaledVector(dirOf(yaw + (r() - 0.5), 0.55 + r() * 0.4), len * 0.55);
    w.tube([{ p: p0, r: R * 0.42, sway: 0.2 }, { p: p1, r: R * 0.27, sway: 0.4 }, { p: p2, r: R * 0.08, sway: 0.7 }], 5, 0.35, 0.8);
    tips.push(p1, p2, p2);
    for (let k = 0; k < 2; k++) {
      const q = p1.clone().addScaledVector(dirOf(yaw + (k ? 1 : -1) * (0.7 + r() * 0.5), 0.35 + r() * 0.5), len * 0.45);
      w.tube([{ p: p1, r: R * 0.18, sway: 0.4 }, { p: q, r: R * 0.05, sway: 0.7 }], 4, 0.35, 0.75);
      tips.push(q);
    }
  }
  tips.push(at(H * 0.72), at(H * 0.78));
  for (let i = 0; i < cards; i++) {
    const t = tips[i % tips.length], a = r() * 6.283, e = Math.asin(r() * 1.7 - 0.7), rad = spread * 0.33 * Math.cbrt(r());
    const p = t.clone().add(dirOf(a, e).multiplyScalar(rad)), out = p.clone().sub(center);
    const h = out.length() / spread, d = out.normalize().multiplyScalar(0.8).add(dirOf(r() * 6.283, (r() - 0.35) * 1.2)).normalize();
    const L = (1.7 + r() * 1.1) * (H / 16);
    l.card(CELL.broad, p.addScaledVector(d, -L * 0.45), d, dirOf(r() * 6.283, (r() - 0.5) * 1.2), L, L * 0.95, { center, sway: [0.55, 1], shade: [lerp(0.35, 0.7, h), lerp(0.6, 1.1, h)] });
  }
  return { wood: w.build(), leaf: l.build(), height: H, radius: R * 1.3, width: spread * 2.9 };
}

function bamboo(seed) {
  const r = rng(seed), w = new Builder(), l = new Builder(), n = 13;
  for (let i = 0; i < n; i++) {
    const a = r() * 6.283, q = 0.25 + Math.sqrt(r()) * 1.15, H = 8.5 + r() * 5, b = V(Math.cos(a) * q, -0.3, Math.sin(a) * q);
    const lean = 0.05 + r() * 0.10, rad = 0.045 + r() * 0.022, pts = [], K = 6;
    const at = (t) => V(b.x + Math.cos(a) * (lean * H * t + 2.6 * t ** 3), b.y + H * t - 0.9 * t ** 4, b.z + Math.sin(a) * (lean * H * t + 2.6 * t ** 3));
    for (let k = 0; k <= K; k++) {
      const t = k / K, p = at(t);
      // node rings: a narrow pinch and lip at each joint
      pts.push({ p, r: rad * (1 - t * 0.72) * 1.16, sway: t * t * 1.1, shade: 0.72 });
      if (k < K) pts.push({ p: p.clone().lerp(at((k + 1) / K), 0.07), r: rad * (1 - t * 0.72), sway: t * t * 1.1, shade: 1.15 }, { p: p.clone().lerp(at((k + 1) / K), 0.95), r: rad * (1 - t * 0.74), sway: ((k + 0.9) / K) ** 2 * 1.1, shade: 1 });
    }
    w.tube(pts, 4, 0.2);
    for (let k = 0; k < 12; k++) {
      const t = 0.32 + 0.68 * ((k + r()) / 12), p = at(Math.min(1, t)), y = r() * 6.283, L = 1.5 + r() * 0.9;
      l.card(CELL.bamboo, p, dirOf(y, 0.35 - r() * 0.7), dirOf(y + 1.57, (r() - 0.5) * 0.9), L, L * 0.8, { sway: [t * t, t * t + 0.6], shade: [0.7, 1.12], bend: 0.18, center: V(b.x, H * 0.45, b.z) });
    }
  }
  return { wood: w.build(), leaf: l.build(), height: 13.5, radius: 1.0, width: 9.5 };
}

function pine(seed) {
  const r = rng(seed), w = new Builder(), l = new Builder(), H = 21, at = (t) => V(Math.sin(t * 3 + seed) * 0.15, H * t, Math.cos(t * 2) * 0.12);
  w.tube([-0.03, 0.02, 0.2, 0.5, 0.8, 1].map((t) => ({ p: at(t), r: 0.34 * (1.02 - t) * (t < 0.03 ? 1.35 : 1), sway: t * t * 0.5, shade: 0.9 })), 8);
  for (let k = 0; k < 17; k++) {
    const t = 0.2 + (0.78 * k) / 16, n = t > 0.85 ? 4 : 6, L = (1 - t) * 5.2 + 0.7;
    for (let i = 0; i < n; i++) {
      const y = (i / n) * 6.283 + k * 1.3 + r() * 0.5, d = dirOf(y, lerp(-0.22, 0.5, t) + (r() - 0.5) * 0.2), LL = L * (0.8 + r() * 0.35);
      l.card(CELL.pine, at(t), d, dirOf(y + 1.57, (r() - 0.5) * 0.5), LL, Math.max(1.1, LL * 0.62), { sway: [0.2 + t * 0.3, 0.6 + t * 0.4], shade: [0.42, 1.12], bend: 0.13, seg: 2, center: V(0, H * t - 3, 0) });
    }
  }
  return { wood: w.build(), leaf: l.build(), height: H, radius: 0.36, width: 11 };
}

function palm(seed) {
  const r = rng(seed), w = new Builder(), l = new Builder(), H = 10, at = (t) => V(1.5 * t * t, H * t, 0.6 * t * t);
  const pts = [];
  for (let k = 0; k <= 14; k++) { const t = k / 14; pts.push({ p: at(t).add(V(0, k ? 0 : -0.4, 0)), r: 0.17 * (1.2 - 0.45 * t) * (k % 2 ? 1.1 : 0.95) + (k < 2 ? 0.08 : 0), sway: t * t * 0.5, shade: k % 2 ? 0.75 : 1 }); }
  w.tube(pts, 8);
  for (let i = 0; i < 19; i++) {
    const y = i * 2.4 + r() * 0.3, e = lerp(1.15, -0.25, i / 18), L = 3.7 + r() * 0.8;
    l.card(CELL.palm, at(1), dirOf(y, e), dirOf(y + 1.57, 0), L, L * 0.52, { sway: [0.5, 1.2], shade: [0.6, 1.1], bend: 0.45, seg: 4, fold: 0.16 });
  }
  return { wood: w.build(), leaf: l.build(), height: 13.5, radius: 0.24, width: 9 };
}

function fern(seed) {
  const r = rng(seed), l = new Builder();
  for (let i = 0; i < 11; i++) {
    const y = i * 2.4 + r() * 0.4, L = 0.95 + r() * 0.5;
    l.card(CELL.fern, V(0, -0.04, 0), dirOf(y, 0.95 - (i % 3) * 0.24), dirOf(y + 1.57, 0), L, L * 0.60, { sway: [0, 0.7], shade: [0.35, 1.1], bend: 0.50, seg: 3, fold: 0.05 });
  }
  return { leaf: l.build() };
}

function bigLeaf(seed) {
  const r = rng(seed), l = new Builder(), w = new Builder();
  for (let i = 0; i < 9; i++) {
    const y = i * 2.4 + r() * 0.5, e = 1.25 - (i % 4) * 0.22, st = 0.4 + r() * 0.7, L = 1.15 + r() * 0.7, d = dirOf(y, e), p = V(0, -0.1, 0).addScaledVector(d, st);
    w.tube([{ p: V(0, -0.1, 0), r: 0.026, sway: 0, shade: 1.5 }, { p, r: 0.013, sway: 0.4, shade: 2 }], 4);
    l.card(CELL.big, p, dirOf(y, e - 0.35), dirOf(y + 1.57, 0), L, L * 0.62, { sway: [0.4, 1], shade: [0.65, 1.15], bend: 0.5, seg: 4, fold: 0.10 });
  }
  return { leaf: l.build(), wood: w.build() };
}

function grass(seed) {
  const r = rng(seed), l = new Builder();
  for (let i = 0; i < 5; i++) {
    const y = i * 0.68 + r() * 0.3, h = 0.55 + r() * 0.35, o = V((r() - 0.5) * 0.5, -0.05, (r() - 0.5) * 0.5);
    l.card(CELL.grass, o, V((r() - 0.5) * 0.4, 1, (r() - 0.5) * 0.4), dirOf(y, 0), h, 0.95, { sway: [0, 0.8], shade: [0.40, 1.1] });
  }
  return { leaf: l.build() };
}

function bush(seed) {
  const r = rng(seed), l = new Builder(), c = V(0, 0.1, 0);
  for (let i = 0; i < 17; i++) {
    const d = dirOf(i * 2.4, 0.15 + r() * 1.2), L = 1.0 + r() * 0.45;
    l.card(CELL.bush, c.clone().addScaledVector(d, 0.05), d, dirOf(r() * 6.283, (r() - 0.5)), L, L, { center: c, sway: [0.05, 0.4], shade: [0.35, 1.08] });
  }
  return { leaf: l.build() };
}

export function rock(seed, detail = 3) {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, v = V(0, 0, 0), r = rng(seed);
  const planes = Array.from({ length: 10 }, () => ({ n: dirOf(r() * 6.283, Math.asin(r() * 2 - 1)), d: 0.44 + r() * 0.30 }));
  const stretch = V(1.1 + r() * 0.5, 0.95 + r() * 0.35, 1 + r() * 0.3);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    let R = 1;
    for (const q of planes) { const k = v.dot(q.n); if (k > 0.05) R = Math.min(R, q.d / k); }   // faceted, chipped faces
    R *= 1 + noise2(v.x * 2.2 + seed, v.y * 2.2 + v.z * 1.7) * 0.05 + fbm(v.x * 5 + seed, v.y * 5 - v.z * 4, 2) * 0.035;
    v.multiplyScalar(R).multiply(stretch);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.deleteAttribute('uv');
  // icosahedron geometry is non-indexed: derive smooth normals from shared positions
  const map = new Map(), fn = V(0, 0, 0), a = V(0, 0, 0), b = V(0, 0, 0), c = V(0, 0, 0), key = (q) => `${q.x.toFixed(3)},${q.y.toFixed(3)},${q.z.toFixed(3)}`;
  const acc = [], faces = [];
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    fn.copy(b).sub(a).cross(c.clone().sub(a));
    for (const q of [a, b, c]) { faces.push(fn.clone().normalize()); const k = key(q); if (!map.has(k)) map.set(k, V(0, 0, 0)); map.get(k).add(fn); acc.push(map.get(k)); }
  }
  const n = new Float32Array(p.count * 3);
  acc.forEach((q, i) => { const l = q.length() || 1; const f = faces[i]; v.set(q.x / l, q.y / l, q.z / l).multiplyScalar(0.55).addScaledVector(f, 0.45).normalize(); n.set([v.x, v.y, v.z], i * 3); });
  g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
  return g;
}

export const TREES = [
  () => broadleaf(3, 17, 5.2, 150), () => broadleaf(8, 13, 4.6, 120), () => broadleaf(21, 22, 6.0, 175), () => bamboo(5), () => pine(4), () => palm(6),
];
export const PLANTS = [() => fern(1), () => bigLeaf(2), () => grass(3), () => bush(4)];
