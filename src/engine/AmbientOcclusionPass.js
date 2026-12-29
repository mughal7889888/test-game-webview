import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

/**
 * Screen-space ambient occlusion from the depth buffer alone, at half resolution, so swaying instanced plants need no second scene render.
 * Grounds the car, rocks, trunks and undergrowth where they meet.
 */
export class AmbientOcclusionPass extends Pass {
  constructor() {
    super();
    this.camera = null;
    this.material = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false,
      uniforms: { tDepth: { value: null }, uP: { value: new THREE.Vector4() }, uPx: { value: new THREE.Vector2() } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
      fragmentShader: /* glsl */`
        uniform highp sampler2D tDepth; uniform vec4 uP; uniform vec2 uPx; varying vec2 vUv;
        // uP: near, far, 1 / projection x, 1 / projection y
        float depth( vec2 uv ) { float z = texture2D( tDepth, uv ).x; return uP.x * uP.y / ( uP.y - z * ( uP.y - uP.x ) ); }
        vec3 at( vec2 uv, float d ) { return vec3( ( uv * 2.0 - 1.0 ) * uP.zw * d, - d ); }
        vec2 snap( vec2 uv ) { return ( floor( uv / uPx + 0.01 ) + 0.5 ) * uPx; }      // positions must match the texel the depth came from
        void main() {
          vec2 c0 = snap( vUv ); float ao = 1.0, d = depth( c0 );
          float fade = smoothstep( 70.0, 25.0, d );
          if ( fade > 0.0 ) {
            vec3 p = at( c0, d );
            // the nearer neighbour on each axis gives a normal that does not smear across edges
            vec3 r = at( c0 + vec2( uPx.x, 0.0 ), depth( c0 + vec2( uPx.x, 0.0 ) ) ) - p, l = p - at( c0 - vec2( uPx.x, 0.0 ), depth( c0 - vec2( uPx.x, 0.0 ) ) );
            vec3 u = at( c0 + vec2( 0.0, uPx.y ), depth( c0 + vec2( 0.0, uPx.y ) ) ) - p, b = p - at( c0 - vec2( 0.0, uPx.y ), depth( c0 - vec2( 0.0, uPx.y ) ) );
            vec3 n = normalize( cross( abs( r.z ) < abs( l.z ) ? r : l, abs( u.z ) < abs( b.z ) ? u : b ) );
            const float R = 0.75;
            vec2 k = R / ( d * uP.zw ) * 0.5; k *= min( 1.0, 0.12 / max( k.x, k.y ) );
            float a = 6.2832 * fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ), o = 0.0;
            for ( int i = 0; i < 9; i ++ ) {
              float f = ( float( i ) + 0.5 ) / 9.0, t = a + float( i ) * 2.39996;
              vec2 q = snap( c0 + vec2( cos( t ), sin( t ) ) * k * f );
              vec3 v = at( q, depth( q ) ) - p; float vv = dot( v, v );
              o += max( dot( v, n ) - 0.045 - d * 0.004, 0.0 ) / ( vv + 0.02 ) * smoothstep( R * R * 2.0, 0.0, vv );
            }
            ao = mix( 1.0, max( 1.0 - o * 0.24, 0.3 ), fade );
          }
          gl_FragColor = vec4( ao, clamp( d / 80.0, 0.0, 1.0 ), 0.0, 1.0 );
        }`,
    });
    // 4x4 blur removes the sampling pattern; the stored depth keeps it from bleeding over edges
    this.mix = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false,
      uniforms: { tColor: { value: null }, tAO: { value: null }, uPx: { value: new THREE.Vector2() } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
      fragmentShader: /* glsl */`
        uniform sampler2D tColor, tAO; uniform vec2 uPx; varying vec2 vUv;
        void main() {
          vec2 m = texture2D( tAO, vUv ).rg; float s = 0.0, w = 0.0;
          for ( int y = -2; y < 2; y ++ ) for ( int x = -2; x < 2; x ++ ) {
            vec2 a = texture2D( tAO, vUv + ( vec2( x, y ) + 0.5 ) * uPx ).rg; float k = 1e-3 + max( 0.0, 1.0 - abs( a.g - m.g ) * 160.0 );
            s += a.r * k; w += k;
          }
          vec4 c = texture2D( tColor, vUv ); gl_FragColor = vec4( c.rgb * s / w, c.a );
        }`,
    });
    this.half = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
    this.quad = new FullScreenQuad(this.material);
  }

  setSize(w, h) { this.half.setSize(Math.max(1, Math.round(w / 2)), Math.max(1, Math.round(h / 2))); }

  render(renderer, writeBuffer, readBuffer) {
    const u = this.material.uniforms, m = this.mix.uniforms, c = this.camera, e = c.projectionMatrix.elements;
    u.tDepth.value = readBuffer.depthTexture;
    u.uP.value.set(c.near, c.far, 1 / e[0], 1 / e[5]);
    u.uPx.value.set(1 / readBuffer.width, 1 / readBuffer.height);
    this.quad.material = this.material;
    renderer.setRenderTarget(this.half);
    this.quad.render(renderer);
    m.tColor.value = readBuffer.texture;
    m.tAO.value = this.half.texture;
    m.uPx.value.set(1 / this.half.width, 1 / this.half.height);
    this.quad.material = this.mix;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  dispose() { this.material.dispose(); this.mix.dispose(); this.half.dispose(); this.quad.dispose(); }
}
