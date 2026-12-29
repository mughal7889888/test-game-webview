import { WORLD, BRIDGE, FALLS, FORD_Z, START, riverX } from '../world/layout.js';
import { clamp, smoothstep } from '../core/math.js';

const S = 640;                      // pixels in the baked base map
const PLACES = [
  { name: 'Trailhead', x: START.x, z: START.z }, { name: 'Gorge bridge', x: (BRIDGE.x0 + BRIDGE.x1) / 2, z: BRIDGE.z },
  { name: 'Waterfall', x: FALLS.x, z: FALLS.z + 6 }, { name: 'River ford', x: riverX(FORD_Z), z: FORD_Z }, { name: 'Ocean', x: -120, z: 300 },
];
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

/** Interactive map drawn from the real terrain data. Drag to pan, wheel, pinch or buttons to zoom, tap to mark a destination. */
export class MapView {
  constructor(data) {
    this.data = data;
    this.canvas = document.querySelector('#map');
    this.ctx = this.canvas.getContext('2d');
    this.open = false; this.target = null; this.onTarget = () => {};
    this.scale = 1; this.cx = 0; this.cz = 0;                                  // scale 1 fits the world to the short side
    this.pointers = new Map(); this.moved = 0;
    this.#events();
    addEventListener('resize', () => this.open && this.draw());
  }

  show(pos, heading) {
    this.base ??= this.#bake();
    this.open = true; this.car = { x: pos.x, z: pos.z, heading };
    this.scale = Math.max(this.scale, 1.4);
    this.cx = pos.x; this.cz = pos.z;
    this.#clampView(); this.draw();
  }

  hide() { this.open = false; this.pointers.clear(); }
  zoom(k) { this.scale = clamp(this.scale * k, 1, 6); this.#clampView(); this.draw(); }

  setTarget(t) {
    this.target = t;
    document.querySelector('#unmark').hidden = !t;
    document.querySelector('#map-note').textContent = t ? 'Destination set. Close the map and follow the arrow.' : 'Tap the map to set a destination.';
    this.onTarget(t);
    if (this.open) this.draw();
  }

  get px() { return (Math.min(this.canvas.clientWidth, this.canvas.clientHeight) / WORLD.size) * this.scale; }      // CSS pixels per metre
  toScreen(x, z) { return [this.canvas.clientWidth / 2 + (x - this.cx) * this.px, this.canvas.clientHeight / 2 + (z - this.cz) * this.px]; }
  toWorld(sx, sy) { return { x: this.cx + (sx - this.canvas.clientWidth / 2) / this.px, z: this.cz + (sy - this.canvas.clientHeight / 2) / this.px }; }

  #clampView() {
    const lim = (size) => Math.max(0, WORLD.half - size / this.px / 2);
    const w = lim(this.canvas.clientWidth), h = lim(this.canvas.clientHeight);
    this.cx = clamp(this.cx, -w, w); this.cz = clamp(this.cz, -h, h);
  }

  #events() {
    const c = this.canvas, spread = () => { const [a, b] = [...this.pointers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    c.addEventListener('pointerdown', (e) => {
      try { c.setPointerCapture(e.pointerId); } catch { /* synthetic events have no pointer */ }
      if (!this.pointers.size) this.moved = 0;
      this.pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
      if (this.pointers.size === 2) { this.moved = 99; this.gap = spread(); }
    });
    c.addEventListener('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      const dx = e.offsetX - p.x, dy = e.offsetY - p.y;
      this.moved += Math.hypot(dx, dy);
      p.x = e.offsetX; p.y = e.offsetY;
      if (this.pointers.size === 2) { const g = spread(); this.zoom(g / this.gap); this.gap = g; } else if (this.moved > 8) { this.cx -= dx / this.px; this.cz -= dy / this.px; this.#clampView(); this.draw(); }
    });
    const end = (e) => {
      if (!this.pointers.delete(e.pointerId) || e.type !== 'pointerup' || this.moved > 8 || this.pointers.size) return;
      const w = this.toWorld(e.offsetX, e.offsetY), m = WORLD.half - 14;
      if (Math.abs(w.x) < m && Math.abs(w.z) < m) this.setTarget(w);
    };
    c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
    c.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom(e.deltaY < 0 ? 1.2 : 1 / 1.2); }, { passive: false });
  }

  /** Shaded relief with forest, cliffs, river and sea, computed once from the height grid. */
  #bake() {
    const D = this.data, c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d'), img = g.createImageData(S, S), step = WORLD.size / S, C = D.control, CS = Math.sqrt(C.length / 4);
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const x = (i + 0.5) * step - WORLD.half, z = (j + 0.5) * step - WORLD.half, y = D.heightAt(x, z), n = D.normalAt(x, z);
      const canopy = C[(Math.floor((j / S) * CS) * CS + Math.floor((i / S) * CS)) * 4 + 3];
      let col = mix([122, 134, 88], [58, 88, 54], canopy);
      col = mix(col, [142, 138, 126], smoothstep(0.82, 0.6, n.y));
      col = mix(col, [214, 214, 208], smoothstep(120, 175, y));
      if (y < 3) col = mix(col, [200, 184, 140], smoothstep(3, 1, y));
      const light = clamp(0.62 + (-n.x * 0.6 - n.z * 0.6) * 0.9 + (n.y - 0.7) * 0.5, 0.3, 1.25);
      col = col.map((v) => v * light);
      if (D.waterAt(x, z) > y) col = z > 215 ? [44, 92, 112] : [66, 126, 142];
      img.data.set([...col, 255], (j * S + i) * 4);
    }
    g.putImageData(img, 0, 0);
    return c;
  }

  draw() {
    const { canvas: c, ctx: g } = this, dpr = Math.min(devicePixelRatio || 1, 2), W = c.clientWidth, H = c.clientHeight;
    if (!W || !H) return;
    c.width = W * dpr; c.height = H * dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.imageSmoothingQuality = 'high';
    const [x0, y0] = this.toScreen(-WORLD.half, -WORLD.half), size = WORLD.size * this.px;
    g.drawImage(this.base, x0, y0, size, size);

    const line = (w, color, pick = () => true) => {
      g.beginPath();
      let pen = false;
      const T = this.data.trail;
      for (let i = 0; i <= T.length; i++) { const p = T[i % T.length]; if (!pick(p)) { pen = false; continue; } const q = this.toScreen(p.x, p.z); if (pen) g.lineTo(...q); else g.moveTo(...q); pen = true; }
      g.lineWidth = w; g.strokeStyle = color; g.lineJoin = g.lineCap = 'round'; g.stroke();
    };
    line(8, '#1a120b'); line(4.5, '#e8c48b'); line(6, '#f1efe6', (p) => p.bridge);

    g.font = "600 17px 'Barlow Condensed', sans-serif"; g.textBaseline = 'middle';
    for (const p of PLACES) {
      const [x, y] = this.toScreen(p.x, p.z);
      g.beginPath(); g.arc(x, y, 5, 0, 7); g.fillStyle = '#f1efe6'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#1a120b'; g.stroke();
      g.lineWidth = 4; g.strokeStyle = 'rgb(13 18 16 / .85)'; g.strokeText(p.name, x + 11, y); g.fillText(p.name, x + 11, y);
    }
    if (this.target) {
      const [x, y] = this.toScreen(this.target.x, this.target.z), [a, b] = this.toScreen(this.car.x, this.car.z);
      g.setLineDash([7, 7]); g.beginPath(); g.moveTo(a, b); g.lineTo(x, y); g.lineWidth = 2.5; g.strokeStyle = '#ff8436'; g.stroke(); g.setLineDash([]);
      g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x - 20, y - 22, x - 10, y - 38, x, y - 38); g.bezierCurveTo(x + 10, y - 38, x + 20, y - 22, x, y);
      g.fillStyle = '#f0660f'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#160a02'; g.stroke();
      g.beginPath(); g.arc(x, y - 25, 4.5, 0, 7); g.fillStyle = '#160a02'; g.fill();
    }
    const [x, y] = this.toScreen(this.car.x, this.car.z);
    g.save(); g.translate(x, y); g.rotate(Math.PI - this.car.heading);
    g.beginPath(); g.moveTo(0, -15); g.lineTo(10, 12); g.lineTo(0, 6); g.lineTo(-10, 12); g.closePath();
    g.fillStyle = '#f0660f'; g.fill(); g.lineWidth = 2.5; g.strokeStyle = '#fff'; g.stroke(); g.restore();
  }
}
