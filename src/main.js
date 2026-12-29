import '@fontsource/barlow-condensed/500.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import './ui/styles.css';
import { UI } from './ui/UI.js';
import { AudioEngine } from './audio/AudioEngine.js';
import { Input } from './input/Input.js';
import { resolveQuality } from './engine/Quality.js';

const ui = new UI();
document.querySelector('#reload').addEventListener('click', () => location.reload());
// After loading, a stray error (a browser extension, a host page) must not end a running game;
// failures inside the game loop are reported by the engine itself.
const fatal = (err) => { if (document.body.dataset.screen === 'loading') ui.error(err); else console.error(err); };
addEventListener('unhandledrejection', (e) => fatal(e.reason));
addEventListener('error', (e) => { if (e.error) fatal(e.error); });

async function boot() {
  if (!document.createElement('canvas').getContext('webgl2')) throw new Error('This game needs WebGL 2. Update your browser or turn on hardware acceleration.');
  const { Game } = await import('./Game.js');         // keeps the first paint light
  const game = new Game({ canvas: document.querySelector('#view'), ui, audio: new AudioEngine(), input: new Input(), quality: resolveQuality() });
  if (new URLSearchParams(location.search).has('debug')) window.__game = game;
  await game.load();
}

boot().catch((e) => ui.error(e));
