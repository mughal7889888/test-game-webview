import test from 'node:test';
import assert from 'node:assert/strict';
import { TerrainData } from '../../src/world/TerrainData.js';
import { Physics } from '../../src/physics/Physics.js';
import { VehicleSim } from '../../src/vehicle/VehicleSim.js';
import { BRIDGE, riverX, riverLevel, FALLS, START } from '../../src/world/layout.js';

const terrain = await new TerrainData().build();
async function rig(x = START.x, z = START.z) {
  const physics = await Physics.create(terrain);
  const car = new VehicleSim(physics, terrain);
  const t = terrain.nearestTrail(x, z);
  car.resetToTrail(t.index);
  car.enabled = true;
  const run = (s, input = {}) => {
    Object.assign(car.input, { throttle: 0, brake: 0, reverse: 0, steer: 0, handbrake: 0 }, input);
    for (let i = 0; i < s * 60; i++) physics.step();
  };
  run(2);
  return { physics, car, run };
}
const yaw = (c) => { const q = c.body.rotation(); return Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)); };
const turn = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

test('terrain: trail grade is drivable, falls drop into the pool', () => {
  const T = terrain.trail;
  let max = 0;
  T.forEach((p, i) => { max = Math.max(max, Math.abs(T[(i + 1) % T.length].y - p.y) / 1.5); });
  assert.ok(max < 0.3, `max grade ${max}`);
  assert.ok(terrain.heightAt(0, FALLS.z - 6) > 85);
  assert.ok(terrain.heightAt(0, FALLS.z + 14) < 14);
  assert.ok(terrain.deckY - riverLevel(BRIDGE.z) > 12, 'gorge is deep under the bridge');
  assert.ok(terrain.heightAt(riverX(BRIDGE.z), BRIDGE.z) < riverLevel(BRIDGE.z));
});

test('physics heightfield matches the visual height function', async () => {
  const { physics } = await rig();
  const { RAPIER, world } = physics;
  for (const [x, z] of [[-100, 20], [60, 40], [150, -60], [-60, 100], [90, -90]]) {
    const hit = world.castRay(new RAPIER.Ray({ x, y: 400, z }, { x: 0, y: -1, z: 0 }), 800, true);
    assert.ok(Math.abs(400 - hit.timeOfImpact - terrain.heightAt(x, z)) < 0.35, `at ${x},${z}`);
  }
});

test('settles on four wheels with working suspension', async () => {
  const { car } = await rig();
  assert.ok(car.wheels.every((w) => w.contact));
  assert.ok(car.up > 0.95);
  assert.ok(Math.abs(car.speed) < 0.3, `creep ${car.speed}`);
  for (const w of car.wheels) assert.ok(w.length > 0.25 && w.length < 0.52, `length ${w.length}`);
});

test('accelerates forwards, brakes, then reverses', async () => {
  const { car, run } = await rig();
  run(3, { throttle: 1 });
  const v = car.speed;
  assert.ok(v > 6, `speed ${v}`);
  run(1.6, { brake: 1 });
  assert.ok(Math.abs(car.speed) < 0.8, `after brake ${car.speed}`);
  run(2, { reverse: 1 });
  assert.ok(car.speed < -2, `reverse ${car.speed}`);
  assert.equal(car.gear, 'R');
});

test('steers left and right', async () => {
  for (const s of [1, -1]) {
    const { car, run } = await rig();
    run(1.2, { throttle: 0.7 });
    const a = yaw(car);
    run(1, { throttle: 0.4, steer: s });
    const d = turn(a, yaw(car));
    assert.ok(d * s > 0.15, `steer ${s} turned ${d}`);   // +steer = left = +yaw
    assert.ok(car.up > 0.8);
  }
});

test('handbrake stops the car', async () => {
  const { car, run } = await rig();
  run(2, { throttle: 1 });
  const v = car.speed;
  run(2.5, { handbrake: 1 });
  assert.ok(car.speed < v * 0.35, `${v} -> ${car.speed}`);
});
