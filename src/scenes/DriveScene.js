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
    g.audio.ambience(g.engine.camera.position, g.world.atmosphere.state.rain, Math.abs(s.speed) / 60);
    g.audio.vehicle(s, !!g.vcam.current.local);

    // recover automatically if rolled over, drowned or off the map
    const p = s.body.translation(), deep = g.world.data.waterAt(p.x, p.z) - p.y > 1.15;
    this.upset = s.up < 0.35 || deep || p.y < -20 || Math.max(Math.abs(p.x), Math.abs(p.z)) > 376 ? this.upset + dt : 0;
    if (this.upset > 2.2) { this.reset(); this.upset = 0; }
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
