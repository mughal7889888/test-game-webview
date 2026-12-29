/** Gameplay: hands control to the player and drives HUD, camera, audio and recovery. */
export class DriveScene {
  constructor(game) { this.g = game; }

  enter() {
    const g = this.g;
    g.world.atmosphere.set('jungle');
    g.engine.look.fade = 0;
    g.sim.enabled = true;
    if (!g.sim.engineOn) { g.sim.engineOn = true; g.audio.play('starter', { gain: 0.7 }); }
    g.view.setHeadlights(true);
    g.input.active = true;
    g.vcam.mode = 0;
    g.vcam.snap();
    g.ui.screen('drive');
    g.ui.showHints();
    this.upset = 0;
  }

  update(dt) {
    const g = this.g, s = g.sim;
    g.input.apply(s.input);
    g.vcam.update(dt, s.speed);
    g.ui.hud(s);
    this.#navigate();
    g.audio.ambience(g.engine.camera.position, g.world.atmosphere.state.rain, Math.abs(s.speed) / 60);
    g.audio.vehicle(s, !!g.vcam.current.local);

    // recover automatically if rolled over, drowned or off the map
    const p = s.body.translation(), deep = g.world.data.waterAt(p.x, p.z) - p.y > 1.15;
    this.upset = s.up < 0.35 || deep || p.y < -20 || Math.max(Math.abs(p.x), Math.abs(p.z)) > 376 ? this.upset + dt : 0;
    if (this.upset > 2.2) { this.reset(); this.upset = 0; }
  }

  /** Hard contacts: sound, camera jolt and debris. Scrapes repeat every step, so only a clearly harder hit retriggers early. */
  impact({ kind, impulse }) {
    const g = this.g, now = g.physics.steps, since = now - (this.lastHit ?? -1e9);
    if (impulse < 700 || (since < 22 && impulse < this.lastImpulse * 1.6)) return;
    this.lastHit = now; this.lastImpulse = impulse;
    g.audio.impact(kind, impulse);
    g.vcam.jolt(Math.min(1, impulse / 26000));
    if (kind === 'tree' || kind === 'rock') {
      const p = g.view.pos, h = g.vcam.heading(), f = g.sim.speed < -0.5 ? -2.2 : 2.2;
      for (let i = 0; i < Math.min(16, impulse / 1500); i++) g.world.particles.emit('mud', p.x + Math.sin(h) * f, p.y + 0.8 + Math.random() * 0.6, p.z + Math.cos(h) * f, (Math.random() - 0.5) * 5, 1 + Math.random() * 3, (Math.random() - 0.5) * 5, 0.03 + Math.random() * 0.05, 0.9, 0.95);
    }
  }

  #navigate() {
    const g = this.g, t = g.map.target;
    if (!t) return g.ui.navigate(0, null);
    const p = g.view.pos, dx = t.x - p.x, dz = t.z - p.z, d = Math.hypot(dx, dz);
    if (d < 9) { g.map.setTarget(null); g.ui.toast('You have arrived', 2600); return g.ui.navigate(0, null); }
    return g.ui.navigate(g.vcam.heading() - Math.atan2(dx, dz), d);
  }

  reset() {
    this.g.sim.resetToTrail();
    this.g.vcam.snapNext = true;
    this.g.ui.toast('Back on the trail');
  }

  exit() {
    const g = this.g;
    g.input.active = false;
    g.input.releaseAll();
    g.input.apply(g.sim.input);
    g.sim.enabled = false;
    g.view.setInside(false);
  }
}
