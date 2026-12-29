import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const url = (p) => `${import.meta.env.BASE_URL}assets/${p}`;

/** Loads every external file and reports real byte-free progress (files completed / total). */
export class Assets {
  constructor(quality) {
    this.q = quality;
    this.models = {};
    this.textures = {};
  }

  async load(onProgress) {
    const tex = new THREE.TextureLoader(), gltf = new GLTFLoader();
    const jobs = [];
    let done = 0;
    const job = (name, p) => jobs.push(p.then((v) => { onProgress(++done / jobs.length); return v; }, () => {
      throw new Error(`Could not load ${name}. Check your connection and try again.`);
    }));
    for (const m of ['suv', 'eagle']) job(`${m} model`, gltf.loadAsync(url(`models/${m}.glb`)).then((g) => { this.models[m] = g.scene; }));
    const T = (key, file, srgb) => job(`${file} texture`, tex.loadAsync(url(`textures/${file}.webp`)).then((t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.anisotropy = this.q.aniso;
      this.textures[key] = t;
    }));
    T('bark', 'bark_a', true); T('barkN', 'bark_n', false);
    T('rock', 'rock_a', true); T('rockN', 'rock_n', false);
    T('water', 'water_n', false); T('foliage', 'foliage', true);
    const layers = ['mud', 'litter', 'grass', 'rock'];
    job('ground textures', this.#array(layers.map((l) => `${l}_a`), true).then((t) => { this.textures.groundA = t; }));
    job('ground normals', this.#array(layers.map((l) => `${l}_n`), false).then((t) => { this.textures.groundN = t; }));
    await Promise.all(jobs);
    const f = this.textures.foliage;
    f.wrapS = f.wrapT = THREE.ClampToEdgeWrapping;
    return this;
  }

  async #array(files, srgb) {
    const s = this.q.texture, data = new Uint8Array(s * s * 4 * files.length);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = s;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const imgs = await Promise.all(files.map((f) => new THREE.ImageLoader().loadAsync(url(`textures/${f}.webp`))));
    imgs.forEach((img, i) => {
      ctx.drawImage(img, 0, 0, s, s);
      data.set(ctx.getImageData(0, 0, s, s).data, i * s * s * 4);
    });
    const t = new THREE.DataArrayTexture(data, s, s, files.length);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = this.q.aniso;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.needsUpdate = true;
    return t;
  }
}
