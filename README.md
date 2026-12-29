# WILDROAM

A real-time 3D off-road driving simulator for the browser: Three.js (WebGL 2), Rapier physics, Vite and plain ES modules.
Today it has a title screen, an in-engine cinematic, one 768 m jungle valley with an 850 m trail, and a drivable 4x4. See `docs/AUDIT.md` for the open-world plan and `CHANGELOG.md` for what changed.

## Run it

```bash
npm install
npm run dev          # http://localhost:5173
npm run build        # production build in dist/
npm run preview      # serve the production build on http://localhost:4173
```

## Test on an Android phone

1. Put the phone and the computer on the same Wi-Fi.
2. Run `npm run build && npm run preview`. Vite prints a `Network:` address such as `http://192.168.1.20:4173`.
3. Open that address in Chrome on the phone, turn the phone sideways and tap **Continue Adventure**.
4. If it does not open, allow Node.js / port 4173 through the computer's firewall.

With a USB cable instead: turn on USB debugging, run `adb reverse tcp:4173 tcp:4173` and open `http://localhost:4173` on the phone.
`chrome://inspect` on the computer then shows the phone's console and performance.

The build uses relative paths, so `dist/` can be hosted in any folder. Browsers and WebViews need it served over http(s), not `file://`.

## Controls

| Action | Keyboard | Touch |
| --- | --- | --- |
| Accelerate | W / Up | GAS |
| Brake, then reverse | S / Down | BRAKE, REV |
| Steer | A D / Left Right | arrow buttons |
| Handbrake | Space | HAND BRAKE |
| Camera (chase, wide, hood, cockpit) | C | camera button |
| Headlights / return to trail / pause | L / R / Esc | top-right buttons |
| Map and destination | M | map button |
| Sound effects / music on and off | N / B | top-right buttons |

URL options: `?debug` (exposes `window.__game`).

## Architecture

| Folder | Responsibility |
| --- | --- |
| `src/Game.js` | Loading order and the scene state machine |
| `src/engine` | Renderer, adaptive resolution, device budgets, post-processing, asset loading, shared shader patches |
| `src/world` | `layout.js` (where things are), `TerrainData.js` (height and surfaces, no rendering), terrain, water, vegetation, bridge, sky, rain, particles |
| `src/physics` | Rapier world, static colliders, fixed 60 Hz step |
| `src/vehicle` | Simulation, visuals and cameras, kept separate |
| `src/scenes` | Title, intro, drive, and the eagle rig |
| `src/audio`, `src/input`, `src/ui` | WebAudio mixer and synthesis, keyboard + multi-touch, DOM |
| `tools` | Python scripts that generate the models (Blender `bpy`) and textures |

`TerrainData` is the single source of truth: the mesh, physics heightfield, tree placement, cameras and Node tests all read it.

## Tests

```bash
npm test                              # physics and terrain in Node, including an autopilot lap
npm run build && npm run test:e2e     # real clicks, keys and multi-touch in Chromium (needs Playwright)
```

## Assets

Models, foliage, water and all sounds are original to this project. Ground, rock and bark materials are photo scans from [Poly Haven](https://polyhaven.com/license) (CC0): `brown_mud_03`, `forest_leaves_02`, `forrest_ground_01`, `rock_face_03`, `bark_brown_02`.

- `suv.glb`, `eagle.glb`: `pip install bpy numpy pillow scipy`, then `python tools/blender/build_suv.py` / `build_eagle.py`
- `foliage.webp`, `water_n.webp`: `python tools/textures/build_textures.py`
- mud, litter, grass, rock, bark: `python tools/textures/build_scanned.py <cache-dir>` (run it last; the script above also writes these names)
- Sound: synthesised at start-up in `src/audio/synth.js`
- Font: Barlow Condensed (SIL Open Font License) through `@fontsource`
