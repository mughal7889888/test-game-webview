import * as THREE from 'three';
import { PostFX } from './PostFX.js';
import { shared } from './shaderPatches.js';

/** Renderer, camera, main loop, resize handling and adaptive resolution. */
export class Engine {
  constructor(canvas, quality) {
    this.q = quality;
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    if (!this.renderer.capabilities.isWebGL2) throw new Error('This game needs WebGL 2.');
    const r = this.renderer;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.NoToneMapping;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.info.autoReset = false;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(55, 1, 0.12, 6000);
    this.look = { exposure: 1, fade: 0, warmth: 0, sun: 1 };
    this.post = new PostFX(r, quality);
    this.updaters = new Set();
    this.scale = 1;
    this.fps = 60;
    this.running = false;
    this._frame = 0;
    this._acc = { t: 0, n: 0 };

    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.stop(); this.onError?.(new Error('The graphics context was lost. Reload to continue.')); });
    this._resize = () => this.resize();
    addEventListener('resize', this._resize);
    addEventListener('orientationchange', this._resize);
    visualViewport?.addEventListener('resize', this._resize);
    this.resize();
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    const ratio = Math.min(devicePixelRatio || 1, this.q.pixelRatio) * this.scale;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.post.setSize(w, h, ratio);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  add(fn) { this.updaters.add(fn); return () => this.updaters.delete(fn); }

  start() {
    if (this.running) return;
    this.running = true;
    this.clock = performance.now();
    this.renderer.setAnimationLoop((now) => {
      const raw = Math.max(0, (now - this.clock) / 1000);
      this.clock = now;
      try {
        this.tick(Math.min(raw, 0.25));
      } catch (e) {
        this.stop();
        this.onError?.(e);
        return;
      }
      this.#adapt(raw);
    });
  }

  stop() { this.running = false; this.renderer.setAnimationLoop(null); }

  tick(dt) {
    shared.uTime.value += dt;
    for (const f of this.updaters) f(dt);
    this.render();
  }

  render() {
    this.renderer.info.reset();
    // when the device is struggling, refresh shadows every other frame
    const sm = this.renderer.shadowMap;
    sm.autoUpdate = false;
    sm.needsUpdate = this.fps > 38 || this._frame++ % 2 === 0;
    this.post.render(this.scene, this.camera, shared.uTime.value, this.look);
  }

  /** Slow frames lower the internal resolution first, then the reach of full-detail plants; headroom restores them in reverse. */
  #adapt(raw) {
    if (raw > 0.5 || document.hidden) return;
    const a = this._acc;
    a.t += raw; a.n++;
    if (a.t < 1.5) return;
    this.fps = a.n / a.t;
    a.t = a.n = 0;
    const reach = shared.uReach;
    let s = this.scale;
    if (this.fps < 42) { if (s > 0.6) s = Math.max(0.6, s * (this.fps < 25 ? 0.75 : 0.88)); else reach.value = Math.max(0.5, reach.value - 0.125); }
    else if (this.fps > 56) { if (reach.value < 1) reach.value = Math.min(1, reach.value + 0.125); else s = Math.min(1, s * 1.05); }
    if (Math.abs(s - this.scale) > 0.01) { this.scale = s; this.resize(); }
  }
}
