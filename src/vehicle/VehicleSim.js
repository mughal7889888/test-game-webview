import { clamp, damp, lerp } from '../core/math.js';
import { GROUPS } from '../physics/groups.js';

/** Wheel order used everywhere. The body frame is +z forward, +x left, y = 0 at the ground. */
export const WHEELS = [
  { name: 'FL', x: 0.8, z: 1.38, front: true },
  { name: 'FR', x: -0.8, z: 1.38, front: true },
  { name: 'RL', x: 0.8, z: -1.37, front: false },
  { name: 'RR', x: -0.8, z: -1.37, front: false },
];

export const SPEC = {
  mass: 2050,
  wheelRadius: 0.43,
  hardpointY: 0.86,
  restLength: 0.52,
  travel: 0.27,
  stiffness: 23,
  compression: 2.6,
  relaxation: 3.6,
  antiRoll: [11000, 7000],                       // N per metre of left/right suspension difference, front and rear
  torque: [[800, 230], [1400, 400], [1900, 470], [2700, 460], [3400, 400], [4000, 320], [4400, 0]],   // rpm, Nm: 2.8 l turbo diesel
  ratios: [0, 3.9, 2.25, 1.5, 1.08, 0.82],
  reverseRatio: 3.6,
  finalDrive: 3.9,
  driveline: 0.86,
  shiftTime: 0.26,
  maxReverse: 6.5,
  brakeImpulse: 105,
  handbrakeImpulse: 120,
  maxSteer: 0.6,
  baseGrip: 1.2,
  drag: 0.8,                                     // N per (m/s)²
};

const torqueAt = (rpm) => {
  const T = SPEC.torque;
  for (let i = 1; i < T.length; i++) if (rpm <= T[i][0]) return lerp(T[i - 1][1], T[i][1], clamp((rpm - T[i - 1][0]) / (T[i][0] - T[i - 1][0])));
  return 0;
};

/** 4x4 simulation on Rapier's raycast vehicle: suspension, anti-roll bars, engine and gearbox, and per-surface grip and drag. */
export class VehicleSim {
  constructor(physics, terrain) {
    this.physics = physics;
    this.terrain = terrain;
    const R = physics.RAPIER, w = physics.world;
    this.body = w.createRigidBody(R.RigidBodyDesc.dynamic().setCanSleep(false).setAngularDamping(0.4).setCcdEnabled(true)
      .setDominanceGroup(1));      // loose stones give way to two tonnes of car and can never wedge it
    physics.focus = this.body;
    const box = (hx, hy, hz, y, z, r) => w.createCollider(R.ColliderDesc.roundCuboid(hx - r, hy - r, hz - r, r).setTranslation(0, y, z).setDensity(0).setFriction(0.35)
      .setCollisionGroups(GROUPS.car).setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(24000), this.body);
    box(0.88, 0.3, 2.12, 0.92, 0, 0.12);
    box(0.72, 0.4, 1.2, 1.6, -0.75, 0.12);
    for (const p of WHEELS) w.createCollider(R.ColliderDesc.ball(0.38).setTranslation(p.x, 0.55, p.z).setDensity(0).setFriction(0.5).setCollisionGroups(GROUPS.wheel), this.body);
    const m = SPEC.mass;
    this.body.setAdditionalMassProperties(m, { x: 0, y: 0.62, z: 0.08 }, { x: m * 1.55, y: m * 1.75, z: m * 0.62 }, { x: 0, y: 0, z: 0, w: 1 }, true);

    this.vc = w.createVehicleController(this.body);
    this.vc.indexUpAxis = 1;
    this.vc.setIndexForwardAxis = 2;
    WHEELS.forEach((p, i) => {
      this.vc.addWheel({ x: p.x, y: SPEC.hardpointY, z: p.z }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, SPEC.restLength, SPEC.wheelRadius);
      this.vc.setWheelSuspensionStiffness(i, SPEC.stiffness);
      this.vc.setWheelSuspensionCompression(i, SPEC.compression);
      this.vc.setWheelSuspensionRelaxation(i, SPEC.relaxation);
      this.vc.setWheelMaxSuspensionTravel(i, SPEC.travel);
      this.vc.setWheelMaxSuspensionForce(i, 32000);
    });
    this.wheels = WHEELS.map(() => ({ contact: false, length: SPEC.restLength, steer: 0, spin: 0, surface: { type: 'mud', grip: 0.7, wet: 0.5, roll: 0.05 }, slip: 0, over: 0, point: null }));
    this.input = { throttle: 0, brake: 0, reverse: 0, steer: 0, handbrake: 0 };
    this.enabled = false;
    this.speed = 0;          // signed, m/s
    this.steer = 0;
    this.throttle = 0;       // smoothed pedal, so power arrives like a real engine
    this.gear = 'N';
    this.rpm = 800;
    this.shift = 0;          // seconds left of the current gear change
    this.shiftHold = 0;
    this.braking = false;
    this.reversing = false;
    this.prev = this.#pose();
    this.curr = this.#pose();
    physics.onStep((dt) => this.#step(dt));
    physics.afterStep.push(() => { this.#keepAboveGround(); this.curr = this.#pose(); });
  }

  #pose() {
    const p = this.body.translation(), q = this.body.rotation();
    return { p: { x: p.x, y: p.y, z: p.z }, q: { x: q.x, y: q.y, z: q.z, w: q.w } };
  }

  /** Last line of defence: whatever happens, the car is never left under the terrain. */
  #keepAboveGround() {
    const p = this.body.translation(), g = this.terrain.heightAt(p.x, p.z);
    if (p.y > g - 0.9) return;
    this.body.setTranslation({ x: p.x, y: g + 0.3, z: p.z }, true);
    const v = this.body.linvel();
    this.body.setLinvel({ x: v.x * 0.5, y: Math.max(0, v.y), z: v.z * 0.5 }, true);
  }

  /** Put the vehicle on its wheels at a point, facing (dx, dz). */
  place(x, z, dx, dz, y = this.terrain.heightAt(x, z)) {
    const yaw = Math.atan2(dx, dz);
    this.body.setTranslation({ x, y: y + 0.25, z }, true);
    this.body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.speed = this.steer = this.throttle = this.shift = 0;
    this.gear = 'N';
    this.prev = this.curr = this.#pose();
  }

  /** Recover to the nearest point of the trail (or a given trail index). */
  resetToTrail(index) {
    const T = this.terrain.trail, p = this.body.translation();
    if (index === undefined) {
      let bd = Infinity;
      T.forEach((t, i) => {
        if (t.ford) return;
        const d = (t.x - p.x) ** 2 + (t.z - p.z) ** 2;
        if (d < bd) { bd = d; index = i; }
      });
    }
    const t = T[index];
    this.place(t.x, t.z, t.tx, t.tz, Math.max(t.y, this.terrain.heightAt(t.x, t.z)));
  }

  #step(dt) {
    this.prev = this.curr = this.#pose();
    const inp = this.enabled ? this.input : { throttle: 0, brake: 1, reverse: 0, steer: 0, handbrake: 1 };
    const v = (this.speed = this.#forwardSpeed()), av = Math.abs(v);

    // the reverse pedal brakes until nearly stopped, throttle does the same while rolling back
    let brake = inp.brake, pedal = 0, back = false;
    if (inp.reverse > 0) { if (v > 0.8) brake = Math.max(brake, inp.reverse); else { pedal = inp.reverse; back = true; } }
    else if (inp.throttle > 0) { if (v < -1.2) brake = Math.max(brake, inp.throttle); else pedal = inp.throttle; }
    this.throttle += (pedal - this.throttle) * damp(pedal > this.throttle ? 7 : 14, dt);
    if (pedal === 0 && this.throttle < 0.02) this.throttle = 0;
    let drive = pedal > 0 ? this.#powertrain(this.throttle, back, v, av, dt) : (this.#powertrain(0, v < -0.8, v, av, dt), 0);
    if (brake > 0 || inp.handbrake > 0) drive *= 1 - Math.max(brake, inp.handbrake * 0.7);
    this.braking = this.enabled && brake > 0.05;
    this.reversing = drive < 0;

    // speed-sensitive steering: quick at walking pace, calmer and slower the faster you go
    const limit = lerp(SPEC.maxSteer, 0.10, clamp((av - 2) / 24) ** 0.8);
    this.steer += (inp.steer * limit - this.steer) * damp(inp.steer ? lerp(6, 3.4, clamp(av / 20)) : 8, dt);

    this.wheels.forEach((w, i) => {
      const def = WHEELS[i], pt = this.vc.wheelContactPoint(i);
      if (pt && w.contact) w.surface = this.terrain.surfaceAt(pt.x, pt.z, pt.y);
      const hand = !def.front && inp.handbrake > 0;
      const grip = SPEC.baseGrip * w.surface.grip;
      const engineBrake = drive === 0 && typeof this.gear === 'number' && av > 1 ? 5.5 * SPEC.ratios[this.gear] / 3.9 : 0;
      // Rapier only limits tyre force while cornering, so straight-line traction and braking are capped here
      // by the load on each tyre. Past the limit a sliding tyre holds less than a rolling one.
      const hold = (this.vc.wheelSuspensionForce(i) || 0) * grip, cap = (f) => (f > hold ? hold * 0.86 : f);
      const want = Math.abs(drive) / 4;
      const stop = brake * SPEC.brakeImpulse * (def.front ? 1.15 : 0.85) + (hand ? inp.handbrake * SPEC.handbrakeImpulse : 0) + (drive === 0 ? (av < 0.6 ? 14 : engineBrake) : 0);
      w.over = drive === 0 ? 0 : w.contact ? clamp(want / Math.max(hold, 1) - 0.8, 0, 1) : 1;
      this.vc.setWheelEngineForce(i, Math.sign(drive) * cap(want));
      this.vc.setWheelBrake(i, cap(stop / dt) * dt);
      this.vc.setWheelFrictionSlip(i, hand ? grip * 0.62 : grip);
      this.vc.setWheelSideFrictionStiffness(i, hand ? 0.5 : 0.95);
      this.vc.setWheelSteering(i, def.front ? this.steer : 0);
    });
    this.vc.updateVehicle(dt, this.physics.RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC);
    this.#resistance(av, dt);
    this.#antiRoll(dt);

    this.wheels.forEach((w, i) => {
      w.contact = this.vc.wheelIsInContact(i);
      w.length = this.vc.wheelSuspensionLength(i) ?? SPEC.restLength;
      w.steer = WHEELS[i].front ? this.steer : 0;
      w.point = this.vc.wheelContactPoint(i);
      // tyres spin up when the engine asks for more than the surface can hold, and lock under the handbrake
      const locked = !WHEELS[i].front && inp.handbrake > 0;
      const over = Math.sign(drive) * w.over * (w.contact ? 7 * clamp(1.2 - av / 14) : 5);
      w.slip = locked ? clamp(av / 6) : clamp(Math.abs(over) / 2.5);
      w.spin += locked ? 0 : ((v + over) / SPEC.wheelRadius) * dt;
    });
  }

  /** Air drag, plus rolling resistance and water drag from whatever each tyre is in. */
  #resistance(av, dt) {
    const lv = this.body.linvel();
    let roll = 0, wade = 0;
    for (const w of this.wheels) if (w.contact) { roll += (w.surface.roll ?? 0.03) / 4; wade += w.surface.depth ?? 0; }
    const force = SPEC.drag * av * av + wade * 620 * av + roll * SPEC.mass * 9.81 * clamp(av / 1.5), k = (force / Math.max(av, 0.3)) * dt;
    this.body.applyImpulse({ x: -lv.x * k, y: 0, z: -lv.z * k }, true);
  }

  #antiRoll(dt) {
    const q = this.body.rotation(), up = { x: 2 * (q.x * q.y - q.w * q.z), y: 1 - 2 * (q.x * q.x + q.z * q.z), z: 2 * (q.y * q.z + q.w * q.x) };
    for (let a = 0; a < 2; a++) {
      const l = this.wheels[a * 2], r = this.wheels[a * 2 + 1];
      if (!l.contact || !r.contact) continue;
      const f = clamp((r.length - l.length) * SPEC.antiRoll[a], -3500, 3500) * dt;
      for (const [i, s] of [[a * 2, 1], [a * 2 + 1, -1]]) {
        const p = this.#toWorld(WHEELS[i].x, SPEC.hardpointY, WHEELS[i].z);
        this.body.applyImpulseAtPoint({ x: up.x * f * s, y: up.y * f * s, z: up.z * f * s }, p, true);
      }
    }
  }

  #toWorld(x, y, z) {
    const q = this.body.rotation(), p = this.body.translation();
    const tx = 2 * (q.y * z - q.z * y), ty = 2 * (q.z * x - q.x * z), tz = 2 * (q.x * y - q.y * x);
    return { x: p.x + x + q.w * tx + q.y * tz - q.z * ty, y: p.y + y + q.w * ty + q.z * tx - q.x * tz, z: p.z + z + q.w * tz + q.x * ty - q.y * tx };
  }

  #forwardSpeed() {
    const q = this.body.rotation(), l = this.body.linvel();
    return l.x * 2 * (q.x * q.z + q.w * q.y) + l.y * 2 * (q.y * q.z - q.w * q.x) + l.z * (1 - 2 * (q.x * q.x + q.y * q.y));
  }

  /** Engine torque through a five-speed automatic. Returns drive force in newtons and updates gear and rpm. */
  #powertrain(pedal, back, v, av, dt) {
    const wheelRpm = (av / SPEC.wheelRadius) * 9.549;
    this.shift = Math.max(0, this.shift - dt);
    this.shiftHold = Math.max(0, this.shiftHold - dt);
    let ratio;
    if (back) { this.gear = 'R'; ratio = SPEC.reverseRatio; } else if (pedal === 0 && av < 0.4) { this.gear = 'N'; ratio = 0; } else {
      let g = typeof this.gear === 'number' ? this.gear : 1;
      const rpm = wheelRpm * SPEC.ratios[g] * SPEC.finalDrive;
      if (!this.shiftHold) {
        if (g < 5 && rpm > lerp(2300, 3700, pedal)) { g++; this.shift = SPEC.shiftTime; this.shiftHold = 0.7; }
        else if (g > 1 && rpm < lerp(1150, 1900, pedal)) { g--; this.shift = SPEC.shiftTime * 0.7; this.shiftHold = 0.5; }
      }
      this.gear = g;
      ratio = SPEC.ratios[g];
    }
    // the torque converter lets the engine rev above wheel speed when pulling away
    const coupled = wheelRpm * ratio * SPEC.finalDrive, target = Math.max(800 + pedal * 1150 * clamp(1 - av / 7), coupled);
    this.rpm += (clamp(target, 800, 4400) - this.rpm) * damp(this.shift ? 14 : 9, dt);
    if (!pedal || !ratio) return 0;
    let f = (torqueAt(Math.max(coupled, 1500)) * pedal * ratio * SPEC.finalDrive * SPEC.driveline) / SPEC.wheelRadius;
    if (this.shift) f *= 0.25;
    return back ? -f * 0.7 * clamp((SPEC.maxReverse - av) / 1.5) : f;
  }

  get up() {
    const q = this.body.rotation();
    return 1 - 2 * (q.x * q.x + q.z * q.z);
  }
}
