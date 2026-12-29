import * as THREE from 'three';
import { Engine } from './engine/Engine.js';
import { Assets } from './engine/Assets.js';
import { installHeightFog } from './engine/shaderPatches.js';
import { saveQuality } from './engine/Quality.js';
import { World } from './world/World.js';
import { START } from './world/layout.js';
import { Physics } from './physics/Physics.js';
import { VehicleSim } from './vehicle/VehicleSim.js';
import { VehicleView } from './vehicle/VehicleView.js';
import { VehicleCamera } from './vehicle/VehicleCamera.js';
import { Eagle } from './scenes/Eagle.js';
import { TitleScene } from './scenes/TitleScene.js';
import { IntroScene } from './scenes/IntroScene.js';
import { DriveScene } from './scenes/DriveScene.js';

/** Wires the modules together and owns the scene state machine: title -> intro -> drive. */
export class Game {
  constructor({ canvas, ui, audio, input, quality }) {
    Object.assign(this, { ui, audio, input, quality });
    installHeightFog();
    this.engine = new Engine(canvas, quality);
    this.engine.onError = (e) => ui.error(e);
    this.paused = false;
  }

  async load() {
    const paint = () => new Promise((r) => { document.hidden ? setTimeout(r) : requestAnimationFrame(() => r()); });
    const P = async (p, label) => { this.ui.progress(p, label); await paint(); };
    await P(0.02, 'Unpacking gear');
    const assets = await new Assets(this.quality).load((p) => this.ui.progress(0.02 + p * 0.38));
    this.world = await World.create(this.engine, assets, (p, label) => P(0.40 + p * 0.42, label));
    await P(0.84, 'Checking the suspension');
    this.physics = await Physics.create(this.world.data);
    this.physics.addObstacles(this.world.vegetation.obstacles);
    this.sim = new VehicleSim(this.physics, this.world.data);
    this.sim.engineOn = false;
    this.view = new VehicleView(assets.models.suv, this.sim, this.world, this.quality);
    this.eagle = new Eagle(assets.models.eagle);
    this.engine.scene.add(this.view.root, this.eagle.root);
    this.vcam = new VehicleCamera(this.engine.camera, this.view, this.world.data);
    this.scenes = { title: new TitleScene(this), intro: new IntroScene(this), drive: new DriveScene(this) };
    this.#bindControls();

    await P(0.90, 'Warming up the engine');
    this.go('title');
    this.scene.update(0);
    this.world.vegetation.update(this.engine.camera, true);
    await this.engine.renderer.compileAsync(this.engine.scene, this.engine.camera);
    await P(0.98);
    this.engine.add((dt) => this.update(dt));
    this.engine.start();
    await paint();
    this.ui.progress(1);
  }

  /** Put the SUV at the trailhead and let the suspension settle. */
  parkVehicle() {
    const t = this.world.data.nearestTrail(START.x, START.z);
    this.sim.enabled = false;
    this.sim.engineOn = false;
    this.sim.resetToTrail(t.index);
    for (let i = 0; i < 90; i++) this.physics.step();
    this.view.update(1, 1);
  }

  go(name) {
    this.scene?.exit();
    this.sceneName = name;
    this.scene = this.scenes[name];
    this.scene.enter();
  }

  update(dt) {
    if (this.paused) dt = 0;
    if (dt) {
      const alpha = this.physics.update(dt);
      this.view.update(dt, alpha);
      if (this.vcam.snapNext) { this.vcam.snap(); this.vcam.snapNext = false; }
      this.scene.update(dt);
    }
    this._f ??= new THREE.Vector3();
    // follow the car when close, otherwise the point ahead of the camera
    const cam = this.engine.camera, near = cam.position.distanceTo(this.view.pos) < 45;
    if (near) this._f.copy(this.view.pos).addScaledVector(cam.getWorldDirection(this._d ??= new THREE.Vector3()).setY(0), this.quality.shadowRange * 0.4);
    else this._f.copy(cam.position).addScaledVector(cam.getWorldDirection(this._d ??= new THREE.Vector3()), 45);
    this.world.update(dt, this._f);
  }

  #bindControls() {
    const { input: I, ui, audio } = this;
    const driving = (fn) => () => { if (this.sceneName === 'drive' && !this.paused) fn(); };
    I.on('camera', driving(() => ui.toast(`${this.vcam.next().label} camera`)));
    I.on('reset', driving(() => this.scenes.drive.reset()));
    I.on('lights', driving(() => { this.view.setHeadlights(!this.view.headlightsOn); ui.toast(this.view.headlightsOn ? 'Headlights on' : 'Headlights off'); }));
    I.on('mute', () => { const v = audio.volume > 0 ? 0 : 0.8; audio.setVolume(v); ui.volumeInput.value = v; ui.toast(v ? 'Sound on' : 'Sound off'); });
    I.on('pause', () => { if (this.sceneName === 'drive') this.setPaused(!this.paused); else if (this.sceneName === 'intro') this.go('drive'); });
    I.on('continue', async () => {
      if (this.sceneName !== 'title') return;
      this.go('intro');
      this.#immersive();
      try { await audio.unlock(); } catch (e) { console.warn('Audio unavailable:', e); }
    });
    I.on('skip', () => { if (this.sceneName === 'intro') this.go('drive'); });
    I.on('resume', () => this.setPaused(false));
    I.on('restart', () => { this.setPaused(false); this.scene.exit(); this.parkVehicle(); this.scene.enter(); });
    I.on('quit', () => { this.setPaused(false); this.go('title'); });
    I.bind(document);
    ui.settings({
      quality: this.quality, volume: audio.volume,
      onQuality: (q) => {
        saveQuality(q);
        const u = new URL(location.href);
        if (!u.searchParams.has('quality')) { location.reload(); return; }   // reload keeps embedded pages working
        u.searchParams.delete('quality');
        location.replace(u);
      },
      onVolume: (v) => audio.setVolume(v),
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { if (this.sceneName === 'drive') this.setPaused(true); audio.suspend(); } else if (!this.paused) audio.resume();
    });
  }

  setPaused(p) {
    this.paused = p;
    this.input.releaseAll();
    this.ui.screen(p ? 'pause' : 'drive');
    p ? this.audio.suspend() : this.audio.resume();
  }

  /** Phones: go full screen and landscape where the browser allows it. */
  #immersive() {
    if (!this.ui.touch) return;
    document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })
      .then(() => screen.orientation?.lock?.('landscape')).catch(() => { /* optional nicety */ });
  }
}
