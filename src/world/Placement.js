/**
 * Decides where every tree, boulder and loose stone goes. Pure data: the renderer, the physics
 * colliders and the Node tests all read these lists, so what you see is what you hit.
 */
import * as THREE from 'three';
import { WORLD, CLEARINGS, FALLS, BRIDGE, TRAIL_HALF_WIDTH, riverX, riverLevel, riverHalfWidth } from './layout.js';
import { rock } from './plants.js';
import { rng, noise2, fbm, smoothstep } from '../core/math.js';

export const BROAD_A = 0, BROAD_B = 1, BROAD_C = 2, BAMBOO = 3, PINE = 4, PALM = 5;
export const ROCK_SEEDS = [11, 12, 13];
/** Boulders at least this big stop the car; anything smaller is loose or decorative. */
export const SOLID_ROCK = 0.55;

export const isClear = (x, z, pad) => CLEARINGS.some(([a, b, r]) => (x - a) ** 2 + (z - b) ** 2 < (r + pad) ** 2);

export function placeTrees(D, species) {
  const r = rng(77), step = 5.6, out = [];
  for (let gz = -WORLD.half + 4; gz < WORLD.half - 4; gz += step) for (let gx = -WORLD.half + 4; gx < WORLD.half - 4; gx += step) {
    const x = gx + (r() - 0.5) * step * 1.1, z = gz + (r() - 0.5) * step * 1.1, a = r(), b = r(), c = r();
    const y = D.heightAt(x, z), n = D.normalAt(x, z);
    if (y < 2.6 || n.y < 0.70) continue;
    const t = D.nearestTrail(x, z), rd = Math.abs(x - riverX(z)) - riverHalfWidth(z);
    if (t && t.dist < 6.2 || rd < 5 || y - riverLevel(z) < 1.2 && rd < 14) continue;
    const wood = smoothstep(-0.5, 0.2, fbm(x * 0.012 + 70, z * 0.012, 3));
    if (a > 0.35 + 0.6 * wood) continue;
    const grove = noise2(x * 0.026 + 9, z * 0.026 + 3);
    let k = b < 0.42 ? BROAD_A : b < 0.8 ? BROAD_B : BROAD_C;
    if (grove > 0.16 && y < 60) k = BAMBOO;
    else if (y > 78 + noise2(x * 0.02, z * 0.02) * 22) k = PINE;
    else if (y < 13 && b < 0.6 || grove < -0.42 && b < 0.5) k = PALM;
    const sp = species[k], s = 0.78 + c * 0.5;
    if (isClear(x, z, sp.width * 0.42 * s)) continue;
    out.push({ kind: 'tree', species: k, x, y: y - 0.15, z, s, yaw: r() * 6.283, sy: s * (0.92 + r() * 0.16), tint: r(), r: sp.radius * s });
  }
  return out;
}

/** Returns { rocks, stones }: fixed boulders and scenery, and small loose stones beside the trail. */
export function placeRocks(D) {
  const r = rng(31), rocks = [], stones = [];
  const Q = new THREE.Quaternion(), E = new THREE.Euler();
  const put = (x, z, s, sink = 0.35, y = D.heightAt(x, z), tall = 1) => {
    const shape = Math.floor(r() * 3);
    Q.setFromEuler(E.set((r() - 0.5) * 0.5, r() * 6.283, (r() - 0.5) * 0.5));
    const sy = s * tall * (0.8 + r() * 0.4), t = D.nearestTrail(x, z);
    if (t && !t.bridge && t.dist < TRAIL_HALF_WIDTH + 0.4 + s * 1.15) return;      // never block the trail
    rocks.push({ kind: 'rock', shape, x, y: y + s * (0.35 - sink), z, s, sy, q: [Q.x, Q.y, Q.z, Q.w], solid: s >= SOLID_ROCK, r: s * 1.2 });
  };
  // river bed and banks
  for (let i = 0; i < 520; i++) {
    const z = -165 + r() * 370, side = r() < 0.5 ? -1 : 1, x = riverX(z) + side * (riverHalfWidth(z) * (0.35 + r() * 0.95));
    if (Math.abs(z - 131) < 13) continue;
    put(x, z, 0.4 + r() ** 3 * 2.6);
  }
  // plunge pool boulders and shattered blocks at the foot and lip of the falls
  for (let i = 0; i < 70; i++) {
    const a = r() * Math.PI, d = 15 + r() * 9;
    put(FALLS.x + Math.cos(a) * d * (r() < 0.5 ? -1 : 1), FALLS.z + 10 + Math.sin(a) * d * 0.9, 1 + r() ** 2 * 3.6);
  }
  for (const s of [-1, 1]) for (let i = 0; i < 22; i++) { const u = r(); put(FALLS.x + s * (9 + r() * 13), FALLS.z - 3.6 + (1 - u) * 5.5, 3.2 + r() * 4.2, 0.35, FALLS.pool + u * 74, 1.7); }
  for (const s of [-1, 1]) for (let i = 0; i < 5; i++) put(FALLS.x + s * (6.8 + r() * 3), FALLS.z - 1 - r() * 6, 1.4 + r() * 1.6, 0.3, FALLS.top - 0.4);
  put(2.4, FALLS.z - 1.5, 1.3, 0.3, FALLS.top - 0.6);
  // trailside boulders
  for (const p of D.trail) if (r() < 0.42 && !p.ford && !(Math.abs(p.z - BRIDGE.z) < 9 && p.x > -24 && p.x < 46)) {
    const side = r() < 0.5 ? -1 : 1, big = r() < 0.25, s = big ? 0.8 + r() * 1.5 : 0.18 + r() * 0.4, d = 4.6 + s * 1.2 + r() * 5;
    put(p.x - p.tz * d * side, p.z + p.tx * d * side, s);
  }
  for (let i = 0; i < 260; i++) {
    const x = (r() - 0.5) * 640, z = -170 + r() * 370, t = D.nearestTrail(x, z);
    if ((t && t.dist < 8) || D.heightAt(x, z) < 1) continue;
    put(x, z, 0.6 + r() ** 2 * 3);
  }
  // loose stones on and beside the track: real bodies that tyres kick away
  const k = rng(58);
  for (const p of D.trail) for (let i = 0; i < 2; i++) {
    const d = (1.4 + k() * 2.8) * (k() < 0.5 ? -1 : 1), s = 0.09 + k() ** 2 * 0.16, shape = Math.floor(k() * 3), yaw = k() * 6.283;
    if (p.bridge || p.ford || k() < 0.55) continue;
    const x = p.x - p.tz * d, z = p.z + p.tx * d;
    stones.push({ shape, x, y: D.heightAt(x, z) + s * 0.5, z, s, q: [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)] });
  }
  return { rocks, stones };
}

/** Low-resolution surface points for each boulder shape, used to build convex colliders. */
export function rockHulls() {
  return ROCK_SEEDS.map((seed) => {
    const p = rock(seed, 2).attributes.position, seen = new Map();
    for (let i = 0; i < p.count; i++) { const v = [p.getX(i), p.getY(i), p.getZ(i)]; seen.set(v.map((q) => q.toFixed(2)).join(), v); }
    return new Float32Array([...seen.values()].flat());
  });
}
