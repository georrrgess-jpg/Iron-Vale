/**
 * Combat screen: arena (hero rig vs enemy, HP / armor / intent), banked Attack + Guard, the 8x8
 * board, the three-piece tray and the hero ability. Drives the pure combat core:
 * placement (drag with lift, grab offset, snapped ghost, projected clears + exact gains) ->
 * Strike timing (fresh touch required) -> enemy defense timing -> end of turn (hazards, phases,
 * next tray, jam / Breakout). The encounter is saved after every committed action, so Save & Exit
 * (or closing the app) resumes the exact state. Timing clocks freeze while paused or backgrounded.
 */
import { h, svg, anim, wait, toast } from '../dom';
import { register, app, openModal, closeModal } from '../../app/app';
import { store } from '../../app/store';
import { img } from '../../game/assets';
import { sfx, buzz, playMusic } from '../../game/audio';
import { ICONS } from '../icons';
import { button, iconBtn, stage, openSettings, ribbon, enemyArtKey } from '../components';
import { buildRig, type Pose } from '../rig';
import { BoardView, pieceEl, pieceDims } from '../board';
import { battleBgKey } from './preview';
import {
  createCombat, place, previewPlacement, anchorsForSlot, useAbility, breakout, breakoutOptions, breakoutCost,
  resolveStrike, resolveDefense, endTurn, abilityReady, HERO_ABILITY, flatGuard, stanceForTurn, type CombatContext,
} from '../../core/combat';
import { createStrikeSession, createDefenseSession, tap, tick, pause as pauseSess, resume as resumeSess, timingView, sessionGrades, type TimingSession } from '../../core/timing';
import { getMission, PRACTICE_ENCOUNTER } from '../../core/content/campaign';
import { getWeapon, getHero } from '../../core/content/items';
import { allocateTx, completeMission, startPractice, masteryInfo } from '../../core/progression';
import type { CombatEvent, CombatState, EncounterDef, MissionDef, TimingGrade, StatusId, HeroId } from '../../core/types';

type Stats = CombatState['stats'];
const ZERO: Stats = { perfectStrikes: 0, perfectGuards: 0, maxLinesOneTray: 0, maxLinesOnePlacement: 0, damageTaken: 0, turns: 0 };
const mergeStats = (a: Stats, b: Stats): Stats => ({
  perfectStrikes: a.perfectStrikes + b.perfectStrikes, perfectGuards: a.perfectGuards + b.perfectGuards,
  maxLinesOneTray: Math.max(a.maxLinesOneTray, b.maxLinesOneTray), maxLinesOnePlacement: Math.max(a.maxLinesOnePlacement, b.maxLinesOnePlacement),
  damageTaken: a.damageTaken + b.damageTaken, turns: a.turns + b.turns,
});
const STATUS_LABEL: Record<StatusId, string> = { burn: 'Burn', weaken: 'Weaken', seal: 'Seal' };
const STATUS_TEXT: Record<StatusId, string> = { burn: '2 damage at the end of this turn and the next', weaken: 'Your guard from clears is halved', seal: 'Ability cooldown +2' };
const ABILITY_ICON: Record<string, keyof typeof ICONS> = { brace: 'shield', shell: 'shield', focus: 'eye', lantern: 'bolt', ward: 'heart', swap: 'dice' };

function seedFor(base: number, tx: string, enc: number): number {
  let x = (base ^ 0x9e3779b9) >>> 0;
  for (const ch of `${tx}:${enc}`) x = Math.imul(x ^ ch.charCodeAt(0), 0x01000193) >>> 0;
  return x >>> 0;
}

register('combat', (params) => {
  // ---------------------------------------------------------------- session setup
  const practiceId = params?.practice ? String(params.practice) : null;
  const practice = practiceId ? startPractice(store.save, practiceId) : null;
  let mission: MissionDef | undefined;
  let encIndex = 0;
  let encounter: EncounterDef;
  let txId = '';
  let hpCarry = 0;
  let prior: Stats = { ...ZERO };
  let state: CombatState;
  const lo = practice ? practice.loadout : store.save.loadout;
  const weaponId = params?.resume && store.save.activeEncounter ? store.save.activeEncounter.combat.weapon : lo.weapon;
  const weapon = getWeapon(weaponId)!;
  const heroId: HeroId = params?.resume && store.save.activeEncounter ? store.save.activeEncounter.combat.hero : lo.hero;
  const heroDef = getHero(heroId)!;
  const skin = heroId === store.save.loadout.hero ? (practice ? practice.loadout.skin : store.save.loadout.skin) : (store.save.heroLoadouts[heroId]?.skin ?? lo.skin);
  const ctxFor = (enc: EncounterDef): CombatContext => ({ encounter: enc, weapon, attackMultiplier: practice ? 1 : masteryInfo(store.save, weapon.id).multiplier });

  if (practice) {
    encounter = PRACTICE_ENCOUNTER;
    state = createCombat(encounter, { hero: heroId, weapon, maxHp: practice.maxHp, seed: (Date.now() >>> 0) });
  } else if ((params?.resume || params?.retry) && store.save.activeEncounter) {
    const ae = store.save.activeEncounter;
    mission = getMission(ae.missionId)!;
    encIndex = ae.encounterIndex; txId = ae.txId; hpCarry = ae.hpCarry; prior = ae.prior ?? { ...ZERO };
    encounter = mission.encounters[encIndex];
    state = params?.retry ? createCombat(encounter, { hero: heroId, weapon, maxHp: heroDef.maxHp, hp: hpCarry, seed: ae.combat.seed }) : ae.combat;
  } else {
    mission = getMission(String(params?.missionId ?? store.save.selectedMission))!;
    const a = allocateTx(store.save);
    txId = a.txId;
    store.set(a.save);
    hpCarry = heroDef.maxHp;
    encounter = mission.encounters[0];
    state = createCombat(encounter, { hero: heroId, weapon, maxHp: heroDef.maxHp, seed: seedFor(store.save.rngSeed, txId, 0) });
  }
  let ctx = ctxFor(encounter);

  const persist = () => {
    if (practice || !mission) return;
    store.set({ ...store.save, activeEncounter: { missionId: mission.id, encounterIndex: encIndex, combat: state, hpCarry, txId, prior } });
  };
  persist();

  // ---------------------------------------------------------------- DOM
  const el = h('div', { class: 'combat-screen' });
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
  const coach = h('div', { class: 'coach', role: 'status' });
  mid.appendChild(coach);
  const timingPanel = h('div', { class: 'timing-panel hidden' });
  lower.appendChild(timingPanel);
  const fx = h('div', { class: 'fx-layer' });
  el.appendChild(fx);

  const st = stage(battleBgKey(mission?.chapter ?? 1), 1280 / 850);
  arena.appendChild(st.el);
  const heroBox = h('div', { class: 'cb-hero' });
  const foeBox = h('div', { class: 'cb-foe' });
  const foeImg = h('img', { class: 'foe-img', alt: '' });
  foeBox.appendChild(foeImg);
  const plates = h('div', { class: 'cb-plates' });
  arena.append(heroBox, foeBox, plates);

  let busy = false;
  let dragging = false;
  let paused = false;
  let timing: { sess: TimingSession; raf: number; shownAt: number; kind: 'strike' | 'defense' } | null = null;
  let selectMode: null | { kind: 'lantern' | 'swap' | 'breakout'; picks: number[] } = null;
  let arenaH = 200;
  const glyphs = () => !!store.save.flags.glyphs;

  // ---------------------------------------------------------------- layout
  const layout = () => {
    const W = el.clientWidth, H = el.clientHeight;
    if (!W || !H) return;
    const topH = top.offsetHeight || 54;
    const bankH = 46, footH = (foot.offsetHeight || 62);
    let boardPx = Math.min(W - 40, 430);
    const trayH = Math.max(82, Math.round(boardPx * 0.27));
    let arenaPx = H - topH - bankH - boardPx - trayH - footH - 16;
    const minArena = 150;
    if (arenaPx < minArena) { boardPx = Math.max(250, boardPx - (minArena - arenaPx)); arenaPx = H - topH - bankH - boardPx - trayH - footH - 16; }
    arenaPx = Math.max(120, Math.min(arenaPx, 330));
    const apply = () => {
      arenaH = arenaPx;
      arena.style.height = `${arenaPx}px`;
      board.setSize(boardPx);
      mid.style.height = `${boardPx + 6}px`;
      trayEl.style.height = `${trayH}px`;
    };
    apply();
    // Second pass with measured heights (safe areas, fonts): take any overflow from the arena, then the board.
    const used = top.offsetHeight + arena.offsetHeight + bank.offsetHeight + mid.offsetHeight + trayEl.offsetHeight + foot.offsetHeight;
    let over = used - H;
    if (over > 0) {
      const a = Math.min(over, Math.max(0, arenaPx - minArena));
      arenaPx -= a; over -= a;
      if (over > 0) boardPx = Math.max(240, boardPx - over);
      apply();
    }
    st.layout();
    drawActors();
    renderTray();
  };

  // ---------------------------------------------------------------- actors
  let heroPose: Pose = 'battle';
  const drawHero = (pose: Pose = heroPose) => {
    heroPose = pose;
    const rig = buildRig({ hero: heroId, skin, weapon: weapon.id, family: weapon.family, pose, height: arenaH * 0.6, breathe: pose === 'battle' });
    heroBox.replaceChildren(rig);
    Object.assign(rig.style, { left: '0', bottom: '0', top: 'auto' });
    heroBox.style.width = rig.style.width;
    heroBox.style.height = rig.style.height;
  };
  const drawFoe = () => {
    const boss = !!encounter.enemy.boss;
    const key = state.enemy.id === 'c1_bell_tyrant' && state.enemy.phase > 0 && img('enemy_c1_bell_tyrant_p2') ? 'enemy_c1_bell_tyrant_p2' : enemyArtKey(state.enemy.id);
    foeImg.src = img(key);
    foeImg.style.height = `${arenaH * (boss ? 0.72 : 0.58)}px`;
    foeBox.classList.toggle('elite', state.enemy.id.endsWith('_elite'));
    foeBox.classList.toggle('phase2', state.enemy.phase > 0 && key === enemyArtKey(state.enemy.id));
  };
  const drawActors = () => { drawHero(); drawFoe(); renderPlates(); };

  const bar = (cur: number, max: number, cls: string, label: string) => h('div', { class: `bar ${cls}`, role: 'meter', 'aria-valuenow': String(cur), 'aria-valuemax': String(max), 'aria-label': label },
    h('i', { style: { width: `${Math.max(0, (cur / max) * 100)}%` } }), h('span', { class: 'num' }, `${cur}/${max}`));

  const renderPlates = () => {
    const e = state.enemy;
    const it = e.intent;
    const tags: Node[] = [];
    if (it.hits === 2) tags.push(h('span', { class: 'tag' }, '×2 hits'));
    if (it.interruptible) { const t = h('span', { class: 'tag int' }, svg(ICONS.bolt, 'ico'), 'Interruptible'); tags.push(t); }
    if (it.status) tags.push(h('span', { class: `tag st-${it.status}` }, STATUS_LABEL[it.status]));
    if (it.tempo && it.tempo > 1.05) tags.push(h('span', { class: 'tag' }, 'Slow'));
    if (it.tempo && it.tempo < 0.95) tags.push(h('span', { class: 'tag' }, 'Fast'));
    const intentText = it.damage > 0 ? `${it.damage} damage after tray` : 'no attack';
    const intent = h('div', { class: 'intent' + (it.interruptible ? ' interruptible' : ''), 'aria-label': `Enemy intent: ${it.name}, ${intentText}` },
      svg(ICONS.swords, 'ico'), h('b', null, it.name), it.damage > 0 ? h('span', { class: 'dmg num' }, String(it.damage)) : h('span', { class: 'muted' }, 'no attack'), ...tags);
    const extras: Node[] = [];
    if (e.shielded) extras.push(h('span', { class: 'tag shield' }, svg(ICONS.shield, 'ico'), 'Shielded −50%'));
    if (e.stance) extras.push(h('span', { class: 'tag stance' }, `Favors ${e.stance}`));
    if (encounter.enemy.boss) {
      const n = encounter.enemy.boss.phases.length;
      extras.push(h('span', { class: 'pips', 'aria-label': `Phase ${e.phase + 1} of ${n}` }, ...Array.from({ length: n }, (_, i) => h('i', { class: i <= e.phase ? 'on' : '' }))));
    }
    const armor = e.maxArmor > 0 ? h('div', { class: 'armor-row' + (e.armorBroken ? ' broken' : '') }, svg(ICONS.shield, 'ico'),
      e.armorBroken ? h('span', null, 'Armor broken') : h('div', { class: 'bar armor' }, h('i', { style: { width: `${(e.armor / e.maxArmor) * 100}%` } })),
      e.armorBroken ? null : h('span', { class: 'num' }, `${e.armor}`)) : null;
    const statuses = state.statuses.map((s) => h('span', { class: `tag st-${s.id}`, title: STATUS_TEXT[s.id] }, `${STATUS_LABEL[s.id]} ${s.turns}`));
    plates.replaceChildren(
      h('div', { class: 'plate hero' }, h('div', { class: 'pname' }, heroDef.name), bar(state.hp, state.maxHp, 'hero', 'Your HP'), h('div', { class: 'tags' }, ...statuses)),
      h('div', { class: 'plate foe' }, h('div', { class: 'pname' }, encounterName()), bar(e.hp, e.maxHp, 'enemy', 'Enemy HP'), armor, h('div', { class: 'tags' }, ...extras)),
      intent);
  };
  const encounterName = () => (getEnemyName());
  const getEnemyName = () => {
    const base = encounter.enemy.name;
    if (!mission || mission.encounters.length < 2) return base;
    return base;
  };

  // ---------------------------------------------------------------- bank / tray / ability
  let pending: { strike: number; guard: number } | null = null;
  const renderBank = () => {
    const b = state.bank;
    const guard = flatGuard(state);
    const pill = (icon: keyof typeof ICONS, label: string, v: number, add: number, cls: string) => {
      const ic = svg(ICONS[icon], 'ico');
      return h('div', { class: `pill ${cls}` + (add ? ' adding' : '') }, ic, h('span', null, label), h('b', { class: 'num' }, String(v)), add ? h('em', { class: 'num' }, `+${add}`) : null);
    };
    const kids: Node[] = [pill('swords', 'Attack', b.strikeUnits, pending?.strike ?? 0, 'atk'), pill('shield', 'Guard', guard, pending?.guard ?? 0, 'grd')];
    if (weapon.family === 'hammer') kids.push(h('div', { class: 'pill mini', title: 'Hammer charges' }, svg(ICONS.bolt, 'ico'), h('b', { class: 'num' }, `${state.hammerCharges}/2`)));
    if (weapon.family === 'twin' && b.chain > 0) kids.push(h('div', { class: 'pill mini' }, h('span', null, 'Chain'), h('b', { class: 'num' }, String(b.chain))));
    if (weapon.family === 'spear') kids.push(h('div', { class: 'pill mini' + (b.spearAwarded ? ' done' : '') }, h('span', null, `${b.spearRow ? '✓' : '–'}Row ${b.spearCol ? '✓' : '–'}Col`)));
    bank.replaceChildren(...kids);
  };

  const renderTray = () => {
    const slotW = (trayEl.clientWidth - 16) / 3;
    const slotH = trayEl.clientHeight - 8;
    trayEl.replaceChildren(...state.tray.map((p, i) => {
      const slot = h('div', { class: 'slot' + (p ? '' : ' empty') + (selectMode?.kind === 'swap' && selectMode.picks.includes(i) ? ' picked' : ''), 'data-slot': String(i), role: 'button', 'aria-label': p ? `Piece ${i + 1}` : 'Placed' });
      if (p) {
        const { rows, cols } = pieceDims(p);
        const cell = Math.min((slotW - 18) / Math.max(cols, 3), (slotH - 14) / Math.max(rows, 3), board.cell * 0.62);
        const pe = pieceEl(p, cell, Math.max(2, cell * 0.08), glyphs());
        if (state.phase === 'placement' && !anchorsForSlot(state, i).length) slot.classList.add('nofit');
        slot.appendChild(pe);
        slot.addEventListener('pointerdown', (e) => onPiecePointerDown(e, i, slot));
      }
      return slot;
    }));
  };

  const abilityBtn = h('button', { class: 'btn ability', type: 'button' });
  foot.appendChild(abilityBtn);
  const renderFoot = () => {
    const ab = HERO_ABILITY[heroId];
    const ready = abilityReady(state);
    const ic = svg(ICONS[ABILITY_ICON[ab.id] ?? 'shield'], 'ico');
    const statusBlocked = ab.id === 'ward' && !state.enemy.intent.status;
    const usable = ready && state.phase === 'placement' && !statusBlocked && !busy;
    abilityBtn.replaceChildren(ic, h('span', null, `${ab.label} • ${ready ? (statusBlocked ? 'No status' : 'Ready') : `${state.abilityCooldown} turn${state.abilityCooldown === 1 ? '' : 's'}`}`));
    abilityBtn.classList.toggle('disabled', !usable);
    abilityBtn.setAttribute('aria-disabled', String(!usable));
  };
  abilityBtn.addEventListener('click', () => onAbility());

  const renderAll = () => { board.render(state, glyphs()); renderBank(); renderTray(); renderFoot(); renderPlates(); renderTop(); updateCoach(); };

  const renderTop = () => {
    const pauseBtn = iconBtn('pause', 'Pause', () => openPause(), 'sm');
    const title = practice ? `Practice • ${weapon.name}` : mission ? `${mission.chapter}-${mission.index} ${mission.name}` : 'Battle';
    const sub = !practice && mission && mission.encounters.length > 1 ? `Fight ${encIndex + 1}/${mission.encounters.length} • Turn ${state.turn}` : `Turn ${state.turn}`;
    top.replaceChildren(h('span', { style: { width: '44px' } }), h('div', { class: 'cb-title' }, h('div', { class: 'ribbon small' }, 'Battle'), h('small', null, title, ' • ', sub)), pauseBtn);
  };

  // ---------------------------------------------------------------- coach (tutorial)
  const coachMsg = (): string => {
    const f = store.save.flags;
    const t = encounter.tutorial;
    if (selectMode?.kind === 'breakout') return `Breakout: tap a 2×2 area to clear it (costs ${breakoutCost(state)} HP).`;
    if (selectMode?.kind === 'lantern') return 'Lantern: tap up to 2 tiles to remove them, then confirm.';
    if (selectMode?.kind === 'swap') return 'Swap: tap a piece in your tray to replace it with a 2-cell bar.';
    if (state.phase !== 'placement') return '';
    if (t === 'place' && !f['tut:place']) {
      if (state.turn === 1 && state.bank.placements === 0) return 'Drag a piece onto the board. Fill a whole row to clear it.';
      if (state.turn === 1) return 'Each cleared line banks an Attack. Place all three pieces to strike.';
      if (state.turn === 2) return 'Lines can be columns too. Clearing 2+ lines with one piece earns a bonus Attack.';
      if (state.turn === 3) return 'Stuck? If no piece fits, Breakout clears a 2×2 area once per fight for 15% HP.';
    }
    if (t === 'twin' && !f['tut:twin']) return 'Twin Fangs: clear on back-to-back placements. The 2nd and 3rd clears add +1 Attack.';
    if (t === 'defense' && !f['tut:defense'] && state.turn === 1) return 'Armored foes take less damage. Clear lines to break their armor meter.';
    return '';
  };
  const updateCoach = () => {
    const m = coachMsg();
    coach.textContent = m;
    coach.classList.toggle('show', !!m);
  };

  // ---------------------------------------------------------------- drag & drop
  const onPiecePointerDown = (e: PointerEvent, slot: number, slotEl: HTMLElement) => {
    if (selectMode?.kind === 'swap') { e.preventDefault(); onSwapPick(slot); return; }
    if (busy || dragging || paused || selectMode || state.phase !== 'placement') return;
    const p = state.tray[slot];
    if (!p) return;
    e.preventDefault();
    dragging = true;
    const src = slotEl.querySelector('.piece') as HTMLElement;
    const sr = src.getBoundingClientRect();
    const fxR = el.getBoundingClientRect();
    const fxv = Math.min(1, Math.max(0, (e.clientX - sr.left) / sr.width));
    const fyv = Math.min(1, Math.max(0, (e.clientY - sr.top) / sr.height));
    const float = pieceEl(p, board.cell, board.gap, glyphs());
    float.classList.add('floating');
    const fw = parseFloat(float.style.width), fh = parseFloat(float.style.height);
    const gx = fxv * fw, gy = fyv * fh;
    const lift = e.pointerType === 'mouse' ? 0 : board.cell * 1.15 + fh * (1 - fyv) * 0.25;
    fx.appendChild(float);
    src.style.opacity = '0.25';
    sfx('pick'); buzz(8);
    const anchors = new Set(anchorsForSlot(state, slot));
    let target: number | null = null;
    const startScale = sr.width / fw;
    anim(float, [{ transform: `translate(${sr.left - fxR.left}px, ${sr.top - fxR.top}px) scale(${startScale})` }, { transform: `translate(${e.clientX - fxR.left - gx}px, ${e.clientY - fxR.top - gy - lift}px) scale(1)` }], { duration: 80, easing: 'ease-out' });
    const move = (x: number, y: number) => {
      const left = x - gx, topY = y - gy - lift;
      float.style.transform = `translate(${left - fxR.left}px, ${topY - fxR.top}px)`;
      const { row, col } = board.anchorFromPoint(left, topY);
      const idx = row * 8 + col;
      const br = board.el.getBoundingClientRect();
      const near = left + fw > br.left - board.cell && left < br.right + board.cell && topY + fh > br.top - board.cell && topY < br.bottom + board.cell;
      if (row >= 0 && col >= 0 && row < 8 && col < 8 && anchors.has(idx)) {
        if (target !== idx) {
          target = idx;
          const pv = previewPlacement(state, ctx, slot, idx);
          board.showGhost(pv.cells, true, p.color, pv.rows, pv.cols, pv.clearedCells);
          pending = { strike: pv.strikeGain, guard: pv.guardGain };
          renderBank();
          showPerkHint(pv.perkPreview.map((x) => x.label));
          sfx('tick');
        }
      } else {
        if (target !== null) { pending = null; renderBank(); showPerkHint([]); }
        target = null;
        if (near) board.showLooseGhost(row, col, p); else board.clearGhost();
      }
    };
    move(e.clientX, e.clientY);
    const onMove = (ev: PointerEvent) => { if (ev.pointerId === e.pointerId) move(ev.clientX, ev.clientY); };
    const finish = (ev: PointerEvent, cancelled: boolean) => {
      if (ev.pointerId !== e.pointerId) return;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      board.clearGhost();
      pending = null;
      showPerkHint([]);
      if (!cancelled && target !== null) {
        float.remove();
        dragging = false;
        commitPlace(slot, target);
      } else {
        if (!cancelled && target === null) { sfx('invalid'); buzz(15); }
        const back = src.getBoundingClientRect();
        anim(float, [{ transform: float.style.transform }, { transform: `translate(${back.left - fxR.left}px, ${back.top - fxR.top}px) scale(${startScale})`, opacity: 0.6 }], { duration: 160, easing: 'ease-in' })
          .then(() => { float.remove(); src.style.opacity = ''; dragging = false; renderBank(); });
      }
    };
    const onUp = (ev: PointerEvent) => finish(ev, false);
    const onCancel = (ev: PointerEvent) => finish(ev, true);
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  };

  const perkHint = h('div', { class: 'perk-hint' });
  mid.appendChild(perkHint);
  const showPerkHint = (labels: string[]) => {
    perkHint.replaceChildren(...labels.map((l) => h('span', null, l)));
    perkHint.classList.toggle('show', labels.length > 0);
  };

  // ---------------------------------------------------------------- committing actions
  const commitPlace = async (slot: number, index: number) => {
    prevPieceColor = state.tray[slot]?.color ?? 1;
    const res = place(state, ctx, slot, index);
    if (res.error) { sfx('invalid'); renderTray(); return; }
    busy = true;
    const prevBoard = state.board.slice();
    state = res.state;
    persist();
    await playPlacementEvents(res.events, prevBoard);
    busy = false;
    renderAll();
    await afterAction();
  };

  const playPlacementEvents = async (events: CombatEvent[], prevBoard: number[]) => {
    const placed = events.find((e) => e.type === 'placed') as Extract<CombatEvent, { type: 'placed' }> | undefined;
    const clears = events.filter((e) => e.type === 'cleared') as Array<Extract<CombatEvent, { type: 'cleared' }>>;
    // show the placed tiles first (before clearing) for the settle beat
    const temp: CombatState = { ...state, board: prevBoard.slice() as CombatState['board'] };
    if (placed) {
      for (const i of placed.cells) temp.board[i] = (prevPieceColor ?? 1) as CombatState['board'][number];
      board.render(temp, glyphs());
      placed.cells.forEach((i) => board.cells[i].classList.add('settle'));
      sfx('place'); buzz(10);
      renderTray();
      await wait(store.reduced ? 20 : 95);
    }
    for (const c of clears) {
      c.cells.forEach((i) => board.cells[i].classList.add('clearing'));
      sfx(c.units >= 3 ? 'clear2' : 'clear'); buzz(c.units >= 3 ? 35 : 20);
      sparkTo(c.cells, bank.querySelector('.pill.atk') as HTMLElement);
      floatText(`+${c.units} Attack${c.guard ? `  +${c.guard} Guard` : ''}`, board.el, 'gain');
      await wait(store.reduced ? 30 : 190);
    }
    for (const e of events) {
      if (e.type === 'perk') floatText(e.label, board.el, 'perk');
      if (e.type === 'hammerCharge') floatText(`Hammer charge ${e.charges}/2`, board.el, 'perk');
    }
    board.render(state, glyphs());
    renderBank();
  };
  let prevPieceColor: number | null = null;

  const afterAction = async () => {
    renderAll();
    switch (state.phase) {
      case 'strikeCue': case 'strike': return runStrike();
      case 'defenseCue': case 'defense': return runDefense();
      case 'enemyResolve': return runEnemyResolve();
      case 'transition': return runEndTurn();
      case 'jam': return runJam();
      case 'victory': return onEncounterWon();
      case 'defeat': return onDefeat();
      default: break;
    }
  };

  // ---------------------------------------------------------------- timing UI
  const buildTimingPanel = (kind: 'strike' | 'defense', sess: TimingSession) => {
    const v = timingView(sess, performance.now());
    const zones = v.targets.map((t) => h('div', { class: 'zone' },
      h('i', { class: 'good', style: { left: `${(t - v.goodHalf) * 100}%`, width: `${v.goodHalf * 200}%` } }),
      h('i', { class: 'perfect', style: { left: `${(t - v.perfectHalf) * 100}%`, width: `${v.perfectHalf * 200}%` } }),
      kind === 'defense' ? h('span', { class: 'tmark', style: { left: `${t * 100}%` } }, svg(ICONS.shield, 'ico')) : h('span', { class: 'tick', style: { left: `${t * 100}%` } })));
    const needle = h('div', { class: 'needle' });
    const barEl = h('div', { class: `tbar ${kind}` }, ...zones, needle, h('span', { class: 'tl good-l' }, 'GOOD'), h('span', { class: 'tl perf-l', style: { left: `${v.targets[0] * 100}%` } }, 'PERFECT'));
    const label = h('div', { class: 'tlabel display' }, kind === 'strike' ? 'Strike!' : (state.enemy.intent.hits === 2 ? 'Guard each hit!' : 'Guard!'));
    const preview = kind === 'strike' ? h('div', { class: 'tsub' }, `${state.bank.strikeUnits} Attack banked`) : h('div', { class: 'tsub' }, `${state.enemy.intent.name}: ${state.enemy.intent.damage} damage, guard ${flatGuard(state)}`);
    const btn = h('button', { class: `btn big wide tbtn ${kind === 'strike' ? 'gold' : ''}`, type: 'button', 'aria-label': kind === 'strike' ? 'Strike' : 'Guard' },
      svg(ICONS[kind === 'strike' ? 'swords' : 'shield'], 'ico'), h('span', null, kind === 'strike' ? 'Strike' : 'Guard'));
    btn.addEventListener('pointerdown', (ev) => onTimingTap(ev));
    btn.addEventListener('keydown', (ev) => { if (ev.key === ' ' || ev.key === 'Enter') { ev.preventDefault(); onTimingTap(ev as unknown as PointerEvent); } });
    const coachLine = (kind === 'strike' && !store.save.flags['tut:strike']) ? 'Tap STRIKE as the needle crosses the center. Perfect = +25% damage.'
      : (kind === 'defense' && !store.save.flags['tut:defense']) ? 'Tap GUARD as the needle reaches the shield. Good blocks 25%, Perfect 50%.' : '';
    timingPanel.replaceChildren(h('div', { class: 'tp-top' }, label, preview, barEl, coachLine ? h('div', { class: 'tcoach' }, coachLine) : null), h('div', { class: 'tp-fill' }), btn);
    return { needle, btn, label };
  };

  let timingEls: ReturnType<typeof buildTimingPanel> | null = null;
  const runTiming = (kind: 'strike' | 'defense'): Promise<TimingGrade[]> => new Promise((resolve) => {
    const opts = { assist: store.save.settings.timingAssist, widen: state.bank.timingWiden, latencyMs: store.save.settings.latencyMs };
    const now = performance.now();
    const sess = kind === 'strike' ? createStrikeSession(now, opts) : createDefenseSession(now, state.enemy.intent.hits, { ...opts, tempo: state.enemy.intent.tempo });
    timing = { sess, raf: 0, shownAt: now, kind };
    timingEls = buildTimingPanel(kind, sess);
    timingPanel.classList.remove('hidden');
    lower.classList.add('dim');
    sfx('cue'); buzz(12);
    const loop = () => {
      if (!timing) return;
      const t = performance.now();
      timing.sess = tick(timing.sess, t);
      const v = timingView(timing.sess, t);
      timingEls!.needle.style.left = `${v.needle * 100}%`;
      timingEls!.needle.classList.toggle('cue', v.stage === 'cue' || v.stage === 'countdown');
      if (timing.sess.done) {
        const grades = sessionGrades(timing.sess);
        timing = null;
        resolve(grades);
        return;
      }
      timing.raf = requestAnimationFrame(loop);
    };
    timing.raf = requestAnimationFrame(loop);
  });

  const onTimingTap = (ev: PointerEvent) => {
    if (!timing || paused) return;
    ev.preventDefault();
    // A release from dragging cannot count: only fresh presses after the panel appeared.
    const t = ev.timeStamp && ev.timeStamp > 1 ? ev.timeStamp : performance.now();
    if (t < timing.shownAt) return;
    const before = timing.sess.grades.filter((g) => g !== null).length;
    timing.sess = tap(timing.sess, t);
    const after = timing.sess.grades.filter((g) => g !== null).length;
    timingEls?.btn.classList.add('pressed');
    setTimeout(() => timingEls?.btn.classList.remove('pressed'), 90);
    if (after > before) {
      const g = timing.sess.grades[after - 1]!;
      if (timing.kind === 'defense') { sfx(g === 'perfect' ? 'guardPerfect' : g === 'good' ? 'guard' : 'tap'); buzz(g === 'miss' ? 8 : 18); gradeFlash(g, 'defense'); }
      else { buzz(10); }
    }
  };

  const hideTiming = () => { timingPanel.classList.add('hidden'); lower.classList.remove('dim'); timingEls = null; };

  const gradeFlash = (g: TimingGrade, kind: 'strike' | 'defense') => {
    const text = kind === 'strike' ? (g === 'perfect' ? 'Perfect +25%' : g === 'good' ? 'Good +10%' : 'Strike') : (g === 'perfect' ? 'Perfect Guard −50%' : g === 'good' ? 'Guard −25%' : 'Missed');
    const f = h('div', { class: `grade g-${g}` }, g === 'perfect' ? h('i', { class: 'laurel l' }) : null, h('span', { class: 'display' }, text), g === 'perfect' ? h('i', { class: 'laurel r' }) : null);
    (timingEls ? timingPanel : mid).appendChild(f);
    anim(f, [{ transform: 'translate(-50%, 8px) scale(.8)', opacity: 0 }, { transform: 'translate(-50%, 0) scale(1.05)', opacity: 1, offset: 0.25 }, { transform: 'translate(-50%, 0) scale(1)', opacity: 1, offset: 0.75 }, { transform: 'translate(-50%, -10px)', opacity: 0 }], { duration: 1000, easing: 'ease-out' }).then(() => f.remove());
  };

  // ---------------------------------------------------------------- strike
  const runStrike = async () => {
    busy = true;
    renderFoot();
    await wait(store.reduced ? 60 : 300); // handoff cue before timing; requires a new touch
    const [grade] = await runTiming('strike');
    gradeFlash(grade, 'strike');
    sfx(grade === 'perfect' ? 'perfect' : grade === 'good' ? 'good' : 'strike');
    buzz(grade === 'perfect' ? 40 : 20);
    if (grade === 'perfect' && store.save.settings.flash) screenFlash('perf');
    await wait(store.reduced ? 100 : 380);
    hideTiming();
    const before = state;
    const res = resolveStrike(state, ctx, grade);
    if (res.error) { busy = false; return; }
    state = res.state;
    if (!store.save.flags['tut:strike'] && !practice) store.setFlag('tut:strike');
    persist();
    await animateStrike(res.events, before);
    busy = false;
    await afterAction();
  };

  const animateStrike = async (events: CombatEvent[], before: CombatState) => {
    const s = events.find((e) => e.type === 'strike') as Extract<CombatEvent, { type: 'strike' }> | undefined;
    drawHero('attack');
    const heroEl = heroBox;
    await anim(heroEl, [{ transform: 'translateX(0)' }, { transform: `translateX(${arena.clientWidth * 0.18}px)` }], { duration: 160, easing: 'cubic-bezier(.3,.7,.4,1)', fill: 'forwards' });
    slash();
    if (s) {
      sfx('enemyHit');
      if (store.save.settings.shake) shake(foeBox);
      hitFlash(foeImg);
      floatNumber(`−${s.damage}`, foeBox, s.grade === 'perfect' ? 'dmg crit' : 'dmg');
      if (s.armorBroken && !before.enemy.armorBroken) { sfx('armorBreak'); floatText('Armor Broken!', foeBox, 'armor'); buzz(40); }
      if (s.interrupted) floatText('Interrupted!', foeBox, 'int');
    }
    for (const e of events) {
      if (e.type === 'heal') floatNumber(`+${e.amount}`, heroBox, 'heal');
      if (e.type === 'phaseQueued') toast(e.notice);
    }
    renderPlates();
    await wait(store.reduced ? 60 : 260);
    await anim(heroEl, [{ transform: `translateX(${arena.clientWidth * 0.18}px)` }, { transform: 'translateX(0)' }], { duration: 220, easing: 'ease-out', fill: 'forwards' });
    heroEl.style.transform = '';
    drawHero('battle');
  };

  // ---------------------------------------------------------------- defense
  const runDefense = async () => {
    busy = true;
    renderFoot();
    // windup
    anim(foeBox, [{ transform: 'translateX(0) rotate(0)' }, { transform: 'translateX(12px) rotate(4deg)' }], { duration: 300, easing: 'ease-out', fill: 'forwards' });
    drawHero('guard');
    await wait(store.reduced ? 60 : 300);
    const grades = await runTiming('defense');
    await wait(store.reduced ? 60 : 300);
    hideTiming();
    const res = resolveDefense(state, ctx, grades);
    if (res.error) { busy = false; return; }
    state = res.state;
    if (!store.save.flags['tut:defense'] && !practice) store.setFlag('tut:defense');
    persist();
    await animateEnemyAttack(res.events);
    busy = false;
    await afterAction();
  };

  const runEnemyResolve = async () => {
    busy = true;
    await wait(store.reduced ? 50 : 350);
    const res = resolveDefense(state, ctx, []);
    if (res.error) { busy = false; return; }
    state = res.state;
    persist();
    floatText(`${before(res.events)}`, foeBox, 'int');
    renderPlates();
    await wait(store.reduced ? 50 : 500);
    busy = false;
    await afterAction();
  };
  const before = (events: CombatEvent[]) => { const a = events.find((e) => e.type === 'enemyAttack') as Extract<CombatEvent, { type: 'enemyAttack' }> | undefined; return a && a.status ? `${STATUS_LABEL[a.status]}!` : 'No damage'; };

  const animateEnemyAttack = async (events: CombatEvent[]) => {
    const a = events.find((e) => e.type === 'enemyAttack') as Extract<CombatEvent, { type: 'enemyAttack' }> | undefined;
    await anim(foeBox, [{ transform: 'translateX(12px) rotate(4deg)' }, { transform: `translateX(${-arena.clientWidth * 0.2}px) rotate(-6deg)` }], { duration: 170, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards' });
    if (a) {
      if (a.damage > 0) {
        sfx('hurt'); buzz(45);
        hitFlash(heroBox);
        if (store.save.settings.shake) shake(el);
        if (store.save.settings.flash) screenFlash('hurt');
        floatNumber(`−${a.damage}`, heroBox, 'dmg hurt');
      } else floatText('Blocked!', heroBox, 'gain');
      if (a.blocked > 0) floatText(`${a.blocked} blocked`, heroBox, 'block');
      if (a.status) floatText(`${STATUS_LABEL[a.status]}!`, heroBox, 'int');
    }
    renderPlates();
    await wait(store.reduced ? 40 : 220);
    await anim(foeBox, [{ transform: `translateX(${-arena.clientWidth * 0.2}px)` }, { transform: 'translateX(0)' }], { duration: 260, easing: 'ease-out', fill: 'forwards' });
    foeBox.style.transform = '';
    drawHero('battle');
  };

  // ---------------------------------------------------------------- end of turn
  const runEndTurn = async () => {
    busy = true;
    const res = endTurn(state, ctx);
    if (res.error) { busy = false; return; }
    const prev = state;
    state = res.state;
    persist();
    for (const e of res.events) {
      if (e.type === 'thornBurst') { board.cells[e.index]?.classList.add('burst'); floatNumber(`−${e.damage}`, heroBox, 'dmg hurt'); sfx('hurt'); buzz(30); await wait(store.reduced ? 20 : 260); }
      if (e.type === 'statusTick' && e.damage) { floatNumber(`−${e.damage}`, heroBox, 'dmg burn'); sfx('hurt'); await wait(store.reduced ? 20 : 220); }
      if (e.type === 'phaseStart') await phaseBanner(e.notice, e.armorRestored);
    }
    if (prev.enemy.phase !== state.enemy.phase) drawFoe();
    renderAll();
    if (state.phase === 'placement') {
      sfx('whoosh');
      trayEl.querySelectorAll('.slot').forEach((s, i) => anim(s, [{ transform: 'translateY(30px) scale(.8)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 260, delay: i * 50, easing: 'cubic-bezier(.34,1.56,.64,1)' }));
      if (stanceForTurn(encounter, state.turn) && stanceForTurn(encounter, state.turn) !== stanceForTurn(encounter, state.turn - 1)) toast(`Stance: clearing ${state.enemy.stance} adds +1 Attack`);
      if (state.enemy.shielded && !prev.enemy.shielded) toast('Shielded turn: damage halved. Save big clears!');
      if (state.reserved.length) toast('Marked sockets are reserved this tray');
    }
    busy = false;
    await afterAction();
  };

  const phaseBanner = async (notice: string, armorRestored: boolean) => {
    sfx('phase'); buzz(50);
    const b = h('div', { class: 'phase-banner' }, h('b', { class: 'display' }, 'New Phase'), h('span', null, notice), armorRestored ? h('em', null, 'Armor restored') : null);
    el.appendChild(b);
    await anim(b, [{ opacity: 0, transform: 'translate(-50%,-50%) scale(.9)' }, { opacity: 1, transform: 'translate(-50%,-50%) scale(1)', offset: 0.15 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }], { duration: store.reduced ? 1200 : 2100 });
    b.remove();
  };

  // ---------------------------------------------------------------- jam / breakout / abilities
  const runJam = async () => {
    sfx('invalid'); buzz(30);
    const ab = HERO_ABILITY[heroId];
    if (abilityReady(state) && (ab.id === 'lantern' || ab.id === 'swap')) {
      toast(`No piece fits — use ${ab.label} first`);
      renderFoot();
      return;
    }
    const opts = breakoutOptions(state);
    if (state.breakoutUsed || !opts.length) return;
    const box = h('div', { class: 'panel', style: { display: 'grid', gap: '10px', textAlign: 'center' } },
      ribbon('No Moves', true),
      h('p', { style: { margin: '0' } }, `No remaining piece fits. Breakout clears one 2×2 area for ${breakoutCost(state)} HP. It grants no Attack or Guard, and can be used once per fight. Jamming again ends the fight.`),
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
      confirmBreakout(cands[0]);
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
    const res = breakout(state, ctx, topLeft);
    if (res.error) { toast('That area cannot restore a move'); return; }
    selectMode = null;
    board.cells.forEach((c) => c.classList.remove('opt'));
    const ev = res.events.find((e) => e.type === 'breakout') as Extract<CombatEvent, { type: 'breakout' }> | undefined;
    ev?.cells.forEach((i) => board.cells[i].classList.add('clearing'));
    sfx('armorBreak'); buzz(40);
    if (ev) floatNumber(`−${ev.hpCost}`, heroBox, 'dmg hurt');
    state = res.state;
    persist();
    await wait(220);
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
    if (busy || paused || state.phase !== 'placement' || !abilityReady(state)) return;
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
    if (res.error) { toast(res.error.includes('status') ? 'No status to cancel this turn' : 'Ability not available'); return; }
    state = res.state;
    persist();
    sfx('ability'); buzz(25);
    const ev = res.events.find((e) => e.type === 'ability') as Extract<CombatEvent, { type: 'ability' }> | undefined;
    if (ev) floatText(ev.label, heroBox, 'perk');
    anim(abilityBtn, [{ transform: 'scale(1)' }, { transform: 'scale(1.06)' }, { transform: 'scale(1)' }], { duration: 300 });
    renderAll();
    await afterAction();
  };

  // ---------------------------------------------------------------- outcomes
  const onEncounterWon = async () => {
    busy = true;
    sfx('victory'); buzz(60);
    await anim(foeBox, [{ opacity: 1, transform: 'none', filter: 'none' }, { opacity: 0, transform: 'translateY(20px) scale(.9)', filter: 'brightness(3)' }], { duration: 650, easing: 'ease-in', fill: 'forwards' });
    drawHero('victory');
    if (practice) {
      const box = h('div', { class: 'panel', style: { display: 'grid', gap: '12px', textAlign: 'center' } },
        ribbon('Practice Done', true), h('p', { style: { margin: '0' } }, `${weapon.name}: ${weapon.description}`),
        h('div', { style: { display: 'grid', gap: '10px' } },
          button('Again', 'plum', () => { closeModal(); app.replace('combat', { practice: weapon.id }); }),
          button('Done', 'wide', () => { closeModal(); exitCombat(); })));
      openModal(box, { dismissable: false });
      return;
    }
    if (encounter.tutorial && !store.save.flags[`tut:${encounter.tutorial}`]) store.setFlag(`tut:${encounter.tutorial}`);
    if (mission && encIndex < mission.encounters.length - 1) {
      await wait(500);
      prior = mergeStats(prior, state.stats);
      hpCarry = state.hp;
      encIndex += 1;
      encounter = mission.encounters[encIndex];
      ctx = ctxFor(encounter);
      state = createCombat(encounter, { hero: heroId, weapon, maxHp: heroDef.maxHp, hp: hpCarry, seed: seedFor(store.save.rngSeed, txId, encIndex) });
      persist();
      foeBox.style.opacity = ''; foeBox.style.transform = ''; foeBox.style.filter = '';
      (foeBox.getAnimations?.() ?? []).forEach((a) => a.cancel());
      drawActors();
      renderAll();
      await anim(foeBox, [{ opacity: 0, transform: 'translateX(60px)' }, { opacity: 1, transform: 'none' }], { duration: 380, easing: 'ease-out' });
      toast(`Fight ${encIndex + 1}: ${encounter.enemy.name}`);
      busy = false;
      await afterAction();
      return;
    }
    if (!mission) return;
    const stats = mergeStats(prior, state.stats);
    const r = completeMission(store.save, mission.id, { txId, hpFraction: state.hp / state.maxHp, stats, weapon: weapon.id });
    store.set(r.save);
    await wait(store.reduced ? 100 : 700);
    app.replace('victory', { missionId: mission.id, summary: r.summary, hp: state.hp, maxHp: state.maxHp });
  };

  const onDefeat = async () => {
    busy = true;
    sfx('defeat'); buzz(80);
    await anim(heroBox, [{ opacity: 1, transform: 'none' }, { opacity: 0.35, transform: 'translateY(10px) rotate(-8deg)' }], { duration: 600, fill: 'forwards' });
    if (practice) { toast('Practice ended'); app.replace('combat', { practice: weapon.id }); return; }
    const reason = state.phase === 'defeat' && state.hp > 0 ? 'jam' : 'hp';
    app.replace('defeat', { missionId: mission!.id, reason, enemy: encounter.enemy.name });
  };

  // ---------------------------------------------------------------- pause
  let keepPaused = false;
  const openPause = (reopen = false) => {
    if (paused && !reopen) return;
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
    const resumeGame = () => {
      closeModal();
    };
    const box = h('div', { class: 'panel pause-panel' },
      ribbon('Paused'),
      button('Resume', 'wide', resumeGame),
      button('Settings', 'plum wide', () => { keepPaused = true; closeModal(); openSettings(() => openPause(true)); }),
      button(practice ? 'Exit Practice' : 'Save & Exit', 'plum wide', () => { closeModal(); exitCombat(); }),
      h('div', { class: 'pause-sep' }),
      toggle('Sound', 'sound', s.sfx > 0 || s.music > 0, (v) => store.setSettings(v ? { sfx: Math.max(s.sfx, 0.8), music: Math.max(s.music, 0.6) } : { sfx: 0, music: 0 })),
      toggle('Haptics', 'haptics', s.haptics, (v) => store.setSettings({ haptics: v })));
    openModal(box, { onClose: () => { if (keepPaused) { keepPaused = false; return; } onUnpause(); } });
  };
  let exiting = false;
  const onUnpause = () => {
    if (exiting) return;
    paused = false;
    if (timing) {
      const now = performance.now();
      timing.sess = resumeSess(timing.sess, now, 900);
      countdown();
    }
  };
  const countdown = () => {
    const c = h('div', { class: 'countdown display' }, '3');
    timingPanel.appendChild(c);
    let n = 3;
    const t = setInterval(() => { n--; if (n <= 0) { clearInterval(t); c.remove(); } else c.textContent = String(n); }, 300);
  };
  const exitCombat = () => {
    exiting = true;
    paused = false;
    if (timing) { cancelAnimationFrame(timing.raf); timing = null; }
    persist();
    if (practice) app.back(); else app.reset('home');
  };

  // ---------------------------------------------------------------- effects
  const appRect = () => el.getBoundingClientRect();
  const floatText = (text: string, anchor: HTMLElement, cls: string) => {
    const r = anchor.getBoundingClientRect(), a = appRect();
    const f = h('div', { class: `ftext ${cls}`, style: { left: `${r.left - a.left + r.width / 2}px`, top: `${r.top - a.top + r.height * 0.25}px` } }, text);
    fx.appendChild(f);
    anim(f, [{ transform: 'translate(-50%, 0) scale(.8)', opacity: 0 }, { transform: 'translate(-50%, -14px) scale(1)', opacity: 1, offset: 0.2 }, { transform: 'translate(-50%, -38px)', opacity: 0 }], { duration: 1150, easing: 'ease-out' }).then(() => f.remove());
  };
  const floatNumber = (text: string, anchor: HTMLElement, cls: string) => {
    const r = anchor.getBoundingClientRect(), a = appRect();
    const f = h('div', { class: `fnum display ${cls}`, style: { left: `${r.left - a.left + r.width / 2}px`, top: `${r.top - a.top + r.height * 0.35}px` } }, text);
    fx.appendChild(f);
    anim(f, [{ transform: 'translate(-50%, 0) scale(.5)', opacity: 0 }, { transform: 'translate(-50%, -18px) scale(1.25)', opacity: 1, offset: 0.18 }, { transform: 'translate(-50%, -26px) scale(1)', opacity: 1, offset: 0.6 }, { transform: 'translate(-50%, -50px)', opacity: 0 }], { duration: 1100, easing: 'ease-out' }).then(() => f.remove());
  };
  const sparkTo = (cells: number[], target: HTMLElement | null) => {
    if (!target || store.reduced) return;
    const a = appRect(), t = target.getBoundingClientRect();
    const pick = cells.filter((_, i) => i % 2 === 0).slice(0, 8);
    for (const i of pick) {
      const c = board.cellCenter(i);
      const s = h('div', { class: 'spark', style: { left: `${c.x - a.left}px`, top: `${c.y - a.top}px` } });
      fx.appendChild(s);
      const dx = t.left + t.width / 2 - c.x, dy = t.top + t.height / 2 - c.y;
      anim(s, [{ transform: 'translate(-50%,-50%) scale(1)', opacity: 1 }, { transform: `translate(calc(-50% + ${dx * 0.4}px), calc(-50% + ${dy * 0.4 - 30}px)) scale(1.2)`, opacity: 1, offset: 0.4 }, { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(.4)`, opacity: 0.2 }],
        { duration: 520 + Math.random() * 120, easing: 'cubic-bezier(.5,0,.6,1)' }).then(() => s.remove());
    }
  };
  const slash = () => {
    if (store.reduced) return;
    const f = h('div', { class: 'slash' });
    foeBox.appendChild(f);
    anim(f, [{ opacity: 0, transform: 'rotate(-25deg) scaleX(.2)' }, { opacity: 1, transform: 'rotate(-25deg) scaleX(1)', offset: 0.3 }, { opacity: 0, transform: 'rotate(-25deg) scaleX(1.1)' }], { duration: 320 }).then(() => f.remove());
  };
  const hitFlash = (t: HTMLElement) => anim(t, [{ filter: 'brightness(2.2) saturate(.4)' }, { filter: 'none' }], { duration: 260 });
  const shake = (t: HTMLElement) => anim(t, [{ translate: '0 0' }, { translate: '-6px 2px' }, { translate: '5px -2px' }, { translate: '-3px 1px' }, { translate: '0 0' }], { duration: 260 });
  const screenFlash = (kind: 'perf' | 'hurt') => {
    const f = h('div', { class: `screen-flash ${kind}` });
    fx.appendChild(f);
    anim(f, [{ opacity: 0.0 }, { opacity: kind === 'perf' ? 0.35 : 0.3, offset: 0.2 }, { opacity: 0 }], { duration: 320 }).then(() => f.remove());
  };

  // ---------------------------------------------------------------- lifecycle
  const onBackground = () => { if (!paused && !app.modalLayer) openPause(); };
  const onResize = () => layout();
  let started = false;
  if (import.meta.env.DEV) (window as unknown as { __cb: unknown }).__cb = { get state() { return state; }, get ctx() { return ctx; }, anchorsForSlot, previewPlacement, get busy() { return busy; } };
  return {
    el,
    onShow: () => {
      playMusic(encounter.enemy.boss ? 'boss' : 'battle');
      window.addEventListener('iv:background', onBackground);
      window.addEventListener('resize', onResize);
      requestAnimationFrame(() => {
        renderAll();
        layout();
        void document.fonts?.ready.then(() => { if (el.isConnected) layout(); });
        if (!started) {
          started = true;
          // resumed mid-turn: continue the pending phase (timing prompts restart fresh; nothing is replayed)
          if (state.phase !== 'placement') void afterAction();
          else if (mission?.kind === 'boss' && state.turn === 1 && !params?.resume) toast(`${encounter.enemy.name}: ${encounter.enemy.boss?.phases[0].notice ?? ''}`);
          else if (encounter.enemy.mechanics?.length && state.turn === 1) toast(mechanicNotice(encounter));
        }
      });
    },
    onHide: () => { window.removeEventListener('iv:background', onBackground); window.removeEventListener('resize', onResize); },
    onDestroy: () => { if (timing) cancelAnimationFrame(timing.raf); timing = null; },
    onBack: () => { if (exiting) return false; if (!paused) openPause(); return true; },
  };
});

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

