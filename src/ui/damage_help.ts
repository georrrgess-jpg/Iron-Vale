/**
 * Damage help (UI): the "How your damage is built" bottom sheet (a live worked example of the CURRENT tray) and the
 * "Damage guide" card stack (Pause menu and Journal). Every number and every word comes from core/damage_explain.ts,
 * which reads the same functions combat resolves with, so this screen can never disagree with the hit you deal.
 */
import { h, svg } from './dom';
import { ICONS } from './icons';
import { app, openModal, closeModal } from '../app/app';
import { button, ribbon } from './components';
import { sfx } from '../game/audio';
import type { CombatState, HeroId, TimingGrade, WeaponDef } from '../core/types';
import {
  DAMAGE_TERMS, explainGuard, explainStrike, guideCards, gradeName, type Breakdown, type ExplainRow, type GuideIcon,
} from '../core/damage_explain';
import { GUARD_REDUCTION, STRIKE_MULT } from '../core/timing';

const S = (body: string) => `<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg" fill="none" stroke-linejoin="round" stroke-linecap="round">${body}</svg>`;
const G = 'fill="currentColor" stroke="#1b222b" stroke-width="2"';
/** Icons for the help screens: the shared set plus three small drawings (lines, timing target, armor plate). */
const HELP_ICONS: Record<GuideIcon, string> = {
  lines: S(`<g ${G}><rect x="4" y="5" width="24" height="5" rx="1.5"/><rect x="4" y="13.5" width="24" height="5" rx="1.5"/><rect x="4" y="22" width="24" height="5" rx="1.5"/></g><path d="M16 5v22" stroke="#1b222b" stroke-width="2" opacity=".55"/>`),
  attack: ICONS.swords,
  target: S(`<circle ${G} cx="16" cy="16" r="12"/><circle cx="16" cy="16" r="7.5" fill="#1b222b" opacity=".55"/><circle ${G} cx="16" cy="16" r="3.4"/>`),
  armor: S(`<path ${G} d="M16 3 6 7v8c0 7 4 11 10 14 6-3 10-7 10-14V7z"/><path d="M10 12h12M10 17h12M12 22h8" stroke="#1b222b" stroke-width="2" opacity=".6"/>`),
  guard: ICONS.shield,
  bonus: ICONS.star,
};
const icon = (k: GuideIcon, cls = '') => svg(HELP_ICONS[k], `dh-ico ${k}${cls ? ' ' + cls : ''}`);

const KEY_ICON: Record<string, GuideIcon> = {
  line: 'lines', perk: 'bonus', opening: 'bonus', bell: 'bonus', bank: 'attack', atk: 'attack', mastery: 'bonus', grade: 'target',
  armor: 'armor', shield: 'armor', break: 'armor', attack: 'attack', guardLines: 'guard', guardAbility: 'guard', guardBonus: 'guard',
  guardTotal: 'guard', pulse: 'target', ward: 'guard', covered: 'guard',
};

const num = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));

/** The value column of a row: "+3", "×10", "×1.06", "−6". */
function valueText(r: ExplainRow): string {
  if (r.op === 'base') return num(r.value);
  if (r.op === 'mult' || r.op === 'armor') return r.key === 'break' ? `${num(r.value)} pts` : `×${num(r.value)}`;
  if (r.op === 'cap') return r.value < 0 ? `−${num(Math.abs(r.value))}` : num(r.value);
  return r.value >= 0 ? `+${num(r.value)}` : `−${num(Math.abs(r.value))}`;
}

interface RowOpts { label: string; note: string; value: string; key: string; run?: string; ico?: GuideIcon; icoCls?: string }
function rowOf(o: RowOpts): HTMLElement {
  return h('div', { class: `dh-row k-${o.key}${o.key === 'bank' ? ' sum' : ''}` },
    icon(o.ico ?? KEY_ICON[o.key] ?? 'attack', o.icoCls ?? ''),
    h('div', { class: 'dh-txt' }, h('b', null, o.label), h('small', null, o.note)),
    h('span', { class: 'dh-val num' }, o.value, o.run ? h('i', { class: 'dh-run' }, o.run) : null));
}
const fromRow = (r: ExplainRow): HTMLElement => rowOf({
  label: r.label, note: r.note, value: valueText(r), key: r.key,
  run: r.op === 'mult' || r.op === 'armor' ? `= ${num(Math.round(r.after * 10) / 10)}` : undefined,
  icoCls: r.key === 'armor' || r.key === 'shield' || r.key === 'break' ? 'armor' : '',
});

/** The answer first: what you deal / take now, and with each timing grade. */
function summary(b: Breakdown, strike: boolean, sub: string): HTMLElement {
  const order: TimingGrade[] = ['miss', 'good', 'perfect'];
  return h('div', { class: 'dh-sum', role: 'group', 'aria-label': strike ? 'Damage by timing' : 'Damage taken by timing' },
    h('div', { class: 'dh-sum-h' }, h('b', null, strike ? 'You deal' : b.covered ? 'You take' : 'You take'), h('small', null, sub)),
    b.covered ? h('div', { class: 'dh-covered' }, icon('guard'), h('b', { class: 'num' }, '0')) : h('div', { class: 'dh-grades' },
      ...order.map((g) => h('div', { class: `dh-grade g-${g}` }, h('small', null, g === 'miss' ? DAMAGE_TERMS.noBonus : gradeName(g)), h('b', { class: 'num' }, String(b.byGrade[g]))))));
}

interface SheetParts { top: HTMLElement[]; rows: HTMLElement[] }
const tipOf = (b: Breakdown) => h('p', { class: 'dh-tip' }, h('b', null, 'Tip '), b.tip);

function strikeBody(state: CombatState, weapon: WeaponDef, hero: HeroId, mult: number): SheetParts {
  const live = explainStrike(state, weapon, hero, 'miss', { attackMultiplier: mult });
  const hasBank = live.attackUnits! > 0 && (state.phase === 'placement' || state.phase === 'strikeCue' || state.phase === 'strike');
  let b = live;
  if (!hasBank) {
    // nothing banked yet: a worked example with a two-line clear, so the chain still reads
    const ex: CombatState = JSON.parse(JSON.stringify(state));
    ex.bank.strikeUnits = 3; ex.bank.armorBreak = 3; ex.bank.perkLog = []; ex.bank.clears = [{ placementIndex: 0, rows: [0, 1], cols: [], units: 3 }];
    b = explainStrike(ex, weapon, hero, 'miss', { attackMultiplier: mult });
  }
  const sub = hasBank ? `Your tray: ${b.attackUnits} ${DAMAGE_TERMS.attack} banked` : `Example: clear 2 lines`;
  const list: HTMLElement[] = [];
  const clears = b.rows.filter((r) => r.key === 'line');
  if (clears.length) {
    const sum = clears.reduce((n, r) => n + r.value, 0);
    list.push(rowOf({ key: 'line', label: clears.length === 1 ? clears[0].label : 'Lines cleared', note: clears.length === 1 ? clears[0].note : `${clears.map((r) => `${r.label.replace(' clear', '')} ${r.value}`).join(' + ')} ${DAMAGE_TERMS.attack}.`, value: `+${sum}` }));
  }
  for (const r of b.rows) {
    if (r.key === 'line' || r.key === 'break') continue;
    if (r.key === 'grade') { list.push(rowOf({ key: 'grade', label: 'Timing', note: r.note, value: `up to ×${num(STRIKE_MULT.perfect)}` })); continue; }
    list.push(fromRow(r));
  }
  return { top: [summary(b, true, sub), tipOf(b)], rows: list };
}

function guardBody(state: CombatState, hero: HeroId): SheetParts {
  const b = explainGuard(state, hero);
  const it = state.enemy.intent;
  if (it.damage <= 0) return { top: [h('p', { class: 'dh-lead' }, h('b', null, `${it.name}: `), 'no damage this turn. Spend the tray on Attack.'), tipOf({ ...b, tip: 'Clear lines to bank Attack.' })], rows: [] };
  const sub = b.covered ? 'Covered: no timing needed' : `${it.name} ${it.damage}${it.hits > 1 ? ` x${it.hits}` : ''}`;
  const list: HTMLElement[] = [];
  let timing = false;
  for (const r of b.rows) {
    if (r.key === 'pulse') {
      if (timing) continue;
      timing = true;
      list.push(rowOf({ key: 'pulse', label: 'Timing', note: r.note, value: `up to −${Math.round(GUARD_REDUCTION.perfect * 100)}%` }));
      continue;
    }
    list.push(fromRow(r));
  }
  return { top: [summary(b, false, sub), tipOf(b)], rows: list };
}

export interface SheetOpts {
  state: CombatState;
  weapon: WeaponDef;
  hero: HeroId;
  attackMultiplier: number;
  tab?: 'attack' | 'guard';
  onClose?: () => void;
}

/** Bottom sheet "How your damage is built": the current tray, row by row. */
export function openDamageSheet(o: SheetOpts): void {
  let tab: 'attack' | 'guard' = o.tab ?? 'attack';
  const top = h('div', { class: 'dh-top' });
  const body = h('div', { class: 'dh-body scroll-y' });
  const tabs = h('div', { class: 'dh-tabs', role: 'tablist' });
  const paint = () => {
    tabs.replaceChildren(...(['attack', 'guard'] as const).map((t) => h('button', {
      class: 'dh-tab' + (t === tab ? ' on' : ''), type: 'button', role: 'tab', 'aria-selected': String(t === tab),
      onclick: () => { if (t === tab) return; tab = t; sfx('tap'); paint(); body.scrollTop = 0; },
    }, svg(t === 'attack' ? ICONS.swords : ICONS.shield, 'ico'), t === 'attack' ? DAMAGE_TERMS.attack : DAMAGE_TERMS.guard)));
    const parts = tab === 'attack' ? strikeBody(o.state, o.weapon, o.hero, o.attackMultiplier) : guardBody(o.state, o.hero);
    top.replaceChildren(...parts.top);
    body.replaceChildren(...parts.rows);
    body.hidden = parts.rows.length === 0;
  };
  paint();
  const box = h('section', { class: 'panel dh-sheet', 'aria-label': DAMAGE_TERMS.sheetTitle },
    h('i', { class: 'dh-grab', 'aria-hidden': 'true' }),
    h('h2', { class: 'dh-title' }, DAMAGE_TERMS.sheetTitle),
    tabs, top, body,
    h('div', { class: 'dh-foot' },
      h('button', { class: 'link-btn dh-more', type: 'button', onclick: () => { sfx('tap'); openDamageGuide(); } }, `${DAMAGE_TERMS.guideTitle}`),
      button('Got it', 'sm', () => closeModal())));
  openModal(box, { onClose: o.onClose });
  app.modalLayer?.classList.add('dh-back');
}

/** The Damage guide as a card stack (embedded in the modal and in the Journal's Guide tab). */
export function guideStack(): HTMLElement {
  return h('div', { class: 'dh-stack' }, ...guideCards().map((c, i) =>
    h('section', { class: `dh-card c-${c.id}`, 'aria-label': c.title },
      h('div', { class: 'dh-card-h' }, icon(c.icon), h('h3', null, h('span', { class: 'num dh-n' }, String(i + 1)), c.title)),
      h('div', { class: 'dh-chips' }, ...c.chips.map((t) => h('span', { class: 'dh-chip num' }, t))),
      h('p', null, c.text))));
}

/** The Damage guide modal (Pause menu). `onClose` runs when it is closed (e.g. to reopen the pause menu). */
export function openDamageGuide(onClose?: () => void): void {
  const box = h('div', { class: 'panel dh-guide' },
    ribbon(DAMAGE_TERMS.guideTitle, true),
    h('div', { class: 'dh-gscroll scroll-y' }, guideStack()),
    button('Got it', 'wide', () => closeModal()));
  openModal(box, { onClose });
  app.modalLayer?.classList.add('dh-back', 'dh-guide-back');
}
