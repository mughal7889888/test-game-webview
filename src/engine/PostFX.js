import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { SUN_DIR } from './shaderPatches.js';
import { AmbientOcclusionPass } from './AmbientOcclusionPass.js';

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null }, uTime: { value: 0 }, uExposure: { value: 1 }, uSun: { value: new THREE.Vector3() },
    uVignette: { value: 0.34 }, uFade: { value: 0 }, uWarmth: { value: 0 },
  },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float uTime, uExposure, uVignette, uFade, uWarmth; uniform vec3 uSun; varying vec2 vUv;
    float hash( vec2 p ) { return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); }
    vec3 aces( vec3 v ) {
      v = mat3( 0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777 ) * v;
      vec3 a = v * ( v + 0.0245786 ) - 0.000090537, b = v * ( 0.983729 * v + 0.4329510 ) + 0.238081;
      return clamp( mat3( 1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602 ) * ( a / b ), 0.0, 1.0 );
    }
    void main() {
      vec3 c = texture2D( tDiffuse, vUv ).rgb;
      #ifdef GOD_RAYS
      if ( uSun.z > 0.0 ) {
        vec2 d = ( uSun.xy - vUv ) / 18.0; vec2 p = vUv + d * hash( vUv + uTime ); vec3 s = vec3( 0.0 ); float w = 1.0;
        for ( int i = 0; i < 16; i ++ ) { vec3 q = texture2D( tDiffuse, clamp( p, 0.001, 0.999 ) ).rgb; s += min( max( q - 0.95, 0.0 ), 2.0 ) * w; w *= 0.94; p += d; }
        c += s * 0.045 * uSun.z * vec3( 1.0, 0.86, 0.66 );
      }
      #endif
      vec2 q = vUv - 0.5;
      c *= uExposure * ( 1.0 - uVignette * smoothstep( 0.18, 0.82, dot( q, q ) * 1.9 ) );
      c = aces( c );
      // grade: cool shadows, warm highlights, gentle saturation and contrast
      float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
      c = mix( vec3( l ), c, 1.10 );
      c += ( 1.0 - smoothstep( 0.0, 0.5, l ) ) * vec3( -0.006, 0.002, 0.010 );
      c *= mix( vec3( 1.0 ), vec3( 1.045, 1.0, 0.945 ), smoothstep( 0.25, 0.9, l ) + uWarmth );
      c = mix( c, c * c * ( 3.0 - 2.0 * c ), 0.16 );
      c = clamp( c, 0.0, 1.0 );
      c = mix( c * 12.92, 1.055 * pow( c, vec3( 1.0 / 2.4 ) ) - 0.055, step( 0.0031308, c ) );
      c += ( hash( vUv * 913.0 + fract( uTime ) ) - 0.5 ) * 0.022;
      gl_FragColor = vec4( c * ( 1.0 - uFade ), 1.0 );
    }`,
};

/** HDR render target -> bloom -> light shafts, filmic tone map, grade, grain. */
export class PostFX {
  constructor(renderer, q) {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: q.msaa, depthTexture: new THREE.DepthTexture(size.x, size.y, THREE.UnsignedIntType) });
    this.composer = new EffectComposer(renderer, target);
    this.renderPass = new RenderPass(null, null);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.24, 0.6, 1.6);
    this.grade = new ShaderPass(GradeShader);
    if (q.godRays) this.grade.material.defines.GOD_RAYS = 1;
    this.composer.addPass(this.renderPass);
    if (q.ao) this.composer.addPass((this.ao = new AmbientOcclusionPass()));
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.grade);
    this._v = new THREE.Vector3();
    this._f = new THREE.Vector3();
  }

  setSize(w, h, ratio) {
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(w, h);
    this.bloom.setSize((w * ratio) / 2, (h * ratio) / 2);
  }

  render(scene, camera, time, look) {
    this.renderPass.scene = scene;
    this.renderPass.camera = camera;
    if (this.ao) this.ao.camera = camera;
    const u = this.grade.uniforms;
    u.uTime.value = time % 100;
    u.uExposure.value = look.exposure;
    u.uFade.value = look.fade;
    u.uWarmth.value = look.warmth;
    const facing = camera.getWorldDirection(this._f).dot(SUN_DIR);
    this._v.copy(camera.position).addScaledVector(SUN_DIR, 1000).project(camera);
    u.uSun.value.set(this._v.x * 0.5 + 0.5, this._v.y * 0.5 + 0.5, Math.max(0, facing - 0.25) * look.sun);
    this.composer.render();
  }
}
