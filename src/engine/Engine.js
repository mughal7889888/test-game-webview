import * as THREE from 'three';
import { PostFX } from './PostFX.js';
import { shared } from './shaderPatches.js';

/** Renderer, camera, main loop, resize handling and adaptive resolution. */
export class Engine {
  constructor(canvas, quality) {
    this.q = quality;
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !quality.post, powerPreference: 'high-performance', stencil: false });
    if (!this.renderer.capabilities.isWebGL2) throw new Error('This game needs WebGL 2.');
    const r = this.renderer;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = quality.post ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.info.autoReset = false;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(55, 1, 0.12, 6000);
    this.look = { exposure: 1, fade: 0, warmth: 0, sun: 1 };
    this.post = quality.post ? new PostFX(r, quality) : null;
    this.updaters = new Set();
    this.scale = 1;
    this.fps = 60;
    this.running = false;
    this._slow = 0;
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
    this.post?.setSize(w, h, ratio);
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
        this.tick(Math.min(raw, 0.1));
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
    if (this.post) this.post.render(this.scene, this.camera, shared.uTime.value, this.look);
    else {
      this.renderer.toneMappingExposure = this.look.exposure * (1 - this.look.fade);
      this.renderer.render(this.scene, this.camera);
    }
  }

  /** Lower the internal resolution when frames are slow, raise it again when there is headroom. */
  #adapt(raw) {
    if (raw > 0.5 || document.hidden) return;
    const a = this._acc;
    a.t += raw; a.n++;
    if (a.t < 1.5) return;
    this.fps = a.n / a.t;
    a.t = a.n = 0;
    const s = this.fps < 40 ? Math.max(0.55, this.scale * 0.88) : this.fps > 57 ? Math.min(1, this.scale * 1.05) : this.scale;
    if (Math.abs(s - this.scale) > 0.01) { this.scale = s; this.resize(); }
  }
}
