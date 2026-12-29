/**
 * World layout: a single source of truth for where everything is.
 * Units are metres. +x east, +z south (towards the ocean), y up, sea level = 0.
 */
import { smoothstep, clamp, lerp } from '../core/math.js';

export const WORLD = { size: 768, cells: 512, cell: 1.5, half: 384 };

export const FALLS = { x: 0, z: -186, top: 92, pool: 13, width: 15 };

export const riverX = (z) => 26 * Math.sin((z + 170) * 0.0135) * smoothstep(-170, -60, z);

export function riverLevel(z) {
  if (z < FALLS.z) return FALLS.top;
  return FALLS.pool * clamp((225 - z) / (225 + 150));
}

/** Half width of the river bed. */
export function riverHalfWidth(z) {
  if (z < FALLS.z) return 6;
  const pool = smoothstep(-142, -160, z) * 12;
  const ford = Math.exp(-(((z - 130) / 16) ** 2)) * 3;
  const mouth = smoothstep(180, 260, z) * 22;
  return 7 + pool + ford + mouth;
}

export const riverRim = (z) => riverHalfWidth(z) + (z < FALLS.z ? 11 + Math.max(0, -198 - z) * 0.75 : lerp(15, 26, smoothstep(40, 130, z)));

export const BRIDGE = { z: -112, x0: -16, x1: 38, width: 5.2 };
export const FORD_Z = 131;

/** Closed trail loop: over the gorge, down the east bank, through the ford and back up the west bank. */
export const TRAIL_POINTS = [
  [-62, -109], [-34, -112], [-16, -112], [11, -112], [38, -112], [58, -110], [90, -90], [113, -45], [96, 5], [119, 52],
  [100, 98], [58, 127], [-20, 131], [-64, 127], [-106, 100], [-124, 50], [-98, 5], [-121, -42], [-100, -90],
];
export const TRAIL_HALF_WIDTH = 3.1;

export const START = { x: -52, z: -110.2 };

/** Areas kept free of trees so cinematics and vistas stay open: [x, z, radius]. */
export const CLEARINGS = [
  [START.x, START.z, 15], [-34, -122, 13], [-22, -134, 12], [-66, -100, 9], [-40, -98, 9], [11, -112, 26],
];
