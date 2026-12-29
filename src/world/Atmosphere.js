import * as THREE from 'three';
import { GLSL_NOISE, SUN_DIR, shared } from '../engine/shaderPatches.js';
import { lerp, fbm, ridged, smoothstep } from '../core/math.js';

const C = (r, g, b) => new THREE.Color(r, g, b);

/** Named looks that scenes blend between. Colours are linear. */
export const WEATHER = {
  ocean: { fog: 0.00042, fogColor: C(0.60, 0.68, 0.76), zenith: C(0.075, 0.20, 0.43), overcast: 0.22, rain: 0, sun: 5.2, sunColor: C(1, 0.80, 0.56), ambient: 1.2, exposure: 1.05, warmth: 0.35 },
  valley: { fog: 0.0011, fogColor: C(0.50, 0.58, 0.62), zenith: C(0.10, 0.20, 0.34), overcast: 0.45, rain: 0.1, sun: 3.9, sunColor: C(1, 0.84, 0.64), ambient: 1.5, exposure: 1.3, warmth: 0.2 },
  jungle: { fog: 0.0034, fogColor: C(0.315, 0.37, 0.365), zenith: C(0.17, 0.235, 0.29), overcast: 0.82, rain: 0.85, sun: 3.6, sunColor: C(1, 0.88, 0.72), ambient: 1.9, exposure: 1.58, warmth: 0 },
};

export const skyUniforms = {
  uFog: { value: C(0.5, 0.6, 0.7) }, uZenith: { value: C(0.1, 0.2, 0.4) }, uSunCol: { value: C(1, 0.8, 0.6) },
  uOvercast: { value: 0.3 }, uSun: { value: SUN_DIR }, uTime: shared.uTime,
};

/** Sky radiance; reused by the ocean for analytic reflections. */
export const GLSL_SKY = /* glsl */`
uniform vec3 uFog, uZenith, uSunCol, uSun; uniform float uOvercast;
vec3 skyColor( vec3 d ) {
  float h = max( d.y, 0.0 ), s = max( dot( d, uSun ), 0.0 );
  vec3 c = mix( uFog, uZenith, 1.0 - exp( - h * 3.4 ) );
  float clear = 1.0 - uOvercast * 0.72;
  c += uSunCol * ( pow( s, 6.0 ) * 0.20 + pow( s, 60.0 ) * 0.45 ) * clear;
  c += uSunCol * smoothstep( 0.9994, 0.9998, s ) * 22.0 * clear * clear;
  return c;
}`;

/** Sky dome, distant snow ridges, sun + sky light, image based lighting and fog. */
export class Atmosphere {
  constructor(engine) {
    this.engine = engine;
    this.scene = engine.scene;
    this.q = engine.q;
    this.state = {};
    const s = this.scene;
    s.fog = new THREE.FogExp2(0xffffff, 0.001);

    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), this.#skyMaterial());
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    this.sky.onBeforeRender = (r, sc, cam) => { this.sky.position.copy(cam.position); this.sky.updateMatrixWorld(); };
    s.add(this.sky, this.#ridges());

    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    const sh = this.sun.shadow, R = this.q.shadowRange;
    sh.mapSize.set(this.q.shadows, this.q.shadows);
    Object.assign(sh.camera, { left: -R, right: R, top: R, bottom: -R, near: 1, far: 320 });
    sh.bias = -0.0004;
    sh.normalBias = 0.06;
    sh.radius = 2.2;
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x2a2a18, 0.35);
    s.add(this.sun, this.sun.target, this.hemi);
    this.focus = new THREE.Vector3();
    this.pmrem = new THREE.PMREMGenerator(engine.renderer);
    this.set('jungle');
  }

  #skyMaterial() {
    return new THREE.ShaderMaterial({
      uniforms: skyUniforms, side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
      vertexShader: `varying vec3 vDir; void main() { vDir = position; vec4 p = projectionMatrix * mat4( mat3( modelViewMatrix ) ) * vec4( position * 100.0, 1.0 ); gl_Position = p; }`,
      fragmentShader: /* glsl */`
        varying vec3 vDir; uniform float uTime; ${GLSL_NOISE} ${GLSL_SKY}
        void main() {
          vec3 d = normalize( vDir ); vec3 c = skyColor( d );
          if ( d.y > 0.01 ) {
            vec2 p = d.xz / ( d.y + 0.09 ) * 1.15 + uTime * vec2( 0.006, 0.003 );
            float n = fbm( p + fbm( p * 0.7 ) * 0.8 ), cover = mix( 0.60, 0.26, uOvercast );
            float a = smoothstep( cover, cover + 0.30, n );
            float lit = clamp( 0.62 + ( fbm( p + uSun.xz * 0.22 ) - n ) * -2.2, 0.0, 1.0 );
            float s = pow( max( dot( d, uSun ), 0.0 ), 4.0 );
            vec3 cl = mix( uFog * 0.62, uFog * 1.18 + uSunCol * ( 0.16 + 0.55 * s ) * ( 1.0 - uOvercast * 0.7 ), lit );
            c = mix( c, cl, a * smoothstep( 0.01, 0.20, d.y ) * 0.92 );
          }
          gl_FragColor = vec4( c, 1.0 );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
  }

  /** Far Himalayan ridges: a coarse ring of real geometry behind the playable terrain. */
  #ridges() {
    const seg = 220, rings = 16, pos = [], idx = [];
    for (let r = 0; r <= rings; r++) for (let i = 0; i <= seg; i++) {
      const a = Math.PI * (0.02 + (0.96 * i) / seg), R = 420 + 2100 * (r / rings) ** 1.4;
      const x = Math.cos(a) * R * 1.15, z = -Math.sin(a) * R + 60;
      const t = r / rings, env = smoothstep(0, 0.12, i / seg) * smoothstep(1, 0.88, i / seg);
      const y = -20 + env * (60 + t * 620 * (0.35 + ridged(x * 0.0011, z * 0.0011 + 4, 5) * 0.95) + fbm(x * 0.006, z * 0.006, 4) * 70);
      pos.push(x, y, z);
    }
    for (let r = 0; r < rings; r++) for (let i = 0; i < seg; i++) {
      const a = r * (seg + 1) + i, b = a + seg + 1;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.ShaderMaterial({
      uniforms: skyUniforms, side: THREE.DoubleSide,
      vertexShader: `varying vec3 vP, vN; void main() { vP = position; vN = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`,
      fragmentShader: /* glsl */`
        varying vec3 vP, vN; ${GLSL_NOISE} ${GLSL_SKY}
        void main() {
          vec3 n = normalize( vN ); if ( n.y < 0.0 ) n = -n;
          float r = fbm( vP.xz * 0.02 ), l = max( dot( n, uSun ), 0.0 );
          vec3 rock = mix( vec3( 0.05, 0.08, 0.045 ), vec3( 0.16, 0.155, 0.15 ), smoothstep( 90.0, 260.0, vP.y + r * 90.0 ) );
          float snow = smoothstep( 330.0, 420.0, vP.y + ( r - 0.5 ) * 190.0 ) * smoothstep( 0.35, 0.65, n.y + r * 0.2 );
          vec3 c = mix( rock, vec3( 0.86, 0.89, 0.94 ), snow ) * ( uZenith * 1.3 + uFog * 0.35 + uSunCol * l * 1.5 * ( 1.0 - uOvercast * 0.6 ) );
          vec3 ray = vP - cameraPosition; float d = length( ray );
          float haze = 1.0 - exp( - d * mix( 0.00042, 0.00125, uOvercast ) * ( 0.55 + 0.9 * exp( - max( vP.y, 0.0 ) * 0.006 ) ) );
          c = mix( c, skyColor( normalize( vec3( ray.x, abs( ray.y ) * 0.4, ray.z ) ) ), haze );
          gl_FragColor = vec4( c, 1.0 );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.renderOrder = -9;
    return mesh;
  }

  /** Blend two named weather states. */
  set(a, b = a, t = 0) {
    const A = WEATHER[a], B = WEATHER[b], S = this.state;
    for (const k of Object.keys(A)) S[k] = A[k].isColor ? (S[k]?.isColor ? S[k] : C(0, 0, 0)).lerpColors(A[k], B[k], t) : lerp(A[k], B[k], t);
    this.scene.fog.color.copy(S.fogColor);
    this.scene.fog.density = S.fog;
    skyUniforms.uFog.value.copy(S.fogColor);
    skyUniforms.uZenith.value.copy(S.zenith);
    skyUniforms.uSunCol.value.copy(S.sunColor);
    skyUniforms.uOvercast.value = S.overcast;
    this.sun.color.copy(S.sunColor);
    this.sun.intensity = S.sun;
    this.hemi.color.copy(S.fogColor);
    this.hemi.intensity = 0.55 * S.ambient;
    shared.uRain.value = S.rain;
    Object.assign(this.engine.look, { exposure: S.exposure, warmth: S.warmth, sun: 1.2 - S.overcast });
    const key = S.overcast + S.fog * 100;
    if (this._envKey === undefined || Math.abs(key - this._envKey) > 0.09) { this._envKey = key; this.#bakeEnvironment(); }
  }

  /** Image based lighting from the live sky plus a dark forest band at the horizon. */
  #bakeEnvironment() {
    if (!this.envScene) {
      this.envScene = new THREE.Scene();
      const sky = new THREE.Mesh(this.sky.geometry, this.sky.material);
      sky.frustumCulled = false;
      const pts = [];
      for (let i = 0; i <= 8; i++) pts.push(new THREE.Vector2(40, -40 + i * 6));
      this.band = new THREE.Mesh(new THREE.CylinderGeometry(40, 40, 42, 40, 1, true), new THREE.MeshBasicMaterial({ color: 0x1b2614, side: THREE.BackSide, fog: false }));
      this.band.position.y = -14;
      const ground = new THREE.Mesh(new THREE.CircleGeometry(40, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x1c1a10, fog: false }));
      ground.position.y = -12;
      this.envScene.add(sky, this.band, ground);
    }
    const old = this.env, r = this.engine.renderer, tm = r.toneMapping;
    r.toneMapping = THREE.NoToneMapping;
    this.env = this.pmrem.fromScene(this.envScene, 0.01, 0.1, 200);
    r.toneMapping = tm;
    this.scene.environment = this.env.texture;
    this.scene.environmentIntensity = 1.15;
    old?.dispose();
  }

  /** Keep the shadow frustum around the subject, snapped to texels to avoid shimmer. */
  update(focus) {
    const R = this.q.shadowRange, texel = (R * 2) / this.q.shadows;
    if (!this._basis) {
      const m = new THREE.Matrix4().lookAt(SUN_DIR, new THREE.Vector3(), new THREE.Vector3(0, 1, 0));
      this._basis = { m, inv: m.clone().invert() };
    }
    const p = this.focus.copy(focus).applyMatrix4(this._basis.inv);
    p.x = Math.round(p.x / texel) * texel;
    p.y = Math.round(p.y / texel) * texel;
    p.applyMatrix4(this._basis.m);
    this.sun.target.position.copy(p);
    this.sun.position.copy(p).addScaledVector(SUN_DIR, 160);
  }
}
