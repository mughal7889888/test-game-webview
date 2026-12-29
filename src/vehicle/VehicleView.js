import * as THREE from 'three';
import { WHEELS, SPEC } from './VehicleSim.js';
import { GLSL_NOISE, patch } from '../engine/shaderPatches.js';
import { damp, clamp } from '../core/math.js';

const AXF = 1.38, AXR = -1.37;

/** Renders the SUV: interpolated body, articulated wheels and axles, lamps, mud and spray. */
export class VehicleView {
  constructor(model, sim, world, q) {
    this.sim = sim; this.world = world; this.q = q;
    this.root = new THREE.Group();
    this.root.add(model);
    this.nodes = {};
    this.mats = {};
    model.traverse((o) => { if (o.name) this.nodes[o.name] = o; });
    model.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = !['glass', 'lens'].includes(o.material.name);
      o.receiveShadow = true;
      o.material = this.#material(o.material);
      if (o.material.transparent) o.renderOrder = 4;
    });
    this.wheels = WHEELS.map((w) => {
      const pivot = this.nodes[`wheel_${w.name}`], spin = new THREE.Group();
      const inner = pivot.isMesh ? null : pivot;
      const holder = new THREE.Group();
      holder.position.copy(pivot.position);
      pivot.parent.add(holder);
      holder.add(spin);
      (inner ?? pivot).position.set(0, 0, 0);
      spin.add(inner ?? pivot);
      return { holder, spin, y: 0.43 };
    });
    this.steerWheel = this.nodes.steering_wheel;
    this.steerRest = this.steerWheel.quaternion.clone();
    this.#lights();
    this.pos = new THREE.Vector3(); this.quat = new THREE.Quaternion();
    this._a = new THREE.Vector3(); this._b = new THREE.Vector3(); this._qa = new THREE.Quaternion(); this._qb = new THREE.Quaternion();
    this.head = 0; this.headTarget = 0; this.brakeLevel = 0;
    this._emit = 0;
  }

  #material(src) {
    if (this.mats[src.name]) return this.mats[src.name];
    let m = src;
    m.vertexColors = true;                                // baked ambient occlusion
    if (src.name === 'paint' && this.q.physicalPaint) {
      m = new THREE.MeshPhysicalMaterial({ name: 'paint', color: src.color, roughness: 0.42, metalness: 0.0, clearcoat: 1, clearcoatRoughness: 0.07, vertexColors: true });
    }
    if (src.name === 'paint') m.color.setRGB(0.88, 0.155, 0.008);
    if (src.name === 'glass') { m.vertexColors = false; m.transparent = true; m.depthWrite = false; m.opacity = 0.5; m.envMapIntensity = 1.6; m.color.set(0x0a0f0e); }
    if (src.name === 'lens') { m.vertexColors = false; m.transparent = true; m.depthWrite = false; m.opacity = 0.18; }
    if (src.name.startsWith('lamp') || src.name === 'hook') { m.emissive ??= new THREE.Color(); m.emissiveIntensity = 0; m.vertexColors = false; }
    if (['paint', 'plastic', 'rubber', 'rim', 'steel'].includes(src.name)) this.#mud(m, src.name);
    this.mats[src.name] = m;
    return m;
  }

  /** Splashed mud that thins out up the body, plus rain beading on the paint. */
  #mud(m, name) {
    const wheel = name === 'rubber' || name === 'rim';
    patch(m, `mud-${name}-${m.type}`, (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLP = position;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vLP; uniform float uRain, uTime; float gMud; ${GLSL_NOISE}`)
        .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
          {
            vec2 p = vec2( vLP.z * 1.0 + vLP.x * 0.35, vLP.y ); float n = fbm( p * 6.0 + vLP.x * 2.0 ), f = vnoise( p * 55.0 );
            ${wheel
    ? 'float lvl = smoothstep( 0.36, 0.66, n + 0.10 ) * 0.75;'
    : `float w = max( bell( ( vLP.z - 0.72 ) / 0.42 ), bell( ( vLP.z + 2.0 ) / 0.42 ) );
               float lvl = smoothstep( 1.02 + w * 0.22, 0.56, vLP.y + ( n - 0.5 ) * 0.62 );
               lvl = max( lvl, smoothstep( 0.72, 0.80, f ) * smoothstep( 1.45, 0.8, vLP.y ) * 0.7 );`}
            gMud = clamp( lvl * ( 0.75 + 0.5 * f ), 0.0, 1.0 ) * ${name === 'paint' ? '0.86' : '0.7'};
            diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.135, 0.088, 0.050 ) * ( 0.6 + 0.7 * n ), gMud );
          }`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix( roughnessFactor, 0.78, gMud );')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - gMud;');
      if (m.isMeshPhysicalMaterial) {
        s.fragmentShader = s.fragmentShader.replace('#include <clearcoat_normal_fragment_maps>', /* glsl */`#include <clearcoat_normal_fragment_maps>
          {
            vec2 b = ( abs( vLP.y ) > 1.15 ? vLP.xz : vec2( vLP.z, vLP.y + uTime * 0.02 ) ) * 46.0; vec2 id = floor( b ), q = fract( b ) - 0.5;
            float h = hash12( id ); q -= ( vec2( hash12( id + 4.0 ), hash12( id + 9.0 ) ) - 0.5 ) * 0.5;
            float r = 0.10 + 0.22 * h, k = step( 0.42, h ) * smoothstep( r, r * 0.3, length( q ) ) * uRain * smoothstep( 10.0, 3.5, length( vViewPosition ) );
            clearcoatNormal = normalize( clearcoatNormal + vec3( q * 1.5, 0.0 ) * k );
          }`).replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= 1.0 - gMud;');
      }
    });
  }

  #lights() {
    this.spots = [];
    const make = (x, intensity, angle) => {
      const l = new THREE.SpotLight(0xffe9c8, 0, 75, angle, 0.65, 1.45);
      l.position.set(x, 0.95, 2.1);
      l.target.position.set(x * 1.4, 0.15, 14);
      l.userData.i = intensity;
      this.root.add(l, l.target);
      this.spots.push(l);
    };
    if (this.q.lights === 1) make(0, 520, 0.62);
    else { make(0.55, 300, 0.5); make(-0.55, 300, 0.5); }
    // visible beam cones for the fog
    const g = new THREE.CylinderGeometry(0.09, 1.9, 9, 28, 1, true).translate(0, -4.5, 0).rotateX(-Math.PI / 2);
    this.beam = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uI: { value: 0 } },
      vertexShader: 'varying float vT; varying vec3 vN, vV; void main() { vT = position.z / 9.0; vec4 mv = modelViewMatrix * vec4( position, 1.0 ); vN = normalMatrix * normal; vV = - mv.xyz; gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform float uI; varying float vT; varying vec3 vN, vV; void main() { float f = pow( abs( dot( normalize( vN ), normalize( vV ) ) ), 2.2 ); gl_FragColor = vec4( vec3( 1.0, 0.9, 0.72 ) * uI * f * pow( 1.0 - vT, 2.2 ) * 0.13 * smoothstep( 0.6, 3.0, length( vV ) ), 1.0 ); }',
    });
    this.beams = [0.52, -0.52].map((x) => {
      const m = new THREE.Mesh(g, this.beam);
      m.position.set(x, 0.93, 2.08);
      m.rotation.x = 0.06;
      m.renderOrder = 6;
      this.root.add(m);
      return m;
    });
    this.brakeLight = new THREE.SpotLight(0xff1a08, 0, 9, 1.1, 0.9, 1.6);
    this.brakeLight.position.set(0, 1.0, -2.2);
    this.brakeLight.target.position.set(0, 0, -5);
    if (this.q.lights > 1) this.root.add(this.brakeLight, this.brakeLight.target);
    this.root.add(this.#contactShadow());
  }

  /** Soft occlusion under the chassis and tyres; shadow maps alone leave the car floating in overcast light. */
  #contactShadow() {
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
      vertexShader: 'varying vec2 vP; void main() { vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
      fragmentShader: `varying vec2 vP; void main() {
        vec2 q = max( abs( vP ) - vec2( 0.55, 1.7 ), 0.0 ); float a = 0.80 * smoothstep( 1.0, 0.0, length( q ) );
        vec2 w = abs( vec2( abs( vP.x ) - 0.8, abs( vP.y ) - 1.375 ) ) / vec2( 0.30, 0.42 ); a = max( a, 0.92 * smoothstep( 1.0, 0.2, length( w ) ) );
        gl_FragColor = vec4( 0.0, 0.0, 0.0, a ); }`,
    });
    const s = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 6.6).rotateX(-Math.PI / 2), m);
    s.position.y = 0.07;
    s.renderOrder = 1;
    return s;
  }

  /** Clear the glass when looking out from the driver's seat. */
  setInside(inside) { this.mats.glass.opacity = inside ? 0.06 : 0.5; }

  setHeadlights(on, instant = false) { this.headTarget = on ? 1 : 0; if (instant) this.head = this.headTarget; }
  get headlightsOn() { return this.headTarget > 0; }

  update(dt, alpha) {
    const s = this.sim, A = s.prev, B = s.curr;
    this.pos.lerpVectors(this._a.copy(A.p), this._b.copy(B.p), alpha);
    this.quat.slerpQuaternions(this._qa.copy(A.q), this._qb.copy(B.q), alpha);
    this.root.position.copy(this.pos);
    this.root.quaternion.copy(this.quat);
    const k = damp(28, dt);
    this.wheels.forEach((w, i) => {
      const sw = s.wheels[i], y = SPEC.hardpointY - sw.length;
      w.y += (y - w.y) * k;
      w.holder.position.y = w.y;
      w.holder.rotation.y = sw.steer;
      w.spin.rotation.x = sw.spin;
    });
    const axle = (n, l, r) => {
      n.position.y = (l.y + r.y) / 2;
      n.rotation.z = Math.atan2(l.y - r.y, 1.6);
    };
    axle(this.nodes.axle_front, this.wheels[0], this.wheels[1]);
    axle(this.nodes.axle_rear, this.wheels[2], this.wheels[3]);
    this.nodes.axle_front.position.z = AXF; this.nodes.axle_rear.position.z = AXR;
    this.steerWheel.quaternion.copy(this.steerRest).multiply(this._qa.setFromAxisAngle(this._a.set(0, 0, 1), -s.steer * 6));

    // lamps
    this.head += (this.headTarget - this.head) * damp(9, dt);
    this.brakeLevel += ((s.braking || (s.enabled && s.input.handbrake) ? 1 : 0) - this.brakeLevel) * damp(22, dt);
    const M = this.mats;
    M.lamp_head.emissiveIntensity = this.head * 6;
    M.lamp_bar.emissiveIntensity = this.head * 3.2;
    M.lamp_tail.emissiveIntensity = this.head * 0.7 + this.brakeLevel * 6;
    M.lamp_reverse.emissiveIntensity = s.gear === 'R' ? 3.5 : 0;
    this.spots.forEach((l) => { l.intensity = l.userData.i * this.head; });
    this.beam.uniforms.uI.value = this.head;
    this.beams.forEach((b) => { b.visible = this.head > 0.02; });
    this.brakeLight.intensity = this.head * 1.0 + this.brakeLevel * 14;
    this.#spray(dt);
  }

  #spray(dt) {
    const s = this.sim, P = this.world.particles, v = Math.abs(s.speed);
    this._emit += dt;
    if (this._emit < 0.033) return;
    this._emit = 0;
    const back = this._a.set(0, 0, -Math.sign(s.speed || 1)).applyQuaternion(this.quat), side = this._b.set(1, 0, 0).applyQuaternion(this.quat);
    const R = () => Math.random() - 0.5;
    s.wheels.forEach((w, i) => {
      if (!w.contact || !w.point || (v < 1.2 && w.slip < 0.3)) return;
      const { x, y, z } = w.point, wet = w.surface.type === 'water' || w.surface.type === 'puddle';
      const n = wet ? Math.min(5, v * 0.55) : Math.min(3, v * 0.12 + w.slip * 2.2);
      const out = WHEELS[i].x > 0 ? 1 : -1;
      for (let q = Math.random(); q < n; q++) {
        if (wet) {
          const f = clamp(v / 7, 0.3, 1.5);
          P.emit('water', x + R() * 0.3, y + (w.surface.depth ?? 0.05), z + R() * 0.3, side.x * out * (1 + Math.random() * 3) * f + back.x * f + R(), (1.4 + Math.random() * 2.6) * f, side.z * out * (1 + Math.random() * 3) * f + back.z * f + R(), 0.10 + Math.random() * 0.16, 0.7, 0.42);
        } else if (w.surface.type !== 'wood') {
          const f = 1.5 + v * 0.35 + w.slip * 3;
          P.emit('mud', x + R() * 0.2, y + 0.08, z + R() * 0.2, back.x * f * Math.random() + R(), 1 + Math.random() * (1.6 + w.slip * 2), back.z * f * Math.random() + R(), 0.02 + Math.random() * 0.04, 0.8, 0.95);
        }
      }
    });
    if (s.engineOn && Math.random() < 0.25 + s.input.throttle * 0.5) {
      const e = this._a.set(-0.62, 0.5, -2.35).applyQuaternion(this.quat).add(this.pos), b = this._b.set(0, 0, -1).applyQuaternion(this.quat);
      P.emit('smoke', e.x, e.y, e.z, b.x * 1.2 + R() * 0.3, 0.2, b.z * 1.2 + R() * 0.3, 0.12, 1.1, 0.07 + s.input.throttle * 0.10);
    }
  }
}
