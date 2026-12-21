/**
 * Persistent player-level surfaces (the "Warden" ladder): the XP bar, the Home header strip (badge, "N XP to Level X", the
 * next reward as the carrot, a pulsing Claim gem), the dot text, the one-time welcome-back moment, and the Settings plate.
 * Shared by Home, the Level screen, the Rewards hub and Settings. Logic lives in core/level.ts; styling in css/level.css.
 */
import { h, svg } from './dom';
import { ICONS } from './icons';
import { app } from '../app/app';
import { store } from '../app/store';
import { sfx, buzz } from '../game/audio';
import { banner } from './juice';
import { levelBadge, bandVars, bandName, rewardIcon, setBadge, levelUpBusy } from './levelup';
import { levelStatus, estimateMissionsToLevel, type LevelReward, type LevelStatus } from '../core/level';
import { perkDef, frameName } from '../core/xp';
import { getSkin } from '../core/content/items';
import { LEVEL_MAX } from '../core/balance';
import { pinsRow } from './feat_badge';

export { bandName, bandVars };
/** A level's band colours as an inline style string (custom properties cannot be set through the style object). */
export const bandStyle = (level: number): string => Object.entries(bandVars(level)).map(([k, v]) => `${k}:${v}`).join(';');

const fmt = (n: number) => n.toLocaleString('en-US');

/** Display text for a reward: a short title and a one-line description. */
export function rewardText(r: LevelReward): { title: string; sub: string } {
  switch (r.kind) {
    case 'tokens': return { title: `${r.amount ?? 0} tokens`, sub: 'Spend them in the Armory' };
    case 'chest': return { title: 'Victory Chest', sub: 'Weapons and armor inside' };
    case 'epicChest': return r.vault ? { title: 'Epic+ Chest + Aurora Vault', sub: 'Epic or better, plus an Aurora Vault' } : { title: 'Epic+ Chest', sub: 'Epic or better, guaranteed' };
    case 'skin': return { title: getSkin(r.id ?? '')?.name ?? 'New armor', sub: 'New hero armor' };
    case 'frame': return { title: `${frameName(r.id ?? '')} frame`, sub: 'Profile frame' };
    case 'title': return { title: `${r.id ?? ''} Warden`, sub: 'New rank title' };
    case 'perk': return { title: perkDef(r.id ?? '')?.name ?? 'Perk', sub: perkDef(r.id ?? '')?.text ?? '' };
    default: return { title: r.label, sub: '' };
  }
}

/** The "carrot": the next reward as a compact chip (coin + amount for tokens, otherwise its picture). */
export function carrotChip(r: LevelReward | null, size = 30): HTMLElement {
  if (!r) return h('span', { class: 'lv-carrot done', 'aria-hidden': 'true' }, svg(ICONS.check, 'ico'));
  const tok = r.kind === 'tokens';
  return h('span', { class: `lv-carrot k-${r.kind}${r.big ? ' big' : ''}`, 'aria-hidden': 'true' },
    tok ? h('i', { class: 'coin' }) : rewardIcon(r, size), tok ? h('b', { class: 'num' }, String(r.amount ?? 0)) : null);
}

/** Slim XP bar: a fill with a travelling sheen (compositor-only) and a bright tip. `from` animates a gain. */
export function xpBar(st: LevelStatus, o: { slim?: boolean; label?: string; from?: number } = {}): HTMLElement {
  const pct = Math.round(st.progress * 1000) / 10;
  const vis = st.progress > 0 ? Math.max(4, pct) : 0;
  const fill = h('i', { class: 'lvx-fill', style: { width: `${vis}%` } }, h('s', { class: 'lvx-sheen' }));
  const box = h('div', { class: `lvx${o.slim ? ' slim' : ''}${st.maxed ? ' maxed' : ''}`, role: 'progressbar', 'aria-label': o.label ?? 'Level progress',
    'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(st.progress * 100)) }, fill);
  if (o.from !== undefined && !store.reduced && o.from < st.progress && st.progress > 0) {
    const k = Math.max(0.02, o.from / st.progress);
    requestAnimationFrame(() => fill.animate([{ transform: `scaleX(${k})` }, { transform: 'scaleX(1)' }], { duration: 900, delay: 350, easing: 'cubic-bezier(.2,.8,.25,1)', fill: 'backwards' }));
  }
  return box;
}

export const claimCount = (save = store.save): number => levelStatus(save).claimable.length;

/** Text for the Home tab dot / Rewards hub: null when nothing waits. */
export function levelClaimText(save = store.save): string | null {
  const n = claimCount(save);
  return n ? `${n} Warden reward${n > 1 ? 's' : ''} to claim` : null;
}

/** First-run: no XP yet and the Level screen has never been opened. */
export const levelFirstRun = (save = store.save): boolean => !save.flags.levelSeen && (save.xp ?? 0) === 0;
/** The entry dot: rewards waiting, or the unseen first-run hint. */
export const levelDot = (save = store.save): boolean => claimCount(save) > 0 || !save.flags.levelSeen;

export function openLevel(): void { sfx('tap'); buzz(8); app.push('level'); }

/**
 * The Home header strip (one button, 48 px+): badge, "N XP to Level X", slim animated bar with the next reward as the carrot,
 * and a pulsing Claim gem when rewards wait. `from` is the progress shown the last time Home was built (for the gain animation).
 */
export function levelStrip(o: { from?: { level: number; progress: number } } = {}): { el: HTMLButtonElement; pulse: () => void } {
  const st = levelStatus(store.save);
  const n = st.claimable.length;
  const first = levelFirstRun();
  const badge = levelBadge(st.level, { size: 40, cls: 'lv-bd' });
  const nextTxt = st.maxed ? h('span', { class: 'lv-txt' }, h('b', null, 'Max level'), ` ${st.title}`)
    : first ? h('span', { class: 'lv-txt' }, h('b', null, `${fmt(st.xpToNext)} XP`), ' to Level 2')
      : h('span', { class: 'lv-txt' }, h('b', null, `${fmt(st.xpToNext)} XP`), ` to Level ${st.level + 1}`);
  const gem = n ? h('span', { class: 'lv-claim' }, h('i', { class: 'lv-gem', 'aria-hidden': 'true' }), h('em', null, 'Claim'), h('b', { class: 'num' }, String(n))) : null;
  const band = h('span', { class: 'lv-band' }, st.title);
  const from = o.from && o.from.level === st.level ? o.from.progress : o.from && o.from.level < st.level ? 0 : undefined;
  const bar = xpBar(st, { slim: true, from, label: 'Level progress' });
  const el = h('button', { class: `home-lv${n ? ' ready' : ''}${first ? ' first' : ''}${st.maxed ? ' maxed' : ''}`, type: 'button', style: bandStyle(st.level),
    'aria-label': st.maxed ? `Level ${st.level}, ${st.title}, maximum level. Open the Warden path`
      : `Level ${st.level}, ${st.title}. ${fmt(st.xpToNext)} XP to Level ${st.level + 1}.${n ? ` ${n} reward${n > 1 ? 's' : ''} to claim.` : ''} Open the Warden path` },
    badge,
    h('span', { class: 'lv-mid' }, h('span', { class: 'lv-row1' }, nextTxt, gem ?? pinsRow(22) ?? band), bar),
    st.maxed ? null : carrotChip(st.nextReward, 26),
    levelDot() ? h('i', { class: 'lv-dot', 'aria-hidden': 'true' }) : null);
  el.addEventListener('click', openLevel);
  return { el, pulse: () => { if (store.reduced) return; el.classList.remove('pulse1'); void el.offsetWidth; el.classList.add('pulse1'); } };
}

/**
 * One-time welcome-back (a save that gained levels from existing progress): the badge pulses and a banner names the level.
 * A brand-new save only records the flag (nothing to welcome). Returns true when the banner was shown.
 */
export function welcomeBack(strip: { pulse: () => void } | null): boolean {
  const s = store.save;
  if (s.flags.levelWelcome) return false;
  const st = levelStatus(s);
  if (!st.claimable.length) { if (st.xp === 0) store.setFlag('levelWelcome'); return false; }
  if (levelUpBusy() || app.modalLayer) return false;
  store.setFlag('levelWelcome');
  strip?.pulse();
  window.setTimeout(() => banner(`You are level ${st.level}`, 'Claim your rewards', { tone: 'gold', ms: 2600 }), store.reduced ? 0 : 500);
  return true;
}

/** Settings plate: badge, rank title, XP line and bar; tapping it opens the Warden path. */
export function levelPlate(close?: () => void): HTMLElement {
  const st = levelStatus(store.save);
  const n = st.claimable.length;
  const el = h('button', { class: `lv-plate${n ? ' ready' : ''}`, type: 'button', style: bandStyle(st.level),
    'aria-label': `Level ${st.level}, ${st.title}. Open the Warden path` },
    levelBadge(st.level, { size: 44 }),
    h('span', { class: 'lvp-txt' }, h('b', null, st.title),
      h('small', { class: 'num' }, st.maxed ? `Level ${LEVEL_MAX}, max` : `Level ${st.level}, ${fmt(st.xpToNext)} XP to ${st.level + 1}`),
      xpBar(st, { slim: true })),
    n ? h('span', { class: 'lvp-n num' }, `${n}`) : svg(ICONS.back, 'ico lvp-go'));
  el.addEventListener('click', () => { close?.(); openLevel(); });
  return el;
}

/** Re-export so screens need one import. */
export { levelStatus, estimateMissionsToLevel, setBadge };
