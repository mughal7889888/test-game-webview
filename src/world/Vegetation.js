import * as THREE from 'three';
import { WORLD, CLEARINGS, FALLS, BRIDGE, riverX, riverLevel, riverHalfWidth } from './layout.js';
import { TREES, PLANTS, rock } from './plants.js';
import { patch, shared, GLSL_NOISE } from '../engine/shaderPatches.js';
import { rng, noise2, fbm, smoothstep } from '../core/math.js';

const CELL = 32, NC = Math.ceil(WORLD.size / CELL);
const BROAD_A = 0, BROAD_B = 1, BROAD_C = 2, BAMBOO = 3, PINE = 4, PALM = 5;

/** Instances bucketed into cells; visible cells near the camera are packed into one InstancedMesh each frame they change. */
class Scatter {
  constructor(meshes, range, capacity) {
    this.meshes = meshes; this.range = range; this.capacity = capacity;
    this.cells = new Map();
  }

  add(x, z, m) {
    const k = Math.floor((x + WORLD.half) / CELL) + Math.floor((z + WORLD.half) / CELL) * NC;
    if (!this.cells.has(k)) this.cells.set(k, []);
    this.cells.get(k).push(...m.elements);
  }

  seal() { for (const [k, v] of this.cells) this.cells.set(k, new Float32Array(v)); }

  refill(eye, dir) {
    const out = this.meshes[0].instanceMatrix.array;
    let n = 0;
    const R = Math.ceil(this.range / CELL) + 1, ci = Math.floor((eye.x + WORLD.half) / CELL), cj = Math.floor((eye.z + WORLD.half) / CELL);
    const list = [];
    for (let j = cj - R; j <= cj + R; j++) for (let i = ci - R; i <= ci + R; i++) {
      const c = i >= 0 && i < NC && j >= 0 && this.cells.get(i + j * NC);
      if (!c) continue;
      const dx = (i + 0.5) * CELL - WORLD.half - eye.x, dz = (j + 0.5) * CELL - WORLD.half - eye.z, d = Math.hypot(dx, dz);
      if (d > this.range + 23) continue;
      if (d > 48 && dx * dir.x + dz * dir.z < d * 0.25) continue;      // behind the camera
      list.push([d, c]);
    }
    list.sort((a, b) => a[0] - b[0]);
    for (const [, c] of list) {
      const m = Math.min(c.length / 16, this.capacity - n);
      out.set(m * 16 < c.length ? c.subarray(0, m * 16) : c, n * 16);
      n += m;
      if (n >= this.capacity) break;
    }
    for (const m of this.meshes) {
      m.count = n;
      m.instanceMatrix.clearUpdateRanges();
      m.instanceMatrix.addUpdateRange(0, n * 16);
      m.instanceMatrix.needsUpdate = true;
    }
  }
}

const SWAY = /* glsl */`
  float ph = dot( instanceMatrix[3].xz, vec2( 0.13, 0.17 ) );
  vec3 sw = vec3( sin( uTime * 1.3 + ph + position.y * 0.25 ), 0.35 * sin( uTime * 3.1 + ph * 3.0 + position.x * 2.0 ), cos( uTime * 1.05 + ph * 1.7 ) );
  transformed += sw * aSway * aSway * uWind * SWAY_AMP;
  float dCam = distance( instanceMatrix[3].xz, uEye.xz );
  transformed *= 1.0 - smoothstep( uRange * 0.97, uRange, dCam );`;

/** Forest, undergrowth and boulders with near geometry and far impostors. */
export class Vegetation {
  constructor(engine, data, assets) {
    this.q = engine.q; this.data = data; this.engine = engine; this.assets = assets;
    this.group = new THREE.Group();
    this.scatters = [];
    this.obstacles = [];
    this._last = { p: new THREE.Vector3(1e9, 0, 0), d: new THREE.Vector3() };
    this._dir = new THREE.Vector3();
    this.#trees();
    this.#undergrowth();
    this.#rocks();
    this.scatters.forEach((s) => s.seal());
  }

  #leafMaterial(range, amp, key) {
    const m = new THREE.MeshStandardMaterial({ map: this.assets.textures.foliage, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.52, vertexColors: true, envMapIntensity: 0.7 });
    return patch(m, `leaf-${key}`, (s) => {
      s.uniforms.uRange = { value: range };
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n#define SWAY_AMP ${amp.toFixed(3)}\nattribute float aSway; uniform float uTime, uWind, uRange; uniform vec3 uEye; varying float vTint;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n${SWAY}\nvTint = fract( sin( dot( floor( instanceMatrix[3].xz * 3.0 ), vec2( 12.98, 78.23 ) ) ) * 43758.5 );`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vTint; uniform float uRain;')
        .replace('#include <map_fragment>', `#include <map_fragment>
          diffuseColor.rgb *= mix( vec3( 1.55, 1.70, 1.25 ), vec3( 2.15, 1.95, 1.2 ), vTint * vTint ) * ( 0.85 + 0.35 * fract( vTint * 7.0 ) );`)
        // keep card normals facing outwards on both sides so crowns light as volumes
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n#ifdef DOUBLE_SIDED\nnormal *= faceDirection;\n#endif\nnonPerturbedNormal = normal;')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor -= uRain * 0.12;')
        // cheap light transmission through leaves
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          #if NUM_DIR_LIGHTS > 0
          reflectedLight.directDiffuse += diffuseColor.rgb * vec3( 1.15, 1.2, 0.45 ) * directionalLights[ 0 ].color * 0.16 * pow( max( dot( geometryViewDir, - directionalLights[ 0 ].direction ), 0.0 ), 2.0 );
          #endif`);
    });
  }

  #barkMaterial(range, amp, key, color = 0xffffff) {
    const T = this.assets.textures;
    const m = new THREE.MeshStandardMaterial({ map: T.bark, color, roughness: 0.85, vertexColors: true });
    return patch(m, `bark-${key}`, (s) => {
      s.uniforms.uRange = { value: range };
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n#define SWAY_AMP ${amp.toFixed(3)}\nattribute float aSway; uniform float uTime, uWind, uRange; uniform vec3 uEye;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n${SWAY}`);
    });
  }

  #scatter(geos, mats, range, capacity, shadow) {
    const attr = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 16), 16);
    attr.setUsage(THREE.DynamicDrawUsage);
    const meshes = geos.map((g, i) => {
      const m = new THREE.InstancedMesh(g, mats[i], 1);
      m.instanceMatrix = attr;
      m.count = 0;
      m.frustumCulled = false;
      m.castShadow = shadow;
      m.receiveShadow = true;
      this.group.add(m);
      return m;
    });
    const s = new Scatter(meshes, range, capacity);
    this.scatters.push(s);
    return s;
  }

  #blocked(x, z, pad) {
    return CLEARINGS.some(([a, b, r]) => (x - a) ** 2 + (z - b) ** 2 < (r + pad) ** 2);
  }

  #trees() {
    const R = this.q.nearTrees, leaf = this.#leafMaterial(R, 0.16, `t${R}`), bark = this.#barkMaterial(R, 0.16, `t${R}`), culm = this.#barkMaterial(R, 0.16, `t${R}`, 0xb9d56a);
    culm.map = null;
    culm.color.set(0x5f7f2a);
    culm.roughness = 0.42;
    culm.customProgramCacheKey = () => `culm-${R}`;
    this.species = TREES.map((f) => f());
    const sc = this.species.map((s, i) => this.#scatter([s.wood, s.leaf], [i === BAMBOO ? culm : bark, leaf], R, 420, true));
    const r = rng(77), D = this.data, M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3();
    const far = [], step = 5.6;
    for (let gz = -WORLD.half + 4; gz < WORLD.half - 4; gz += step) for (let gx = -WORLD.half + 4; gx < WORLD.half - 4; gx += step) {
      const x = gx + (r() - 0.5) * step * 1.1, z = gz + (r() - 0.5) * step * 1.1, a = r(), b = r(), c = r();
      const y = D.heightAt(x, z), n = D.normalAt(x, z);
      if (y < 2.6 || n.y < 0.70) continue;
      const t = D.nearestTrail(x, z), rd = Math.abs(x - riverX(z)) - riverHalfWidth(z);
      if (t && t.dist < 6.2 || rd < 5 || y - riverLevel(z) < 1.2 && rd < 14) continue;
      const wood = smoothstep(-0.5, 0.2, fbm(x * 0.012 + 70, z * 0.012, 3));
      if (a > 0.35 + 0.6 * wood) continue;
      const grove = noise2(x * 0.026 + 9, z * 0.026 + 3);
      let k = b < 0.42 ? BROAD_A : b < 0.8 ? BROAD_B : BROAD_C;
      if (grove > 0.16 && y < 60) k = BAMBOO;
      else if (y > 78 + noise2(x * 0.02, z * 0.02) * 22) k = PINE;
      else if (y < 13 && b < 0.6 || grove < -0.42 && b < 0.5) k = PALM;
      const sp = this.species[k], s = 0.78 + c * 0.5;
      if (this.#blocked(x, z, sp.width * 0.42 * s)) continue;
      M.compose(P.set(x, y - 0.15, z), Q.setFromEuler(E.set(0, r() * 6.283, 0)), S.set(s, s * (0.92 + r() * 0.16), s));
      sc[k].add(x, z, M);
      far.push([x, y - 0.15, z, s, k, r()]);
      if (t && t.dist < 15) this.obstacles.push({ kind: 'tree', x, y, z, r: sp.radius * s });
    }
    this.treeCount = far.length;
    this.#impostors(far, R);
  }

  /** Photograph each species once, then draw every distant tree as one lit billboard in a single draw call. */
  #impostors(list, R) {
    const K = this.species.length, W = 256, H = 256, r = this.engine.renderer;
    const rt = new THREE.WebGLRenderTarget(W * K, H * 2, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, type: THREE.HalfFloatType });
    const sc = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, 0, 0.1, 100);
    const shot = (normalPass, map, color) => new THREE.ShaderMaterial({
      side: THREE.DoubleSide, uniforms: { t: { value: map }, c: { value: new THREE.Color(color) } }, vertexColors: true,
      vertexShader: 'varying vec2 vU; varying vec3 vN, vC; void main() { vU = uv; vN = normal; vC = color; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
      fragmentShader: `varying vec2 vU; varying vec3 vN, vC; uniform sampler2D t; uniform vec3 c; void main() { vec4 m = ${map ? 'texture2D( t, vU )' : 'vec4( 1.0 )'}; if ( m.a < 0.35 ) discard; gl_FragColor = vec4( ${normalPass ? 'normalize( vN ) * 0.5 + 0.5' : 'm.rgb * vC * c'}, 1.0 ); }`,
    });
    const tm = r.toneMapping, clear = r.getClearColor(new THREE.Color()).clone(), ca = r.getClearAlpha(), auto = r.autoClear;
    r.toneMapping = THREE.NoToneMapping;
    r.setRenderTarget(rt);
    r.autoClear = false;
    this.species.forEach((s, i) => {
      for (let p = 0; p < 2; p++) {
        sc.clear();
        sc.add(new THREE.Mesh(s.wood, shot(p, i === BAMBOO ? null : this.assets.textures.bark, i === BAMBOO ? 0x5f7f2a : 0xffffff)), new THREE.Mesh(s.leaf, shot(p, this.assets.textures.foliage, 0xffffff)));
        Object.assign(cam, { left: -s.width / 2, right: s.width / 2, top: s.height * 1.12, bottom: 0 });
        cam.position.set(0, 0, 50);
        cam.updateProjectionMatrix();
        rt.viewport.set(i * W, p * H, W, H);
        rt.scissor.set(i * W, p * H, W, H);
        rt.scissorTest = true;
        r.setRenderTarget(rt);
        r.setClearColor(p ? 0x8080ff : 0x1a2a0c, 0);
        r.clear();
        r.render(sc, cam);
      }
    });
    r.setRenderTarget(null);
    r.toneMapping = tm; r.autoClear = auto;
    r.setClearColor(clear, ca);

    const n = list.length, a = new Float32Array(n * 4), b = new Float32Array(n * 2);
    list.forEach((t, i) => { a.set(t.slice(0, 4), i * 4); b.set([t[4], t[5]], i * 2); });
    const g = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0));
    g.setAttribute('aT', new THREE.InstancedBufferAttribute(a, 4));
    g.setAttribute('aK', new THREE.InstancedBufferAttribute(b, 2));
    g.instanceCount = n;
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.75, alphaTest: 0.4, envMapIntensity: 0.6 });
    patch(mat, 'impostor', (s) => {
      s.uniforms.tImp = { value: rt.texture };
      s.uniforms.uRange = { value: R };
      s.uniforms.uDim = { value: this.species.map((q) => new THREE.Vector2(q.width, q.height * 1.12)) };
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
          attribute vec4 aT; attribute vec2 aK; uniform float uRange, uTime; uniform vec2 uDim[ ${K} ]; uniform vec3 uEye; varying vec3 vI; varying vec2 vR;`)
        .replace('#include <begin_vertex>', `
          vec3 toE = uEye - aT.xyz; vec2 f = normalize( toE.xz + 1e-4 ); vec2 dim = uDim[ int( aK.x + 0.5 ) ] * aT.w;
          float tilt = clamp( toE.y / max( length( toE ), 1.0 ), 0.0, 0.75 );
          float keep = smoothstep( uRange * 0.90, uRange * 0.97, length( toE.xz ) );
          float side = aK.y > 0.5 ? 1.0 : -1.0;
          vec3 up = normalize( vec3( - f.x * tilt, 1.0, - f.y * tilt ) );
          vec3 transformed = aT.xyz + ( vec3( f.y, 0.0, - f.x ) * position.x * dim.x + up * position.y * dim.y ) * keep;
          transformed.xz += vec2( sin( uTime * 1.2 + aT.x ), cos( uTime + aT.z ) ) * position.y * 0.12;
          vI = vec3( ( aK.x + 0.5 + ( uv.x - 0.5 ) * side * 0.985 ) / ${K.toFixed(1)}, uv.y * 0.985 + 0.007, aK.y ); vR = f * vec2( 1.0 ); vR *= 1.0;`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tImp; varying vec3 vI; varying vec2 vR;')
        .replace('#include <map_fragment>', `
          vec4 im = texture2D( tImp, vec2( vI.x, vI.y * 0.5 ) ); diffuseColor.a = im.a;
          diffuseColor.rgb = im.rgb / max( im.a, 0.25 ) * mix( vec3( 1.55, 1.70, 1.25 ), vec3( 2.1, 1.9, 1.2 ), vI.z * vI.z ) * ( 0.8 + 0.35 * fract( vI.z * 7.0 ) ) * ( 0.45 + 0.7 * vI.y );`)
        .replace('#include <normal_fragment_maps>', `
          vec3 iN = texture2D( tImp, vec2( vI.x, 0.5 + vI.y * 0.5 ) ).xyz * 2.0 - 1.0;
          iN = normalize( vec3( iN.x * vR.y + max( iN.z, 0.25 ) * vR.x, iN.y + 0.35, - iN.x * vR.x + max( iN.z, 0.25 ) * vR.y ) );
          normal = normalize( ( viewMatrix * vec4( iN, 0.0 ) ).xyz );`);
    });
    this.impostors = new THREE.Mesh(g, mat);
    this.impostors.frustumCulled = false;
    this.group.add(this.impostors);
  }

  #undergrowth() {
    const R = this.q.nearPlants, leaf = this.#leafMaterial(R, 0.10, `p${R}`), stem = this.#barkMaterial(R, 0.10, `p${R}`);
    stem.map = null; stem.color.set(0x3c5a1c); stem.customProgramCacheKey = () => `stem-${R}`;
    const kinds = PLANTS.map((f) => f());
    const cap = [1500, 800, 3600, 900];
    const sc = kinds.map((k, i) => this.#scatter(k.wood ? [k.leaf, k.wood] : [k.leaf], [leaf, stem], R, cap[i], false));
    const r = rng(5), D = this.data, M = new THREE.Matrix4(), Q = new THREE.Quaternion(), T = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), U = new THREE.Vector3(0, 1, 0), Nn = new THREE.Vector3();
    const add = (x, z, dens) => {
      const y = D.heightAt(x, z), n = D.normalAt(x, z);
      if (n.y < 0.66 || y < 2.2 || y < D.waterAt(x, z) + 0.25) return;
      const t = D.nearestTrail(x, z), d = t ? t.dist : 20;
      if (d < 3.6) return;
      const f = noise2(x * 0.07, z * 0.07), v = r();
      if (r() > dens) return;
      let k = 2;
      if (d > 4.6) k = v < 0.30 + f * 0.25 ? 0 : v < 0.44 - f * 0.2 ? 1 : v < 0.60 ? 3 : 2;
      const s = (0.7 + r() * 0.75) * (d < 5.5 ? 0.75 : 1);
      if (k === 1 && this.#blocked(x, z, -5)) k = 0;
      Q.setFromUnitVectors(U, Nn.set(n.x, n.y, n.z).lerp(U, 0.45).normalize()).multiply(T.setFromAxisAngle(U, r() * 6.283));
      sc[k].add(x, z, M.compose(P.set(x, y, z), Q, S.setScalar(s)));
    };
    // dense band following the trail
    for (const p of D.trail) for (let k = 0; k < 46; k++) {
      const side = r() < 0.5 ? -1 : 1, d = 3.6 + 26 * r() ** 1.5, j = (r() - 0.5) * 1.5;
      add(p.x - p.tz * d * side + p.tx * j, p.z + p.tx * d * side + p.tz * j, this.q.plantDensity);
    }
  }

  #rocks() {
    const T = this.assets.textures, R = 150, D = this.data, r = rng(31);
    const m = new THREE.MeshStandardMaterial({ roughness: 0.7 });
    patch(m, 'rock', (s) => {
      s.uniforms.tR = { value: T.rock }; s.uniforms.tRN = { value: T.rockN };
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRP, vRN;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRP = ( instanceMatrix * vec4( position, 1.0 ) ).xyz; vRN = normalize( mat3( instanceMatrix ) * normal );');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vRP, vRN; uniform sampler2D tR, tRN; uniform float uRain; float gRr; vec3 gRn; ${GLSL_NOISE}`)
        .replace('#include <map_fragment>', /* glsl */`{
          vec3 N = normalize( vRN ), w = pow( abs( N ), vec3( 4.0 ) ); w /= w.x + w.y + w.z; float s = 0.30;
          vec3 a = texture2D( tR, vRP.zy * s ).rgb * w.x + texture2D( tR, vRP.xz * s ).rgb * w.y + texture2D( tR, vRP.xy * s ).rgb * w.z;
          vec3 n1 = texture2D( tRN, vRP.zy * s ).rgb, n2 = texture2D( tRN, vRP.xz * s ).rgb, n3 = texture2D( tRN, vRP.xy * s ).rgb;
          gRn = N + ( vec3( 0.0, n1.g * 2.0 - 1.0, n1.r * 2.0 - 1.0 ) * w.x + vec3( n2.r * 2.0 - 1.0, 0.0, n2.g * 2.0 - 1.0 ) * w.y + vec3( n3.rg * 2.0 - 1.0, 0.0 ) * w.z ) * 0.9;
          float nz = fbm( vRP.xz * 1.3 + vRP.y );
          float moss = smoothstep( 0.45, 0.85, N.y + ( nz - 0.5 ) * 1.4 );
          a = mix( a * ( 0.7 + 0.5 * nz ), vec3( 0.065, 0.105, 0.025 ) * ( 0.5 + nz ), moss * 0.85 );
          float wet = 0.25 + uRain * 0.6;
          diffuseColor.rgb = a * ( 1.0 - 0.38 * wet ); gRr = mix( n1.b * w.x + n2.b * w.y + n3.b * w.z, 0.34, wet * ( 1.0 - moss * 0.7 ) );
        }`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRr;')
        .replace('#include <normal_fragment_maps>', 'normal = normalize( ( viewMatrix * vec4( normalize( gRn ), 0.0 ) ).xyz );');
    });
    const sc = [11, 12, 13].map((s) => this.#scatter([rock(s, this.q.detail ? 6 : 4)], [m], R, 360, true));
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3();
    const put = (x, z, s, solid = false, sink = 0.35, y = D.heightAt(x, z), tall = 1) => {
      sc[Math.floor(r() * 3)].add(x, z, M.compose(P.set(x, y + s * (0.35 - sink), z), Q.setFromEuler(E.set((r() - 0.5) * 0.5, r() * 6.283, (r() - 0.5) * 0.5)), S.set(s, s * tall * (0.8 + r() * 0.4), s)));
      if (solid) this.obstacles.push({ kind: 'rock', x, y: y + s * (0.25 - sink), z, r: s * 0.85 });
    };
    // river bed and banks
    for (let i = 0; i < 520; i++) {
      const z = -165 + r() * 370, side = r() < 0.5 ? -1 : 1, x = riverX(z) + side * (riverHalfWidth(z) * (0.35 + r() * 0.95));
      if (Math.abs(z - 131) < 13) continue;
      put(x, z, 0.4 + r() ** 3 * 2.6);
    }
    // plunge pool boulders and shattered blocks at the foot and lip of the falls
    for (let i = 0; i < 70; i++) {
      const a = r() * Math.PI, d = 15 + r() * 9;
      put(FALLS.x + Math.cos(a) * d * (r() < 0.5 ? -1 : 1), FALLS.z + 10 + Math.sin(a) * d * 0.9, 1 + r() ** 2 * 3.6);
    }
    for (const s of [-1, 1]) for (let i = 0; i < 22; i++) { const u = r(); put(FALLS.x + s * (9 + r() * 13), FALLS.z - 3.6 + (1 - u) * 5.5, 3.2 + r() * 4.2, false, 0.35, FALLS.pool + u * 74, 1.7); }
    for (const s of [-1, 1]) for (let i = 0; i < 5; i++) put(FALLS.x + s * (6.8 + r() * 3), FALLS.z - 1 - r() * 6, 1.4 + r() * 1.6, false, 0.3, FALLS.top - 0.4);
    put(2.4, FALLS.z - 1.5, 1.3, false, 0.3, FALLS.top - 0.6);
    // trailside
    for (const p of D.trail) if (r() < 0.42 && !p.ford && !(Math.abs(p.z - BRIDGE.z) < 9 && p.x > -24 && p.x < 46)) {
      const side = r() < 0.5 ? -1 : 1, big = r() < 0.25, s = big ? 0.8 + r() * 1.5 : 0.18 + r() * 0.4, d = 4.6 + s * 1.2 + r() * 5;
      put(p.x - p.tz * d * side, p.z + p.tx * d * side, s, big);
    }
    for (let i = 0; i < 260; i++) {
      const x = (r() - 0.5) * 640, z = -170 + r() * 370, t = D.nearestTrail(x, z);
      if ((t && t.dist < 8) || D.heightAt(x, z) < 1) continue;
      put(x, z, 0.6 + r() ** 2 * 3);
    }
  }

  update(camera, force = false) {
    shared.uEye.value.copy(camera.position);
    const d = camera.getWorldDirection(this._dir), L = this._last;
    if (!force && L.p.distanceToSquared(camera.position) < 9 && L.d.dot(d) > 0.985) return;
    L.p.copy(camera.position); L.d.copy(d);
    const h = Math.hypot(d.x, d.z) || 1, dir = { x: d.x / h, z: d.z / h };
    for (const s of this.scatters) s.refill(camera.position, dir);
  }
}
