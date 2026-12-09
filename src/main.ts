import '@fontsource/cinzel/latin-700.css';
import '@fontsource/cinzel/latin-900.css';
import '@fontsource/barlow-semi-condensed/latin-600.css';
import '@fontsource/barlow-semi-condensed/latin-700.css';
import '@fontsource/barlow-semi-condensed/latin-800.css';
import './ui/styles.css';
import './ui/screens.css';
import './ui/css/ui.css';
import { app } from './app/app';
import { store } from './app/store';
import { suspendAudio, resumeAudio } from './game/audio';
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
app.mount(root);
app.reset('title');

// Backgrounding pauses combat clocks (combat screen listens) and audio.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { suspendAudio(); window.dispatchEvent(new Event('iv:background')); }
  else resumeAudio();
});
window.addEventListener('pagehide', () => window.dispatchEvent(new Event('iv:background')));

// Debug hooks for automated checks (no gameplay effect).
(window as unknown as { __iv: unknown }).__iv = { store, app };
