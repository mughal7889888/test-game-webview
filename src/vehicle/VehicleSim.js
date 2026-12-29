import { clamp, damp, lerp } from '../core/math.js';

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
  stiffness: 27,
  compression: 3.0,
  relaxation: 4.2,
  maxDriveForce: 13500,
  powerW: 135000,
  reverseForce: 9000,
  maxReverse: 6.5,
  brakeImpulse: 62,
  handbrakeImpulse: 95,
  maxSteer: 0.6,
  baseGrip: 1.75,
  gears: [0, 3.2, 6.2, 10.0, 15.0, 24.0],   // upshift speeds, m/s
};

/** 4x4 simulation on Rapier's raycast vehicle: independent suspension rays, 4WD, surface grip and gears. */
export class VehicleSim {
  constructor(physics, terrain) {
    this.physics = physics;
    this.terrain = terrain;
    const R = physics.RAPIER, w = physics.world;
    this.body = w.createRigidBody(R.RigidBodyDesc.dynamic().setCanSleep(false).setAngularDamping(0.5).setLinearDamping(0.02).setCcdEnabled(true));
    const box = (hx, hy, hz, y, z, r) => w.createCollider(R.ColliderDesc.roundCuboid(hx - r, hy - r, hz - r, r).setTranslation(0, y, z).setDensity(0).setFriction(0.35), this.body);
    box(0.88, 0.3, 2.12, 0.92, 0, 0.12);
    box(0.72, 0.4, 1.2, 1.6, -0.75, 0.12);
    const m = SPEC.mass;
    this.body.setAdditionalMassProperties(m, { x: 0, y: 0.6, z: 0.05 }, { x: m * 1.55, y: m * 1.75, z: m * 0.62 }, { x: 0, y: 0, z: 0, w: 1 }, true);

    this.vc = w.createVehicleController(this.body);
    this.vc.indexUpAxis = 1;
    this.vc.setIndexForwardAxis = 2;
    WHEELS.forEach((p, i) => {
      this.vc.addWheel({ x: p.x, y: SPEC.hardpointY, z: p.z }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, SPEC.restLength, SPEC.wheelRadius);
      this.vc.setWheelSuspensionStiffness(i, SPEC.stiffness);
      this.vc.setWheelSuspensionCompression(i, SPEC.compression);
      this.vc.setWheelSuspensionRelaxation(i, SPEC.relaxation);
      this.vc.setWheelMaxSuspensionTravel(i, SPEC.travel);
      this.vc.setWheelMaxSuspensionForce(i, 40000);
    });
    this.wheels = WHEELS.map(() => ({ contact: false, length: SPEC.restLength, steer: 0, spin: 0, surface: { type: 'mud', grip: 0.86, wet: 0.5 }, slip: 0, point: null }));
    this.input = { throttle: 0, brake: 0, reverse: 0, steer: 0, handbrake: 0 };
    this.enabled = false;
    this.speed = 0;          // signed, m/s
    this.steer = 0;
    this.gear = 'N';
    this.rpm = 800;
    this.braking = false;
    this.reversing = false;
    this.prev = this.#pose();
    this.curr = this.#pose();
    physics.onStep((dt) => this.#step(dt));
    physics.afterStep.push(() => { this.curr = this.#pose(); });
  }

  #pose() {
    const p = this.body.translation(), q = this.body.rotation();
    return { p: { x: p.x, y: p.y, z: p.z }, q: { x: q.x, y: q.y, z: q.z, w: q.w } };
  }

  /** Put the vehicle on its wheels at a point, facing (dx, dz). */
  place(x, z, dx, dz, y = this.terrain.heightAt(x, z)) {
    const yaw = Math.atan2(dx, dz);
    this.body.setTranslation({ x, y: y + 0.25, z }, true);
    this.body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.speed = 0;
    this.steer = 0;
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

    // reverse pedal acts as a brake until nearly stopped, throttle does the same while rolling back
    let drive = 0, brake = inp.brake;
    if (inp.reverse > 0) {
      if (v > 0.8) brake = Math.max(brake, inp.reverse);
      else drive = -inp.reverse * SPEC.reverseForce * clamp((SPEC.maxReverse - av) / 1.5);
    } else if (inp.throttle > 0) {
      if (v < -1.2) brake = Math.max(brake, inp.throttle);
      else drive = inp.throttle * Math.min(SPEC.maxDriveForce, SPEC.powerW / Math.max(av, 1)) * clamp((25 - av) / 4);
    }
    if (brake > 0 || inp.handbrake > 0) drive *= 1 - Math.max(brake, inp.handbrake * 0.7);
    this.braking = this.enabled && brake > 0.05;
    this.reversing = drive < 0;

    // speed-sensitive steering
    const limit = lerp(SPEC.maxSteer, 0.13, clamp((av - 2) / 19));
    this.steer += (inp.steer * limit - this.steer) * damp(inp.steer ? 5.5 : 8, dt);

    this.wheels.forEach((w, i) => {
      const def = WHEELS[i], pt = this.vc.wheelContactPoint(i);
      if (pt && w.contact) w.surface = this.terrain.surfaceAt(pt.x, pt.z, pt.y);
      const hand = !def.front && inp.handbrake > 0;
      const grip = SPEC.baseGrip * w.surface.grip;
      this.vc.setWheelEngineForce(i, drive / 4);
      this.vc.setWheelBrake(i, brake * SPEC.brakeImpulse * (def.front ? 1.15 : 0.85) + (hand ? inp.handbrake * SPEC.handbrakeImpulse : 0) + (drive === 0 ? (av < 0.6 ? 14 : 1.6) : 0));
      this.vc.setWheelFrictionSlip(i, hand ? grip * 0.62 : grip);
      this.vc.setWheelSideFrictionStiffness(i, hand ? 0.5 : 0.95);
      this.vc.setWheelSteering(i, def.front ? this.steer : 0);
    });
    this.vc.updateVehicle(dt, this.physics.RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC);

    // air drag and water resistance
    const lv = this.body.linvel(), wet = this.wheels.reduce((s, w) => s + (w.contact && w.surface.type === 'water' ? w.surface.depth : 0), 0);
    const k = (0.9 * av + wet * 500) * dt;
    this.body.applyImpulse({ x: -lv.x * k, y: 0, z: -lv.z * k }, true);

    this.wheels.forEach((w, i) => {
      w.contact = this.vc.wheelIsInContact(i);
      w.length = this.vc.wheelSuspensionLength(i) ?? SPEC.restLength;
      w.steer = WHEELS[i].front ? this.steer : 0;
      w.point = this.vc.wheelContactPoint(i);
      // visual spin: rolls with the ground, locks under handbrake, over-spins with throttle on slick ground
      const locked = !WHEELS[i].front && inp.handbrake > 0;
      const over = drive !== 0 ? Math.sign(drive) * (w.contact ? clamp(Math.abs(drive) / 13500 - av / 9) * 3.2 * (1.25 - w.surface.grip) : 5) : 0;
      w.slip = locked ? clamp(av / 6) : clamp(Math.abs(over) / 2);
      w.spin += locked ? 0 : ((v + over) / SPEC.wheelRadius) * dt;
    });
    this.#gearbox(inp, v, av, dt);
  }

  #forwardSpeed() {
    const q = this.body.rotation(), l = this.body.linvel();
    return l.x * 2 * (q.x * q.z + q.w * q.y) + l.y * 2 * (q.y * q.z - q.w * q.x) + l.z * (1 - 2 * (q.x * q.x + q.y * q.y));
  }

  #gearbox(inp, v, av, dt) {
    const G = SPEC.gears;
    let target = 800;
    if (inp.reverse > 0 && v <= 0.8 || v < -0.8) {
      this.gear = 'R';
      target = 1000 + (av / SPEC.maxReverse) * 2600 + inp.reverse * 500;
    } else if (av < 0.4 && !inp.throttle) {
      this.gear = 'N';
    } else {
      let g = typeof this.gear === 'number' ? this.gear : 1;
      if (g < 5 && av > G[g] * 0.97) g++;
      else if (g > 1 && av < G[g - 1] * 0.74) g--;
      this.gear = g;
      target = 1050 + (av / G[g]) * 2500 + inp.throttle * 450;
    }
    this.rpm += (clamp(target, 800, 4200) - this.rpm) * damp(6, dt);
  }

  get up() {
    const q = this.body.rotation();
    return 1 - 2 * (q.x * q.x + q.z * q.z);
  }
}
