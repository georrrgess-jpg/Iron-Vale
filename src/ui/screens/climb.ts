/**
 * The Belfry (climb mode) screens.
 *  - 'climb'     hub: start a run (hero, weapon, Toll), the weekly run with its countdown, records, how it works.
 *  - 'climbrun'  the run itself, by stage: floor map (fork choice), boon draft, rest, end summary.
 * Fights run on the normal combat screen (`combat` with { climb: true }), which saves into the run and routes back
 * here (see climbFight() below). All rules live in src/core/run.ts; this file only renders and calls them.
 */
import { runeToast } from '../rune_flow';
import { noticeDue, noticeTold } from '../announce';
import { h, svg, anim, wait, toast } from '../dom';
import { register, app, openModal, closeModal } from '../../app/app';
import { store } from '../../app/store';
import { img } from '../../game/assets';
import { sfx, buzz, playMusic, climbSfx } from '../../game/audio';
import { ICONS } from '../icons';
import { uiArt, type UiArt } from '../uiart';
import { shownWeaponPower } from '../../core/runes';
import { button, iconBtn, itemArt, tokenPill, countUp, confetti, rewardBurst } from '../components';
import { bodyThumb } from './preview';
import { celebrateXp } from '../levelup';
import { rewardChip, chestArt } from '../itemkit';
import { getHero, getWeapon } from '../../core/content/items';
import {
  BOONS, CLIMB_NAME, FAMILIES, FLOORS, TOLL_NAMES, TOLL_RULES, abandonRun, activeRun, actOf, boonCount, chooseNode, claimRunRewards, climbOf,
  climbUnlocked, encounterFor, familyCounts, boonCostPreview, nodeDanger, familyDef, floorOptions, getBoon, incomeLeft, isoWeek, maxHpOf, pickBoon, restChoice, restHeal,
  startRun, tollUnlocked, weeklyBest, weeklyOmen, fightSetup, fightTitle, finishFight, saveFight,
  type BoonDef, type ClimbRun, type NodeKind, type RunSummary,
} from '../../core/run';
import type { CombatMods } from '../../core/mods';
import { CLIMB_FLOORS_PER_ACT, CLIMB_REWARD } from '../../core/balance';
import { BOON_ICON, NODE_ICON, TOLL_ICON } from './climb_art';
import type { CombatState, EncounterDef, HeroId, SaveState } from '../../core/types';

const NODE_LABEL: Record<NodeKind, string> = { fight: 'Fight', elite: 'Elite', boss: 'Boss', rest: 'Rest', treasure: 'Treasure' };
const NODE_HINT: Record<NodeKind, string> = {
  fight: 'A foe. Win to draft a boon.',
  elite: 'A tougher foe. Better boons.',
  boss: 'The act boss. Heals 25% and rare boons.',
  rest: 'Heal, or train for a boon.',
  treasure: 'A free rare or epic boon.',
};
const RARITY_LABEL = { common: 'Common', rare: 'Rare', epic: 'Epic' } as const;
const ROMAN = ['', 'I', 'II', 'III'];
const reduced = () => store.reduced;

/** Hub selections survive leaving the hub (module scope, this session only). */
const pickState: { hero: HeroId | null; weapon: string | null; toll: number } = { hero: null, weapon: null, toll: 0 };

// ---------------------------------------------------------------- shared bits

export function boonGlyph(id: string, size = 28): HTMLElement {
  const b = getBoon(id);
  const el = svg(BOON_ICON[b?.icon ?? 'flask'] ?? BOON_ICON.flask, 'bf-glyph');
  el.style.width = `${size}px`; el.style.height = `${size}px`;
  return el;
}

/** Glyph sized by the medal's --m (so CSS can resize medals in trays). */
function medalGlyph(id: string): HTMLElement { const g = boonGlyph(id); g.style.removeProperty('width'); g.style.removeProperty('height'); return g; }

/** A boon medallion: rarity ring, family tint, glyph; optional stack count. */
export function boonMedal(id: string, size = 44, count = 0): HTMLElement {
  const b = getBoon(id)!;
  const el = h('span', { class: `bf-medal r-${b.rarity} f-${b.family}`, 'aria-hidden': 'true' },
    medalGlyph(id), count > 1 ? h('b', { class: 'num bf-stack' }, `×${count}`) : null);
  el.style.setProperty('--m', `${size}px`);
  return el;
}

function hpBar(hp: number, max: number, cls = ''): HTMLElement {
  const pct = Math.max(0, Math.min(100, (hp / Math.max(1, max)) * 100));
  return h('div', { class: `bf-hp ${cls}`, role: 'meter', 'aria-label': `HP ${hp} of ${max}`, 'aria-valuemin': '0', 'aria-valuemax': String(max), 'aria-valuenow': String(hp) },
    h('i', { class: pct < 30 ? 'low' : '', style: { width: `${pct}%` } }), h('b', { class: 'num' }, `${hp} / ${max}`));
}

/** Unique boons of a run with stack counts, in pick order. */
function boonStacks(run: Pick<ClimbRun, 'boons'>): Array<{ id: string; n: number }> {
  const out: Array<{ id: string; n: number }> = [];
  for (const id of run.boons) { const e = out.find((x) => x.id === id); if (e) e.n++; else out.push({ id, n: 1 }); }
  return out;
}

const fmtCountdown = (ms: number): string => {
  const m = Math.max(0, Math.floor(ms / 60000));
  const d = Math.floor(m / 1440), hh = Math.floor((m % 1440) / 60), mm = m % 60;
  return d > 0 ? `${d}d ${hh}h` : hh > 0 ? `${hh}h ${mm}m` : `${mm}m`;
};

function pageHead(title: string, onBack: () => void, right?: HTMLElement | null): HTMLElement {
  return h('div', { class: 'bf-head page-head' },
    h('div', { class: 'ph-slot ph-l' }, iconBtn('back', 'Back', onBack, 'sm')),
    h('div', { class: 'ribbon-wrap' }, h('h1', { class: 'ribbon' }, title)),
    h('div', { class: 'ph-slot ph-r' }, right ?? null));
}

/** The boon list sheet (tap the tray): every boon held with its full text and the family set bonuses. */
export function openBoonSheet(run: Pick<ClimbRun, 'boons'>): void {
  const counts = familyCounts(run);
  const stacks = boonStacks(run);
  const sets = FAMILIES.map((f) => h('div', { class: `bf-set f-${f.id}` },
    h('b', null, f.name, h('small', { class: 'num' }, ` ${counts[f.id]}`)),
    ...f.sets.map((s) => h('span', { class: counts[f.id] >= s.at ? 'on' : '' }, h('i', { class: 'num' }, String(s.at)), s.text))));
  const list = stacks.length
    ? h('div', { class: 'bf-sheet-list' }, ...stacks.map(({ id, n }) => { const b = getBoon(id)!; return h('div', { class: `bf-sheet-row r-${b.rarity}` }, boonMedal(id, 40, n), h('span', null, h('b', null, b.name), h('small', null, b.detail))); }))
    : h('p', { class: 'bf-empty' }, 'No boons yet. Win a fight to draft one.');
  openModal(h('div', { class: 'panel bf-sheet' },
    h('div', { class: 'bf-sheet-top' }, h('div', { class: 'ribbon-wrap' }, h('h2', { class: 'ribbon small' }, 'Boons')), iconBtn('close', 'Close', () => closeModal(), 'sm')),
    h('div', { class: 'bf-sheet-body scroll-y' }, list, h('h3', { class: 'bf-sub' }, 'Set bonuses'), h('div', { class: 'bf-sets' }, ...sets))));
}

/** In-fight boon tray: tiny medallions only (no text over the fighters); tap opens the boon sheet. */
export function climbTray(run: ClimbRun): HTMLElement {
  const stacks = boonStacks(run);
  const shown = stacks.slice(0, 4);
  const more = stacks.length - shown.length;
  const n = run.boons.length;
  const tray = h('button', { class: 'bf-tray', type: 'button', 'aria-label': `${n} ${n === 1 ? 'boon' : 'boons'}. Show boons` },
    ...shown.map(({ id, n: k }) => boonMedal(id, 34, k)), more > 0 ? h('b', { class: 'num bf-more' }, `+${more}`) : null,
    h('span', { class: 'bf-tray-lbl' }, h('b', null, `${n} ${n === 1 ? 'boon' : 'boons'}`), h('small', null, 'Tap for details')));
  if (!stacks.length) tray.hidden = true;
  tray.addEventListener('click', (e) => { e.stopPropagation(); sfx('tap'); openBoonSheet(run); });
  return tray;
}

// ---------------------------------------------------------------- combat hooks (small, called by combat.ts)

export interface ClimbFight {
  run: ClimbRun;
  loadout: { hero: HeroId; weapon: string; skin: string };
  encounter: EncounterDef;
  state: CombatState;
  mods: CombatMods;
  title: string;
  chapter: number;
  /** grades already committed in an open timing prompt (restored like activeEncounter.pendingTiming) */
  timing: unknown;
}

/** The active run's current fight, or null when the run is not in a fight. */
export function climbFight(save: SaveState): ClimbFight | null {
  const run = activeRun(save);
  if (!run || run.stage !== 'fight' || !run.combat) return null;
  const { encounter, mods } = fightSetup(run);
  return {
    run, loadout: { hero: run.hero, weapon: run.weapon, skin: run.skin }, encounter, state: run.combat, mods,
    title: fightTitle(run), chapter: climbChapter(run), timing: run.timing ?? null,
  };
}

/** Save the live fight into the run (after every committed action). */
export function climbSave(state: CombatState, timing: unknown): void {
  store.set(saveFight(store.save, state, timing));
}

/** The fight is over (victory or defeat): move the run on and show the draft / end. */
export function climbFinish(state: CombatState): void {
  const r = finishFight(store.save, state);
  if (!r.error) store.set(r.save);
  app.replace('climbrun');
}

/** Compact in-fight tray for the combat top bar (44 px slot): the latest boon and the count; tap = boon list. */
export function climbFightTray(run: ClimbRun, canOpen: () => boolean): HTMLElement {
  if (!run.boons.length) return h('span', { style: { width: '44px' } });
  const last = run.boons[run.boons.length - 1];
  const b = h('button', { class: 'bf-ftray', type: 'button', 'aria-label': `${run.boons.length} Belfry ${run.boons.length === 1 ? 'boon' : 'boons'}. Show boons` },
    boonMedal(last, 30), h('b', { class: 'num' }, String(run.boons.length)));
  b.addEventListener('click', (e) => { e.stopPropagation(); if (!canOpen()) return; sfx('tap'); openBoonSheet(run); });
  return b;
}

/** Chapter of a roster enemy id ('c3_...'), for the battle backdrop. */
export function climbChapter(run: ClimbRun): number {
  const enc = encounterFor(run, run.floor, run.path[run.floor] ?? 'fight');
  const m = /^c(\d+)_/.exec(enc.enemy.id);
  return m ? Math.max(1, Math.min(10, Number(m[1]))) : 8;
}

// ---------------------------------------------------------------- hub

register('climb', () => {
  const el = h('div', { class: 'bf-screen bf-hub' });
  const head = pageHead(CLIMB_NAME, () => app.back(), tokenPill());
  const body = h('div', { class: 'bf-body scroll-y' });
  el.append(h('div', { class: 'bf-backdrop', style: { backgroundImage: `url(${img('bg_map_c8')})` } }), head, body);
  let tick = 0;
  let countdownEl: HTMLElement | null = null;

  const render = () => {
    const s = store.save;
    const run = activeRun(s);
    const kids: Node[] = [];
    kids.push(h('section', { class: 'bf-intro' },
      h('i', { class: uiArt('belfry', 'bf-intro-art'), 'aria-hidden': 'true' }),
      h('p', null, `Climb the storm tower: ${FLOORS} floors, 3 bosses. Draft a boon after every win. One life.`)));

    if (run) kids.push(runCard(run));
    else kids.push(startCard());
    kids.push(weeklyCard(!!run));
    kids.push(recordsCard());
    kids.push(howCard());
    const left = incomeLeft(s, Date.now());
    kids.push(h('p', { class: 'bf-fine' }, `Run rewards today: up to ${left.tokens} more tokens and ${left.xp} XP. Act chests left this week: ${left.chests}.`));
    const at = [...body.querySelectorAll('.bf-pick-row')].map((x) => x.scrollLeft);
    body.replaceChildren(...kids);
    // keep each row where the player left it, with the chosen hero and weapon in view
    body.querySelectorAll<HTMLElement>('.bf-pick-row').forEach((row, i) => {
      const on = row.querySelector<HTMLElement>('.on'), from = at[i] ?? 0;
      if (!on) return;
      const x = on.offsetLeft - row.offsetLeft;
      row.scrollLeft = x >= from && x + on.offsetWidth <= from + row.clientWidth ? from : x - row.clientWidth / 2 + on.offsetWidth / 2;
    });
  };

  const runCard = (run: ClimbRun): HTMLElement => {
    const max = maxHpOf(run);
    const w = getWeapon(run.weapon);
    const stage = run.stage === 'fight' ? 'Fight in progress' : run.stage === 'draft' ? 'Boon to draft' : run.stage === 'rest' ? 'Resting' : run.stage === 'end' ? 'Run over' : 'On the map';
    const card = h('section', { class: 'panel bf-card bf-run' },
      h('div', { class: 'bf-run-top' },
        h('img', { class: 'bf-run-hero', src: img(bodyThumb(run.hero, run.skin)), alt: '' }),
        h('div', { class: 'bf-run-txt' },
          h('small', null, run.weekly ? 'Weekly run in progress' : `Run in progress • Toll ${run.toll} ${TOLL_NAMES[run.toll]}`),
          h('h2', { class: 'display' }, `Floor ${Math.min(FLOORS, run.floor + 1)} of ${FLOORS}`),
          h('span', null, `${getHero(run.hero)?.name ?? ''} • ${w?.name ?? ''} • ${stage}`))),
      hpBar(run.hp, max),
      run.boons.length ? climbTray(run) : null,
      h('div', { class: 'bf-actions' },
        button(run.stage === 'end' ? 'See results' : 'Continue', 'gold big wide glow', () => { climbSfx('climbStep'); app.push('climbrun'); }),
        h('button', { class: 'link-btn bf-abandon', type: 'button', onclick: () => confirmAbandon(render) }, 'Abandon run')));
    return card;
  };

  const startCard = (): HTMLElement => {
    const s = store.save;
    const heroes = s.unlockedHeroes.filter((x) => !!getHero(x));
    if (!pickState.hero || !heroes.includes(pickState.hero)) pickState.hero = heroes.includes(s.loadout.hero) ? s.loadout.hero : heroes[0];
    // strongest first: one row to swipe, so Climb stays on the first screen however many weapons are owned
    const owned = s.ownedWeapons.filter((x) => !!getWeapon(x)).sort((a, b) => shownWeaponPower(s, b) - shownWeaponPower(s, a));
    if (!pickState.weapon || !owned.includes(pickState.weapon)) {
      const pref = pickState.hero === s.loadout.hero ? s.loadout.weapon : s.heroLoadouts[pickState.hero]?.weapon;
      pickState.weapon = pref && owned.includes(pref) ? pref : owned[0];
    }
    const maxToll = tollUnlocked(s);
    pickState.toll = Math.min(pickState.toll, maxToll);

    const heroRow = h('div', { class: 'bf-pick-row scroll-x', role: 'radiogroup', 'aria-label': 'Hero' }, ...heroes.map((id) => {
      const skin = id === s.loadout.hero ? s.loadout.skin : s.heroLoadouts[id]?.skin ?? '';
      const best = climbOf(s).best?.[id];
      const on = id === pickState.hero;
      const b = h('button', { class: 'bf-hero-chip' + (on ? ' on' : ''), type: 'button', role: 'radio', 'aria-checked': String(on), 'aria-label': `${getHero(id)?.name}${best ? `, best ${best}` : ''}` },
        h('img', { src: img(bodyThumb(id, skin || `${id}_default`)), alt: '' }), h('span', null, getHero(id)?.name ?? id));
      b.addEventListener('click', () => { sfx('tick'); pickState.hero = id; pickState.weapon = null; render(); });
      return b;
    }));
    const weaponRow = h('div', { class: 'bf-pick-row bf-wpn-row scroll-x', role: 'radiogroup', 'aria-label': 'Weapon' }, ...owned.map((id) => {
      const w = getWeapon(id)!;
      const on = id === pickState.weapon;
      const b = h('button', { class: `bf-wpn-chip r-${w.rarity}` + (on ? ' on' : ''), type: 'button', role: 'radio', 'aria-checked': String(on), 'aria-label': `${w.name}, power ${shownWeaponPower(s, id)}` },
        itemArt(id, 46), h('span', null, w.name), h('small', { class: 'num' }, `PWR ${shownWeaponPower(s, id)}`));
      b.addEventListener('click', () => { sfx('tick'); pickState.weapon = id; render(); });
      return b;
    }));
    const tolls = h('div', { class: 'bf-tolls', role: 'radiogroup', 'aria-label': 'Toll (difficulty)' }, ...TOLL_NAMES.map((name, t) => {
      const open = t <= maxToll;
      const on = t === pickState.toll;
      const b = h('button', { class: 'bf-toll' + (on ? ' on' : '') + (open ? '' : ' locked'), type: 'button', role: 'radio', 'aria-checked': String(on), 'aria-label': `Toll ${t}, ${name}${open ? '' : ', locked'}`, disabled: !open },
        open ? h('b', { class: 'num' }, String(t)) : svg(ICONS.lock, 'ico'), h('small', { class: 'bf-toll-name' }, name));
      b.addEventListener('click', () => { climbSfx('climbToll', { n: t }); buzz(8); pickState.toll = t; render(); });
      return b;
    }));
    const rule = h('p', { class: 'bf-toll-rule' }, h('b', null, `Toll ${pickState.toll} • ${TOLL_NAMES[pickState.toll]}`), ' ',
      pickState.toll === 0 ? TOLL_RULES[0] : TOLL_RULES.slice(1, pickState.toll + 1).join(' '),
      pickState.toll > 0 ? h('em', { class: 'num' }, ` Score ×${(1 + 0.25 * pickState.toll).toFixed(2)}`) : null);
    const next = maxToll < TOLL_NAMES.length - 1 ? h('p', { class: 'bf-fine' }, `Clear a run at Toll ${maxToll} to unlock Toll ${maxToll + 1}.`) : null;
    return h('section', { class: 'panel bf-card bf-start' },
      h('h3', { class: 'bf-sub' }, 'Hero'), heroRow,
      h('h3', { class: 'bf-sub' }, 'Weapon'), weaponRow,
      h('h3', { class: 'bf-sub' }, 'Toll'), tolls, rule, next,
      button('Climb', 'gold big wide glow bf-go', () => begin(false), 'swords'));
  };

  const begin = (weekly: boolean) => {
    const s = store.save;
    const r = startRun(s, { hero: pickState.hero!, weapon: pickState.weapon!, toll: pickState.toll, weekly, nowMs: Date.now(), seed: (Date.now() ^ Math.floor(performance.now() * 1000)) >>> 0 });
    if (r.error) { toast(r.error === 'run_active' ? 'Finish or abandon your current run first' : 'Pick a hero and weapon you own'); return; }
    store.set(r.save);
    climbSfx('climbStep'); buzz(20);
    app.push('climbrun', { fresh: true });
  };

  const weeklyCard = (busy: boolean): HTMLElement => {
    const now = Date.now();
    const wk = isoWeek(now);
    const best = weeklyBest(store.save, now);
    const omen = getBoon(weeklyOmen(wk.key))!;
    countdownEl = h('b', { class: 'num' }, fmtCountdown(wk.endsAt - now));
    return h('section', { class: 'panel bf-card bf-weekly' },
      h('div', { class: 'bf-wk-top' },
        h('i', { class: uiArt('today', 'bf-wk-art'), 'aria-hidden': 'true' }),
        h('div', null, h('small', null, `Weekly climb • ${wk.key.replace('-W', ' week ')}`), h('h2', { class: 'display' }, 'Same tower for everyone')),
        h('span', { class: 'bf-wk-time', 'aria-label': 'Time left this week' }, svg(ICONS.hourglass, 'ico'), countdownEl)),
      h('div', { class: 'bf-wk-row' },
        h('div', { class: 'bf-wk-omen' }, boonMedal(omen.id, 40), h('span', null, h('small', null, 'Everyone starts with'), h('b', null, omen.name), h('em', null, omen.text))),
        h('div', { class: 'bf-wk-best' }, h('small', null, 'Your best'), h('b', { class: 'num' }, best.best ? best.best.toLocaleString('en-US') : '–'), h('em', { class: 'num' }, best.runs ? `${best.runs} run${best.runs > 1 ? 's' : ''}` : 'No runs yet'))),
      button(busy ? 'Finish your run first' : 'Climb the weekly', busy ? 'plum wide' : 'plum wide bf-wk-go', () => { if (!busy) begin(true); }));
  };

  const recordsCard = (): HTMLElement => {
    const c = climbOf(store.save);
    const heroes = store.save.unlockedHeroes.filter((x) => !!getHero(x));
    // only heroes with a run on record: a wall of dashes says nothing
    const cells = heroes.filter((id) => c.best?.[id]).map((id) => h('div', { class: 'bf-rec' }, h('span', null, getHero(id)?.name ?? id), h('b', { class: 'num' }, c.best![id]!.toLocaleString('en-US'))));
    return h('section', { class: 'panel bf-card bf-records' },
      h('h3', { class: 'bf-sub' }, 'Personal bests'),
      cells.length ? h('div', { class: 'bf-rec-grid' }, ...cells) : h('p', { class: 'bf-toll-rule' }, 'Finish a climb and your best score with each hero lands here.'),
      h('div', { class: 'bf-rec-line num' },
        h('span', null, 'Highest floor ', h('b', null, `${c.bestFloor ?? 0}/${FLOORS}`)),
        h('span', null, 'Runs ', h('b', null, String(c.runs ?? 0))),
        h('span', null, 'Clears ', h('b', null, String(c.wins ?? 0)))));
  };

  const howCard = (): HTMLElement => h('section', { class: 'bf-how' },
    howTile('nav_armory', 'Climb', `${FLOORS} floors in 3 acts. Pick your path at each fork. HP carries over; rests heal.`),
    howTile('gift', 'Draft', 'After every win take 1 of 3 boons. Three of one family add a set bonus.'),
    howTile('belfry', 'Toll', 'Clear a run to raise the Toll: harder foes, higher score and rewards.'));

  return {
    el,
    onShow: () => {
      playMusic('home');
      render();
      window.clearInterval(tick);
      tick = window.setInterval(() => { if (countdownEl) countdownEl.textContent = fmtCountdown(isoWeek(Date.now()).endsAt - Date.now()); }, 30000);
    },
    onHide: () => window.clearInterval(tick),
  };
});

/** What waits on a floor, as the same renders the rest of the game uses; the campfire stays drawn. */
function nodeArt(k: keyof typeof NODE_ICON): HTMLElement {
  if (k === 'treasure') return chestArt('victory', 40);
  if (k === 'rest') return svg(NODE_ICON.rest, 'ico');
  return h('i', { class: uiArt(k === 'boss' ? 'belfry' : k === 'elite' ? 'challenge' : 'nav_armory'), 'aria-hidden': 'true' });
}

function howTile(icon: UiArt, title: string, text: string): HTMLElement {
  return h('div', { class: 'bf-how-tile' }, h('i', { class: uiArt(icon), 'aria-hidden': 'true' }), h('b', null, title), h('p', null, text));
}

function confirmAbandon(after: () => void): void {
  const run = activeRun(store.save);
  if (!run) return;
  openModal(h('div', { class: 'panel bf-confirm' },
    h('div', { class: 'ribbon-wrap' }, h('h2', { class: 'ribbon small' }, 'Abandon run?')),
    h('p', null, `The run ends on floor ${run.floor + 1}. Floors already cleared still count for score and rewards.`),
    h('div', { class: 'bf-actions two' },
      button('Keep climbing', 'plum wide', () => closeModal()),
      button('Abandon', 'gold wide', () => {
        closeModal();
        const r = abandonRun(store.save);
        if (!r.error) { store.set(r.save); climbSfx('climbFall'); }
        after();
        if (app.topName === 'climbrun') app.replace('climbrun');
      }))));
}

// ---------------------------------------------------------------- run screen

register('climbrun', (params) => {
  const el = h('div', { class: 'bf-screen bf-runscreen' });
  const backdrop = h('div', { class: 'bf-backdrop dim', style: { backgroundImage: `url(${img('bg_map_c8')})` } });
  const headSlot = h('div', { class: 'bf-headslot' });
  const body = h('div', { class: 'bf-body' });
  el.append(backdrop, headSlot, body);
  let busy = false;
  let lastStage = '';
  /** a set bonus completed by the last pick, shown once in the map's status card */
  let setNote: string | null = null;

  const leave = () => { if (app.stack.length > 1) app.back(); else app.reset('climb'); };

  const render = () => {
    const run = activeRun(store.save);
    if (!run) {
      // the run was paid and cleared: show the last summary, else go to the hub
      const last = climbOf(store.save).last;
      if (last && params?.ended) { renderEnd(last, false); return; }
      leave();
      return;
    }
    if (run.stage === 'end') { finish(); return; }
    const max = maxHpOf(run);
    // the hub's top-right pill shows tokens; inside a run it is the hero's HP, so it says so (critic P1-32)
    const right = h('span', { class: 'bf-hp-pill', role: 'img', 'aria-label': `Run HP ${run.hp} of ${max}` }, svg(ICONS.heart, 'ico'),
      h('span', { class: 'bf-hp-pill-txt' }, h('small', null, 'Run HP'), h('b', { class: 'num' }, `${run.hp}/${max}`)));
    headSlot.replaceChildren(pageHead(run.stage === 'draft' ? 'Boon' : run.stage === 'rest' ? 'Rest' : `Floor ${run.floor + 1}`, leave, right));
    if (run.stage === 'draft') renderDraft(run);
    else if (run.stage === 'rest') renderRest(run);
    else renderMap(run);
    lastStage = run.stage;
  };

  // ---------------- map
  const renderMap = (run: ClimbRun) => {
    const max = maxHpOf(run);
    const status = h('div', { class: 'bf-status panel thin' },
      h('div', { class: 'bf-status-top' },
        h('img', { class: 'bf-run-hero sm', src: img(bodyThumb(run.hero, run.skin)), alt: '' }),
        h('div', { class: 'bf-status-txt' },
          h('small', null, run.weekly ? 'Weekly climb' : `Toll ${run.toll} ${TOLL_NAMES[run.toll]}`),
          hpBar(run.hp, max))),
      run.boons.length ? climbTray(run) : h('p', { class: 'bf-fine left' }, 'Win a fight to draft your first boon.'),
      setNote ? h('p', { class: 'bf-set-note', role: 'status' }, svg(ICONS.check, 'ico'), h('span', null, setNote)) : null);
    setNote = null;

    const list = h('div', { class: 'bf-map scroll-y' });
    const rows: HTMLElement[] = [];
    let current: HTMLElement | null = null;
    for (let f = FLOORS - 1; f >= 0; f--) {
      const opts = floorOptions(run.seed, f);
      const state = f < run.floor ? 'done' : f === run.floor ? 'now' : 'later';
      const chosen = run.path[f];
      const nodes = opts.map((k) => {
        const picked = state === 'done' && chosen === k;
        const skipped = state === 'done' && chosen !== k;
        const live = state === 'now' && (run.stage === 'map' || (run.stage === 'fight' && chosen === k));
        const cls = `bf-node k-${k}` + (picked ? ' picked' : '') + (skipped ? ' skipped' : '') + (live ? ' live' : '') + (state === 'later' ? ' later' : '');
        // expected danger on elite and boss nodes still ahead (critic P1-16): the hardest hit and a rough HP cost at your current HP
        const dg = state !== 'done' && (k === 'elite' || k === 'boss') ? nodeDanger(run, f, k) : null;
        const dgText = dg ? `${dg.level === 'deadly' ? 'Deadly' : dg.level === 'high' ? 'Risky' : 'Fair'} • hits ${dg.maxHit}` : '';
        const b = h('button', { class: cls, type: 'button', disabled: !live, 'aria-label': `Floor ${f + 1}: ${NODE_LABEL[k]}${picked ? ', cleared' : ''}${live ? `. ${NODE_HINT[k]}` : ''}${dg ? `. Danger ${dgText}, about ${dg.estLoss} HP lost` : ''}` },
          h('span', { class: 'bf-node-disc' }, nodeArt(k), picked ? h('i', { class: 'bf-check' }, svg(ICONS.check, 'ico')) : null),
          h('span', { class: 'bf-node-lbl' }, NODE_LABEL[k]),
          dg ? h('span', { class: `bf-danger d-${dg.level}`, 'aria-hidden': 'true' }, dgText) : null);
        if (live) b.addEventListener('click', () => onNode(k, b));
        return b;
      });
      const row = h('div', { class: `bf-floor ${state}` + (opts.length > 1 ? ' fork' : '') },
        h('span', { class: 'bf-floor-no num' }, String(f + 1)),
        h('div', { class: 'bf-floor-nodes' }, ...nodes));
      if (state === 'now') current = row;
      rows.push(row);
      if (f % CLIMB_FLOORS_PER_ACT === 0) rows.push(h('div', { class: 'bf-act' + (actOf(f) === actOf(run.floor) ? ' cur' : '') }, h('span', null, `Act ${ROMAN[actOf(f)]}`)));
    }
    list.append(...rows);
    const hint = run.stage === 'fight'
      ? button('Resume fight', 'gold big wide glow', () => { app.replace('combat', { climb: true }); }, 'swords')
      : h('p', { class: 'bf-pick-hint' }, floorOptions(run.seed, run.floor).length > 1 ? 'Choose your path' : `Tap ${NODE_LABEL[floorOptions(run.seed, run.floor)[0]]} to go on`);
    body.replaceChildren(status, list, h('div', { class: 'bf-foot' }, hint));
    requestAnimationFrame(() => {
      if (current) list.scrollTop = Math.max(0, current.offsetTop - list.clientHeight * 0.55);
      if (!reduced() && current && lastStage !== 'map') void anim(current, [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,.8,.25,1)' });
    });
  };

  const onNode = async (k: NodeKind, btn: HTMLElement) => {
    if (busy) return;
    const run = activeRun(store.save);
    if (!run) return;
    if (run.stage === 'fight') { app.replace('combat', { climb: true }); return; }
    busy = true;
    const r = chooseNode(store.save, k);
    if (r.error) { busy = false; toast('That path is not open'); return; }
    store.set(r.save);
    climbSfx('climbStep'); buzz(15);
    if (!reduced()) await anim(btn, [{ transform: 'scale(1)' }, { transform: 'scale(1.18)' }, { transform: 'scale(1)' }], { duration: 260, easing: 'ease-out' });
    busy = false;
    if (k === 'fight' || k === 'elite' || k === 'boss') { app.replace('combat', { climb: true }); return; }
    render();
  };

  // ---------------- draft
  const renderDraft = (run: ClimbRun) => {
    const offer = run.offer!;
    const counts = familyCounts(run);
    let selected: string | null = null;
    const title = offer.source === 'treasure' ? 'Treasure' : offer.source === 'boss' ? 'Boss spoils' : offer.source === 'elite' ? 'Elite spoils' : offer.source === 'train' ? 'Training' : 'Victory';
    const takeBtn = button('Pick a boon', 'gold big wide bf-take', () => { if (selected) void take(selected); });
    takeBtn.disabled = true;
    const cards = offer.ids.map((id, i) => {
      const b = getBoon(id)!;
      const card = draftCard(b, counts, boonCount(run, id), run);
      card.addEventListener('click', () => {
        if (busy) return;
        selected = id;
        climbSfx('climbHover'); buzz(8);
        cards.forEach((c) => { const on = c === card; c.classList.toggle('sel', on); c.setAttribute('aria-pressed', String(on)); });
        takeBtn.disabled = false;
        (takeBtn.querySelector('span') as HTMLElement).textContent = `Take ${b.name}`;
      });
      card.style.setProperty('--i', String(i));
      return card;
    });
    const skip = h('button', { class: 'link-btn bf-skip', type: 'button', onclick: () => { if (!busy) void take(null); } }, 'Skip this boon');
    body.replaceChildren(
      h('div', { class: 'bf-draft-head' }, h('small', null, title), h('h2', { class: 'display' }, 'Choose one'), h('p', null, 'Boons last for this run.')),
      h('div', { class: 'bf-cards scroll-y' }, ...cards),
      h('div', { class: 'bf-foot' }, takeBtn, skip));
    climbSfx('climbDeal');
    if (!reduced()) cards.forEach((c, i) => void anim(c, [{ opacity: 0, transform: 'translateY(26px) scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: 360, delay: 60 + i * 90, easing: 'cubic-bezier(.2,.8,.25,1)', fill: 'backwards' }));

    const take = async (id: string | null) => {
      if (busy) return;
      busy = true;
      const r = pickBoon(store.save, id);
      if (r.error) { busy = false; toast('That boon is no longer offered'); render(); return; }
      if (id) {
        const b = getBoon(id)!;
        const card = cards[offer.ids.indexOf(id)];
        climbSfx('climbPick', { n: b.rarity === 'epic' ? 2 : b.rarity === 'rare' ? 1 : 0 }); buzz(30);
        rewardBurst(card, { rarity: b.rarity, count: b.rarity === 'epic' ? 22 : 12 });
        const before = familyCounts(activeRun(store.save)!);
        store.set(r.save);
        const after = familyCounts(activeRun(store.save)!);
        const fam = familyDef(b.family);
        const set = fam?.sets.find((x) => before[fam.id] < x.at && after[fam.id] >= x.at);
        if (!reduced()) {
          cards.forEach((c) => { if (c !== card) void anim(c, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(30px) scale(.94)' }], { duration: 240, fill: 'forwards', easing: 'ease-in' }); });
          await anim(card, [{ transform: 'none' }, { transform: 'scale(1.06)', offset: 0.35 }, { transform: 'translateY(-60px) scale(.7)', opacity: 0 }], { duration: 560, fill: 'forwards', easing: 'cubic-bezier(.3,.7,.3,1)' });
        }
        // the set bonus shows inside the status card on the map (a toast covered that card, critic P1-32)
        if (set && fam) { setNote = `${fam.name} set: ${set.text}`; climbSfx('climbRecord'); }
      } else {
        store.set(r.save);
        sfx('back');
      }
      busy = false;
      render();
    };
  };

  // ---------------- rest
  const renderRest = (run: ClimbRun) => {
    const max = maxHpOf(run);
    const heal = Math.min(max - run.hp, restHeal(run));
    const choose = (c: 'heal' | 'train') => {
      if (busy) return;
      const r = restChoice(store.save, c);
      if (r.error) return;
      store.set(r.save);
      if (c === 'heal') { climbSfx('climbRest'); sfx('dmgHeal'); } else climbSfx('climbDeal');
      render();
    };
    const card = (icon: string, title: string, text: string, cls: string, fn: () => void) => {
      const b = h('button', { class: `bf-rest-card panel ${cls}`, type: 'button' }, h('span', { class: 'bf-rest-ico' }, svg(icon, 'ico')), h('b', { class: 'display' }, title), h('span', null, text));
      b.addEventListener('click', fn);
      return b;
    };
    body.replaceChildren(
      h('div', { class: 'bf-draft-head' }, h('small', null, `Floor ${run.floor + 1}`), h('h2', { class: 'display' }, 'A quiet landing'), hpBar(run.hp, max)),
      h('div', { class: 'bf-rest' },
        card(NODE_ICON.rest, `Heal ${heal}`, heal > 0 ? `Rest by the fire: +${heal} HP.` : 'You are already at full HP.', 'heal', () => choose('heal')),
        card(BOON_ICON.whetstone, 'Train', 'Skip the rest and draft a boon instead.', 'train', () => choose('train'))));
  };

  // ---------------- end
  const finish = () => {
    const r = claimRunRewards(store.save, Date.now());
    store.set(r.save);
    // run XP that crossed a Warden level: the usual celebration after the score tally (flagged pending for Home first)
    celebrateXp(r.summary?.xpSummary, 3200);
    runeToast(r.summary?.runes, 'Belfry rune');
    if (r.summary) renderEnd(r.summary, true);
    else leave();
  };

  const renderEnd = (sum: RunSummary, fresh: boolean) => {
    headSlot.replaceChildren(pageHead(sum.won ? 'Cleared' : 'Run over', () => app.reset('climb')));
    const title = sum.won ? 'The bell is yours' : sum.reason === 'abandon' ? `Left on floor ${sum.floors + 1}` : `Fallen on floor ${sum.floors + 1}`;
    const scoreNum = h('b', { class: 'num bf-score-num' }, fresh && !reduced() ? '0' : sum.score.toLocaleString('en-US'));
    const rows = sum.rows.map((r) => h('div', { class: 'bf-score-row' }, h('span', null, r.label), h('i', { class: 'num' }, `×${r.count}`), h('b', { class: 'num' }, `+${r.value.toLocaleString('en-US')}`)));
    if (sum.tollMult !== 1) rows.push(h('div', { class: 'bf-score-row mult' }, h('span', null, `Toll ${sum.toll} ${TOLL_NAMES[sum.toll]}`), h('i', null, ''), h('b', { class: 'num' }, `×${sum.tollMult.toFixed(2)}`)));
    const best = sum.weekly
      ? h('div', { class: 'bf-best' + (sum.newWeeklyBest ? ' new' : '') }, h('small', null, sum.newWeeklyBest ? 'New weekly best!' : 'Weekly best'), h('b', { class: 'num' }, Math.max(sum.score, sum.prevBest).toLocaleString('en-US')))
      : h('div', { class: 'bf-best' + (sum.newBest ? ' new' : '') }, h('small', null, sum.newBest ? `New best for ${getHero(sum.hero)?.name ?? ''}!` : `${getHero(sum.hero)?.name ?? ''}'s best`), h('b', { class: 'num' }, Math.max(sum.score, sum.prevBest).toLocaleString('en-US')));
    const chips: HTMLElement[] = [];
    // the shared reward kit (ui/itemkit.ts): the same token, XP and chest chips as every other reward surface
    if (sum.tokens > 0) chips.push(rewardChip({ kind: 'tokens', amount: sum.tokens }, { size: 'md', text: `+${sum.tokens}` }));
    if (sum.xp > 0) chips.push(rewardChip({ kind: 'xp', amount: sum.xp }, { size: 'md', text: `+${sum.xp} XP` }));
    if (sum.chests.length) chips.push(rewardChip({ kind: 'chest' }, { size: 'md', text: sum.chests.length > 1 ? `${sum.chests.length} chests` : 'Victory Chest' }));
    const capped = sum.capped.tokens || sum.capped.xp || sum.capped.chests;
    const stacks = boonStacks({ boons: sum.boons });
    const kids: Node[] = [
      h('div', { class: 'bf-end-head' + (sum.won ? ' won' : '') },
        h('i', { class: uiArt(sum.won ? 'feats' : 'belfry', 'bf-end-art'), 'aria-hidden': 'true' }),
        h('h2', { class: 'display' }, title),
        h('p', null, `${sum.floors} of ${FLOORS} floors • ${sum.acts} boss${sum.acts === 1 ? '' : 'es'}${sum.weekly ? ' • weekly run' : ''}`)),
      h('section', { class: 'panel bf-card bf-score' }, h('small', null, 'Score'), scoreNum, h('div', { class: 'bf-score-rows' }, ...rows), best),
    ];
    if (sum.tollUnlocked !== null) kids.push(h('div', { class: 'bf-unlock panel thin' }, h('i', { class: uiArt('belfry'), style: '--ua:40px', 'aria-hidden': 'true' }), h('span', null, h('b', null, `Toll ${sum.tollUnlocked} unlocked: ${TOLL_NAMES[sum.tollUnlocked]}`), h('small', null, TOLL_RULES[sum.tollUnlocked]))));
    kids.push(h('section', { class: 'panel bf-card bf-rewards' }, h('h3', { class: 'bf-sub' }, 'Rewards'),
      chips.length ? h('div', { class: 'bf-chips' }, ...chips) : h('p', { class: 'bf-fine left' }, 'No rewards left today. Score and records still count.'),
      capped && chips.length ? h('p', { class: 'bf-fine left' }, `Daily limit reached: up to ${CLIMB_REWARD.dailyTokenCap} tokens and ${CLIMB_REWARD.dailyXpCap} XP a day, ${CLIMB_REWARD.weeklyChestCap} chests a week.`) : null));
    if (stacks.length) kids.push(h('section', { class: 'panel bf-card' }, h('h3', { class: 'bf-sub' }, 'Your boons'), h('div', { class: 'bf-end-boons' }, ...stacks.map(({ id, n }) => boonMedal(id, 36, n)))));
    body.replaceChildren(
      h('div', { class: 'bf-end scroll-y' }, ...kids),
      h('div', { class: 'bf-foot two' },
        button('Done', 'plum wide', () => app.reset('home')),
        button('Climb again', 'gold wide glow', () => app.reset('climb'))));
    if (fresh) {
      if (sum.won) { sfx('victory'); window.setTimeout(() => confetti(scoreNum, { count: 36 }), 500); } else climbSfx('climbFall');
      if (!reduced()) {
        const rowEls = Array.from(body.querySelectorAll<HTMLElement>('.bf-score-row'));
        rowEls.forEach((r, i) => void anim(r, [{ opacity: 0, transform: 'translateX(-12px)' }, { opacity: 1, transform: 'none' }], { duration: 260, delay: 250 + i * 140, fill: 'backwards', easing: 'ease-out' }));
        rowEls.forEach((_, i) => window.setTimeout(() => climbSfx('climbScore', { n: i }), 250 + i * 140));
        const total = 250 + rowEls.length * 140;
        window.setTimeout(() => countUp(scoreNum, 0, sum.score, 900, { format: (n) => Math.round(n).toLocaleString('en-US'), onDone: () => { if (sum.newBest || sum.newWeeklyBest) { climbSfx('climbRecord'); rewardBurst(scoreNum, { rarity: 'gold', count: 18 }); } } }), total);
      } else if (sum.newBest || sum.newWeeklyBest) climbSfx('climbRecord');
    }
  };

  return {
    el,
    onShow: () => { playMusic('home'); render(); },
    onBack: () => { leave(); return true; },
  };
});

function draftCard(b: BoonDef, counts: Record<string, number>, have: number, run?: ClimbRun): HTMLElement {
  // an HP-cost boon says what it leaves you with, in red when it takes a big share (critic P1-33)
  const cost = run ? boonCostPreview(run, b) : null;
  const warn = cost ? h('span', { class: 'bf-cost-warn' + (cost.share >= 0.15 || cost.hp < cost.max * 0.4 ? ' big' : '') },
    `You would have ${cost.hp}/${cost.max} HP${b.maxHpCost ? ` (−${Math.round(cost.share * 100)}% max HP)` : ''}`) : null;
  const fam = familyDef(b.family);
  const n = counts[b.family] ?? 0;
  const nextSet = fam?.sets.find((s) => n < s.at);
  const famTag = fam
    ? h('span', { class: `bf-fam f-${b.family}` + (nextSet && n + 1 >= nextSet.at ? ' hot' : '') }, `${fam.name} ${n + 1}${nextSet ? `/${nextSet.at}` : ''}`)
    : h('span', { class: 'bf-fam f-wild' }, 'Wild');
  return h('button', { class: `bf-boon r-${b.rarity} f-${b.family}`, type: 'button', 'aria-pressed': 'false', 'aria-label': `${b.name}, ${RARITY_LABEL[b.rarity]}. ${b.cost ? b.cost + '. ' : ''}${cost ? `You would have ${cost.hp} of ${cost.max} HP. ` : ''}${b.text}. ${b.detail}` },
    h('span', { class: 'bf-boon-foil', 'aria-hidden': 'true' }),
    boonMedal(b.id, 64),
    h('span', { class: 'bf-boon-txt' },
      h('span', { class: 'bf-boon-top' }, h('b', { class: 'bf-boon-name' }, b.name), h('small', { class: 'bf-rar' }, RARITY_LABEL[b.rarity])),
      b.cost ? h('span', { class: 'bf-cost' }, b.cost) : null, warn,
      h('span', { class: 'bf-boon-fx' }, b.text),
      h('span', { class: 'bf-boon-meta' }, famTag, have > 0 ? h('small', { class: 'num' }, `Have ×${have}`) : null,
        nextSet && fam && n + 1 >= nextSet.at ? h('small', { class: 'bf-set-hint' }, `Set: ${nextSet.text}`) : null)),
    h('span', { class: 'bf-boon-detail' }, b.detail));
}

// ---------------------------------------------------------------- entry points

/** Campaign chip (left of the dock): opens the hub; hidden until unlocked. */
export function climbChip(): HTMLButtonElement {
  const b = h('button', { class: 'bf-entry', type: 'button' });
  const paint = () => {
    const s = store.save;
    b.hidden = !climbUnlocked(s);
    if (b.hidden) return;
    const run = activeRun(s);
    b.replaceChildren(...[svg(TOLL_ICON, "ico"), h("b", null, CLIMB_NAME), run ? h("small", { class: "num" }, `${Math.min(FLOORS, run.floor + 1)}/${FLOORS}`) : null].filter((x): x is HTMLElement => !!x));
    b.setAttribute('aria-label', run ? `${CLIMB_NAME}: run in progress, floor ${run.floor + 1}` : `${CLIMB_NAME}: roguelite climb mode`);
    b.classList.toggle('live', !!run);
  };
  b.addEventListener('click', () => { sfx('tap'); buzz(8); app.push('climb'); });
  (b as HTMLButtonElement & { paint?: () => void }).paint = paint;
  paint();
  return b;
}

/** "New mode unlocked" moment, once, the first time Home or Campaign shows after the chapter 1 boss falls. */
function announce(): void {
  const s = store.save;
  if (s.flags['climb:announced'] || !climbUnlocked(s) || app.modalLayer || s.pendingReveal) return;
  const top = app.topName;
  if (top !== 'home' && top !== 'campaign') return;
  store.setFlag('climb:announced'); noticeTold();
  climbSfx('climbUnlock'); buzz(40);
  const panel = h('div', { class: 'panel bf-announce' },
    h('div', { class: 'bf-ann-art', style: { backgroundImage: `url(${img('bg_map_c8')})` } }, h('i', { class: uiArt('belfry', 'bf-ann-bell'), 'aria-hidden': 'true' })),
    h('small', null, 'New mode unlocked'),
    h('h2', { class: 'display' }, `The ${CLIMB_NAME}`),
    h('p', null, `A storm tower of ${FLOORS} floors. Draft a boon after every win, chase your best score, and climb the weekly tower with everyone else.`),
    h('div', { class: 'bf-actions two' },
      button('Later', 'plum wide', () => closeModal()),
      button('Open', 'gold wide glow', () => { closeModal(); app.push('climb'); })));
  openModal(panel);
}

// Waits until Home or Campaign has been on screen, with no modal, for ~1.8 s (other first-run sheets go first).
let calm = 0, visit = -1;
window.setInterval(() => {
  const n = app.topName ?? '';
  const s = store.save;
  if (s.flags['climb:announced'] || (n !== 'home' && n !== 'campaign') || app.modalLayer || s.pendingReveal || !climbUnlocked(s) || visit !== app.switches || !noticeDue()) { calm = 0; visit = app.switches; return; }
  calm += 400;
  if (calm >= 1800) { calm = 0; announce(); }
}, 400);

// ---------------------------------------------------------------- debug helpers (audits and screenshots)
(window as unknown as { __climb: unknown }).__climb = { BOONS, wait };
