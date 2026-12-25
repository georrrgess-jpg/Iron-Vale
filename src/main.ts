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
import './ui/css/update_title.css';
import './ui/css/sweep.css';
import './ui/css/navbar.css';
import './ui/css/map.css';
import './ui/css/mastery.css';
import './ui/css/hud2.css';
import './ui/css/sweep2.css';
import './ui/css/saving.css';
import { app } from './app/app';
import { installScrollStop } from './ui/scrollstop';
import { store } from './app/store';
import { startCloudSync, cloud } from './app/cloud_boot';
import { SINGLE } from './game/assets';
import { suspendAudio, resumeAudio, audioState } from './game/audio';
import './ui/screens/title';
import './ui/screens/home';
import './ui/screens/campaign';
import './ui/screens/heroes';
import './ui/screens/collection';
import './ui/screens/preview';
import './ui/screens/rewards';
import './ui/screens/combat';
import './ui/screens/mastery';
import './ui/screens/forge';
import './ui/screens/level';
// the block board's overrides must come after every screen module (combat.css is injected with the combat screen)
import './ui/css/board2.css';
import './ui/css/unbox.css';
// damage numbers and popups (loaded last so it wins over the older .fnum rules)
import './ui/css/damage_fx.css';
// damage help (bottom sheet + guide cards) comes last
import './ui/css/damage_help.css';
// player level moments (XP tally, LEVEL UP, rank flourish) load last
import './ui/css/levelup.css';
// persistent level surfaces (Home strip, Warden path, Settings plate) come last of all
import './ui/css/level.css';
import './ui/goals';
import './ui/css/goals.css';
// the Armory (hero stage, tabs, cards, detail sheet) loads last of all
import './ui/css/armory.css';
// the item & reward kit (one rarity language, reward chips, collect beat, reward toasts) loads last of all
import './ui/itemkit';
import './ui/css/itemkit.css';
// Feats (screen, toast, victory row) and its styles come last
import './ui/feats';
import './ui/css/feats.css';
// the Belfry (climb mode): hub, floor map, boon draft, run summary
import './ui/screens/climb';
import './ui/css/climb.css';
// the Proving Grounds (ranked league): hub, bouts, results, promotion ceremony
import './ui/screens/league';
import './ui/css/league.css';
// Frostforge combat restyle (crystal blocks, energy sweep, steel HUD) loads after every other combat stylesheet
import './ui/css/combat_frost.css';
// the rendered board set, its clear canvas and the forged timing sweep
import './ui/css/board_art.css';
import './ui/css/sweep3.css';
// the Frostforge shell layer (chamfered frames for menus, Home, rows and counters) comes after everything
import './ui/css/frostforge.css';
import './ui/css/forge.css';
import { applyTextSize, watchTokenSpend } from './ui/components';
import './ui/css/shell.css'; // Home hub, sheets, results, tab locks
import './ui/css/elements.css'; // battle HUD: element meters, ultimate, foe status chips (after the combat themes)
import './ui/css/journey.css'; // campaign road, gallery of the lands, mission briefing
import './ui/story_flow'; // story scenes, land-freed ceremony, Journal story tab
import { ensureUiArt } from './ui/uiart';
import { maybeCelebratePending } from './ui/levelup';
import { payRunes } from './ui/rune_flow';

store.init();
ensureUiArt();
const bootStep = (n: string) => { try { (window as unknown as { __ivBoot?: { step?: (n: string) => void } }).__ivBoot?.step?.(n); } catch { /* the splash never matters to the game */ } };
bootStep('code');

// Single-file build: the app starts while the parser is still reading the remaining (inert) art blocks. Swallow
// taps for the few hundred ms until the document is complete so no screen asks for art that has not been parsed yet.
if (SINGLE && document.readyState === 'loading') {
  const types = ['pointerdown', 'pointerup', 'click', 'touchstart', 'touchend', 'mousedown', 'mouseup'];
  const eat = (e: Event) => { e.stopPropagation(); e.preventDefault(); };
  types.forEach((t) => window.addEventListener(t, eat, true));
  document.addEventListener('DOMContentLoaded', () => types.forEach((t) => window.removeEventListener(t, eat, true)), { once: true });
}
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
  bootStep('fonts');
  applyTextSize(); // the player's text size, before anything is laid out
  watchTokenSpend();
  app.mount(root);
  installScrollStop();
  app.reset('title');
  startCloudSync();
  // The branded boot splash is dismissed by the title once its art is decoded. Safety net so it can never linger: if
  // something else becomes the top screen (deep link, scripted navigation) or the title stalls, fade it out anyway.
  const boot = (window as unknown as { __ivBoot?: { done?: () => void } }).__ivBoot;
  const dismiss = window.setInterval(() => { if (app.topName && app.topName !== 'title') { boot?.done?.(); clearInterval(dismiss); } }, 120);
  window.setTimeout(() => { boot?.done?.(); clearInterval(dismiss); }, 9000);
  // A level-up from an interrupted flow (the player left Victory before it played) replays on arrival at Home; a save flag per level stops repeats.
  let lastTop = '';
  window.setInterval(() => { const n = app.topName ?? ''; if (n === lastTop) return; lastTop = n; if (n === 'home') window.setTimeout(() => { if (app.topName === 'home') { payRunes(); maybeCelebratePending(app); } }, 800); }, 250);
  // Debug hooks for automated checks (no gameplay effect); set once the shell is mounted.
  (window as unknown as { __iv: unknown }).__iv = { store, app, audioState, cloud: cloud() };
});

// Backgrounding pauses combat clocks (combat screen listens) and audio.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { suspendAudio(); window.dispatchEvent(new Event('iv:background')); }
  else resumeAudio();
});
window.addEventListener('pagehide', () => window.dispatchEvent(new Event('iv:background')));


