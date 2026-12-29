import { isTouch } from '../engine/Quality.js';

const $ = (s) => document.querySelector(s);

/** All DOM work lives here. Screens are toggled by setting data-screen on <body>. */
export class UI {
  constructor() {
    this.touch = isTouch();
    document.body.classList.toggle('touch', this.touch);
    addEventListener('pointerdown', (e) => {               // hybrid laptops: follow the device in use
      if (e.pointerType === 'touch' && !this.touch) { this.touch = true; document.body.classList.add('touch'); }
    });
    this.el = { bar: $('#load-bar'), load: $('#load-label'), speed: $('#speed'), gear: $('#gear'), rpm: $('#rpm'), toast: $('#toast'), nav: $('.nav'), navDist: $('#nav-dist') };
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

  /** Arrow and distance to the marked destination; angle 0 points straight ahead. */
  navigate(angle, metres) {
    const on = metres !== null;
    if (this.el.nav.hidden === on) this.el.nav.hidden = !on;
    if (!on) return;
    this.el.nav.firstElementChild.style.transform = `rotate(${angle.toFixed(2)}rad)`;
    const t = `${Math.round(metres)} m`;
    if (t !== this.last.nav) this.el.navDist.textContent = this.last.nav = t;
  }

  toggle(name, on) { for (const b of document.querySelectorAll(`[data-toggle=${name}]`)) b.setAttribute('aria-pressed', on); }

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

  settings({ volume, onVolume }) {
    const v = $('#volume');
    v.value = volume;
    v.oninput = () => onVolume(+v.value);
  }

  error(err) {
    console.error(err);
    $('#error-text').textContent = err?.message || String(err);
    this.screen('error');
  }
}
