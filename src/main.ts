import '@fontsource/cinzel/latin-700.css';
import '@fontsource/cinzel/latin-900.css';
import '@fontsource/barlow-semi-condensed/latin-600.css';
import '@fontsource/barlow-semi-condensed/latin-700.css';
import '@fontsource/barlow-semi-condensed/latin-800.css';
import './ui/styles.css';
import './ui/screens.css';
import './ui/css/ui.css';
import './ui/css/rarity.css';
import './ui/css/update_combat.css';
import './ui/css/update_menus.css';
import './ui/css/update_flow.css';
import { app } from './app/app';
import { installScrollStop } from './ui/scrollstop';
import { store } from './app/store';
import { suspendAudio, resumeAudio, audioState } from './game/audio';
import './ui/screens/title';
import './ui/screens/home';
import './ui/screens/campaign';
import './ui/screens/heroes';
import './ui/screens/collection';
import './ui/screens/preview';
import './ui/screens/rewards';
import './ui/screens/combat';

store.init();
const root = document.getElementById('app')!;

/**
 * Predictable font loading: wait (up to 1.5 s) for the four UI faces before the first screen is laid out,
 * so text and hit targets are measured in their final font. A slower network falls back to the
 * metric-matched local faces declared in styles.css, so a late swap cannot shift controls either.
 */
function fontsReady(ms = 1500): Promise<void> {
  const f = document.fonts;
  if (!f?.load) return Promise.resolve();
  const faces = ['600 16px "Barlow Semi Condensed"', '800 16px "Barlow Semi Condensed"', '700 16px Cinzel', '900 16px Cinzel'];
  return Promise.race([
    Promise.all(faces.map((x) => f.load(x).catch(() => []))).then(() => undefined),
    new Promise<void>((r) => setTimeout(r, ms)),
  ]);
}

void fontsReady().then(() => {
  app.mount(root);
  installScrollStop();
  app.reset('title');
  // Debug hooks for automated checks (no gameplay effect); set once the shell is mounted.
  (window as unknown as { __iv: unknown }).__iv = { store, app, audioState };
});

// Backgrounding pauses combat clocks (combat screen listens) and audio.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { suspendAudio(); window.dispatchEvent(new Event('iv:background')); }
  else resumeAudio();
});
window.addEventListener('pagehide', () => window.dispatchEvent(new Event('iv:background')));


