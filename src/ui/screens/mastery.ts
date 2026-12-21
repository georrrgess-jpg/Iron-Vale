/**
 * Mastery screen (route `mastery`, pushed from Home's Rewards hub, the Armory detail and the Victory card).
 *  - Weapon picker: Armory-style cards in one row, most-mastered first, a dot where a reward waits.
 *  - The forge: the selected weapon's emblem (it grows blades, crown, wings and a halo as it ranks up), rank, title, XP bar with
 *    "about N wins" to go, and the NEXT REWARD always in view. Claim all when anything is ready.
 *  - Tier path: the 10 ranks grouped by aura tier (Iron, Bronze, Steel, Ember, Aurora: the league's ladder); each rank shows its emblem,
 *    XP threshold and reward, claim on ready ranks.
 *  - Where Mastery XP comes from (every source and its value), then Hero mastery.
 * Params: { weapon?: weaponId }.
 */
import { h, svg } from '../dom';
import { ICONS } from '../icons';
import { enterList, popIn, motion } from '../motion';
import { register, app } from '../../app/app';
import { store } from '../../app/store';
import { sfx, buzz, playMusic } from '../../game/audio';
import { button, iconBtn, itemArt, tokenPill } from '../components';
import { HEROES, getWeapon, getHero } from '../../core/content/items';
import {
  claimedMask, heroMasteryStatus, heroRewardForRank, masteryStatus, nextReward, rankName, rewardForRank, rewardText, weaponsByMastery, claimableCount,
  masteryTiers, masteryXpGuide, winsToNextRank, winsToRank, TYPICAL_WIN_XP, titleRank, nextTitleRank,
} from '../../core/mastery';
import { MASTERY_RANK_XP, MASTERY_OPENING_GUARD, MASTERY_OPENING_UNITS, HERO_RANK_WINS } from '../../core/balance';
import { applyAura, claimHero, claimWeapon, heroCrest, rankCrest, rewardChips, tierOf, TIER_NAME, type Tier } from '../mastery';
import { heroThumb } from './heroes';

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const GUIDE_ICON: Record<string, keyof typeof ICONS> = { win: 'swords', boss: 'skull', strikes: 'bolt', guards: 'shield', lines: 'star', daily: 'hourglass' };
const TIER_PERK: Record<Tier, string> = {
  iron: 'Where every weapon starts.',
  bronze: 'A bronze glow on the weapon.',
  steel: `A glacier-steel aura. Rank 6 adds +${MASTERY_OPENING_GUARD} guard on your first turn and a title.`,
  ember: `An ember aura. Rank 8 adds +${MASTERY_OPENING_UNITS} Attack on your first turn and an Epic+ Chest.`,
  aurora: 'The crimson and cyan Aurora aura, the Legend title and the biggest payout.',
};

/**
 * The weapon title line. A title is named after the rank that granted it (rank 6 "Master", 9 "Paragon", 10 "Legend"), so at rank 7
 * the line says which rank earned it and when the next one comes, instead of a title that seems not to match the rank (critic G7).
 */
function titleLine(rank: number, title: string | null): HTMLElement {
  const nt = nextTitleRank(rank);
  if (!title) return h('em', { class: 'mp-title' }, nt ? `Rank ${nt} earns a weapon title` : '');
  const from = titleRank(rank);
  return h('em', { class: 'mp-title on' }, h('span', null, `Title: ${title}`),
    h('small', null, from === rank ? `earned at this rank${nt ? ` · next at rank ${nt}` : ''}` : `earned at rank ${from}${nt ? ` · next at rank ${nt}` : ''}`));
}

register('mastery', (params) => {
  let sel = getWeapon(String(params?.weapon ?? '')) && store.save.ownedWeapons.includes(String(params?.weapon)) ? String(params!.weapon) : store.save.loadout.weapon;
  const el = h('div', { class: 'mastery-screen' });
  const head = h('div', { class: 'mp-head page-head' });
  const picker = h('div', { class: 'mp-pick scroll-x', role: 'list', 'aria-label': 'Your weapons' });
  const body = h('div', { class: 'mp-body scroll-y' });
  el.append(head, picker, body);
  let shown: unknown = null;
  let entered = false;
  /** ranks just claimed: their rows stamp in once after the re-render */
  let stamped: number[] = [];
  let guideOpen = false;

  const renderHead = () => head.replaceChildren(
    h('div', { class: 'ph-slot ph-l' }, iconBtn('back', 'Back', () => app.back(), 'sm')),
    h('div', { class: 'ribbon-wrap' }, h('h1', { class: 'ribbon' }, 'Mastery')),
    h('div', { class: 'ph-slot ph-r' }, tokenPill()));

  // ------------------------------------------------------------ the forge (selected weapon)
  const forge = (): HTMLElement => {
    const s = store.save;
    const st = masteryStatus(s, sel);
    const w = getWeapon(sel)!;
    const nxt = nextReward(st);
    const crest = rankCrest(st.rank, { size: 128, progress: st.progress, glow: true });
    const ready = st.claimable.length;
    const claim: HTMLButtonElement | null = ready ? button(ready > 1 ? `Claim all (${ready})` : 'Claim reward', 'gold wide mp-claim', () => { const r = claimWeapon(sel, claim!); if (r.ok) { stamped = r.ranks; render(); } }) : null;
    const wins = winsToNextRank(st);
    const tier = tierOf(st.rank);
    const pct = Math.round(st.progress * 100);
    const card = h('section', { class: `mp-forge t-${tier}` },
      h('div', { class: 'mp-forge-bg', 'aria-hidden': 'true' }, h('i', { class: 'mp-rays' }), h('i', { class: 'mp-embers' })),
      h('div', { class: 'mp-forge-top' },
        h('div', { class: 'mp-crest-wrap' }, crest, h('span', { class: `mp-art r-${w.rarity}` }, itemArt(sel, 40))),
        h('div', { class: 'mp-forge-txt' },
          h('small', { class: 'mp-kicker' }, h('i', { class: 'mst-swatch', 'aria-hidden': 'true' }), `${TIER_NAME[tier]} tier · Rank ${st.rank} of 10`),
          h('h2', { class: 'display', style: `--nch:${Math.max(6, st.name.length)}` }, st.name),
          h('b', { class: 'mp-wname' }, w.name),
          titleLine(st.rank, st.title))),
      h('div', { class: 'mp-xprow' },
        h('span', { class: 'num mp-xp' }, st.maxed ? h('b', null, 'Max rank') : h('b', null, `${st.xp - st.floor}`), st.maxed ? ` · ${st.xp} XP` : ` / ${st.next! - st.floor} XP`),
        h('span', { class: 'mp-wins' }, st.maxed ? 'Every rank earned' : `about ${plural(wins!, 'win')} to ${rankName(st.rank + 1)}`)),
      h('div', { class: 'mst-bar big', role: 'progressbar', 'aria-label': `${w.name} mastery`, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(pct) },
        h('i', { style: { width: `${st.progress * 100}%` } })),
      nxt ? h('div', { class: `mp-next t-${tierOf(nxt.rank)}` },
        rankCrest(nxt.rank, { size: 46, progress: st.progress }),
        h('div', { class: 'mp-next-t' }, h('small', null, 'Next reward'), h('b', null, `Rank ${nxt.rank} · ${rankName(nxt.rank)}`), h('span', { class: 'mp-chips' }, ...rewardChips(nxt.reward))))
        : h('div', { class: 'mp-next done' }, svg(ICONS.check, 'ico mp-next-ck'), h('div', { class: 'mp-next-t' }, h('small', null, 'Legend'), h('b', null, 'Every rank reward earned'))),
      st.perks.guard || st.perks.units ? h('p', { class: 'mp-perk' }, svg(ICONS.shield, 'ico'), h('span', null, `Active: ${[st.perks.guard ? `+${st.perks.guard} guard` : '', st.perks.units ? `+${st.perks.units} Attack` : ''].filter(Boolean).join(' and ')} on the first turn of each campaign fight.`)) : null,
      claim);
    applyAura(card, sel);
    return card;
  };

  // ------------------------------------------------------------ the tier path
  const track = (): HTMLElement => {
    const s = store.save;
    const st = masteryStatus(s, sel);
    const mask = claimedMask(s, sel);
    const groups = masteryTiers().map((t) => {
      const reached = st.rank >= t.from;
      const rows: HTMLElement[] = [];
      for (let r = Math.max(2, t.from); r <= t.to; r++) {
        const rw = rewardForRank(r)!;
        const got = st.rank >= r;
        const claimed = Math.floor(mask / 2 ** (r - 1)) % 2 === 1;
        const ready = got && !claimed && !!(rw.tokens || rw.chest);
        const isNext = !got && r === st.rank + 1;
        const state = ready ? 'ready' : got ? 'claimed' : isNext ? 'next' : 'locked';
        const node = h('span', { class: 'mp-node' }, rankCrest(r, { size: 46, progress: got ? 1 : isNext ? st.progress : 0 }));
        const req = isNext ? `${st.xp - st.floor} / ${MASTERY_RANK_XP[r - 1] - st.floor} XP` : got ? `${MASTERY_RANK_XP[r - 1]} XP` : `${MASTERY_RANK_XP[r - 1]} XP · about ${plural(winsToRank(st.xp, r), 'win')}`;
        const txt = h('span', { class: 'mp-rw' }, h('b', null, rankName(r)),
          h('small', { class: 'num' }, req),
          isNext ? h('span', { class: 'mp-rbar' }, h('i', { style: `--f:${st.progress}` })) : null,
          h('span', { class: 'mp-chips' }, ...rewardChips(rw)));
        const row = h('li', { class: `mp-row ${state}` + (stamped.includes(r) ? ' stamp' : ''), 'data-rank': String(r),
          'aria-label': `Rank ${r} ${rankName(r)}: ${rewardText(rw)}. ${ready ? 'Ready to claim' : claimed ? 'Claimed' : got ? 'Earned' : isNext ? 'Next rank' : 'Locked'}` }, node, txt);
        if (ready) {
          const b = h('button', { class: 'mp-claim-btn', type: 'button', 'aria-label': `Claim rank ${r} reward` }, 'Claim');
          b.addEventListener('click', () => { const res = claimWeapon(sel, b, r); if (res.ok) { stamped = res.ranks.length ? res.ranks : [r]; render(); } });
          row.append(b);
        } else row.append(h('span', { class: 'mp-state' }, got ? svg(ICONS.check, 'ico') : isNext ? 'Next' : svg(ICONS.lock, 'ico')));
        rows.push(row);
      }
      const span = t.from === t.to ? `Rank ${t.from}` : `Ranks ${t.from}-${t.to}`;
      return h('li', { class: `mp-tier t-${t.tier}` + (reached ? ' on' : '') + (st.rank >= t.from && st.rank <= t.to ? ' here' : '') },
        h('div', { class: 'mp-tier-h' }, h('i', { class: 'mst-swatch', 'aria-hidden': 'true' }),
          h('span', null, h('b', null, `${TIER_NAME[t.tier]} tier`), h('small', null, `${span} · ${TIER_PERK[t.tier]}`)),
          reached ? null : svg(ICONS.lock, 'ico mp-tier-lk')),
        rows.length ? h('ol', { class: 'mp-list' }, ...rows) : null);
    });
    // ten rank slots; the tier bar fills slot by slot (a rank reached fills its slot)
    const pos = st.maxed ? 10 : st.rank + st.progress * 0.999;
    return h('section', { class: 'mp-panel mp-track' },
      h('div', { class: 'mp-h-row2' }, h('h3', { class: 'mp-h' }, 'Rank path'), h('span', { class: 'mp-h-side num' }, `${st.rank} / 10`)),
      h('div', { class: 'mp-tierbar', 'aria-hidden': 'true' }, ...masteryTiers().map((t) => h('i', { class: `t-${t.tier}`, style: `flex:${t.to - t.from + 1};--f:${Math.max(0, Math.min(1, (pos - (t.from - 1)) / (t.to - t.from + 1))).toFixed(3)}` }))),
      h('ol', { class: 'mp-tiers' }, ...groups));
  };

  // ------------------------------------------------------------ where XP comes from
  const guide = (): HTMLElement => {
    const rows = masteryXpGuide();
    const list = h('ul', { class: 'mp-guide-list', hidden: !guideOpen }, ...rows.map((r) => h('li', null,
      h('span', { class: 'mp-g-ico' }, svg(ICONS[GUIDE_ICON[r.id] ?? 'star'], 'ico')),
      h('span', { class: 'mp-g-t' }, h('b', null, r.label), h('small', null, r.text)),
      h('b', { class: 'mp-g-xp num' }, r.xp))),
      h('li', { class: 'mp-g-note' }, h('small', null, `Only the equipped weapon earns Mastery XP. A typical win pays about ${Math.round(TYPICAL_WIN_XP)} XP.`)));
    const toggle = h('button', { class: 'mp-guide-t' + (guideOpen ? ' open' : ''), type: 'button', 'aria-expanded': String(guideOpen) },
      h('span', null, h('b', { class: 'display' }, 'How to earn Mastery XP'), h('small', null, 'Win with this weapon equipped. Bonuses stack.')),
      svg(ICONS.back, 'ico mp-chev'));
    toggle.addEventListener('click', () => {
      sfx('tap'); buzz(6); guideOpen = !guideOpen;
      list.hidden = !guideOpen; toggle.classList.toggle('open', guideOpen); toggle.setAttribute('aria-expanded', String(guideOpen));
    });
    return h('section', { class: 'mp-panel mp-guide' }, toggle, list);
  };

  /** Weapon picker: Armory cards in one row, most-mastered first; a dot marks rewards to claim. */
  const renderPicker = () => {
    const list = weaponsByMastery(store.save);
    picker.replaceChildren(...list.map((st) => {
      const w = getWeapon(st.weaponId)!;
      const b = h('button', { class: `mp-card r-${w.rarity}` + (st.weaponId === sel ? ' sel' : '') + (st.claimable.length ? ' ready' : ''), type: 'button', role: 'listitem', 'aria-pressed': String(st.weaponId === sel),
        'data-w': st.weaponId, 'aria-label': `${w.name}, rank ${st.rank} ${st.name}${st.claimable.length ? `, ${st.claimable.length} reward${st.claimable.length > 1 ? 's' : ''} ready` : ''}` },
        h('span', { class: 'mp-card-art' }, itemArt(st.weaponId, 40)),
        h('span', { class: 'mp-card-t' }, h('b', null, w.name),
          h('span', { class: 'mp-card-rk' }, rankCrest(st.rank, { size: 22, progress: st.progress }), h('small', null, st.name))),
        st.claimable.length ? h('i', { class: 'ar-dot claim', 'aria-hidden': 'true' }) : null);
      b.addEventListener('click', () => {
        if (sel === st.weaponId) return;
        sel = st.weaponId; sfx('tick'); buzz(5);
        picker.querySelector('.mp-card.sel')?.classList.remove('sel'); b.classList.add('sel');
        render(); body.scrollTo({ top: 0 });
        motion(body, [{ opacity: 0.4, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 220 });
      });
      return b;
    }));
    requestAnimationFrame(() => { const c = picker.querySelector<HTMLElement>('.sel'); if (c) picker.scrollLeft = c.offsetLeft - (picker.clientWidth - c.offsetWidth) / 2; });
  };

  // ------------------------------------------------------------ hero mastery
  const heroes = (): HTMLElement => {
    const s = store.save;
    return h('section', { class: 'mp-panel mp-heroes' },
      h('div', { class: 'mp-h-row2' }, h('h3', { class: 'mp-h' }, 'Hero mastery'), h('span', { class: 'mp-h-side' }, '5 ranks')),
      h('p', { class: 'mp-sub' }, `Every win with a hero counts. Ranks at ${HERO_RANK_WINS.slice(1).join(', ')} wins.`),
      h('div', { class: 'mp-hlist' }, ...HEROES.filter((x) => s.unlockedHeroes.includes(x.id)).map((hd) => {
        const hs = heroMasteryStatus(s, hd.id);
        const nextWins = hs.next === null ? null : hs.next - hs.wins;
        const rw = hs.rank < HERO_RANK_WINS.length ? heroRewardForRank(hs.rank + 1) : null;
        const skin = s.heroLoadouts[hd.id]?.skin ?? (hd.id === s.loadout.hero ? s.loadout.skin : '');
        const row = h('div', { class: 'mp-h-row' + (hs.claimable.length ? ' ready' : '') },
          h('span', { class: 'mp-h-art' }, heroThumb(hd.id, skin, 44), h('span', { class: 'mp-h-crest' }, heroCrest(hs.rank, { size: 26, progress: hs.progress }))),
          h('span', { class: 'mp-h-txt' }, h('b', null, `${getHero(hd.id)?.name} · ${hs.name}`),
            h('span', { class: 'mst-bar slim' }, h('i', { style: { width: `${hs.progress * 100}%` } })),
            h('small', null, hs.maxed ? `${hs.wins} wins · Max rank` : `${hs.wins} wins · ${plural(nextWins!, 'win')} to rank ${hs.rank + 1}${rw ? ` (${rewardText(rw)})` : ''}`)));
        if (hs.claimable.length) {
          const b = h('button', { class: 'mp-claim-btn', type: 'button', 'aria-label': `Claim ${hd.name} rank reward` }, 'Claim');
          b.addEventListener('click', () => { claimHero(hd.id, b); render(); });
          row.append(b);
        } else {
          row.append(h('button', { class: 'mp-open icon-btn sm', type: 'button', 'aria-label': `Open ${hd.name} in Heroes`, onclick: () => { sfx('tap'); buzz(6); app.push('heroes', { pushed: true, hero: hd.id }); } }, svg(ICONS.back, 'ico chev')));
        }
        return row;
      })));
  };

  const render = () => {
    shown = store.save;
    renderHead();
    renderPicker();
    const top = body.scrollTop;
    body.replaceChildren(forge(), track(), guide(), heroes());
    body.scrollTop = top;
    el.dataset.ready = String(claimableCount(store.save));
    if (!entered) { entered = true; enterList(picker, { cap: 5, step: 35 }); enterList(body, { cap: 3, step: 60, from: 80 }); }
    // claimed ranks stamp in, the emblem springs
    if (stamped.length) {
      for (const r of stamped) popIn(body.querySelector(`.mp-row[data-rank="${r}"] .mp-node`), 0.6);
      popIn(body.querySelector('.mp-forge .mp-crest-wrap .mst-crest'), 0.9);
      stamped = [];
    }
  };

  return {
    el,
    onParams: (p) => { const id = String(p.weapon ?? ''); if (getWeapon(id) && store.save.ownedWeapons.includes(id)) { sel = id; render(); } },
    onShow: () => { playMusic('home'); if (shown !== store.save) render(); },
  };
});
