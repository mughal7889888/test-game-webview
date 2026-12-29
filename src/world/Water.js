import * as THREE from 'three';
import { FALLS, riverX, riverLevel, riverRim, riverHalfWidth } from './layout.js';
import { GLSL_NOISE, GLSL_RIPPLES, patch } from '../engine/shaderPatches.js';
import { GLSL_SKY, skyUniforms } from './Atmosphere.js';
import { rng } from '../core/math.js';

/** Ocean, river, pool and the waterfall with its spray. */
export class Water {
  constructor(data, assets, q) {
    this.group = new THREE.Group();
    this.tex = assets.textures.water;
    this.data = data;
    this.group.add(this.#ocean(), this.#river(), this.#falls(), this.#mist(q), this.#spray(q));
  }

  #ocean() {
    // concentric grid: dense near the camera, 5 km horizon
    const seg = 128, rings = 110, pos = [], idx = [];
    for (let r = 0; r <= rings; r++) for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2, R = 2 + 5200 * (r / rings) ** 3.2;
      pos.push(Math.cos(a) * R, 0, Math.sin(a) * R);
    }
    for (let r = 0; r < rings; r++) for (let i = 0; i < seg; i++) {
      const a = r * (seg + 1) + i, b = a + seg + 1;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    const m = new THREE.ShaderMaterial({
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...skyUniforms, tWater: { value: this.tex } },
      fog: true, side: THREE.DoubleSide,
      vertexShader: /* glsl */`
        varying vec3 vW; varying float vH; varying vec3 vNo; uniform float uTime;
        #include <fog_pars_vertex>
        vec3 wave( vec2 d, float L, float A, vec2 p, inout vec3 n ) {
          float k = 6.2832 / L, f = k * dot( d, p ) - sqrt( 9.8 * k ) * uTime, c = cos( f ), s = sin( f );
          n += vec3( - d.x * k * A * c, 0.0, - d.y * k * A * c );
          return vec3( d.x * A * 0.7 * c, A * s, d.y * A * 0.7 * c );
        }
        void main() {
          vec4 w = modelMatrix * vec4( position, 1.0 ); vec2 p = w.xz; vec3 n = vec3( 0.0, 1.0, 0.0 );
          float far = smoothstep( 700.0, 120.0, length( w.xyz - cameraPosition ) ) * smoothstep( 205.0, 300.0, p.y );
          vec3 o = wave( vec2( 0.2, -0.98 ), 46.0, 0.62, p, n ) + wave( vec2( -0.44, -0.9 ), 27.0, 0.34, p, n )
                 + wave( vec2( 0.7, -0.71 ), 15.0, 0.17, p, n ) + wave( vec2( -0.9, -0.43 ), 8.5, 0.09, p, n );
          w.xyz += o * far; vH = o.y * far; vNo = mix( vec3( 0.0, 1.0, 0.0 ), n, far ); vW = w.xyz;
          vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */`
        varying vec3 vW; varying float vH; varying vec3 vNo; uniform float uTime; uniform sampler2D tWater;
        ${GLSL_NOISE} ${GLSL_SKY}
        #include <common>
        #include <fog_pars_fragment>
        void main() {
          vec3 ray = vW - cameraPosition; float d = length( ray ); vec3 v = ray / d; vec2 p = vW.xz;
          vec2 t = ( texture2D( tWater, p * 0.045 + uTime * vec2( 0.012, 0.02 ) ).rg + texture2D( tWater, p * 0.0171 - uTime * vec2( 0.009, 0.004 ) ).rg
                 + texture2D( tWater, p * 0.0047 + uTime * 0.002 ).rg - 1.5 );
          vec3 n = normalize( vNo + vec3( t.x, 0.0, t.y ) * mix( 0.62, 0.22, smoothstep( 60.0, 900.0, d ) ) );
          vec3 r = reflect( v, n ); r.y = abs( r.y );
          float f = 0.02 + 0.98 * pow( clamp( 1.0 - dot( n, - v ), 0.0, 1.0 ), 5.0 );
          f *= mix( 1.0, 0.72, smoothstep( 100.0, 1500.0, d ) );
          vec3 deep = vec3( 0.006, 0.045, 0.070 ), shallow = vec3( 0.03, 0.20, 0.19 );
          float shore = smoothstep( 300.0, 236.0, p.y + ( vnoise( p * 0.03 ) - 0.5 ) * 40.0 );
          float light = 0.5 + 0.5 * uSunCol.r * ( 1.0 - uOvercast * 0.5 );
          vec3 body = mix( deep, shallow, shore ) + vec3( 0.02, 0.13, 0.12 ) * max( vH, 0.0 ) * pow( max( dot( v, uSun ), 0.0 ), 2.0 );
          vec3 c = mix( body * light, skyColor( normalize( r ) ), f );
          vec3 h = normalize( uSun - v );
          c += uSunCol * pow( max( dot( n, h ), 0.0 ), mix( 420.0, 90.0, smoothstep( 40.0, 1200.0, d ) ) ) * 5.0 * ( 1.0 - uOvercast * 0.8 );
          float tex = texture2D( tWater, p * 0.09 + uTime * 0.01 ).b * texture2D( tWater, p * 0.031 - uTime * 0.008 ).b * 2.0;
          float foam = smoothstep( 0.45, 1.1, vH ) * smoothstep( 0.35, 0.9, tex );
          float surf = smoothstep( 262.0, 226.0, p.y + sin( uTime * 0.5 + p.x * 0.03 ) * 7.0 + ( vnoise( p * 0.06 ) - 0.5 ) * 24.0 );
          foam += surf * smoothstep( 0.25, 0.75, tex + surf * 0.2 );
          c = mix( c, vec3( 0.85, 0.9, 0.92 ) * light, clamp( foam, 0.0, 0.85 ) );
          gl_FragColor = vec4( c, 1.0 );
          #include <fog_fragment>
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.ocean = new THREE.Mesh(g, m);
    this.ocean.frustumCulled = false;
    this.ocean.position.y = -0.05;
    return this.ocean;
  }

  #river() {
    const pos = [], uv = [], idx = [], edge = [], A = 14;
    const add = (z0, z1, step, level) => {
      const first = pos.length / 3;
      let rows = 0;
      for (let z = z0; z <= z1 + 0.01; z += step, rows++) for (let i = 0; i <= A; i++) {
        const s = (i / A) * 2 - 1, w = Math.min(riverRim(z), riverHalfWidth(z) + 9), x = riverX(z) + s * w;
        const y = level ?? riverLevel(z);
        pos.push(x, y, z);
        uv.push(x, z);
        edge.push(y - this.data.heightAt(x, z), z < -150 ? 1 : 0);
      }
      for (let r = 0; r < rows - 1; r++) for (let i = 0; i < A; i++) {
        const a = first + r * (A + 1) + i, b = a + A + 1;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    };
    add(-300, FALLS.z + 0.5, 3, FALLS.top);
    add(FALLS.z + 1, 226, 2.5);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('aEdge', new THREE.Float32BufferAttribute(edge, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.MeshStandardMaterial({ color: 0x18362f, roughness: 0.06, metalness: 0, transparent: true, depthWrite: false });
    patch(m, 'river', (s) => {
      s.uniforms.tWater = { value: this.tex };
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aEdge; varying vec2 vE, vP;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvE = aEdge; vP = position.xz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying vec2 vE, vP; uniform sampler2D tWater; uniform float uTime, uRain; float gFoam; vec2 gW; ${GLSL_NOISE} ${GLSL_RIPPLES}`)
        .replace('#include <map_fragment>', /* glsl */`{
          vec2 c = vP - vec2( ${FALLS.x.toFixed(1)}, ${(FALLS.z + 4).toFixed(1)} ); float pr = length( c );
          float pool = smoothstep( 42.0, 12.0, pr ) * step( ${FALLS.z.toFixed(1)}, vP.y );
          vec2 flow = mix( vec2( 0.0, 1.0 ), c / max( pr, 0.1 ), pool );
          float ph0 = fract( uTime * 0.33 ), ph1 = fract( ph0 + 0.5 ), w = abs( ph0 * 2.0 - 1.0 );
          vec2 u = vP * vec2( 0.11, 0.075 ), sp = flow * vec2( 0.11, 0.075 ) * 8.0;
          vec3 t = mix( texture2D( tWater, u - sp * ph0 ).rgb, texture2D( tWater, u - sp * ph1 + 0.37 ).rgb, w );
          vec3 t2 = mix( texture2D( tWater, u * 3.1 - sp * 3.0 * ph0 ).rgb, texture2D( tWater, u * 3.1 - sp * 3.0 * ph1 + 0.7 ).rgb, w );
          gW = ( t.rg + t2.rg - 1.0 ) * mix( 0.55, 1.0, pool ) + rainRipples( vP, uTime ) * 0.12 * uRain;
          float depth = vE.x;
          float edge = smoothstep( 0.55, 0.05, depth + ( t2.b - 0.5 ) * 0.4 );
          gFoam = clamp( edge * 0.55 * smoothstep( 0.25, 0.8, t2.b * 0.6 + t.b * 0.5 ) + smoothstep( 0.92, 1.30, t.b * 0.9 + t2.b * 0.45 ) * 0.4 * smoothstep( 0.55, 0.8, vnoise( vP * vec2( 0.16, 0.05 ) - vec2( 0.0, uTime * 0.12 ) ) )
                + pool * smoothstep( 0.95, 0.45, pr / 26.0 + ( 1.0 - t.b ) * 0.55 ), 0.0, 1.0 );
          diffuseColor.rgb = mix( diffuseColor.rgb * mix( vec3( 1.7, 1.5, 1.1 ), vec3( 1.0 ), smoothstep( 0.1, 1.2, depth ) ), vec3( 0.80, 0.86, 0.87 ), gFoam );
          diffuseColor.a = max( smoothstep( -0.05, 0.9, depth ) * 0.90, gFoam ) * smoothstep( -0.12, 0.06, depth );
        }`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix( 0.05, 0.7, gFoam );')
        .replace('#include <normal_fragment_maps>', 'normal = normalize( ( viewMatrix * vec4( normalize( vec3( gW.x, 1.0, gW.y ) ), 0.0 ) ).xyz );');
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.receiveShadow = true;
    mesh.renderOrder = 2;
    return mesh;
  }

  #falls() {
    const g = new THREE.Group(), H = FALLS.top - FALLS.pool;
    const layer = (width, off, seed, opacity, x0 = 0, top = FALLS.top) => {
      const nx = 20, ny = 46, pos = [], uv = [], idx = [], drop = top - FALLS.pool, r = rng(seed);
      const jag = Array.from({ length: nx + 1 }, () => r() - 0.5);
      for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
        const t = j / ny, s = (i / nx) * 2 - 1;
        const w = (width / 2) * (0.86 + 0.34 * t);
        const arc = Math.min(1, t * 9);
        const bulge = (1 - s * s) * 1.6 + jag[i] * 0.9;
        pos.push(FALLS.x + x0 + s * w, FALLS.pool - 0.4 + drop * (1 - t) + (t < 0.02 ? 0.25 : 0), FALLS.z + 0.4 + arc * 2.1 + Math.sqrt(t) * 3.4 + bulge * arc + off);
        uv.push(i / nx, t);
      }
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const a = j * (nx + 1) + i, b = a + nx + 1;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      const mat = new THREE.ShaderMaterial({
        uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...skyUniforms, tWater: { value: this.tex }, uSeed: { value: seed }, uOp: { value: opacity }, uW: { value: width } },
        transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true,
        vertexShader: `varying vec2 vUv; varying vec3 vN;
          #include <fog_pars_vertex>
          void main() { vUv = uv; vN = normal; vec4 mvPosition = modelViewMatrix * vec4( position, 1.0 ); gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
          }`,
        fragmentShader: /* glsl */`
          varying vec2 vUv; varying vec3 vN; uniform sampler2D tWater; uniform float uTime, uSeed, uOp, uW;
          ${GLSL_SKY}
          #include <common>
          #include <fog_pars_fragment>
          void main() {
            // sqrt remap: the texture stretches and speeds up as the water accelerates
            float y = sqrt( vUv.y + 0.012 ), x = vUv.x * uW; vec2 o = vec2( uSeed * 0.37, 0.0 );
            float a = texture2D( tWater, vec2( x * 0.050, y * 0.95 - uTime * 0.17 ) + o ).b;
            float b = texture2D( tWater, vec2( x * 0.115 + 0.3, y * 1.9 - uTime * 0.36 ) + o ).b;
            float c = texture2D( tWater, vec2( x * 0.024, y * 0.42 - uTime * 0.075 ) + o ).b;
            float d = texture2D( tWater, vec2( x * 0.31, y * 0.7 - uTime * 0.30 ) + o ).b;
            float n = a * 0.40 + b * 0.28 + c * 0.42 + d * 0.22;
            float edge = smoothstep( 0.0, 0.20, vUv.x + ( c - 0.4 ) * 0.22 ) * smoothstep( 1.0, 0.80, vUv.x - ( a - 0.4 ) * 0.22 );
            float body = smoothstep( 0.20 + 0.10 * vUv.y, 0.62, n * ( 0.62 + 0.55 * edge ) );
            float lip = smoothstep( 0.06, 0.0, vUv.y );
            float al = ( mix( body, 0.85, lip ) * edge + 0.16 * edge ) * uOp;
            al = mix( al, al * 0.75, smoothstep( 0.86, 1.0, vUv.y ) );
            float sun = 0.55 + 0.45 * max( dot( normalize( vN ), uSun ), 0.0 );
            vec3 light = uFog * 0.95 + uSunCol * 0.80 * sun * ( 1.0 - uOvercast * 0.55 );
            vec3 col = mix( vec3( 0.32, 0.47, 0.49 ), vec3( 0.97, 1.0, 1.0 ), smoothstep( 0.25, 0.78, n + lip * 0.1 ) ) * light;
            gl_FragColor = vec4( col, clamp( al, 0.0, 1.0 ) );
            #include <fog_fragment>
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      });
      const m = new THREE.Mesh(geo, mat);
      m.renderOrder = 3;
      g.add(m);
    };
    layer(13, -1.2, 1, 1);
    layer(11, 0.1, 2, 0.8);
    layer(7, 1.0, 3, 0.55, -1);
    layer(3.2, -0.6, 4, 0.75, 10.5, FALLS.top - 1);
    layer(2.2, -0.4, 5, 0.6, -11, FALLS.top - 2);
    this.fallHeight = H;
    return g;
  }

  /** Large soft billboards drifting off the plunge pool and down the gorge. */
  #mist(q) {
    const n = q.mist, r = rng(5), a = new Float32Array(n * 4), b = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const base = i < n * 0.6, z = base ? FALLS.z + 6 + r() * 16 : FALLS.z + 20 + r() * 95;
      a.set([base ? (r() - 0.5) * 26 : riverX(z) + (r() - 0.5) * 18, base ? FALLS.pool + r() * 6 : FALLS.pool + 1 + r() * 6, z, r()], i * 4);
      b.set([base ? 9 + r() * 15 : 14 + r() * 14, base ? 0.19 : 0.10, 0.03 + r() * 0.05, r()], i * 4);
    }
    const g = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1));
    g.setAttribute('aP', new THREE.InstancedBufferAttribute(a, 4));
    g.setAttribute('aQ', new THREE.InstancedBufferAttribute(b, 4));
    g.instanceCount = n;
    const m = new THREE.ShaderMaterial({
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...skyUniforms }, fog: true, transparent: true, depthWrite: false,
      vertexShader: /* glsl */`
        attribute vec4 aP, aQ; varying vec2 vUv; varying float vA, vS; uniform float uTime;
        #include <fog_pars_vertex>
        void main() {
          float t = fract( aP.w + uTime * aQ.z ); vUv = uv - 0.5; vS = aP.w * 40.0;
          vec3 p = aP.xyz + vec3( sin( aP.w * 40.0 + uTime * 0.15 ) * 3.0, t * 20.0 * ( 0.3 + aQ.w ), t * 13.0 );
          float s = aQ.x * ( 0.55 + t ); vA = aQ.y * sin( t * 3.14159 );
          vec4 mvPosition = viewMatrix * vec4( p, 1.0 );
          float an = aP.w * 6.28 + uTime * 0.04; mvPosition.xy += mat2( cos( an ), sin( an ), - sin( an ), cos( an ) ) * position.xy * s;
          vA *= smoothstep( 7.0, 34.0, - mvPosition.z );
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */`
        varying vec2 vUv; varying float vA, vS; ${GLSL_NOISE} ${GLSL_SKY}
        #include <common>
        #include <fog_pars_fragment>
        void main() {
          float d = 1.0 - length( vUv ) * 2.0; if ( d <= 0.0 ) discard;
          float n = fbm( vUv * 3.4 + vS );
          gl_FragColor = vec4( uFog * 1.15 + uSunCol * 0.28 * ( 1.0 - uOvercast * 0.5 ), smoothstep( 0.05, 1.0, d * ( 0.15 + n * 1.5 ) ) * vA );
          #include <fog_fragment>
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.renderOrder = 6;
    return mesh;
  }

  /** Ballistic droplets thrown out of the falls and the plunge pool. */
  #spray(q) {
    const n = q.mist * 26, r = rng(9), p = new Float32Array(n * 3), v = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const splash = r() < 0.6, a = r() * Math.PI * 2, s = 2 + r() * 7;
      if (splash) {
        p.set([(r() - 0.5) * 17, FALLS.pool, FALLS.z + 6 + r() * 4], i * 3);
        v.set([Math.cos(a) * s * 0.7, 5 + r() * 9, Math.abs(Math.sin(a)) * s, r()], i * 4);
      } else {
        p.set([(r() - 0.5) * 15, FALLS.pool + 10 + r() * 60, FALLS.z + 5], i * 3);
        v.set([(r() - 0.5) * 2, -r() * 6, 1 + r() * 3, r()], i * 4);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('aV', new THREE.BufferAttribute(v, 4));
    const m = new THREE.ShaderMaterial({
      uniforms: { ...skyUniforms }, transparent: true, depthWrite: false,
      vertexShader: `attribute vec4 aV; uniform float uTime; varying float vA;
        void main() { float t = fract( aV.w + uTime * 0.55 ) * 1.9; vec3 p = position + aV.xyz * t + vec3( 0.0, -4.9 * t * t, 0.0 ); p.y = max( p.y, ${(FALLS.pool - 0.3).toFixed(1)} );
          vec4 mv = viewMatrix * vec4( p, 1.0 ); gl_Position = projectionMatrix * mv; vA = smoothstep( 1.9, 1.2, t ); gl_PointSize = clamp( 95.0 / - mv.z, 1.0, 7.0 ); }`,
      fragmentShader: `varying float vA; ${GLSL_SKY} void main() { float d = 1.0 - length( gl_PointCoord - 0.5 ) * 2.0; if ( d < 0.0 ) discard; gl_FragColor = vec4( uFog + uSunCol * 0.6, d * vA * 0.6 );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const pts = new THREE.Points(g, m);
    pts.frustumCulled = false;
    pts.renderOrder = 5;
    return pts;
  }

  update(eye) {
    // keep the dense part of the ocean grid under the camera, snapped so waves do not swim
    this.ocean.position.x = Math.round(eye.x / 4) * 4;
    this.ocean.position.z = Math.round(eye.z / 4) * 4;
    this.ocean.visible = eye.y > 25 || eye.z > 20;
  }
}
