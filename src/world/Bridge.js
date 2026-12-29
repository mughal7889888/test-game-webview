import * as THREE from 'three';
import { BRIDGE } from './layout.js';
import { rng } from '../core/math.js';

/** Timber deck bridge with steel cables over the gorge. */
export function createBridge(data, assets) {
  const g = new THREE.Group(), r = rng(8), { x0, x1, z, width } = BRIDGE, y = data.deckY;
  const wood = new THREE.MeshStandardMaterial({ map: assets.textures.bark, color: 0xc9b59a, roughness: 0.62 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x3a3733, metalness: 0.7, roughness: 0.55 });
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler();
  const inst = (geo, mat, list) => {
    const m = new THREE.InstancedMesh(geo, mat, list.length), c = new THREE.Color();
    list.forEach((t, i) => {
      m.setMatrixAt(i, M.compose(new THREE.Vector3(...t.p), Q.setFromEuler(E.set(...(t.r ?? [0, 0, 0]))), new THREE.Vector3(...t.s)));
      m.setColorAt(i, c.setScalar(0.6 + r() * 0.5));
    });
    m.castShadow = m.receiveShadow = true;
    g.add(m);
  };
  const planks = [], len = x1 - x0 + 5;
  for (let x = x0 - 2.4; x < x1 + 2.4; x += 0.31) planks.push({ p: [x, y - 0.035 + r() * 0.015, z + (r() - 0.5) * 0.12], s: [0.27, 0.09, width + 0.1 + r() * 0.2], r: [0, (r() - 0.5) * 0.02, 0] });
  const box = new THREE.BoxGeometry(1, 1, 1);
  inst(box, wood, planks);
  const beams = [], posts = [], cx = (x0 + x1) / 2;
  for (const s of [-1.9, 0, 1.9]) beams.push({ p: [cx, y - 0.38, z + s], s: [len, 0.55, 0.32] });
  for (let x = x0; x <= x1 + 0.1; x += 4.5) {
    beams.push({ p: [x, y - 0.72, z], s: [0.28, 0.24, width + 0.7] });
    for (const s of [-1, 1]) posts.push({ p: [x, y + 0.5, z + (s * width) / 2], s: [0.17, 1.35, 0.17], r: [0, 0, (r() - 0.5) * 0.04] });
  }
  for (const s of [-1, 1]) {
    beams.push({ p: [cx, y + 1.08, z + (s * width) / 2], s: [x1 - x0, 0.12, 0.15] });
    beams.push({ p: [cx, y + 0.10, z + s * (width / 2 - 0.12)], s: [x1 - x0, 0.18, 0.18] });
  }
  // braced timber trestles down to the rock
  for (const x of [x0 + 9, x1 - 9]) {
    const b = Math.min(data.heightAt(x, z - 2), data.heightAt(x, z + 2)) - 1, h = y - 0.8 - b;
    if (h < 2) continue;
    for (const s of [-1.8, 1.8]) for (const q of [-0.6, 0.6]) posts.push({ p: [x + q, b + h / 2, z + s * 1.12], s: [0.3, h, 0.3], r: [s * 0.03, 0, 0] });
    for (let k = 0; k < h / 4 - 0.5; k++) for (const q of [-0.8, 0.8]) beams.push({ p: [x + q, b + k * 4 + 2.4, z], s: [0.14, 0.22, 5], r: [k % 2 ? 0.7 : -0.7, 0, 0] });
  }
  inst(box, wood, beams);
  inst(box, wood, posts);
  // side cables
  for (const s of [-1, 1]) for (const h of [0.42, 0.75]) {
    const pts = [];
    for (let x = x0; x <= x1 + 0.1; x += 1.5) pts.push(new THREE.Vector3(x, y + h - 0.05 * Math.abs(Math.sin(((x - x0) / 4.5) * Math.PI)), z + (s * width) / 2));
    g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 100, 0.018, 5), steel));
  }
  return g;
}
