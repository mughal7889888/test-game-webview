import { GROUPS } from './groups.js';

const CELL = 24;

/**
 * Keeps colliders only around the vehicle. Every tree and boulder in the world is solid,
 * but the physics engine only ever holds the few hundred that can be reached.
 */
export class ColliderStream {
  constructor(physics, obstacles, hulls, radius = 60) {
    this.physics = physics; this.hulls = hulls; this.radius = radius;
    this.cells = new Map(); this.active = new Map();
    this.at = { x: Infinity, z: Infinity };
    for (const o of obstacles) {
      const k = `${Math.floor(o.x / CELL)},${Math.floor(o.z / CELL)}`;
      if (!this.cells.has(k)) this.cells.set(k, []);
      this.cells.get(k).push(o);
    }
  }

  get count() { let n = 0; for (const l of this.active.values()) n += l.length; return n; }

  update(x, z) {
    if ((x - this.at.x) ** 2 + (z - this.at.z) ** 2 < 36) return;
    this.at = { x, z };
    const R = Math.ceil(this.radius / CELL), ci = Math.floor(x / CELL), cj = Math.floor(z / CELL), want = new Set();
    for (let j = cj - R; j <= cj + R; j++) for (let i = ci - R; i <= ci + R; i++) {
      if (Math.hypot((i + 0.5) * CELL - x, (j + 0.5) * CELL - z) > this.radius + CELL * 0.7) continue;
      const k = `${i},${j}`;
      if (this.cells.has(k)) want.add(k);
    }
    for (const [k, list] of this.active) if (!want.has(k)) { for (const c of list) this.physics.removeStatic(c); this.active.delete(k); }
    for (const k of want) if (!this.active.has(k)) this.active.set(k, this.cells.get(k).map((o) => this.#create(o)));
  }

  #create(o) {
    const C = this.physics.RAPIER.ColliderDesc;
    let d;
    if (o.kind === 'tree') d = C.cylinder(3.5, o.r).setTranslation(o.x, o.y + 2.5, o.z).setFriction(0.45).setCollisionGroups(GROUPS.tree);
    else {
      const h = this.hulls[o.shape], p = new Float32Array(h.length);
      for (let i = 0; i < h.length; i += 3) { p[i] = h[i] * o.s; p[i + 1] = h[i + 1] * o.sy; p[i + 2] = h[i + 2] * o.s; }
      d = (C.convexHull(p) ?? C.ball(o.s * 0.7)).setRotation({ x: o.q[0], y: o.q[1], z: o.q[2], w: o.q[3] }).setTranslation(o.x, o.y, o.z).setFriction(0.6).setCollisionGroups(GROUPS.rock);
    }
    return this.physics.addStatic(d, o.kind, o);
  }
}
