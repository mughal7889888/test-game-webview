# WILDROAM: audit and upgrade report

Audit of the first version (commit `360b854`) and the plan that follows from it. Numbers were measured in this project unless a source is linked.

## 1. Why the graphics looked poor
- Ground, rock and bark textures were synthesised with noise functions, not scanned. They lacked real detail.
- Phones ran a "Low" tier with no bloom, colour grade, light shafts or multisampling, so most players never saw the intended look.
- No ambient occlusion: car, trunks and rocks did not sit in the scene.
- Open river water carried a bright net-like foam pattern.

## 2. Why collisions did not work
- Only 345 of 6,316 trees and 56 of 682 large rocks had colliders. The placement code added them only within 15 m of the trail, and only for one kind of trailside rock.
- Rocks that did collide were plain spheres that did not match the visible shape.
- A bank of terrain up to 1.8 m high stuck through the west end of the bridge deck and could stop the car.

## 3. Why the driving felt unrealistic
- Rapier's vehicle controller did not limit drive or brake force by grip while driving straight, so mud stopped the car as well as wood did.
- Base grip was far too high, there was no rolling resistance, and power was a constant instead of an engine and gearbox.
- No anti-roll bars, no impact feedback.
- Below 12 fps the simulation ran in slow motion (1.33 s simulated in 2 s at 8 fps).

## 4. Why buttons seemed broken
- Tap buttons listened for `click`. Browsers send no click for a second finger, so camera, lights, reset and pause did nothing while a pedal was held. Reproduced in the old build.
- There were no music, sound or map buttons.

## 5. Rendering improvements
Done in phase 1: scanned CC0 materials, one visual standard on all devices, ambient occlusion, plants that bend around the car, calmer water.
Still needed: scanned or higher-quality vehicle and tree models, screen-space reflections, day/night cycle, KTX2 texture compression.

## 6. Architecture changes
- Done: placement data is separate from rendering and shared with physics and tests; colliders stream around the car; quality is one standard with internal budgets.
- Next: the world is one fixed 768 m tile. A connected world needs terrain, vegetation, colliders and assets split into chunks that load and unload, plus a floating origin for long distances.

## Engine decision: stay on Three.js, WebGL 2 and Rapier
None of the faults above came from the engine.
- **WebGPU:** reports of [slower CPU and first-frame times than WebGLRenderer on scenes with many meshes](https://discourse.threejs.org/t/webgpurenderer-2x-slower-cpu-and-5-10x-slower-first-frame-than-webglrenderer-on-many-mesh-scenes-r183-same-on-both-backends/91904) and [uneven phone results](https://forum.babylonjs.com/t/webgpu-on-mobile-is-it-ready/63694). It would also mean rewriting every custom shader ([manual](https://threejs.org/manual/en/webgpurenderer)). Revisit later.
- **Babylon.js + Havok:** Havok's web build is [not supported outside Babylon.js](https://forum.babylonjs.com/t/about-havok-feature/40253?page=2), and its raycast vehicle is [community JavaScript](https://forum.babylonjs.com/t/havok-raycastvehicle/40314). No gain that justifies a rewrite.
- **Rapier:** its [vehicle controller](https://rapier.rs/javascript3d/classes/DynamicRayCastVehicleController.html) is kept, with tyre limits, gearbox and resistance added on top.
- **Textures:** [KTX2/Basis stays compressed in GPU memory](https://github.com/KhronosGroup/3D-Formats-Guidelines/blob/main/KTXArtistGuide.md); planned with chunk streaming.
- **Scale:** other browser driving projects report [precision, jitter, memory growth and cleanup](https://discourse.threejs.org/t/open-world-racing-setup-with-three-js-and-cannon-js/90085) as the main limits, which is why streaming comes before new regions.

This was web and documentation research; the engines were not benchmarked against each other here.

## Test status after phase 1
| Test | Result |
|---|---|
| 1 Tree collision | Pass at 30, 70 and 140 km/h |
| 2 Rock collision | Pass at 30 and 70 km/h |
| 3 Bridge | Pass, after fixing the terrain bank |
| 4 Mud handling | Pass: 40 to 0 km/h takes 8.8 m in mud, 6.3 m on wood |
| 5 Water | Pass: drag, spray and splash sound. Sound level is checked, not judged by ear |
| 6 Jungle to village to city | Not possible yet: regions are not built |
| 7 Wildlife reactions | Not possible yet: no wildlife |
| 8 Mobile controls | Pass in an emulated Pixel 7 with real multi-touch events |
| 9 Desktop controls | Pass |
| 10 Music, sound, camera | Pass |
| 11 Mobile performance | **Not measured**: needs a real phone. About 1.1 million triangles per frame on phones, including shadows |
| 12 Long distance and chunk loading | Partly: collider streaming passes; world chunks are not built |

## Phases
1. **Done:** collisions, vehicle physics, controls, map, audio switches, one visual standard, scanned materials.
2. Chunk-streamed world, highway, countryside and first village.
3. Mountain region, tunnels, snow, day/night and changing weather.
4. City, traffic, street lights, a performance car for 300 km/h roads.
5. Wildlife with animated models, behaviours and spatial sound.
6. International regions, borders, checkpoints; final optimisation on real phones.
