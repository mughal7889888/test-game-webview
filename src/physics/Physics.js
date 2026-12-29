import RAPIER from '@dimforge/rapier3d-compat';
import { WORLD, BRIDGE } from '../world/layout.js';
import { GROUPS } from './groups.js';
import { ColliderStream } from './ColliderStream.js';
import { LooseStones } from './LooseStones.js';

export const FIXED_DT = 1 / 60;

/** Owns the Rapier world and static colliders, and runs a fixed-step accumulator. */
export class Physics {
  static async create(terrain) {
    await RAPIER.init();
    return new Physics(terrain);
  }

  constructor(terrain) {
    this.RAPIER = RAPIER;
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = FIXED_DT;
    this.accumulator = 0;
    this.steps = 0;
    this.events = new RAPIER.EventQueue(true);
    this.kinds = new Map();              // collider handle -> what it is, for impact reports
    this.impactListeners = [];
    this.focus = null;                   // body that static colliders are streamed around
    this.stepListeners = [];
    this.afterStep = [];
    this.#addTerrain(terrain);
    this.#addBridge(terrain);
  }

  #addTerrain(terrain) {
    const n = WORLD.cells, m = n + 1;
    // Rapier wants column-major data: rows run along z, columns along x.
    const h = new Float32Array(m * m);
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) h[i * m + j] = terrain.heights[j * m + i];
    this.world.createCollider(
      RAPIER.ColliderDesc.heightfield(n, n, h, { x: WORLD.size, y: 1, z: WORLD.size }).setFriction(0.9).setCollisionGroups(GROUPS.land),
    );
  }

  #addBridge(terrain) {
    const { x0, x1, z, width } = BRIDGE, len = x1 - x0 + 5, cx = (x0 + x1) / 2, y = terrain.deckY;
    const add = (hx, hy, hz, px, py, pz) =>
      this.addStatic(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(px, py, pz).setFriction(0.9).setCollisionGroups(GROUPS.land), 'bridge');
    add(len / 2, 0.15, width / 2, cx, y - 0.13, z);
    for (const s of [-1, 1]) add(len / 2 - 2.5, 0.5, 0.08, cx, y + 0.55, z + (s * width) / 2);
  }

  addStatic(desc, kind, data = null) {
    const c = this.world.createCollider(desc);
    this.kinds.set(c.handle, { kind, data });
    return c;
  }

  removeStatic(c) { this.kinds.delete(c.handle); this.world.removeCollider(c, false); }

  /** Solid scenery: obstacles are { kind, x, y, z, ... } records from Placement. */
  setScenery({ trees, rocks, stones, hulls }) {
    this.stream = new ColliderStream(this, [...trees, ...rocks.filter((r) => r.solid)], hulls);
    this.stones = new LooseStones(this, stones, hulls);
  }

  /** fn({ kind, data, impulse }) with the impulse in N·s, called for hard contacts on event-enabled colliders. */
  onImpact(fn) { this.impactListeners.push(fn); }

  /** Distance along a unit ray to the first trunk or boulder, or null. */
  castScenery(origin, dir, max) {
    const hit = this.world.castRay(new RAPIER.Ray(origin, dir), max, true, undefined, GROUPS.probe);
    return hit ? hit.timeOfImpact : null;
  }

  onStep(fn) { this.stepListeners.push(fn); }

  step() {
    if (this.focus) {
      const p = this.focus.translation();
      this.stream?.update(p.x, p.z);
      this.stones?.update(p.x, p.z);
    }
    for (const f of this.stepListeners) f(FIXED_DT);
    this.steps++;
    this.world.step(this.events);
    this.events.drainContactForceEvents((e) => {
      const o = this.kinds.get(e.collider1()) ?? this.kinds.get(e.collider2()) ?? { kind: 'ground', data: null };
      const impulse = e.totalForceMagnitude() * FIXED_DT;
      for (const f of this.impactListeners) f({ ...o, impulse });
    });
    for (const f of this.afterStep) f();
  }

  /** Advances by real time, catching up to a quarter second so slow phones do not play in slow motion; returns the interpolation factor for rendering. */
  update(dt, maxSteps = 15) {
    this.accumulator = Math.min(this.accumulator + dt, FIXED_DT * maxSteps);
    while (this.accumulator >= FIXED_DT) {
      this.step();
      this.accumulator -= FIXED_DT;
    }
    return this.accumulator / FIXED_DT;
  }
}
