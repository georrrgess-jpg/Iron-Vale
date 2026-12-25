/**
 * Feats UI: the Feats screen (route 'feats', pushed from the Rewards hub, goals and the victory row; also the Journal's Feats tab), the feat-complete
 * toast (small, queued, never during combat or a chest reveal), the victory-screen row, and the one-time welcome for saves that
 * already earned feats. Logic in core/feats.ts; badges in ui/feat_badge.ts; styling in css/feats.css.
 *
 * Screen: summary (Feats score, tiers, three pin slots, Claim all), filter chips (All, Ready, Almost there, Recent), then the
 * groups. A row = badge + name + goal + progress bar + tier pips, and a Claim button when a tier waits (else the next reward).
 * Tapping a row opens its detail sheet: every tier with its reward and state, and Pin / Unpin.
 */
import { h, svg } from './dom';
import { register, app, openModal, closeModal, type Screen } from '../app/app';
import { registerJournalTab } from './screens/journal';
import { store } from '../app/store';
import { sfx, buzz } from '../game/audio';
import { ICONS } from './icons';
import { ribbon, button, iconBtn, tokenPill, rewardBurst, confetti } from './components';
import { closeControl, announce } from './announce';
import { climbUnlocked } from '../core/run';
import { freshUnlocks } from '../core/unlocks';
import { leagueUnlocked } from '../core/league';
import { rewardChip, flyToCounter, chipPop, rewardToast } from './itemkit';
import { celebrateXp } from './levelup';
import { badgeEl } from './feat_badge';
import {
  activeGroups, claimFeats, featViews, featSummary, featText, tierName, tierReward, TIER_LABEL, togglePin, pinnedBadges, MAX_PINS,
  recentClaims, unseenTiers, markSeen, featsFirstLook, featClaimableCount, getFeat, type FeatView, type FeatReward, type FeatClaim, type FeatNews,
} from '../core/feats';

type Filter = 'all' | 'ready' | 'almost' | 'recent';
const fmt = (n: number) => n.toLocaleString('en-US');

/** Reward chips for one tier (chest, tokens, XP). */
function rewardChips(r: FeatReward, size: 'sm' | 'md' = 'sm'): HTMLElement {
  return h('span', { class: 'ft-rw' },
    r.chest ? rewardChip({ kind: 'chest' }, { size, text: 'Chest' }) : null,
    r.tokens ? rewardChip({ kind: 'tokens', amount: r.tokens }, { size }) : null,
    r.xp ? rewardChip({ kind: 'xp', amount: r.xp }, { size, text: `${r.xp} XP` }) : null);
}

/** Tier pips: filled metal when claimed, a glowing ring when ready, an empty socket otherwise. */
function pips(v: FeatView): HTMLElement {
  const n = v.def.targets.length;
  return h('span', { class: 'ft-pips', 'aria-hidden': 'true' }, ...v.def.targets.map((_, i) =>
    h('i', { class: `ft-pip t-${tierName(n, i)}${i < v.claimed ? ' on' : i < v.reached ? ' ready' : ''}` })));
}

/** After a claim: XP tally, coins to the counter, chest note, badge pop. */
function celebrateClaim(r: FeatClaim, from: HTMLElement | null): void {
  sfx('claim'); buzz([14, 24, 28]);
  const top = r.tiers.reduce((m, t) => Math.max(m, t.name === 'gold' ? 2 : t.name === 'silver' ? 1 : 0), 0);
  if (from) {
    rewardBurst(from, { rarity: top === 2 ? 'legendary' : top === 1 ? 'epic' : 'rare', count: 12 + top * 4 });
    if (top === 2) confetti(from, { count: 22 });
    if (r.tokens > 0) void flyToCounter(from, 'tokens', r.tokens, { before: store.save.tokens - r.tokens });
  }
  if (r.xp) celebrateXp(r.xp, 900);
  if (r.chests.length) window.setTimeout(() => rewardToast({ kind: 'chest' }, { title: 'Feat reward', text: r.chests.length > 1 ? `${r.chests.length} Victory Chests` : 'Victory Chest' }), 700);
}

/** The Feats page. On its own route it brings a head with Back; as the Journal's Feats tab only `body` is used. */
function createFeats(params?: Record<string, unknown>): Screen & { body: HTMLElement } {
  let filter: Filter = (['ready', 'almost', 'recent'] as const).includes(params?.filter as never) ? params!.filter as Filter : 'all';
  const el = h('div', { class: 'feats-screen' });
  const head = h('div', { class: 'page-head ft-head' });
  const body = h('div', { class: 'ft-body scroll-y' });
  el.append(head, body);
  let pinPick: string | null = null;

  const renderHead = () => head.replaceChildren(
    h('div', { class: 'ph-slot ph-l' }, iconBtn('back', 'Back', () => app.back(), 'sm')),
    h('div', { class: 'ribbon-wrap' }, h('h1', { class: 'ribbon' }, 'Feats')),
    h('div', { class: 'ph-slot ph-r' }, tokenPill()));

  const claimOne = (id: string | null, from: HTMLElement | null) => {
    const r = claimFeats(store.save, id);
    if (!r.ok) return;
    store.set(r.save);
    celebrateClaim(r, from);
    render();
  };

  const summary = (views: FeatView[]): HTMLElement => {
    const sm = featSummary(store.save, views);
    const pins = pinnedBadges(store.save);
    const slots = Array.from({ length: MAX_PINS }, (_, i) => {
      const id = pins[i];
      const b = h('button', { class: `ft-slot${id ? ' on' : ''}`, type: 'button', 'aria-label': id ? `Pinned: ${getFeat(id)?.name}. Open` : 'Empty pin slot. Choose a badge' },
        id ? badgeEl(id, 44) : h('i', { class: 'ft-slot-plus', 'aria-hidden': 'true' }));
      b.addEventListener('click', () => { sfx('tap'); buzz(6); if (id) openDetail(id); else { pinPick = 'pick'; filter = 'all'; render(); toastPick(); } });
      return b;
    });
    const all = sm.claimable > 0 ? button(sm.claimable > 1 ? `Claim all (${sm.claimable})` : 'Claim', 'gold wide glow ft-claimall', (e) => claimOne(null, e.currentTarget as HTMLElement)) : null;
    return h('section', { class: 'panel ft-sum' },
      h('div', { class: 'ft-sum-top' },
        h('div', { class: 'ft-score' }, h('small', null, 'Feats score'), h('b', { class: 'num' }, fmt(sm.score)), h('span', { class: 'num' }, `${sm.tiersClaimed} of ${sm.tiersTotal} tiers`)),
        h('div', { class: 'ft-slots', role: 'group', 'aria-label': 'Pinned badges' }, ...slots)),
      h('div', { class: 'ft-sum-bar', role: 'progressbar', 'aria-label': 'Feats score', 'aria-valuemin': '0', 'aria-valuemax': String(sm.maxScore), 'aria-valuenow': String(sm.score) },
        h('i', { style: { transform: `scaleX(${sm.maxScore ? sm.score / sm.maxScore : 0})` } })),
      all);
  };
  const toastPick = () => rewardToast(null, { title: 'Pin a badge', text: 'Open an unlocked feat, then Pin', icon: badgeEl('feat_badges', 36, 'gold') });

  const chips = (views: FeatView[]): HTMLElement => {
    const ready = views.reduce((n, v) => n + v.claimable, 0);
    const list: Array<{ id: Filter; label: string }> = [
      { id: 'all', label: 'All' }, { id: 'ready', label: ready ? `Ready ${ready}` : 'Ready' }, { id: 'almost', label: 'Almost there' }, { id: 'recent', label: 'Recent' },
    ];
    return h('div', { class: 'ft-chips', role: 'tablist', 'aria-label': 'Filter feats' }, ...list.map((c) => {
      const b = h('button', { class: `ft-chip${filter === c.id ? ' on' : ''}${c.id === 'ready' && ready ? ' hot' : ''}`, type: 'button', role: 'tab', 'aria-selected': String(filter === c.id) }, c.label);
      b.addEventListener('click', () => { if (filter === c.id) return; filter = c.id; sfx('pageFlip'); buzz(5); render(); body.scrollTop = 0; });
      return b;
    }));
  };

  const row = (v: FeatView, extra?: string): HTMLElement => {
    const f = v.def;
    const n = f.targets.length;
    const goal = f.targets[Math.min(v.focus, n - 1)];
    const shown = Math.min(v.value, goal);
    const p = v.done ? 1 : v.claimable > 0 ? 1 : v.progress;
    const tierWord = TIER_LABEL[tierName(n, Math.min(v.focus, n - 1))];
    const main = h('button', { class: 'ft-main', type: 'button', 'aria-label': `${f.name}, ${tierWord}. ${featText(f, v.focus)}. ${fmt(shown)} of ${fmt(goal)}. Details` },
      badgeEl(f.id, 44, v.claimable > 0 ? tierName(n, v.reached - 1) : undefined, v.claimable > 0 ? 'preview' : ''),
      h('span', { class: 'ft-txt' },
        h('span', { class: 'ft-l1' }, h('b', null, f.name), pips(v)),
        h('small', null, extra ?? (v.done ? 'All tiers done' : featText(f, v.focus))),
        h('span', { class: 'ft-bar' }, h('i', { style: { transform: `scaleX(${p})` } }), h('em', { class: 'num' }, v.done ? 'Done' : `${fmt(shown)}/${fmt(goal)}`))));
    main.addEventListener('click', () => { sfx('tap'); buzz(6); openDetail(f.id); });
    let side: HTMLElement;
    if (v.claimable > 0) {
      side = button(v.claimable > 1 ? `Claim ${v.claimable}` : 'Claim', 'sm ft-claim', (e) => { chipPop(main.querySelector('.fbadge')!); claimOne(f.id, e.currentTarget as HTMLElement); });
    } else if (!v.done && v.next !== null) side = h('span', { class: 'ft-next' }, rewardChips(tierReward(f, v.next)));
    else side = h('span', { class: 'ft-done', 'aria-hidden': 'true' }, svg(ICONS.check, 'ico'));
    return h('div', { class: `ft-row${v.claimable > 0 ? ' ready' : ''}${v.done ? ' done' : ''}`, 'data-feat': f.id }, main, side);
  };

  const render = () => {
    const views = featViews(store.save);
    if (featsFirstLook(store.save) || unseenTiers(store.save, views).length) store.set(markSeen(store.save, views));
    renderHead();
    const out: HTMLElement[] = [summary(views), chips(views)];
    if (filter === 'all') {
      for (const g of activeGroups(store.save)) {
        const gv = views.filter((v) => v.def.group === g.id);
        if (!gv.length) continue;
        const done = gv.reduce((n, v) => n + v.claimed, 0), tot = gv.reduce((n, v) => n + v.def.targets.length, 0);
        // ready first inside a group, then in definition order
        const ordered = gv.slice().sort((a, b) => Number(b.claimable > 0) - Number(a.claimable > 0));
        out.push(h('section', { class: 'ft-group', 'aria-label': g.name }, h('h2', { class: 'ft-gh' }, h('span', null, g.name), h('small', { class: 'num' }, `${done}/${tot}`)), ...ordered.map((v) => row(v))));
      }
    } else if (filter === 'ready') {
      const l = views.filter((v) => v.claimable > 0);
      out.push(l.length ? h('section', { class: 'ft-group' }, ...l.map((v) => row(v))) : empty('Nothing to claim yet. Every feat pays when a tier is reached.'));
    } else if (filter === 'almost') {
      const l = views.filter((v) => v.next !== null && v.claimable === 0 && v.stepProgress >= 0.5).sort((a, b) => b.stepProgress - a.stepProgress).slice(0, 12);
      out.push(l.length ? h('section', { class: 'ft-group' }, ...l.map((v) => row(v, `${fmt(Math.max(1, v.def.targets[v.next!] - v.value))} to go: ${featText(v.def, v.next!)}`))) : empty('No feat is past halfway yet. Play a few fights and check back.'));
    } else {
      const rc = recentClaims(store.save);
      const seen = new Set<string>();
      const l = rc.filter((x) => (seen.has(x.id) ? false : (seen.add(x.id), true))).map((x) => views.find((v) => v.def.id === x.id)).filter((v): v is FeatView => !!v);
      out.push(l.length ? h('section', { class: 'ft-group' }, ...l.map((v) => row(v, `${TIER_LABEL[tierName(v.def.targets.length, Math.max(0, v.claimed - 1))]} claimed`))) : empty('Claimed feats show up here.'));
    }
    const top = body.scrollTop;
    body.replaceChildren(...out);
    body.scrollTop = top;
  };
  const empty = (t: string) => h('p', { class: 'ft-empty' }, t);

  const openDetail = (id: string) => {
    const v = featViews(store.save).find((x) => x.def.id === id);
    if (!v) return;
    const f = v.def, n = f.targets.length;
    const tiers = h('ol', { class: 'fd-tiers' }, ...f.targets.map((t, i) => {
      const name = tierName(n, i);
      const state = i < v.claimed ? 'Claimed' : i < v.reached ? 'Ready' : `${fmt(Math.min(v.value, t))}/${fmt(t)}`;
      return h('li', { class: `fd-tier t-${name}${i < v.claimed ? ' on' : i < v.reached ? ' ready' : ''}` },
        badgeEl(f.id, 34, i < v.claimed || i < v.reached ? name : null),
        h('span', { class: 'fd-t' }, h('b', null, `${TIER_LABEL[name]}: ${featText(f, i)}`), rewardChips(tierReward(f, i))),
        h('em', { class: 'fd-s num' }, state));
    }));
    const unlocked = v.claimed > 0;
    const pinned = pinnedBadges(store.save).includes(id);
    const actions: HTMLElement[] = [];
    if (v.claimable > 0) actions.push(button(v.claimable > 1 ? `Claim ${v.claimable} tiers` : 'Claim', 'gold wide glow', (e) => { const b = e.currentTarget as HTMLElement; closeModal(); claimOne(id, body.querySelector(`[data-feat="${id}"] .fbadge`) ?? b); }));
    if (unlocked) actions.push(button(pinned ? 'Unpin from profile' : 'Pin to profile', 'plum wide', () => {
      const full = !pinned && pinnedBadges(store.save).length >= MAX_PINS;
      store.set(togglePin(store.save, id)); sfx('tap'); buzz(8);
      closeModal(); render();
      rewardToast(null, { title: pinned ? 'Badge unpinned' : 'Badge pinned', text: full ? `${f.name} (replaced the oldest)` : f.name, icon: badgeEl(id, 36) });
    }));
    else actions.push(h('p', { class: 'fd-lock' }, 'Claim the first tier to unlock this badge.'));
    const big = badgeEl(f.id, 96, undefined, 'fd-badge');
    const panel = h('div', { class: 'panel fd-panel' },
      ribbon(f.name, true),
      h('div', { class: 'fd-top' }, big, h('div', { class: 'fd-meta' }, h('small', null, activeGroups(store.save).find((g) => g.id === f.group)?.name ?? ''), h('b', { class: 'num' }, fmt(v.value)), h('span', null, v.done ? 'Every tier done' : featText(f, v.next ?? n - 1)))),
      tiers, ...actions);
    openModal(panel);
    if (pinPick) pinPick = null;
  };

  render();
  return {
    el,
    body,
    onShow: () => render(),
  };
}
register('feats', (params) => createFeats(params));
registerJournalTab({ id: 'feats', label: 'Feats', order: 15, dot: () => featClaimableCount(store.save), view: () => [createFeats().body] });

// ---------------------------------------------------------------- victory row

/** Victory screen: the feat tiers this fight completed (marks them announced), with one tap to Feats. Null when none. */
export function featVictoryRow(): HTMLElement | null {
  try {
    const views = featViews(store.save);
    if (featsFirstLook(store.save)) { store.set(markSeen(store.save, views)); return null; }
    const news = unseenTiers(store.save, views);
    if (!news.length) return null;
    store.set(markSeen(store.save, views));
    const shown = news.slice(-3);
    const b = h('button', { class: 'vs-sec ft-vrow', type: 'button', 'aria-label': `Feat complete: ${news.map((x) => `${x.feat} ${TIER_LABEL[x.name]}`).join(', ')}. Open Feats` },
      h('span', { class: 'ft-vbadges' }, ...shown.map((x) => badgeEl(x.id, 36, x.name))),
      h('span', { class: 'ft-vtxt' }, h('small', null, news.length > 1 ? `${news.length} feats complete` : 'Feat complete'),
        h('b', null, news.length > 1 ? news.map((x) => x.feat).filter((x, i, a) => a.indexOf(x) === i).slice(0, 2).join(', ') + (news.length > 2 ? '...' : '') : `${news[0].feat} ${TIER_LABEL[news[0].name]}`)),
      h('span', { class: 'wn-cta' }, 'Claim'));
    b.addEventListener('click', () => { sfx('tap'); buzz(8); app.push('feats', { filter: 'ready' }); });
    return b;
  } catch { return null; }
}

// ---------------------------------------------------------------- feat-complete toast (the shared announcement queue)

/**
 * Routes where feat news waits: the fight and the reveal, and the result screens (the victory card lists the feats it
 * completed). Everything else (modals, celebrations, placement clear of buttons) is the shared queue's job (ui/announce.ts).
 */
const QUIET = new Set(['combat', 'victory', 'reveal', 'defeat', 'title']);
let dirty = true;

/**
 * A feat notice: the reward-toast look, but Home ONLY (it waits on every other screen and leaves the moment the player navigates
 * away, so it never follows them across Campaign, previews or the league), always dismissible, one at a time through the queue.
 */
function featToast(title: string, text: string, icon: HTMLElement, o: { ms: number; once?: string; intro?: boolean; onShow?: () => void }): void {
  const el = h('div', { class: `ik-toast r-rare ft-toast${o.intro ? ' ft-intro' : ''}`, role: 'status', 'aria-live': 'polite' },
    h('span', { class: 'ik-t-ic' }, icon),
    h('span', { class: 'ik-t-txt' }, h('small', null, title), h('b', null, text)));
  el.append(closeControl());
  announce(el, {
    ms: o.ms, once: o.once, only: ['home'], dismissible: true, onShow: o.onShow,
    onTap: () => { if (app.topName !== 'feats') app.push('feats', { filter: 'ready' }); },
  });
}

/** A "New mode unlocked" panel (Belfry, Proving Grounds) or a menu's opening callout still owes its one appearance: feat notices wait behind it. */
const modeAnnouncePending = (): boolean => {
  const s = store.save;
  try { return freshUnlocks(s).length > 0 || (climbUnlocked(s) && !s.flags['climb:announced']) || (leagueUnlocked(s) && !s.flags['league:announced']); } catch { return false; }
};

function toastNews(batch: FeatNews[]): void {
  if (!batch.length) return;
  const one = batch.length === 1 ? batch[0] : null;
  const last = batch[batch.length - 1];
  const icon = badgeEl(last.id, 40, last.name, 'ft-tbadge');
  featToast(one ? 'Feat complete' : `${batch.length} feats complete`,
    one ? `${one.feat} ${TIER_LABEL[one.name]}` : batch.map((x) => x.feat).filter((x, i, a) => a.indexOf(x) === i).slice(0, 2).join(', ') + (batch.length > 2 ? '...' : ''),
    icon, { ms: 3200, onShow: () => { sfx('chestShake'); buzz([8, 30, 8]); } });
}

function check(): void {
  const top = app.topName ?? '';
  if (!top || QUIET.has(top) || top === 'feats') { if (top === 'feats') dirty = false; return; }
  if (!dirty) return;
  // feat news is told on Home only, and never ahead of a pending "New mode unlocked" panel
  if (top !== 'home' || app.modalLayer || modeAnnouncePending()) return;
  dirty = false;
  try {
    const s = store.save;
    const views = featViews(s);
    if (featsFirstLook(s) && top !== 'home') { dirty = true; return; } // the one-time welcome waits for Home
    if (featsFirstLook(s)) {
      // first run of this build on this save: what is already reached is not "news"; returning players get ONE welcome
      // (shown once ever, dismissible, through the shared queue so it never lands on a modal or the Home header)
      const ready = featClaimableCount(s);
      store.set(markSeen(s, views));
      if (ready > 0 && !s.flags.featsWelcome) {
        featToast('Feats are here', `${ready} reward${ready > 1 ? 's' : ''} already earned`, badgeEl('feat_badges', 36, 'gold'),
          { ms: 4200, once: 'featsWelcome', intro: true });
      }
      return;
    }
    const news = unseenTiers(s, views);
    if (!news.length) return;
    store.set(markSeen(s, views));
    toastNews(news);
  } catch { /* feats never break a screen */ }
}

if (typeof window !== 'undefined') {
  store.subscribe(() => { dirty = true; });
  window.setInterval(check, 700);
}

export { featClaimableCount };
