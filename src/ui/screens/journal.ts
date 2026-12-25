/**
 * Journal: one expandable screen for the three connected progress features.
 *  - Pursuit: the selected goal, its exact sources, token progress toward the fixed catalog price,
 *    the per-chest chance at current odds, an equip preview, and the list of other eligible goals.
 *  - Contracts: the three tasks of the current chapter (plus claimable ones from earlier chapters) with
 *    clear claim states. Claiming grants the one-time reward in place; no extra reward screen.
 *  - Trials: weapon mastery trials with goal, reward, badge state and Start (app.push('combat', {trial})).
 *  - Crests: the three boss crests (Boss Challenge mastery rewards) and the optional profile crest.
 * The Journal is a main tab root (bottom bar); opened with push() from a result screen it shows Back.
 * The Pursuit tab starts with the shared three-tier panel (`pursuitTiers`): next, chapter and collection goals.
 * The Guide tab is the Damage guide card stack (ui/damage_help.ts), the same content as the Pause menu entry.
 * Params: { tab?: 'pursuit' | 'contracts' | 'trials' | 'crests' | 'guide' }.
 */
import '../css/progress.css';
import { h, svg, toast } from '../dom';
import { register, app } from '../../app/app';
import { store } from '../../app/store';
import { sfx, buzz, playMusic } from '../../game/audio';
import { ICONS } from '../icons';
import { uiArt, type UiArt } from '../uiart';
import { rewardIcon, type RewardSpec } from '../itemkit';
import { button, iconBtn, itemArt, rarityTag, familyLabel, FAMILY_SHORT, compactNum, tokenPill, rewardBurst, confetti, squash, checkBadge, gainTokens, stagger, fillBar } from '../components';
import { buildRig } from '../rig';
import { CHAPTERS } from '../../core/content/campaign';
import { getSkin, getWeapon, getHero, itemName, itemRarity } from '../../core/content/items';
import { buy } from '../../core/chest';
import { equip, masteryInfo, pursuitCandidates, pursuitInfo, setPursuit, weaponAttack } from '../../core/progression';
import {
  claimContract, claimableContracts, contractsForChapter, currentContractChapter, rewardLabel, type ContractView,
} from '../../core/contracts';
import { TRIALS, trialCompleted, trialUnlocked } from '../../core/trials';
import type { Rarity, SaveState } from '../../core/types';
import { img } from '../../game/assets';
import { guideStack } from '../damage_help';
import { pursuitTiers, CHALLENGE_LIST, challengeUnlocked, challengeLockText, challengeRecord, type Goal } from '../core_adapters';
import { celebrateXp } from '../levelup';
import { motion } from '../motion';

type BuiltIn = 'pursuit' | 'contracts' | 'trials' | 'crests' | 'guide';
/** Built-in tab ids plus any registered with `registerJournalTab` (e.g. Feats). */
type Tab = BuiltIn | (string & { readonly __tab?: never });

/**
 * Extra Journal tabs. Another module registers a tab once at import time; the Journal shows it in the tab row (in
 * `order`, built-ins are 10, 20, 30, 40, 50), routes `journal` with `{ tab: id }` to it and draws `view()` into the
 * scrolling body on every render (re-rendered after store changes while visible). `dot` returns a count for the
 * small notification dot (0 = none). `onLeave` runs when the player switches away or leaves the Journal.
 */
export interface JournalTabDef {
  id: string;
  label: string;
  order?: number;
  view: (ctx: { rerender: () => void }) => HTMLElement[];
  dot?: () => number;
  onLeave?: () => void;
}
const EXTRA_TABS: JournalTabDef[] = [];
export function registerJournalTab(def: JournalTabDef): void {
  const i = EXTRA_TABS.findIndex((t) => t.id === def.id);
  if (i >= 0) EXTRA_TABS[i] = def; else EXTRA_TABS.push(def);
}
const BUILT_IN: Array<{ id: BuiltIn; label: string; order: number }> = [
  { id: 'pursuit', label: 'Pursuit', order: 10 }, { id: 'contracts', label: 'Contracts', order: 20 }, { id: 'trials', label: 'Trials', order: 30 }, { id: 'crests', label: 'Crests', order: 40 }, { id: 'guide', label: 'Guide', order: 50 },
];
const tabList = (): Array<{ id: Tab; label: string; extra?: JournalTabDef }> =>
  [...BUILT_IN.map((t) => ({ id: t.id as Tab, label: t.label, order: t.order, extra: undefined as JournalTabDef | undefined })),
    ...EXTRA_TABS.map((t) => ({ id: t.id as Tab, label: t.label, order: t.order ?? 60, extra: t }))].sort((a, b) => a.order - b.order);
const isTab = (id: unknown): id is Tab => typeof id === 'string' && tabList().some((t) => t.id === id);
/** The picture that matches rewardLabel(): a skin already owned pays tokens instead. */
const contractIcon = (s: SaveState, r: ContractView['def']['reward']): RewardSpec =>
  r.kind === 'chest' ? { kind: 'chest' } : r.kind === 'tokens' || rewardLabel(s, r).endsWith(' tokens') ? { kind: 'tokens' } : { kind: 'item', id: r.id };
const TIER_ICON: Record<string, UiArt> = { Next: 'contract', 'This chapter': 'star_on', Collection: 'challenge' };

/** Crest art; renders nothing until the art is processed. */
export function crestArt(id: string, size: number, locked = false): HTMLElement {
  const src = img(id);
  const box = h('span', { class: 'crest-art' + (locked ? ' locked' : ''), style: { width: `${size}px`, height: `${size}px` } });
  if (src) box.append(h('img', { src, alt: '' }));
  return box;
}

const pct = (v: number) => `${(v * 100 >= 10 ? (v * 100).toFixed(0) : (v * 100).toFixed(1)).replace(/\.0$/, '')}%`;

function bar(value: number, max: number, label: string): HTMLElement {
  const p = max > 0 ? Math.min(1, value / max) : 0;
  return h('div', { class: 'jr-bar', role: 'progressbar', 'aria-label': label, 'aria-valuemin': '0', 'aria-valuemax': String(max), 'aria-valuenow': String(Math.min(value, max)) },
    h('i', { style: { width: `${p * 100}%` } }));
}

register('journal', (params) => {
  let tab: Tab = isTab(params?.tab) ? params!.tab as Tab : 'pursuit';
  let picking = false;
  const justClaimed = new Set<string>();
  const el = h('div', { class: 'journal-screen' });
  /** Root (bottom-bar tab) or pushed over another screen (shows Back, no bar). */
  const isPushed = () => app.stack.length > 1 && app.stack[0]?.screen.el !== el;
  const head = h('div', { class: 'jr-head page-head' });
  const tabs = h('div', { class: 'jr-tabs', role: 'tablist' });
  const body = h('div', { class: 'jr-body scroll-y', role: 'tabpanel' });
  el.append(head, tabs, body);
  const scrollMemo: Partial<Record<Tab, number>> = {};
  let shownSave: unknown = null;
  let shownKey = '';

  const renderHead = () => {
    el.classList.toggle('is-root', !isPushed());
    head.replaceChildren(
      h('div', { class: 'ph-slot ph-l' }, isPushed() ? iconBtn('back', 'Back', () => app.back(), 'sm') : null),
      h('div', { class: 'ribbon-wrap' }, h('h1', { class: 'ribbon' }, 'Journal')),
      h('div', { class: 'ph-slot ph-r' }, tokenPill()));
  };

  /** One gold underline slides to the selected tab (transform only; measured once per change). */
  const ind = h('i', { class: 'jr-ind', 'aria-hidden': 'true' });
  let indShown = false;
  const moveInd = () => requestAnimationFrame(() => {
    const on = tabs.querySelector<HTMLElement>('.jr-tab.on');
    if (!on || !tabs.clientWidth) return;
    tabs.classList.toggle('ind-snap', !indShown);
    ind.style.setProperty('--x', `${on.offsetLeft}px`);
    ind.style.setProperty('--w', String(on.offsetWidth / 100));
    indShown = true;
    // keep the selected tab in view when the row scrolls
    if (on.offsetLeft < tabs.scrollLeft || on.offsetLeft + on.offsetWidth > tabs.scrollLeft + tabs.clientWidth) tabs.scrollLeft = on.offsetLeft - (tabs.clientWidth - on.offsetWidth) / 2;
  });
  const leaveExtra = () => tabList().find((t) => t.id === tab)?.extra?.onLeave?.();
  const renderTabs = () => {
    const claimable = claimableContracts(store.save).length;
    const list = tabList();
    tabs.classList.add('jr-scroll');
    tabs.classList.toggle('many', list.length > 5);
    tabs.replaceChildren(ind, ...list.map((t) => {
      const b = h('button', { class: 'jr-tab' + (t.id === tab ? ' on' : ''), type: 'button', role: 'tab', 'aria-selected': String(t.id === tab), 'data-tab': t.id }, t.label);
      const dots = t.id === 'contracts' ? claimable : t.extra?.dot?.() ?? 0;
      if (dots) b.append(h('i', { class: 'jr-dot', 'aria-label': t.id === 'contracts' ? `${dots} ready to claim` : `${dots} new` }));
      b.addEventListener('click', () => {
        if (t.id === tab) return;
        scrollMemo[tab] = body.scrollTop;
        leaveExtra();
        const dir = list.findIndex((x) => x.id === t.id) > list.findIndex((x) => x.id === tab) ? 1 : -1;
        tab = t.id; picking = false; sfx('pageFlip'); buzz(5); render(true);
        body.scrollTop = scrollMemo[tab] ?? 0;
        motion(body, [{ opacity: 0.3, transform: `translateX(${dir * 16}px)` }, { opacity: 1, transform: 'none' }], { duration: 200 });
      });
      return b;
    }));
    moveInd();
  };

  // ------------------------------------------------------------ Pursuit
  const pursuitView = (): HTMLElement[] => {
    const s = store.save;
    const p = pursuitInfo(s);
    const w = getWeapon(p.itemId);
    const sk = getSkin(p.itemId);
    const out: HTMLElement[] = [tiersPanel()];

    const status = p.owned ? 'Owned' : p.purchasable ? 'Ready to buy' : p.unlockText ? p.unlockText : p.tokenPrice !== null && p.tokensNeeded > 0 ? `${p.tokensNeeded} more tokens` : 'Earned, not sold';
    const card = h('section', { class: `panel jr-goal r-${p.rarity}` },
      h('div', { class: 'jr-goal-top' },
        h('div', { class: `jr-goal-art r-${p.rarity}` }, itemArt(p.itemId, 92)),
        h('div', { class: 'jr-goal-txt' },
          h('small', null, p.chosen ? 'Your goal' : 'Suggested goal'),
          h('h2', null, p.name),
          h('div', { class: 'jr-tags' }, rarityTag(p.rarity as Rarity), h('span', { class: 'jr-kind' }, w ? familyLabel(w.family) : `${getHero(sk?.hero ?? '')?.name ?? ''} skin`)))),
    );
    if (p.tokenPrice !== null && p.unlockText && !p.owned) {
      // Blocked (e.g. a boss signature weapon): no token bar and never "Affordable" (F-11).
      card.append(h('div', { class: 'jr-row' }, h('span', null, 'Catalog price'), h('b', { class: 'num' }, h('span', { class: 'coin sm' }), ` ${p.tokenPrice} once unlocked`)),
        h('div', { class: 'jr-row dim' }, h('span', null, status), p.chestChance !== null ? h('span', null, `${pct(p.chestChance)} per Victory Chest now`) : null));
    } else if (p.tokenPrice !== null) {
      card.append(h('div', { class: 'jr-row' }, h('span', null, 'Catalog price'), h('b', { class: 'num' }, h('span', { class: 'coin sm' }), p.owned ? ' Owned' : p.purchasable ? ' Affordable' : ` ${Math.min(p.tokensHave, p.tokenPrice)} / ${p.tokenPrice}`)),
        bar(p.owned ? p.tokenPrice : p.tokensHave, p.tokenPrice, 'Token progress'),
        h('div', { class: 'jr-row dim' }, h('span', null, status), p.chestChance !== null ? h('span', null, `${pct(p.chestChance)} per Victory Chest now`) : null));
    } else {
      card.append(h('div', { class: 'jr-row dim' }, h('span', null, status)));
    }
    // Actions first so they stay reachable on short screens.
    const lo = s.loadout;
    const actions = h('div', { class: 'jr-actions' });
    if (p.owned) {
      const equipped = lo.weapon === p.itemId || lo.skin === p.itemId;
      if (!equipped) actions.append(button('Equip', 'sm', () => {
        const r = w ? equip(store.save, { weapon: p.itemId }) : equip(store.save, { hero: sk!.hero, skin: p.itemId });
        if (r.ok) { store.set(r.save); toast(`${p.name} equipped`); render(); }
      }));
    } else if (p.purchasable) {
      actions.append(button(`Buy for ${p.tokenPrice}`, 'gold sm', () => {
        const r = buy(store.save, p.itemId);
        if (r.ok) {
          const at = card.getBoundingClientRect();
          store.set(setPursuit(r.save, null)); sfx('claim'); buzz([14, 22, 30]);
          rewardBurst({ x: at.left + at.width / 2, y: at.top + at.height * 0.3 }, { rarity: p.rarity as Rarity });
          toast(`${p.name} added to your collection`); render();
        }
      }));
    }
    if (w && !p.owned) actions.append(button('Try weapon', 'sm', () => app.push('combat', { practice: w.id }), 'swords'));
    actions.append(button(picking ? 'Close list' : 'Change goal', 'plum sm', () => { picking = !picking; render(); }));
    card.append(actions);
    card.append(h('ul', { class: 'jr-routes', 'aria-label': 'Where to get it' }, ...p.routes.map((r) => h('li', null, r))));
    if (p.blocked === 'not_in_pool') card.append(h('p', { class: 'jr-note' }, 'Joins the catalog and chests after its boss is defeated.'));
    card.append(h('p', { class: 'jr-note dim' }, 'Your goal never changes chest odds or prices.'));

    // Equip preview
    const preview = h('div', { class: 'jr-preview' });
    if (w) {
      const cur = getWeapon(lo.weapon)!;
      preview.append(
        h('div', { class: 'jr-cmp' },
          h('div', null, h('small', null, 'Equipped'), h('b', null, cur.name), h('span', { class: 'num' }, `ATK ${Math.round(weaponAttack(s, cur.id))}`), h('em', null, FAMILY_SHORT[cur.family])),
          h('div', { class: 'jr-cmp-arrow', 'aria-hidden': 'true' }, '›'),
          h('div', null, h('small', null, 'Goal'), h('b', null, w.name), h('span', { class: 'num' }, `ATK ${w.baseAttack}`), h('em', null, FAMILY_SHORT[w.family]))),
        h('p', { class: 'jr-desc' }, w.description));
    } else if (sk) {
      const hero = sk.hero;
      const rig = buildRig({ hero, skin: sk.id, weapon: hero === lo.hero ? lo.weapon : s.heroLoadouts[hero]?.weapon ?? lo.weapon, family: getWeapon(lo.weapon)?.family, pose: 'battle', height: 150, breathe: !store.reduced });
      preview.append(h('div', { class: 'jr-rig' }, rig), h('p', { class: 'jr-desc' }, 'Appearance only. It never changes stats.'));
    }
    card.append(preview);

    out.push(card);

    if (picking) {
      const cands = pursuitCandidates(s);
      const list = h('section', { class: 'jr-pick', 'aria-label': 'Choose a goal' });
      if (!cands.length) list.append(h('p', { class: 'jr-note' }, 'You own everything in the regions you have discovered.'));
      for (const id of cands) {
        const r = itemRarity(id) ?? 'common';
        const b = h('button', { class: `jr-pick-item r-${r}` + (id === p.itemId ? ' on' : ''), type: 'button', 'aria-pressed': String(id === p.itemId) },
          itemArt(id, 40), h('span', null, h('b', null, itemName(id)), h('small', null, getWeapon(id) ? familyLabel(getWeapon(id)!.family) : 'Skin')));
        b.addEventListener('click', () => { store.set(setPursuit(store.save, id)); sfx('tap'); buzz(6); picking = false; render(); body.scrollTop = 0; });
        list.append(b);
      }
      out.push(list);
    }
    return out;
  };

  // ------------------------------------------------------------ Three pursuit tiers (shared panel)
  const tiersPanel = (): HTMLElement => {
    const t = pursuitTiers(store.save);
    const row = (label: string, g: Goal) => {
      const [n, of] = g.progress;
      const act = g.action;
      return h('div', { class: 'jt-row' },
        h('i', { class: uiArt(TIER_ICON[label] ?? 'star_on', 'jt-art'), 'aria-hidden': 'true' }),
        h('div', { class: 'jt-txt' }, h('small', null, g.tier ?? label), h('b', null, g.title), h('span', null, g.detail),
          g.reward ? h('span', { class: 'jt-reward' }, h('i', { 'aria-hidden': 'true' }, '\u2192 '), g.reward) : null),
        h('div', { class: 'jt-prog' }, bar(n, of, `${g.title} progress`), h('span', { class: 'num' }, `${n} / ${of}${g.unit ? ` ${g.unit}` : ''}`)),
        act ? button(act.label, 'sm' + (act.label === 'Claim' ? '' : ' plum'), () => {
          if (act.route === 'journal') { const nt = act.params?.tab as Tab | undefined; if (nt && isTab(nt) && nt !== tab) { tab = nt; picking = false; render(); body.scrollTop = 0; } }
          else app.reset(act.route, act.params);
        }) : null);
    };
    return h('section', { class: 'panel thin jr-tiers', 'aria-label': 'Goals' },
      row('Next', t.short), row('This chapter', t.chapter), row('Collection', t.long));
  };

  // ------------------------------------------------------------ Crests
  const crestsView = (): HTMLElement[] => {
    const s = store.save;
    const owned = s.crests ?? [];
    const out: HTMLElement[] = [h('div', { class: 'jr-sec' }, h('h2', null, 'Boss crests'),
      h('p', null, 'Master a Boss Challenge to earn its crest. Pick one to show on your profile. Crests are decoration only.'))];
    for (const c of CHALLENGE_LIST) {
      const crest = c.masteryReward.kind === 'crest' ? c.masteryReward.id : `crest_${c.id.replace(/^chal_/, '')}`;
      const have = owned.includes(crest);
      const shown = s.profileCrest === crest;
      const rec = challengeRecord(s, c.id);
      const unlocked = challengeUnlocked(s, c.id);
      const how = !unlocked ? challengeLockText(c.id) : `Master ${c.title}: ${c.masteryGoal.text}`;
      const row = h('article', { class: 'panel thin jr-crest' + (have ? ' have' : ' locked') },
        crestArt(crest, 64, !have),
        h('div', { class: 'jr-crest-txt' },
          h('b', null, crestName(crest)),
          h('p', null, have ? 'Earned' : how),
          rec.cleared && !have ? h('small', null, 'Challenge cleared. Mastery goal still open.') : null));
      if (have) {
        row.append(shown
          ? button('Shown', 'sm state', () => undefined, 'check')
          : button('Show', 'sm', () => { store.set({ ...store.save, profileCrest: crest }); sfx('crest'); buzz(10); render(); }));
      }
      out.push(row);
    }
    if (s.profileCrest) out.push(button('Hide profile crest', 'plum sm wide', () => { const n = { ...store.save }; delete n.profileCrest; store.set(n); render(); }));
    return out;
  };

  // ------------------------------------------------------------ Contracts
  const contractRow = (v: ContractView): HTMLElement => {
    const s = store.save;
    const shown = Math.max(v.progress, v.def.mode === 'single' ? v.runBest : 0);
    const row = h('article', { class: `panel thin jr-contract st-${v.status}` },
      h('div', { class: 'jr-c-top' },
        v.status === 'claimed' ? h('span', { class: 'jt-ico sm', 'aria-hidden': 'true' }, svg(ICONS.check, 'ico')) : h('i', { class: uiArt(v.status === 'locked' ? 'lock' : 'contract', 'jt-art sm'), 'aria-hidden': 'true' }),
        h('b', null, v.def.title),
        h('span', { class: 'jr-mode' + (v.def.mode === 'single' ? ' single' : '') }, v.def.mode === 'single' ? 'One fight' : 'Across missions')),
      h('p', null, v.def.text),
      h('div', { class: 'jr-row' }, bar(v.status === 'claimed' ? v.target : shown, v.target, `${v.def.title} progress`), h('span', { class: 'num' }, `${Math.min(shown, v.target)} / ${v.target}`)),
    );
    const reward = h('span', { class: 'jr-reward' }, rewardIcon(contractIcon(s, v.def.reward), 32), rewardLabel(s, v.def.reward));
    const foot = h('div', { class: 'jr-c-foot' }, reward);
    if (v.status === 'complete') {
      const claimBtn: HTMLButtonElement = button('Claim', 'sm', () => {
        const at = claimBtn.getBoundingClientRect();
        const origin = { x: at.left + at.width / 2, y: at.top + at.height / 2 };
        const tokensBefore = store.save.tokens;
        const r = claimContract(store.save, v.def.id);
        if (!r.ok) return;
        store.set(r.save);
        celebrateXp(r.xp, 1400);
        sfx('claim'); buzz([14, 22, 26]);
        squash(claimBtn);
        confetti(origin, { count: 26 }); rewardBurst(origin, { rarity: 'gold', count: 14 });
        gainTokens(origin, tokensBefore, store.save.tokens);
        const g = r.granted!;
        toast(g.kind === 'tokens' ? `+${g.amount} tokens` : g.kind === 'chest' ? 'Victory Chest added' : `${itemName(g.id)} unlocked`);
        justClaimed.add(v.def.id);
        window.setTimeout(() => render(), store.reduced ? 0 : 220);
      });
      foot.append(claimBtn);
    } else if (v.status === 'claimed') {
      const c = justClaimed.has(v.def.id) ? checkBadge('jr-check') : svg(ICONS.check, 'ico'); foot.append(h('span', { class: 'jr-claimed' }, c, 'Claimed'));
    } else if (v.status === 'locked') {
      foot.append(h('span', { class: 'jr-claimed dim' }, 'Discover this chapter'));
    }
    row.append(foot);
    return row;
  };

  const contractsView = (): HTMLElement[] => {
    const s = store.save;
    const ch = currentContractChapter(s);
    const meta = CHAPTERS[ch - 1];
    const out: HTMLElement[] = [
      h('div', { class: 'jr-sec' }, h('h2', null, `Chapter ${ch} · ${meta.region}`), h('p', null, 'Three tasks for this chapter. They never expire or reset.')),
      ...contractsForChapter(s, ch).map(contractRow),
    ];
    const earlier = claimableContracts(s).filter((v) => v.def.chapter !== ch);
    if (earlier.length) out.push(h('div', { class: 'jr-sec' }, h('h2', null, 'Ready from earlier chapters')), ...earlier.map(contractRow));
    if (s.chests.length) out.push(button(`Open chest • ${s.chests.length}`, 'gold wide', () => app.push('victory', { chestOnly: true })));
    return out;
  };

  // ------------------------------------------------------------ Trials
  const trialsView = (): HTMLElement[] => {
    const s = store.save;
    const out: HTMLElement[] = [h('div', { class: 'jr-sec' }, h('h2', null, 'Weapon mastery trials'), h('p', null, 'Short set challenges. Clear one once for its badge and mastery reward. Replays and Try weapon give no rewards.'))];
    for (const t of TRIALS) {
      const w = getWeapon(t.weaponId)!;
      const unlocked = trialUnlocked(s, t.id);
      const done = trialCompleted(s, t.id);
      const mi = masteryInfo(s, w.id);
      const row = h('article', { class: 'panel thin jr-trial' + (done ? ' done' : '') + (unlocked ? '' : ' locked') },
        h('div', { class: `jr-trial-art r-${w.rarity}` }, itemArt(w.id, 56, { locked: !unlocked })),
        h('div', { class: 'jr-trial-txt' },
          h('div', { class: 'jr-c-top' }, h('b', null, t.title), done ? h('span', { class: 'jr-badge' }, svg(ICONS.star, 'ico'), t.badge) : null),
          h('small', null, `${w.name} · ${familyLabel(w.family)}${unlocked ? ` · Mastery ${mi.level}` : ''}`),
          h('p', null, t.goal),
          h('p', { class: 'jr-reward' }, done ? 'Reward claimed' : `Reward: +${t.reward.mastery} mastery, +${t.reward.tokens} tokens, ${t.badge} badge`)));
      const act = h('div', { class: 'jr-trial-act' });
      if (unlocked) act.append(button(done ? 'Replay' : 'Start', done ? 'plum sm' : 'sm', () => app.push('combat', { trial: t.id })));
      else act.append(h('span', { class: 'jr-claimed dim' }, `Find ${w.name}`));
      row.append(act);
      out.push(row);
    }
    return out;
  };

  const render = (animate = false) => {
    renderHead();
    renderTabs();
    const extra = tabList().find((t) => t.id === tab)?.extra;
    body.replaceChildren(...(extra ? extra.view({ rerender: () => render() }) : tab === 'pursuit' ? pursuitView() : tab === 'contracts' ? contractsView() : tab === 'crests' ? crestsView() : tab === 'guide' ? [guideStack()] : trialsView()));
    justClaimed.clear();
    if (animate && !store.reduced) {
      // Entering a tab: cards rise in 40 ms apart and progress bars fill with a glint (a checklist that fills itself in).
      stagger(body, { cap: 6 });
      body.querySelectorAll<HTMLElement>('.jr-bar > i, .tier-bar > i').forEach((f, i) => { const w = parseFloat(f.style.width) || 0; if (w > 0) fillBar(f, 0, w, 600, 220 + i * 50); });
    }
  };

  return {
    el,
    tab: 'journal',
    onParams: (p) => {
      const nt = p.tab as Tab | undefined;
      if (nt && isTab(nt) && nt !== tab) { scrollMemo[tab] = body.scrollTop; leaveExtra(); tab = nt; picking = false; shownSave = null; }
    },
    onHide: () => leaveExtra(),
    onShow: () => {
      playMusic('home');
      const key = `${app.stack.length > 1}`;
      if (shownSave !== store.save || shownKey !== key || !body.firstChild) { shownSave = store.save; shownKey = key; render(true); }
    },
  };
});

const CREST_NAMES: Record<string, string> = { crest_bell: 'Bell crest', crest_briar: 'Briar crest', crest_anchor: 'Anchor crest' };
export function crestName(id: string): string { return CREST_NAMES[id] ?? id.replace(/^crest_/, '').replace(/^./, (c) => c.toUpperCase()) + ' crest'; }
