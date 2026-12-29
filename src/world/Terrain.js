import * as THREE from 'three';
import { WORLD } from './layout.js';
import { CONTROL_SIZE } from './TerrainData.js';
import { GLSL_NOISE, GLSL_RIPPLES, patch } from '../engine/shaderPatches.js';

const CH = 64, NC = WORLD.cells / CH, LODS = [1, 2, 4];

/** Index buffer for one chunk at a stride, with skirts to hide cracks between LODs. */
function chunkIndex(stride) {
  const W = CH + 1, idx = [], n = CH / stride;
  for (let j = 0; j < CH; j += stride) for (let i = 0; i < CH; i += stride) {
    const a = j * W + i, b = a + stride, c = a + stride * W, d = c + stride;
    idx.push(a, c, b, b, c, d);
  }
  const base = W * W, edge = [
    (k) => k, (k) => CH * W + k, (k) => k * W, (k) => k * W + CH,
  ];
  edge.forEach((f, e) => {
    for (let k = 0; k < n; k++) {
      const a = f(k * stride), b = f((k + 1) * stride), sa = base + e * W + k * stride, sb = sa + stride;
      if (e === 0 || e === 3) idx.push(a, b, sa, b, sb, sa); else idx.push(a, sa, b, b, sa, sb);
    }
  });
  return new THREE.BufferAttribute(new Uint16Array(idx), 1);
}

/** Chunked, LOD-ed terrain mesh with a splatted mud / litter / grass / rock PBR material. */
export class Terrain {
  constructor(data, assets, q) {
    this.data = data;
    this.group = new THREE.Group();
    this.chunks = [];
    this.material = this.#material(assets, q);
    const index = LODS.map(chunkIndex), W = CH + 1, { cell, half, cells } = WORLD, H = data.heights, S = cells + 1;
    const h = (i, j) => H[Math.min(cells, Math.max(0, j)) * S + Math.min(cells, Math.max(0, i))];
    for (let cj = 0; cj < NC; cj++) for (let ci = 0; ci < NC; ci++) {
      const total = W * W + 4 * W, pos = new Float32Array(total * 3), nor = new Float32Array(total * 3);
      const put = (k, i, j, drop) => {
        const gi = ci * CH + i, gj = cj * CH + j;
        pos[k * 3] = gi * cell - half; pos[k * 3 + 1] = h(gi, gj) - drop; pos[k * 3 + 2] = gj * cell - half;
        const nx = h(gi - 1, gj) - h(gi + 1, gj), nz = h(gi, gj - 1) - h(gi, gj + 1), ny = 2 * cell, l = Math.hypot(nx, ny, nz);
        nor[k * 3] = nx / l; nor[k * 3 + 1] = ny / l; nor[k * 3 + 2] = nz / l;
      };
      for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) put(j * W + i, i, j, 0);
      for (let k = 0; k < W; k++) {
        put(W * W + k, k, 0, 5); put(W * W + W + k, k, CH, 5); put(W * W + 2 * W + k, 0, k, 5); put(W * W + 3 * W + k, CH, k, 5);
      }
      const geos = index.map((ix) => {
        const g = new THREE.BufferGeometry();
        g.setIndex(ix);
        return g;
      });
      const pa = new THREE.BufferAttribute(pos, 3), na = new THREE.BufferAttribute(nor, 3);
      geos.forEach((g) => { g.setAttribute('position', pa); g.setAttribute('normal', na); });
      geos[0].computeBoundingSphere();
      geos.slice(1).forEach((g) => { g.boundingSphere = geos[0].boundingSphere; });
      const m = new THREE.Mesh(geos[0], this.material);
      m.receiveShadow = true;
      m.castShadow = true;
      m.matrixAutoUpdate = false;
      this.group.add(m);
      this.chunks.push({ m, geos, c: geos[0].boundingSphere.center, lod: 0 });
    }
  }

  update(eye) {
    for (const c of this.chunks) {
      const d = Math.hypot(c.c.x - eye.x, c.c.z - eye.z), lod = d < 130 ? 0 : d < 260 ? 1 : 2;
      if (lod !== c.lod) { c.lod = lod; c.m.geometry = c.geos[lod]; }
    }
  }

  #material(assets, q) {
    const half = new Uint16Array(this.data.control.length), toHalf = THREE.DataUtils.toHalfFloat;
    for (let i = 0; i < half.length; i++) half[i] = toHalf(this.data.control[i]);
    const ctl = new THREE.DataTexture(half, CONTROL_SIZE, CONTROL_SIZE, THREE.RGBAFormat, THREE.HalfFloatType);
    ctl.magFilter = ctl.minFilter = THREE.LinearFilter;
    ctl.needsUpdate = true;
    const mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
    return patch(mat, `terrain${q.detail}`, (s) => {
      s.uniforms.tA = { value: assets.textures.groundA };
      s.uniforms.tN = { value: assets.textures.groundN };
      s.uniforms.tCtl = { value: ctl };
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW, vNW;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position; vNW = normal;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', /* glsl */`#include <common>
        #define DETAIL ${q.detail}
        precision highp sampler2DArray;
        varying vec3 vW, vNW; uniform sampler2DArray tA, tN; uniform sampler2D tCtl; uniform float uTime, uRain;
        ${GLSL_NOISE} ${GLSL_RIPPLES}
        vec3 gN; float gR, gPuddle; float gAO;
        void layer( vec2 uv, float i, float w, inout vec3 a, inout vec3 n ) {
          if ( w < 0.01 ) return;
          a += texture( tA, vec3( uv, i ) ).rgb * w;
          vec3 t = texture( tN, vec3( uv, i ) ).rgb; n += vec3( t.rg * 2.0 - 1.0, t.b ) * w;
        }`)
        .replace('#include <map_fragment>', /* glsl */`
        {
          vec3 N = normalize( vNW ); vec2 p = vW.xz;
          vec4 c = texture2D( tCtl, p / ${WORLD.size.toFixed(1)} + 0.5 );
          float mac = fbm( p * 0.035 ), mic = vnoise( p * 1.7 );
          float dist = length( vW - cameraPosition );
          float rock = smoothstep( 0.80, 0.62, N.y + ( mac - 0.5 ) * 0.28 );
          float trail = clamp( c.r * 1.25 - ( mic - 0.4 ) * 0.35 * ( 1.0 - c.r ), 0.0, 1.0 );
          float sand = smoothstep( 4.2, 1.2, vW.y + ( mac - 0.5 ) * 3.0 ) * smoothstep( 120.0, 190.0, p.y );
          float bed = smoothstep( 1.6, 0.3, vW.y - max( 13.0 * ( 225.0 - p.y ) / 375.0, 0.0 ) ) * step( -190.0, p.y );
          rock = max( rock * ( 1.0 - trail ), 0.0 );
          float soil = max( trail, sand ) * ( 1.0 - rock );
          float veg = 1.0 - rock - soil;
          float g = smoothstep( 0.62, 0.30, c.a + ( mac - 0.5 ) * 1.1 );
          vec3 a = vec3( 0.0 ), n = vec3( 0.0 );
          layer( p * 0.21, 0.0, soil, a, n );
          layer( p * 0.30, 1.0, veg * ( 1.0 - g ), a, n );
          layer( p * 0.34, 2.0, veg * g, a, n );
          a *= 1.45 + 0.45 * veg;
          // rock is projected from the sides so cliffs do not stretch
          vec3 rn = vec3( 0.0 ); vec3 bw = pow( abs( N ), vec3( 5.0 ) ); bw /= bw.x + bw.y + bw.z;
          float rs = 0.085;
          if ( rock > 0.01 ) {
            vec3 ra = vec3( 0.0 ), r1 = vec3( 0.0 ), r2 = vec3( 0.0 ), r3 = vec3( 0.0 ), t = vec3( 0.0 );
            layer( vec2( vW.z, - vW.y ) * rs, 3.0, bw.x, ra, r1 );
            layer( vec2( vW.x, - vW.y ) * rs, 3.0, bw.z, ra, r2 );
            layer( vW.xz * rs, 3.0, bw.y, ra, r3 );
            #if DETAIL > 0
            if ( dist < 60.0 ) { layer( vec2( vW.x + vW.z, - vW.y ) * rs * 4.3, 3.0, 1.0, t, r3 ); ra *= mix( 1.0, dot( t, vec3( 1.4 ) ) + 0.45, 0.6 ); }
            #endif
            // broad fractures and strata so cliffs keep their structure from far away
            vec3 fa = vec3( 0.0 ), fn = vec3( 0.0 );
            layer( vec2( vW.x * 0.8 + vW.z, - vW.y * 0.8 ) * 0.019, 3.0, 1.0, fa, fn );
            float fl = dot( fa, vec3( 1.15 ) ), st = vnoise( vec2( vW.y * 0.42 + mac * 5.0, ( vW.x + vW.z ) * 0.018 ) );
            ra *= mix( 0.50, 1.75, smoothstep( 0.12, 0.62, fl ) ) * ( 0.68 + 0.62 * st );
            r2.xy += fn.xy * 0.9; r1.xy += fn.xy * 0.5;
            rn = vec3( r2.x + r3.x, r1.y + r2.y, r1.x - r3.y ) * 1.35;
            float moss = smoothstep( 0.42, 0.75, N.y + ( mic - 0.5 ) * 0.5 + ( mac - 0.5 ) * 0.7 );
            ra = mix( ra * 0.92, vec3( 0.055, 0.085, 0.022 ) * ( 0.6 + mic ), moss * 0.75 );
            a += ra * rock; n.z += ( r1.z + r2.z + r3.z ) * rock;
          }
          a = mix( a, vec3( 0.46, 0.39, 0.28 ) * ( 0.55 + 2.2 * dot( a, vec3( 0.6 ) ) ), sand * ( 1.0 - trail ) );
          a *= 0.72 + 0.56 * mac;
          vec3 W = N + vec3( n.x, 0.0, - n.y ) * 0.85 + rn * rock;
          gR = n.z;
          // wheel ruts and churned shoulders, shaped by the signed distance from the centre line
          float lat = c.g, m = trail * ( 1.0 - rock );
          float wob = ( vnoise( p * 0.45 ) - 0.5 ) * 0.5;
          float e = 0.1;
          #define RUT( q ) ( - 0.85 * bell( ( abs( q + wob ) - 0.85 ) / 0.30 ) + 0.42 * bell( ( abs( q + wob ) - 1.36 ) / 0.20 ) + 0.3 * bell( ( q + wob ) / 0.36 ) )
          if ( m > 0.02 && dist < 130.0 ) {
            float r0 = RUT( lat ), slope = ( RUT( ( lat + e ) ) - r0 ) / e;
            vec2 g2 = vec2( dFdx( lat ), dFdy( lat ) );
            vec2 px = dFdx( p ), py = dFdy( p ); float det = px.x * py.y - px.y * py.x;
            vec2 dir = abs( det ) > 1e-9 ? vec2( g2.x * py.y - g2.y * px.y, g2.y * px.x - g2.x * py.x ) / det : vec2( 0.0 );
            dir /= max( length( dir ), 1e-3 );
            W.xz -= dir * slope * 0.16 * m * smoothstep( 130.0, 60.0, dist );
            a *= 1.0 + r0 * 0.38 * m; gR -= ( - r0 ) * 0.20 * m;
            // tread chevrons pressed into the ruts
            float along = dot( p, vec2( - dir.y, dir.x ) );
            float tr = smoothstep( 0.55, 0.9, - r0 ) * m * smoothstep( 24.0, 8.0, dist );
            float chev = smoothstep( 0.2, 0.7, sin( along * 26.0 + abs( fract( lat * 3.3 ) - 0.5 ) * 7.0 ) );
            a *= 1.0 - 0.28 * tr * chev; W.xz += vec2( - dir.y, dir.x ) * ( chev - 0.5 ) * 0.22 * tr;
          }
          // wetness, standing water and drop ripples
          float wet = clamp( 0.25 + uRain * 0.7, 0.0, 1.0 ) * mix( 0.55, 1.0, max( trail, bed ) );
          gPuddle = smoothstep( 0.35, 0.65, c.b + ( mic - 0.5 ) * 0.3 ) * ( 1.0 - rock );
          float damp = max( wet, smoothstep( 0.05, 0.4, c.b ) );
          a *= mix( 1.0, 0.60, damp ); gR = mix( gR, gR * 0.62, damp );
          a = mix( a, vec3( 0.050, 0.036, 0.022 ), gPuddle * 0.86 );
          gR = mix( gR, 0.07, gPuddle );
          vec3 pn = vec3( 0.0, 1.0, 0.0 );
          if ( gPuddle > 0.01 && dist < 45.0 ) pn.xz += rainRipples( p, uTime ) * 0.22 * uRain * smoothstep( 45.0, 15.0, dist );
          W = normalize( mix( W, pn, gPuddle ) );
          gAO = mix( 1.0, 0.55, c.a * 0.8 );
          a *= mix( 1.0, 0.72, c.a );
          gN = W; diffuseColor.rgb = max( a, 0.0 );
        }`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp( gR, 0.03, 1.0 );')
        .replace('#include <normal_fragment_maps>', 'normal = normalize( ( viewMatrix * vec4( gN, 0.0 ) ).xyz );')
        .replace('#include <aomap_fragment>', `
          reflectedLight.indirectDiffuse *= gAO;
          reflectedLight.indirectSpecular *= mix( gAO * 0.7, 1.0, gPuddle );`);
    });
  }
}
