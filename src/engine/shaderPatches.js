import * as THREE from 'three';

/** Uniforms shared by every patched material. */
export const shared = {
  uTime: { value: 0 },
  uRain: { value: 0 },
  uWind: { value: 1 },
  uEye: { value: new THREE.Vector3() },
  uCar: { value: new THREE.Vector3(1e6, 0, 0) },      // plants bend away from here
  uReach: { value: 1 },                               // adaptive scale on full-detail plant distance
};

export const SUN_DIR = new THREE.Vector3(-0.52, 0.50, 0.62).normalize();
const v3 = (v) => `vec3(${v.x.toFixed(5)}, ${v.y.toFixed(5)}, ${v.z.toFixed(5)})`;

/**
 * Replaces three's flat fog with height fog that thickens in the valleys and
 * scatters warm light around the sun. Applies to every material with fog enabled.
 */
export function installHeightFog() {
  const C = THREE.ShaderChunk;
  C.fog_pars_vertex = /* glsl */`
  #ifdef USE_FOG
    varying vec3 vFogRay;
  #endif`;
  C.fog_vertex = /* glsl */`
  #ifdef USE_FOG
    vFogRay = transpose( mat3( viewMatrix ) ) * mvPosition.xyz;
  #endif`;
  C.fog_pars_fragment = /* glsl */`
  #ifdef USE_FOG
    uniform vec3 fogColor;
    uniform float fogDensity;
    varying vec3 vFogRay;
    vec4 heightFog( vec3 ray ) {
      float d = length( ray );
      vec3 rd = ray / max( d, 1e-3 );
      const float b = 0.021;
      float k = b * ray.y;
      float integral = abs( k ) < 1e-3 ? 1.0 : ( 1.0 - exp( - k ) ) / k;
      float low = exp( - b * max( cameraPosition.y - 14.0, -20.0 ) ) * integral;
      float f = 1.0 - exp( - fogDensity * d * ( 0.38 + low ) );
      float s = max( dot( rd, ${v3(SUN_DIR)} ), 0.0 );
      vec3 c = fogColor * ( 1.0 + vec3( 0.75, 0.5, 0.22 ) * pow( s, 5.0 ) );
      return vec4( c, clamp( f, 0.0, 1.0 ) );
    }
  #endif`;
  C.fog_fragment = /* glsl */`
  #ifdef USE_FOG
    vec4 hf = heightFog( vFogRay );
    #ifdef FOG_ADDITIVE
      gl_FragColor.rgb *= 1.0 - hf.a;
    #else
      gl_FragColor.rgb = mix( gl_FragColor.rgb, hf.rgb, hf.a );
    #endif
  #endif`;
}

export const GLSL_NOISE = /* glsl */`
float bell( float x ) { return exp( - x * x ); }   // pow( x, 2.0 ) is undefined for negative x on some GPUs
float hash12( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * .1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
float vnoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( hash12( i ), hash12( i + vec2( 1, 0 ) ), f.x ), mix( hash12( i + vec2( 0, 1 ) ), hash12( i + vec2( 1, 1 ) ), f.x ), f.y );
}
float fbm( vec2 p ) { float s = 0.0, a = 0.5; for ( int i = 0; i < 5; i ++ ) { s += a * vnoise( p ); p = mat2( 1.6, 1.2, -1.2, 1.6 ) * p; a *= 0.5; } return s; }
`;

/** Expanding rings from rain drops, returned as an xz slope. */
export const GLSL_RIPPLES = /* glsl */`
vec2 rainRipples( vec2 p, float t ) {
  vec2 n = vec2( 0.0 );
  for ( int k = 0; k < 2; k ++ ) {
    vec2 q = p * ( k == 0 ? 2.6 : 4.1 ) + float( k ) * 7.3;
    vec2 id = floor( q ), f = fract( q ) - 0.5;
    float h = hash12( id + float( k ) * 19.0 );
    float ph = fract( t * ( 0.9 + h * 0.5 ) + h * 7.0 );
    vec2 o = ( vec2( hash12( id + 3.1 ), hash12( id + 8.7 ) ) - 0.5 ) * 0.4;
    vec2 d = f - o; float r = length( d );
    float w = sin( ( r - ph * 0.42 ) * 62.0 ) * smoothstep( 0.07, 0.0, abs( r - ph * 0.42 ) ) * ( 1.0 - ph );
    n += d / max( r, 1e-3 ) * w;
  }
  return n;
}
`;

/** Compose several onBeforeCompile hooks and give the program a stable cache key. */
export function patch(material, key, fn) {
  material.onBeforeCompile = (s) => { Object.assign(s.uniforms, shared); fn(s); };
  material.customProgramCacheKey = () => key;
  return material;
}
