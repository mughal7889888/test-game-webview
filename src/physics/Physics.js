import RAPIER from '@dimforge/rapier3d-compat';
import { WORLD, BRIDGE } from '../world/layout.js';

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
      RAPIER.ColliderDesc.heightfield(n, n, h, { x: WORLD.size, y: 1, z: WORLD.size }).setFriction(0.9),
    );
  }

  #addBridge(terrain) {
    const { x0, x1, z, width } = BRIDGE, len = x1 - x0 + 5, cx = (x0 + x1) / 2, y = terrain.deckY;
    const add = (hx, hy, hz, px, py, pz) =>
      this.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(px, py, pz).setFriction(0.9));
    add(len / 2, 0.15, width / 2, cx, y - 0.13, z);
    for (const s of [-1, 1]) add(len / 2 - 2.5, 0.5, 0.08, cx, y + 0.55, z + (s * width) / 2);
  }

  /** Static cylinders for tree trunks and balls for boulders. */
  addObstacles(list) {
    for (const o of list) {
      const d = o.kind === 'rock' ? RAPIER.ColliderDesc.ball(o.r) : RAPIER.ColliderDesc.cylinder(4, o.r);
      this.world.createCollider(d.setTranslation(o.x, o.kind === 'rock' ? o.y : o.y + 3.5, o.z).setFriction(0.5));
    }
  }

  onStep(fn) { this.stepListeners.push(fn); }

  step() {
    for (const f of this.stepListeners) f(FIXED_DT);
    this.world.step();
    for (const f of this.afterStep) f();
  }

  /** Advances by real time; returns the interpolation factor for rendering. */
  update(dt, maxSteps = 5) {
    this.accumulator = Math.min(this.accumulator + dt, FIXED_DT * maxSteps);
    while (this.accumulator >= FIXED_DT) {
      this.step();
      this.accumulator -= FIXED_DT;
    }
    return this.accumulator / FIXED_DT;
  }
}
