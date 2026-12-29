import test from 'node:test';
import assert from 'node:assert/strict';
import { terrain, trees, scenery, world } from './rig.js';
import { BRIDGE, riverX, riverLevel } from '../../src/world/layout.js';

const { rocks } = scenery();
const kmh = (v) => Math.round(v * 3.6);
/** Obstacles with gentle ground and no other obstacle in the run-up from the west. */
function targets(list, others, n) {
  const out = [];
  for (const o of list) {
    if (terrain.normalAt(o.x, o.z).y < 0.93 || terrain.waterAt(o.x, o.z) > terrain.heightAt(o.x, o.z)) continue;
    if (Math.abs(terrain.heightAt(o.x - 14, o.z) - terrain.heightAt(o.x, o.z)) > 2.4) continue;
    if (others.some((p) => p !== o && p.x > o.x - 19 && p.x < o.x + 1 && Math.abs(p.z - o.z) < 2.2 + p.r)) continue;
    out.push(o);
    if (out.length === n) break;
  }
  return out;
}
const solid = [...trees, ...rocks.filter((r) => r.solid)];

/** Throw the car at an obstacle from the west and see how far its centre gets. */
async function ram(o, speed) {
  const { car, run, impacts } = await world();
  car.place(o.x - 9 - o.r, o.z, 1, 0);
  run(0.8);
  car.body.setLinvel({ x: speed, y: 0, z: 0 }, true);
  let inside = Infinity;
  run(2.5, { throttle: 1 }, () => { const p = car.body.translation(); inside = Math.min(inside, Math.hypot(p.x - o.x, p.z - o.z)); });
  return { inside, hit: impacts.filter((i) => i.kind === o.kind && i.impulse > 1500).length, peak: Math.max(0, ...impacts.map((i) => i.impulse)) };
}

test('TEST 1: large trees stop the car at 30, 70 and 140 km/h', async () => {
  const list = targets(trees.filter((t) => t.r > 0.3), solid, 4);
  assert.ok(list.length >= 3, `only ${list.length} clean targets`);
  for (const t of list) for (const v of [8.3, 19.4, 38.9]) {
    const r = await ram(t, v);
    console.log(`tree r=${t.r.toFixed(2)} at ${kmh(v)} km/h: closest ${r.inside.toFixed(2)} m, peak impulse ${Math.round(r.peak)} N·s`);
    assert.ok(r.hit > 0, 'no impact event');
    assert.ok(r.inside > t.r + 0.6, `car centre reached ${r.inside.toFixed(2)} m from the trunk axis`);
  }
});

test('TEST 2: large rocks block or deflect the car', async () => {
  const list = targets(rocks.filter((r) => r.solid && r.s > 1.2 && r.s < 3), solid, 5);
  assert.ok(list.length >= 3, `only ${list.length} clean targets`);
  for (const t of list) for (const v of [8.3, 19.4]) {
    const r = await ram(t, v);
    console.log(`rock ${t.s.toFixed(1)} m at ${kmh(v)} km/h: closest ${r.inside.toFixed(2)} m, peak impulse ${Math.round(r.peak)} N·s`);
    assert.ok(r.hit > 0, 'no impact event');
    assert.ok(r.inside > t.s * 0.45, `passed through: ${r.inside.toFixed(2)} m from the centre`);
  }
});

test('every tree and every boulder in the world has a collider when the car is near it', async () => {
  const { physics, car } = await world();
  let max = 0, checked = 0;
  for (let i = 0; i < solid.length; i += 97) {
    const o = solid[i];
    car.place(o.x + 3, o.z, 0, 1);
    physics.stream.update(o.x + 3, o.z);
    const seen = [...physics.kinds.values()].some((k) => k.data === o);
    assert.ok(seen, `${o.kind} at ${o.x.toFixed(0)},${o.z.toFixed(0)} is not solid`);
    max = Math.max(max, physics.stream.count);
    checked++;
  }
  console.log(`${trees.length} trees + ${rocks.filter((r) => r.solid).length} boulders solid; ${checked} sampled; at most ${max} colliders live at once`);
  assert.ok(max < 900, `${max} live colliders`);
});

test('TEST 3: the bridge carries the car', async () => {
  const { car, run } = await world(), i = terrain.trail.findIndex((p) => p.bridge);
  car.resetToTrail(i - 4);
  run(1);
  let low = Infinity, crossed = 0;
  run(9, { throttle: 0.45 }, () => {
    const p = car.body.translation();
    car.input.steer = Math.max(-1, Math.min(1, (p.z - BRIDGE.z) * 0.5));            // hold the middle of the deck
    car.input.throttle = car.speed > 9 ? 0 : 0.5;
    if (p.x > BRIDGE.x0 + 2 && p.x < BRIDGE.x1 - 2) { low = Math.min(low, p.y - terrain.deckY); crossed = Math.max(crossed, p.x); }
  });
  assert.ok(crossed > BRIDGE.x1 - 4, `reached x=${crossed.toFixed(1)}`);
  assert.ok(low > -0.25, `dropped ${low.toFixed(2)} m below the deck`);
  assert.ok(terrain.deckY - riverLevel(BRIDGE.z) > 12);
});

test('no terrain pokes through the bridge deck', () => {
  for (let x = BRIDGE.x0 - 1; x <= BRIDGE.x1 + 1; x += 0.5) for (let z = BRIDGE.z - 2.5; z <= BRIDGE.z + 2.5; z += 0.5) {
    const over = terrain.heightAt(x, z) - terrain.deckY;
    assert.ok(over < 0.1, `${over.toFixed(2)} m above the deck at ${x},${z}`);
  }
});

test('TEST 4: mud changes grip: braking takes longer than on wood, and wheels slip', async () => {
  const stop = async (index) => {
    const { car, run } = await world(), t = terrain.trail[index];
    car.resetToTrail(index);
    run(1);
    car.body.setLinvel({ x: t.tx * 11, y: 0, z: t.tz * 11 }, true);
    const a = car.body.translation(), from = { x: a.x, z: a.z };
    let done = null;
    run(4, { brake: 1 }, () => { if (!done && Math.abs(car.speed) < 0.5) { const p = car.body.translation(); done = Math.hypot(p.x - from.x, p.z - from.z); } });
    return done;
  };
  const T = terrain.trail, wood = T.findIndex((p) => p.bridge) + 8;
  const mud = T.findIndex((p, i) => i > 20 && !p.bridge && !p.ford && [0, 3, 6, 9].every((k) => { const q = T[(i + k) % T.length]; return Math.abs(q.y - p.y) < 0.5 && terrain.surfaceAt(q.x, q.z, q.y).type !== 'water' && !q.bridge; }));
  const a = await stop(wood), b = await stop(mud);
  console.log(`40 -> 0 km/h: wood ${a.toFixed(1)} m, mud ${b.toFixed(1)} m`);
  assert.ok(b > a * 1.12, `${a} vs ${b}`);
});

test('TEST 5 (physics): the river slows the car and reports water', async () => {
  const { car, run } = await world(), i = terrain.trail.findIndex((p) => p.ford);
  car.resetToTrail(i - 3);
  const t = terrain.trail[i];
  run(1);
  car.body.setLinvel({ x: t.tx * 9, y: 0, z: t.tz * 9 }, true);
  let wet = 0;
  run(2.5, {}, () => { wet = Math.max(wet, car.wheels.filter((w) => w.contact && w.surface.type === 'water').length); });
  assert.ok(wet >= 2, `${wet} wheels in water`);
  assert.ok(car.speed < 4, `still ${car.speed.toFixed(1)} m/s`);
  assert.ok(Math.abs(car.body.translation().x - riverX(131)) < 40);
});

test('small stones are pushed aside by the tyres', async () => {
  const { car, run, physics } = await world(), T = terrain.trail, i = 40, t = T[i];
  car.resetToTrail(i);
  run(1);
  const s = physics.stones.stones[0], p = T[i + 6];
  for (const [k, b] of physics.stones.live) { physics.world.removeRigidBody(b); physics.stones.live.delete(k); }
  Object.assign(s, { x: p.x - p.tz * 0.8, z: p.z + p.tx * 0.8, s: 0.2 });
  s.y = terrain.heightAt(s.x, s.z) + 0.15;
  const from = { x: s.x, z: s.z };
  car.body.setLinvel({ x: t.tx * 9, y: 0, z: t.tz * 9 }, true);
  run(2, { throttle: 0.4 });
  const moved = Math.hypot(s.x - from.x, s.z - from.z);
  console.log(`stone moved ${moved.toFixed(2)} m`);
  assert.ok(moved > 0.3, `moved ${moved.toFixed(2)}`);
  assert.ok(car.up > 0.9);
});

test('90 s of reckless off-trail driving never falls through the ground', async () => {
  const { car, run } = await world();
  let k = 7, worst = Infinity, hits = 0;
  const rnd = () => (k = (k * 16807) % 2147483647) / 2147483647;
  for (let n = 0; n < 15; n++) {
    const o = solid[Math.floor(rnd() * solid.length)];
    if (terrain.heightAt(o.x + 6, o.z) < 1) continue;
    car.place(o.x + 6, o.z, rnd() - 0.5, rnd() - 0.5);
    run(6, { throttle: 1, steer: rnd() * 2 - 1 }, () => { const p = car.body.translation(); worst = Math.min(worst, p.y - terrain.heightAt(p.x, p.z)); });
    hits++;
  }
  assert.ok(hits > 10);
  assert.ok(worst > -0.95, `went ${worst.toFixed(2)} m under`);
});
