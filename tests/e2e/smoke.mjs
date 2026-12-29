/**
 * End-to-end check in a real browser: real clicks, key presses and touches against the production build.
 * Usage: npm run build && npm run test:e2e            (all parts in parallel)
 *        node tests/e2e/smoke.mjs desktop|world|intro|mobile
 * CI machines have no GPU, so game time is advanced through the ?debug hook instead of waiting for frames.
 */
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { preview } from 'vite';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const OUT = new URL('./output/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const results = [];
const check = (part, name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} [${part}] ${name} ${info}`); };

async function open(browser, url, opts) {
  const ctx = await browser.newContext(opts), page = await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(`${url}?debug`);
  await page.waitForFunction(() => document.body.dataset.screen === 'error' || window.__game?.engine.running, null, { timeout: 90000 });      // the title shows a moment before the loop starts
  await page.evaluate(() => {
    document.head.insertAdjacentHTML('beforeend', '<style>*{transition:none!important}</style>');
    __game.engine.stop();
    __game.engine.scale = 0.5; __game.engine.resize();      // software rendering: keep screenshots quick
    window.adv = (s) => { for (let i = 0; i < s * 30; i++) __game.update(1 / 30); };
    window.shot = () => { __game.world.vegetation.update(__game.engine.camera, true); __game.engine.tick(0); };
  });
  const state = () => page.evaluate(() => { const g = __game, p = g.sim.body.translation(); return { screen: document.body.dataset.screen, scene: g.sceneName, v: g.sim.speed, steer: g.sim.steer, gear: g.sim.gear, cam: g.vcam.current.id, x: p.x, z: p.z, lights: g.view.headlightsOn, sfx: g.audio.sfx?.gain.value, music: g.audio.music?.bus.gain.value,  audio: g.audio.ctx?.state, paused: g.paused, hud: document.querySelector('#speed').textContent }; });
  const adv = (s) => page.evaluate((t) => adv(t), s);
  const shot = async (n) => { await page.evaluate(() => shot()); await page.screenshot({ path: `${OUT}${n}.png` }); };
  return { page, errors, state, adv, shot };
}

const parts = {
  async desktop(browser, url) {
    const { page, errors, state, adv, shot } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    const T = (n, ok, i) => check('desktop', n, ok, i);
    let s = await state();
    T('title screen after loading', s.screen === 'title');
    await page.click('[data-tap=continue]');
    s = await state();
    T('Continue starts the intro', s.scene === 'intro' && s.screen === 'intro');
    await page.waitForTimeout(400);
    T('audio unlocked by the click', (await state()).audio === 'running', (await state()).audio);
    await page.click('[data-tap=skip]');
    s = await state();
    T('Skip Intro starts gameplay', s.scene === 'drive');
    const hold = async (key, t) => { await page.keyboard.down(key); await adv(t); const r = await state(); await page.keyboard.up(key); return r; };
    s = await hold('KeyW', 2); T('W accelerates', s.v > 4, `${s.v.toFixed(1)} m/s`);
    T('HUD shows speed', Math.abs(+s.hud - s.v * 3.6) < 2, `${s.hud} km/h`);
    s = await hold('KeyA', 0.4); T('A steers left', s.steer > 0.05);
    await adv(0.4);
    s = await hold('ArrowRight', 0.4); T('Right arrow steers right', s.steer < -0.05);
    await page.keyboard.press('KeyR'); await adv(0.7);
    const v0 = (await hold('KeyW', 1.5)).v;
    s = await hold('Space', 1.2); T('Space is the handbrake', s.v < v0 * 0.6, `${v0.toFixed(1)} -> ${s.v.toFixed(1)}`);
    s = await hold('KeyS', 3.5); T('S brakes, then reverses', s.v < -1.5 && s.gear === 'R', `${s.v.toFixed(1)} m/s`);
    await adv(1.5);
    s = await hold('ArrowUp', 2); T('Up arrow accelerates', s.v > 2, `${s.v.toFixed(1)} m/s`);
    const seen = [];
    for (let i = 0; i < 4; i++) { await page.keyboard.press('KeyC'); await adv(0.2); seen.push((await state()).cam); if (i < 3) await shot(`desktop-camera-${seen.at(-1)}`); }
    T('C cycles all cameras', new Set(seen).size === 4, seen.join(' '));
    const l = (await state()).lights; await page.keyboard.press('KeyL');
    T('L toggles headlights', (await state()).lights !== l);
    await page.keyboard.press('Escape'); s = await state();
    const x = s.x; await adv(0.5);
    T('Esc pauses the simulation', s.screen === 'pause' && (await state()).x === x);
    await page.click('[data-tap=resume]'); T('Resume', (await state()).screen === 'drive');
    await page.keyboard.press('KeyR'); await adv(1); T('R returns to the trail', await page.evaluate(() => { const p = __game.sim.body.translation(); return __game.world.data.nearestTrail(p.x, p.z).dist < 2; }));
    await page.setViewportSize({ width: 900, height: 900 });
    await page.waitForTimeout(200);
    T('canvas follows window resize', await page.evaluate(() => { const c = document.querySelector('canvas'); return Math.abs(c.width - c.height) < 2 && Math.abs(__game.engine.camera.aspect - 1) < 0.01; }));
    await page.keyboard.press('Escape'); await page.click('[data-tap=restart]');
    s = await state(); T('Restart goes back to the trailhead', Math.hypot(s.x + 52, s.z + 110) < 4);
    await page.keyboard.press('Escape'); await page.click('[data-tap=quit]'); T('Quit returns to title', (await state()).screen === 'title');
    T('no console errors', errors.length === 0, errors.join(' | ').slice(0, 300));
  },

  async world(browser, url) {
    const { page, errors, state, adv, shot } = await open(browser, url, { viewport: { width: 1280, height: 720 } });
    const T = (n, ok, i) => check('world', n, ok, i);
    await page.click('[data-tap=continue]'); await page.waitForTimeout(400); await page.click('[data-tap=skip]'); await adv(0.3);
    for (const [key, field, label] of [['KeyN', 'sfx', 'N mutes sound effects'], ['KeyB', 'music', 'B mutes music']]) {
      const a = (await state())[field]; await page.keyboard.press(key); await page.waitForTimeout(1300);
      const b = (await state())[field]; await page.keyboard.press(key); await page.waitForTimeout(1300);
      const c2 = (await state())[field]; T(`${label}, again restores`, a > 0.1 && b < 0.02 && c2 > 0.1, `${a.toFixed(2)} -> ${b.toFixed(2)} -> ${c2.toFixed(2)}`);
    }
    await page.keyboard.press('KeyM'); T('M opens the map and pauses', (await state()).screen === 'map' && (await state()).paused);
    await page.mouse.click(640, 200); const target = await page.evaluate(() => __game.map.target);
    T('clicking the map sets a destination', !!target); await shot('desktop-map');
    await page.click('[data-tap=zoomin]'); T('map zoom', await page.evaluate(() => __game.map.scale > 1.5));
    await page.keyboard.press('Escape'); await adv(0.1);
    T('navigation arrow shows the distance', await page.evaluate(() => { const g = __game, p = g.sim.body.translation(), t = g.map.target; return !document.querySelector('.nav').hidden && Math.abs(parseInt(document.querySelector('#nav-dist').textContent) - Math.hypot(t.x - p.x, t.z - p.z)) < 3; }));
    const arrived = await page.evaluate(() => { const g = __game, p = g.sim.body.translation(); g.map.setTarget({ x: p.x + 3, z: p.z }); adv(0.1); return g.map.target === null; });
    T('destination clears on arrival', arrived);
    const hit = await page.evaluate(() => {
      const g = __game, b = g.sim.body, near = (o) => Math.hypot(o.x - b.translation().x, o.z - b.translation().z);
      const t = g.world.vegetation.trees.filter((o) => o.r > 0.3 && g.world.data.normalAt(o.x, o.z).y > 0.95 && g.world.data.heightAt(o.x, o.z) > 5).sort((a, c) => near(a) - near(c))[0];
      let sounds = 0, bent = 0; const f = g.audio.impact.bind(g.audio); g.audio.impact = (k, i) => { if (k === 'tree') sounds++; f(k, i); };
      g.sim.place(t.x - 7, t.z, 1, 0); adv(0.5); b.setLinvel({ x: 14, y: 0, z: 0 }, true);
      let min = 1e9, shake = 0; for (let i = 0; i < 45; i++) { g.update(1 / 30); min = Math.min(min, near(t)); shake = Math.max(shake, g.vcam.shake); }
      g.audio.impact = f; return { sounds, min, shake, r: t.r };
    });
    T('TEST 1 in the real game: a tree at 50 km/h stops the car, with sound and camera jolt', hit.min > hit.r + 0.6 && hit.sounds > 0 && hit.shake > 0.3, JSON.stringify(hit)); await shot('desktop-tree-crash');
    const splash = await page.evaluate(() => { const g = __game, i = g.world.data.trail.findIndex((p) => p.ford), P = g.world.particles; g.sim.resetToTrail(i + 2); adv(0.6); let n = 0; const e = P.emit.bind(P); P.emit = (k, ...a) => { if (k === 'water') n++; e(k, ...a); }; const t = g.world.data.trail[i + 2]; g.sim.body.setLinvel({ x: t.tx * 9, y: 0, z: t.tz * 9 }, true); const vol = []; g.audio.loops.splash.g.gain.setTargetAtTime = (v) => vol.push(v); adv(1); delete g.audio.loops.splash.g.gain.setTargetAtTime; P.emit = e; return { n, vol: Math.max(...vol) }; });
    T('TEST 5: river splash particles and splash sound', splash.n > 10 && splash.vol > 0.1, JSON.stringify(splash)); await shot('desktop-river');
    T('no console errors', errors.length === 0, errors.join(' | ').slice(0, 300));
  },

  async intro(browser, url) {
    const { page, errors, state, adv, shot } = await open(browser, url, { viewport: { width: 960, height: 540 } });
    const T = (n, ok, i) => check('intro', n, ok, i);
    await page.click('[data-tap=continue]');
    const jump = await page.evaluate(() => {
      // step the whole sequence and look for camera cuts, burial and the scripted events
      const g = __game, c = g.engine.camera, last = c.position.clone(), r = { max: 0, at: 0, buried: 0 };
      g.update(1 / 30); last.copy(c.position);
      while (g.sceneName === 'intro' && g.scene.t < 36.9) {
        g.update(1 / 30);
        const d = c.position.distanceTo(last); if (d > r.max) { r.max = d; r.at = g.scene.t; } last.copy(c.position);
        if (c.position.y < g.world.data.heightAt(c.position.x, c.position.z) + 0.3) r.buried++;
        if (Math.abs(g.scene.t - 30) < 0.02) r.lightsBefore = g.view.head;
        if (Math.abs(g.scene.t - 32) < 0.02) r.lightsAfter = g.view.head;
        if (Math.abs(g.scene.t - 35) < 0.02) r.engine = g.sim.engineOn;
      }
      r.end = c.position.toArray();
      return r;
    });
    T('one continuous camera move, no cuts', jump.max < 3.2, `max step ${jump.max.toFixed(2)} m at ${jump.at.toFixed(1)} s`);
    T('camera never enters the ground', jump.buried === 0, `${jump.buried} frames`);
    T('headlights come on, engine starts', jump.lightsBefore < 0.05 && jump.lightsAfter > 0.8 && jump.engine);
    await adv(0.4);
    const s = await state();
    const gap = await page.evaluate((e) => Math.hypot(...__game.engine.camera.position.toArray().map((v, i) => v - e[i])), jump.end);
    T('hands over to gameplay by itself', s.scene === 'drive' && gap < 0.8, `camera gap ${gap.toFixed(2)} m`);
    await shot('intro-end');
    T('no console errors', errors.length === 0, errors.join(' | ').slice(0, 300));
  },

  async mobile(browser, url) {
    const { page, errors, state, adv, shot } = await open(browser, url, { ...devices['Pixel 7 landscape'] });
    const T = (n, ok, i) => check('mobile', n, ok, i);
    await page.tap('[data-tap=continue]'); await page.tap('[data-tap=skip]');
    await shot('mobile-landscape');
    const small = await page.evaluate(() => [...document.querySelectorAll('.pad button, .tools button')].filter((b) => { const r = b.getBoundingClientRect(); return r.width < 44 || r.height < 44 || r.left < 0 || r.right > innerWidth || r.bottom > innerHeight; }).length);
    T('all touch controls visible and at least 44 px', small === 0, `${small} bad`);
    const cdp = await page.context().newCDPSession(page);
    const mid = (n) => page.evaluate((q) => { const r = document.querySelector(`[data-hold=${q}]`).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, n);
    const press = async (names, t) => {               // genuine multi-touch
      const pts = await Promise.all(names.map(mid));
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pts.map((p, id) => ({ ...p, id })) });
      await adv(t); const r = await state();
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      return r;
    };
    let s = await press(['throttle'], 2); T('gas pedal', s.v > 4, `${s.v.toFixed(1)} m/s`);
    s = await press(['throttle', 'left'], 0.4); T('gas + steer left together', s.steer > 0.05 && s.v > 4);
    s = await press(['right'], 0.6); T('steer right', s.steer < -0.05);
    // each pedal is checked from a known spot on the trail
    const fresh = async () => { await page.tap('[data-tap=reset]'); await adv(0.7); await press(['throttle'], 1.2); return (await state()).v; };
    let v = await fresh(); s = await press(['handbrake'], 0.8); T('handbrake', s.v < v * 0.75, `${v.toFixed(1)} -> ${s.v.toFixed(1)}`);
    v = await fresh();
    s = await press(['brake'], 2); T('brake stops without reversing', Math.abs(s.v) < 0.8, `${v.toFixed(1)} -> ${s.v.toFixed(1)}`);
    s = await press(['reverse'], 2); T('reverse', s.v < -1.5, `${s.v.toFixed(1)} m/s`);
    await adv(0.2); T('controls release', await page.evaluate(() => Object.values(__game.sim.input).every((k) => k === 0)));
    // the old bug: a tap made while a pedal is held was ignored. touchEnd lists the finger being lifted.
    const gas = await mid('throttle'), at = (n) => page.evaluate((q) => { const r = document.querySelector(`.tools [data-tap=${q}]`).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, n);
    const second = async (n) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...gas, id: 0 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...gas, id: 0 }, { ...(await at(n)), id: 1 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ ...(await at(n)), id: 1 }] });
      await adv(0.1); const r = { ...(await state()), gas: await page.evaluate(() => __game.sim.input.throttle) };
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); return r;
    };
    const c0 = s.cam; s = await second('camera'); T('camera button works while GAS is held', s.cam !== c0 && s.gas === 1, `${c0} -> ${s.cam}`);
    const l0 = s.lights; s = await second('lights'); T('headlight button works while GAS is held', s.lights !== l0 && s.gas === 1);
    for (const n of ['sound', 'music']) { const q = () => page.getAttribute(`.tools [data-tap=${n}]`, 'aria-pressed'), a = await q(); await page.tap(`.tools [data-tap=${n}]`); const b = await q(); await page.tap(`.tools [data-tap=${n}]`); T(`${n} button toggles`, a === 'true' && b === 'false' && (await q()) === 'true'); }
    await page.tap('.tools [data-tap=map]'); await page.touchscreen.tap(430, 120); T('map button and tap to set destination', (await state()).screen === 'map' && await page.evaluate(() => !!__game.map.target)); await shot('mobile-map');
    await page.tap('.map-bar [data-tap=map]'); T('close map', (await state()).screen === 'drive');
    const real = await page.evaluate(() => { const g = __game, n0 = g.physics.steps; for (let i = 0; i < 8; i++) g.update(1 / 8); return (g.physics.steps - n0) / 60; });
    T('no slow motion at 8 fps', real > 0.95, `${real.toFixed(2)} s simulated per second`);
    s = await state(); const c = s.cam; await page.tap('[data-tap=camera]'); T('camera button', (await state()).cam !== c);
    await page.tap('[data-tap=pause]'); await shot('mobile-pause'); T('pause button', (await state()).paused);
    await page.tap('[data-tap=resume]');
    await page.evaluate(() => document.fullscreenElement && document.exitFullscreen()); await page.waitForTimeout(300);
    await page.setViewportSize({ width: 412, height: 839 }); await page.waitForTimeout(200); await adv(1); await shot('mobile-portrait');
    const overlap = await page.evaluate(() => { const R = [...document.querySelectorAll('.pad button, .tools button')].map((b) => b.getBoundingClientRect()); let n = 0; R.forEach((a, i) => R.slice(i + 1).forEach((b) => { if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) n++; })); return n + R.filter((r) => r.right > innerWidth || r.left < 0).length; });
    T('portrait layout has no overlaps', overlap === 0, `${overlap}`);
    T('no console errors', errors.length === 0, errors.join(' | ').slice(0, 300));
  },
};

const server = await preview({ preview: { port: 4190, strictPort: false }, logLevel: 'silent' });
const url = server.resolvedUrls.local[0];
const launch = () => chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const want = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(parts);
// one browser per part: pages sharing a browser throttle each other's animation frames
await Promise.all(want.map(async (n) => {
  const browser = await launch();
  try { await parts[n](browser, url); } catch (e) { check(n, 'completed', false, e.message); }
  await browser.close();
}));
await server.close();
console.log(`${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
