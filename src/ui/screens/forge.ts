/**
 * The Forge (route `forge`, pushed from the Armory): the place where runes are socketed, compared, tempered and cast.
 *
 * Top to bottom: the anvil with the chosen rune on it and the hammer beside it; the hero's sockets with the set bonus and "Equip best";
 * what the rune does now, what the next level adds and what socketing it does to total Power; every rune in the game as a tile;
 * a docked pair of actions (socket, temper). Tempering is three hammer strikes that always work; casting makes a random rune.
 * The first visit walks through two steps: set the rune in a socket, then strike it (the first temper is free).
 * The save changes before a ceremony plays, so closing the game in the middle of one loses nothing. Rules: core/runes.ts.
 */
import { h, svg, toast } from '../dom';
import { register, app, openModal, closeModal } from '../../app/app';
import { store } from '../../app/store';
import { sfx, buzz, haptic, playMusic } from '../../game/audio';
import { img } from '../../game/assets';
import { ICONS } from '../icons';
import { button, rarityTag, compactNum } from '../components';
import { coinIcon, fmtNum, RARITY_WORD } from '../itemkit';
import { countUp, createEmitter, shakeNode } from '../juice';
import { elementIcon } from '../element_icons';
import { runeArt, runeGlyph, runeSocketArt } from '../rune_art';
import { payRunes } from '../rune_flow';
import {
  CAST_PITY, CAST_PRICE, RUNES, RUNE_ELEMENT_NAME, RUNE_MAX_LEVEL, RUNE_RARITIES, RUNE_THIRD_SOCKET_LEVEL, RUNE_WEIGHTS, TEMPER_STRIKES,
  autoSocket, bestSockets, castRune, finishForgeIntro, forgeOpen, freshRunes, getRune, loadoutPower, markRuneSeen, needsForgeIntro, ownsRune, ownedRunes,
  runeCopies, runeLevel, runePowerPct, runeSets, runeTextParts, runeValue, runesOf, socketRune, socketed, temper, temperCost, type RuneDef,
} from '../../core/runes';
import type { SaveState } from '../../core/types';

const RANK: Record<string, number> = { common: 0, rare: 1, epic: 2, legendary: 3, mythic: 4 };
const EL_RGB: Record<string, string[]> = {
  ember: ['#ffd0a8', '#ff7a3c', '#ff4a26'], frost: ['#eafcff', '#7fe0ff', '#2fb8f0'], storm: ['#fff0c8', '#ffb52e', '#ff8a1e'],
  ward: ['#e4ecff', '#8fb0ff', '#4f7dff'], neutral: ['#ffffff', '#cfe0f2', '#8fb4d6'],
};

export const elementChip = (el: RuneDef['element'], size = 16): HTMLElement => h('span', { class: `fg-el el-${el}` },
  el === 'neutral' ? runeGlyph('focus', size) : elementIcon(el, size), h('b', null, RUNE_ELEMENT_NAME[el]));

/** The rune's sentence with its number lit. */
export function runeLine(r: RuneDef, level: number): HTMLElement {
  const [a, v, b] = runeTextParts(r, level);
  return h('p', { class: 'fg-text' }, a, h('b', { class: `fg-num el-${r.element}` }, v), b);
}
const pips = (level: number): HTMLElement => h('span', { class: 'fg-pips', 'aria-hidden': 'true' }, ...Array.from({ length: RUNE_MAX_LEVEL }, (_, i) => h('i', { class: i < level ? 'on' : '' })));

register('forge', (params) => {
  const el = h('div', { class: 'forge-screen pushed' });
  const head = h('div', { class: 'page-head fg-head' });
  const stage = h('div', { class: 'fg-stage' });
  const sockets = h('div', { class: 'fg-sockets' });
  const info = h('div', { class: 'fg-info', 'aria-live': 'polite' });
  const listHead = h('div', { class: 'fg-lh' });
  const grid = h('div', { class: 'fg-grid' });
  const scroller = h('div', { class: 'fg-scroll scroll-y' }, info, listHead, grid);
  const dock = h('div', { class: 'fg-dock' });
  el.append(head, stage, sockets, scroller, dock);

  // ---------------------------------------------------------------- stage
  const set = h('div', { class: 'fg-set' });
  const runeBox = h('div', { class: 'fg-rune' });
  const hammer = h('div', { class: 'fg-hammer' }, h('img', { src: img('forge_hammer'), alt: '', draggable: 'false' }));
  const heat = h('i', { class: 'fg-heat' });
  set.append(h('img', { class: 'fg-anvil', src: img('forge_anvil'), alt: '', draggable: 'false' }), h('i', { class: 'fg-cast-light' }), runeBox, heat, hammer);
  const rays = h('i', { class: 'fg-rays' }), ring = h('i', { class: 'fg-ring' }), flash = h('i', { class: 'fg-flash' });
  const sparks = h('div', { class: 'fg-sparks' });
  const pop = h('div', { class: 'fg-pop', 'aria-live': 'assertive' });
  stage.append(
    h('div', { class: 'fg-hall', 'aria-hidden': 'true' }, h('img', { src: img('forge_hall'), alt: '', draggable: 'false' })),
    h('i', { class: 'fg-glow' }), h('div', { class: 'fg-motes', 'aria-hidden': 'true' }, ...Array.from({ length: 7 }, () => h('i'))),
    rays, set, ring, sparks, flash, pop);
  const emitter = createEmitter(sparks, { max: 90, low: () => false });

  const s0 = (): SaveState => store.save;
  let sel = '';
  let pinned: number | null = null;
  let busy = false;

  const pickFirst = (): string => {
    const s = s0(), f = freshRunes(s);
    if (f.length) return f[f.length - 1];
    return socketed(s).find((x): x is string => !!x) ?? ownedRunes(s)[0]?.id ?? RUNES[0].id;
  };
  /** Where Equip puts the rune: the socket the player tapped, else the first empty one, else the weakest. */
  const target = (): number => {
    const cur = socketed(s0());
    if (pinned !== null && pinned < cur.length) return pinned;
    const e = cur.indexOf(null);
    if (e >= 0) return e;
    let low = 0;
    cur.forEach((id, i) => { if (runePowerPct(getRune(id)!, runeLevel(s0(), id!)) < runePowerPct(getRune(cur[low])!, runeLevel(s0(), cur[low]!))) low = i; });
    return low;
  };
  const preview = (id: string): Array<string | null> => { const s = s0(); return socketed(socketRune(s, target(), id)); };
  const step = (): 0 | 1 | 2 => !needsForgeIntro(s0()) ? 0 : socketed(s0()).some(Boolean) ? 2 : 1;

  // ---------------------------------------------------------------- parts
  const renderHead = () => head.replaceChildren(
    h('div', { class: 'ph-slot ph-l' }, h('button', { class: 'icon-btn sm', type: 'button', 'aria-label': 'Back', onclick: () => { sfx('back'); app.back(); } }, svg(ICONS.back, 'ico'))),
    h('div', { class: 'ribbon-wrap' }, h('h1', { class: 'ribbon' }, 'The Forge')),
    h('div', { class: 'ph-slot ph-r' }, h('span', { class: 'token-pill', 'data-fly': 'tokens', 'aria-label': `${s0().tokens} tokens` }, h('span', { class: 'coin' }), h('b', { class: 'num' }, compactNum(s0().tokens)))));

  const renderStage = () => {
    const r = getRune(sel);
    const have = !!r && ownsRune(s0(), sel);
    stage.className = `fg-stage r-${r?.rarity ?? 'common'} el-${r?.element ?? 'neutral'}${have ? '' : ' ghost'}`;
    runeBox.replaceChildren(...(r ? [runeArt(r.id, r.rarity, 104)] : []));
  };

  const renderSockets = () => {
    const s = s0(), cur = socketed(s), sets = runeSets(cur), pow = loadoutPower(s);
    const better = bestSockets(s).some((id, i) => id !== cur[i]);
    const tgt = target();
    const cells = Array.from({ length: 3 }, (_, i) => {
      if (i >= cur.length) return h('button', { class: 'fg-sock lock', type: 'button', 'aria-label': `Third socket opens at Warden level ${RUNE_THIRD_SOCKET_LEVEL}`, onclick: () => { sfx('invalid'); toast(`Third socket: Warden level ${RUNE_THIRD_SOCKET_LEVEL}`); } },
        runeSocketArt(50, true), h('small', null, `Lv ${RUNE_THIRD_SOCKET_LEVEL}`));
      const id = cur[i], r = getRune(id);
      const on = pinned === i || (pinned === null && !cur.includes(sel) && ownsRune(s, sel) && i === tgt) || (!!id && id === sel);
      return h('button', { class: `fg-sock${on ? ' on' : ''}${r ? '' : ' empty'}`, type: 'button', 'aria-pressed': String(on),
        'aria-label': r ? `Socket ${i + 1}: ${r.name}, level ${runeLevel(s, r.id)}` : `Socket ${i + 1}: empty`,
        onclick: () => { if (busy) return; sfx('tap'); buzz(6); pinned = pinned === i && id !== sel ? null : i; if (id) select(id, true); else renderAll(); } },
      r ? runeArt(r.id, r.rarity, 50) : runeSocketArt(50), h('small', null, r ? `Lv ${runeLevel(s, r.id)}` : 'Empty'));
    });
    sockets.replaceChildren(h('div', { class: 'fg-socks' }, ...cells),
      h('div', { class: 'fg-side' },
        h('span', { class: 'fg-pow', 'aria-label': `Total Power ${fmtNum(pow.total)}` }, h('small', null, 'Power'), h('b', { class: 'num' }, fmtNum(pow.total)), pow.runes ? h('em', { class: 'num' }, `+${fmtNum(pow.runes)}`) : null),
        better && !step() ? button('Equip best', 'plum sm fg-best', () => { if (busy) return; const from = loadoutPower(s0()).total; store.set(autoSocket(s0())); sfx('equip'); buzz(18); pinned = null; renderAll(); landSockets(from); })
          : h('span', { class: 'fg-setline' }, sets.length ? sets.map((x) => x.text).join(' ') : cur.some(Boolean) ? 'Two runes of one element make a set.' : 'Runes work in missions and the Belfry.')));
  };

  const landSockets = (from: number) => {
    const n = sockets.querySelector('.fg-pow b') as HTMLElement | null, to = loadoutPower(s0()).total;
    if (n && from !== to) countUp(n, from, to, 520, { format: (v) => fmtNum(v), sound: false });
    if (store.reduced) return;
    sockets.querySelectorAll('.fg-sock .rn').forEach((x, i) => x.animate([{ transform: 'translateY(-16px) scale(1.35)', opacity: 0 }, { transform: 'translateY(2px) scale(.94)', opacity: 1, offset: 0.6 }, { transform: 'none' }], { duration: 300, delay: i * 70, easing: 'cubic-bezier(.3,0,.3,1)', fill: 'backwards' }));
  };

  const renderInfo = () => {
    const s = s0(), r = getRune(sel);
    if (!r) { info.replaceChildren(); return; }
    const have = ownsRune(s, r.id), lv = runeLevel(s, r.id) || 1, cur = socketed(s), inSock = cur.includes(r.id);
    const c = temperCost(s, r.id);
    info.className = `fg-info r-${r.rarity} el-${r.element}`;
    const kids: Array<HTMLElement | null> = [
      h('div', { class: 'fg-ih' }, h('h2', { class: 'display' }, r.name), have ? pips(lv) : null),
      h('div', { class: 'fg-it' }, rarityTag(r.rarity), elementChip(r.element), have ? h('span', { class: 'fg-lv' }, `Level ${lv}`) : h('span', { class: 'fg-lv' }, 'Not found yet')),
      runeLine(r, lv),
    ];
    if (!have) kids.push(h('p', { class: 'fg-sub' }, r.rarity === 'mythic' ? 'Very rare. Bosses, Epic chests, Vaults, and casting.' : 'Found in chests, on bosses, in the league, in the Belfry, and by casting.'));
    else {
      const rows: HTMLElement[] = [];
      if (!c.maxed) rows.push(h('span', { class: 'fg-row' }, h('small', null, `Level ${lv + 1}`), h('b', { class: 'num' }, runeValue(r, lv), h('i', { 'aria-hidden': 'true' }, '▸'), h('em', null, runeValue(r, lv + 1)))));
      if (!inSock) {
        const next = preview(r.id), a = loadoutPower(s).total, b = loadoutPower(s, { runes: next }).total, out = getRune(cur[target()]);
        rows.push(h('span', { class: 'fg-row' }, h('small', null, out ? `Replaces ${out.name}` : 'Power'), h('b', { class: 'num' }, ...(a === b ? ['Same Power'] : [fmtNum(a), h('i', { 'aria-hidden': 'true' }, '▸'), h('em', { class: b > a ? 'up' : 'down' }, fmtNum(b))]))));
      }
      if (rows.length) kids.push(h('div', { class: 'fg-rows' }, ...rows));
    }
    info.replaceChildren(...kids.filter((k): k is HTMLElement => !!k));
  };

  const renderList = () => {
    const s = s0(), owned = ownedRunes(s).length, cur = socketed(s), fresh = freshRunes(s);
    listHead.replaceChildren(h('b', null, 'Runes'), h('span', { class: 'num' }, `${owned} of ${RUNES.length}`),
      h('button', { class: 'fg-castbtn', type: 'button', 'aria-label': `Cast a new rune for ${CAST_PRICE} tokens`, onclick: () => { if (!busy) castSheet(); } }, h('span', null, 'Cast'), coinIcon(18), h('b', { class: 'num' }, String(CAST_PRICE))));
    const order = RUNES.slice().sort((a, b) => Number(ownsRune(s, b.id)) - Number(ownsRune(s, a.id)) || RANK[b.rarity] - RANK[a.rarity] || a.element.localeCompare(b.element));
    grid.replaceChildren(...order.map((r) => {
      const have = ownsRune(s, r.id), copies = runeCopies(s, r.id), isNew = fresh.includes(r.id), on = cur.includes(r.id);
      return h('button', { class: `fg-tile r-${r.rarity}${r.id === sel ? ' sel' : ''}${have ? '' : ' none'}${on ? ' in' : ''}`, type: 'button', 'aria-pressed': String(r.id === sel), 'data-rune': r.id,
        'aria-label': have ? `${r.name}, ${r.rarity} ${RUNE_ELEMENT_NAME[r.element]} rune, level ${runeLevel(s, r.id)}${on ? ', socketed' : ''}${copies ? `, ${copies} spare` : ''}${isNew ? ', new' : ''}` : `${r.name}, not found yet`,
        onclick: () => { if (busy) return; if (r.id === sel && have && !on) { equip(); return; } sfx('tap'); buzz(6); select(r.id); } },
      runeArt(r.id, r.rarity, 52),
      h('small', { class: isNew ? 'new' : '' }, isNew ? 'New' : have ? `Lv ${runeLevel(s, r.id)}` : RARITY_WORD[r.rarity], copies && !isNew ? h('em', null, `+${copies}`) : null));
    }));
  };

  const renderDock = () => {
    const s = s0(), r = getRune(sel), st = step();
    if (!r || !ownsRune(s, sel)) {
      const short = CAST_PRICE - s.tokens;
      const b = button(h('span', { class: 'fg-price' }, h('span', null, 'Cast a rune'), coinIcon(20), h('b', { class: 'num' }, String(CAST_PRICE))), 'gold', () => castSheet());
      dock.replaceChildren(b);
      if (short > 0) b.classList.replace('gold', 'plum');
      return;
    }
    const inSock = socketed(s).includes(sel), c = temperCost(s, sel);
    const eq = button(inSock ? 'Remove' : 'Equip', inSock || st === 2 || loadoutPower(s, { runes: preview(sel) }).total < loadoutPower(s).total ? 'plum' : 'glow', () => (inSock ? remove() : equip()));
    const label = c.maxed ? 'Max level' : h('span', { class: 'fg-price' }, h('span', null, 'Temper'), c.tokens === 0 ? h('b', null, 'Free') : h('span', { class: 'fg-cost' }, coinIcon(20), h('b', { class: 'num' }, String(c.tokens))));
    const tp = button(label, c.maxed ? 'state' : c.affordable ? `gold${c.tokens === 0 ? ' glow' : ''}` : 'plum', () => doTemper());
    if (!c.maxed && !c.affordable) tp.classList.add('short');
    tp.setAttribute('aria-label', c.maxed ? `${r.name} is at the highest level` : `Temper ${r.name} to level ${c.level + 1}: ${c.tokens ? `${c.tokens} tokens` : 'free'}`);
    if (st) { eq.classList.toggle('fg-guide', st === 1); tp.classList.toggle('fg-guide', st === 2); if (st === 1) tp.classList.replace('gold', 'plum'); }
    const pays = !c.maxed && (c.copies > 0 || c.free)
      ? h('div', { class: 'fg-strikes', 'aria-label': c.free ? 'The first temper is free' : `${c.copies} of ${TEMPER_STRIKES} strikes paid by spare copies` },
        ...(c.free ? [h('b', null, 'First temper is free')] : [...Array.from({ length: TEMPER_STRIKES }, (_, i) => h('i', { class: i < c.copies ? 'on' : '' })), h('b', null, c.copies === 1 ? 'A spare copy pays 1 strike' : `Spare copies pay ${c.copies} strikes`)]))
      : null;
    dock.replaceChildren(...(st ? [h('div', { class: `fg-coach s${st}` }, h('small', null, `Step ${st} of 2`), h('b', null, st === 1 ? 'Set the rune in a socket' : 'Now strike it. The first one is free'))] : pays ? [pays] : []), eq, tp);
  };

  const renderAll = () => { renderHead(); renderStage(); renderSockets(); renderInfo(); renderList(); renderDock(); };

  // ---------------------------------------------------------------- actions
  const select = (id: string, keepPin = false) => {
    const was = sel;
    sel = id;
    if (!keepPin && socketed(s0()).includes(id)) pinned = null;
    if (freshRunes(s0()).includes(id)) { store.set(markRuneSeen(s0(), id)); }
    renderAll();
    if (was !== id && !store.reduced) runeBox.animate([{ transform: 'translate(-50%,-34px) scale(1.12)', opacity: 0 }, { transform: 'translate(-50%,3px) scale(.98)', opacity: 1, offset: 0.62 }, { transform: 'translate(-50%,0)' }], { duration: 280, easing: 'cubic-bezier(.4,0,.3,1)' });
  };
  const equip = () => {
    if (busy) return;
    const s = s0(), from = loadoutPower(s).total, next = socketRune(s, target(), sel);
    if (next === s) return;
    store.set(next); sfx('runeSocket', { rarity: getRune(sel)?.rarity }); haptic('socket'); pinned = null;
    renderAll(); landSockets(from);
  };
  const remove = () => {
    if (busy) return;
    const at = socketed(s0()).indexOf(sel), from = loadoutPower(s0()).total;
    if (at < 0) return;
    store.set(socketRune(s0(), at, null)); sfx('back'); buzz(8); pinned = null;
    renderAll(); landSockets(from);
  };

  const doTemper = () => {
    if (busy) return;
    const s = s0(), c = temperCost(s, sel);
    if (c.maxed) return;
    if (!c.affordable) { sfx('invalid'); toast(`${c.tokens - s.tokens} more tokens needed`); shakeNode(dock, 4, 220); return; }
    const guided = step() === 2;
    const r = temper(s, sel);
    if (!r.ok) return;
    store.set(guided ? finishForgeIntro(r.save) : r.save);
    const def = getRune(sel)!;
    void ceremony(3, () => {
      renderAll();
      pop.replaceChildren(h('small', null, r.to >= RUNE_MAX_LEVEL ? 'Highest level' : 'Tempered'), h('b', { class: 'display' }, `Level ${r.to}`),
        h('span', { class: 'num' }, runeValue(def, r.from), h('i', { 'aria-hidden': 'true' }, '▸'), h('em', null, runeValue(def, r.to))));
    }).then(() => { if (guided) toast('Your runes now work in every mission'); });
  };

  const castSheet = () => {
    const s = s0(), dry = runesOf(s).dry ?? 0, short = CAST_PRICE - s.tokens;
    const sum = RUNE_RARITIES.reduce((a, r) => a + RUNE_WEIGHTS[r], 0);
    const go = button(h('span', { class: 'fg-price' }, h('span', null, 'Cast'), coinIcon(20), h('b', { class: 'num' }, String(CAST_PRICE))), short > 0 ? 'plum' : 'gold glow', () => {
      if (short > 0) { sfx('invalid'); shakeNode(box, 4, 220); return; }
      closeModal(); doCast();
    });
    const box = h('div', { class: 'panel fg-castbox' }, h('h2', { class: 'display' }, 'Cast a rune'),
      h('p', null, 'A random rune. One you already own becomes a spare copy, and each copy pays a hammer strike.'),
      h('ul', { class: 'fg-odds' }, ...RUNE_RARITIES.slice().reverse().map((r) => h('li', { class: `r-${r}` }, runeArt('focus', r, 30), h('span', null, RARITY_WORD[r]), h('b', { class: 'num' }, `${(RUNE_WEIGHTS[r] / sum * 100).toFixed(RUNE_WEIGHTS[r] < 5 ? 1 : 0)}%`)))),
      h('p', { class: 'fg-sub' }, dry >= CAST_PITY - 1 ? 'This cast is Epic or better.' : `Epic or better within ${CAST_PITY - dry} casts.`),
      go, short > 0 ? h('p', { class: 'fg-sub warn' }, `You need ${short} more tokens.`) : null);
    openModal(box);
  };
  const doCast = () => {
    const r = castRune(s0());
    if (!r.gain) return;
    store.set(r.save);
    const g = r.gain, def = getRune(g.id)!;
    renderHead();
    stage.classList.add('molten');
    void ceremony(1, () => {
      sel = g.id; stage.classList.remove('molten');
      if (freshRunes(s0()).includes(g.id)) store.set(markRuneSeen(s0(), g.id));
      renderAll();
      pop.replaceChildren(h('small', null, g.isNew ? 'New rune' : 'Spare copy'), h('b', { class: 'display' }, def.name), h('span', null, RARITY_WORD[def.rarity]));
    });
  };

  // ---------------------------------------------------------------- the hammer ceremony
  let skip: (() => void) | null = null;
  el.addEventListener('pointerdown', () => { if (busy) skip?.(); });
  const ceremony = async (strikes: 1 | 3, land: () => void): Promise<void> => {
    busy = true; el.classList.add('fg-busy');
    let fast = false;
    const live = new Set<Animation>();
    let wake: (() => void) | null = null;
    skip = () => { if (fast) return; fast = true; live.forEach((a) => a.finish()); wake?.(); };
    const pause = (ms: number) => fast ? Promise.resolve() : new Promise<void>((r) => { const t = window.setTimeout(r, ms); wake = () => { clearTimeout(t); r(); }; });
    const play = (n: Element, f: Keyframe[], o: KeyframeAnimationOptions): Promise<unknown> => {
      const a = n.animate(f, { fill: 'both', ...o }); live.add(a);
      if (fast) a.finish();
      return a.finished.catch(() => undefined).then(() => { live.delete(a); });
    };
    const calm = store.reduced;
    const base = new DOMMatrixReadOnly(getComputedStyle(set).transform).a || 1, near = `translateY(16px) scale(${base * 1.08})`;
    const box = stage.getBoundingClientRect(), rb = runeBox.getBoundingClientRect();
    const X = rb.left - box.left + rb.width / 2, Y = rb.top - box.top + rb.height / 2;
    const colors = EL_RGB[getRune(sel)?.element ?? 'neutral'];
    if (!calm) {
      void play(set, [{ transform: `scale(${base})` }, { transform: near }], { duration: 320, easing: 'ease-out' });
      const REST = 'translate(26px, 16px) rotate(12deg)', UP = (k: number) => `translate(${2 - k * 2}px, ${-54 - k * 4}px) rotate(${6 + k * 11}deg)`, HIT = 'translate(-6px, -80px) rotate(-86deg)';
      let from = REST;
      for (let i = 0; i < strikes; i++) {
        const big = i === strikes - 1, k = strikes === 1 ? 2 : i;
        if (!fast) sfx('whoosh');
        await play(hammer, [{ transform: from }, { transform: UP(k) }], { duration: big ? 380 : 230, easing: 'cubic-bezier(.3,.1,.3,1)' });
        if (big) await pause(90);
        await play(hammer, [{ transform: UP(k) }, { transform: HIT }], { duration: 95, easing: 'cubic-bezier(.7,0,1,.6)' });
        if (!fast || big) {
          sfx(big ? 'forgeDone' : 'forgeHammer', { n: i }); haptic(big ? 'forged' : 'hammer');
          shakeNode(stage, 4 + k * 3, 240 + k * 60);
          emitter.emit({ x: X, y: Y + 26, n: big ? 38 : 16 + i * 6, kind: 'spark', angle: [-172, -8], dist: [50, 120 + k * 45], g: 70, size: [3, 7 + k], life: [360, 760], colors: ['#fff3df', '#ffb068', '#ff7a32'] });
          emitter.emit({ x: X, y: Y + 22, n: 6 + k * 3, kind: 'shard', angle: [-160, -20], dist: [40, 100 + k * 30], g: 90, size: [5, 9], life: [420, 800], colors });
        }
        void play(heat, [{ opacity: 1 }, { opacity: big ? 0 : 0.3 + i * 0.22 }], { duration: 420, easing: 'ease-out' });
        void play(runeBox, [{ transform: 'translate(-50%,0) scale(1.16,.8)' }, { transform: 'translate(-50%,0) scale(1)' }], { duration: 200, easing: 'cubic-bezier(.2,.9,.3,1.4)' });
        void play(ring, [{ opacity: 0.9, transform: 'translate(-50%,-50%) scale(.25)' }, { opacity: 0, transform: `translate(-50%,-50%) scale(${1 + k * 0.5})` }], { duration: 380 + k * 80, easing: 'cubic-bezier(.1,.7,.3,1)' });
        if (!big) { from = 'translate(0, -82px) rotate(-60deg)'; await play(hammer, [{ transform: HIT }, { transform: from }], { duration: 130, easing: 'ease-out' }); await pause(50); }
      }
      void play(hammer, [{ transform: HIT }, { transform: REST }], { duration: 460, easing: 'cubic-bezier(.3,0,.2,1)' });
      void play(flash, [{ opacity: 0.95 }, { opacity: 0 }], { duration: 420, easing: 'ease-out' });
    }
    land();
    const r = getRune(sel);
    sfx('rarityBurst', { rarity: r?.rarity ?? 'common' }); sfx('levelUp'); buzz([20, 40, 30]);
    el.classList.add('fg-won');
    if (!calm) {
      emitter.emit({ x: X, y: Y, n: 24, kind: 'star', angle: [-180, 180], dist: [80, 190], g: 26, size: [7, 14], life: [800, 1300], colors: EL_RGB[r?.element ?? 'neutral'] });
      void play(runeBox, [{ transform: 'translate(-50%,0) scale(.7)' }, { transform: 'translate(-50%,-10px) scale(1.34)', offset: 0.45 }, { transform: 'translate(-50%,-4px) scale(1.14)' }], { duration: 520, easing: 'cubic-bezier(.2,.8,.3,1)' });
      void play(rays, [{ opacity: 0, transform: 'translate(-50%,-50%) scale(.5) rotate(0)' }, { opacity: 0.9, transform: 'translate(-50%,-50%) scale(1.05) rotate(18deg)', offset: 0.3 }, { opacity: 0.8, transform: 'translate(-50%,-50%) scale(1.1) rotate(60deg)' }], { duration: 1500, easing: 'ease-out' });
      void play(pop, [{ opacity: 0, transform: 'translateX(-50%) scale(1.5)' }, { opacity: 1, transform: 'translateX(-50%) scale(.96)', offset: 0.7 }, { opacity: 1, transform: 'translateX(-50%) scale(1)' }], { duration: 300, easing: 'cubic-bezier(.3,0,.3,1)' });
      fast = false;
    }
    await pause(calm ? 1100 : 1250);
    skip = null;
    el.classList.remove('fg-won');
    if (!calm) {
      const out = (n: Element, f: Keyframe[]) => n.animate(f, { duration: 220, easing: 'ease-in' }).finished.catch(() => undefined);
      await Promise.all([out(pop, [{ opacity: 1 }, { opacity: 0, transform: 'translateX(-50%) translateY(-14px)' }]), out(rays, [{ opacity: 0.8 }, { opacity: 0 }]), out(set, [{ transform: near }, { transform: `scale(${base})` }])]);
      for (const n of [set, hammer, runeBox, rays, pop, heat, ring, flash]) n.getAnimations().forEach((a) => a.cancel());
    }
    busy = false; el.classList.remove('fg-busy'); pop.replaceChildren();
    renderSockets(); renderDock();
  };

  return {
    el,
    onBack: () => { if (busy) { skip?.(); return true; } return false; },
    onShow: () => {
      playMusic('home');
      payRunes(false);
      if (!forgeOpen(s0())) { app.back(); return; }
      const want = String(params?.rune ?? '');
      if (typeof params?.slot === 'number' && pinned === null) { pinned = params.slot; const id = socketed(s0())[pinned]; if (id) sel = id; }
      if (want && getRune(want)) sel = want;
      select(sel || pickFirst(), true);
    },
  };
});
