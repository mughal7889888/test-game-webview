import * as THREE from 'three';
import { shared } from '../engine/shaderPatches.js';
import { skyUniforms } from './Atmosphere.js';
import { rng } from '../core/math.js';

/** Rain streaks simulated in the vertex shader and wrapped around the camera. */
export function createRain(q) {
  const n = q.rain, r = rng(3), a = new Float32Array(n * 4);
  for (let i = 0; i < n * 4; i++) a[i] = r();
  const g = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1));
  g.setAttribute('aR', new THREE.InstancedBufferAttribute(a, 4));
  g.instanceCount = n;
  const m = new THREE.ShaderMaterial({
    uniforms: { ...skyUniforms, uTime: shared.uTime, uRain: shared.uRain }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: /* glsl */`
      attribute vec4 aR; uniform float uTime, uRain; varying float vA; varying vec2 vUv;
      void main() {
        vec3 B = vec3( 30.0, 20.0, 30.0 ), vel = vec3( 1.6, - ( 13.0 + aR.w * 5.0 ), 0.8 );
        vec3 p = mod( aR.xyz * B + vel * uTime - cameraPosition, B ) - B * 0.5 + cameraPosition;
        vec3 dir = normalize( vel ), side = normalize( cross( dir, cameraPosition - p ) );
        float d = distance( p, cameraPosition ), on = step( aR.w, uRain );
        p += dir * position.y * ( 0.42 + aR.w * 0.35 ) + side * position.x * ( 0.003 + d * 0.0008 );
        vA = on * smoothstep( 15.0, 9.0, d ) * smoothstep( 0.8, 2.6, d ); vUv = uv;
        gl_Position = on > 0.0 ? projectionMatrix * viewMatrix * vec4( p, 1.0 ) : vec4( 2.0, 2.0, 2.0, 1.0 );
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uFog; varying float vA; varying vec2 vUv;
      void main() { gl_FragColor = vec4( uFog * 1.7, vA * 0.24 * smoothstep( 0.0, 0.5, vUv.y ) * smoothstep( 1.0, 0.7, vUv.y ) );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 8;
  return mesh;
}
