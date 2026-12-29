/** Collision layers, packed the way Rapier expects: membership in the high 16 bits, filter in the low 16. */
const LAND = 1, CAR = 2, WHEEL = 4, STONE = 8, ROCK = 16, TREE = 32;
const g = (member, filter) => ((member << 16) | filter) >>> 0;
export const GROUPS = {
  land: g(LAND, CAR | STONE),
  tree: g(TREE, CAR | STONE),
  rock: g(ROCK, CAR | WHEEL | STONE),
  stone: g(STONE, LAND | CAR | WHEEL | STONE | ROCK | TREE),
  probe: g(CAR, TREE | ROCK),              // camera line-of-sight test
  car: g(CAR, LAND | TREE | ROCK | STONE),
  wheel: g(WHEEL, STONE | ROCK),          // tyres shove stones and climb or stop at boulders; the ground is handled by suspension rays
};
