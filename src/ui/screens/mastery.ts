/**
 * Mastery screen (route `mastery`, pushed from Home's Rewards hub, the Armory detail and the Victory card).
 * Per-weapon rank crest and XP, a 10-rank track with reward nodes (claimed / ready / locked), the next reward,
 * every owned weapon ordered by mastery, and a light Hero Mastery strip. Params: { weapon?: weaponId }.
 */
import { h } from '../dom';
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
  const body = h('div', { class: 'mp-body scroll-y' });
  el.append(head, body);
  let shown: unknown = null;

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
    const claim: HTMLButtonElement | null = ready ? button(`Claim ${ready} reward${ready > 1 ? 's' : ''}`, 'gold wide mp-claim', () => { claimWeapon(sel, claim!); render(); }) : null;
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
      const state = ready ? 'ready' : claimed ? 'claimed' : reached ? 'claimed' : 'locked';
      const node = h('span', { class: `mp-node ${state} t-${tierOf(r)}` }, h('b', { class: 'num' }, String(r)));
      const txt = h('span', { class: 'mp-rw' }, h('b', null, rankName(r)), h('small', { class: 'num' }, `${MASTERY_RANK_XP[r - 1]} XP`),
        h('span', { class: 'mp-chips' }, ...rewardChips(rw)));
      const row = h('li', { class: `mp-row ${state}`, 'aria-label': `Rank ${r} ${rankName(r)}: ${rewardText(rw)}. ${ready ? 'Ready to claim' : claimed ? 'Claimed' : 'Locked'}` }, node, txt);
      if (ready) {
        const b = h('button', { class: 'mp-claim-btn', type: 'button' }, 'Claim');
        b.addEventListener('click', () => { claimWeapon(sel, b, r); render(); });
        row.append(b);
      } else row.append(h('span', { class: 'mp-state' }, claimed ? 'Claimed' : reached ? 'Earned' : ''));
      rows.push(row);
    }
    return h('section', { class: 'panel mp-track' }, h('h3', { class: 'mp-h' }, 'Rank rewards'), h('ol', { class: 'mp-list' }, ...rows));
  };

  const weapons = (): HTMLElement => {
    const list = weaponsByMastery(store.save);
    return h('section', { class: 'panel mp-weapons' }, h('h3', { class: 'mp-h' }, 'Your weapons'),
      h('div', { class: 'mp-wlist' }, ...list.map((st) => {
        const w = getWeapon(st.weaponId)!;
        const b = h('button', { class: 'mp-w' + (st.weaponId === sel ? ' sel' : '') + (st.claimable.length ? ' ready' : ''), type: 'button', 'aria-pressed': String(st.weaponId === sel),
          'aria-label': `${w.name}, rank ${st.rank} ${st.name}${st.claimable.length ? `, ${st.claimable.length} reward ready` : ''}` },
          rankCrest(st.rank, { size: 40, progress: st.progress }),
          h('span', { class: 'mp-w-txt' }, h('b', null, w.name), h('small', null, `${st.name} · ${st.xp} XP`)),
          st.claimable.length ? h('i', { class: 'mst-dot', 'aria-hidden': 'true' }) : null);
        b.addEventListener('click', () => { sel = st.weaponId; sfx('tick'); buzz(5); render(); body.scrollTo({ top: 0 }); });
        return b;
      })));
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
          const b = h('button', { class: 'mp-claim-btn', type: 'button' }, 'Claim');
          b.addEventListener('click', () => { claimHero(hd.id, b); render(); });
          row.append(b);
        }
        return row;
      })));
  };

  const render = () => {
    shown = store.save;
    renderHead();
    const top = body.scrollTop;
    body.replaceChildren(hero(), track(), weapons(), heroes());
    body.scrollTop = top;
    el.dataset.ready = String(claimableCount(store.save));
  };

  return {
    el,
    onParams: (p) => { const id = String(p.weapon ?? ''); if (getWeapon(id) && store.save.ownedWeapons.includes(id)) { sel = id; render(); } },
    onShow: () => { playMusic('home'); if (shown !== store.save) render(); },
  };
});
