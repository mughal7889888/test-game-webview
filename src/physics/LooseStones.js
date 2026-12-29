import { GROUPS } from './groups.js';

/** Small stones become real rigid bodies near the car and keep the place they were kicked to. */
export class LooseStones {
  constructor(physics, stones, hulls, radius = 32, max = 90) {
    Object.assign(this, { physics, stones, hulls, radius, max });
    this.live = new Map();               // stone index -> body
    this.tick = 0;
  }

  update(x, z) {
    if (this.tick++ % 12) return;
    const near = (s, r) => (s.x - x) ** 2 + (s.z - z) ** 2 < r * r;
    for (const [i, b] of this.live) {
      const s = this.stones[i], p = b.translation(), q = b.rotation();
      s.x = p.x; s.y = p.y; s.z = p.z; s.q = [q.x, q.y, q.z, q.w];
      if (!near(s, this.radius + 6) || p.y < -30) { this.physics.world.removeRigidBody(b); this.live.delete(i); }
    }
    const { RAPIER: R, world } = this.physics;
    for (let i = 0; i < this.stones.length && this.live.size < this.max; i++) {
      const s = this.stones[i];
      if (this.live.has(i) || !near(s, this.radius)) continue;
      const b = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(s.x, s.y, s.z).setRotation({ x: s.q[0], y: s.q[1], z: s.q[2], w: s.q[3] }).setAngularDamping(1.2).setLinearDamping(0.15));
      const d = R.ColliderDesc.convexHull(this.hulls[s.shape].map((v) => v * s.s)) ?? R.ColliderDesc.ball(s.s * 0.7);
      world.createCollider(d.setDensity(1900).setFriction(0.8).setRestitution(0.1).setCollisionGroups(GROUPS.stone), b);
      this.live.set(i, b);
    }
  }
}
