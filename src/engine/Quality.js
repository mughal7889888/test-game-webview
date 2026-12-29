/** Quality tiers. "auto" picks one from the device; the user can override it in Settings. */
export const TIERS = {
  low: {
    label: 'Low', pixelRatio: 1, post: false, msaa: 0, shadows: 1024, shadowRange: 38, texture: 512,
    nearTrees: 46, nearPlants: 26, plantDensity: 0.4, rain: 1400, mist: 26, lights: 1, godRays: false, aniso: 2, physicalPaint: false, detail: 0,
  },
  medium: {
    label: 'Medium', pixelRatio: 1.25, post: true, msaa: 0, shadows: 1536, shadowRange: 46, texture: 512,
    nearTrees: 62, nearPlants: 36, plantDensity: 0.65, rain: 2400, mist: 40, lights: 2, godRays: false, aniso: 4, physicalPaint: true, detail: 1,
  },
  high: {
    label: 'High', pixelRatio: 1.75, post: true, msaa: 4, shadows: 2048, shadowRange: 62, texture: 1024,
    nearTrees: 90, nearPlants: 55, plantDensity: 1, rain: 4200, mist: 64, lights: 2, godRays: true, aniso: 8, physicalPaint: true, detail: 1,
  },
};

export const isTouch = () => matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 1;

function detect() {
  const cores = navigator.hardwareConcurrency || 4, mem = navigator.deviceMemory || 4;
  if (isTouch()) return mem >= 6 && cores >= 8 ? 'medium' : 'low';
  return cores >= 6 && mem >= 8 ? 'high' : 'medium';
}

const KEY = 'himalayan-offroad.quality';

export function resolveQuality() {
  let choice = new URLSearchParams(location.search).get('quality');
  try { choice ||= localStorage.getItem(KEY); } catch { /* storage may be blocked */ }
  const name = TIERS[choice] ? choice : detect();
  return { name, auto: !TIERS[choice], ...TIERS[name] };
}

export function saveQuality(name) {
  try { name === 'auto' ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, name); } catch { /* ignore */ }
}
