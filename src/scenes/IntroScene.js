import * as THREE from 'three';
import { smoothstep, lerp, easeInOut, clamp } from '../core/math.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const STEP = 2.5;                 // seconds between eagle path knots
export const INTRO_LENGTH = 37;

/**
 * Real-time opening. One continuous camera move, built by blending four rigs:
 * ocean orbit -> eagle chase and gorge descent -> SUV reveal -> gameplay camera.
 */
export class IntroScene {
  constructor(game) {
    this.g = game;
    this.eaglePath = new THREE.CatmullRomCurve3([
      V(-34, 26, 700), V(-26, 24, 600), V(-14, 29, 495), V(-4, 40, 385), V(3, 60, 270), V(6, 80, 155), V(9, 92, 45), V(8, 97, -55),
      V(3, 84, -125), V(-3, 47, -152), V(-22, 41, -134), V(-50, 50, -114), V(-96, 72, -70), V(-170, 104, 10), V(-260, 135, 110),
    ], false, 'catmullrom', 0.5);
    this.n = this.eaglePath.points.length - 1;
    this.v = Array.from({ length: 12 }, () => V(0, 0, 0));
  }

  enter() {
    const g = this.g;
    this.t = 0;
    this.fired = new Set();
    g.parkVehicle();
    g.view.setHeadlights(false, true);
    g.sim.engineOn = false;
    g.eagle.root.visible = true;
    g.ui.screen('intro');
    const c = g.view.pos;
    const cam = [
      [11.5, V(12, 84, 222)], [14.5, V(17, 104, 92)], [17, V(16, 106, -2)], [19.2, V(12, 84, -78)], [21.4, V(8, 42, -122)], [23.3, V(5, 19.5, -140)],
      [25, V(-6, 21, -137)], [26.8, V(-26, 40, -124)], [28.6, V(c.x + 15, c.y + 4.4, c.z - 5)], [30.4, V(c.x + 7.5, c.y + 1.4, c.z - 2.6)], [33, V(c.x + 6, c.y + 1.3, c.z - 4)],
    ];
    this.camTimes = cam.map((k) => k[0]);
    this.camPath = new THREE.CatmullRomCurve3(cam.map((k) => k[1]), false, 'catmullrom', 0.5);
  }

  #eagleAt(t, out) { return this.eaglePath.getPoint(clamp(t / STEP / this.n), out); }

  #camAt(t, out) {
    const T = this.camTimes, n = T.length - 1;
    let i = 0;
    while (i < n - 1 && t > T[i + 1]) i++;
    return this.camPath.getPoint((i + clamp((t - T[i]) / (T[i + 1] - T[i]))) / n, out);
  }

  #once(id, at, fn) { if (this.t >= at && !this.fired.has(id)) { this.fired.add(id); fn(); } }

  update(dt) {
    const g = this.g, cam = g.engine.camera, t = (this.t += dt), [e, e2, vel, pos, tgt, p1, t1, right, car, tmp] = this.v;
    const A = g.audio;

    // eagle
    this.#eagleAt(t, e); this.#eagleAt(t + 0.12, e2);
    vel.subVectors(e2, e);
    const v0 = tmp.copy(vel).normalize();
    this.#eagleAt(t + 0.9, e2); this.#eagleAt(t + 1.02, p1);
    const next = p1.sub(e2).normalize(), bank = clamp((v0.z * next.x - v0.x * next.z) * -2.2, -1.1, 1.1);
    if (t < this.n * STEP) g.eagle.update(dt, e, v0, bank); else g.eagle.root.visible = false;

    // weather: open sky at sea, closing in to rain in the gorge
    const w1 = smoothstep(6, 13, t), w2 = smoothstep(17, 26, t);
    if (t < 13) g.world.atmosphere.set('ocean', 'valley', w1);
    else if (t < 27) g.world.atmosphere.set('valley', 'jungle', w2);

    // rig 1: orbit the eagle from the sunward side round to its tail
    const o = easeInOut(clamp((t - 1.2) / 9)), ang = lerp(-2.05, 0.35, o), dist = lerp(7.5, 15, smoothstep(5, 12, t)) - 1.5 * Math.sin(clamp(t / 5) * Math.PI);
    pos.set(e.x + Math.sin(ang) * dist, e.y + lerp(-0.6, 4.6, o), e.z + Math.cos(ang) * dist);
    pos.y = Math.max(pos.y, 3);
    tgt.copy(e).addScaledVector(v0, lerp(0, 12, o));
    tgt.y += lerp(0.6, 0, o);

    // rig 2: over the coast, up to the lip, down the face of the falls and up the bank
    const b1 = smoothstep(11.5, 14.5, t);
    if (b1 > 0) {
      this.#camAt(t, p1);
      const toFalls = smoothstep(16.5, 20, t), toCar = smoothstep(24.2, 27.6, t);
      t1.copy(e).lerp(tmp.set(0, lerp(70, 40, smoothstep(18, 23, t)), -183), toFalls * 0.93).lerp(car.copy(g.view.pos).add(tmp.set(0, 1.1, 0)), toCar);
      pos.lerp(p1, b1); tgt.lerp(t1, b1);
    }

    // rig 3: low sweep across the nose of the SUV, then round its flank
    const b3 = smoothstep(29.0, 31.0, t);
    const yaw = g.vcam.heading();
    if (b3 > 0) {
      const a = lerp(0.42, 1.95, easeInOut(clamp((t - 31.6) / 4.2))), d = lerp(5.6, 6.6, smoothstep(31, 35, t));
      car.copy(g.view.pos);
      p1.set(car.x + Math.sin(yaw + a) * d, car.y + lerp(1.0, 1.7, smoothstep(31.5, 34.5, t)), car.z + Math.cos(yaw + a) * d);
      p1.y = Math.max(p1.y, g.world.data.heightAt(p1.x, p1.z) + 0.6);
      t1.set(car.x + Math.sin(yaw) * lerp(1.1, 0.2, b3), car.y + 1.05, car.z + Math.cos(yaw) * lerp(1.1, 0.2, b3));
      pos.lerp(p1, b3); tgt.lerp(t1, b3);
    }

    // rig 4: settle into the chase camera so gameplay starts without a cut
    const b4 = easeInOut(clamp((t - 34.0) / (INTRO_LENGTH - 34.0)));
    if (b4 > 0) {
      g.vcam.ideal(p1, t1, yaw);
      // swing around the tail instead of cutting through the body
      const cx = g.view.pos.x, cz = g.view.pos.z, a0 = Math.atan2(pos.x - cx, pos.z - cz), a1 = Math.atan2(p1.x - cx, p1.z - cz);
      const da = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0)), r = lerp(Math.hypot(pos.x - cx, pos.z - cz), Math.hypot(p1.x - cx, p1.z - cz), b4);
      pos.set(cx + Math.sin(a0 + da * b4) * r, lerp(pos.y, p1.y, b4), cz + Math.cos(a0 + da * b4) * r);
      tgt.lerp(t1, b4);
    }

    // breathing handheld motion, fading out before control is handed over
    const h = 0.05 * (1 - b3) + 0.012 * (1 - b4);
    pos.x += Math.sin(t * 1.1) * h * 2; pos.y += Math.sin(t * 1.7) * h * 1.6;
    pos.y = Math.max(pos.y, g.world.data.heightAt(pos.x, pos.z) + 0.6);
    cam.position.copy(pos);
    cam.up.set(0, 1, 0);
    cam.lookAt(tgt);
    right.setFromMatrixColumn(cam.matrixWorld, 0);
    const portrait = cam.aspect < 1 ? 12 : 0;
    const fov = lerp(lerp(lerp(44, 56, b1), 46, b3), 58, b4) + portrait * (1 - b4);
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
    g.engine.look.fade = Math.max(0, 1 - t / 1.8);

    // sound cues
    const pan = clamp(right.dot(tmp.subVectors(e, pos).normalize()));
    this.#once('cry1', 1.6, () => A.play('eagle', { gain: 0.5, pan, echo: 0.25 }));
    this.#once('cry2', 9.5, () => A.play('eagle', { gain: 0.38, rate: 0.94, echo: 0.5 }));
    this.#once('cry3', 17.4, () => A.play('eagle', { gain: 0.42, rate: 1.04, echo: 0.9 }));
    if (g.eagle.root.visible && Math.sin(g.eagle.phase) < -0.95 && g.eagle.flap > 0.5) {
      if (!this.beat) { this.beat = true; A.play('wing', { gain: 0.35 / (1 + e.distanceTo(pos) / 9), rate: 0.8 }); }
    } else this.beat = false;
    this.#once('lights', 31.0, () => g.view.setHeadlights(true));
    this.#once('start', 31.7, () => A.play('starter', { gain: 0.85, echo: 0.15 }));
    this.#once('idle', 32.9, () => { g.sim.engineOn = true; g.sim.rpm = 1700; });
    A.ambience(cam.position, g.world.atmosphere.state.rain, 0.35 * (1 - w2) + 0.05);
    if (g.sim.engineOn) A.vehicle(g.sim, false);

    if (t >= INTRO_LENGTH) g.go('drive');
  }

  exit() {
    const g = this.g;
    g.eagle.root.visible = false;
    g.world.atmosphere.set('jungle');
    g.view.setHeadlights(true, true);
    g.engine.look.fade = 0;
  }
}
