import * as THREE from 'three';
import { skyUniforms } from './Atmosphere.js';

const KIND = { mud: 0, water: 1, smoke: 2 };

/** Pooled CPU particles for wheel spray, splashes and exhaust. One draw call. */
export class Particles {
  constructor(max = 420) {
    this.max = max; this.head = 0;
    this.p = new Float32Array(max * 3); this.v = new Float32Array(max * 3);
    this.life = new Float32Array(max); this.ttl = new Float32Array(max).fill(1);
    this.info = new Float32Array(max * 3);            // size, alpha, kind
    this.base = new Float32Array(max);
    this.kind = new Uint8Array(max);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aI', new THREE.BufferAttribute(this.info, 3).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.ShaderMaterial({
      uniforms: { ...skyUniforms, uH: { value: 800 } }, transparent: true, depthWrite: false,
      vertexShader: 'attribute vec3 aI; uniform float uH; varying float vA, vK; void main() { vec4 mv = viewMatrix * vec4( position, 1.0 ); gl_Position = projectionMatrix * mv; vA = aI.y; vK = aI.z; gl_PointSize = aI.y > 0.0 ? aI.x * uH / max( - mv.z, 0.3 ) : 0.0; }',
      fragmentShader: /* glsl */`
        uniform vec3 uFog; varying float vA, vK;
        void main() {
          float d = 1.0 - length( gl_PointCoord - 0.5 ) * 2.0; if ( d < 0.0 ) discard;
          vec3 c = vK < 0.5 ? vec3( 0.085, 0.052, 0.028 ) : vK < 1.5 ? uFog * 1.4 : uFog * 0.75;
          gl_FragColor = vec4( c, vA * ( vK < 0.5 ? smoothstep( 0.0, 0.35, d ) : d * d ) );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Points(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
  }

  emit(kind, x, y, z, vx, vy, vz, size, ttl, alpha = 1) {
    const i = this.head;
    this.head = (i + 1) % this.max;
    this.p.set([x, y, z], i * 3); this.v.set([vx, vy, vz], i * 3);
    this.life[i] = this.ttl[i] = ttl; this.base[i] = size; this.kind[i] = KIND[kind];
    this.info.set([size, alpha, KIND[kind]], i * 3);
    this._alpha ??= new Float32Array(this.max);
    this._alpha[i] = alpha;
  }

  update(dt, viewportHeight, fov) {
    this.mesh.material.uniforms.uH.value = viewportHeight / (2 * Math.tan((fov * Math.PI) / 360));
    let live = 0;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { this.info[i * 3 + 1] = 0; continue; }
      live++;
      this.life[i] -= dt;
      const k = i * 3, smoke = this.kind[i] === 2, t = 1 - Math.max(0, this.life[i]) / this.ttl[i];
      this.v[k + 1] += (smoke ? 0.5 : -9.8) * dt;
      const drag = smoke ? 1 - 1.4 * dt : 1 - 0.4 * dt;
      this.v[k] *= drag; this.v[k + 2] *= drag;
      for (let a = 0; a < 3; a++) this.p[k + a] += this.v[k + a] * dt;
      this.info[k] = this.base[i] * (smoke ? 1 + t * 5 : this.kind[i] === 1 ? 1 + t * 1.5 : 1);
      this.info[k + 1] = this._alpha[i] * (1 - t * t);
    }
    this.mesh.visible = live > 0;
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.aI.needsUpdate = true;
  }
}
