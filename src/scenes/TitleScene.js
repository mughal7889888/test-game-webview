import * as THREE from 'three';

/** Live 3D backdrop behind the title: the SUV on the gorge rim with the falls beyond. */
export class TitleScene {
  constructor(game) { this.g = game; this.t = 0; this._l = new THREE.Vector3(); this._p = new THREE.Vector3(); }

  enter() {
    const g = this.g;
    g.world.atmosphere.set('jungle', 'valley', 0.42);
    g.parkVehicle();
    g.view.setHeadlights(true, true);
    g.eagle.root.visible = false;
    g.audio.silenceVehicle();
    g.ui.screen('title');
    this.t = 0;
    g.engine.look.fade = 1;
  }

  update(dt) {
    const g = this.g, cam = g.engine.camera, c = g.view.pos;
    this.t += dt;
    g.engine.look.fade = Math.max(0, 1 - this.t / 1.4);
    const s = Math.sin(this.t * 0.07), tall = cam.aspect < 1;
    // low and close behind the front wing, looking past the bonnet to the falls
    this._p.set(c.x - 7.2 + s * 1.2, c.y + 1.7 + 0.25 * Math.sin(this.t * 0.11), c.z + 7.4 + s * 0.6);
    if (tall) this._p.add({ x: -4.5, y: 1.2, z: 5 });
    this._p.y = Math.max(this._p.y, g.world.data.heightAt(this._p.x, this._p.z) + 0.7);
    this._l.set(c.x + (tall ? 4 : -0.6), c.y + (tall ? 5.5 : 3.3), c.z - 9);
    cam.position.copy(this._p);
    cam.up.set(0, 1, 0);
    cam.lookAt(this._l);
    const fov = tall ? 62 : 46;
    if (cam.fov !== fov) { cam.fov = fov; cam.updateProjectionMatrix(); }
    g.audio.ambience(cam.position, g.world.atmosphere.state.rain, 0.1);
  }

  exit() {}
}
