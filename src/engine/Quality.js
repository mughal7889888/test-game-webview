/**
 * One visual standard for everybody: the same materials, lighting, effects and assets on every device.
 * Only budgets differ between a phone and a computer, and the engine trims those further while running
 * (internal resolution, then how far full-detail plants reach) to hold the frame rate.
 */
export const isTouch = () => matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 1;

const STANDARD = { texture: 1024, godRays: true, ao: true, lights: 2, physicalPaint: true, detail: 1 };
const BUDGET = {
  computer: { pixelRatio: 1.75, msaa: 4, shadows: 2048, shadowRange: 62, nearTrees: 84, nearPlants: 55, plantDensity: 1, rain: 4200, mist: 64, aniso: 8 },
  phone: { pixelRatio: 1.4, msaa: 2, shadows: 1536, shadowRange: 46, nearTrees: 54, nearPlants: 36, plantDensity: 0.7, rain: 2400, mist: 40, aniso: 4 },
};

export function resolveQuality() {
  const name = isTouch() ? 'phone' : 'computer';
  return { name, ...STANDARD, ...BUDGET[name] };
}
