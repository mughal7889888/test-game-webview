import * as THREE from 'three';
import { lerp, damp } from '../core/math.js';

/** Drives the jointed eagle rig: flap / glide cycle, banking and tail trim. */
export class Eagle {
  constructor(model) {
    this.root = new THREE.Group();
    this.root.add(model);
    model.scale.setScalar(1.9);
    this.n = {};
    model.traverse((o) => {
      if (o.name) this.n[o.name] = o;
      if (o.isMesh) {
        o.castShadow = true;
        o.material.vertexColors = true;
        o.material.side = THREE.DoubleSide;
        o.material.envMapIntensity = 1.3;
        if (o.material.name === 'feather') o.material.color.setRGB(0.62, 0.60, 0.62);
      }
    });
    this.phase = 0; this.flap = 1; this.target = 1; this.bank = 0; this.timer = 0; this.tuck = 0; this.tuckTarget = 0;
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._z = new THREE.Vector3(0, 0, 1);
    this._back = new THREE.Vector3();
  }

  /** @param {THREE.Vector3} pos @param {THREE.Vector3} vel unit direction of travel @param {number} bank radians */
  update(dt, pos, vel, bank) {
    this.timer -= dt;
    if (this.timer < 0) {                               // a few strong beats, then a glide
      this.target = this.target > 0.5 && vel.y < 0.12 ? 0.08 : 1;
      this.timer = this.target > 0.5 ? 1.8 + Math.random() * 0.9 : 1.5 + Math.random() * 1.2;
    }
    const want = vel.y < -0.35 ? 0.03 : this.target;
    this.tuckTarget = vel.y < -0.35 ? 1 : 0;
    this.flap += (want - this.flap) * damp(2.4, dt);
    this.tuck += (this.tuckTarget - this.tuck) * damp(2.2, dt);
    this.bank += (bank - this.bank) * damp(3, dt);
    this.phase += dt * lerp(4.6, 7.6, this.flap);
    const p = this.phase, A = this.flap, t = this.tuck;
    // the downstroke is slower than the upstroke; outer joints lag behind the shoulder
    const beat = (o) => Math.sin(p - o + 0.35 * Math.sin(p - o));
    const a1 = lerp(0.12, 0.10 + 0.60 * beat(0), A), a2 = lerp(-0.05, -0.12 + 0.42 * beat(0.75), A), a3 = lerp(0.14, 0.05 + 0.48 * beat(1.35), A);
    const fold = Math.max(0, Math.cos(p)) * 0.30 * A + t * 0.55;
    const tw = Math.cos(p) * 0.20 * A;
    for (const [s, k] of [['L', 1], ['R', -1]]) {
      const n = this.n;
      n[`wing_${s}_1`].rotation.set(tw, k * (fold * 0.7), k * a1);
      n[`wing_${s}_2`].rotation.set(tw * 0.6, k * (0.10 + fold * -0.25 + t * 0.8), k * a2);
      n[`wing_${s}_3`].rotation.set(tw * 0.5, k * (0.08 + fold * 0.9), k * a3);
    }
    this.n.tail.rotation.set(-0.06 + 0.05 * Math.sin(p) * A, 0, -this.bank * 0.35);
    this.n.head.rotation.set(0.08 - Math.asin(vel.y) * -0.35, 0, -this.bank * 0.5);
    this.root.position.copy(pos);
    this.root.position.y += -0.16 * beat(0.2) * A;
    this._m.lookAt(vel, this._back.set(0, 0, 0), THREE.Object3D.DEFAULT_UP);
    this.root.quaternion.setFromRotationMatrix(this._m).multiply(this._q.setFromAxisAngle(this._z, this.bank));
  }
}
