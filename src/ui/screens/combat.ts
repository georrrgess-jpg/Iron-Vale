/**
 * Combat screen: arena (hero rig vs enemy, HP / armor / intent), banked Attack + Guard, the 8x8
 * board, the three-piece tray and the hero ability. Drives the pure combat core:
 * placement (drag with a fixed grab offset and constant lift, anchor hysteresis, snapped ghost,
 * exact clear preview + gain) -> Strike on the green success scale (fresh touch required) ->
 * sequential defense prompts, one per enemy pulse -> end of turn (hazards, phases, next tray, jam).
 *
 * The timing scale is drawn from timingView() and scored by tap() on one clock with the same final
 * intervals. The encounter is saved after every committed action, so Save & Exit (or closing the
 * app) resumes the exact state. Timing clocks freeze while paused, backgrounded or recovering.
 *
 * Progress events (contracts.ts) are emitted once per encounter end, won or lost, never in practice
 * or trials; ids are `${txId}:${encounterIndex}:${seq}` so a re-emit after reload is a no-op.
 */
import '../css/combat.css';
import type { CombatMods } from '../../core/mods';
import { runeMods } from '../../core/runes';
import { h, svg, anim, wait, toast } from '../dom';
import { FxLanes, type LaneName } from './combat_lanes';
import { register, app, openModal, closeModal } from '../../app/app';
import { store } from '../../app/store';
import { img } from '../../game/assets';
import { sfx, sfxHit, buzz, haptic, playMusic, setHeartbeat, vo, voWarm } from '../../game/audio';
import { ICONS } from '../icons';
import { button, iconBtn, stage, openSettings, ribbon, enemyArtKey } from '../components';
import { buildSweepScale, type SweepScale } from '../sweep_scale';
import { buildRig, type Pose } from '../rig';
import { BoardView, pieceEl, pieceDims } from '../board';
import { isBoardEmpty } from '../../core/board';
import { perkFx } from '../battle_fx';
import { PlateHud, type PlateStatus } from '../battle_hud';
import { ElementRails, UltButton, foeChip, glyph, openElementSheet, sayLine, surgeLine, surgeSay, ultCutIn } from '../element_hud';
import { gfx } from '../../gfx/bus';
import { mountStage } from '../../gfx/stage';
import '../css/stage.css';
import { ELEMENTS, ELEMENT_IDS, REACTIONS, type ElementId } from '../../core/elements';
import { ULTIMATES, ULT_MS } from '../../core/ultimates';
import { explainStrike } from '../../core/damage_explain';
import { GUARD_REDUCTION } from '../../core/timing';
import { DamageFx, planDamage, tallyFromBreakdown, splitHits, type DmgSpec, type DmgPlan, type Geo } from '../damage_fx';
import { battleBgKey, battleBgFilter } from './preview';
import { enemyTint } from '../../core/content/enemies';
import { climbFight, climbSave, climbFinish, climbFightTray } from './climb';
import { leagueFight, leagueSave, leagueFinish } from './league';
import {
  createCombat, place, previewPlacement, anchorsForSlot, useAbility, breakout, breakoutOptions, breakoutCost,
  resolveStrike, previewStrike, resolveDefense, endTurn, abilityReady, HERO_ABILITY, HAMMER_MAX_CHARGES, BOARD_CLEAR_UNITS, flatGuard, stanceForTurn, jamRisk, legalPlacements, BRACE_GUARD, SHELL_GUARD, RIME_UNITS, type CombatContext, type PlacementPreview,
  arenaOf, attackCovered, elementsOn, foeLosesMove, foeStatus, surgeNow, ultOn, ultimateReady, useUltimate, weaknessOf,
} from '../../core/combat';
import {
  createStrikeSession, createDefenseSession, frame, tap, isFinished, eventTime, pause as pauseSess, resume as resumeSess, timingView, sessionGrades, restorePulseGrades,
  type TimingSession, type TimingView, type TimingHint,
} from '../../core/timing';
import { recordProgressEvents, type ProgressEvent } from '../../core/contracts';
import { getTrial, trialEncounter, tallyRunStats, trialGoalMet, trialGoalStatus, completeTrial, EMPTY_RUN_STATS, type RunStats } from '../../core/trials';
import { getChallenge, challengeEncounter, challengeUnlocked, completeChallenge, challengeRecord, challengeGoalStatus, turnsText, CHALLENGE_REPLAY_TEXT, type ChallengeSession } from '../../core/challenges';
import { contractsForChapter } from '../../core/contracts';
import { revealBlock, rewardLine, equipChoice } from './rewards';
import { getMission, PRACTICE_ENCOUNTER } from '../../core/content/campaign';
import { getWeapon, getHero } from '../../core/content/items';
import { auraClass } from '../mastery';
import { openDamageGuide, openDamageSheet } from '../damage_help';
import { COACH, DAMAGE_TERMS } from '../../core/damage_explain';
import { masteryStatus, perksForRank } from '../../core/mastery';
import { allocateTx, completeMission, startPractice, masteryInfo, mercyPct, withMercy, recordLoss } from '../../core/progression';
import type { CombatEvent, CombatState, EncounterDef, MissionDef, TimingGrade, StatusId, HeroId, SaveState, WeaponFamily } from '../../core/types';

type Stats = CombatState['stats'];
type Rect = { left: number; top: number; width: number; height: number };
const ZERO: Stats = { perfectStrikes: 0, perfectGuards: 0, maxLinesOneTray: 0, maxLinesOnePlacement: 0, damageTaken: 0, turns: 0 };
const mergeStats = (a: Stats, b: Stats): Stats => ({
  perfectStrikes: a.perfectStrikes + b.perfectStrikes, perfectGuards: a.perfectGuards + b.perfectGuards,
  maxLinesOneTray: Math.max(a.maxLinesOneTray, b.maxLinesOneTray), maxLinesOnePlacement: Math.max(a.maxLinesOnePlacement, b.maxLinesOnePlacement),
  damageTaken: a.damageTaken + b.damageTaken, turns: a.turns + b.turns,
});
const STATUS_LABEL: Record<StatusId, string> = { burn: 'Burn', weaken: 'Weaken', seal: 'Seal' };
/** 'Next' glyph for the foe's following move (a double chevron), replaces the word 'Next:' in the intent strip. */
const NEXT_ARROW = '<svg viewBox="0 0 16 12" xmlns="http://www.w3.org/2000/svg"><path d="M2 2l4 4-4 4M8 2l4 4-4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const STATUS_TEXT: Record<StatusId, string> = { burn: '2 damage at the end of this turn and the next', weaken: 'Your guard from clears is halved', seal: 'Ability cooldown +2' };
const ABILITY_ICON: Record<string, keyof typeof ICONS> = { brace: 'shield', shell: 'shield', focus: 'eye', lantern: 'bolt', ward: 'heart', swap: 'dice', rime: 'swords' };

/** Animation budgets (ms), see the overhaul brief's table. */
const T = { pickup: 75, snap: 90, invalidReturn: 130, cancelReturn: 110, clear: 400, clearReduced: 170, counter: 220, handoff: 180, hitPause: 50 };
/** Streak glow tiers and the clear callouts (lines cleared by one placement). */
const CALLOUT = ['', '', 'DOUBLE', 'TRIPLE', 'QUAD'];
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI'];
/** Hard cap on decorative flying bits at once (clear arcs + shards), on top of the board's own pools. */
const MAX_FLY = 40;

// ---------------------------------------------------------------- per-encounter progress tally
interface ProgressTally {
  enc: number;
  attempt: number;
  strikes: TimingGrade[];
  guards: TimingGrade[];
  armorBreaks: number;
  multiClears: number[];
  abilities: number;
}
type ActiveEnc = NonNullable<SaveState['activeEncounter']> & { progressTally?: ProgressTally };
const freshTally = (enc: number, attempt = 0): ProgressTally => ({ enc, attempt, strikes: [], guards: [], armorBreaks: 0, multiClears: [], abilities: 0 });

/** Family motion: anticipation, contact and recovery (ms) plus the contact effect. */
interface FamilyMotion { antic: number; contact: number; recover: number; dash: number; lean: number; squash?: number; fx: string; pair?: boolean; projectile?: boolean; heavy?: boolean }
const MOTION: Record<WeaponFamily, FamilyMotion> = {
  greatsword: { antic: 150, contact: 140, recover: 220, dash: 0.2, lean: -6, fx: 'fx_slash_greatsword', heavy: true },
  twin: { antic: 70, contact: 90, recover: 160, dash: 0.24, lean: -3, fx: 'fx_slash_twin', pair: true },
  hammer: { antic: 230, contact: 110, recover: 250, dash: 0.16, lean: -9, squash: 0.88, fx: 'fx_impact_hammer', heavy: true },
  spear: { antic: 120, contact: 100, recover: 180, dash: 0.14, lean: -4, fx: 'fx_thrust_spear' },
  bow: { antic: 160, contact: 170, recover: 160, dash: 0, lean: -3, fx: 'fx_arrow_trail', projectile: true },
};

function seedFor(base: number, tx: string, enc: number): number {
  let x = (base ^ 0x9e3779b9) >>> 0;
  for (const ch of `${tx}:${enc}`) x = Math.imul(x ^ ch.charCodeAt(0), 0x01000193) >>> 0;
  return x >>> 0;
}

const CRACK_SVG = `<svg viewBox="0 0 100 100" preserveAspectRatio="none"><path class="s1" d="M52 30 L47 40 L54 47 L49 58"/><path class="s1" d="M54 47 L62 50"/>
<path class="s2" d="M49 58 L41 64 L44 72"/><path class="s2" d="M47 40 L37 37 L33 44"/><path class="s2" d="M62 50 L68 60"/>
<path class="s3" d="M44 72 L52 80"/><path class="s3" d="M33 44 L27 52"/><path class="s3" d="M68 60 L64 70 L70 76"/><path class="s3" d="M52 30 L58 22"/></svg>`;

/** Colour grades of the enemy variants (combat css `.cb-foe[data-variant]`) and the mastery glow of the weapon (mastery.css `--aura`), for the living stage. */
const VARIANT_GRADE: Record<string, string> = { initiate: 'saturate(.7) brightness(1.1)', acolyte: 'hue-rotate(-28deg) saturate(1.3) drop-shadow(0 0 6px rgba(255,140,60,.4))', recruit: 'saturate(.55) brightness(1.12)', warden: 'sepia(.35) hue-rotate(-10deg) saturate(1.45)' };
const AURA_GLOW: Record<string, string> = { bronze: 'rgba(201,129,74,.8)', steel: 'rgba(159,210,245,.85)', ember: 'rgba(255,106,44,.9)', aurora: 'rgba(255,47,95,.9)' };

register('combat', (params) => {
  // ---------------------------------------------------------------- session setup
  const practiceId = params?.practice ? String(params.practice) : null;
  const practice = practiceId ? startPractice(store.save, practiceId) : null;
  const trialId = !practice && params?.trial ? String(params.trial) : null;
  const trialDef = trialId ? getTrial(trialId) ?? null : null;
  const trialSess = trialId ? trialEncounter(trialId, store.save) : null;
  if (trialId && (!trialDef || !trialSess)) {
    // Unknown trial id: leave cleanly instead of starting a broken fight.
    const stub = h('div', { class: 'combat-screen' });
    return { el: stub, onShow: () => { toast('This trial is not available'); setTimeout(() => app.back(), 0); } };
  }
  const trial = trialId && trialDef && trialSess ? { id: trialId, def: trialDef, sess: trialSess } : null;
  // Boss Challenge: loaner loadout, authored board, full HP. Like practice and trials it is a sandbox: no
  // progress events, no campaign mastery multiplier and no active-encounter save (a reload restarts it fresh
  // from the challenge panel; only completeChallenge() writes the result).
  const challengeId = !practice && !trial && params?.challenge ? String(params.challenge) : null;
  const chalDef = challengeId ? getChallenge(challengeId) ?? null : null;
  let chalSess: ChallengeSession | null = null;
  if (challengeId && chalDef && challengeUnlocked(store.save, challengeId)) { try { chalSess = challengeEncounter(challengeId, store.save); } catch { chalSess = null; } }
  if (challengeId && !chalSess) {
    const stub = h('div', { class: 'combat-screen' });
    return { el: stub, onShow: () => { toast('This challenge is not available yet'); setTimeout(() => app.back(), 0); } };
  }
  const challenge = challengeId && chalDef && chalSess ? { id: challengeId, def: chalDef, sess: chalSess } : null;
  // Belfry run fight (src/core/run.ts, screens/climb.ts): loadout, HP, boons and the live state belong to the run, never to activeEncounter.
  const climb = !practice && !trial && !challenge && params?.climb ? climbFight(store.save) : null;
  if (params?.climb && !climb) {
    const stub = h('div', { class: 'combat-screen' });
    return { el: stub, onShow: () => { setTimeout(() => app.replace('climbrun'), 0); } };
  }
  // Proving Grounds bout (src/core/league.ts, screens/league.ts): like the Belfry, the bout owns its loadout and live state.
  const league = !practice && !trial && !challenge && !climb && params?.league ? leagueFight(store.save) : null;
  if (params?.league && !league) return { el: h('div', { class: 'combat-screen' }), onShow: () => { setTimeout(() => app.replace('league'), 0); } };
  let runStats: RunStats = { ...EMPTY_RUN_STATS };
  /** Trials and challenges fold every combat-core event list into their run tally. */
  const track = (events: readonly CombatEvent[]) => { if (trial || challenge) runStats = tallyRunStats(runStats, events, state); };
  const sandbox = !!practice || !!trial || !!challenge || !!climb || !!league;

  let mission: MissionDef | undefined;
  let encIndex = 0;
  let encounter: EncounterDef;
  let txId = '';
  let hpCarry = 0;
  let prior: Stats = { ...ZERO };
  // personal-best tracking for the result screens (peak clear streak, biggest strike)
  let peakStreak = 0, bestStrike = 0, bestGrade: TimingGrade | null = null, bestUnits = 0, surgeCount = 0;
  const fightStats = (won: boolean) => ({ hero: heroId, streak: peakStreak, damage: bestStrike, bestGrade, bestUnits, surges: surgeCount, perfects: mergeStats(prior, state.stats).perfectStrikes, won });
  let state: CombatState;
  let tally: ProgressTally = freshTally(0);
  /** Grades already committed in the open timing prompt; saved immediately so a reload never replays them. */
  type PendingTiming = NonNullable<ActiveEnc['pendingTiming']>;
  let pendingTiming: PendingTiming | null = null;
  const lo = climb ? climb.loadout : league ? league.loadout : practice ? practice.loadout : trial ? trial.sess.loadout : challenge ? challenge.sess.loadout : store.save.loadout;
  const resumeAe = (params?.resume || params?.retry) && store.save.activeEncounter && !sandbox ? (store.save.activeEncounter as ActiveEnc) : null;
  const weaponId = resumeAe ? resumeAe.combat.weapon : lo.weapon;
  const weapon = getWeapon(weaponId)!;
  const heroId: HeroId = resumeAe ? resumeAe.combat.hero : lo.hero;
  /** Chapter number of the boss on stage (0 = not a chapter boss): its roar and its opening line. */
  const bossNo = () => (encounter.enemy.boss ? Number(/^c(\d+)_/.exec(encounter.enemy.id)?.[1] ?? 0) : 0);
  // decode this fight's lines ahead of time, so a call lands with its moment
  window.setTimeout(() => { if (!exiting) voWarm(['ann_perfect', 'ann_double', 'ann_triple', 'ann_quad', 'ann_clear', `${heroId}_attack1`, `${heroId}_ult`, `${heroId}_victory`, 'ann_victory', ...(bossNo() ? [`boss_c${bossNo()}_intro`] : [])]); }, 900);
  const heroDef = getHero(heroId)!;
  const skin = climb ? climb.loadout.skin : league ? league.loadout.skin : challenge ? challenge.sess.loadout.skin : heroId === store.save.loadout.hero ? (practice ? practice.loadout.skin : store.save.loadout.skin) : (store.save.heroLoadouts[heroId]?.skin ?? lo.skin);
  /** Mastery opening perks (campaign fights only; never practice, trials or Boss Challenges) */
  const mpOpening = () => {
    const p = perksForRank(masteryStatus(store.save, weapon.id).rank);
    // fairer deals after losses on this mission (a third more help per consecutive loss, full at three)
    const losses = mission ? store.save.mercy?.[mission.id] ?? 0 : 0;
    return { openingGuard: p.guard, openingUnits: p.units, dealHelp: Math.min(1, losses / 3) };
  };
  /** What the hero's runes do in this campaign fight: read when the mission starts and kept with the fight, so a resume never changes the rules. */
  const runeFx: CombatMods | undefined = sandbox || climb || league ? undefined : resumeAe && !params?.retry ? resumeAe.mods : runeMods(store.save, { hero: heroId });
  const ctxFor = (enc: EncounterDef): CombatContext => ({ encounter: enc, weapon, attackMultiplier: sandbox ? 1 : masteryInfo(store.save, weapon.id).multiplier, ...(climb ? { mods: climb.mods } : league ? { mods: league.mods } : runeFx ? { mods: runeFx } : {}) });

  if (practice) {
    encounter = PRACTICE_ENCOUNTER;
    state = createCombat(encounter, { hero: heroId, weapon, maxHp: practice.maxHp, seed: (Date.now() >>> 0) });
  } else if (trial) {
    encounter = trial.sess.encounter;
    state = createCombat(encounter, { hero: heroId, weapon, maxHp: trial.sess.maxHp, seed: (Date.now() >>> 0) });
  } else if (challenge) {
    encounter = challenge.sess.encounter;
    state = createCombat(encounter, { hero: heroId, weapon, maxHp: challenge.sess.maxHp, seed: (Date.now() >>> 0) });
  } else if (climb || league) {
    const a = (climb ?? league)!;
    encounter = a.encounter;
    state = a.state;
    pendingTiming = (a.timing as PendingTiming | null) ?? null;
  } else if (resumeAe) {
    const ae = resumeAe;
    mission = getMission(ae.missionId)!;
    encIndex = ae.encounterIndex; txId = ae.txId; hpCarry = ae.hpCarry; prior = ae.prior ?? { ...ZERO };
    encounter = withMercy(mission.encounters[encIndex], mercyPct(store.save, mission.id));
    const saved = ae.progressTally && ae.progressTally.enc === encIndex ? ae.progressTally : null;
    if (params?.retry) {
      state = createCombat(encounter, { hero: heroId, weapon, maxHp: heroDef.maxHp, hp: hpCarry, seed: ae.combat.seed, ...mpOpening(), mods: runeFx, ult: ae.combat.ultIn });
      tally = freshTally(encIndex, (saved?.attempt ?? 0) + 1);
    } else {
      state = ae.combat;
      tally = saved ?? freshTally(encIndex);
      pendingTiming = ae.pendingTiming ?? null;
    }
  } else {
    mission = getMission(String(params?.missionId ?? store.save.selectedMission))!;
    const a = allocateTx(store.save);
    txId = a.txId;
    store.set(a.save);
    hpCarry = heroDef.maxHp;
    encounter = withMercy(mission.encounters[0], mercyPct(store.save, mission.id));
    state = createCombat(encounter, { hero: heroId, weapon, maxHp: heroDef.maxHp, seed: seedFor(store.save.rngSeed, txId, 0), ...mpOpening(), mods: runeFx });
  }
  let ctx = ctxFor(encounter);
  /** Contract progress when this fight screen opened, so the victory summary can show what this mission added. */
  const contractsBefore: Record<string, number> = {};
  if (mission) for (const v of contractsForChapter(store.save, mission.chapter)) contractsBefore[v.def.id] = Math.max(v.progress, v.runBest);

  const persist = () => {
    if (climb) { climbSave(state, pendingTiming); return; }
    if (league) { leagueSave(state, pendingTiming); return; }
    if (sandbox || !mission) return;
    const ae: ActiveEnc = { missionId: mission.id, encounterIndex: encIndex, combat: state, hpCarry, txId, prior, progressTally: tally };
    if (pendingTiming) ae.pendingTiming = pendingTiming;
    if (runeFx) ae.mods = runeFx;
    store.set({ ...store.save, activeEncounter: ae });
  };
  persist();

  // ---------------------------------------------------------------- DOM
  const el = h('div', { class: 'combat-screen ' + (sandbox ? '' : auraClass(weapon.id)) });
  const top = h('div', { class: 'cb-top' });
  const arena = h('div', { class: 'cb-arena' });
  const bank = h('div', { class: 'cb-bank' });
  const lower = h('div', { class: 'cb-lower' });
  const mid = h('div', { class: 'cb-mid' });
  const trayEl = h('div', { class: 'cb-tray' });
  const foot = h('div', { class: 'cb-foot' });
  lower.append(mid, trayEl, foot);
  el.append(top, arena, bank, lower);
  const board = new BoardView();
  mid.appendChild(board.el);
  // The coach sits at the bottom of the arena, above the bank and the board, so it never covers board rows.
  const coach = h('div', { class: 'coach', role: 'status' });
  const timingPanel = h('div', { class: 'timing-panel hidden' });
  lower.appendChild(timingPanel);
  const fx = h('div', { class: 'fx-layer' });
  board.attachFx(fx); // the clear plays on one canvas in this layer, so its energy can reach the counters
  /**
   * Battle notices (rules, mechanics, first-sighting tips) have their own slot: the line under the mission / turn header
   * (the header itself never goes away). One at a time: they queue in the 'banner' lane and play one after another, so a
   * boss with several mechanics announces them in turn. While the boss intro card is up they wait for it.
   */
  const noteEl = h('div', { class: 'cb-note', role: 'status', 'aria-live': 'polite' });
  let noteTimer = 0;
  let noteHeld: Array<[string, number | undefined]> | null = null;
  const hideNote = () => { window.clearTimeout(noteTimer); noteEl.classList.remove('show'); top.querySelector('.cb-title')?.classList.remove('has-note'); };
  const showNote = (msg: string, hold: number): HTMLElement => {
    window.clearTimeout(noteTimer);
    noteEl.textContent = msg;
    noteEl.classList.add('show');
    top.querySelector('.cb-title')?.classList.add('has-note');
    if (!reduced()) void anim(noteEl, [{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: 'ease-out' });
    noteTimer = window.setTimeout(hideNote, hold);
    return noteEl;
  };
  const note = (msg: string, turn?: number) => {
    if (!msg) return;
    if (noteHeld) { if (!noteHeld.some(([m]) => m === msg)) noteHeld.push([msg, turn]); return; }
    const hold = Math.round(Math.min(4600, Math.max(2400, 1000 + msg.length * 42)));
    // `turn`: a notice about this tray only; it is dropped if its tray is over before its turn in the queue comes
    lanes.push('banner', { pri: 10, hold, maxWait: 16000, key: `note:${msg}`, retire: () => hideNote(), run: () => (turn != null && turn !== state.turn ? null : showNote(msg, hold)) });
  };
  /** Hold notices back (boss intro card) and play them, in order, once it is gone. */
  const holdNotes = () => { if (!noteHeld) noteHeld = []; };
  const releaseNotes = () => { const q = noteHeld ?? []; noteHeld = null; for (const [m, t] of q) note(m, t); };
  // a boss's first turn opens with its intro card: first-sighting tips wait until it is gone
  if (mission?.kind === 'boss' && state.turn === 1 && !params?.resume && state.phase === 'placement' && !challenge) holdNotes();
  /** First sighting of a board special or a foe mechanic: one short notice, then a save flag so it never repeats. */
  const coachOnce = (key: keyof typeof COACH, msg: string) => {
    const k = `coach:${key}`;
    if (store.save.flags[k] || coachSeen.has(k)) return;
    coachSeen.add(k);
    coachTurn.set(k, state.turn);
    store.setFlag(k);
    note(msg);
  };
  const coachSeen = new Set<string>();
  /** Turn a first-sighting tip was shown on (the tray's own notice about the same rule then stays quiet). */
  const coachTurn = new Map<string, number>();
  const coachScan = () => {
    if (state.phase !== 'placement' || state.enemy.hp <= 0 || encounter.tutorial || coachMsg()) return; // one idea at a time
    for (const g of state.gems ?? []) coachOnce(g.kind, COACH[g.kind]);
    if ((state.stones ?? []).length) coachOnce('stone', COACH.stone);
    if (state.hexRow != null) coachOnce('hex', COACH.hex);
    const it = state.enemy.intent;
    if (it.barrier) coachOnce('barrier', COACH.barrier);
    if (it.heal) coachOnce('mend', COACH.mend);
    if (it.windup) coachOnce('windup', COACH.windup);
    if (state.enemy.enraged) coachOnce('enrage', COACH.enrage);
    if (it.siphon && elementsOn(encounter)) coachOnce('siphon', COACH.siphon);
    if (it.cleanse && elementsOn(encounter)) coachOnce('cleanse', COACH.cleanse);
    if (state.bank.reaction) coachOnce('reaction', COACH.reaction);
  };
  /** The one popup coordinator: at most one transient popup per lane is visible (see combat_lanes.ts). */
  const lanes = new FxLanes(() => reduced());
  /** Arena-only FX (damage numbers, grade stamps, K.O., contact sprites): same coordinates as `fx`, clipped to the arena at layout(). */
  const fxa = h('div', { class: 'fx-layer fx-arena' });
  el.append(fx, fxa);

  const st = stage(battleBgKey(mission?.chapter ?? climb?.chapter ?? league?.chapter ?? 1), 1280 / 850);
  st.el.style.filter = battleBgFilter(mission?.chapter ?? climb?.chapter ?? league?.chapter ?? 1); // Frostforge: borrowed backdrops are colour-graded (chapter 11)
  arena.appendChild(st.el);
  const heroBox = h('div', { class: 'cb-hero' });
  const foeBox = h('div', { class: 'cb-foe' });
  const foeImg = h('img', { class: 'foe-img', alt: '' });
  const crack = h('div', { class: 'armor-crack', 'data-stage': '0' });
  crack.innerHTML = CRACK_SVG;
  const coreGlow = h('div', { class: 'core-glow' });
  const foeShadow = h('i', { class: 'gshadow', 'aria-hidden': 'true' });
  const heroShadow = h('i', { class: 'gshadow', 'aria-hidden': 'true' });
  const heroAura = h('i', { class: 'haura', 'aria-hidden': 'true' });
  foeBox.append(foeShadow, foeImg, coreGlow, crack);
  const chainEl = h('span', { class: 'chain' });
  const plateHud = new PlateHud(chainEl, () => reduced(), (t) => { sfx('tap'); chipTip(t); });
  const plates = plateHud.el;
  /** Enemy intent: its own chip below the HUD row (never inside it, never over the HP bars). */
  const intentEl = h('div', { class: 'intent' });
  /** Persistent foe modifiers (shield / stance) and hero statuses live on the arena floor, off the sprites' faces. */
  const floorTags = h('div', { class: 'cb-floor-tags' });
  /** Damage this tray will deal before timing: ticks up as clears land, so each clear visibly feeds the strike. */
  const pendEl = h('div', { class: 'pend', 'aria-live': 'polite' });
  const pendNum = h('b', { class: 'num' }, '0');
  pendEl.append(svg(ICONS.swords, 'ico'), pendNum, h('small', null, 'dmg'));
  /** One slim strip under the HP plates: the foe's intent chip and the persistent foe/hero modifiers. It is part of the HUD height, so sprites stand below it. */
  const strip = h('div', { class: 'cb-strip' }, intentEl, floorTags);
  /** The HUD stack at the arena's top edge: HP plates, the intent strip and (tutorial only) the coach line. Its height is where the sprites' room starts. */
  const hud = h('div', { class: 'cb-hud' }, plates, strip);
  /** Arena atmosphere: a rim-light vignette that pulses on impacts, and a few drifting light motes (CSS only, paused while a prompt is live). */
  const vig = h('div', { class: 'cb-vig', 'aria-hidden': 'true' });
  const motes = h('div', { class: 'cb-motes', 'aria-hidden': 'true' }, ...Array.from({ length: 4 }, (_, i) => h('i', { style: { left: `${12 + i * 24}%`, animationDelay: `${-i * 1.7}s`, animationDuration: `${9 + (i % 3) * 3}s` } })));
  const CH_TINT = ['#62d8ff', '#7fd0a0', '#ff9a5c', '#7fc6ff', '#ff8f7e', '#ffb468', '#a6e3ff', '#ff6f8f'];
  arena.style.setProperty('--rim', CH_TINT[((mission?.chapter ?? climb?.chapter ?? league?.chapter ?? 1) - 1 + CH_TINT.length) % CH_TINT.length]);
  arena.append(motes, heroBox, foeBox, vig, hud);
  /** The living stage (src/gfx): draws backdrop, fighters and effects over the DOM scene. Null or `!on` = today's DOM scene shows. */
  const gl = store.save.settings.reducedMotion === true ? null : mountStage({
    arena, chapter: mission?.chapter ?? climb?.chapter ?? league?.chapter ?? 1, bgKey: battleBgKey(mission?.chapter ?? climb?.chapter ?? league?.chapter ?? 1), bgFilter: battleBgFilter(mission?.chapter ?? climb?.chapter ?? league?.chapter ?? 1),
    aura: sandbox ? '' : AURA_GLOW[/mst-aura-(\w+)/.exec(auraClass(weapon.id))?.[1] ?? ''],
    reduced: () => store.reduced, flash: () => store.save.settings.flash, shake: () => store.save.settings.shake, calm: () => !!timing, paused: () => paused,
  });

  let busy = false;
  let committing = false;
  let paused = false;
  let exiting = false;
  let timing: { sess: TimingSession; raf: number; shownAt: number; kind: 'strike' | 'defense'; seen: Set<number>; onPulse?: (i: number, g: TimingGrade) => void; lastT: number; dts: number[]; lead: number; locked: boolean; started: boolean } | null = null;
  let selectMode: null | { kind: 'lantern' | 'swap' | 'breakout'; picks: number[] } = null;
  let arenaH = 200;
  const glyphs = () => !!store.save.flags.glyphs;
  const reduced = () => store.reduced;
  /** Adaptive FX budget: set when the frame loop stutters during clears and strikes, cleared after a calm stretch (see watchFrames). */
  let fxLow = false;
  let fxAdaptive = true;

  // ---------------------------------------------------------------- local coordinates (scale-aware)
  /**
   * Element rects in the combat screen's local CSS px (correct under any ancestor scale). Several nodes are
   * measured in one go, so a commit reads layout once and then only writes.
   */
  const localRects = (nodes: Element[]) => {
    const er = el.getBoundingClientRect();
    const k = el.offsetWidth > 0 ? er.width / el.offsetWidth : 1;
    return nodes.map((node) => { const r = node.getBoundingClientRect(); return { left: (r.left - er.left) / k, top: (r.top - er.top) / k, width: r.width / k, height: r.height / k }; });
  };
  const localRect = (node: Element) => localRects([node])[0];
  /** Cached at layout(): HUD row height, arena lane bounds, tray slot size. Commits never read layout for these. */
  let hudH = 0;
  let trayBox = { w: 0, h: 0 };
  let laneBox = { left: 0, right: 0, top: 0, bottom: 0, bankMid: 0, board: 0 };

  /** HUD height = HP plates + intent strip (+ the tutorial coach row while it shows). Sprites and FX lanes start below it. */
  const applyHud = (redraw: boolean) => {
    const next = hud.offsetHeight + hud.offsetTop + 2;
    if (next === hudH) return;
    hudH = next;
    arena.style.setProperty('--hud', `${hudH}px`);
    if (redraw) { const ar = localRect(arena); laneBox.top = ar.top + Math.min(ar.height - 30, hudH + 8); drawActors(); }
  };

  // ---------------------------------------------------------------- layout
  /**
   * Fit everything to the available height: top bar, arena, bank, board, tray and footer. The fixed
   * rows (top, bank, footer) are measured; the board and tray are sized from what is left after a
   * minimum arena (>= 140 px on phones), and the arena takes the rest (capped). The footer is never pushed off-screen.
   */
  const layout = () => {
    const W = el.clientWidth, H = el.clientHeight;
    if (!W || !H) return;
    el.classList.toggle('short', H < 680);
    el.classList.toggle('narrow', W < 380);
    el.classList.toggle('tiny', H < 620);
    const fixed = top.offsetHeight + bank.offsetHeight + foot.offsetHeight;
    const midPad = 6;
    const minArena = H < 760 ? 140 : 156;
    const trayFor = (b: number) => Math.max(H < 620 ? 58 : 80, Math.round(b * (H < 620 ? 0.24 : 0.27)));
    const room = H - fixed - midPad; // for arena + board + tray
    const boardMax = Math.min(W - 40, 430);
    const fitBoard = (arenaMin: number, floor: number) => { let b = boardMax; while (b > floor && b + trayFor(b) + arenaMin > room) b -= 2; return b; };
    let boardPx = fitBoard(minArena, 180);
    // the arena wants ~30% of the height (characters, intent strip and effects need room); the board gives up a little, never below ~88% of its size (min 250 px)
    const wantArena = Math.min(320, Math.max(minArena, Math.round(H * 0.34)));
    boardPx = Math.min(boardPx, fitBoard(wantArena, Math.max(228, Math.round(boardMax * 0.76))));
    let trayH = trayFor(boardPx);
    let arenaPx = Math.min(330, Math.max(80, room - boardPx - trayH));
    const apply = () => {
      arenaH = arenaPx;
      arena.style.height = `${arenaPx}px`;
      arena.style.setProperty('--fi', arenaPx < 200 ? '10%' : '4%'); // a short stage keeps the two fighters close
      board.setSize(boardPx);
      mid.style.height = `${boardPx + midPad}px`;
      mid.style.setProperty('--gut', `${Math.floor((W - boardPx) / 2)}px`); // the free gutter beside the board holds the element meters
      mid.style.setProperty('--bd', `${boardPx}px`);
      trayEl.style.height = `${trayH}px`;
    };
    apply();
    // correct against the real rendered heights (fonts, safe areas)
    const used = top.offsetHeight + arena.offsetHeight + bank.offsetHeight + mid.offsetHeight + trayEl.offsetHeight + foot.offsetHeight;
    let over = used - H;
    if (over > 0) {
      const a = Math.min(over, Math.max(0, arenaPx - 80));
      arenaPx -= a; over -= a;
      if (over > 0) { const b = Math.min(over, Math.max(0, boardPx - 170)); boardPx -= b; over -= b; trayH = Math.max(52, trayH - over); }
      apply();
    }
    // one measuring pass for everything the commit path would otherwise read: HUD row, lane, tray slots
    renderPlates();
    plateHud.fitNames();
    applyHud(false);
    trayBox = { w: trayEl.clientWidth, h: trayEl.clientHeight };
    // the Strike / Guard button fills exactly the space below the tray (44..76 px), so it never sits over the tray slots
    const padB = parseFloat(getComputedStyle(timingPanel).paddingBottom) || 8;
    timingPanel.style.setProperty('--tbtn-h', `${Math.max(44, Math.min(76, Math.floor(lower.clientHeight - (trayEl.offsetTop + trayEl.offsetHeight) - padB)))}px`);
    const [ar, bk] = localRects([arena, bank]);
    laneBox = { left: ar.left + 6, right: ar.left + ar.width - 6, top: Math.min(ar.top + ar.height - 30, ar.top + hudH + 8), bottom: ar.top + ar.height - 6, bankMid: bk.left + bk.width / 2, board: bk.top + bk.height };
    // the arena FX layer shows only what is inside the arena's rounded frame (nothing bleeds onto the counters or the board)
    fxa.style.clipPath = `inset(${ar.top.toFixed(1)}px ${(W - ar.left - ar.width).toFixed(1)}px ${(H - ar.top - ar.height).toFixed(1)}px ${ar.left.toFixed(1)}px round 16px)`;
    board.invalidate();
    fitBank(true);
    st.layout();
    gl?.layout();
    drawActors();
    board.render(state, glyphs());
    if (!drag) renderTray();
    updateCoach(); // 'short' may have just changed: the coach line moves in or out of the HUD
  };

  // ---------------------------------------------------------------- actors
  let heroPose: Pose = 'battle';
  /** Tallest a sprite may be: it stands below the HUD row (cached), never up under the names and bars. */
  // a short arena (320x568 phones) has no slack: the sprites use every pixel under the intent strip, a plume or a hood may tuck behind it
  // elsewhere the feet stand 4% above the arena's edge, and that lift counts too (a boss's art has open sky above its head, so it keeps its size)
  const spriteRoom = () => (arenaH < 200 ? Math.max(40, arenaH * 0.958 - (hudH || 0)) : Math.max(arenaH * 0.42, arenaH * (encounter.enemy.boss ? 1 : 0.958) - (hudH || 0) - 4));
  const drawHero = (pose: Pose = heroPose) => {
    heroPose = pose;
    const want = Math.min(arenaH * 0.62, spriteRoom());
    let tall = want;
    let rig = buildRig({ hero: heroId, skin, weapon: weapon.id, family: weapon.family, pose, height: want, breathe: pose === 'battle' });
    // a pose with a raised arm (victory) has a taller box than its body height: scale it back so it still stands below the strip
    const got = parseFloat(rig.style.height) || want;
    if (got > want + 1) tall = (want * want) / got;
    if (got > want + 1) rig = buildRig({ hero: heroId, skin, weapon: weapon.id, family: weapon.family, pose, height: (want * want) / got, breathe: pose === 'battle' });
    heroBox.replaceChildren(heroShadow, heroAura, rig);
    Object.assign(rig.style, { left: '0', bottom: '0', top: 'auto' });
    heroBox.style.width = rig.style.width;
    heroBox.style.height = rig.style.height;
    gl?.hero({ hero: heroId, skin, weapon: weapon.id, family: weapon.family, pose, height: tall });
  };
  /** Foe sprite height: its usual share of the arena, but never tall enough to rise under the HUD row. */
  const foeHeight = () => `${Math.round(Math.min(arenaH * (encounter.enemy.boss ? 0.72 : 0.6), spriteRoom()))}px`;
  const drawFoe = () => {
    const boss = !!encounter.enemy.boss;
    const key = state.enemy.id === 'c1_bell_tyrant' && state.enemy.phase > 0 && img('enemy_c1_bell_tyrant_p2') ? 'enemy_c1_bell_tyrant_p2' : enemyArtKey(state.enemy.id);
    foeImg.src = img(key);
    foeImg.style.filter = enemyTint(state.enemy.id); // Frostforge: borrowed enemy sprites carry a colour grade
    foeImg.style.height = foeHeight();
    foeBox.classList.toggle('elite', state.enemy.id.endsWith('_elite'));
    foeBox.dataset.variant = /_(initiate|acolyte|recruit|warden)(_elite)?$/.exec(state.enemy.id)?.[1] ?? '';
    foeBox.classList.toggle('phase2', state.enemy.phase > 0 && key === enemyArtKey(state.enemy.id));
    // later boss phases keep a lasting arena accent (ember rim), so the change reads after the banner
    arena.classList.toggle('boss-late', boss && state.enemy.phase > 0);
    updateArmorVisual(false);
    gl?.foe({ key, height: parseFloat(foeImg.style.height) || arenaH * 0.6, filter: foeImg.style.filter || VARIANT_GRADE[foeBox.dataset.variant ?? ''] || (foeBox.classList.contains('phase2') ? 'hue-rotate(-12deg) saturate(1.3) drop-shadow(0 0 10px rgba(255,120,60,.6))' : ''),
      boss, alive: state.enemy.hp > 0, elite: foeBox.classList.contains('elite'), exposed: foeBox.classList.contains('exposed'), crack: armorStage() });
  };
  const drawActors = () => { drawHero(); drawFoe(); renderPlates(); };

  /** Armor cracks in visible stages as the meter depletes; the core is exposed once broken (or in a later boss phase). */
  let crackStage = 0;
  const armorStage = () => {
    const e = state.enemy;
    if (e.maxArmor <= 0 || e.armorBroken) return 0;
    const r = e.armor / e.maxArmor;
    return r >= 1 ? 0 : r > 0.66 ? 1 : r > 0.33 ? 2 : 3;
  };
  const updateArmorVisual = (animate: boolean) => {
    const s = armorStage();
    if (animate && s > crackStage) { crack.classList.remove('flash'); void crack.offsetWidth; crack.classList.add('flash'); }
    crackStage = s;
    crack.dataset.stage = String(s);
    const e = state.enemy;
    foeBox.classList.toggle('exposed', (e.maxArmor > 0 && e.armorBroken) || (!!encounter.enemy.boss && e.phase > 0));
    gl?.armor(s, foeBox.classList.contains('exposed'));
  };

  /** The attack that is coming, as the loudest thing on screen: big damage number, hit rhythm, interrupt bolt. */
  const renderIntent = () => {
    const it = state.enemy.intent;
    if (foeLosesMove(state) && state.enemy.hp > 0) {
      // the move is gone (Freeze, Tusk Charge, an armor break): say so where the attack stood
      const why = foeStatus(state, 'frozen') ? 'Frozen' : foeStatus(state, 'stunned') ? 'Stunned' : 'Cancelled';
      intentEl.className = 'intent calm lost';
      intentEl.setAttribute('aria-label', `${why}: the foe loses ${it.name}`);
      intentEl.replaceChildren(h('div', { class: 'ihead' }, h('i', { class: 'igem k-charge', 'aria-hidden': 'true' }, why === 'Frozen' ? glyph('frost') : svg(ICONS.hourglass, 'ico')), h('span', { class: 'ilost' }, why)), h('div', { class: 'iname struck' }, it.name));
      return;
    }
    const heavy = it.damage > 0 && (it.damage >= state.maxHp * 0.2 || it.hits > 1 || (it.tempo ?? 1) > 1.05);
    const intentText = it.damage > 0 ? `${it.damage} damage${it.hits > 1 ? ` in ${it.hits} hits` : ''} after guard` : 'no attack';
    const rhythm = it.hits > 1 ? h('span', { class: 'hits', 'aria-hidden': 'true' }, h('span', { class: 'rhythm' }, ...Array.from({ length: it.hits }, () => h('i'))), `×${it.hits}`) : null;
    const tags: Node[] = [];
    if (it.status) tags.push(h('span', { class: `tag st-${it.status}` }, STATUS_LABEL[it.status]));
    if ((it.tempo ?? 1) > 1.05) tags.push(h('span', { class: 'tag' }, 'Slow'));
    if ((it.tempo ?? 1) < 0.95) tags.push(h('span', { class: 'tag' }, 'Fast'));
    // foe mechanics: each tag has its own glyph so it reads without colour
    if (it.barrier) tags.push(h('span', { class: 'tag mech m-barrier', title: 'Barrier: absorbs part of your next strike unless you break armor' }, svg(ICONS.shield, 'ico'), `Barrier ${it.barrier}`));
    if (it.stones) tags.push(h('span', { class: 'tag mech m-stone', title: 'Drops stones that need two clears' }, '▣', ` Stones ×${it.stones}`));
    if (it.hex) tags.push(h('span', { class: 'tag mech m-hex', title: 'Hexes your fullest row next tray' }, svg(ICONS.eye, 'ico'), 'Hex'));
    if (it.heal) tags.push(h('span', { class: 'tag mech m-mend', title: 'Heals itself unless interrupted' }, svg(ICONS.heart, 'ico'), `Mend ${it.heal}`));
    if (it.siphon && elementsOn(encounter)) tags.push(h('span', { class: 'tag mech m-siphon', title: 'Drains your fullest element meter' }, svg(ICONS.bolt, 'ico'), `Siphon ${it.siphon}`));
    if (it.cleanse && foeStatus(state, 'burn')) tags.push(h('span', { class: 'tag mech m-cleanse', title: 'Shakes off your Burn' }, svg(ICONS.heart, 'ico'), 'Cleanse'));
    if (it.windup) tags.push(h('span', { class: 'tag mech m-windup', title: 'Charging a big hit for next turn' }, svg(ICONS.hourglass, 'ico'), 'Windup'));
    // icon language: sword = a plain hit, claw = a flurry, skull = a crushing or cursing blow, shield = a guarded stance, hourglass = it only charges
    const danger = it.damage > 0 && (it.damage >= state.maxHp * 0.3 || it.damage >= state.hp);
    const kind = it.damage <= 0 ? (it.status ? 'skull' : (it.name.toLowerCase().match(/guard|brace|shield|ward/) || it.barrier ? 'ward' : 'charge')) : danger ? 'skull' : it.hits > 1 ? 'claw' : 'sword';
    intentEl.className = (danger ? 'danger ' : '') + 'intent' + (it.damage <= 0 ? ' calm' : '') + (heavy ? ' heavy' : '') + (it.interruptible ? ' interruptible' : '') + (state.enemy.hp <= 0 ? ' gone' : '');
    intentEl.setAttribute('aria-label', `Enemy intent: ${it.name}, ${intentText}${it.interruptible ? ', interruptible' : ''}${it.barrier ? `, barrier ${it.barrier}` : ''}${it.stones ? `, drops ${it.stones} stones` : ''}${it.hex ? ', hexes a row' : ''}${it.heal ? `, heals ${it.heal}` : ''}${it.windup ? ', winding up' : ''}`);
    // 'Next:' what the foe will do after this attack (core provides it); a short tick when it changes
    const nx = state.enemy.nextIntent;
    // B4: no 'Next:' word (an arrow glyph says it), so the move names get the room; the current name never yields to it
    const nextText = nx ? `${nx.name}${nx.damage > 0 ? ` ${nx.damage}${nx.hits > 1 ? `×${nx.hits}` : ''}` : ''}` : '';
    const nextChip = nx ? h('div', { class: 'inext', title: `Next: ${nextText}`, 'aria-label': `Next intent: ${nx.name}${nx.damage > 0 ? `, ${nx.damage} damage` : ''}` },
      h('i', { class: 'inx-arrow', 'aria-hidden': 'true', html: NEXT_ARROW }), h('span', { class: 'inx-name' }, nx.name), nx.damage > 0 ? h('b', { class: 'num' }, `${nx.damage}${nx.hits > 1 ? `×${nx.hits}` : ''}`) : null) : null;
    intentEl.replaceChildren(
      h('div', { class: 'ihead' }, h('i', { class: `igem k-${kind}`, 'aria-hidden': 'true' }, svg(ICONS[kind === 'claw' ? 'thorn' : kind === 'skull' ? 'skull' : kind === 'ward' ? 'shield' : kind === 'charge' ? 'hourglass' : 'swords'], 'ico')), it.damage > 0 ? h('b', { class: 'dmg num' + (state.enemy.chilledFrom && state.enemy.chilledFrom > it.damage ? ' chilled' : '') }, state.enemy.chilledFrom && state.enemy.chilledFrom > it.damage ? h('s', null, String(state.enemy.chilledFrom)) : null, String(it.damage)) : h('span', { class: 'muted' }, 'No attack'), rhythm,
        it.interruptible ? h('span', { class: 'int', title: 'Interruptible: breaking armor cancels it' }, svg(ICONS.bolt, 'ico')) : null),
      h('div', { class: 'iname' }, it.name), ...(tags.length ? [h('div', { class: 'itags' }, ...tags)] : []), ...(nextChip ? [nextChip] : []));
    // the next chip yields first: name hidden when the strip is tight, the whole chip when even that does not fit
    if (nextChip) requestAnimationFrame(() => {
      if (!nextChip.isConnected) return;
      nextChip.classList.remove('tight', 'gone');
      const nm = nextChip.querySelector('.inx-name') as HTMLElement | null;
      if (nm && nm.scrollWidth > nm.clientWidth + 1) nextChip.classList.add('tight');
      if (nextChip.scrollWidth > nextChip.clientWidth + 1) nextChip.classList.add('gone');
    });
    if (nextChip && nextText !== shownNext && shownNext !== '' && !reduced()) { sfx('nextChip'); void anim(nextChip, [{ transform: 'translateY(4px) scale(.85)', opacity: 0 }, { transform: 'scale(1.08)', opacity: 1, offset: 0.6 }, { transform: 'none' }], { duration: 260, easing: 'ease-out' }); }
    shownNext = nextText;
  };
  /** Once the strike has landed the ready surges are spent: the meters show what is left. */
  const surgesFired = () => !['placement', 'jam', 'strikeCue', 'strike'].includes(state.phase);
  let shownNext = '';
  /** What the ultimate left on the hero, shown as status gems: the reflect, the sure Perfects, the big next strike. */
  const ultBuffs = (): PlateStatus[] => [
    ...((state.reflect ?? 0) > 0 ? [{ id: 'mountain', label: ULTIMATES.bast.name, turns: 1, text: 'the next attack is blocked and thrown back' }] : []),
    ...((state.surePerfects ?? 0) > 0 ? [{ id: 'gale', label: ULTIMATES.kite.name, turns: state.surePerfects!, text: `your next ${state.surePerfects === 1 ? 'strike is' : `${state.surePerfects} strikes are`} Perfect` }] : []),
    ...((state.strikeX ?? 0) > 1 ? [{ id: 'pounce', label: ULTIMATES.nyx.name, turns: 1, text: `your next strike hits ×${state.strikeX}` }] : []),
  ];

  const renderPlates = () => {
    const e = state.enemy;
    const boss = encounter.enemy.boss;
    const foeKey = state.enemy.id === 'c1_bell_tyrant' && state.enemy.phase > 0 && img('enemy_c1_bell_tyrant_p2') ? 'enemy_c1_bell_tyrant_p2' : enemyArtKey(state.enemy.id);
    plateHud.update({
      hero: { name: heroDef.name, art: img(`${heroId}_idle`), hp: state.hp, maxHp: state.maxHp, guard: flatGuard(state), incoming: state.phase === 'placement' || state.phase === 'strikeCue' || state.phase === 'strike' ? state.enemy.intent.damage : 0 },
      foe: { name: encounter.enemy.name, art: img(foeKey), tint: enemyTint(state.enemy.id), hp: e.hp, maxHp: e.maxHp, boss: !!boss, elite: e.id.endsWith('_elite'), thresholds: boss?.thresholds ?? [], phase: e.phase, phases: boss?.phases.length ?? 1, armor: e.armor, maxArmor: e.maxArmor, armorBroken: e.armorBroken, weak: elementsOn(encounter) ? weaknessOf(encounter, e.phase) : null },
      statuses: [...state.statuses.map((x) => ({ id: x.id, label: STATUS_LABEL[x.id], turns: x.turns, text: STATUS_TEXT[x.id] })), ...ultBuffs()],
    });
    setHeartbeat(state.hp > 0 && state.hp < state.maxHp * 0.3 && state.enemy.hp > 0 ? 1 - state.hp / (state.maxHp * 0.3) * 0.9 : 0);
    const extras: Node[] = [];
    if (e.shielded) extras.push(h('span', { class: 'tag shield' }, svg(ICONS.shield, 'ico'), 'Shielded −50%'));
    for (const x of e.statuses ?? []) if (x.id === 'burn' || x.id === 'chill') extras.push(foeChip(x, (t) => { sfx('tap'); chipTip(t); }));
    if (e.stance) extras.push(h('span', { class: 'tag stance' }, `Favors ${e.stance}`));
    if (e.enraged) extras.push(h('span', { class: 'tag enraged' }, svg(ICONS.skull, 'ico'), 'Enraged'));
    floorTags.replaceChildren(...extras);
    renderIntent();
    coachScan();
    if (foeImg.getAttribute('src')) foeImg.style.height = foeHeight();
  };

  // ---------------------------------------------------------------- bank / tray / ability
  let pending: { strike: number; guard: number; dmg: number; notes: string[] } | null = null;
  /** Keystone Maul bonus guard (tracked apart from natural guard; expires after the enemy response). */
  const bonusGuardOf = (s: CombatState) => Math.max(0, (s.bank as { bonusGuard?: number }).bonusGuard ?? 0);
  /** Guard shown on the Guard counter: natural (capped) + ability guard, without the Keystone bonus chip. */
  const baseGuard = (s: CombatState) => flatGuard(s) - bonusGuardOf(s);
  /** Oathblade pending bank, usable on the next turn's first natural clear. */
  const wardenOf = (s: CombatState) => { const w = (s as { wardenBank?: { units: number; turn: number } | null }).wardenBank; return w && w.units > 0 ? w : null; };
  let shownBank = { strike: state.bank.strikeUnits, guard: baseGuard(state), bonus: bonusGuardOf(state) };
  /** Attack and Guard counters are built once and updated in place: a drag-target change only touches a few text nodes. */
  const mkPill = (icon: keyof typeof ICONS, label: string, cls: string) => {
    const b = h('b', { class: 'num' }, '0');
    const em = h('em', { class: 'num' });
    const ring = svg('<svg viewBox="0 0 36 36" xmlns="http://www.w3.org/2000/svg"><circle class="rt" cx="18" cy="18" r="16" pathLength="100"/><circle class="rf" cx="18" cy="18" r="16" pathLength="100"/></svg>', 'ring');
    const node = h('div', { class: `pill ${cls}` }, h('i', { class: 'pgem' }, ring, svg(ICONS[icon], 'ico')), h('span', null, label), b, em);
    return { node, b, em, v: -1, add: -1, rf: ring.querySelector('.rf') as SVGElement, timer: 0, rv: -1 };
  };
  const atkP = mkPill('swords', 'Attack', 'atk');
  atkP.node.append(pendEl);
  const grdP = mkPill('shield', 'Guard', 'grd');
  // tap the Attack / Guard counter (or the damage readout): "How your damage is built", worked on the current tray
  const openDamageHelp = (tab: 'attack' | 'guard') => {
    if (busy || committing || drag || paused || selectMode || timing || exiting || state.phase !== 'placement') return;
    sfx('tap');
    openDamageSheet({ state, weapon, hero: heroId, attackMultiplier: ctx.attackMultiplier ?? 1, tab });
  };
  for (const [p, tab] of [[atkP, 'attack'], [grdP, 'guard']] as const) {
    p.node.setAttribute('role', 'button'); p.node.setAttribute('tabindex', '0'); p.node.setAttribute('aria-haspopup', 'dialog'); p.node.title = 'How your damage is built';
    p.node.addEventListener('click', () => openDamageHelp(tab));
    p.node.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDamageHelp(tab); } });
  }
  let chipKey = '\u0000';
  /** Placement streak: consecutive placements that each cleared at least one line (resets on a miss and every tray). */
  let streak = 0;
  let shownStreak = 0;
  /** Combo heat: the board rim warms as consecutive clearing placements stack (static box-shadow tiers, no animation cost). */
  const setCombo = () => {
    const lvl = streak >= 5 ? 5 : streak >= 4 ? 4 : streak >= 3 ? 3 : streak >= 2 ? 2 : 0;
    if (mid.dataset.combo !== String(lvl)) {
      mid.dataset.combo = String(lvl);
      if (lvl >= 3 && !reduced()) { floatText(lvl >= 5 ? `Streak ×${streak}! Unstoppable` : `Streak ×${streak}!`, bank, 'perk combo'); }
    }
  };
  const syncPill = (p: ReturnType<typeof mkPill>, v: number, add: number) => {
    if (p.v !== v) {
      window.clearTimeout(p.timer);
      const from = p.v;
      p.v = v;
      if (from >= 0 && v > from && v - from <= 12 && !reduced()) {
        // count up to the new value (a few quick steps), the pill's own bump lands with it
        let i = from;
        const step = () => { i++; p.b.textContent = String(i); if (i < v) p.timer = window.setTimeout(step, 55); };
        step();
      } else p.b.textContent = String(v);
      p.node.classList.toggle('armed', v >= 1);
    }
    if (p.add !== add) { p.em.textContent = add ? `+${add}` : ''; p.node.classList.toggle('adding', add > 0); p.add = add; }
  };
  /** Meter ring around a counter's gem: Attack = share of the foe's HP the banked damage would take, Guard = share of the announced hit it stops. */
  const setRing = (p: ReturnType<typeof mkPill>, f: number) => {
    const q = Math.round(Math.max(0, Math.min(1, f)) * 50) / 50;
    if (q === p.rv) return;
    p.rv = q;
    p.rf.style.strokeDashoffset = String(100 - q * 100);
    p.node.classList.toggle('full', q >= 1);
  };
  const renderBank = () => {
    const b = state.bank;
    const guard = baseGuard(state);
    const bonus = bonusGuardOf(state);
    const ward = wardenOf(state);
    syncPill(atkP, b.strikeUnits, pending?.strike ?? 0);
    syncPill(grdP, guard, pending?.guard ?? 0);
    setForecast(pending?.dmg ?? 0);
    showNotes(pending?.notes ?? []);
    setRing(grdP, state.enemy.intent.damage > 0 ? flatGuard(state) / state.enemy.intent.damage : 0);
    // Perk chips: tap (or click) for a one-line explainer; rebuilt only when their content changes
    const key = [bonus, ward ? `${ward.units}:${ward.turn === state.turn}` : '', weapon.family, state.hammerCharges, b.hammerReleased, b.chain, b.spearAwarded, b.spearRow, b.spearCol, streak, surgesFired() ? '' : (b.surges ?? []).map((x) => x.element).join(), b.reaction ?? ''].join('|');
    let bonusChip: HTMLElement | null = null;
    let streakChip: HTMLElement | null = null;
    if (key !== chipKey) {
      chipKey = key;
      const chip = (cls: string, explain: string, ...body: (Node | null)[]) => h('button', { class: `pill mini ${cls}`, type: 'button', 'aria-label': explain,
        onclick: (ev: Event) => { ev.stopPropagation(); sfx('tap'); chipTip(explain); } }, ...body);
      const lbl = (t: string) => h('span', { class: 'lbl' }, t);
      const kids: Node[] = [atkP.node, grdP.node];
      // elements ready this turn: their glyphs and what they do (the reaction's name when two meet)
      const sg = surgesFired() ? [] : b.surges ?? [];
      if (sg.length) kids.push(chip(`surge-chip el-${sg[sg.length - 1].element}${b.reaction ? ' rx' : ''}`, surgeSay(sg, b.reaction), h('span', { class: 'sc-g', 'aria-hidden': 'true' }, ...sg.map((x) => glyph(x.element))), h('span', { class: 'sc-t' }, b.reaction ? REACTIONS[b.reaction].name : ELEMENTS[sg[0].element].effect)));
      // Keystone Maul: a separate bonus-guard chip (steel and gold, dashed), never merged into the Guard counter
      bonusChip = bonus > 0 ? chip('bonus-guard', `Bonus guard +${bonus}: above the guard cap, expires after this enemy response.`,
        svg(ICONS.shield, 'ico'), h('b', { class: 'num' }, `+${bonus}`), lbl('extra guard'), svg(ICONS.info, 'ico tipdot')) : null; // B9: says what it is, and shows it can be tapped
      if (bonusChip) kids.push(bonusChip);
      // Oathblade: banked Attack carried to the next turn
      const wardChip = ward ? chip('warden-bank' + (ward.turn === state.turn ? ' live' : ''),
        ward.turn === state.turn ? `Banked Attack +${ward.units}: added to your first clear this turn.` : `Banked Attack +${ward.units}: added to your first clear next turn, lost if unused.`,
        svg(ICONS.swords, 'ico'), h('b', { class: 'num' }, `+${ward.units}`), h('span', { class: 'when' }, ward.turn === state.turn ? 'now' : 'next')) : null;
      if (wardChip) kids.push(wardChip);
      if (weapon.family === 'hammer' && weapon.trait !== 'maul_two_line_guard') { // Keystone Maul stores no charge (core skips it)
        const spent = b.hammerReleased && state.hammerCharges === 0;
        kids.push(chip(spent ? 'done' : '', `Hammer charge ${state.hammerCharges} of ${HAMMER_MAX_CHARGES}: a placement that clears nothing charges it; your next clear releases it for +1 Attack, once per tray.`,
          svg(ICONS.bolt, 'ico'), h('b', { class: 'num' }, `${state.hammerCharges}/${HAMMER_MAX_CHARGES}`), lbl('charge')));
      }
      if (weapon.family === 'twin' && b.chain > 0) kids.push(chip('', `Chain ${b.chain}: clear on back-to-back placements; the 2nd and 3rd clears add +1 Attack each.`, h('span', null, 'Chain'), h('b', { class: 'num' }, String(b.chain))));
      if (weapon.family === 'spear') kids.push(chip(b.spearAwarded ? 'done' : '', `Clear a row and a column in one tray for +1 Attack.${b.spearAwarded ? ' Earned this tray.' : ''}`, h('span', null, `${b.spearRow ? '✓' : '–'}Row ${b.spearCol ? '✓' : '–'}Col`)));
      // streak: only from the second clearing placement in a row; its glow escalates
      if (encounter.combo && streak >= 1) {
        // combo meter: three pips, one per clearing piece of this tray; the third pays +1 Attack
        const n = Math.min(3, streak);
        streakChip = chip(`combo s${n}${n >= 3 ? ' paid' : ''}`, n >= 3 ? 'Combo ×3: every piece of this tray cleared a line, +1 Attack.' : `Combo ×${n}: clear a line with every piece of this tray for +1 Attack.`,
          h('span', { class: 'pips', 'aria-hidden': 'true' }, ...[1, 2, 3].map((k) => h('i', { class: k <= n ? 'on' : '' }))), h('b', { class: 'num' }, `×${n}`), lbl(n >= 3 ? '+1' : 'combo'));
        kids.push(streakChip);
      } else if (streak >= 2) {
        streakChip = h('div', { class: `pill mini streak s${Math.min(streak, 5)}`, role: 'status', 'aria-label': `Streak of ${streak} clearing placements` }, h('span', { class: 'flame', 'aria-hidden': 'true' }), h('b', { class: 'num' }, `×${streak}`), lbl('streak'));
        kids.push(streakChip);
      }
      bank.replaceChildren(...kids);
    }
    fitBank();
    // counter feedback: each committed increase bumps its counter exactly once
    const bump = (n: HTMLElement) => anim(n, [{ transform: 'scale(1)' }, { transform: 'scale(1.16)', offset: 0.35 }, { transform: 'scale(1)' }], { duration: T.counter, easing: 'ease-out' });
    if (b.strikeUnits > shownBank.strike) void bump(atkP.node);
    if (guard > shownBank.guard) void bump(grdP.node);
    if (bonusChip && bonus > shownBank.bonus && !reduced()) void anim(bonusChip, [{ transform: 'scale(.4)', opacity: 0 }, { transform: 'scale(1.15)', opacity: 1, offset: 0.6 }, { transform: 'scale(1)' }], { duration: T.counter + 60, easing: 'ease-out' });
    if (streakChip && streak > shownStreak && !reduced()) void anim(streakChip, [{ transform: 'scale(.5)', opacity: 0 }, { transform: 'scale(1.25)', opacity: 1, offset: 0.55 }, { transform: 'scale(1)' }], { duration: 260, easing: 'ease-out' });
    // the chip expires after the response: a short fade where it stood
    if (!bonusChip && !chipKeyHasBonus() && shownBank.bonus > 0 && !reduced()) expireChip('+' + shownBank.bonus);
    shownBank = { strike: b.strikeUnits, guard, bonus };
    shownStreak = streak;
    if (elementsOn(encounter)) rails.update(state.elements?.charge, surgesFired() ? [] : (b.surges ?? []).map((x) => x.element));
    updatePending();
  };
  const chipKeyHasBonus = () => bonusGuardOf(state) > 0;

  /**
   * The Attack / Guard row never runs off the screen: when chips, forecasts and three-digit damage meet, it packs in steps
   * (labels go first, then pips and arrows, then the combo chip). Measured once per change, in the frame it changed.
   */
  let fitKey = '', fitRaf = 0;
  const fitBank = (force = false) => {
    const key = `${chipKey}|${String(state.bank.strikeUnits).length}|${String(baseGuard(state)).length}|${pending?.strike ?? 0}|${pending?.guard ?? 0}|${String(pendShown + (pending?.dmg ?? 0)).length}|${pendEl.classList.contains('on')}`;
    if (key === fitKey && !force) return;
    fitKey = key;
    pendNum.style.minWidth = `${String(pendShown + (pending?.dmg ?? 0)).length}ch`; // room for the final number while it counts up
    if (fitRaf) return;
    fitRaf = requestAnimationFrame(() => {
      fitRaf = 0;
      const last = bank.lastElementChild as HTMLElement | null;
      if (!last) return;
      const room = bank.clientWidth - 6;
      for (let step = 0; step <= 5; step++) {
        if (step) bank.dataset.fit = String(step); else delete bank.dataset.fit;
        // an unfitted row overflows both sides evenly, so its width is what counts
        const kids = [...bank.children].filter((c) => (c as HTMLElement).offsetWidth > 0) as HTMLElement[];
        if (!kids.length || kids[kids.length - 1].offsetLeft + kids[kids.length - 1].offsetWidth - kids[0].offsetLeft + 14 <= room) break; // 14: the first emblem stands out of its pill, plus air on both sides
      }
    });
  };

  /** While a piece hovers over a drop, the damage readout shows the strike it would make (it turns red when that would finish the foe). */
  let foreShown = 0;
  const setForecast = (dmg: number) => {
    if (dmg === foreShown) return;
    foreShown = dmg;
    pendEl.classList.toggle('fore', dmg > 0);
    pendEl.classList.toggle('on', dmg > 0 || pendShown > 0);
    pendEl.classList.toggle('kill', dmg > 0 && pendShown + dmg >= state.enemy.hp);
    setPendText(pendShown + dmg);
  };
  /** What else the drop would do (armor break, a reaction, a perk): one line on the arena floor above the counters, never over the board. */
  const noteLine = h('div', { class: 'drop-notes', 'aria-hidden': 'true' });
  arena.appendChild(noteLine);
  let notesKey = '';
  const showNotes = (notes: string[]) => {
    const key = notes.join('|');
    if (key === notesKey) return;
    notesKey = key;
    if (notes.length) noteLine.replaceChildren(...notes.map((n) => h('span', null, n.replace(/: \+(\d+) Attack$/, ' +$1'))));
    noteLine.classList.toggle('on', notes.length > 0);
  };

  // ---- pending damage readout (arena): the committed Attack total expressed as damage, ticking up per clear
  let pendShown = 0;
  let pendTimer = 0;
  /** Damage the banked Attack would deal with no timing bonus (core preview), shown while a strike is still ahead. */
  const damageOf = (st: CombatState) => {
    if (st.bank.strikeUnits <= 0) return 0;
    if (st.phase !== 'placement' && st.phase !== 'strikeCue' && st.phase !== 'strike') return 0;
    try { return previewStrike(st, ctx, 'miss').damage; } catch { return 0; }
  };
  const pendingDamage = () => damageOf(state);
  const setPendText = (n: number) => { pendNum.textContent = String(n); setRing(atkP, n / Math.max(1, state.enemy.hp)); };
  let pendSteps: number[] = [], pendSpend = 0;
  const clearPendSteps = () => { for (const t of pendSteps) window.clearTimeout(t); pendSteps = []; };
  /**
   * `delay` lets the number land when the arcs from the board arrive. The count-up eases out (fast start, settles on the
   * total), the pill pops harder for a bigger gain, runs hot (gold) at a quarter of the foe's HP and flares when the
   * banked Attack would finish it.
   */
  const updatePending = (delay = 0) => {
    const target = pendingDamage();
    if (target === pendShown) return;
    window.clearTimeout(pendTimer); window.clearTimeout(pendSpend); clearPendSteps();
    const from = pendShown;
    pendShown = target;
    pendEl.classList.remove('spend');
    pendEl.classList.toggle('on', target > 0);
    fitBank();
    const hp = Math.max(1, state.enemy.hp), wasLethal = pendEl.classList.contains('lethal');
    pendEl.classList.toggle('hot', target >= hp * 0.25);
    pendEl.classList.toggle('lethal', target >= hp);
    if (target <= 0 || target < from || reduced()) { setPendText(target); return; }
    const gain = target - from, steps = Math.min(9, gain), dur = Math.min(340, 150 + gain * 14);
    const run = () => {
      for (let i = 1; i <= steps; i++) pendSteps.push(window.setTimeout(() => setPendText(Math.round(from + (gain * i) / steps)), dur * (1 - Math.pow(1 - i / steps, 2))));
      pendEl.style.setProperty('--k', Math.min(1, (gain / hp) * 5).toFixed(2));
      pendEl.classList.remove('tick'); void pendEl.offsetWidth; pendEl.classList.add('tick');
      if (target >= hp && !wasLethal) { sfx('dmgTally', { n: 3 }); buzz(12); }
    };
    if (delay > 0) pendTimer = window.setTimeout(run, delay); else run();
  };
  /** The strike lands: the readout empties into the hit (a quick swell and fade, then it is gone). */
  const spendPending = () => {
    window.clearTimeout(pendTimer); window.clearTimeout(pendSpend); clearPendSteps();
    pendShown = 0; setRing(atkP, 0);
    if (!pendEl.classList.contains('on') || reduced()) { pendEl.classList.remove('on', 'tick', 'spend', 'hot', 'lethal'); return; }
    pendEl.classList.remove('tick'); pendEl.classList.add('spend');
    pendSpend = window.setTimeout(() => pendEl.classList.remove('on', 'spend', 'hot', 'lethal'), 190);
  };

  const renderTray = () => {
    const slotW = ((trayBox.w || trayEl.clientWidth) - 16) / 3;
    const slotH = (trayBox.h || trayEl.clientHeight) - 8;
    let legal = 0, stuck = 0, pieces = 0;
    trayEl.replaceChildren(...state.tray.map((p, i) => {
      const slot = h('div', { class: 'slot' + (p ? '' : ' empty') + (selectMode?.kind === 'swap' && selectMode.picks.includes(i) ? ' picked' : ''), 'data-slot': String(i), role: 'button', 'aria-label': p ? `Piece ${i + 1}` : 'Placed' });
      if (p) {
        const { rows, cols } = pieceDims(p);
        const cell = Math.min((slotW - 18) / Math.max(cols, 3), (slotH - 9) / Math.max(rows, 2.5), board.cell * 0.72);
        const pe = pieceEl(p, cell, Math.max(2, cell * 0.08), glyphs());
        if (state.phase === 'placement') {
          const n = anchorsForSlot(state, i).length;
          pieces++; legal += n;
          if (!n) { slot.classList.add('nofit'); stuck++; }
        }
        slot.appendChild(pe);
        // The whole slot (one third of the tray, no overlap with neighbours) is the hit region.
        slot.addEventListener('pointerdown', (e) => onPiecePointerDown(e, i, slot));
      }
      return slot;
    }));
    updateJam();
  };

  /**
   * Jam warning (UI only): when few legal placements remain, the board border warms to amber and then red and
   * a 'Board filling' hint pulses. Pure presentation: the core decides the actual jam.
   */
  const jamHint = h('div', { class: 'jam-hint', role: 'status' }, 'Board filling');
  mid.appendChild(jamHint);
  let jamLevel = 0;
  const updateJam = () => {
    // the core says how close the board is to jamming; the hint counts the legal moves that are left
    const risk = state.phase === 'placement' ? jamRisk(state) : 'none';
    const lvl = risk === 'high' ? 2 : risk === 'low' ? 1 : 0;
    const left = lvl ? legalPlacements(state).reduce((a, b) => a + b, 0) : 0;
    const text = lvl === 2 ? (left <= 1 ? 'Almost no moves' : `Only ${left} moves left`) : 'Board filling';
    if (lvl === jamLevel && text === jamHint.textContent) return;
    if (lvl > jamLevel && !reduced()) buzz(lvl === 2 ? [20, 40, 20] : 10);
    jamLevel = lvl;
    board.el.classList.toggle('jam-low', lvl === 1);
    board.el.classList.toggle('jam-crit', lvl === 2);
    jamHint.classList.toggle('show', lvl > 0);
    jamHint.classList.toggle('crit', lvl === 2);
    jamHint.textContent = text;
  };

  const abilityBtn = h('button', { class: 'btn ability', type: 'button' });
  foot.appendChild(abilityBtn);
  /** The ultimate's slot beside the hero skill: it charges in place and becomes the big ULTIMATE button (no layout shift). */
  const ultBtn = new UltButton(heroId, img(`${heroId}_idle`), () => void onUltimate(), () => reduced());
  foot.appendChild(ultBtn.el);
  /** The four element meters in the gutters beside the board. */
  const rails = new ElementRails(() => {
    if (busy || committing || drag || paused || selectMode || timing || exiting || state.phase !== 'placement') return;
    sfx('tap');
    openElementSheet({ charge: state.elements?.charge, armed: (state.bank.surges ?? []).map((x) => x.element), effect: (id) => surgeNow(state, ctx, id), foe: encounter.enemy.name, arena: arenaOf(encounter, state.enemy.phase), reaction: state.bank.reaction });
  }, () => reduced());
  mid.append(rails.left, rails.right);
  const renderFoot = () => {
    const ab = HERO_ABILITY[heroId];
    const ready = abilityReady(state);
    const ic = svg(ICONS[ABILITY_ICON[ab.id] ?? 'shield'], 'ico');
    const statusBlocked = ab.id === 'ward' && !state.enemy.intent.status;
    const usable = ready && state.phase === 'placement' && !statusBlocked && !busy;
    // the hero skill, not 'end turn': its name, what it does, and its state in its own badge (Ready / recharging)
    const stateText = ready ? (statusBlocked ? 'No status' : 'Ready') : `${state.abilityCooldown} turn${state.abilityCooldown === 1 ? '' : 's'}`;
    abilityBtn.replaceChildren(ic, h('span', { class: 'ab-name' }, ab.label), h('small', { class: 'ab-what' }, ABILITY_SHORT[ab.id]), h('em', { class: 'ab-state' + (ready && !statusBlocked ? ' on' : '') }, stateText));
    abilityBtn.setAttribute('aria-label', `Hero skill ${ab.label}: ${heroDef.ability.description} ${ready ? (statusBlocked ? 'Needs a status attack.' : 'Ready.') : `Ready in ${stateText}.`}`);
    abilityBtn.classList.toggle('disabled', !usable);
    abilityBtn.classList.toggle('long', ab.label.length > 6);
    abilityBtn.classList.toggle('coach-pulse', abilityLessonTurn === state.turn && !store.save.flags['tut:ability']);
    abilityBtn.setAttribute('aria-disabled', String(!usable));
    const uOn = ultOn(encounter), eOn = elementsOn(encounter);
    foot.classList.toggle('has-ult', uOn);
    ultBtn.el.hidden = !uOn;
    if (uOn) ultBtn.update(state.ult ?? 0, (state.phase === 'placement' || state.phase === 'jam') && !busy);
    rails.left.hidden = rails.right.hidden = !eOn;
  };
  abilityBtn.addEventListener('click', () => onAbility());

  const renderAll = () => { board.render(state, glyphs()); renderBank(); if (!drag) renderTray(); renderFoot(); renderPlates(); renderTop(); updateCoach(); updateArmorVisual(false); };

  let topKey = '';
  const renderTop = () => {
    const title = climb ? climb.title : league ? league.title : practice ? `Practice • ${weapon.name}` : trial ? `Trial • ${trial.def.title}` : challenge ? `Challenge • ${challenge.def.title}` : mission ? `${mission.chapter}-${mission.index} ${mission.name}` : 'Battle';
    const sub = !sandbox && mission && mission.encounters.length > 1 ? `Fight ${encIndex + 1}/${mission.encounters.length} • Turn ${state.turn}` : `Turn ${state.turn}`;
    // trials: a persistent goal chip (turn budget or counter) replaces the plain turn count
    const goal = trial ? trialGoalStatus(trial.id, runStats, state.turn) : null;
    const cgoal = challenge ? challengeGoalStatus(challenge.id, runStats) : null;
    // rebuilt only when something it shows changed (not on every placement)
    const key = [title, sub, goal?.label, goal?.done, goal?.impossible, cgoal?.label, cgoal?.done].join('|');
    if (key === topKey) return;
    topKey = key;
    const pauseBtn = iconBtn('pause', 'Pause', () => openPause(), 'sm');
    const line = goal
      ? h('small', { class: 'cb-sub' }, trial!.def.title, ' ', h('span', { class: 'trial-goal' + (goal.impossible ? ' lost' : goal.done ? ' met' : ''), role: 'status', 'aria-label': `Trial goal: ${trial!.def.goal} ${goal.label}` }, goal.label))
      : cgoal
        ? h('small', { class: 'cb-sub' }, `Turn ${state.turn} `, h('span', { class: 'trial-goal' + (cgoal.done ? ' met' : ''), role: 'status', 'aria-label': `Mastery goal: ${challenge!.def.masteryGoal.text} ${cgoal.label}` }, cgoal.label))
        : h('small', { class: 'cb-sub' }, title, ' • ', sub);
    top.replaceChildren(climb ? climbFightTray(climb.run, () => !timing && !paused) : h('span', { style: { width: '44px' } }), h('div', { class: 'cb-title' + (noteEl.classList.contains('show') ? ' has-note' : '') }, line, coach, noteEl), pauseBtn);
  };

  // ---------------------------------------------------------------- Perfect chain (feedback only: no damage bonus, balance unchanged)
  /**
   * Consecutive Perfect grades across strikes AND guard pulses in this fight; any other grade resets it. The meter sits
   * in the hero's plate row (empty unless a status is on), shows from x2, and its glow escalates in tiers
   * (x2 mint, x3 gold, x5 ember, x8 radiant). Presentation only: nothing here reads or writes the combat state.
   */
  let perfectChain = 0;
  let chainTimer = 0;
  const chainTier = (n: number) => (n >= 8 ? 4 : n >= 5 ? 3 : n >= 3 ? 2 : n >= 2 ? 1 : 0);
  const paintChain = () => {
    const n = perfectChain;
    chainEl.classList.remove('broke');
    if (n < 2) { chainEl.className = 'chain'; chainEl.removeAttribute('aria-label'); chainEl.replaceChildren(); return; }
    chainEl.className = `chain on t${chainTier(n)}`;
    chainEl.setAttribute('role', 'status');
    chainEl.setAttribute('aria-label', `Perfect chain of ${n}`);
    chainEl.replaceChildren(h('i', { class: 'flame', 'aria-hidden': 'true' }), h('b', { class: 'num' }, `×${n}`), h('small', null, 'Perfect'));
  };
  const noteGrade = (g: TimingGrade) => {
    const prev = perfectChain;
    window.clearTimeout(chainTimer);
    if (g === 'perfect') {
      perfectChain++;
      paintChain();
      if (perfectChain >= 2) {
        sfx('streakFlame', { n: perfectChain }); buzz(perfectChain >= 5 ? [10, 20, 10] : 8);
        if (!reduced()) void anim(chainEl, [{ transform: 'scale(.6)', opacity: 0.4 }, { transform: 'scale(1.3)', opacity: 1, offset: 0.5 }, { transform: 'scale(1)' }], { duration: 300, easing: 'cubic-bezier(.3,1.4,.5,1)' });
        if ([3, 5, 8, 12, 16, 20].includes(perfectChain) && state.enemy.hp > 0) floatText(`Perfect chain ×${perfectChain}!`, bank, 'perk combo');
      }
    } else if (prev > 0) {
      perfectChain = 0;
      if (prev >= 2) { chainEl.classList.add('broke'); chainTimer = window.setTimeout(paintChain, reduced() ? 120 : 420); } else paintChain();
    }
  };

  // ---------------------------------------------------------------- coach (tutorial)
  const coachMsg = (): string => {
    const f = store.save.flags;
    const t = encounter.tutorial;
    if (selectMode?.kind === 'breakout') return `Breakout: tap a 2×2 area to clear it (${breakoutCost(state) ? breakoutCost(state) + ' HP' : 'free this time'}).`;
    if (selectMode?.kind === 'lantern') return 'Lantern: tap up to 2 tiles to remove them, then confirm.';
    if (selectMode?.kind === 'swap') return 'Swap: tap a piece in your tray to replace it with a 2-cell bar.';
    if (state.phase !== 'placement') return '';
    if (trial && state.turn <= 2) return `Goal: ${trial.def.goal}`;
    if (t === 'place' && !f['tut:place']) {
      if (state.turn === 1 && state.bank.placements === 0) return 'Drag a piece onto the board. Fill a whole row to clear it.';
      if (state.turn === 1) return 'Each cleared line banks an Attack. Place all three pieces to strike.';
      if (state.turn === 2) return 'Columns count too. Clear 2+ lines with one piece for a bonus Attack.';
      if (state.turn === 3) return 'No piece fits? Breakout clears a 2×2 area once a fight, for 15% HP.';
    }
    if (t === 'twin' && !f['tut:twin']) {
      // the twin lesson only makes sense with a twin weapon; otherwise teach the equipped weapon's perk
      if (weapon.family === 'twin' && state.turn <= 2) return `${weapon.name}: clear on back-to-back placements. The 2nd and 3rd clears add +1 Attack.`;
      if (state.turn === 1) return `${weapon.name}: ${weapon.description.replace(/^[^.]*\.\s*/, '')}`;
    }
    if (t === 'strike' && !f['tut:strike'] && state.turn === 1) return state.bank.placements === 0 ? COACH.attackVsGuard : COACH.openSheet;
    if (t === 'defense' && !f['tut:defense'] && state.turn === 1) return COACH.armor;
    rails.left.classList.remove('teach'); rails.right.classList.remove('teach'); ultBtn.el.classList.remove('teach');
    if (mission) {
      // Ascendant lessons: elements (1-3), then the foe's weakness, then the ultimate (1-4). Each shows for one turn, once.
      if (elementsOn(encounter)) {
        const armed = !!state.bank.surges?.length;
        const m = (armed ? lesson('surge', COACH.surge) : '') || lesson('elements', COACH.elements) || (f['tut:surge'] && !armed && state.bank.placements === 0 && weaknessOf(encounter, state.enemy.phase) ? lesson('weak', COACH.weak) : '');
        if (m) { if (m === COACH.elements) { rails.left.classList.add('teach'); rails.right.classList.add('teach'); } return m; }
      }
      if (ultOn(encounter)) { const m = ultimateReady(state) ? lesson('ultReady', COACH.ultReady) : lesson('ult', COACH.ult); if (m) { ultBtn.el.classList.add('teach'); return m; } }
    }
    // the bottom button, explained once (from the first real fight's second tray): a hero skill, never 'end turn'
    if (!f['tut:ability'] && !sandbox && !trial && t !== 'place') {
      if (abilityLessonTurn >= 0 && state.turn !== abilityLessonTurn) { store.setFlag('tut:ability'); return ''; }
      if (state.turn >= 2 && abilityReady(state)) {
        abilityLessonTurn = state.turn;
        const ab = HERO_ABILITY[heroId];
        return `${ab.label} (bottom button): ${ABILITY_SHORT[ab.id]} this turn, then it recharges. It never ends your turn.`;
      }
    }
    return '';
  };
  /** A one-turn lesson: the first turn it is asked for shows it, any later turn marks it learned. */
  const lessonAt = new Map<string, string>();
  const lesson = (key: string, msg: string): string => {
    const flag = `tut:${key}`, now = `${encIndex}:${state.turn}`;
    if (store.save.flags[flag]) return '';
    const at = lessonAt.get(key);
    if (at !== undefined && at !== now) { store.setFlag(flag); return ''; }
    lessonAt.set(key, now);
    return msg;
  };
  /** Turn the one-time hero skill lesson showed on (-1: not yet). */
  let abilityLessonTurn = -1;
  /** The tutorial line sits on the arena floor, under the intent chip: dark plum and gold, never over a bar or the chip. */
  let coachText = '';
  const updateCoach = () => {
    const m = coachMsg();
    // a very small screen with larger text has no room for a HUD line without covering the characters: the lesson is a notice instead
    const cramped = false;
    if (m !== coachText) { coachText = m; coach.textContent = m; if (cramped && m) note(m); }
    abilityBtn.classList.toggle('coach-pulse', abilityLessonTurn === state.turn && !store.save.flags['tut:ability'] && !!m);
    const was = coach.classList.contains('show');
    coach.classList.toggle('show', !!m && !cramped);
    if (was !== (!!m && !cramped)) { layout(); }
  };

  // ---------------------------------------------------------------- drag & drop
  let drag: { pointerId: number; cancel: () => void } | null = null;

  const onPiecePointerDown = (e: PointerEvent, slot: number, slotEl: HTMLElement) => {
    if (selectMode?.kind === 'swap') { e.preventDefault(); onSwapPick(slot); return; }
    if (busy || committing || drag || paused || selectMode || state.phase !== 'placement') return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const p = state.tray[slot];
    if (!p) return;
    e.preventDefault();
    const src = slotEl.querySelector('.piece') as HTMLElement;
    const sr = src.getBoundingClientRect();
    board.measure(); // one layout read per drag; pointermove then only does arithmetic
    const k = board.screenScale(); // client px per local px
    const er = el.getBoundingClientRect();
    const toLocal = (x: number, y: number) => ({ x: (x - er.left) / k, y: (y - er.top) / k });
    const float = pieceEl(p, board.cell, board.gap, glyphs());
    float.classList.add('floating', 'lifted');
    const fw = parseFloat(float.style.width), fh = parseFloat(float.style.height);
    // grab offset: the same relative point of the piece stays under the finger
    const gx = Math.min(1, Math.max(0, (e.clientX - sr.left) / sr.width)) * fw;
    const gy = Math.min(1, Math.max(0, (e.clientY - sr.top) / sr.height)) * fh;
    // constant lift above the finger (touch / pen); a mouse cursor does not hide the piece
    const lift = e.pointerType === 'mouse' ? 0 : Math.round(Math.max(board.cell * 1.2, 46));
    fx.appendChild(float);
    src.style.opacity = '0.25';
    sfx('blockLift'); buzz(8);
    mid.classList.add('dragging');
    const anchorList = anchorsForSlot(state, slot);
    const previews = new Map<number, PlacementPreview>();
    const projected = new Map<number, number>();
    let target: number | null = null;
    /** Magnet: the nearest legal anchor within SNAP_R cells pulls the ghost in; the current target is sticky (STICK) so it never flickers between two near-equal cells. */
    const SNAP_R = 0.95, STICK = 0.22;
    const srcL = localRect(src);
    const startScale = srcL.width / fw;
    let pos = { x: 0, y: 0 };
    // the piece leans with its horizontal velocity (individual `rotate` property: compositor only, eases back when the finger pauses)
    let tiltSeen = false, tiltT = 0;
    const placeFloat = (x: number, y: number) => {
      const dx = x - pos.x;
      pos = { x, y };
      float.style.transform = `translate(${x}px, ${y}px)`;
      if (reduced()) return;
      if (tiltSeen) float.style.rotate = `${Math.max(-7, Math.min(7, dx * 0.7)).toFixed(1)}deg`;
      tiltSeen = true;
      window.clearTimeout(tiltT);
      tiltT = window.setTimeout(() => { float.style.rotate = '0deg'; }, 70);
    };
    const p0 = toLocal(e.clientX, e.clientY);
    // pick-up: from the tray slot to the lifted position (60–90 ms)
    // pick-up: grows from the tray size with a small overshoot (the shadow comes from .lifted)
    anim(float, [{ transform: `translate(${srcL.left}px, ${srcL.top}px) scale(${startScale})` }, { transform: `translate(${p0.x - gx}px, ${p0.y - gy - lift}px) scale(1.07)`, offset: 0.7 }, { transform: `translate(${p0.x - gx}px, ${p0.y - gy - lift}px) scale(1)` }], { duration: T.pickup + 25, easing: 'ease-out' });

    const move = (cx: number, cy: number) => {
      const l = toLocal(cx, cy);
      const left = l.x - gx, topY = l.y - gy - lift;
      placeFloat(left, topY); // follows the finger exactly; the magnet below is a separate eased offset
      // the piece's top-left cell corner in client coordinates
      const g = board.gridFromPoint(er.left + left * k, er.top + topY * k);
      let row = Math.round(g.fy), col = Math.round(g.fx);
      const dist = (a: number) => Math.hypot(g.fx - (a % 8), g.fy - Math.floor(a / 8));
      let pick = -1, bd = Infinity;
      for (const a of anchorList) { const d = dist(a); if (d < bd) { bd = d; pick = a; } }
      if (bd > SNAP_R) pick = -1;
      if (target !== null && target !== pick) {
        const dt = dist(target);
        if (dt <= SNAP_R + STICK && (pick === -1 || dt <= bd + STICK)) pick = target;
      }
      if (pick >= 0) {
        if (target !== pick) {
          target = pick;
          let pv = previews.get(pick);
          if (!pv) { pv = previewPlacement(state, ctx, slot, pick); previews.set(pick, pv); }
          // damage this placement would put in the Attack bank (same core maths as the strike readout), cached per cell
          let dmg = projected.get(pick);
          if (dmg === undefined) {
            dmg = 0;
            if (pv.strikeGain > 0) { try { const rs = place(state, ctx, slot, pick); if (!rs.error) dmg = Math.max(0, damageOf(rs.state) - pendingDamage()); } catch { dmg = 0; } }
            projected.set(pick, dmg);
          }
          board.showGhost(pv.cells, true, p.color, pv.rows, pv.cols, pv.clearedCells);
          pending = { strike: pv.strikeGain, guard: pv.guardGain, dmg, notes: pv.perkPreview.map((x) => x.label) };
          renderBank(); rails.ghost(pv.charge, pv.fills);
          float.classList.remove('invalid');
          float.classList.add('snapped');
          sfx('tick'); buzz(4); // a tick under the finger each time the ghost snaps to a new cell
          if (pv.rows.length + pv.cols.length > 0) sfx('blockShimmer', { n: pv.rows.length + pv.cols.length });
        }
      } else {
        if (target !== null) { pending = null; renderBank(); float.classList.remove('snapped'); }
        target = null;
        const near = g.fx > -2 && g.fx < 9 && g.fy > -2 && g.fy < 9;
        float.classList.toggle('invalid', near);
        if (near) board.showLooseGhost(row, col, p); else board.clearGhost();
      }
      // magnet: a snapped piece leans a quarter of the way into its seat
      if (!reduced()) float.style.translate = target === null ? '0 0' : `${(((target % 8) - g.fx) * board.pitch * 0.26).toFixed(1)}px ${((Math.floor(target / 8) - g.fy) * board.pitch * 0.26).toFixed(1)}px`;
    };
    move(e.clientX, e.clientY);

    const pid = e.pointerId;
    const onMove = (ev: PointerEvent) => { if (ev.pointerId === pid) move(ev.clientX, ev.clientY); };
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      board.clearGhost();
      pending = null;
      mid.classList.remove('dragging');
    };
    const returnHome = (ms: number, bounce = false) => {
      const back = localRect(src);
      float.style.translate = '0 0';
      const done = () => {
        float.remove(); src.style.opacity = ''; renderBank(); if (drag === handle) drag = null;
        // recovery: the slot acknowledges the returned piece once
        const slotEl = src.closest('.slot');
        if (slotEl && !reduced()) { slotEl.classList.remove('recover'); void (slotEl as HTMLElement).offsetWidth; slotEl.classList.add('recover'); }
      };
      if (reduced()) { done(); return; }
      // an invalid drop shakes once in place (a tiny "no"), then springs home
      const tr = (dx: number) => `translate(${pos.x + dx}px, ${pos.y}px)`;
      const shakeNo = bounce ? anim(float, [{ transform: tr(0) }, { transform: tr(-7) }, { transform: tr(6) }, { transform: tr(-3.5) }, { transform: tr(0) }], { duration: 150, easing: 'ease-out' }) : Promise.resolve();
      void shakeNo.then(() => anim(float, [{ transform: `translate(${pos.x}px, ${pos.y}px)` }, { transform: `translate(${back.left}px, ${back.top}px) scale(${startScale})` }], { duration: ms, easing: bounce ? 'cubic-bezier(.3,1.25,.5,1)' : 'cubic-bezier(.3,.6,.4,1)' })).then(done);
    };
    const finish = (cancelled: boolean) => {
      cleanup();
      if (!cancelled && target !== null) {
        // drop: the lifted piece settles into the snapped cells while the commit (synchronous) lands underneath
        const cellPx = { x: 0, y: 0 };
        if (!reduced()) { const bd = localRect(board.el); cellPx.x = bd.left + board.borderLeft + board.pad + (target % 8) * board.pitch; cellPx.y = bd.top + board.borderTop + board.pad + Math.floor(target / 8) * board.pitch; }
        const from = pos;
        if (reduced()) float.remove();
        else { float.classList.remove('lifted', 'snapped'); window.clearTimeout(tiltT); float.style.rotate = '0deg'; float.style.translate = '0 0'; void anim(float, [{ transform: `translate(${from.x}px, ${from.y}px) scale(1)` }, { transform: `translate(${cellPx.x}px, ${cellPx.y}px) scale(1.04)`, offset: 0.7 }, { transform: `translate(${cellPx.x}px, ${cellPx.y}px) scale(1)`, opacity: 0.2 }], { duration: 90, easing: 'ease-out' }).then(() => float.remove()); }
        drag = null;
        commitPlace(slot, target);
      } else {
        if (!cancelled) { sfx('invalid'); buzz([12, 30, 12]); }
        returnHome(cancelled ? T.cancelReturn : T.invalidReturn + 40, !cancelled);
      }
    };
    const onUp = (ev: PointerEvent) => { if (ev.pointerId === pid) { if (ev.clientX || ev.clientY) move(ev.clientX, ev.clientY); finish(false); } };
    const onCancel = (ev: PointerEvent) => { if (ev.pointerId === pid) finish(true); };
    const handle = { pointerId: pid, cancel: () => finish(true) };
    drag = handle;
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  };
  /** Blur, backgrounding and system gestures: return the piece, consume nothing, leave no ghost. */
  const cancelDrag = () => { if (drag && !committing) drag.cancel(); };

  // ---------------------------------------------------------------- committing actions
  /** Commits synchronously and deterministically; decorative effects finish on their own. */
  const commitPlace = (slot: number, index: number) => {
    if (committing || busy) return;
    committing = true;
    const prevBoard = state.board.slice();
    const prevCharges = state.hammerCharges;
    const color = state.tray[slot]?.color ?? 1;
    // read layout once, before any write below; every effect after this point only writes
    let geo: { atk: Rect; grd: Rect; board: Rect; foe: Rect } | null = null;
    try {
      if (previewPlacement(state, ctx, slot, index).clearedCells.length && !reduced()) {
        const [atk, grd, bd, foe] = localRects([atkP.node, grdP.node, board.el, foeImg]);
        geo = { atk, grd, board: bd, foe };
      }
    } catch { geo = null; }
    const res = place(state, ctx, slot, index);
    if (res.error) { committing = false; sfx('invalid'); renderTray(); return; }
    state = res.state;
    peakStreak = Math.max(peakStreak, state.clearStreak ?? 0);
    track(res.events);
    const placed = res.events.find((e) => e.type === 'placed') as Extract<CombatEvent, { type: 'placed' }> | undefined;
    const clears = res.events.filter((e) => e.type === 'cleared') as Array<Extract<CombatEvent, { type: 'cleared' }>>;
    for (const c of clears) if (c.rows.length + c.cols.length >= 2) tally.multiClears.push(c.rows.length + c.cols.length);
    persist();
    board.render(state, glyphs());
    if (placed) board.placeFx(placed.cells.filter((i) => state.board[i]), { reduced: reduced(), lowFx: fxLow, shake: store.save.settings.shake });
    sfx('place'); sfx('blockThud', { n: placed?.cells.length ?? 3 }); buzz(10);
    streak = clears.length ? streak + 1 : 0;
    setCombo();
    clearedBy = {};
    for (const c of clears) for (const i of c.cells) { const id = ELEMENT_IDS[((placed?.cells.includes(i) ? color : prevBoard[i]) || 0) - 1]; if (id) (clearedBy[id] ??= []).push(i); }
    if (clears.length) playClears(clears, (i) => (placed?.cells.includes(i) ? color : prevBoard[i]), geo, placed?.cells);
    for (const e of res.events) {
      if (e.type !== 'perk') continue;
      const kind = perkKind(e);
      if (kind === 'lance') lanceToArmor(clears.flatMap((c) => c.cells), geo);
      if (kind === 'lance' || kind === 'maul' || kind === 'warden_use') sfx('perk');
      // perk labels float from the counters, never over the board (the timing scale replaces the board region)
      floatText(e.label, bank, kind === 'maul' ? 'perk bonus' : kind?.startsWith('warden') ? 'perk warden' : 'perk');
    }
    for (const e of res.events) {
      // the release itself is announced by its perk label ("Release 1 charge: +1 Attack")
      if (e.type === 'hammerCharge' && e.charges > 0 && weapon.trait !== 'maul_two_line_guard') floatText(e.charges > prevCharges ? `Hammer charged ${e.charges}/${HAMMER_MAX_CHARGES}` : `Hammer charge full ${e.charges}/${HAMMER_MAX_CHARGES}`, bank, 'perk');
    }
    const wardenUsed = res.events.some((e) => e.type === 'perk' && perkKind(e) === 'warden_use');
    if (wardenUsed) wardenFly();
    specialsFx(res.events, placed?.cells ?? [], clears.length > 0, geo);
    renderBank(); renderTray(); renderFoot(); renderPlates(); renderTop(); updateCoach();
    if (clears.length) updatePending(reduced() ? 0 : 340); // the readout ticks as the arcs land
    committing = false;
    if (state.phase !== 'placement') {
      // final-piece handoff: let the clear sweep land, then the timing cue takes over (fresh touch required)
      busy = true;
      renderFoot();
      void wait(reduced() ? 40 : clears.length ? T.clear + 70 * Math.min(3, clears.reduce((n, c) => n + c.rows.length + c.cols.length, 0) - 1) : T.handoff).then(() => { busy = false; void afterAction(); });
    }
  };

  /**
   * Board specials after a placement: gem / heart payouts fly from their cell, stones shake as they crack, the
   * combo meter pays out with a rising triad, and a placement that leaves a line one socket short gets a soft blip.
   */
  const specialsFx = (events: CombatEvent[], placedCells: number[], cleared: boolean, geo: { atk: Rect; grd: Rect; board: Rect; foe: Rect } | null) => {
    const red = reduced();
    for (const e of events) {
      if (e.type === 'gem') {
        sfx('gemPop');
        if (e.kind === 'heart' && e.heal > 0) dmgPop({ kind: 'heal', amount: e.heal, max: state.maxHp }, 'hero');
        else if (geo && !red) sparkTo([e.index, e.index], geo.atk, geo.board, fxLow ? 1 : 4, 'multi');
      }
      if (e.type === 'stoneCrack') {
        sfx('stoneCrack'); buzz(15);
        if (!red) for (const i of e.cells) { const c = board.cells[i]; c.classList.remove('crack'); void c.offsetWidth; c.classList.add('crack'); }
      }
      if (e.type === 'combo' && e.units > 0) window.setTimeout(() => sfx('comboPay'), 200);
      if (e.type === 'charge') chargeFx(e.gains, e.filled, geo?.board ?? null);
      if (e.type === 'ultReady') { window.setTimeout(() => sfx('ultReady'), 260); haptic('ultReady'); }
      if (e.type === 'combo' && e.n === 2 && !encounter.tutorial) coachOnce('combo', COACH.combo);
      if (e.type === 'boardClear') coachOnce('boardClear', COACH.boardClear);
    }
    if (!cleared && placedCells.length) {
      // near miss: the piece left a row or column one socket short
      const b = state.board, res = state.reserved;
      const short: number[] = [];
      const lines = new Set<string>();
      for (const i of placedCells) { lines.add(`r${Math.floor(i / 8)}`); lines.add(`c${i % 8}`); }
      for (const l of lines) {
        const k = Number(l.slice(1));
        const idx = Array.from({ length: 8 }, (_, j) => (l[0] === 'r' ? k * 8 + j : j * 8 + k));
        const empty = idx.filter((i) => !b[i] || res.includes(i));
        if (empty.length === 1 && !res.includes(empty[0])) short.push(empty[0]);
      }
      if (short.length) {
        sfx('nearMiss');
        if (!red) for (const i of short) { const c = board.cells[i]; c.classList.remove('nearpulse'); void c.offsetWidth; c.classList.add('nearpulse'); }
      }
    }
  };

  /** Cleared tiles feed their meters: a spark or two in the element's colour; a meter that fills rings out. */
  const chargeFx = (gains: Partial<Record<ElementId, number>>, filled: readonly ElementId[], bd: Rect | null) => {
    if (bd && !reduced() && !fxLow) {
      const ids = ELEMENT_IDS.filter((id) => gains[id]);
      const at = localRects(ids.map((id) => rails.socket(id)));
      ids.forEach((id, k) => sparkTo(lastClearOf(id), at[k], bd, filled.includes(id) ? 3 : 1, `el-${id}`));
    }
    // the clear speaks in the element it fed most (two when they are close)
    const fed = ELEMENT_IDS.filter((id) => (gains[id] ?? 0) > 0).sort((a, b) => (gains[b] ?? 0) - (gains[a] ?? 0));
    const lines = Math.max(1, Math.round(fed.reduce((n, id) => n + (gains[id] ?? 0), 0) / 8));
    fed.slice(0, fed[1] && (gains[fed[1]] ?? 0) >= (gains[fed[0]] ?? 0) * 0.8 ? 2 : 1).forEach((id, k) => window.setTimeout(() => sfx('elementClear', { el: id, n: k ? 1 : lines }), 40 + k * 90));
    if (filled.length) window.setTimeout(() => { sfx('meterFull'); if (filled.length > 1 || state.bank.reaction) sfx('comboPay'); haptic('meter'); }, reduced() ? 0 : 240);
  };
  /** Cells of the last clear that held an element's colour (where its sparks start). */
  let clearedBy: Partial<Record<ElementId, number[]>> = {};
  const lastClearOf = (id: ElementId) => clearedBy[id] ?? [];

  /** Rarity colours for clear sparkle accents (tier 3+ always burns ember-white). */
  const RARITY_TINT: Record<string, string> = { common: '#eef5fc', rare: '#8fcbff', epic: '#d6a4ff', legendary: '#ffc56a', mythic: '#ff8aa4', hot: '#ffd2b0' };
  /**
   * The clear: sweep + pop + shards on the board, a board nudge scaled by lines, a callout, the streak, sound and
   * haptics, and arcs of sparks that fly to the Attack counter (and the readout) so each clear visibly feeds the strike.
   */
  const playClears = (clears: Array<Extract<CombatEvent, { type: 'cleared' }>>, colorOf: (i: number) => number, geo: { atk: Rect; grd: Rect; board: Rect; foe: Rect } | null, from?: number[]) => {
    const red = reduced();
    const total = clears.reduce((n, c) => n + c.rows.length + c.cols.length, 0);
    const tier = Math.max(1, Math.min(4, total));
    const tint = total >= 3 ? RARITY_TINT.hot : RARITY_TINT[(weapon as { rarity?: string }).rarity ?? 'common'] ?? RARITY_TINT.common;
    // the energy lands on the counter's emblem; the counter answers with a small pump, at most one every 90 ms
    const seat = (q: Rect) => ({ x: q.left + Math.min(q.width, q.height) / 2, y: q.top + q.height / 2 });
    const pumped = { attack: 0, guard: 0 };
    const onCanvas = !!geo && !red && board.burstClear(clears.flatMap((c) => c.cells), colorOf, {
      rows: clears.flatMap((c) => c.rows), cols: clears.flatMap((c) => c.cols), lines: total, streak, placed: from, lowFx: fxLow, boardClear: isBoardEmpty(state.board),
      attack: seat(geo.atk), guard: clears.some((c) => c.guard > 0) ? seat(geo.grd) : null,
      onArrive: (kind) => {
        const now = performance.now();
        if (now - pumped[kind] < 90) return;
        pumped[kind] = now;
        (kind === 'attack' ? atkP : grdP).node.animate([{ scale: '1' }, { scale: String(1.05 + 0.012 * tier), offset: 0.35 }, { scale: '1' }], { duration: 200, easing: 'ease-out' });
      },
    });
    if (!onCanvas) for (const c of clears) {
      const lines = c.rows.length + c.cols.length;
      board.flashClear(c.cells, colorOf, c.rows, red ? T.clearReduced : T.clear, { cols: c.cols, lines, tint, reduced: red, lowFx: fxLow, maxShards: fxLow ? 6 : undefined });
      if (geo) {
        // arcs: Attack always, Guard when the clear added guard; more of them for bigger clears (a third of them on a struggling device)
        sparkTo(c.cells, geo.atk, geo.board, fxLow ? 2 : Math.min(8, 3 + lines * 2), lines >= 2 ? 'multi' : '');
        if (c.guard > 0) sparkTo(c.cells.slice().reverse(), geo.grd, geo.board, fxLow ? 1 : Math.min(5, 2 + lines), 'guard');
      }
    }
    watchFrames(red ? 500 : 1100);
    sfx('clearTier', { n: tier, step: Math.max(0, streak - 1) }); if (!red) window.setTimeout(() => sfx('crystalShatter', { n: tier }), 60); haptic(total >= 4 ? 'clear4' : total === 3 ? 'clear3' : total === 2 ? 'clear2' : 'clear1');
    vo(isBoardEmpty(state.board) ? 'ann_clear' : total >= 4 ? 'ann_quad' : total === 3 ? 'ann_triple' : total === 2 ? 'ann_double' : '');
    if (streak >= 2) window.setTimeout(() => sfx('comboTick', { n: streak }), 120);
    board.tierFx(clears.flatMap((c) => c.cells), total, { reduced: red, lowFx: fxLow, flash: store.save.settings.flash });
    if (isBoardEmpty(state.board)) {
      // perfect clear: nothing left on the board (presentation only; the core is unchanged)
      board.perfectFx({ reduced: red, lowFx: fxLow, flash: store.save.settings.flash });
      window.setTimeout(() => sfx('blockPerfect'), 150);
      if (geo && !red) callout(4, [27, 28, 35, 36], geo.board, encounter.combo ? `BOARD CLEAR +${BOARD_CLEAR_UNITS}` : 'PERFECT CLEAR');
    }
    if (red) return;
    board.nudge(total, !store.save.settings.shake);
    if (total >= 2 && !fxLow) board.multiAccent(total);
    if (total >= 2 && geo) callout(total, clears.flatMap((c) => c.cells), geo.board);
  };

  /** 'DOUBLE' / 'TRIPLE' / 'QUAD': Cinzel gold, bigger per tier. Over the board, or in the arena lane when the timing panel is about to take the board. */
  const callout = (lines: number, cells: number[], bd: Rect, label?: string) => {
    if (!label && !CALLOUT[Math.min(4, lines)]) return;
    // over the board while placing; in the arena-wide lane once the timing panel is about to take the board
    lanes.push(state.phase !== 'placement' ? 'centre' : 'board', { pri: label ? 60 : 40 + lines, hold: 640 + lines * 60, maxWait: 500, key: label ? 'perfect' : 'callout', waitFor: state.phase !== 'placement' ? ['foe', 'hero'] : [], run: () => showCallout(lines, cells, bd, label) });
  };
  const showCallout = (lines: number, cells: number[], bd: Rect, label?: string): HTMLElement | void => {
    const txt = label ?? CALLOUT[Math.min(4, lines)];
    if (!txt) return;
    let x = 0, y = 0;
    for (const i of cells) { const c = board.localCenter(i); x += c.x; y += c.y; }
    x = bd.left + board.borderLeft + x / cells.length;
    y = bd.top + board.borderTop + y / cells.length;
    const final = state.phase !== 'placement';
    if (final) { x = (laneBox.left + laneBox.right) / 2; y = laneBox.top + (laneBox.bottom - laneBox.top) * 0.35; }
    const f = h('div', { class: `callout t${Math.min(4, lines)}${label ? ' pc' : ''}`, 'aria-hidden': 'true', style: { left: `${x}px`, top: `${y}px` } }, txt);
    (final ? fxa : fx).appendChild(f);
    // a clear on the top rows must not rise over the counters above the board: keep the whole word on the board
    if (!final) {
      f.style.top = `${Math.max(y, bd.top + board.borderTop + f.offsetHeight * 0.8)}px`;
      // the whole pop stays between the element meters: the word is shrunk to the board if it must be, then kept inside it (it scales up to 1.3)
      const room = bd.width - 8;
      if (f.offsetWidth * 1.3 > room) f.style.fontSize = `${(parseFloat(getComputedStyle(f).fontSize) * room / (f.offsetWidth * 1.3)).toFixed(1)}px`;
      const half = Math.min(room, f.offsetWidth * 1.3) / 2;
      f.style.left = `${Math.min(bd.left + bd.width - 4 - half, Math.max(bd.left + 4 + half, x))}px`;
    }
    void anim(f, [{ transform: 'translate(-50%,-50%) scale(.4)', opacity: 0 }, { transform: 'translate(-50%,-62%) scale(1.3)', opacity: 1, offset: 0.2 },
      { transform: 'translate(-50%,-70%) scale(1)', opacity: 1, offset: 0.6 }, { transform: 'translate(-50%,-110%) scale(1)', opacity: 0 }], { duration: 860 + lines * 60, easing: 'ease-out' }).then(() => f.remove());
    return f;
  };

  /** Phase runner: runs each non-placement phase once, in order; re-entrant calls are ignored. */
  let running = false;
  const afterAction = async () => {
    if (running || exiting) return;
    running = true;
    try {
      for (let guard = 0; guard < 50 && !exiting; guard++) {
        renderAll();
        const before = state.phase;
        const turn = state.turn;
        switch (state.phase) {
          case 'strikeCue': case 'strike': await runStrike(); break;
          case 'defenseCue': case 'defense': await runDefense(); break;
          case 'enemyResolve': await runEnemyResolve(); break;
          case 'transition': await runEndTurn(); break;
          case 'jam': runJam(); return;
          case 'victory': await onEncounterWon(); break;
          case 'defeat': await onDefeat(); return;
          default: return;
        }
        if (state.phase === before && state.turn === turn) return; // nothing advanced (rejected action): stop
      }
    } finally {
      running = false;
      if (!exiting) renderAll();
    }
  };

  // ---------------------------------------------------------------- timing: green success scale
  interface TimingEls {
    btn: HTMLButtonElement; scale: HTMLElement; track: HTMLElement; cursor: HTMLElement; hold: HTMLElement; wait: HTMLElement; result: HTMLElement; pulses: HTMLElement; sw: SweepScale; holdText: string; idle: boolean;
    card: HTMLElement; num: HTMLElement; sheen: HTMLElement; halo: HTMLElement; flash: HTMLElement; rip: HTMLElement; chain: HTMLElement; segs: HTMLElement[]; cx: HTMLElement; haloKey: string; haloAnim: Animation | null; shown: number; chainN: number; bl: number; bw: number; ro: ResizeObserver | null;
  }
  let timingEls: TimingEls | null = null;
  let countTimer = 0;

  const CHAIN_SEGS = 5;
  /** The Perfect-chain meter in the card: segments fill gold with a pop, the multiplier glows from x2, a break drains it. */
  const paintChainMeter = (els: TimingEls, popped = false) => {
    const n = perfectChain, prev = els.chainN;
    if (n === prev && !popped) return;
    els.chainN = n;
    els.segs.forEach((s, i) => s.classList.toggle('on', i < n));
    els.cx.textContent = n >= 2 ? `×${n}` : '';
    els.chain.classList.toggle('hot', n >= 2);
    els.chain.classList.toggle('blaze', n >= 4);
    els.chain.setAttribute('aria-label', n >= 2 ? `Perfect chain of ${n}` : 'Perfect chain: none yet');
    if (n > prev && !reduced()) {
      const seg = els.segs[Math.min(n, CHAIN_SEGS) - 1];
      if (seg) void anim(seg, [{ transform: 'scale(.4)' }, { transform: 'scale(1.55)', offset: 0.45 }, { transform: 'scale(1)' }], { duration: 320, easing: 'cubic-bezier(.2,.9,.3,1.2)' });
      if (n >= 2) void anim(els.cx, [{ transform: 'scale(.6)', opacity: 0.3 }, { transform: 'scale(1.35)', opacity: 1, offset: 0.5 }, { transform: 'scale(1)' }], { duration: 300, easing: 'ease-out' });
    }
  };

  const buildTimingPanel = (kind: 'strike' | 'defense', sess: TimingSession): TimingEls => {
    const v = timingView(sess, performance.now());
    const strike = kind === 'strike';
    // first time: a tiny coach (a bobbing caret over the Perfect band + one line); every time after: nothing extra
    const firstUse = strike ? !store.save.flags['tut:strike'] : !store.save.flags['tut:defense'];
    const sw = buildSweepScale({ good: v.good, perfect: v.perfect, label: 'Timing scale: tap when the cursor is over the bright bands. The cursor sweeps right, then back left.', coach: firstUse, cueMs: sess.cueMs });
    const { root: scale, track, cursor, hold, wait: waitEl, result } = sw;
    const intent = state.enemy.intent;
    const tpChip = (t: string, cls = '') => h('span', { class: `tp-chip${cls ? ' ' + cls : ''}` }, t);
    const chips: HTMLElement[] = [];
    if (strike) {
      chips.push(tpChip(weapon.name, 'wpn'), tpChip(`${DAMAGE_TERMS.attack} ×${state.bank.strikeUnits}`, 'atk')); // banked Attack, not the weapon's ATK stat
      if (weapon.family === 'hammer' && state.hammerCharges > 0) chips.push(tpChip(`Charge ${state.hammerCharges}`, 'perk'));
      else if (weapon.family === 'twin' && state.bank.chain > 0) chips.push(tpChip(`Chain ${state.bank.chain}`, 'perk'));
      // B8: the projected number already includes the shielded halving; say so on the card, so it matches the hit
      if (state.enemy.shielded) chips.push(tpChip('Shielded ½', 'shd'));
    } else {
      chips.push(tpChip(intent.name, 'wpn'), tpChip(`${DAMAGE_TERMS.guard} ${baseGuard(state) + bonusGuardOf(state)}`, 'atk'));
    }
    const dmg = pendingDamage();
    const safe = !strike && wardenGuardOnly();
    // the projected number shows at once (Strike: base damage before the timing bonus; Guard: the announced hit), never a 0 that waits for a count
    const target = strike ? (dmg || state.bank.strikeUnits) : safe ? 0 : intent.damage;
    const num = h('b', { class: 'tp-num display' }, String(target));
    const readLabel = strike ? (dmg ? 'damage' : DAMAGE_TERMS.attack.toLowerCase()) : safe ? 'safe' : `dmg · ${plural(Math.max(1, intent.hits), 'hit')}`;
    const read = h('div', { class: 'tp-read', 'aria-live': 'polite', 'aria-label': strike ? `${target} ${readLabel} before timing` : safe ? 'safe' : `${target} damage incoming in ${plural(Math.max(1, intent.hits), 'hit')}` }, num, h('small', null, readLabel));
    if (!reduced() && target > 0) void anim(num, [{ transform: 'scale(.7)', opacity: 0.4 }, { transform: 'scale(1.12)', opacity: 1, offset: 0.6 }, { transform: 'scale(1)' }], { duration: 260, easing: 'ease-out' });
    const medal = h('div', { class: 'tp-medal', 'aria-hidden': 'true' }, svg(ICONS[strike ? 'swords' : 'shield'], 'ico'));
    const segs = Array.from({ length: CHAIN_SEGS }, () => h('i'));
    const cx = h('b', { class: 'cx' });
    const chain = h('div', { class: 'tp-chain', role: 'status', title: 'Perfect chain' }, h('span', { class: 'segs' }, ...segs), cx);
    const head = h('div', { class: 'tp-head' }, medal, h('div', { class: 'tp-id' }, h('div', { class: 'tp-line' }, h('b', { class: 'tp-title display' }, strike ? 'Strike' : 'Guard'), chain), h('div', { class: 'tp-chips' }, ...chips)), read);
    // multi-hit Guard: one pip per pulse, filled gold / teal / grey as each lands (built once; drawTiming only flips classes)
    const pulses = h('div', { class: 'tpulses', 'aria-live': 'polite' });
    if (sess.pulses.length > 1) pulses.append(h('span', { class: 'tphit' }, `Hit 1/${sess.pulses.length}`), ...sess.pulses.map(() => h('i')));
    const hint = firstUse ? h('div', { class: 'thint first' }, strike ? 'Tap STRIKE when the cursor is in the lit band. The bright centre is Perfect.' : 'Tap GUARD in the lit band: Good blocks 25%, Perfect 50%.') : null;
    const sheen = h('i', { class: 'tp-sheen', 'aria-hidden': 'true' });
    const card = h('div', { class: `tp-card k-${strike ? 'strike' : 'guard'}` }, sheen, head, pulses, scale, hint);
    const icon = svg(ICONS[strike ? 'swords' : 'shield'], 'ico');
    const halo = h('i', { class: 'tb-halo', 'aria-hidden': 'true' });
    const flash = h('i', { class: 'tb-flash' }), rip = h('i', { class: 'tb-rip' });
    const btn = h('button', { class: `btn big wide tbtn ${strike ? 'gold' : 'guard'}`, type: 'button', 'aria-label': strike ? 'Strike' : 'Guard' },
      halo, h('span', { class: 'tb-clip', 'aria-hidden': 'true' }, h('i', { class: 'tb-dim' }), h('i', { class: 'tb-shine' }), flash, rip), icon, h('span', { class: 'tb-txt' }, strike ? 'Strike' : 'Guard'));
    btn.addEventListener('keydown', (ev) => { if (ev.key === ' ' || ev.key === 'Enter') { ev.preventDefault(); if (!ev.repeat) onTimingTap(ev); } });
    timingPanel.replaceChildren(card, h('div', { class: 'tp-fill' }), btn);
    timingPanel.classList.remove('hidden');
    if (!reduced()) { timingPanel.classList.remove('enter'); void timingPanel.offsetWidth; timingPanel.classList.add('enter'); }
    const els: TimingEls = { btn, scale, track, cursor, hold, wait: waitEl, result, pulses, sw, holdText: '', idle: false, card, num, sheen, halo, flash, rip, chain, segs, cx, haloKey: '', haloAnim: null, shown: target, chainN: -1, bl: 0, bw: 0, ro: null };
    // the button's box is cached when the observer reports it (layout is already clean then), so a tap never reads layout
    if (typeof ResizeObserver !== 'undefined') { els.ro = new ResizeObserver(() => { const r = btn.getBoundingClientRect(); els.bl = r.left; els.bw = r.width; }); els.ro.observe(btn); }
    paintChainMeter(els, true);
    sw.measure(); sw.place(v.cursor);
    return els;
  };

  /** Anticipation: the button's halo ramps up as the cursor nears the Perfect band and falls away after it. One opacity animation per pass,
   *  started on the pass change with its delay set to how far into the pass the cursor already is (so it is always in step with the sweep clock). */
  const syncHalo = (els: TimingEls, v: TimingView, sweepMs: number) => {
    const run = v.stage === 'sweep' && v.hold === null && !reduced();
    const key = run ? `${v.pulse}|${v.leg % 2}` : 'off';
    if (key === els.haloKey) return;
    els.haloKey = key;
    els.haloAnim?.cancel(); els.haloAnim = null;
    if (!run) return;
    const elapsed = Math.max(0, Math.min(1, v.leg % 2 === 0 ? v.cursor : 1 - v.cursor)) * sweepMs;
    els.haloAnim = els.halo.animate(
      [{ opacity: 0 }, { opacity: 0.04, offset: 0.2 }, { opacity: 0.3, offset: 0.37 }, { opacity: 0.85, offset: 0.46 }, { opacity: 1, offset: 0.5 }, { opacity: 0.85, offset: 0.54 }, { opacity: 0.3, offset: 0.63 }, { opacity: 0.04, offset: 0.8 }, { opacity: 0 }],
      { duration: sweepMs, delay: -elapsed, easing: 'linear', fill: 'both' });
  };
  /** The result moment, once per pulse: sound layers, haptics, light sweep, button flash, final damage and chain. */
  const resultFx = (els: TimingEls, kind: 'strike' | 'defense', g: TimingGrade) => {
    const strike = kind === 'strike';
    sfx(g === 'perfect' ? 'sweepPerfect' : g === 'good' ? 'sweepGood' : 'sweepMiss', { n: strike ? 1 : 2 });
    els.card.dataset.res = g;
    els.btn.dataset.res = g;
    els.haloAnim?.cancel(); els.haloAnim = null; els.haloKey = 'off';
    if (strike) {
      let fin = 0;
      if (pendingDamage() > 0) { try { fin = previewStrike(state, ctx, g).damage; } catch { fin = 0; } }
      window.clearTimeout(countTimer);
      if (fin > 0) { els.num.textContent = String(fin); els.num.dataset.g = g; }
    }
    if (reduced()) return;
    // the class-driven part (stamp, sparks, shards, ring) lands in this frame; the WAAPI layers start one frame later so the tap frame stays light
    requestAnimationFrame(() => requestAnimationFrame(() => { if (timingEls !== els) return; resultAnims(els, strike, g); }));
  };
  const resultAnims = (els: TimingEls, strike: boolean, g: TimingGrade) => {
    if (g !== 'miss') {
      void anim(els.sheen, [{ transform: 'translateX(-130%) skewX(-18deg)', opacity: g === 'perfect' ? 0.95 : 0.5 }, { transform: 'translateX(330%) skewX(-18deg)', opacity: 0 }], { duration: g === 'perfect' ? 480 : 380, easing: 'cubic-bezier(.3,.6,.4,1)' });
      void anim(els.flash, [{ opacity: g === 'perfect' ? 0.85 : 0.5 }, { opacity: 0 }], { duration: 260, easing: 'ease-out' });
      if (strike) void anim(els.num, [{ transform: 'scale(.82)' }, { transform: `scale(${g === 'perfect' ? 1.4 : 1.2})`, offset: 0.4 }, { transform: 'scale(1)' }], { duration: 340, easing: 'cubic-bezier(.2,.9,.3,1.15)' });
      void anim(els.halo, [{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(1.06)' }], { duration: 340, easing: 'ease-out' });
    } else {
      // the scale itself never moves after the lock (the cursor's frozen x is audited); the readout and the stamp do the shaking
      void anim(els.num, [{ transform: 'translateX(0)' }, { transform: 'translateX(-5px)', offset: 0.18 }, { transform: 'translateX(4px)', offset: 0.4 }, { transform: 'translateX(-2px)', offset: 0.65 }, { transform: 'translateX(0)' }], { duration: 240, easing: 'ease-out' });
    }
  };
  /** The press: a ripple from the touch point and a quick light flash (after the tap is scored and drawn, never before). */
  const pressFx = (els: TimingEls, clientX: number | null) => {
    sfx('sweepPress');
    if (reduced()) return;
    const x = clientX === null || !els.bw ? els.bw / 2 : Math.max(0, Math.min(els.bw, clientX - els.bl));
    els.rip.style.left = `${x}px`;
    void anim(els.rip, [{ transform: 'translate(-50%,-50%) scale(.1)', opacity: 0.6 }, { transform: 'translate(-50%,-50%) scale(1)', opacity: 0 }], { duration: 420, easing: 'cubic-bezier(.1,.7,.3,1)' });
    void anim(els.flash, [{ opacity: 0.35 }, { opacity: 0 }], { duration: 160, easing: 'ease-out' });
  };

  /**
   * Presentation lead. Pixels computed in a frame callback reach the glass about one display frame later, so the
   * cursor is drawn at the sweep clock's value for that moment (timingView's `leadMs`). The glass then shows the
   * real clock position at every instant, and a tap scored at its own pointerdown time is scored at what the player
   * was looking at. Measured once per prompt from the rAF cadence (median frame interval, 8..34 ms) and then LOCKED
   * for the rest of the prompt, so the cursor's speed never wobbles mid-sweep. The calibration offset lives inside
   * the sweep clock (core/timing.ts), so it applies to the drawn and the scored position identically.
   */
  const LEAD_MIN = 8, LEAD_MAX = 34, LEAD_SAMPLES = 8;
  let lastLead = 17;
  const placeCursor = (els: TimingEls, frac: number) => els.sw.place(frac);
  let lastShown = { pulse: -1, stage: '' };
  const resultText = (kind: 'strike' | 'defense', g: TimingGrade, hint: TimingHint): string => {
    if (g === 'perfect') return kind === 'strike' ? '+25% damage' : 'blocks 50%';
    if (g === 'good') return kind === 'strike' ? '+10% damage' : 'blocks 25%';
    return hint === 'early' ? 'too early' : hint === 'late' ? 'too late' : kind === 'strike' ? 'no bonus' : 'no block';
  };
  let sweepAt = 0;
  const drawTiming = (now: number) => {
    if (!timing || !timingEls) return;
    // One view, one clock: the lead only applies while the prompt is unresolved; a resolved prompt draws tapT exactly.
    const v: TimingView = timingView(timing.sess, now, timing.lead);
    const els = timingEls;
    // per frame: one cursor + trail transform write, and only when the position changed (no layout reads, no text or class churn)
    els.sw.place(v.cursor);
    // a soft tick as the marker crosses the middle: the rhythm can be heard, not only seen
    if (v.stage === 'sweep' && v.hold === null && (sweepAt - 0.5) * (v.cursor - 0.5) < 0 && Math.abs(v.cursor - sweepAt) < 0.3) sfx('sweepTick', { n: 1 });
    sweepAt = v.cursor;
    if (import.meta.env.DEV) (window as unknown as { __cbDraw?: (t: number, frac: number, lead: number, stage: string) => void }).__cbDraw?.(now, v.cursor, timing.lead, v.stage);
    els.sw.setStage(v.stage);
    els.sw.setPass(v.leg);
    const idle = v.stage !== 'sweep' || v.hold !== null;
    if (idle !== els.idle) { els.idle = idle; els.btn.classList.toggle('idle-btn', idle); els.card.classList.toggle('sweeping', !idle); }
    syncHalo(els, v, timing.sess.sweepMs);
    // holds: resume countdown and frame-gap recovery (explicit pause shows the pause menu instead)
    const holdText = v.hold === 'countdown' ? `Resume in ${Math.max(1, Math.ceil(v.holdLeft / 300))}` : v.hold === 'recovery' ? 'Steady…' : '';
    if (holdText !== els.holdText) { els.holdText = holdText; els.hold.textContent = holdText; els.hold.classList.toggle('show', !!holdText); }
    // pulse pips (defense)
    if (v.pulses > 1) {
      const key = `${v.pulse}|${v.grades.join(',')}`;
      if (els.pulses.dataset.key !== key) {
        els.pulses.dataset.key = key;
        const kids = els.pulses.children;
        (kids[0] as HTMLElement).textContent = `Hit ${Math.min(v.pulse + 1, v.pulses)}/${v.pulses}`;
        v.grades.forEach((g, i) => {
          const pip = kids[i + 1] as HTMLElement | undefined;
          if (!pip) return;
          const was = pip.dataset.g ?? '';
          const now = g ?? '';
          if (was !== now) { pip.dataset.g = now; pip.className = g ? `g-${g} pop` : ''; }
          pip.classList.toggle('now', !g && i === v.pulse);
        });
      }
    }
    // a new prompt began: clear the previous result
    if (v.stage === 'cue' && (lastShown.pulse !== v.pulse || lastShown.stage !== 'cue')) {
      els.sw.reset();
      if (els.card.dataset.res) { delete els.card.dataset.res; delete els.btn.dataset.res; }
    }
    // a pulse resolved: show its result once, fire its contact callback once
    if ((v.stage === 'result' || v.stage === 'done') && v.grade && !timing.seen.has(v.pulse)) {
      timing.seen.add(v.pulse);
      els.sw.showResult(v.grade, resultText(timing.kind, v.grade, v.hint));
      resultFx(els, timing.kind, v.grade);
      timing.onPulse?.(v.pulse, v.grade);
      paintChainMeter(els);
    }
    lastShown = { pulse: v.pulse, stage: v.stage };
  };

  /**
   * Resumed after a reload or an OS kill (RESUME from the home screen): the screen is still fading in under the
   * player's thumb. The first prompt therefore waits for the screen's enter animation to finish, then holds a short
   * 'Ready?' beat (a tap, or 700 ms) BEFORE its clock exists: the sweep clock only starts once the beat is over.
   */
  let resumeGate = !!params?.resume && !params?.retry && ['strikeCue', 'strike', 'defenseCue', 'defense'].includes(state.phase);
  const READY_MS = 700;
  const readyBeat = async (kind: 'strike' | 'defense') => {
    await Promise.race([Promise.all(el.getAnimations().map((a) => a.finished.catch(() => undefined))), wait(1200)]);
    if (exiting) return;
    const card = h('div', { class: 'ready-beat', role: 'button', 'aria-label': `Ready? Tap to ${kind === 'strike' ? 'strike' : 'guard'}` },
      h('b', { class: 'display' }, 'Ready?'), h('small', null, kind === 'strike' ? 'Tap to strike' : 'Tap to guard'));
    lower.appendChild(card);
    lower.classList.add('dim');
    await new Promise<void>((res) => {
      const end = () => { window.clearTimeout(t); card.removeEventListener('pointerdown', end); res(); };
      const t = window.setTimeout(end, READY_MS);
      card.addEventListener('pointerdown', end);
    });
    card.remove();
    lower.classList.remove('dim');
    while (paused && !exiting) await wait(120); // opened the pause menu during the beat: stay put until it closes
  };
  const runTiming = async (kind: 'strike' | 'defense', onPulse?: (i: number, g: TimingGrade) => void, over: Partial<{ assist: boolean; widen: number; latencyMs: number; tempo: number; hits: number }> = {}): Promise<TimingGrade[]> => {
    if (resumeGate) {
      resumeGate = false;
      const savedAll = pendingTiming && pendingTiming.kind === kind && pendingTiming.turn === state.turn && pendingTiming.grades.every((g) => g);
      if (!savedAll) await readyBeat(kind);
      if (exiting) return [];
    }
    return startTiming(kind, onPulse, over);
  };
  const startTiming = (kind: 'strike' | 'defense', onPulse?: (i: number, g: TimingGrade) => void, over: Partial<{ assist: boolean; widen: number; latencyMs: number; tempo: number; hits: number }> = {}): Promise<TimingGrade[]> => new Promise((resolve) => {
    const opts = { assist: store.save.settings.timingAssist, widen: state.bank.timingWiden, latencyMs: store.save.settings.latencyMs, ...over };
    const now = performance.now();
    let sess = kind === 'strike' ? createStrikeSession(now, opts) : createDefenseSession(now, over.hits ?? state.enemy.intent.hits, { tempo: state.enemy.intent.tempo, ...opts });
    // resumed after a reload: grades committed before it stay committed (never replayed)
    const saved = pendingTiming && pendingTiming.kind === kind && pendingTiming.turn === state.turn && pendingTiming.grades.length === sess.pulses.length ? pendingTiming.grades : null;
    if (!saved) pendingTiming = null;
    if (saved && saved.every((g) => g)) { resolve(saved as TimingGrade[]); return; }
    if (saved) sess = restorePulseGrades(sess, saved);
    const seen = new Set<number>();
    sess.pulses.forEach((p, i) => { if (p.grade) seen.add(i); });
    timing = { sess, raf: 0, shownAt: now, kind, seen, onPulse, lastT: now, dts: [], lead: lastLead, locked: false, started: false };
    lastShown = { pulse: -1, stage: '' };
    timingEls = buildTimingPanel(kind, sess);
    lower.classList.add('dim'); el.classList.add('timing-live');
    sfx('cue'); buzz(12);
    const loop = (ts: number) => {
      if (!timing) return;
      // Frame time = the rAF timestamp (vsync-aligned, so the cursor advances in perfectly even steps), kept monotonic
      // and never ahead of the real clock. Position is a pure function of this time: no accumulated dt, no catch-up.
      const t = Math.min(performance.now(), Math.max(ts, timing.lastT));
      if (!timing.locked && t > timing.lastT) {
        const dt = t - timing.lastT;
        if (dt < 60) timing.dts.push(dt);
        if (timing.dts.length >= LEAD_SAMPLES) {
          const sorted = timing.dts.slice().sort((a, b) => a - b);
          timing.lead = lastLead = Math.max(LEAD_MIN, Math.min(LEAD_MAX, sorted[sorted.length >> 1]));
          timing.locked = true;
        }
      }
      // The prompt's clock starts at its first PRESENTED frame, so building the panel (fonts, layout, a slow device's
      // first frame) is never mistaken for a dropped-frame gap: the cue always gets its full, visible length.
      if (!timing.started) { timing.started = true; if (!timing.sess.log.length && timing.sess.pulses[0].resolvedAt === null) timing.sess = { ...timing.sess, startedAt: t, lastFrameAt: t }; }
      timing.lastT = t;
      timing.sess = frame(timing.sess, t); // frame-gap recovery is checked here, before the clock advances
      commitPulseGrades();
      drawTiming(t);
      if (isFinished(timing.sess, t)) {
        const grades = sessionGrades(timing.sess);
        if (import.meta.env.DEV) lastTimingLog = timing.sess.log.slice();
        timing = null;
        resolve(grades);
        return;
      }
      timing.raf = requestAnimationFrame(loop);
    };
    timing.raf = requestAnimationFrame(loop);
  });
  let lastTimingLog: unknown[] = [];

  /** Save each pulse grade the moment the session resolves it (tap or timeout), before the prompt ends. */
  const commitPulseGrades = () => {
    if (!timing) return;
    const grades = timing.sess.pulses.map((p) => p.grade);
    const n = grades.filter((g) => g).length;
    if (!n || n === (pendingTiming?.grades.filter((g) => g).length ?? 0)) return;
    pendingTiming = { kind: timing.kind, turn: state.turn, grades };
    persist();
  };

  /**
   * The press. Runs in the CAPTURE phase of pointerdown (a click or touchend would add 50-300 ms of lag), at the
   * event's own hardware timestamp. The score and the frozen cursor come from the same timestamp and the same
   * function (core/timing.ts): the cursor transform is written synchronously here, before anything else runs, and is
   * exactly the scored position. Nothing is animated or eased afterwards: the rAF loop keeps drawing the same
   * resolved value, and the lead hack only ever applies to an unresolved prompt.
   */
  const downPointers = new Map<number, number>();
  /** Returns true when this press resolved the prompt (was consumed). */
  const onTimingTap = (ev: PointerEvent | KeyboardEvent): boolean => {
    if (!timing || paused) return false;
    ev.preventDefault();
    const nowT = performance.now();
    // only fresh presses after the panel appeared; stamps that are not on this clock fall back to now
    const t = eventTime(ev.timeStamp, nowT, performance.timeOrigin);
    if (t < timing.shownAt) return false;
    const resolved = (x: TimingSession) => x.pulses.reduce((n, p) => n + (p.resolvedAt !== null ? 1 : 0), 0);
    const was = resolved(timing.sess);
    // After a stall the glass still shows the last presented frame (drawn at frame time + lead): the core scores the
    // tap THERE instead of discarding it (shown == scored), so a hitch never eats the player's input.
    timing.sess = tap(timing.sess, t, timing.lead);
    const els = timingEls;
    const consumed = resolved(timing.sess) > was;
    // consumed: freeze the cursor at the scored position right now, in this task (an ignored tap changes nothing)
    if (els && consumed) placeCursor(els, timingView(timing.sess, t).cursor);
    commitPulseGrades();
    els?.btn.classList.add('pressed');
    setTimeout(() => timingEls?.btn.classList.remove('pressed'), 130);
    if (els && consumed) { const cx = ev instanceof PointerEvent ? ev.clientX : null; requestAnimationFrame(() => { if (timingEls === els) pressFx(els, cx); }); }
    // a tap during the cue is not scored but is acknowledged: a tiny cursor nudge and a 'Wait' flash
    if (!consumed && els && timingView(timing.sess, t).stage === 'cue' && timingView(timing.sess, t).hold === null) waitFlash(els);
    drawTiming(nowT);
    return consumed;
  };
  const waitFlash = (els: TimingEls) => {
    els.wait.classList.add('show');
    window.clearTimeout(waitTimer);
    waitTimer = window.setTimeout(() => els.wait.classList.remove('show'), 520);
    if (!reduced()) void anim(els.cursor, [{ scale: '1' }, { scale: '1.35 1.1', offset: 0.4 }, { scale: '1' }], { duration: 200, easing: 'ease-out' });
  };
  let waitTimer = 0;
  const onTimingPointer = (ev: PointerEvent) => {
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    const now = performance.now();
    for (const [id, at] of downPointers) if (now - at > 1500) downPointers.delete(id); // a lost pointerup never blocks
    if (downPointers.size && !downPointers.has(ev.pointerId)) return; // second finger while a scored finger is still down: ignored
    // only a press that was consumed holds the pointer: a finger resting during the cue never blocks the others
    if (onTimingTap(ev)) downPointers.set(ev.pointerId, now);
  };
  const onPointerUp = (ev: PointerEvent) => { downPointers.delete(ev.pointerId); };
  timingPanel.addEventListener('pointerdown', onTimingPointer, { capture: true });

  const hideTiming = () => { timingPanel.classList.add('hidden'); lower.classList.remove('dim'); el.classList.remove('timing-live'); timingEls?.sw.destroy(); timingEls?.ro?.disconnect(); timingEls = null; };

  // ---------------------------------------------------------------- strike
  const runStrike = async () => {
    busy = true;
    renderFoot();
    const [grade] = await runTiming('strike', (_i, g) => {
      noteGrade(g);
      haptic(g === 'perfect' ? 'perfect' : g === 'good' ? 'good' : 'tap');
    if (g === 'perfect') vo('ann_perfect');
    });
    if (exiting) return;
    hideTiming();
    const before = state;
    const res = resolveStrike(state, ctx, grade);
    if (res.error) { busy = false; return; }
    state = res.state;
    pendingTiming = null;
    track(res.events);
    tally.strikes.push(grade);
    const sEv = res.events.find((e) => e.type === 'strike') as Extract<CombatEvent, { type: 'strike' }> | undefined;
    if (sEv?.armorBroken && !before.enemy.armorBroken) tally.armorBreaks++;
    if (!store.save.flags['tut:strike'] && !sandbox) store.setFlag('tut:strike');
    persist();
    await animateStrike(res.events, before, grade);
    busy = false;
  };

  const animateStrike = async (events: CombatEvent[], before: CombatState, grade: TimingGrade) => {
    const s = events.find((e) => e.type === 'strike') as Extract<CombatEvent, { type: 'strike' }> | undefined;
    if (s && s.damage > bestStrike) { bestStrike = s.damage; bestGrade = grade; bestUnits = before.bank.strikeUnits; }
    const m = MOTION[weapon.family] ?? MOTION.greatsword;
    const W = arena.clientWidth;
    const red = reduced();
    let strikeDrain = 0;
    watchFrames(2200);
    // tap the arena to skip ahead: running motion plays at 3x and the rest of the sequence compresses
    fxSkip = false;
    const A = (el: Element, f: Keyframe[], o: KeyframeAnimationOptions) => anim(el, f, fxSkip ? { ...o, duration: Math.max(24, Number(o.duration) / 3) } : o);
    const onSkip = () => { fxSkip = true; gl?.rate(3); for (const x of arena.getAnimations({ subtree: true })) x.playbackRate = 3; };
    arena.addEventListener('pointerdown', onSkip, { once: true });
    auraPulse('gold', m.antic + 160);
    gl?.cue('antic', m.antic);
    // anticipation
    if (!red) {
      await A(heroBox, [{ transform: 'none' }, { transform: `translateX(${-W * 0.03}px) rotate(${m.lean}deg) scaleY(${m.squash ?? 1})` }],
        { duration: m.antic, easing: 'cubic-bezier(.4,0,.7,.4)', fill: 'forwards' });
    }
    drawHero('attack');
    gl?.cue('swing', m.contact);
    // contact
    const dashX = W * m.dash;
    if (!red) {
      if (m.projectile) {
        void A(heroBox, [{ transform: `translateX(${-W * 0.03}px) rotate(${m.lean}deg)` }, { transform: `translateX(${-W * 0.05}px)` }], { duration: 90, easing: 'ease-out', fill: 'forwards' });
        await projectile(m.fx, m.contact);
      } else {
        await A(heroBox, [{ transform: `translateX(${-W * 0.03}px) rotate(${m.lean}deg) scaleY(${m.squash ?? 1})` }, { transform: `translateX(${dashX}px) rotate(${m.heavy ? 4 : 0}deg)` }],
          { duration: m.contact, easing: m.heavy ? 'cubic-bezier(.5,0,.9,.6)' : 'cubic-bezier(.3,.7,.4,1)', fill: 'forwards' });
      }
    }
    contactFx(m, grade);
    if (grade === 'perfect') signatureSlash();
    if (s) {
      const dmgFrac = s.damage / Math.max(1, before.enemy.maxHp);
      const killed = state.enemy.hp <= 0;
      sfxHit(weapon.family, grade);
      haptic(grade === 'perfect' ? 'hitPerfect' : m.heavy ? 'hitHeavy' : 'hit');
      if (grade !== 'miss' && !killed && (m.heavy || Math.random() < 0.45)) vo(`${heroId}_attack1`);
      hitFlash(foeImg);
      gfx.emit('hit', { grade, family: weapon.family, amount: s.damage, heavy: !!m.heavy, power: dmgFrac });
      if (s.armorBroken && !before.enemy.armorBroken) gfx.emit('break', {});
      vignette(grade === 'perfect' ? 'gold' : 'white', 0.4 + dmgFrac * 2.5 + (grade === 'perfect' ? 0.3 : 0));
      spendPending();
      if (grade !== 'miss') { impactRing(grade); weaponAccent(grade); }
      // The damage number is one popup (src/ui/damage_fx.ts): the grade tag, the part chips that merge into the total and
      // the 'ARMOR BROKEN' tag all ride on it, in the foe's lane. It goes through the FX director so a K.O. stamp follows it.
      let tl: ReturnType<typeof tallyFromBreakdown> = { from: s.damage, steps: [], parts: [] };
      try { tl = tallyFromBreakdown(explainStrike(before, weapon, heroId, grade, { attackMultiplier: ctx.attackMultiplier, mods: ctx.mods })); } catch { /* the number still shows, without chips */ }
      const brokeNow = s.armorBroken && !before.enemy.armorBroken;
      const armorHeld = before.enemy.maxArmor > 0 && !before.enemy.armorBroken && before.enemy.armor > 0 && !s.armorBroken;
      const spec: DmgSpec = {
        kind: 'strike', amount: s.damage, max: before.enemy.maxHp, hpBefore: before.enemy.hp, grade, killed, from: tl.from, steps: tl.steps, parts: tl.parts,
        armorBroken: brokeNow, interrupted: s.interrupted, steel: armorHeld || !!before.enemy.shielded, ring: grade === 'miss', sparks: grade !== 'perfect',
      };
      const plan = planDamage(spec, red);
      direct(() => { dmgPop(spec, 'foe'); if (plan.tier >= 2 || grade === 'perfect') momentFx(Math.min(plan.hold, 900)); }, killed ? Math.min(1000, Math.max(650, plan.land + 320)) : 0);
      // the foe's HP drains when the number lands (a tallied strike lands after its chips merge)
      strikeDrain = !killed && !red && plan.land > 150 ? plan.land : 0;
      // Perfect: gold burst + camera punch, then a hit-stop that holds the impact frame (presentation only:
      // scoring and damage are already committed). Good and the big tiers get a lighter version; a plain hit just lands.
      if (grade === 'perfect') {
        goldBurst(10); cameraPunch((m.heavy ? 0.05 : 0.04) + (plan.tier >= 4 ? 0.02 : 0));
        if (!red && store.save.settings.flash) screenFlash('perf');
        if (!killed) await hitStop((m.heavy ? 100 : 80) + (plan.tier >= 4 ? 40 : 0));
      } else if (grade === 'good') { cameraPunch(0.02 + (plan.tier >= 3 ? 0.01 : 0)); if (!killed) await hitStop(plan.tier >= 3 ? 60 : 38); }
      else if (plan.tier >= 2) { cameraPunch(plan.tier >= 3 ? 0.03 : 0.02); if (!killed && plan.tier >= 3) await hitStop(50); }
      shake(foeBox, (m.heavy ? 1.4 : grade === 'perfect' ? 1.1 : 0.8) * (1 + Math.min(0.5, dmgFrac * 2)));
      recoil(dmgFrac);
      updateArmorVisual(true);
      if (s.armorBroken && !before.enemy.armorBroken) {
        sfx('armorBreak'); buzz(40);
        playFx('fx_armor_shatter', foeCenter(0.45), Math.min(foeImg.clientHeight, arenaH) * 0.75, 0, 420, 'shatter');
        armorShards();
      }
    }
    for (const e of events) {
      if (e.type === 'heal') gfx.emit('heal', { amount: e.amount, target: 'hero' });
      if (e.type === 'heal' && e.amount > 0) dmgPop({ kind: 'heal', amount: e.amount, max: state.maxHp }, 'hero', ['foe']); // after the strike number: the two never fight over the gap between the fighters
      if (e.type === 'phaseQueued') note(e.notice);
      if (e.type === 'barrier' && e.absorbed > 0) { sfx('barrierHit'); floatText(`Barrier −${e.absorbed}`, foeBox, 'block'); }
      if (e.type === 'barrier' && e.shattered) floatText('Barrier shattered', foeBox, 'int');
      if (e.type === 'enrage') { sfx('enrage'); buzz([20, 30, 40]); foeBox.classList.add('enraged'); floatText('Enraged!', foeBox, 'int'); if (!red) shake(foeBox, 1.2); }
    }
    surgeFx(events);
    if (strikeDrain > 0) window.setTimeout(() => { if (!exiting) renderPlates(); }, strikeDrain); else renderPlates();
    if (s && state.enemy.hp <= 0) await koFlourish();
    // recovery
    if (!red) {
      await wait(m.heavy ? 90 : 60);
      gl?.cue('recover', m.recover);
      await A(heroBox, [{ transform: m.projectile ? `translateX(${-W * 0.05}px)` : `translateX(${dashX}px)` }, { transform: 'none' }], { duration: m.recover, easing: 'ease-out', fill: 'forwards' });
    }
    heroBox.getAnimations().forEach((a) => a.cancel());
    heroBox.style.transform = '';
    drawHero('battle');
    arena.removeEventListener('pointerdown', onSkip);
    fxSkip = false;
    gl?.rate(1);
  };

  /** The surges go off with the strike: each meter flares, the stage shows the element, and one plain line says what it did. */
  const surgeFx = (events: CombatEvent[]) => {
    const list = events.filter((e): e is Extract<CombatEvent, { type: 'surge' }> => e.type === 'surge');
    if (!list.length) return;
    surgeCount += list.length; // told on the result screen
    const rx = (events.find((e) => e.type === 'reaction') as Extract<CombatEvent, { type: 'reaction' }> | undefined)?.id;
    list.forEach((e, i) => {
      rails.release(e.element);
      window.setTimeout(() => { if (!exiting) gfx.emit('surge', { element: e.element, target: e.element === 'ward' ? 'hero' : 'foe', power: e.weak ? 1.5 : 1 }); }, i * 140);
    });
    for (const e of events) if (e.type === 'foeStatus') gfx.emit('status', { id: e.id, on: e.on, target: 'foe' });
    list.forEach((e, i) => window.setTimeout(() => { if (!exiting) sfx('surge', { el: e.element, n: e.weak ? 1 : 0 }); }, i * 140));
    if (rx) window.setTimeout(() => { if (!exiting) sfx('reaction'); }, list.length * 140);
    haptic(rx ? 'reaction' : 'surge');
    renderBank();
    lanes.push('board', { pri: 50, hold: rx ? 1500 : 1200, maxWait: 1200, key: 'surge', run: () => boardLine(surgeLine(list, rx), rx ? 1500 : 1200) });
  };
  /** One line across the top of the board, which rests while a strike plays: the HP bars, the fighters and the damage number stay clear. */
  const boardLine = (t: HTMLElement, dur: number): HTMLElement => {
    fx.appendChild(t);
    t.style.maxWidth = `${el.clientWidth - 24}px`;
    Object.assign(t.style, { left: '50%', top: `${laneBox.board + 14}px` });
    void anim(t, reduced() ? [{ transform: 'translate(-50%,0)', opacity: 0 }, { transform: 'translate(-50%,0)', opacity: 1, offset: 0.1 }, { transform: 'translate(-50%,0)', opacity: 1, offset: 0.85 }, { transform: 'translate(-50%,0)', opacity: 0 }]
      : [{ transform: 'translate(-50%,8px) scale(.7)', opacity: 0 }, { transform: 'translate(-50%,0) scale(1.08)', opacity: 1, offset: 0.13 }, { transform: 'translate(-50%,0) scale(1)', opacity: 1, offset: 0.22 }, { transform: 'translate(-50%,0) scale(1)', opacity: 1, offset: 0.84 }, { transform: 'translate(-50%,-6px) scale(1)', opacity: 0 }], { duration: dur, easing: 'ease-out' }).then(() => t.remove());
    return t;
  };

  // ---------------------------------------------------------------- the ultimate
  /** Fire the hero's ultimate: core resolves it first (and it is saved), then the cut-in plays and the blow lands. */
  const onUltimate = async () => {
    if (paused || drag || selectMode || timing || exiting || busy || committing) return;
    if (!ultOn(encounter)) return;
    if (!ultimateReady(state)) { sfx('tap'); chipTip(`${ULTIMATES[heroId].name}: ${ULTIMATES[heroId].text} Lines and Perfects charge it.`); return; }
    if (state.phase !== 'placement' && state.phase !== 'jam') return;
    const before = state;
    const res = useUltimate(state, ctx);
    if (res.error) { sfx('invalid'); chipTip(heroId === 'vela' ? 'The board is empty: fill some rows first.' : 'Not right now.'); return; }
    busy = true;
    state = res.state;
    track(res.events);
    persist();
    if (!store.save.flags['tut:ultReady'] && mission) store.setFlag('tut:ultReady');
    const red = reduced(), ms = red ? 700 : ULT_MS, cut = red ? 700 : 1250;
    ultBtn.update(0, false);
    ultBtn.el.classList.add('off');
    lanes.clear();
    sfx('ultUnleash', { n: cut / 1000 }); haptic('ult');
    gfx.emit('ult', { hero: heroId, ms });
    vo(`${heroId}_ult`, { interrupt: true });
    drawHero('attack');
    await ultCutIn(arena, { hero: heroId, art: img(`${heroId}_idle`), ms: cut, reduced: red, onSkip: () => gfx.emit('ultSkip', {}) });
    if (exiting) return;
    await ultLands(res.events, before);
    drawHero('battle');
    busy = false;
    renderAll();
    await afterAction();
  };
  const ULT_TINT: Record<typeof heroId, ElementId> = { bast: 'ward', kite: 'frost', sable: 'frost', vela: 'ward', nyx: 'ward', brann: 'ember', garrick: 'ember' };
  const ultLands = async (events: CombatEvent[], before: CombatState) => {
    const u = events.find((e) => e.type === 'ultimate') as Extract<CombatEvent, { type: 'ultimate' }> | undefined;
    if (!u) return;
    const red = reduced(), W = arena.clientWidth, killed = state.enemy.hp <= 0;
    if (u.cells?.length) {
      // Moonfall: the rows go out in moonlight
      board.flashClear(u.cells, (i) => before.board[i], u.rows ?? [], red ? T.clearReduced : T.clear, { cols: [], lines: 3, tint: '#dff6ff', reduced: red, lowFx: fxLow });
      board.render(state, glyphs());
      board.tierFx(u.cells, 3, { reduced: red, lowFx: fxLow, flash: store.save.settings.flash });
      sfx('clearTier', { n: 4, step: 2 }); sfx('crystalShatter', { n: 4 });
      if (!red) board.nudge(3, !store.save.settings.shake);
    }
    if (u.damage > 0) {
      gl?.cue('swing', 130);
      if (!red) await anim(heroBox, [{ transform: `translateX(${-W * 0.04}px) rotate(-6deg)` }, { transform: `translateX(${W * 0.22}px) rotate(4deg)` }], { duration: 130, easing: 'cubic-bezier(.5,0,.9,.6)', fill: 'forwards' });
      sfxHit(weapon.family, 'perfect'); sfx('ultImpact'); haptic('ultHit');
      hitFlash(foeImg); vignette('gold', 1.3); impactRing('perfect'); goldBurst(16); cameraPunch(0.08); shake(foeBox, 2); recoil(u.damage / Math.max(1, before.enemy.maxHp));
      if (!red && store.save.settings.flash) screenFlash('perf');
      gfx.emit('hit', { grade: 'perfect', family: weapon.family, amount: u.damage, heavy: true });
      dmgPop({ kind: 'strike', amount: u.damage, max: before.enemy.maxHp, hpBefore: before.enemy.hp, grade: 'perfect', killed, from: u.damage, steps: [], parts: [], armorBroken: !!u.armorBroken, interrupted: false, steel: false, ring: false, sparks: true, note: 'ULTIMATE' }, 'foe');
      if (u.armorBroken) { sfx('armorBreak'); playFx('fx_armor_shatter', foeCenter(0.45), Math.min(foeImg.clientHeight, arenaH) * 0.75, 0, 420, 'shatter'); armorShards(); gfx.emit('break', {}); }
      updateArmorVisual(true);
      renderPlates();
      if (!red) await hitStop(130);
    } else { auraPulse(heroId === 'bast' ? 'teal' : 'gold', 700); sfx('ability'); cameraPunch(0.04); }
    const say = heroId === 'bast' ? 'Next attack thrown back' : heroId === 'nyx' ? `Next strike ×${state.strikeX ?? 1}` : heroId === 'kite' && !killed ? `${state.surePerfects ?? 0} Perfect strikes ready` : heroId === 'brann' && !killed ? 'The foe loses its move' : heroId === 'sable' ? 'All four elements ready' : '';
    if (say) lanes.push('board', { pri: 50, hold: 1300, maxWait: 1200, key: 'surge', run: () => boardLine(sayLine(say, ULT_TINT[heroId]), 1300) });
    for (const e of events) {
      if (e.type === 'enrage') { sfx('enrage'); foeBox.classList.add('enraged'); floatText('Enraged!', foeBox, 'int'); }
      if (e.type === 'phaseQueued') note(e.notice);
      if (e.type === 'foeStatus') gfx.emit('status', { id: e.id, on: e.on, target: 'foe' });
    }
    if (killed) await koFlourish();
    else await wait(red ? 80 : u.damage > 0 ? 320 : 200);
    if (u.damage > 0) gl?.cue('recover', 220);
    if (!red && u.damage > 0) await anim(heroBox, [{ transform: `translateX(${W * 0.22}px)` }, { transform: 'none' }], { duration: 220, easing: 'ease-out', fill: 'forwards' });
    heroBox.getAnimations().forEach((a) => a.cancel());
    heroBox.style.transform = '';
  };

  // ---------------------------------------------------------------- defense
  const runDefense = async () => {
    busy = true;
    renderFoot();
    const intent = state.enemy.intent;
    // anticipation: a readable wind-up pose during the first cue
    drawHero('guard');
    foeBox.classList.add('telegraph');
    gl?.cue('foeWind', Math.round(300 * (intent.tempo ?? 1))); gl?.cue('brace', 200);
    // the intent chip charges in step with the wind-up (and fires its pulse at each contact)
    intentEl.classList.add('charging');
    intentEl.style.setProperty('--wind', `${Math.round(300 * (intent.tempo ?? 1))}ms`);
    if (!reduced()) void anim(foeBox, [{ transform: 'none' }, { transform: 'translateX(14px) rotate(5deg) scaleY(.96)' }], { duration: 300, easing: 'ease-out', fill: 'forwards' });
    // Fully guarded: guard covers the whole attack and no equipped perk reads the guard grade, so the tap would
    // change nothing. Skip the prompt with a short beat; core resolves it as 'covered' (no grades recorded, so no
    // timed-guard goal, contract or trial counter moves).
    const full = fullyGuarded();
    let grades: TimingGrade[];
    if (full) {
      grades = [];
      await fullyGuardedBeat();
      foeBox.classList.remove('telegraph');
      if (exiting) return;
    } else {
      grades = await runTiming('defense', (i, g) => { noteGrade(g); void defenseContact(i, g, intent.hits); });
      foeBox.classList.remove('telegraph');
      if (exiting) return;
      hideTiming();
    }
    const res = resolveDefense(state, ctx, grades, full ? { covered: true } : {});
    if (res.error) { busy = false; return; }
    state = res.state;
    pendingTiming = null;
    track(res.events);
    foeMoveFx(res.events);
    tally.guards.push(...(state.guardGrades.length ? state.guardGrades : grades));
    if (!full && !store.save.flags['tut:defense'] && !sandbox) store.setFlag('tut:defense');
    persist();
    lastHit = { kind: 'attack', name: intent.name };
    await settleEnemyAttack(res.events, full);
    const back = res.events.find((e) => e.type === 'reflect') as Extract<CombatEvent, { type: 'reflect' }> | undefined;
    if (back) {
      sfx('guardPerfect'); sfx('koHit'); buzz([30, 20, 50]); hitFlash(foeImg); shake(foeBox, 1.6); cameraPunch(0.05); impactRing('perfect');
      gfx.emit('hit', { grade: 'perfect', amount: back.damage, heavy: true });
      dmgPop({ kind: 'strike', amount: back.damage, max: state.enemy.maxHp, hpBefore: state.enemy.hp + back.damage, killed: state.enemy.hp <= 0, from: back.damage, steps: [], parts: [], note: 'THROWN BACK' } as DmgSpec, 'foe');
      renderPlates();
      if (state.enemy.hp <= 0) await koFlourish(); else await wait(reduced() ? 60 : 420);
    }
    // Oathblade: surplus natural guard banked for next turn (marker drawn from state.wardenBank)
    for (const e of res.events) if (e.type === 'perk' && perkKind(e) === 'warden_bank') { floatText(e.label.replace(/ if you clear$/, ''), bank, 'perk warden'); sfx('perk'); }
    renderBank();
    busy = false;
  };

  /** One contact per scored pulse, following the sequential timeline: the animation shows that pulse's result. */
  const defenseContact = async (i: number, g: TimingGrade, hits: number) => {
    const W = arena.clientWidth;
    gl?.cue('foeLunge', 110);
    const lunge = `translateX(${-W * 0.2}px) rotate(-6deg)`;
    if (!reduced()) await anim(foeBox, [{ transform: 'translateX(14px) rotate(5deg)' }, { transform: lunge }], { duration: 110, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards' });
    if (!reduced()) { intentEl.classList.remove('fire'); void intentEl.offsetWidth; intentEl.classList.add('fire'); }
    const hc = heroCenter();
    if (g === 'perfect' || g === 'good') gfx.emit('guard', { grade: g }); else gfx.emit('hit', { grade: 'miss', amount: 0, target: 'hero', power: state.enemy.intent.damage / Math.max(1, hits) / Math.max(1, state.maxHp) });
    if (g === 'perfect' || g === 'good') {
      sfx(g === 'perfect' ? 'guardPerfect' : 'guard');
      buzz(g === 'perfect' ? 22 : 14);
      // Good: shield contact plus a ripple. Perfect: a compact expanding crest over the shield.
      playFx('fx_guard_shield', { x: hc.x + 14, y: hc.y }, arenaH * (g === 'perfect' ? 0.42 : 0.4), 0, 300, g === 'perfect' ? 'shield-perfect' : 'shield');
      guardMark(g); auraPulse('teal', 360);
      popGrade(g === 'perfect' ? 'PERFECT' : 'GOOD', g, heroBox, g === 'perfect' ? 'blocks 50%' : 'blocks 25%');
      if (!reduced()) void anim(heroBox, [{ transform: 'translateX(0)' }, { transform: `translateX(${-W * (g === 'perfect' ? 0.01 : 0.025)}px)` }, { transform: 'translateX(0)' }], { duration: 200 });
    } else {
      sfx('hurt', { n: state.enemy.intent.damage / Math.max(1, hits) / 28 }); buzz(30);
      hitFlash(heroBox); auraPulse('red', 360);
      popGrade('Hit', 'miss', heroBox);
      if (!reduced()) void anim(heroBox, [{ transform: 'translateX(0)' }, { transform: `translateX(${-W * 0.04}px) rotate(-3deg)` }, { transform: 'translateX(0)' }], { duration: 220 });
    }
    // recover toward the wind-up for the next pulse, or home after the last one
    const last = i >= hits - 1;
    gl?.cue(last ? 'foeHome' : 'foeBack', 220);
    if (!reduced()) await anim(foeBox, [{ transform: lunge }, { transform: last ? 'none' : 'translateX(14px) rotate(5deg)' }], { duration: 220, easing: 'ease-out', fill: 'forwards' });
  };

  /** Guard covers the whole announced attack and no equipped perk uses the guard grade (Oathblade does, until it has a bank). */
  const fullyGuarded = () => {
    const it = state.enemy.intent;
    const gradeMatters = weapon.trait === 'warden_bank' && !(state as { wardenBank?: unknown }).wardenBank;
    if ((state.reflect ?? 0) > 0 && it.damage > 0) return true; // Mountain Shell throws the whole attack back
    return attackCovered(state) && !gradeMatters;
  };
  /** Oathblade with a full guard: the prompt stays, and says why. */
  const wardenGuardOnly = () => {
    const it = state.enemy.intent;
    return weapon.trait === 'warden_bank' && !(state as { wardenBank?: unknown }).wardenBank && it.damage > 0 && flatGuard(state) >= it.damage;
  };
  const fullyGuardedBeat = async () => {
    const W = arena.clientWidth;
    gl?.cue('foeLunge', 140);
    const lunge = `translateX(${-W * 0.2}px) rotate(-6deg)`;
    if (!reduced()) await anim(foeBox, [{ transform: 'translateX(14px) rotate(5deg)' }, { transform: lunge }], { duration: 140, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards' });
    sfx('guard'); buzz(12);
    const hc = heroCenter();
    gfx.emit('guard', { grade: 'good' }); gl?.cue('foeHome', 240);
    playFx('fx_guard_shield', { x: hc.x + 14, y: hc.y }, arenaH * 0.4, 0, 300, 'shield');
    guardMark('good');
    dmgPop({ kind: 'guard', amount: Math.max(1, state.enemy.intent.damage), max: state.maxHp, blocked: state.enemy.intent.damage }, 'hero');
    if (!reduced()) await anim(foeBox, [{ transform: lunge }, { transform: 'none' }], { duration: 240, easing: 'ease-out', fill: 'forwards' });
    await wait(reduced() ? 120 : 380);
  };

  const settleEnemyAttack = async (events: CombatEvent[], fullBeat = false) => {
    const a = events.find((e) => e.type === 'enemyAttack') as Extract<CombatEvent, { type: 'enemyAttack' }> | undefined;
    if (a) {
      if (a.damage > 0) {
        shake(st.el, 0.8); shake(heroBox, 0.6);
        vignette('red', 0.5 + (a.damage / Math.max(1, state.maxHp)) * 3); auraPulse('red', 420);
        if (store.save.settings.flash) screenFlash('hurt');
        hurtWobble();
        // a multi-hit attack: each hit is a chip that merges into the total (the hits add up to exactly the damage taken)
        const parts = a.grades.length > 1 ? splitHits(a.damage, a.grades.map((g) => 1 - GUARD_REDUCTION[g])).filter((v) => v > 0) : [];
        dmgPop({ kind: 'hurt', amount: a.damage, max: state.maxHp, hpBefore: state.hp + a.damage, hits: parts.length > 1 ? parts : undefined, blocked: a.blocked, sparks: false }, 'hero');
      } else if (!fullBeat) dmgPop({ kind: 'guard', amount: Math.max(1, a.blocked), max: state.maxHp, blocked: a.blocked }, 'hero');
      if (a.status) floatText(`${STATUS_LABEL[a.status]}!`, heroBox, 'int');
    }
    renderPlates();
    await wait(reduced() ? 40 : 200);
    foeBox.getAnimations().forEach((x) => x.cancel());
    foeBox.style.transform = '';
    intentEl.classList.remove('charging', 'fire');
    gl?.cue('foeHome', 160); gl?.cue('unbrace', 220);
    drawHero('battle');
  };

  /** Foe moves that change the board or its HP: stones fall into the board, mends heal the foe. */
  const foeMoveFx = (events: CombatEvent[]) => {
    for (const e of events) {
      if (e.type === 'enemyHeal' && e.amount > 0) gfx.emit('heal', { amount: e.amount, target: 'foe' });
      if (e.type === 'enemyHeal' && e.amount > 0) { dmgPop({ kind: 'heal', amount: e.amount, max: state.enemy.maxHp }, 'foe'); sfx('dmgHeal'); }
      if (e.type === 'siphon') { sfx('hexSeal'); floatText(`${ELEMENTS[e.element].name} meter −${Math.round(e.amount)}`, bank, 'block'); }
      if (e.type === 'cleanse') floatText('Burn shaken off', foeBox, 'block');
      if (e.type === 'stonesDrop' && e.cells.length) {
        board.render(state, glyphs());
        sfx('stoneDrop'); buzz(25);
        if (!reduced()) for (const i of e.cells) board.cells[i]?.classList.add('drop');
        if (!reduced() && store.save.settings.shake) shake(board.el, 0.5);
      }
    }
  };
  const runEnemyResolve = async () => {
    busy = true;
    const prevIntentWindup = !!state.enemy.intent.windup;
    const res = resolveDefense(state, ctx, []);
    if (res.error) { busy = false; return; }
    state = res.state;
    persist();
    const a = res.events.find((e) => e.type === 'enemyAttack') as Extract<CombatEvent, { type: 'enemyAttack' }> | undefined;
    const wind = res.events.length && state.enemy.hp > 0 && prevIntentWindup;
    floatText(a && a.status ? `${STATUS_LABEL[a.status]}!` : wind ? 'Winding up…' : 'No damage', foeBox, 'int');
    foeMoveFx(res.events);
    renderPlates();
    await wait(reduced() ? 40 : 260);
    busy = false;
  };

  // ---------------------------------------------------------------- end of turn
  let lastHit: { kind: 'attack' | 'burn' | 'thorns'; name: string } | null = null;
  const runEndTurn = async () => {
    busy = true;
    const res = endTurn(state, ctx);
    if (res.error) { busy = false; return; }
    const prev = state;
    state = res.state;
    track(res.events);
    persist();
    for (const e of res.events) {
      if (e.type === 'foeBurn') {
        dmgPop({ kind: 'burn', amount: e.damage, max: state.enemy.maxHp, note: 'BURN' }, 'foe'); sfx('dmgTally', { n: 2 });
        gfx.emit('status', { id: 'burn', on: e.left > 0, target: 'foe' });
        renderPlates();
        if (state.enemy.hp <= 0) await koFlourish(); else await wait(reduced() ? 20 : 260);
      }
      if (e.type === 'thornBurst') { lastHit = { kind: 'thorns', name: 'Thorns' }; board.cells[e.index]?.classList.add('burst'); dmgPop({ kind: 'hurt', amount: e.damage, max: state.maxHp, note: 'THORNS' }, 'hero'); hurtWobble(); sfx('hurt'); buzz(30); await wait(reduced() ? 20 : 200); }
      if (e.type === 'statusTick' && e.damage) { lastHit = { kind: 'burn', name: 'Burn' }; dmgPop({ kind: 'burn', amount: e.damage, max: state.maxHp, note: 'BURN' }, 'hero'); sfx('hurt'); await wait(reduced() ? 20 : 180); }
      if (e.type === 'phaseStart') await phaseBeat(e.phase, e.notice, e.armorRestored);
      if (e.type === 'perk' && perkKind(e) === 'warden_expire') floatText('Banked Attack expired', bank, 'block');
    }
    if (prev.enemy.phase !== state.enemy.phase) drawFoe();
    streak = 0; setCombo(); spendPending();
    renderAll();
    for (const e of res.events) {
      if (e.type === 'gemSpawn' && !reduced()) { const c = board.cells[e.index]; c?.classList.add('gotgem'); window.setTimeout(() => c?.classList.remove('gotgem'), 500); }
      if (e.type === 'gemSpawn') sfx('glint');
      if (e.type === 'hex') sfx('hexSeal');
    }
    if (state.enemy.hp <= 0) { busy = false; return; } // the Burn finished it
    if (state.phase === 'placement' && trial && !goalLostOffered && trialGoalStatus(trial.id, runStats, state.turn)?.impossible) {
      goalLostOffered = true;
      busy = false;
      offerTrialRetry();
      return;
    }
    if (state.phase === 'placement') {
      sfx('whoosh');
      yourMove(false);
      if (!reduced()) trayEl.querySelectorAll('.slot').forEach((s, i) => void anim(s, [{ transform: 'translateY(34px) scale(.82)', opacity: 0 }, { transform: 'translateY(-3px) scale(1.03)', opacity: 1, offset: 0.7 }, { transform: 'none', opacity: 1 }], { duration: 340, delay: i * 80, easing: 'cubic-bezier(.22,.8,.3,1)', fill: 'backwards' }));
      // what this tray brings: one notice each, played in turn in the notice line (never stacked, never over the header)
      if (stanceForTurn(encounter, state.turn) && stanceForTurn(encounter, state.turn) !== stanceForTurn(encounter, state.turn - 1)) note(`Stance: clearing ${state.enemy.stance} adds +1 Attack`, state.turn);
      if (state.enemy.shielded && !prev.enemy.shielded) note('Shielded turn: damage halved. Save big clears!', state.turn);
      if (state.hexRow != null && coachTurn.get('coach:hex') !== state.turn) note(`Hex: row ${state.hexRow + 1} is sealed this tray`, state.turn);
      if (state.reserved.some((i) => state.hexRow == null || Math.floor(i / 8) !== state.hexRow)) note('Marked sockets are reserved this tray', state.turn);
    }
    busy = false;
  };

  /** Short phase-change beat; skippable (tap) once this phase has been seen before. A brief hit-stop and flash lead into the banner. */
  const phaseBeat = async (phase: number, notice: string, armorRestored: boolean) => {
    sfx('phase'); sfx('bossRoar', { n: bossNo() }); haptic('phase');
    gfx.emit('phase', { index: phase });
    const flag = `seen:phase:${encounter.enemy.id}:${phase}`;
    const skippable = !!store.save.flags[flag];
    const red = reduced();
    // A strip over the title row (the Pause button stays clear), so both HP bars and the foe stay visible while it rears up.
    const b = h('div', { class: 'phase-banner', role: 'status' },
      h('b', { class: 'display' }, `Phase ${ROMAN[phase + 1] ?? phase + 1}`),
      h('span', { class: 'pb-text' }, h('span', { class: 'pb-notice' }, notice),
        elementsOn(encounter) && arenaOf(encounter, phase) ? h('span', { class: 'pb-arena' }, h('b', null, arenaOf(encounter, phase)!.name), arenaOf(encounter, phase)!.text.split('. ').pop()!) : null, // the rule alone; the Elements sheet has the whole text
        armorRestored ? h('em', null, 'Armor restored') : null, skippable ? h('small', { class: 'pb-skip' }, 'Tap to continue') : null));
    // hit-stop: the whole arena holds for a beat, with a flash, before the foe rears up
    if (!red) {
      if (store.save.settings.flash) screenFlash('perf');
      arena.classList.add('hitstop');
      await hitStop(110);
      arena.classList.remove('hitstop');
    }
    await lanes.acquire('banner', 90, 3000); // the strip over the title row is ours: a notice on show gives way
    el.appendChild(b);
    // silhouette / core change happens under the banner
    drawFoe();
    arena.classList.remove('phase-accent'); void arena.offsetWidth; arena.classList.add('phase-accent');
    window.setTimeout(() => arena.classList.remove('phase-accent'), 900);
    if (!red) {
      // changed pose: the boss rears up, then settles lower and wider
      void anim(foeImg, [{ transform: 'none', filter: 'none' }, { transform: 'translateY(-8%) scale(1.08, 1.04)', filter: store.save.settings.flash ? 'brightness(2)' : 'brightness(1.3)', offset: 0.35 }, { transform: 'none', filter: 'none' }], { duration: 520, easing: 'cubic-bezier(.3,.7,.4,1)' });
      shake(foeBox, 1.4); cameraPunch(0.06); impactRing('ko', foeCenter(0.4));
    }
    const dur = red ? 900 : 1400;
    const a = b.animate([{ opacity: 0, transform: 'translateY(-12px)' }, { opacity: 1, transform: 'translateY(2px)', offset: 0.14 }, { opacity: 1, transform: 'none', offset: 0.22 }, { opacity: 1, offset: 0.86 }, { opacity: 0 }], { duration: dur });
    if (skippable) b.addEventListener('pointerdown', () => a.finish(), { once: true });
    await a.finished.catch(() => undefined);
    b.remove();
    lanes.release('banner');
    // the new pattern's first move: the intent chip redraws and pops once, so the change of rhythm reads after the banner
    renderIntent();
    if (!red) void anim(intentEl, [{ transform: 'scale(1)' }, { transform: 'scale(1.18)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: 420, easing: 'ease-out' });
    if (!skippable) store.setFlag(flag);
  };

  /** Boss entrance: letterbox bars close in, the foe rises, and its name slams down over a dark arena (tap to skip). */
  const bossIntro = async () => {
    busy = true;
    sfx('introSting', { n: 0.5 }); window.setTimeout(() => { if (!exiting) sfx('bossRoar', { n: bossNo() }); }, 480); haptic('boss');
    if (bossNo()) window.setTimeout(() => { if (!exiting) vo(`boss_c${bossNo()}_intro`); }, 1500);
    const red = reduced();
    const e = encounter.enemy;
    const weakAt = elementsOn(encounter) ? weaknessOf(encounter, state.enemy.phase) : null;
    const card = h('div', { class: 'boss-intro', role: 'status' },
      h('i', { class: 'bi-bar top' }), h('i', { class: 'bi-bar bot' }),
      h('div', { class: 'bi-card' }, h('small', null, mission?.kind === 'boss' ? 'Boss' : 'Elite'), h('b', { class: 'display' }, e.name), e.title ? h('i', { class: 'bi-title' }, e.title) : null,
        h('span', null, e.boss?.phases[0].notice ?? ''), weakAt ? h('div', { class: 'bi-weak' }, 'Weak to', glyph(weakAt), h('b', null, ELEMENTS[weakAt].name)) : null, h('em', null, 'Tap to continue')));
    arena.appendChild(card);
    arena.classList.add('intro-on'); // HP bars, intent and the foe's stats hide behind the opaque card (CSS), so nothing ghosts through it
    if (!red) {
      void anim(foeBox, [{ opacity: 0, transform: 'translateY(26px) scale(.94)' }, { opacity: 1, transform: 'none' }], { duration: 600, easing: 'cubic-bezier(.2,.8,.3,1)' });
      cameraPunch(0.05);
    }
    const bars = [...card.querySelectorAll('.bi-bar')] as HTMLElement[];
    const cardEl = card.querySelector('.bi-card') as HTMLElement;
    // B3: the full notice is shown (no clamp), so on a short arena the card scales its type down until it fits between the bars
    const room = card.clientHeight - bars.reduce((a, b) => a + b.offsetHeight, 0) - 4;
    for (let k = 1; room > 0 && cardEl.scrollHeight > room && k > 0.55; ) {
      k = Math.round((k - 0.08) * 100) / 100;
      cardEl.style.setProperty('--bi-k', String(k));
      cardEl.classList.toggle('tight', k < 0.9);
    }
    const total = red ? 900 : 1900;
    const anims: Animation[] = [];
    if (!red) {
      anims.push(card.animate([{ opacity: 0 }, { opacity: 1, offset: 0.1 }, { opacity: 1, offset: 0.88 }, { opacity: 0 }], { duration: total }));
      bars.forEach((bar, i) => anims.push(bar.animate([{ transform: `translateY(${i ? 100 : -100}%)` }, { transform: 'none', offset: 0.14 }, { transform: 'none', offset: 0.86 }, { transform: `translateY(${i ? 100 : -100}%)` }], { duration: total, easing: 'ease-out' })));
      anims.push(cardEl.animate([{ transform: 'scale(2.2)', opacity: 0 }, { transform: 'scale(.95)', opacity: 1, offset: 0.16 }, { transform: 'scale(1)', opacity: 1, offset: 0.24 }, { transform: 'scale(1)', opacity: 1, offset: 0.86 }, { transform: 'scale(1.04)', opacity: 0 }], { duration: total, easing: 'ease-out' }));
    } else anims.push(card.animate([{ opacity: 1 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], { duration: total }));
    card.addEventListener('pointerdown', () => anims.forEach((a) => a.finish()), { once: true });
    await Promise.all(anims.map((a) => a.finished.catch(() => undefined)));
    card.remove();
    arena.classList.remove('intro-on');
    busy = false;
    releaseNotes();
  };

  // ---------------------------------------------------------------- jam / breakout / abilities
  const runJam = () => {
    sfx('invalid'); buzz(30);
    const ab = HERO_ABILITY[heroId];
    if (heroId === 'vela' && ultOn(encounter) && ultimateReady(state)) { note(`No piece fits: use ${ULTIMATES.vela.name}`); renderFoot(); return; }
    if (abilityReady(state) && (ab.id === 'lantern' || ab.id === 'swap')) {
      note(`No piece fits — use ${ab.label} first`);
      renderFoot();
      return;
    }
    const opts = breakoutOptions(state);
    if (state.breakoutUsed || !opts.length) return;
    const box = h('div', { class: 'panel', style: { display: 'grid', gap: '10px', textAlign: 'center' } },
      ribbon('No moves', true),
      h('p', { style: { margin: '0' } }, `No remaining piece fits. Breakout clears one 2×2 area ${breakoutCost(state) ? 'for ' + breakoutCost(state) + ' HP' : 'for free (your first this fight)'}. It grants no Attack or Guard. Jamming a third time ends the fight.`),
      button('Choose area', 'wide', () => { closeModal(); selectMode = { kind: 'breakout', picks: [] }; highlightOptions(opts); updateCoach(); }));
    openModal(box, { dismissable: false });
  };

  const highlightOptions = (opts: number[]) => {
    board.cells.forEach((c) => c.classList.remove('opt'));
    for (const i of opts) for (const d of [0, 1, 8, 9]) board.cells[i + d]?.classList.add('opt');
  };

  board.el.addEventListener('pointerdown', (e) => {
    if (!selectMode || busy) return;
    const cellEl = (e.target as HTMLElement).closest('.cell') as HTMLElement | null;
    if (!cellEl) return;
    const idx = board.cells.indexOf(cellEl as HTMLDivElement);
    if (idx < 0) return;
    if (selectMode.kind === 'breakout') {
      const opts = breakoutOptions(state);
      const r = Math.floor(idx / 8), c = idx % 8;
      const cands = [idx, idx - 1, idx - 8, idx - 9].filter((t) => opts.includes(t) && Math.abs((t % 8) - c) <= 1 && Math.abs(Math.floor(t / 8) - r) <= 1);
      if (!cands.length) { sfx('invalid'); return; }
      void confirmBreakout(cands[0]);
    } else if (selectMode.kind === 'lantern') {
      if (!state.board[idx]) return;
      const p = selectMode.picks;
      if (p.includes(idx)) p.splice(p.indexOf(idx), 1); else if (p.length < 2) p.push(idx);
      board.cells.forEach((c, i) => c.classList.toggle('picked', p.includes(i)));
      sfx('tick');
      renderSelectBar();
    }
  });

  const confirmBreakout = async (topLeft: number) => {
    const prevBoard = state.board.slice();
    const res = breakout(state, ctx, topLeft);
    if (res.error) { note('That area cannot restore a move'); return; }
    selectMode = null;
    board.cells.forEach((c) => c.classList.remove('opt'));
    const ev = res.events.find((e) => e.type === 'breakout') as Extract<CombatEvent, { type: 'breakout' }> | undefined;
    state = res.state;
    persist();
    board.render(state, glyphs());
    if (ev) board.flashClear(ev.cells, (i) => prevBoard[i], [], T.clear);
    sfx('armorBreak'); buzz(40);
    if (ev) dmgPop({ kind: 'hurt', amount: ev.hpCost, max: state.maxHp }, 'hero');
    renderAll();
    await afterAction();
  };

  const selectBar = h('div', { class: 'select-bar' });
  foot.appendChild(selectBar);
  const renderSelectBar = () => {
    if (!selectMode || selectMode.kind === 'breakout') { selectBar.replaceChildren(); selectBar.classList.remove('show'); return; }
    const n = selectMode.picks.length;
    selectBar.classList.add('show');
    selectBar.replaceChildren(
      button('Cancel', 'plum sm', () => { selectMode = null; board.cells.forEach((c) => c.classList.remove('picked')); renderSelectBar(); renderTray(); updateCoach(); }),
      button(selectMode.kind === 'lantern' ? `Remove ${n}` : 'Swap', 'sm' + (n ? '' : ' disabled'), () => confirmAbility()));
  };

  const onSwapPick = (slot: number) => {
    if (!selectMode || selectMode.kind !== 'swap') return;
    selectMode.picks = [slot];
    sfx('tick');
    renderTray();
    renderSelectBar();
  };

  const onAbility = async () => {
    if (busy || paused || drag || state.phase !== 'placement' || !abilityReady(state)) return;
    const ab = HERO_ABILITY[heroId];
    if (ab.id === 'lantern') { selectMode = { kind: 'lantern', picks: [] }; renderSelectBar(); updateCoach(); return; }
    if (ab.id === 'swap') { selectMode = { kind: 'swap', picks: [] }; renderSelectBar(); updateCoach(); return; }
    await doAbility({});
  };

  const confirmAbility = async () => {
    if (!selectMode) return;
    const args = selectMode.kind === 'lantern' ? { cells: selectMode.picks.slice() } : { slot: selectMode.picks[0] };
    selectMode = null;
    board.cells.forEach((c) => c.classList.remove('picked'));
    renderSelectBar();
    await doAbility(args);
  };

  const doAbility = async (args: { cells?: number[]; slot?: number }) => {
    const res = useAbility(state, ctx, args);
    if (res.error) { note(res.error.includes('status') ? 'No status to cancel this turn' : 'Ability not available'); return; }
    state = res.state;
    track(res.events);
    tally.abilities++;
    persist();
    sfx('ability'); buzz(25);
    const ev = res.events.find((e) => e.type === 'ability') as Extract<CombatEvent, { type: 'ability' }> | undefined;
    if (ev) floatText(ev.label, heroBox, 'perk');
    void anim(abilityBtn, [{ transform: 'scale(1)' }, { transform: 'scale(1.06)' }, { transform: 'scale(1)' }], { duration: 220 });
    renderAll();
    await afterAction();
  };

  // ---------------------------------------------------------------- progress events
  /** Emit this encounter's events once (idempotent by id). Never in practice or trials. */
  const emitProgress = (won: boolean) => {
    if (sandbox || !mission) return;
    const evs: ProgressEvent[] = [];
    let seq = tally.attempt * 1000;
    const base = { missionId: mission.id, chapter: mission.chapter, weapon: weapon.id, hero: heroId };
    const push = (kind: ProgressEvent['kind'], extra: Partial<ProgressEvent> = {}) => evs.push({ id: `${txId}:${encIndex}:${seq++}`, kind, ...base, ...extra });
    for (const g of tally.strikes) push('strike', { grade: g });
    for (const g of tally.guards) push('guard', { grade: g });
    for (let i = 0; i < tally.armorBreaks; i++) push('armor_break');
    for (const n of tally.multiClears) push('multi_clear', { value: n });
    for (let i = 0; i < tally.abilities; i++) push('ability_used');
    if (won) {
      push('encounter_won');
      if (encIndex === mission.encounters.length - 1) {
        push('mission_won');
        if (mission.kind === 'boss' || !!encounter.enemy.boss) push('boss_won');
      }
    }
    store.set(recordProgressEvents(store.save, evs));
  };

  // ---------------------------------------------------------------- outcomes
  const onEncounterWon = async () => {
    busy = true;
    // between fights of one mission: a short accent that ducks (not stops) the battle loop; the
    // full victory stinger is kept for the end of the mission (and of practice or a trial)
    const missionContinues = !sandbox && !!mission && encIndex < mission.encounters.length - 1;
    setHeartbeat(0);
    sfx(missionContinues ? 'encounterClear' : 'victory'); haptic('win');
    if (!missionContinues) { vo('ann_victory', { delay: 380 }); window.setTimeout(() => vo(`${heroId}_victory`), 2100); }
    await anim(foeBox, [{ opacity: 1, transform: 'none', filter: 'none' }, { opacity: 0, transform: 'translateY(20px) scale(.9)', filter: 'brightness(3)' }], { duration: missionContinues ? 240 : 450, easing: 'ease-in', fill: 'forwards' });
    foeImg.getAnimations().forEach((a) => a.cancel());
    drawHero('victory');
    if (practice) {
      const box = h('div', { class: 'panel', style: { display: 'grid', gap: '12px', textAlign: 'center' } },
        ribbon('Practice done', true), h('p', { style: { margin: '0' } }, `${weapon.name}: ${weapon.description}`),
        h('div', { style: { display: 'grid', gap: '10px' } },
          button('Again', 'plum', () => { closeModal(); app.replace('combat', { practice: weapon.id }); }),
          button('Done', 'wide', () => { closeModal(); exitCombat(); })));
      openModal(box, { dismissable: false });
      return;
    }
    if (trial) { finishTrial(true); return; }
    if (challenge) { finishChallenge(true); return; }
    if (climb) { await wait(reduced() ? 80 : 650); exiting = true; climbFinish(state); return; }
    if (league) { await wait(reduced() ? 80 : 650); exiting = true; leagueFinish(state); return; }
    if (encounter.tutorial && !store.save.flags[`tut:${encounter.tutorial}`]) store.setFlag(`tut:${encounter.tutorial}`);
    emitProgress(true);
    if (mission && encIndex < mission.encounters.length - 1) {
      await wait(reduced() ? 60 : 220);
      prior = mergeStats(prior, state.stats);
      hpCarry = state.hp;
      const ultCarry = state.ult; // the ultimate meter stays between the fights of a mission
      encIndex += 1;
      encounter = withMercy(mission.encounters[encIndex], mercyPct(store.save, mission.id));
      ctx = ctxFor(encounter);
      lanes.clear(); stopDirector(); // nothing said about the last foe may show over the next one
      state = createCombat(encounter, { hero: heroId, weapon, maxHp: heroDef.maxHp, hp: hpCarry, seed: seedFor(store.save.rngSeed, txId, encIndex), ...mpOpening(), mods: runeFx, ult: ultCarry });
      tally = freshTally(encIndex);
      pendingTiming = null;
      perfectChain = 0; paintChain(); // the chain lives within one fight
      crackStage = 0;
      persist();
      foeBox.style.opacity = ''; foeBox.style.transform = ''; foeBox.style.filter = '';
      foeBox.getAnimations().forEach((a) => a.cancel());
      heroPose = 'battle'; // the cheer of the last fight ends as the next foe steps in
      drawActors();
      renderAll();
      note(`Fight ${encIndex + 1}: ${encounter.enemy.name}`);
      playMusic(musicCue());
      await anim(foeBox, [{ opacity: 0, transform: 'translateX(60px)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'ease-out' });
      busy = false;
      return;
    }
    if (!mission) return;
    const stats = mergeStats(prior, state.stats);
    const r = completeMission(store.save, mission.id, { txId, hpFraction: state.hp / state.maxHp, stats, weapon: weapon.id, nowMs: Date.now() });
    store.set(r.save);
    await wait(reduced() ? 80 : 350);
    exiting = true;
    app.replace('victory', { missionId: mission.id, summary: r.summary, hp: state.hp, maxHp: state.maxHp, weapon: weapon.id, contractsBefore, fightStats: fightStats(true) });
  };

  /** The trial goal can no longer be met: offer Retry right away (the fight may continue as practice). */
  let goalLostOffered = false;
  const offerTrialRetry = () => {
    if (!trial) return;
    const g = trialGoalStatus(trial.id, runStats, state.turn);
    const box = h('div', { class: 'panel', style: { display: 'grid', gap: '12px', textAlign: 'center' } },
      ribbon('Goal missed', true),
      h('p', { style: { margin: '0' } }, `${trial.def.goal} ${g?.unmet ?? ''}`.trim()),
      h('p', { style: { margin: '0', fontSize: '14px', color: 'var(--ivory-dim)' } }, trial.def.tip),
      h('div', { style: { display: 'grid', gap: '10px' } },
        button('Retry', 'wide', () => { closeModal(); exiting = true; app.replace('combat', { trial: trial.id }); }),
        button('Keep playing', 'plum wide', () => { closeModal(); }),
        button('Exit trial', 'plum wide', () => { closeModal(); exitCombat(); })));
    openModal(box, { dismissable: false });
  };

  const finishTrial = (won: boolean) => {
    if (!trial) return;
    runStats = { ...runStats, won, turns: Math.max(runStats.turns, state.turn) };
    const met = won && trialGoalMet(trial.id, runStats);
    const unmet = trialGoalStatus(trial.id, runStats, state.turn)?.unmet ?? '';
    let msg = `${trial.def.title}: ${trial.def.goal}`;
    if (met) {
      const out = completeTrial(store.save, trial.id, runStats);
      if (out.ok) { store.set(out.save); msg = `Badge earned: ${out.badge ?? trial.def.badge}. +${out.masteryGain} mastery, +${out.tokenGain} tokens.`; }
      else msg = 'Goal met again. Rewards were already claimed.';
    } else if (won) msg = `Enemy defeated, but the goal was not met. ${unmet} ${trial.def.tip}`;
    else msg = `Defeated. Goal: ${trial.def.goal} ${trial.def.tip}`;
    const box = h('div', { class: 'panel', style: { display: 'grid', gap: '12px', textAlign: 'center' } },
      ribbon(met ? 'Trial complete' : 'Trial failed', true), h('p', { style: { margin: '0' } }, msg),
      h('div', { style: { display: 'grid', gap: '10px' } },
        button('Retry', 'plum', () => { closeModal(); exiting = true; app.replace('combat', { trial: trial.id }); }),
        button('Done', 'wide', () => { closeModal(); exitCombat(); })));
    openModal(box, { dismissable: false });
  };

  // ---------------------------------------------------------------- Boss Challenge: rule card and result card
  const ruleCard = () => {
    if (!challenge) return;
    const d = challenge.def;
    const rec = challengeRecord(store.save, challenge.id);
    const hero = getHero(challenge.sess.loadout.hero);
    const best = rec.cleared ? `Best: ${rec.bestTurns !== undefined ? turnsText(rec.bestTurns) : '– turns'}, ${rec.bestHp ?? '–'} HP left` : 'Not cleared yet';
    const box = h('div', { class: 'panel chal-card', role: 'dialog', 'aria-label': `${d.title} rules` },
      ribbon(d.title, true),
      h('div', { class: 'chal-body scroll-y' },
      h('p', { class: 'chal-lesson' }, d.lesson),
      h('ul', { class: 'chal-rules' }, ...d.ruleCard.map((r) => h('li', null, r))),
      h('div', { class: 'chal-loan' }, h('small', null, 'Loaner loadout'),
        h('b', null, `${hero?.name ?? 'Hero'} • ${weapon.name}`), h('span', { class: 'num' }, `${challenge.sess.maxHp} HP, full on every entry`)),
      h('div', { class: 'chal-goal' }, h('small', null, 'Mastery goal (optional)'), h('span', null, d.masteryGoal.text), rec.mastered ? h('em', null, 'Earned') : null),
      h('p', { class: 'chal-note' }, `${best}. ${CHALLENGE_REPLAY_TEXT}`)),
      h('div', { class: 'chal-actions' },
        button('Start', 'gold big wide', () => { closeModal(); sfx('tap'); }),
        h('button', { class: 'link-btn', type: 'button', onclick: () => { closeModal(); exitCombat(); } }, 'Back')));
    openModal(box, { dismissable: false });
  };

  const finishChallenge = (won: boolean) => {
    if (!challenge) return;
    const before = challengeRecord(store.save, challenge.id);
    runStats = { ...runStats, won, turns: Math.max(runStats.turns, state.turn) };
    const out = completeChallenge(store.save, challenge.id, { won, stats: runStats, turns: state.turn, hpLeft: Math.max(0, state.hp) });
    if (!out.error) store.set(out.save);
    const rec = challengeRecord(store.save, challenge.id);
    const g = challengeGoalStatus(challenge.id, runStats);
    const goalMet = won && !!g?.done;
    const kids: Node[] = [];
    // first discoveries lead: a skin or crest gets the large silhouette reveal
    // a skin outranks a crest (Ironbound is the long-term goal); the other stays a reward row
    const showcase = (out.rewards.find((r) => r.kind === 'skin') ?? out.rewards.find((r) => r.kind === 'crest')) as { kind: 'skin' | 'crest'; id: string } | undefined;
    if (showcase) kids.push(revealBlock(showcase.kind, showcase.id));
    if (out.firstClear) kids.push(h('div', { class: 'chal-row first' }, h('small', null, 'First clear'), h('div', { class: 'chal-rewards' }, ...out.rewards.filter((r) => r !== showcase).map((r) => rewardLine(r)))));
    else if (won) kids.push(h('div', { class: 'chal-row' }, h('small', null, 'Replay'), h('span', null, 'Rewards were paid on the first clear.')));
    kids.push(h('div', { class: 'chal-row' + (goalMet ? ' met' : '') }, h('small', null, 'Mastery goal'),
      h('span', null, challenge.def.masteryGoal.text), h('b', null, out.mastery ? 'Met! Crest earned' : goalMet ? 'Met' : g ? `${g.label}` : 'Not met')));
    if (won) {
      const pb = out.personalBest;
      kids.push(h('div', { class: 'chal-row' + (pb ? ' pb' : '') }, h('small', null, pb ? 'New personal best' : 'Personal best'),
        h('span', { class: 'num' }, `${plural(rec.bestTurns ?? state.turn, 'turn')} • ${rec.bestHp ?? state.hp} HP left`),
        pb && before.cleared ? h('em', { class: 'num' }, `was ${before.bestTurns !== undefined ? turnsText(before.bestTurns) : '– turns'} • ${before.bestHp ?? '–'} HP`) : null));
    } else kids.push(h('p', { class: 'chal-note' }, `Defeated on turn ${state.turn}. ${challenge.def.lesson.replace(/\.$/, '')}. Retry starts fresh at full HP.`));
    // newly granted weapon or skin: equip it from here (same chooser as the victory summary)
    const equipBtn = equipChoice(out.rewards.filter((r) => r.kind === 'weapon' || r.kind === 'skin') as { kind: 'weapon' | 'skin'; id: string }[]);
    const box = h('div', { class: 'panel chal-card result', role: 'dialog', 'aria-label': won ? 'Challenge cleared' : 'Challenge failed' },
      ribbon(won ? 'Challenge cleared' : 'Challenge failed', true), h('div', { class: 'chal-body scroll-y' }, ...kids),
      h('div', { class: 'chal-actions' + (equipBtn ? ' three' : ' two') },
        equipBtn,
        button('Retry', won ? 'plum wide' : 'gold wide', () => { closeModal(); exiting = true; app.replace('combat', { challenge: challenge.id }); }),
        button('Exit', won ? 'gold wide' : 'plum wide', () => { closeModal(); exitCombat(); })));
    openModal(box, { dismissable: false });
    if (won) { sfx(out.mastery ? 'mastery' : out.firstClear ? 'fanfare' : 'glint'); buzz(30); }
  };

  const onDefeat = async () => {
    busy = true;
    setHeartbeat(0);
    sfx('defeat'); haptic('lose'); vo('ann_defeat', { delay: 500 });
    await anim(heroBox, [{ opacity: 1, transform: 'none' }, { opacity: 0.35, transform: 'translateY(10px) rotate(-8deg)' }], { duration: 500, fill: 'forwards' });
    if (practice) { toast('Practice ended'); exiting = true; app.replace('combat', { practice: weapon.id }); return; }
    if (trial) { finishTrial(false); return; }
    if (challenge) { finishChallenge(false); return; }
    if (climb) { await wait(reduced() ? 80 : 500); exiting = true; climbFinish(state); return; }
    if (league) { await wait(reduced() ? 80 : 500); exiting = true; leagueFinish(state); return; }
    emitProgress(false);
    // Retry mercy: count this loss (boss and challenge missions; the retry keeps its active encounter).
    // Also pays the small consolation XP (capped per mission and per day, see core/level.ts); `xp` goes to the defeat screen.
    const loss = recordLoss(store.save, mission!.id, Date.now());
    store.set(loss.save);
    persist();
    const reason = state.phase === 'defeat' && state.hp > 0 ? 'jam' : 'hp';
    // the actual cause: the killing attack, a burn tick or a thorn burst
    const cause = reason === 'jam' ? 'jam' : lastHit?.name ?? encounter.enemy.name;
    exiting = true;
    app.replace('defeat', { missionId: mission!.id, xp: loss.xp, reason, enemy: encounter.enemy.name, cause, causeKind: reason === 'jam' ? 'jam' : lastHit?.kind ?? 'attack', fightStats: fightStats(false) });
  };

  // ---------------------------------------------------------------- pause
  let keepPaused = false;
  const openPause = (reopen = false) => {
    if (exiting) return;
    if (paused && !reopen) return;
    cancelDrag();
    if (!paused) {
      paused = true;
      if (timing) timing.sess = pauseSess(timing.sess, performance.now());
    }
    const s = store.save.settings;
    const toggle = (label: string, icon: keyof typeof ICONS, on: boolean, set: (v: boolean) => void) => {
      const t = h('button', { class: 'toggle' + (on ? ' on' : ''), role: 'switch', 'aria-checked': String(on), 'aria-label': label });
      t.addEventListener('click', () => { const v = !t.classList.contains('on'); t.classList.toggle('on', v); t.setAttribute('aria-checked', String(v)); set(v); });
      const ic = svg(ICONS[icon], 'ico'); ic.style.cssText = 'width:24px;height:24px;color:var(--gold-hi)';
      return h('div', { class: 'toggle-row' }, h('span', { style: { display: 'flex', alignItems: 'center', gap: '10px' } }, ic, label), t);
    };
    const box = h('div', { class: 'panel pause-panel' },
      ribbon('Paused'),
      button('Resume', 'wide', () => closeModal()),
      button('Settings', 'plum wide', () => { keepPaused = true; closeModal(); openSettings(() => openPause(true)); }),
      button('Damage guide', 'plum wide', () => { keepPaused = true; closeModal(); openDamageGuide(() => openPause(true)); }),
      button(sandbox && !climb && !league ? (trial ? 'Exit trial' : challenge ? 'Exit challenge' : 'Exit practice') : 'Save and exit', 'plum wide', () => { closeModal(); exitCombat(); }),
      h('div', { class: 'pause-sep' }),
      toggle('Audio', 'sound', !store.muted, (v) => store.toggleMute(!v)),
      toggle('Haptics', 'haptics', s.haptics, (v) => store.setSettings({ haptics: v })));
    openModal(box, { onClose: () => { if (keepPaused) { keepPaused = false; return; } onUnpause(); } });
  };
  const onUnpause = () => {
    if (exiting) return;
    paused = false;
    // resume from the frozen position after a short countdown (shown on the scale)
    if (timing) timing.sess = resumeSess(timing.sess, performance.now(), 900);
  };
  const exitCombat = () => {
    exiting = true;
    paused = false;
    cancelDrag();
    if (timing) { cancelAnimationFrame(timing.raf); timing = null; }
    persist();
    if (climb) app.replace('climbrun'); else if (sandbox) app.back(); else app.reset('home');
  };

  // ---------------------------------------------------------------- FX director
  /**
   * The moment stamps (damage number -> grade stamp -> K.O.) are queued and play in sequence: each starts `gap` ms
   * after the one before, in a lane of its own inside the arena, so two of them are never on the same pixels at the same time.
   * `quietAt` is when the last stamp has mostly faded: banners that would sit on top of them (YOUR MOVE) wait for it.
   * While a stamp is up the intent card dims (`.fx-moment`) so big type never fights its text.
   */
  const dq: Array<{ run: () => void; gap: number }> = [];
  let dqTimer = 0, dqLive = false, momentTimer = 0, quietAt = 0;
  const markFx = (ms: number) => { quietAt = Math.max(quietAt, performance.now() + ms); };
  const momentFx = (ms: number) => {
    arena.classList.add('fx-moment');
    window.clearTimeout(momentTimer);
    momentTimer = window.setTimeout(() => arena.classList.remove('fx-moment'), ms);
  };
  const dqPump = () => {
    const it = dq.shift();
    if (!it || exiting) { dqLive = false; return; }
    it.run();
    dqTimer = window.setTimeout(dqPump, reduced() ? Math.min(it.gap, 90) : it.gap);
  };
  const direct = (run: () => void, gap: number) => { dq.push({ run, gap }); if (!dqLive) { dqLive = true; dqPump(); } };
  const stopDirector = () => { dq.length = 0; dqLive = false; window.clearTimeout(dqTimer); window.clearTimeout(momentTimer); };

  // ---------------------------------------------------------------- adaptive FX budget
  /**
   * During a clear or a strike a light rAF probe times the frames. Two CONSECUTIVE frames over 50 ms mean the device
   * cannot afford the full show: shard count, glow (waves, rim accent, flashes) and particles are cut for the rest of
   * the fight (BoardView `maxShards` / `lowFx`, fewer sparks and bursts, plainer text glow via `.fx-low`). 150 calm
   * frames (about 2.5 s of probed time) bring the full budget back. Gaps over 1.5 s are a hidden tab, not slowness.
   * Presentation only: nothing here touches the combat state or the timing clock.
   */
  const FX_SLOW_MS = 50, FX_CALM_FRAMES = 150;
  const mon = { raf: 0, last: 0, slow: 0, calm: 0, until: 0, cuts: 0, restores: 0 };
  const setFxLow = (v: boolean) => {
    if (fxLow === v) return;
    fxLow = v;
    el.classList.toggle('fx-low', v);
    if (v) mon.cuts++; else mon.restores++;
  };
  const watchFrames = (ms: number) => {
    if (!fxAdaptive || exiting) return;
    mon.until = Math.max(mon.until, performance.now() + ms);
    if (mon.raf) return;
    mon.last = 0; mon.slow = 0;
    const tick = (ts: number) => {
      mon.raf = 0;
      if (mon.last) {
        const dt = ts - mon.last;
        if (dt > FX_SLOW_MS && dt < 1500) { mon.calm = 0; if (++mon.slow >= 2) setFxLow(true); }
        else if (dt <= FX_SLOW_MS) { mon.slow = 0; if (fxLow && ++mon.calm >= FX_CALM_FRAMES) { setFxLow(false); mon.calm = 0; } }
        else mon.slow = 0;
      }
      mon.last = ts;
      if (!exiting && ts < mon.until) mon.raf = requestAnimationFrame(tick); else mon.last = 0;
    };
    mon.raf = requestAnimationFrame(tick);
  };

  // ---------------------------------------------------------------- effects (pooled)
  const pool = new Map<string, HTMLElement[]>();
  const fxEl = (key: string): HTMLElement => {
    let list = pool.get(key);
    if (!list) { list = []; pool.set(key, list); }
    let e = list.find((x) => x.style.display === 'none' || !x.style.display);
    if (!e) {
      e = h('div', { class: 'fxs' });
      const src = img(key);
      if (src) e.style.backgroundImage = `url("${src}")`; else e.classList.add('css-slash');
      // sparks fly from the board to the counters and the flashes cover the screen: they use the open layer; everything else stays in the arena
      (key === 'spark' || key.startsWith('flash-') ? fx : fxa).appendChild(e);
      list.push(e);
    }
    return e;
  };
  const SPRITE_ASPECT: Record<string, number> = { fx_slash_greatsword: 512 / 285, fx_slash_twin: 400 / 348, fx_impact_hammer: 400 / 207, fx_thrust_spear: 512 / 116, fx_arrow_trail: 512 / 135, fx_guard_shield: 1, fx_armor_shatter: 360 / 358 };
  /** Play a pooled sprite centred at (x, y) local px with height hgt; returns when done. */
  const playFx = (key: string, at: { x: number; y: number }, hgt: number, rot: number, dur: number, style: string): Promise<void> => {
    if (gl?.on || (reduced() && style !== 'shatter')) return Promise.resolve();
    const e = fxEl(key);
    const css = e.classList.contains('css-slash');
    const w = css ? hgt * 1.6 : hgt * (SPRITE_ASPECT[key] ?? 1);
    const hh = css ? 16 : hgt;
    Object.assign(e.style, { display: 'block', width: `${w}px`, height: `${hh}px`, left: `${at.x - w / 2}px`, top: `${at.y - hh / 2}px` });
    let frames: Keyframe[];
    switch (style) {
      case 'arc': frames = [{ opacity: 0, transform: `rotate(${rot - 18}deg) scale(.7)` }, { opacity: 1, transform: `rotate(${rot}deg) scale(1.05)`, offset: 0.35 }, { opacity: 0, transform: `rotate(${rot + 8}deg) scale(1.12)` }]; break;
      case 'pair': frames = [{ opacity: 0, transform: `rotate(${rot}deg) scale(.6)` }, { opacity: 1, transform: `rotate(${rot}deg) scale(1)`, offset: 0.3 }, { opacity: 0, transform: `rotate(${rot}deg) scale(1.08)` }]; break;
      case 'slam': frames = [{ opacity: 0, transform: 'scaleX(.4) scaleY(.6)', transformOrigin: '50% 100%' }, { opacity: 1, transform: 'scaleX(1.05) scaleY(1)', offset: 0.25, transformOrigin: '50% 100%' }, { opacity: 0, transform: 'scaleX(1.25) scaleY(.9)', transformOrigin: '50% 100%' }]; break;
      case 'thrust': frames = [{ opacity: 0, transform: 'translateX(-40%) scaleX(.5)' }, { opacity: 1, transform: 'translateX(0) scaleX(1)', offset: 0.35 }, { opacity: 0, transform: 'translateX(12%) scaleX(1.1)' }]; break;
      case 'shield': frames = [{ opacity: 0, transform: 'scale(.6)' }, { opacity: 0.85, transform: 'scale(1)', offset: 0.3 }, { opacity: 0, transform: 'scale(1.1)' }]; break;
      case 'shield-perfect': frames = [{ opacity: 0, transform: 'scale(.5)', filter: 'brightness(1.6)' }, { opacity: 1, transform: 'scale(1.08)', offset: 0.3, filter: 'brightness(1.3)' }, { opacity: 0, transform: 'scale(1.2)', filter: 'none' }]; break;
      case 'shatter': frames = [{ opacity: 0, transform: 'scale(.6)' }, { opacity: 1, transform: 'scale(1)', offset: 0.2 }, { opacity: 0, transform: 'scale(1.35)' }]; break;
      default: frames = [{ opacity: 1 }, { opacity: 0 }];
    }
    const a = e.animate(frames, { duration: dur, easing: 'ease-out' });
    return a.finished.catch(() => undefined).then(() => { e.style.display = 'none'; });
  };
  const foeCenter = (fy = 0.45) => { const r = localRect(foeImg); return { x: r.left + r.width / 2, y: r.top + r.height * fy }; };
  const heroCenter = () => { const r = localRect(heroBox); return { x: r.left + r.width * 0.62, y: r.top + r.height * 0.45 }; };
  const contactFx = (m: FamilyMotion, grade: TimingGrade) => {
    const hgt = Math.min(foeImg.clientHeight || arenaH * 0.6, arenaH * 0.8);
    const big = grade === 'perfect' ? 1.15 : 1;
    switch (weapon.family) {
      case 'greatsword': void playFx(m.fx, foeCenter(0.42), hgt * 0.75 * big, -8, 260, 'arc'); break;
      case 'twin': {
        void playFx(m.fx, foeCenter(0.4), hgt * 0.55 * big, 0, 200, 'pair');
        if (!reduced()) setTimeout(() => void playFx(m.fx, foeCenter(0.5), hgt * 0.5 * big, 90, 200, 'pair'), 70);
        break;
      }
      case 'hammer': { const r = localRect(foeImg); void playFx(m.fx, { x: r.left + r.width / 2, y: r.top + r.height - hgt * 0.22 }, hgt * 0.45 * big, 0, 320, 'slam'); break; }
      case 'spear': void playFx(m.fx, foeCenter(0.45), hgt * 0.2 * big, 0, 220, 'thrust'); break;
      case 'bow': void playFx('fx_slash_twin', foeCenter(0.45), hgt * 0.3, 45, 160, 'pair'); break;
    }
  };
  const projectile = async (key: string, dur: number) => {
    if (gl?.on) { await wait(dur); return; }
    const hc = heroCenter(), fc = foeCenter(0.45);
    const e = fxEl(key);
    const hgt = arenaH * 0.12, w = hgt * (SPRITE_ASPECT[key] ?? 4);
    Object.assign(e.style, { display: 'block', width: `${w}px`, height: `${hgt}px`, left: `${hc.x - w / 2}px`, top: `${hc.y - hgt / 2}px` });
    const a = e.animate([{ transform: 'translateX(0)', opacity: 0.4 }, { transform: `translateX(${fc.x - hc.x - w * 0.3}px)`, opacity: 1 }], { duration: dur, easing: 'cubic-bezier(.3,.1,.6,1)' });
    await a.finished.catch(() => undefined);
    e.style.display = 'none';
  };
  /** Arena-local bounds for floaters: below the HUD row, above the arena floor (cached at layout, no reads here). */
  const arenaLane = () => laneBox;
  /** Big grade call-out on a solid plate near the actor it concerns ('PERFECT +25%' over the foe at contact). */
  const popGrade = (text: string, g: TimingGrade, anchor: HTMLElement, sub = '') => {
    lanes.push(laneOf(anchor), { pri: 60, hold: g === 'perfect' ? 760 : 560, maxWait: 2200, waitFor: ['centre'], run: () => showGrade(text, g, anchor, sub) });
  };
  const showGrade = (text: string, g: TimingGrade, anchor: HTMLElement, sub: string): HTMLElement => {
    const e = fxEl('grade-pop');
    e.className = `fxs grade-pop g-${g}`;
    e.style.backgroundImage = '';
    e.replaceChildren(text, ...(sub ? [h('small', null, sub)] : []));
    Object.assign(e.style, { display: 'block', width: '', height: '', left: '0px', top: '0px' });
    const r = localRect(anchor), lane = arenaLane();
    // small phone, large text: a tighter stamp, so its tilt still clears the intent strip
    if (sub && e.offsetHeight * 1.25 > lane.bottom - lane.top) e.classList.add('tight');
    // a short arena: one low line along the floor, so neither fighter's face goes under it
    const row = arenaH < 200;
    e.classList.toggle('row', row);
    const w = e.offsetWidth, hh = e.offsetHeight;
    // on its own fighter (the foe for a strike, the hero for a guard) but below the face: the stamp's top edge starts under
    // the head (critic P1-19), clamped inside the arena lane
    // a short arena has no room under the head: the stamp takes the gap between the two fighters instead
    const below = r.top + r.height * 0.38 + 10; // face bottom, plus the stamp's tilt
    const roomy = below + hh <= lane.bottom;
    const x = roomy && !row ? Math.min(lane.right - w / 2, Math.max(lane.left + w / 2, r.left + r.width / 2)) : lane.bankMid;
    const y = row ? lane.bottom - hh / 2 : Math.min(lane.bottom - hh / 2, Math.max(lane.top + hh / 2, below + hh / 2));
    Object.assign(e.style, { left: `${x}px`, top: `${y}px` });
    markFx(g === 'perfect' ? 760 : 520);
    // Perfect lands like a stamp (huge -> slightly small -> settled); Good pops; both hold, then lift away
    const tilt = row ? 0 : -3;
    const frames: Keyframe[] = g === 'perfect' && !reduced()
      ? [{ opacity: 0, transform: row ? 'translate(-50%,-50%) scale(1.3)' : 'translate(-50%,-50%) scale(2.3) rotate(-7deg)' }, { opacity: 1, transform: `translate(-50%,-50%) scale(.94) rotate(${tilt}deg)`, offset: 0.14 }, { transform: `translate(-50%,-50%) scale(1.1) rotate(${tilt}deg)`, offset: 0.24 }, { opacity: 1, transform: `translate(-50%,-50%) scale(1) rotate(${tilt}deg)`, offset: 0.34 }, { opacity: 1, transform: `translate(-50%,-50%) scale(1) rotate(${tilt}deg)`, offset: 0.74 }, { opacity: 0, transform: `translate(-50%,-75%) scale(1) rotate(${tilt}deg)` }]
      : [{ opacity: 0, transform: 'translate(-50%,-50%) scale(.6)' }, { opacity: 1, transform: `translate(-50%,-50%) scale(${g === 'perfect' ? 1.1 : 1.05})`, offset: 0.18 }, { opacity: 1, transform: 'translate(-50%,-50%) scale(1)', offset: 0.7 }, { opacity: 0, transform: 'translate(-50%,-70%) scale(1)' }];
    const a = e.animate(frames, { duration: g === 'perfect' ? 1000 : 700, easing: 'ease-out' });
    void a.finished.catch(() => undefined).then(() => { e.style.display = 'none'; });
    return e;
  };

  /** Perk chip explainer: a solid plate inside the arena just above its floor (clear of the HP plates), ~3 s. */
  let tipEl: HTMLElement | null = null, tipTimer = 0;
  const chipTip = (text: string) => {
    lanes.push('centre', { pri: 80, hold: 3200, maxWait: 0, key: 'tip', waitFor: ['foe', 'hero'], run: () => showChipTip(text) });
  };
  const showChipTip = (text: string): HTMLElement => {
    tipEl?.remove(); clearTimeout(tipTimer);
    const lane = arenaLane();
    const t = h('div', { class: 'chip-tip', role: 'status' }, text);
    t.style.maxWidth = `${lane.right - lane.left}px`;
    fx.appendChild(t);
    Object.assign(t.style, { left: `${(lane.left + lane.right) / 2}px`, top: `${localRect(strip).top}px` });
    tipEl = t;
    holdStrip(3200); // the tip sits on the HUD strip; the chips under it step aside
    tipTimer = window.setTimeout(() => { t.remove(); if (tipEl === t) tipEl = null; }, 3200);
    return t;
  };
  /** The HUD strip lends itself to one popup at a time (perk label, tip): its own chips fade while it does. */
  let stripBusy = 0;
  const holdStrip = (ms: number) => {
    stripBusy++; arena.classList.add('strip-busy');
    window.setTimeout(() => { if (--stripBusy <= 0) { stripBusy = 0; arena.classList.remove('strip-busy'); } }, ms);
  };
  /** Perk labels stack in the arena lane so two at once never overlap. */
  let perkStack = { n: 0, at: 0 };
  const showFloatText = (text: string, anchor: HTMLElement, cls: string): HTMLElement => {
    const f = h('div', { class: `ftext ${cls}` }, text);
    (anchor === bank ? fx : fxa).appendChild(f);
    let x: number, y: number;
    const lane = arenaLane();
    // one line inside the arena: shrink the type (down to 11 px) rather than wrap
    const fitLine = (room: number) => {
      if (f.offsetWidth <= room) return;
      const px = parseFloat(getComputedStyle(f).fontSize) || 15;
      f.style.fontSize = `${Math.max(11, Math.floor(px * room / f.offsetWidth))}px`;
    };
    // every label rests on the arena floor (the fighters' feet), never on a face, the intent strip or the HP plates
    const floorY = (hh: number) => lane.bottom - hh - 1;
    if (anchor === bank) {
      // perk and counter labels: centred between the fighters, on the floor
      const now = performance.now();
      perkStack = now - perkStack.at < 700 ? { n: perkStack.n + 1, at: now } : { n: 0, at: now };
      f.classList.add('lane');
      // in the gap between the two fighters' bodies (on a narrow phone the arena centre is only that gap)
      const hr = localRect(heroBox), fr = localRect(foeImg);
      const gL = hr.left + hr.width * 0.78, gR = fr.left + fr.width * 0.22;
      const gap = gR - gL > 60 ? { l: gL, r: gR } : null;
      const room = gap ? Math.max(60, gap.r - gap.l - 4) : Math.min(lane.right - lane.left, Math.max(150, (lane.right - lane.left) * 0.62));
      fitLine(room);
      // still too wide at the smallest type: two short lines in the gap rather than one over a fighter
      if (gap && f.offsetWidth > room) Object.assign(f.style, { whiteSpace: 'normal', width: `${room}px`, textAlign: 'center', lineHeight: '1.05' });
      const w = f.offsetWidth, hh = f.offsetHeight;
      x = Math.min(lane.right - w / 2, Math.max(lane.left + w / 2, gap ? (gap.l + gap.r) / 2 : lane.bankMid));
      y = floorY(hh);
    } else {
      // hero / enemy labels ('No damage', 'Burn!'): at their own feet, clamped inside the arena
      const r = localRect(anchor);
      fitLine(Math.max(110, r.width * 1.1));
      const w = f.offsetWidth, hh = f.offsetHeight;
      x = Math.min(lane.right - w / 2, Math.max(lane.left + w / 2, r.left + r.width / 2));
      y = floorY(hh);
      // sub-labels ('4 blocked') sit a line above, so the two never stack on each other
      if (cls.includes('sub')) y = Math.max(lane.top, y - hh - 2);
    }
    Object.assign(f.style, { left: `${x}px`, top: `${y}px` });
    const rise = anchor === bank ? [{ transform: 'translate(-50%, 6px) scale(.85)', opacity: 0 }, { transform: 'translate(-50%, 0) scale(1)', opacity: 1, offset: 0.15 }, { transform: 'translate(-50%, 0)', opacity: 1, offset: 0.8 }, { transform: 'translate(-50%, -8px)', opacity: 0 }]
      : [{ transform: 'translate(-50%, 0) scale(.8)', opacity: 0 }, { transform: 'translate(-50%, -8px) scale(1)', opacity: 1, offset: 0.2 }, { transform: 'translate(-50%, -20px)', opacity: 0 }];
    void anim(f, rise, { duration: anchor === bank ? 1300 : 1000, easing: 'ease-out' }).then(() => f.remove());
    return f;
  };
  /** The lane a popup anchored to `anchor` runs in: the foe's, the hero's, or the arena-wide one (counters / perks). */
  const laneOf = (anchor: HTMLElement): LaneName => (anchor === foeBox ? 'foe' : anchor === heroBox ? 'hero' : 'centre');
  const floatText = (text: string, anchor: HTMLElement, cls: string) => {
    const centre = anchor === bank;
    lanes.push(laneOf(anchor), { pri: centre ? 20 : 30, hold: centre ? 1000 : 760, maxWait: centre ? 1800 : 2200, waitFor: centre ? ['foe', 'hero'] : ['centre'], run: () => showFloatText(text, anchor, cls) });
  };
  // ---- damage numbers: the premium popup system (src/ui/damage_fx.ts), run inside the foe / hero lanes
  const dmgGeo = (side: 'foe' | 'hero'): Geo => {
    const all = arenaLane(), fr = localRect(foeImg), hr = localRect(heroBox);
    // each side's numbers stay on its own half: a big strike cluster never drifts onto the hero's chest (and the hero's onto the foe)
    const mid = (hr.left + hr.width * 0.8 + fr.left + fr.width * 0.2) / 2;
    const lane = side === 'foe' ? { ...all, left: Math.max(all.left, Math.min(mid, hr.left + hr.width * 0.8)) } : all;
    const part = (r: Rect, x0: number, x1: number, y0: number, y1: number): Rect => ({ left: r.left + r.width * x0, top: r.top + r.height * y0, width: r.width * (x1 - x0), height: r.height * (y1 - y0) });
    return {
      // the hero's hits come out of its front edge (toward the foe), so the number rests in the gap between the two, not on its chest
      impact: side === 'foe' ? { x: fr.left + fr.width / 2, y: fr.top + fr.height * 0.45 } : { x: hr.left + hr.width * 0.92, y: hr.top + hr.height * 0.42 },
      lane,
      // faces count most, then the hero's torso (where its own hurt numbers used to land), the foe's body a little
      avoid: [{ rect: part(fr, 0.25, 0.75, 0.04, 0.38), weight: 30 }, { rect: part(hr, 0.2, 0.8, 0.02, 0.36), weight: 30 }, { rect: part(hr, 0.2, 0.8, 0.3, 0.66), weight: 26 }, { rect: part(fr, 0.22, 0.78, 0.22, 0.78), weight: 1.2 }, { rect: part(hr, 0.22, 0.78, 0.22, 0.78), weight: 1.2 }],
    };
  };
  const dmgFx = new DamageFx({ layer: fxa, reduced, low: () => fxLow, geo: dmgGeo });
  /** Damage numbers are never dropped (they are information): they wait their turn in their lane. Returns the plan (tier, when the final value lands). */
  const dmgPop = (spec: DmgSpec, side: 'foe' | 'hero', waitFor: LaneName[] = []): DmgPlan => {
    const plan = planDamage(spec, reduced());
    lanes.push(side, { pri: 50, hold: plan.hold, maxWait: Infinity, waitFor: ['centre', ...waitFor], retire: (e) => dmgFx.retire(e ?? undefined), run: () => { markFx(plan.hold); return dmgFx.show(spec, side, plan); } });
    return plan;
  };
  /** Live decorative flying bits (arcs, shards): capped so effects never pile up. */
  let liveParticles = 0;
  /**
   * Arcs of light from a clear to a counter (or the armor bar). All geometry comes from rects measured once by the
   * caller plus the board's own arithmetic, so launching them interleaves no layout reads with the writes.
   */
  const sparkTo = (cells: number[], t: Rect | null, bd: Rect | null, max = 4, cls = '') => {
    if (!t || !bd || reduced() || !cells.length) return;
    const step = Math.max(1, Math.floor(cells.length / max));
    const pick = cells.filter((_, i) => i % step === 0).slice(0, max);
    const ox = bd.left + board.borderLeft, oy = bd.top + board.borderTop;
    const tx = t.left + t.width / 2, ty = t.top + t.height / 2;
    const launched: HTMLElement[] = [];
    let endAt = 0;
    pick.forEach((i, n) => {
      if (liveParticles >= MAX_FLY) return;
      liveParticles++;
      const lc = board.localCenter(i);
      const cx = ox + lc.x, cy = oy + lc.y;
      const sp = fxEl('spark');
      const dur = 340 + (n % 4) * 36, delay = n * 22;
      sp.className = `fxs spark fly ${cls}`;
      sp.style.cssText = `display:block;left:${cx}px;top:${cy}px;--dx:${(tx - cx).toFixed(1)}px;--dy:${(ty - cy).toFixed(1)}px;--bow:${-(24 + (n % 3) * 10)}px;--t:${dur}ms;--d:${delay}ms`;
      launched.push(sp);
      endAt = Math.max(endAt, dur + delay);
    });
    // CSS keyframes: no Animation objects or promises per spark; one timer retires the batch
    window.setTimeout(() => { for (const sp of launched) sp.style.display = 'none'; liveParticles -= launched.length; }, endAt + 40);
  };
  const perkKind = (e: Extract<CombatEvent, { type: 'perk' }>) => perkFx(e, (weapon as { trait?: string }).trait);
  /** Rampart: break points jump from the edge clear to the armor bar, which flashes its gain. */
  const lanceToArmor = (cells: number[], geo: { board: Rect } | null) => {
    const armorEl = plates.querySelector('.armor-row') as HTMLElement | null;
    if (!armorEl || !geo) return;
    sparkTo(cells, localRect(armorEl), geo.board, 5, 'break');
    window.setTimeout(() => {
      const a2 = plates.querySelector('.armor-row') as HTMLElement | null;
      if (!a2) return;
      a2.classList.remove('lance-hit'); void a2.offsetWidth; a2.classList.add('lance-hit');
    }, reduced() ? 0 : 360);
  };
  /** Oathblade: the banked marker flies into the Attack counter when the first clear uses it. */
  const wardenFly = () => {
    const from = bank.querySelector('.warden-bank') as HTMLElement | null;
    const to = bank.querySelector('.pill.atk') as HTMLElement | null;
    if (!from || !to || reduced()) return;
    const f = localRect(from), t = localRect(to);
    const g = h('div', { class: 'warden-fly' }, from.textContent ?? '');
    Object.assign(g.style, { left: `${f.left}px`, top: `${f.top}px`, width: `${f.width}px`, height: `${f.height}px` });
    fx.appendChild(g);
    void anim(g, [{ transform: 'none', opacity: 1 }, { transform: `translate(${t.left + t.width / 2 - f.left - f.width / 2}px, ${t.top - f.top}px) scale(.6)`, opacity: 0.3 }], { duration: 300, easing: 'cubic-bezier(.4,0,.6,1)' }).then(() => g.remove());
  };
  const expireChip = (txt: string) => floatText(`Bonus guard ${txt} expired`, bank, 'block');
  /** Armor break: cracks resolve into a few purposeful shards that fall away from the plate. */
  const armorShards = () => {
    if (gl?.on || reduced()) return;
    const c = foeCenter(0.42);
    const n = fxLow ? 3 : 7;
    for (let i = 0; i < n && liveParticles < MAX_FLY; i++) {
      liveParticles++;
      const sh = fxEl('shard');
      sh.className = 'fxs shard';
      sh.style.backgroundImage = '';
      Object.assign(sh.style, { display: 'block', width: '', height: '', left: `${c.x}px`, top: `${c.y}px` });
      const ang = (-150 + (i * 300) / (n - 1)) * (Math.PI / 180);
      const d = arenaH * (0.22 + (i % 3) * 0.06);
      const dx = Math.cos(ang) * d, dy = Math.sin(ang) * d * 0.6;
      const a = sh.animate([{ transform: 'translate(-50%,-50%) rotate(0deg) scale(1)', opacity: 1 },
        { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) rotate(${(i % 2 ? 1 : -1) * 140}deg) scale(.9)`, opacity: 1, offset: 0.55 },
        { transform: `translate(calc(-50% + ${dx * 1.15}px), calc(-50% + ${dy + arenaH * 0.25}px)) rotate(${(i % 2 ? 1 : -1) * 220}deg) scale(.7)`, opacity: 0 }],
      { duration: 520, easing: 'cubic-bezier(.2,.6,.5,1)' });
      void a.finished.catch(() => undefined).then(() => { sh.style.display = 'none'; liveParticles--; });
    }
  };
  /** Perfect strike: a sharper signature slash across the foe (on top of the family arc). */
  const signatureSlash = () => {
    if (gl?.on || reduced()) return;
    const c = foeCenter(0.42);
    const w = Math.min(arenaH * 1.1, arena.clientWidth * 0.5);
    const e = fxEl('sigslash');
    e.className = 'fxs sig-slash';
    e.style.backgroundImage = '';
    Object.assign(e.style, { display: 'block', width: `${w}px`, height: '6px', left: `${c.x - w / 2}px`, top: `${c.y - 3}px` });
    const a = e.animate([{ transform: 'rotate(-28deg) scaleX(0)', opacity: 1, transformOrigin: '0 50%' }, { transform: 'rotate(-28deg) scaleX(1)', opacity: 1, offset: 0.45, transformOrigin: '0 50%' }, { transform: 'rotate(-28deg) scaleX(1) scaleY(.2)', opacity: 0, transformOrigin: '0 50%' }], { duration: 200, easing: 'cubic-bezier(.2,.9,.3,1)' });
    void a.finished.catch(() => undefined).then(() => { e.style.display = 'none'; });
  };
  /** Guard contact: a ripple for Good, a compact expanding crest for Perfect. */
  const guardMark = (g: 'good' | 'perfect') => {
    if (gl?.on) return;
    const hc = heroCenter();
    const e = fxEl(g === 'perfect' ? 'guard-crest' : 'guard-ripple');
    e.className = `fxs ${g === 'perfect' ? 'guard-crest' : 'guard-ripple'}`;
    e.style.backgroundImage = '';
    const size = arenaH * (g === 'perfect' ? 0.34 : 0.42);
    Object.assign(e.style, { display: 'block', width: `${size}px`, height: `${size}px`, left: `${hc.x + 16 - size / 2}px`, top: `${hc.y - size / 2}px` });
    const frames: Keyframe[] = reduced()
      ? [{ opacity: 0.9 }, { opacity: 0 }]
      : g === 'perfect'
        ? [{ transform: 'scale(.3)', opacity: 0 }, { transform: 'scale(1.05)', opacity: 1, offset: 0.35 }, { transform: 'scale(1)', opacity: 1, offset: 0.7 }, { transform: 'scale(1.15)', opacity: 0 }]
        : [{ transform: 'scale(.35)', opacity: 0.9 }, { transform: 'scale(1.25)', opacity: 0 }];
    const a = e.animate(frames, { duration: g === 'perfect' ? 360 : 300, easing: 'ease-out' });
    void a.finished.catch(() => undefined).then(() => { e.style.display = 'none'; });
  };
  /** Edge vignette pulse (gold on a Perfect, white on a hit, red when the hero is hurt, deep on a K.O.). */
  const vignette = (kind: 'gold' | 'white' | 'red' | 'ko', k = 1) => {
    if (reduced() || (fxLow && kind !== 'red')) return;
    vig.dataset.kind = kind;
    void anim(vig, [{ opacity: 0 }, { opacity: Math.min(0.95, 0.5 * k + 0.15), offset: 0.2 }, { opacity: 0 }], { duration: kind === 'ko' ? 720 : 440, easing: 'ease-out' });
  };
  /** A soft coloured glow behind the hero: charges gold before a strike, flares red when struck, blue-teal on a guard. */
  const auraPulse = (kind: 'gold' | 'red' | 'teal', ms = 380) => {
    if (reduced()) return;
    heroAura.dataset.kind = kind;
    void anim(heroAura, [{ opacity: 0, transform: 'scale(.7)' }, { opacity: 0.95, transform: 'scale(1.05)', offset: 0.25 }, { opacity: 0, transform: 'scale(1.15)' }], { duration: ms, easing: 'ease-out' });
  };
  /** Hit flash on an actor; a softer tint when flashes are reduced. */
  const hitFlash = (t: HTMLElement) => anim(t, [{ filter: store.save.settings.flash ? 'brightness(2.2) saturate(.4)' : 'brightness(1.25)' }, { filter: 'none' }], { duration: 220 });
  /** The hero staggers when hit: a quick tilt-and-recover on the individual `rotate` property (composes with the lunge / guard motion). */
  const hurtWobble = () => { if (!reduced() && store.save.settings.shake) void anim(heroBox, [{ rotate: '0deg' }, { rotate: '-5deg', offset: 0.25 }, { rotate: '3deg', offset: 0.55 }, { rotate: '-1.5deg', offset: 0.8 }, { rotate: '0deg' }], { duration: 340, easing: 'ease-out' }); };
  /** Shake moves only scenery and actors (never the HUD, the board or any hit target). */
  const shake = (t: HTMLElement, amt = 1) => { if (!reduced() && store.save.settings.shake) void anim(t, [{ translate: '0 0' }, { translate: `${-7 * amt}px ${2.5 * amt}px` }, { translate: `${6 * amt}px ${-2 * amt}px` }, { translate: `${-3.5 * amt}px ${1.2 * amt}px` }, { translate: `${1.5 * amt}px ${-0.5 * amt}px` }, { translate: '0 0' }], { duration: 240, easing: 'cubic-bezier(.2,.7,.3,1)' }); };
  const screenFlash = (kind: 'perf' | 'hurt') => {
    if (reduced() || !store.save.settings.flash || (fxLow && kind === 'perf')) return;
    const f = fxEl(`flash-${kind}`);
    f.className = `fxs screen-flash ${kind}`;
    f.style.backgroundImage = '';
    Object.assign(f.style, { display: 'block', inset: '0', width: '100%', height: '100%', left: '0', top: '0' });
    const a = f.animate([{ opacity: 0 }, { opacity: kind === 'perf' ? 0.35 : 0.3, offset: 0.2 }, { opacity: 0 }], { duration: 280 });
    void a.finished.catch(() => undefined).then(() => { f.style.display = 'none'; });
  };

  // ---------------------------------------------------------------- battle feel (compositor-only, pooled, reduced-motion aware)
  /** Freeze every running animation in the arena for `ms` (a hit-stop): the world holds on the impact frame. */
  let fxSkip = false;
  const hitStop = async (ms: number) => {
    if (reduced() || ms <= 0 || fxSkip) return;
    gl?.freeze(ms);
    const running = arena.getAnimations({ subtree: true }).filter((a) => a.playState === 'running');
    for (const a of running) a.pause();
    await wait(ms);
    for (const a of running) { try { a.play(); } catch { /* finished or cancelled meanwhile */ } }
  };
  /** Camera punch: the stage and both actors push in toward the foe and settle (individual `scale`, so it composes with their own transforms). */
  const cameraPunch = (zoom: number) => {
    if (reduced() || !store.save.settings.shake) return;
    const ox = `${Math.round((foeCenter(0.45).x / Math.max(1, arena.clientWidth)) * 100)}% 70%`;
    for (const t of [st.el, heroBox, foeBox]) {
      (t as HTMLElement).style.transformOrigin = t === st.el ? ox : '';
      void anim(t, [{ scale: '1' }, { scale: String(1 + zoom), offset: 0.22 }, { scale: '1' }], { duration: 260, easing: 'cubic-bezier(.2,.8,.3,1)' });
    }
  };
  /** Expanding impact ring at the foe (white for Good, gold for Perfect, bigger for a kill). */
  const impactRing = (kind: 'good' | 'perfect' | 'ko', at = foeCenter(0.45), flat = 1) => {
    if (gl?.on || reduced() || liveParticles >= MAX_FLY) return;
    const e = fxEl(`impact-ring-${kind}`);
    const size = Math.min(arenaH * (kind === 'good' ? 0.34 : kind === 'perfect' ? 0.5 : 0.8), arena.clientWidth * 0.6);
    e.className = `fxs impact-ring ${kind}`;
    e.style.backgroundImage = '';
    Object.assign(e.style, { display: 'block', width: `${size}px`, height: `${size}px`, left: `${at.x - size / 2}px`, top: `${at.y - size / 2}px` });
    liveParticles++;
    const sc = (k: number) => `scale(${k}, ${k * flat})`;
    const a = e.animate([{ transform: sc(0.2), opacity: 1 }, { transform: sc(1), opacity: 0.85, offset: 0.4 }, { transform: sc(1.5), opacity: 0 }], { duration: kind === 'ko' ? 520 : 340, easing: 'cubic-bezier(.1,.7,.3,1)' });
    void a.finished.catch(() => undefined).then(() => { e.style.display = 'none'; liveParticles--; });
  };
  /** Weapon-specific accent on top of the shared impact: the hammer shakes the ground, twin blades land a second hit, the spear drives a thrust line. */
  const weaponAccent = (grade: TimingGrade) => {
    if (reduced() || grade === 'miss') return;
    const kind = grade === 'perfect' ? 'perfect' : 'good';
    const r = localRect(foeImg), c = foeCenter(0.45);
    switch (weapon.family) {
      case 'hammer': impactRing(kind, { x: c.x, y: r.top + r.height * 0.93 }, 0.3); shake(st.el, 0.9); break;
      case 'twin': window.setTimeout(() => impactRing(kind, { x: c.x + 10, y: c.y + 14 }), 70); break;
      case 'greatsword': cameraPunch(0.015); break;
      case 'spear': goldBurst(5, c, 0.22); break;
      case 'bow': goldBurst(4, c, 0.2); break;
    }
  };
  /** Radial burst of gold sparks from the point of contact. */
  const goldBurst = (n: number, at = foeCenter(0.45), reach = 0.34) => {
    if (gl?.on || reduced()) return;
    if (fxLow) n = Math.max(3, Math.ceil(n / 3));
    for (let i = 0; i < n && liveParticles < MAX_FLY; i++) {
      liveParticles++;
      const e = fxEl(`burst-${i}`);
      e.className = 'fxs burst';
      e.style.backgroundImage = '';
      const ang = (i / n) * Math.PI * 2 + (i % 2) * 0.3;
      const d = arenaH * reach * (0.7 + (i % 3) * 0.2);
      const sz = 6 + (i % 3) * 3;
      Object.assign(e.style, { display: 'block', width: `${sz}px`, height: `${sz}px`, left: `${at.x - sz / 2}px`, top: `${at.y - sz / 2}px` });
      const a = e.animate([{ transform: 'translate(0,0) scale(1)', opacity: 1 }, { transform: `translate(${Math.cos(ang) * d}px, ${Math.sin(ang) * d * 0.8}px) scale(.9)`, opacity: 1, offset: 0.55 }, { transform: `translate(${Math.cos(ang) * d * 1.12}px, ${Math.sin(ang) * d * 0.8 + arenaH * 0.1}px) scale(.2)`, opacity: 0 }], { duration: 420 + (i % 4) * 40, easing: 'cubic-bezier(.15,.7,.3,1)' });
      void a.finished.catch(() => undefined).then(() => { e.style.display = 'none'; liveParticles--; });
    }
  };
  /** Big stamped word over the foe ('K.O.'): slams in huge, settles with a tiny wobble, holds, fades. */
  const stampWord = (text: string, cls: string, hold = 700, onShown?: () => void) => {
    lanes.push('foe', { pri: 100, hold: hold + 250, maxWait: Infinity, waitFor: ['centre'], run: () => { onShown?.(); return showStamp(text, cls, hold); } });
  };
  const showStamp = (text: string, cls: string, hold: number): HTMLElement => {
    const lane = arenaLane();
    const w = h('div', { class: `stamp display ${cls}`, 'aria-hidden': 'true' }, text);
    fxa.appendChild(w);
    markFx(hold + 250); momentFx(hold + 150);
    const hw = w.offsetWidth, hh = w.offsetHeight;
    // on the foe that fell, in the foe's lane: it replaces the damage number / grade stamp on show (they have had their beat) so it never stacks on them
    const fr = localRect(foeBox);
    const cx = fr.left + fr.width / 2, cy = fr.top + fr.height * 0.5;
    Object.assign(w.style, { left: `${Math.min(lane.right - hw / 2, Math.max(lane.left + hw / 2, cx))}px`, top: `${Math.min(lane.bottom - hh / 2, Math.max(lane.top + hh / 2, cy))}px` });
    if (reduced()) { window.setTimeout(() => w.remove(), 500); return w; }
    void anim(w, [{ transform: 'translate(-50%,-50%) scale(2.6) rotate(-9deg)', opacity: 0 }, { transform: 'translate(-50%,-50%) scale(.92) rotate(-5deg)', opacity: 1, offset: 0.16 }, { transform: 'translate(-50%,-50%) scale(1.06) rotate(-6deg)', offset: 0.26 }, { transform: 'translate(-50%,-50%) scale(1) rotate(-6deg)', opacity: 1, offset: 0.34 }, { transform: 'translate(-50%,-50%) scale(1) rotate(-6deg)', opacity: 1, offset: 0.8 }, { transform: 'translate(-50%,-62%) scale(1.04) rotate(-6deg)', opacity: 0 }], { duration: hold + 300, easing: 'ease-out' }).then(() => w.remove());
    return w;
  };
  /** Foe recoil: knockback and a small twist, scaled by how much of its health the hit took. */
  const recoil = (frac: number, slow = 1) => {
    if (reduced()) return;
    const p = Math.max(0.5, Math.min(2.2, 0.7 + frac * 5));
    void anim(foeImg, [{ translate: '0 0', rotate: '0deg' }, { translate: `${13 * p}px ${-2 * p}px`, rotate: `${3.5 * p}deg`, offset: 0.3 }, { translate: `${-3 * p}px 0`, rotate: `${-0.8 * p}deg`, offset: 0.62 }, { translate: '0 0', rotate: '0deg' }], { duration: 300 * slow, easing: 'cubic-bezier(.2,.8,.3,1)' });
  };
  /**
   * Killing blow: a long hit-stop, then the world runs in slow motion (the foe flies back and crumples, rings and
   * a gold burst, a white flash, a big K.O. stamp). Resolves when the beat is over; onEncounterWon fades the foe after.
   */
  const koFlourish = async () => {
    gfx.emit('death', { boss: !!encounter.enemy.boss });
    sfx('koHit'); buzz([30, 40, 80]);
    impactRing('ko'); goldBurst(16, foeCenter(0.45), 0.55); cameraPunch(0.07); vignette('ko', 1.4);
    if (store.save.settings.flash) screenFlash('perf');
    intentEl.classList.add('gone'); // the foe is down: its next attack card fades out instead of lingering over the stamps
    const stamped = new Promise<void>((done) => direct(() => stampWord('K.O.', 'ko', 900, done), 0)); // last in the sequence, smaller on small screens (CSS clamp)
    if (reduced()) { await wait(260); return; }
    arena.classList.add('ko-dim');
    await hitStop(170);
    const slow = 3;
    void anim(foeImg, [{ translate: '0 0', rotate: '0deg', filter: 'brightness(2.4)' }, { translate: '30px -6px', rotate: '10deg', filter: 'brightness(1.5)', offset: 0.35 }, { translate: '52px 10px', rotate: '16deg', filter: 'brightness(1)' }], { duration: 160 * slow, easing: 'cubic-bezier(.1,.8,.3,1)', fill: 'forwards' });
    shake(foeBox, 1.6); shake(st.el, 1.1);
    await wait(520);
    // the stamp belongs to this foe: the fight never moves on before it has been seen
    await Promise.race([stamped.then(() => wait(300)), wait(1200)]);
    arena.classList.remove('ko-dim');
  };

  /** 'YOUR MOVE': a short stamped banner as each new tray is dealt (the player's cue to act). */
  let turnBannerEl: HTMLElement | null = null;
  const yourMove = (first: boolean) => {
    sfx('turnStart'); plateHud.shine();
    if (reduced()) return;
    // wait until the last stamp / number of the enemy's attack has mostly faded (HIT, damage), so the banner never sits on them
    const wait4 = Math.min(900, Math.max(0, quietAt - performance.now() - 250));
    if (wait4 > 40) { window.setTimeout(() => { if (!exiting && state.phase === 'placement') showMoveBanner(first); }, wait4); return; }
    showMoveBanner(first);
  };
  const showMoveBanner = (first: boolean) => {
    lanes.push('board', { pri: 30, hold: 800, maxWait: 900, key: 'turn', run: () => drawMoveBanner(first) });
  };
  const drawMoveBanner = (first: boolean): HTMLElement => {
    turnBannerEl?.remove();
    // on the Attack / Guard row between the arena and the board (both counters are empty as a tray is dealt): never over
    // the board's pieces or the fighters. The counters step aside while it plays.
    const bk = localRect(bank);
    const b = h('div', { class: 'turn-banner display' + (first ? '' : ' again'), 'aria-hidden': 'true' }, first ? 'Your move' : `Turn ${state.turn}`, ...(first ? [] : [h('small', null, 'Your move')]));
    fx.appendChild(b);
    b.style.top = `${bk.top + (bk.height - b.offsetHeight) / 2}px`;
    turnBannerEl = b;
    bank.classList.add('cue');
    const done = () => { b.remove(); if (turnBannerEl === b) { turnBannerEl = null; bank.classList.remove('cue'); } };
    void anim(b, [{ transform: 'translate(-130%, 0) skewX(-12deg)', opacity: 0 }, { transform: 'translate(-50%, 0) skewX(-12deg)', opacity: 1, offset: 0.22 }, { transform: 'translate(-50%, 0) skewX(-12deg)', opacity: 1, offset: 0.7 }, { transform: 'translate(40%, 0) skewX(-12deg)', opacity: 0 }], { duration: 760, easing: 'cubic-bezier(.2,.8,.3,1)' }).then(done, done);
    return b;
  };

  // ---------------------------------------------------------------- lifecycle
  const onBackground = () => { cancelDrag(); if (!paused && !app.modalLayer) openPause(); };
  const onBlur = () => cancelDrag();
  const onResize = () => { cancelDrag(); layout(); if (timingEls) timingEls.sw.measure(); };
  /** The 'rotate to portrait' overlay covers the game in short landscape: treat it as backgrounding (opens Pause, clocks freeze). */
  const landscapeMq = window.matchMedia('(orientation: landscape) and (max-height: 560px)');
  const onLandscape = () => { if (landscapeMq.matches) window.dispatchEvent(new Event('iv:background')); };
  let started = false;
  /** boss loop for bosses, action loop for elite or final encounters, standard loop otherwise */
  const musicCue = () => encounter.enemy.boss ? 'boss' : (encounter.enemy.id.endsWith('_elite') || (!!mission && mission.encounters.length > 1 && encIndex === mission.encounters.length - 1)) ? 'battle_action' : 'battle';
  if (import.meta.env.DEV) {
    (window as unknown as { __cb: unknown }).__cb = {
      get gl() { return gl; }, gfx,
      get state() { return state; }, get ctx() { return ctx; }, anchorsForSlot, previewPlacement, get busy() { return busy || committing || running; },
      /** current timing view (same clock as the cursor) */
      timing: () => (timing ? timingView(timing.sess, performance.now()) : null),
      session: () => timing?.sess ?? null,
      get lastTimingLog() { return lastTimingLog; },
      get tally() { return tally; },
      get dragging() { return !!drag; },
      /** test hook: run a bare timing prompt (real panel, loop and tap path) without touching the fight; resolves with the grades */
      devSweep: (over: Partial<{ kind: 'strike' | 'defense'; assist: boolean; widen: number; latencyMs: number; tempo: number; hits: number }> = {}) => {
        const { kind = 'strike', ...rest } = over;
        pendingTiming = null; // a bare prompt never resumes or saves grades
        return runTiming(kind, undefined, rest).then((g) => { hideTiming(); pendingTiming = null; return g; });
      },
      devSweepEnd: () => { if (timing) { cancelAnimationFrame(timing.raf); timing = null; } pendingTiming = null; hideTiming(); },
      get presentLead() { return timing?.lead ?? lastLead; },
      /** adaptive FX budget: current level, how often it cut / restored, and a switch to compare with and without it */
      get fx() { return { low: fxLow, cuts: mon.cuts, restores: mon.restores, adaptive: fxAdaptive }; },
      setFxAdaptive: (on: boolean) => { fxAdaptive = on; if (!on) setFxLow(false); },
      forceFxLow: (v: boolean) => setFxLow(v),
      get chain() { return perfectChain; },
      noteGrade,
      get resumeGate() { return resumeGate; },
      /** test hook: play the phase-change banner */
      devPhase: (n = 1, notice = 'The foe shifts its rhythm', armor = true) => phaseBeat(n, notice, armor),
      /** test hooks (popup audit): a notice, a foe at 1 HP, and every popup kind fired in the same tick */
      devNote: (msg = 'Shielded turn: damage halved. Save big clears!') => note(msg),
      /** test hook (block audit): replace the board cells and tray pieces ({cells:[r,c][], color}) to stage a clear */
      devBoard: (cells: number[], tray?: Array<{ cells: Array<[number, number]>; color: number } | null>) => { state = { ...state, board: cells.slice() as typeof state.board, tray: tray ? (tray as unknown as typeof state.tray) : state.tray }; renderAll(); },
      /** test hook (specials captures): merge a partial state (gems, stones, hexRow, reserved, enemy fields) and redraw */
      devState: (patch: Partial<CombatState> & { enemy?: Partial<CombatState['enemy']> }) => { state = { ...state, ...patch, enemy: { ...state.enemy, ...(patch.enemy ?? {}) } } as CombatState; drawFoe(); renderAll(); },
      devFoeHp: (hp: number) => { state = { ...state, enemy: { ...state.enemy, hp, armor: 0, armorBroken: true } }; renderAll(); },
      /** test hook (damage popup captures): show one damage popup, e.g. devDmg({ kind: 'strike', amount: 40, max: 100, grade: 'perfect' }, 'foe') */
      devDmg: (spec: DmgSpec, side: 'foe' | 'hero' = 'foe') => dmgPop(spec, side),
      get dmgStats() { return { ...dmgFx.stats, live: dmgFx.live }; },
      devFx: () => {
        dmgPop({ kind: 'strike', amount: 12, max: 100, grade: 'perfect', from: 8, steps: [10, 12], parts: [{ label: 'Armor', text: '\u221220%', tone: 'armor' }, { label: 'Perfect timing', text: '+25%', tone: 'perfect' }], armorBroken: true }, 'foe');
        dmgPop({ kind: 'hurt', amount: 9, max: 120, blocked: 4 }, 'hero'); floatText('Hammer charge 2', bank, 'perk');
        callout(3, [0, 1, 2, 3], localRect(board.el)); stampWord('K.O.', 'ko', 900); note('A notice that wants the title row'); showMoveBanner(false);
      },
    };
  }
  return {
    el,
    onShow: () => {
      playMusic(musicCue());
      window.addEventListener('iv:background', onBackground);
      window.addEventListener('pointerup', onPointerUp, true);
      window.addEventListener('pointercancel', onPointerUp, true);
      window.addEventListener('blur', onBlur);
      window.addEventListener('resize', onResize);
      landscapeMq.addEventListener('change', onLandscape);
      requestAnimationFrame(() => {
        renderAll();
        layout();
        void document.fonts?.ready.then(() => { if (el.isConnected) layout(); });
        if (!started) {
          started = true;
          // resumed mid-turn: continue the pending phase. A timing prompt restarts at its first
          // unresolved pulse; grades committed before the reload are kept (activeEncounter.pendingTiming).
          if (challenge) ruleCard();
          else if (state.phase !== 'placement') void afterAction();
          else if (mission?.kind === 'boss' && state.turn === 1 && !params?.resume) void bossIntro();
          else if (encounter.enemy.mechanics?.length && state.turn === 1) note(mechanicNotice(encounter));
          if (state.phase === 'placement' && state.turn === 1 && !params?.resume && !coachMsg()) window.setTimeout(() => { if (!exiting && state.phase === 'placement' && !drag) yourMove(true); }, mission?.kind === 'boss' ? 2100 : 350);
        }
      });
    },
    onHide: () => { cancelDrag(); downPointers.clear(); window.removeEventListener('pointerup', onPointerUp, true); window.removeEventListener('pointercancel', onPointerUp, true); window.removeEventListener('iv:background', onBackground); window.removeEventListener('blur', onBlur); window.removeEventListener('resize', onResize); landscapeMq.removeEventListener('change', onLandscape); },
    onDestroy: () => { exiting = true; setHeartbeat(0); gl?.destroy(); stopDirector(); lanes.clear(); cancelAnimationFrame(mon.raf); if (timing) cancelAnimationFrame(timing.raf); timing = null; },
    onBack: () => { if (exiting) return false; if (!paused) openPause(); return true; },
  };
});

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
/** What each hero skill does, in a few words (the bottom button and its one-time coach line). */
const ABILITY_SHORT: Record<string, string> = {
  brace: `+${BRACE_GUARD} Guard`, shell: `+${SHELL_GUARD} Guard`, focus: 'wider timing', lantern: 'clear 2 tiles', ward: 'stop a status', swap: 'swap a piece', rime: `+${RIME_UNITS} Attack`,
};

function mechanicNotice(enc: EncounterDef): string {
  const m = enc.enemy.mechanics?.[0];
  if (!m) return '';
  switch (m.kind) {
    case 'thorns': return 'Thorns: clear marked tiles before their counter hits zero.';
    case 'reserved': return 'Marked sockets are reserved for the next tray.';
    case 'shielded': return 'Shielded turns halve your damage. Strike hard on exposed turns.';
    case 'stance': return 'Watch the stance: clearing the favored direction adds +1 Attack.';
  }
}
