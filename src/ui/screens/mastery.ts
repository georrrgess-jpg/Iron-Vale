/**
 * Mastery screen (route `mastery`, pushed from Home's Rewards hub, the Armory detail and the Victory card).
 * A weapon picker of Armory-style rarity cards at the top, the selected weapon's rank crest and XP, a 10-rank ladder on a
 * rail that fills (claimed / ready / next / locked, with Claim on each ready rank and Claim all), and a Hero Mastery strip
 * that opens the Heroes screen. Claims celebrate with the shared rank moment. Params: { weapon?: weaponId }.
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
} from '../../core/mastery';
import { MASTERY_RANK_XP, MASTERY_MAX_RANK, HERO_RANK_WINS } from '../../core/balance';
import { applyAura, claimHero, claimWeapon, rankCrest, rewardChips, tierOf } from '../mastery';
import { img } from '../../game/assets';
import { bodyThumb } from './preview';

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

  const renderHead = () => head.replaceChildren(
    h('div', { class: 'ph-slot ph-l' }, iconBtn('back', 'Back', () => app.back(), 'sm')),
    h('div', { class: 'ribbon-wrap' }, h('h1', { class: 'ribbon' }, 'Mastery')),
    h('div', { class: 'ph-slot ph-r' }, tokenPill()));

  const hero = (): HTMLElement => {
    const s = store.save;
    const st = masteryStatus(s, sel);
    const w = getWeapon(sel)!;
    const nxt = nextReward(st);
    const crest = rankCrest(st.rank, { size: 112, progress: st.progress, glow: true });
    const ready = st.claimable.length;
    const claim: HTMLButtonElement | null = ready ? button(ready > 1 ? `Claim all ${ready} rewards` : 'Claim reward', 'gold wide mp-claim', () => { const r = claimWeapon(sel, claim!); if (r.ok) { stamped = r.ranks; render(); } }) : null;
    const xpLine = st.maxed ? `${st.xp} XP · Max rank` : `${st.xp - st.floor} / ${st.next! - st.floor} XP to ${rankName(st.rank + 1)}`;
    const card = h('section', { class: `panel mp-hero t-${tierOf(st.rank)}` },
      h('div', { class: 'mp-hero-top' },
        h('div', { class: 'mp-crest-wrap' }, crest, h('span', { class: `mp-art r-${w.rarity}` }, itemArt(sel, 52))),
        h('div', { class: 'mp-hero-txt' },
          h('small', null, w.name),
          h('h2', { class: 'display' }, st.name),
          h('em', null, st.title ?? 'Rank 6 earns a weapon title'),
          h('span', { class: 'num mp-xp' }, xpLine))),
      h('div', { class: 'mst-bar', role: 'progressbar', 'aria-label': `${w.name} mastery`, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(st.progress * 100)) }, h('i', { style: { width: `${st.progress * 100}%` } })),
      nxt ? h('div', { class: 'mp-next' }, h('small', null, `Next: rank ${nxt.rank} ${rankName(nxt.rank)}`), h('span', { class: 'mp-chips' }, ...rewardChips(nxt.reward))) : h('div', { class: 'mp-next' }, h('small', null, 'Every rank reward earned')),
      st.perks.guard || st.perks.units ? h('p', { class: 'mp-perk' }, `Active perks: ${st.perks.guard ? `+${st.perks.guard} guard ` : ''}${st.perks.units ? `+${st.perks.units} Attack ` : ''}on the first turn of each campaign fight.`) : null,
      claim);
    applyAura(card, sel);
    return card;
  };

  const track = (): HTMLElement => {
    const s = store.save;
    const st = masteryStatus(s, sel);
    const mask = claimedMask(s, sel);
    const rows: HTMLElement[] = [];
    for (let r = 2; r <= MASTERY_MAX_RANK; r++) {
      const rw = rewardForRank(r)!;
      const reached = st.rank >= r;
      const claimed = Math.floor(mask / 2 ** (r - 1)) % 2 === 1;
      const ready = reached && !claimed && !!(rw.tokens || rw.chest);
      const isNext = !reached && r === st.rank + 1;
      const state = ready ? 'ready' : reached ? 'claimed' : isNext ? 'next locked' : 'locked';
      const node = h('span', { class: `mp-node ${ready ? 'ready' : reached ? 'claimed' : 'locked'} t-${tierOf(r)}` }, reached && !ready ? svg(ICONS.check, 'ico') : h('b', { class: 'num' }, String(r)));
      const txt = h('span', { class: 'mp-rw' }, h('b', null, `${r} · ${rankName(r)}`),
        h('small', { class: 'num' }, isNext ? `${st.xp - st.floor} / ${MASTERY_RANK_XP[r - 1] - st.floor} XP` : `${MASTERY_RANK_XP[r - 1]} XP`),
        isNext ? h('span', { class: 'mp-rbar' }, h('i', { style: `--f:${st.progress}` })) : null,
        h('span', { class: 'mp-chips' }, ...rewardChips(rw)));
      const row = h('li', { class: `mp-row ${state}` + (stamped.includes(r) ? ' stamp' : ''), 'data-rank': String(r),
        'aria-label': `Rank ${r} ${rankName(r)}: ${rewardText(rw)}. ${ready ? 'Ready to claim' : claimed ? 'Claimed' : reached ? 'Earned' : isNext ? 'Next rank' : 'Locked'}` }, node, txt);
      if (ready) {
        const b = h('button', { class: 'mp-claim-btn', type: 'button', 'aria-label': `Claim rank ${r} reward` }, 'Claim');
        b.addEventListener('click', () => { const res = claimWeapon(sel, b, r); if (res.ok) { stamped = res.ranks.length ? res.ranks : [r]; render(); } });
        row.append(b);
      } else row.append(h('span', { class: 'mp-state' }, claimed ? 'Claimed' : reached ? 'Earned' : isNext ? 'Next' : ''));
      rows.push(row);
    }
    // the rail fills to the current rank and part-way into the next
    const fill = st.maxed ? 1 : Math.max(0, Math.min(1, ((st.rank - 2) + st.progress) / (MASTERY_MAX_RANK - 2)));
    return h('section', { class: 'panel mp-track' }, h('h3', { class: 'mp-h' }, 'Rank rewards'), h('ol', { class: 'mp-list mp-ladder', style: `--f:${fill}` }, ...rows));
  };

  /** Weapon picker: Armory rarity cards in one row, most-mastered first; a gold dot marks rewards to claim. */
  const renderPicker = () => {
    const list = weaponsByMastery(store.save);
    picker.replaceChildren(...list.map((st) => {
      const w = getWeapon(st.weaponId)!;
      const b = h('button', { class: `mp-card ar-card r-${w.rarity}` + (st.weaponId === sel ? ' sel' : '') + (st.claimable.length ? ' ready' : ''), type: 'button', role: 'listitem', 'aria-pressed': String(st.weaponId === sel),
        'data-w': st.weaponId, 'aria-label': `${w.name}, rank ${st.rank} ${st.name}${st.claimable.length ? `, ${st.claimable.length} reward${st.claimable.length > 1 ? 's' : ''} ready` : ''}` },
        h('i', { class: `ar-gem g-${w.rarity}`, 'aria-hidden': 'true' }),
        h('span', { class: 'ar-art' }, itemArt(st.weaponId, 44)),
        h('b', { class: 'ar-name display' }, w.name),
        h('span', { class: 'mp-card-rk' }, rankCrest(st.rank, { size: 22, progress: st.progress }), h('small', null, st.name)),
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

  const heroes = (): HTMLElement => {
    const s = store.save;
    return h('section', { class: 'panel mp-heroes' }, h('h3', { class: 'mp-h' }, 'Hero mastery'),
      h('p', { class: 'mp-sub' }, 'Every win with a hero raises their rank.'),
      h('div', { class: 'mp-hlist' }, ...HEROES.filter((x) => s.unlockedHeroes.includes(x.id)).map((hd) => {
        const hs = heroMasteryStatus(s, hd.id);
        const nextWins = hs.next === null ? null : hs.next - hs.wins;
        const rw = hs.rank < HERO_RANK_WINS.length ? heroRewardForRank(hs.rank + 1) : null;
        const row = h('div', { class: 'mp-h-row' + (hs.claimable.length ? ' ready' : '') },
          h('span', { class: 'mp-h-art hm-avatar' }, h('img', { src: img(bodyThumb(hd.id, s.heroLoadouts[hd.id]?.skin ?? (hd.id === s.loadout.hero ? s.loadout.skin : ''))), alt: '' })),
          h('span', { class: 'mp-h-txt' }, h('b', null, `${getHero(hd.id)?.name} · ${hs.name}`),
            h('span', { class: 'mst-bar slim' }, h('i', { style: { width: `${hs.progress * 100}%` } })),
            h('small', null, hs.maxed ? `${hs.wins} wins · Max rank` : `${hs.wins} wins · ${nextWins} to rank ${hs.rank + 1}${rw ? ` (${rewardText(rw)})` : ''}`)));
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
    body.replaceChildren(hero(), track(), heroes());
    body.scrollTop = top;
    el.dataset.ready = String(claimableCount(store.save));
    if (!entered) { entered = true; enterList(picker, { cap: 5, step: 35 }); enterList(body, { cap: 3, step: 60, from: 80 }); }
    // claimed ranks stamp in, the crest springs
    if (stamped.length) {
      for (const r of stamped) popIn(body.querySelector(`.mp-row[data-rank="${r}"] .mp-node`), 0.6);
      popIn(body.querySelector('.mp-hero .mst-crest'), 0.9);
      stamped = [];
    }
  };

  return {
    el,
    onParams: (p) => { const id = String(p.weapon ?? ''); if (getWeapon(id) && store.save.ownedWeapons.includes(id)) { sel = id; render(); } },
    onShow: () => { playMusic('home'); if (shown !== store.save) render(); },
  };
});
