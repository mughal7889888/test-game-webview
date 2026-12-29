import test from 'node:test';
import assert from 'node:assert/strict';
import { TerrainData } from '../../src/world/TerrainData.js';
import { Physics } from '../../src/physics/Physics.js';
import { VehicleSim } from '../../src/vehicle/VehicleSim.js';
import { START } from '../../src/world/layout.js';

test('a simple autopilot can drive a full lap: bridge, forest, ford and climb', async () => {
  const terrain = await new TerrainData().build();
  const physics = await Physics.create(terrain);
  const car = new VehicleSim(physics, terrain);
  const T = terrain.trail, n = T.length;
  let idx = terrain.nearestTrail(START.x, START.z).index;
  car.resetToTrail(idx);
  car.enabled = true;
  let travelled = 0, stuck = 0, top = 0, forded = false, bridged = false, s = 0;
  for (; s < 60 * 420 && travelled < n; s++) {
    const p = car.body.translation(), q = car.body.rotation();
    for (let k = 1; k < 8; k++) {
      const a = T[(idx + 1) % n], b = T[idx];
      if ((a.x - p.x) ** 2 + (a.z - p.z) ** 2 < (b.x - p.x) ** 2 + (b.z - p.z) ** 2) { idx = (idx + 1) % n; travelled++; } else break;
    }
    const look = T[(idx + 4 + Math.round(car.speed * 0.45)) % n];
    const yaw = Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
    const want = Math.atan2(look.x - p.x, look.z - p.z), err = Math.atan2(Math.sin(want - yaw), Math.cos(want - yaw));
    car.input.steer = Math.max(-1, Math.min(1, err * 2.4));
    const target = Math.abs(err) > 0.3 ? 5 : 10;
    car.input.throttle = car.speed < target ? 0.85 : 0;
    car.input.brake = car.speed > target + 2 ? 0.5 : 0;
    physics.step();
    top = Math.max(top, car.speed);
    stuck = car.speed < 0.4 ? stuck + 1 : 0;
    forded ||= T[idx].ford; bridged ||= T[idx].bridge;
    assert.ok(stuck < 60 * 6, `stuck at ${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)} idx ${idx}`);
    assert.ok(Math.hypot(T[idx].x - p.x, T[idx].z - p.z) < 9, `left the trail at ${p.x.toFixed(1)},${p.z.toFixed(1)}`);
    assert.ok(car.up > 0.5, `rolled at ${p.x.toFixed(1)},${p.z.toFixed(1)}`);
  }
  assert.ok(travelled >= n, 'lap not completed');
  assert.ok(forded && bridged);
  console.log(`lap ${(n * 1.5).toFixed(0)} m in ${(s / 60).toFixed(0)} s, top ${(top * 3.6).toFixed(0)} km/h`);
});
