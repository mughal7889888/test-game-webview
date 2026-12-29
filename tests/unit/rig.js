import { TerrainData } from '../../src/world/TerrainData.js';
import { Physics } from '../../src/physics/Physics.js';
import { VehicleSim } from '../../src/vehicle/VehicleSim.js';
import { TREES } from '../../src/world/plants.js';
import { placeTrees, placeRocks, rockHulls } from '../../src/world/Placement.js';

/** The real world data, as the game builds it: same terrain, trees, boulders and stones. */
export const terrain = await new TerrainData().build();
export const trees = placeTrees(terrain, TREES.map((f) => f()));
const rocks = placeRocks(terrain);
const hulls = rockHulls();
export const scenery = () => ({ trees, rocks: rocks.rocks, stones: rocks.stones.map((s) => ({ ...s })), hulls });

export async function world() {
  const physics = await Physics.create(terrain);
  physics.setScenery(scenery());
  const car = new VehicleSim(physics, terrain);
  const impacts = [];
  physics.onImpact((e) => impacts.push(e));
  car.enabled = true;
  const run = (s, input = {}, each) => {
    Object.assign(car.input, { throttle: 0, brake: 0, reverse: 0, steer: 0, handbrake: 0 }, input);
    for (let i = 0; i < s * 60; i++) { physics.step(); each?.(); }
  };
  return { physics, car, run, impacts };
}
