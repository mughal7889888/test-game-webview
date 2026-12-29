import * as THREE from 'three';
import { TerrainData } from './TerrainData.js';
import { Terrain } from './Terrain.js';
import { Atmosphere } from './Atmosphere.js';
import { Water } from './Water.js';
import { Vegetation } from './Vegetation.js';
import { createBridge } from './Bridge.js';
import { createRain } from './Rain.js';
import { Particles } from './Particles.js';
import { Beacon } from './Beacon.js';

/** Assembles the connected environment and updates it each frame. */
export class World {
  static async create(engine, assets, onProgress) {
    const w = new World();
    w.engine = engine;
    w.data = await new TerrainData().build((p) => onProgress(p * 0.5, 'Shaping the Himalaya'));
    w.atmosphere = new Atmosphere(engine);
    await onProgress(0.55, 'Laying the trail');
    w.terrain = new Terrain(w.data, assets, engine.q);
    await onProgress(0.65, 'Filling the river');
    w.water = new Water(w.data, assets, engine.q);
    await onProgress(0.7, 'Growing the jungle');
    w.vegetation = new Vegetation(engine, w.data, assets);
    await onProgress(0.95, 'Calling the rain');
    w.particles = new Particles(480);
    w.rain = createRain(engine.q);
    w.beacon = new Beacon(w.data);
    engine.scene.add(w.beacon.mesh, w.terrain.group, w.water.group, w.vegetation.group, createBridge(w.data, assets), w.rain, w.particles.mesh);
    w.focus = new THREE.Vector3();
    return w;
  }

  update(dt, focus) {
    const cam = this.engine.camera;
    this.focus.copy(focus);
    this.terrain.update(cam.position);
    this.water.update(cam.position);
    this.vegetation.update(cam);
    this.atmosphere.update(this.focus);
    this.particles.update(dt, this.engine.renderer.domElement.height, cam.fov);
    this.rain.visible = this.atmosphere.state.rain > 0.02;
  }
}
