import { TIERS, isTouch } from '../engine/Quality.js';

const $ = (s) => document.querySelector(s);

/** All DOM work lives here. Screens are toggled by setting data-screen on <body>. */
export class UI {
  constructor() {
    this.touch = isTouch();
    document.body.classList.toggle('touch', this.touch);
    addEventListener('pointerdown', (e) => {               // hybrid laptops: follow the device in use
      if (e.pointerType === 'touch' && !this.touch) { this.touch = true; document.body.classList.add('touch'); }
    });
    this.el = { bar: $('#load-bar'), load: $('#load-label'), speed: $('#speed'), gear: $('#gear'), rpm: $('#rpm'), toast: $('#toast') };
    this.last = {};
  }

  screen(name) { document.body.dataset.screen = name; }

  progress(p, label) {
    this.el.bar.style.transform = `scaleX(${p})`;
    this.el.bar.parentElement.setAttribute('aria-valuenow', Math.round(p * 100));
    if (label) this.el.load.textContent = label;
  }

  hud(sim) {
    const v = Math.round(Math.abs(sim.speed) * 3.6), g = String(sim.gear), r = Math.min(1, sim.rpm / 4200).toFixed(2);
    if (v !== this.last.v) this.el.speed.textContent = this.last.v = v;
    if (g !== this.last.g) this.el.gear.textContent = this.last.g = g;
    if (r !== this.last.r) this.el.rpm.style.transform = `scaleX(${(this.last.r = r)})`;
  }

  toast(text, ms = 1800) {
    this.el.toast.textContent = text;
    this.el.toast.classList.add('is-on');
    clearTimeout(this._t);
    this._t = setTimeout(() => this.el.toast.classList.remove('is-on'), ms);
  }

  showHints() {
    document.body.classList.add('hints');
    clearTimeout(this._h);
    this._h = setTimeout(() => document.body.classList.remove('hints'), 9000);
  }

  settings({ quality, volume, onQuality, onVolume }) {
    const s = $('#quality');
    s.append(new Option(`Auto (${TIERS[quality.name].label})`, 'auto'), ...Object.entries(TIERS).map(([k, t]) => new Option(t.label, k)));
    s.value = quality.auto ? 'auto' : quality.name;
    s.onchange = () => onQuality(s.value);
    const v = $('#volume');
    v.value = volume;
    v.oninput = () => onVolume(+v.value);
    this.volumeInput = v;
  }

  error(err) {
    console.error(err);
    $('#error-text').textContent = err?.message || String(err);
    this.screen('error');
  }
}
