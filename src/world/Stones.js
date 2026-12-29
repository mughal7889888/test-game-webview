import * as THREE from 'three';
import { rock } from './plants.js';
import { ROCK_SEEDS } from './Placement.js';

/** Draws the loose stones. Ones near the car follow their physics bodies, the rest stay where they were left. */
export class Stones {
  constructor(stones, material) {
    this.stones = stones;
    this.group = new THREE.Group();
    this.meshes = ROCK_SEEDS.map((seed) => {
      const m = new THREE.InstancedMesh(rock(seed, 2), material, 160);
      m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true; m.count = 0;
      this.group.add(m);
      return m;
    });
    this._m = new THREE.Matrix4(); this._p = new THREE.Vector3(); this._q = new THREE.Quaternion(); this._s = new THREE.Vector3();
  }

  update(eye, live) {
    const n = [0, 0, 0], R = 48;
    this.stones.forEach((s, i) => {
      const d = Math.hypot(s.x - eye.x, s.z - eye.z), k = s.shape;
      if (d > R || n[k] >= 160) return;
      const b = live.get(i);
      if (b) { this._p.copy(b.translation()); this._q.copy(b.rotation()); } else { this._p.set(s.x, s.y, s.z); this._q.fromArray(s.q); }
      this.meshes[k].setMatrixAt(n[k]++, this._m.compose(this._p, this._q, this._s.setScalar(s.s * Math.min(1, (R - d) / 8))));
    });
    this.meshes.forEach((m, k) => { m.count = n[k]; m.instanceMatrix.needsUpdate = true; });
  }
}
