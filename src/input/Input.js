const KEYS = {
  KeyW: 'throttle', ArrowUp: 'throttle', KeyS: 'reverse', ArrowDown: 'reverse',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', Space: 'handbrake',
};
const ACTIONS = { KeyC: 'camera', KeyR: 'reset', KeyL: 'lights', Escape: 'pause', KeyP: 'pause', KeyM: 'mute' };

/** Merges keyboard and on-screen controls into one analogue state. */
export class Input {
  constructor() {
    this.keys = new Set();
    this.touch = new Map();         // element -> control name
    this.handlers = {};
    this.active = false;
    addEventListener('keydown', (e) => {
      if (e.target.matches?.('input, select')) return;
      if (KEYS[e.code]) { this.keys.add(e.code); if (this.active) e.preventDefault(); }
      if (ACTIONS[e.code] && !e.repeat) this.fire(ACTIONS[e.code]);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.releaseAll());
    document.addEventListener('visibilitychange', () => document.hidden && this.releaseAll());
  }

  on(action, fn) { this.handlers[action] = fn; }
  fire(action) { this.handlers[action]?.(); }

  /** Wire hold buttons ([data-hold]) and tap buttons ([data-tap]). Each finger is tracked separately. */
  bind(root) {
    for (const el of root.querySelectorAll('[data-hold]')) {
      const end = () => { this.touch.delete(el); el.classList.remove('is-down'); };
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        try { el.setPointerCapture(e.pointerId); } catch { /* synthetic events have no pointer */ }
        this.touch.set(el, el.dataset.hold);
        el.classList.add('is-down');
      });
      for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(t, end);
      el.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    for (const el of root.querySelectorAll('[data-tap]')) el.addEventListener('click', () => { this.fire(el.dataset.tap); el.blur(); });
  }

  releaseAll() {
    this.keys.clear();
    for (const el of this.touch.keys()) el.classList.remove('is-down');
    this.touch.clear();
  }

  apply(target) {
    const on = new Set([...this.keys].map((k) => KEYS[k]));
    for (const v of this.touch.values()) on.add(v);
    const g = (k) => (this.active && on.has(k) ? 1 : 0);
    target.throttle = g('throttle');
    target.brake = g('brake');
    target.reverse = g('reverse');
    target.handbrake = g('handbrake');
    target.steer = g('left') - g('right');
  }
}
