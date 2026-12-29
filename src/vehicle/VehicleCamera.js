import * as THREE from 'three';
import { damp, clamp, lerp } from '../core/math.js';

export const CAMERA_MODES = [
  { id: 'chase', label: 'Chase', dist: 6.4, height: 2.35, look: 1.35, fov: 58 },
  { id: 'far', label: 'Wide', dist: 10.5, height: 4.3, look: 1.2, fov: 55 },
  { id: 'hood', label: 'Hood', local: [0, 1.52, 1.05], fov: 66 },
  { id: 'cockpit', label: 'Cockpit', local: [-0.37, 1.55, -0.12], fov: 70 },
];

/** Third-person follow camera with spring lag and ground avoidance, plus hood and cockpit views. */
export class VehicleCamera {
  constructor(camera, view, data) {
    this.camera = camera; this.view = view; this.data = data;
    this.mode = 0;
    this.yaw = 0; this.pos = new THREE.Vector3(); this.target = new THREE.Vector3();
    this.shake = 0;
    this._f = new THREE.Vector3(); this._q = new THREE.Quaternion(); this._p = new THREE.Vector3();
    this._flip = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
  }

  get current() { return CAMERA_MODES[this.mode]; }
  next() { this.mode = (this.mode + 1) % CAMERA_MODES.length; this.snap(); return this.current; }

  heading() {
    const f = this._f.set(0, 0, 1).applyQuaternion(this.view.quat);
    return Math.atan2(f.x, f.z);
  }

  /** Ideal chase pose, also used by the intro to blend into gameplay without a cut. */
  ideal(outPos, outTarget, yaw = this.heading(), m = CAMERA_MODES[0]) {
    const p = this.view.pos, portrait = this.camera.aspect < 1 ? 1.35 : 1, D = m.dist * portrait;
    outTarget.set(p.x + Math.sin(yaw) * 1.6, p.y + m.look, p.z + Math.cos(yaw) * 1.6);
    outPos.set(p.x - Math.sin(yaw) * D, p.y + m.height, p.z - Math.cos(yaw) * D);
    outPos.y = Math.max(outPos.y, this.data.heightAt(outPos.x, outPos.z) + 0.9);
  }

  snap() {
    this.yaw = this.heading();
    this.view.setInside(this.current.id === 'cockpit');
    this.camera.near = this.current.local ? 0.05 : 0.12;
    this.camera.updateProjectionMatrix();
    if (this.current.dist) this.ideal(this.pos, this.target, this.yaw, this.current);
  }

  update(dt, speed) {
    const m = this.current, cam = this.camera;
    if (m.local) {
      cam.position.copy(this._p.set(...m.local)).applyQuaternion(this.view.quat).add(this.view.pos);
      cam.quaternion.copy(this.view.quat).multiply(this._flip);
    } else {
      const h = this.heading(), dy = Math.atan2(Math.sin(h - this.yaw), Math.cos(h - this.yaw));
      this.yaw += dy * damp(lerp(1.6, 3.6, clamp(Math.abs(speed) / 6)), dt);
      this.ideal(this._p, this._f, this.yaw, m);
      const ty = this._f.clone();
      this.pos.x += (this._p.x - this.pos.x) * damp(11, dt);
      this.pos.z += (this._p.z - this.pos.z) * damp(11, dt);
      this.pos.y += (this._p.y - this.pos.y) * damp(4.5, dt);
      this.target.lerp(ty, damp(13, dt));
      cam.position.copy(this.pos);
      cam.position.y = Math.max(cam.position.y, this.data.heightAt(cam.position.x, cam.position.z) + 0.55);
      cam.up.set(0, 1, 0);
      cam.lookAt(this.target);
    }
    const fov = m.fov + clamp(Math.abs(speed) / 20) * 9;
    if (Math.abs(cam.fov - fov) > 0.02) { cam.fov += (fov - cam.fov) * damp(4, dt); cam.updateProjectionMatrix(); }
  }
}
