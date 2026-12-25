/**
 * Battle HUD plates: two persistent, ornate gauges (hero left, foe right). Built once and updated in place, so
 * damage can drain a pale "ghost" chunk, numbers count, heals pulse and the armor plate can shatter. Presentation
 * only: it renders what the combat screen hands it and never touches combat state. Compositor properties only
 * (transform / opacity) for everything that moves.
 */
import { h, svg, anim } from './dom';
import { ICONS } from './icons';
import { elementSvg, ELEMENT_NAME, type ElementKey } from './element_icons';

export interface PlateStatus { id: string; label: string; turns: number; text: string }
export interface PlateData {
  hero: { name: string; art: string; hp: number; maxHp: number; guard: number; incoming: number };
  foe: { name: string; art: string; tint?: string; hp: number; maxHp: number; boss: boolean; elite: boolean; thresholds: number[]; phase: number; phases: number; armor: number; maxArmor: number; armorBroken: boolean; /** element this foe is weak to */ weak?: ElementKey | null };
  statuses: PlateStatus[];
}

const CROWN = `<svg viewBox="0 0 24 16" xmlns="http://www.w3.org/2000/svg"><path d="M2 14 1 4l6 5 5-7 5 7 6-5-1 10z" fill="#f5d58c" stroke="#3a2412" stroke-width="1.6" stroke-linejoin="round"/><circle cx="12" cy="2.6" r="1.7" fill="#ff8f7e" stroke="#3a2412" stroke-width="1"/></svg>`;
const STATUS_ICON: Record<string, keyof typeof ICONS> = { burn: 'bolt', weaken: 'thorn', seal: 'lock', gale: 'star', pounce: 'swords', mountain: 'shield' };
const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

/** Count a number text node toward a new value in a few steps (no layout reads; one timer chain per target). */
class Counter {
  private t = 0;
  v: number;
  constructor(private node: Node, init: number, private fmt: (n: number) => string = String) { this.v = init; node.textContent = fmt(init); }
  to(next: number, instant: boolean): void {
    window.clearTimeout(this.t);
    if (instant || next === this.v) { this.v = next; this.node.textContent = this.fmt(next); return; }
    const from = this.v, steps = Math.min(10, Math.max(3, Math.abs(next - from)));
    let i = 0;
    const tick = () => {
      i++;
      this.v = i >= steps ? next : Math.round(from + ((next - from) * i) / steps);
      this.node.textContent = this.fmt(this.v);
      if (i < steps) this.t = window.setTimeout(tick, 36);
    };
    this.t = window.setTimeout(tick, 36);
  }
}

class Gauge {
  readonly root: HTMLElement;
  private fill = h('i', { class: 'fill' });
  private ghost = h('i', { class: 'ghost' });
  private gov = h('i', { class: 'gov' });
  /** The name sits on its own line above the bar (B5), so it is readable at 11 px and never wraps inside the gauge. */
  readonly nm = h('span', { class: 'pname nm', 'aria-hidden': 'true' });
  private cur = h('span');
  private mx = h('small', { class: 'mx' });
  private num = h('span', { class: 'num' }, this.cur, this.mx);
  private notches = h('span', { class: 'nts', 'aria-hidden': 'true' });
  private sheen = h('u', { class: 'sheen' });
  private counter: Counter;
  private frac = -1;
  private notchKey = '';
  constructor(side: 'hero' | 'enemy', private reduced: () => boolean) {
    const trough = h('span', { class: 'trough', 'aria-hidden': 'true' }, this.ghost, this.fill, side === 'hero' ? this.gov : null, this.sheen, this.notches);
    this.root = h('div', { class: `bar hp ${side}`, role: 'meter' }, trough, this.num);
    this.counter = new Counter(this.cur, 0);
  }
  private max = 1;
  update(name: string, cur: number, max: number, label: string, thresholds: number[] = []): void {
    const r = this.reduced();
    const first = this.frac < 0;
    const f = clamp01(cur / Math.max(1, max));
    this.max = max;
    this.mx.textContent = `/${max}`;
    this.root.setAttribute('aria-valuenow', String(cur));
    this.root.setAttribute('aria-valuemax', String(max));
    this.root.setAttribute('aria-label', `${label}: ${name}`);
    // boss titles drop a leading 'The' on the plate (the full name stays in the aria-label and the boss card)
    const short = name.replace(/^The\s+/i, '');
    if (this.nm.textContent !== short) { this.nm.textContent = short; this.nm.title = name; this.fitName(); }
    this.fill.style.transform = `scaleX(${f})`;
    if (first) { this.shine(); this.ghost.style.transition = 'none'; this.ghost.style.transform = `scaleX(${f})`; this.counter.v = cur; this.counter.to(cur, true); }
    else {
      this.ghost.style.transition = '';
      this.ghost.style.transform = `scaleX(${f})`;
      if (f < this.frac - 0.0005 && !r) { this.pulse('hit'); }
      else if (f > this.frac + 0.0005 && !r) { this.pulse('heal'); }
      this.counter.to(cur, r);
    }
    this.frac = f;
    this.root.classList.toggle('low', f < 0.3 && cur > 0);
    this.root.classList.toggle('empty', cur <= 0);
    const nk = thresholds.join(',');
    if (nk !== this.notchKey) {
      this.notchKey = nk;
      this.notches.replaceChildren(...thresholds.map((t) => h('b', { style: { left: `${t * 100}%` } })));
    }
  }
  /**
   * The name matters (boss, Veteran): a long one first shrinks a little (never below 0.72x) before an ellipsis.
   * Reads layout, so it runs only when the name changes or the screen is laid out again.
   */
  fitName(): void {
    const n = this.nm;
    n.classList.remove('two');
    n.style.fontSize = '';
    if (!n.isConnected || n.clientWidth <= 0 || n.scrollWidth < n.clientWidth) return;
    const base = parseFloat(getComputedStyle(n).fontSize) || 12;
    for (const k of [0.9, 0.8, 0.72]) {
      n.style.fontSize = `${(base * k).toFixed(1)}px`;
      if (n.scrollWidth < n.clientWidth) return;
    }
  }
  /** Guard as a teal segment along the bottom of the hero bar (a share of max HP); `covers` when it stops the whole announced hit. */
  setGuard(guard: number, max: number, covers: boolean): void {
    this.gov.style.transform = `scaleX(${guard > 0 ? Math.max(0.08, clamp01(guard / Math.max(1, max))) : 0})`;
    this.root.classList.toggle('guarded', guard > 0);
    this.root.classList.toggle('covers', covers && guard > 0);
  }
  /** One pass of the highlight sheen across the glass (one-shot, so no decorative loop keeps a layer alive). */
  shine(): void {
    if (this.reduced()) return;
    this.sheen.classList.remove('go'); void this.sheen.offsetWidth; this.sheen.classList.add('go');
  }
  private pulse(kind: 'hit' | 'heal'): void {
    this.shine();
    this.root.classList.remove('p-hit', 'p-heal'); void this.root.offsetWidth; this.root.classList.add(`p-${kind}`);
    if (kind === 'hit') void anim(this.root, [{ translate: '0 0' }, { translate: '-2px 0' }, { translate: '2px 0' }, { translate: '-1px 0' }, { translate: '0 0' }], { duration: 200 });
  }
}

export class PlateHud {
  readonly el = h('div', { class: 'cb-plates' });
  private heroBar: Gauge;
  private foeBar: Gauge;
  private heroMedal = h('div', { class: 'medal hero', 'aria-hidden': 'true' }, h('i', { class: 'pic' }));
  private foeMedal = h('div', { class: 'medal foe', 'aria-hidden': 'true' }, h('i', { class: 'pic' }));
  private gems = h('span', { class: 'gems' });
  private gemKey = '';
  private armorRow = h('div', { class: 'prow armor-row' });
  private armorFill = h('i');
  private armorBar = h('div', { class: 'bar armor' });
  private armorNum = h('span', { class: 'num' });
  private armorCounter: Counter;
  private armorBroken = false;
  private armorShown = false;
  private heroArt = '';
  private foeArt = '';
  private foeTint = '';

  /** the foe's weakness, said once: a small tag under its bar, beside the portrait */
  private weakTag = h('button', { class: 'weak-tag', type: 'button', hidden: true });
  private weakId: ElementKey | null = null;

  /** `tip` shows one plain sentence when a status gem or the weakness tag is tapped */
  constructor(chainEl: HTMLElement, private reduced: () => boolean, private tip: (text: string) => void = () => undefined) {
    this.heroBar = new Gauge('hero', reduced);
    this.foeBar = new Gauge('enemy', reduced);
    this.armorBar.append(this.armorFill, h('b', { style: { left: '33.3%' } }), h('b', { style: { left: '66.6%' } }));
    this.armorCounter = new Counter(this.armorNum, 0);
    this.armorRow.append(svg(ICONS.shield, 'ico'), this.armorBar, this.armorNum, h('span', { class: 'abroken' }, 'Armor broken'), this.weakTag);
    this.weakTag.addEventListener('click', (e) => { e.stopPropagation(); if (this.weakId) this.tip(`Weak to ${ELEMENT_NAME[this.weakId]}: that surge is 50% stronger.`); });
    const heroPlate = h('div', { class: 'plate hero' }, this.heroMedal, this.heroBar.nm, this.heroBar.root, h('div', { class: 'prow tags' }, chainEl, this.gems));
    const foePlate = h('div', { class: 'plate foe' }, this.foeBar.nm, this.foeBar.root, this.foeMedal, this.armorRow);
    this.el.append(heroPlate, foePlate);
  }

  armorEl(): HTMLElement { return this.armorRow; }
  /** Fit both names to their bars (after a layout pass: widths may have changed). */
  fitNames(): void { this.heroBar.fitName(); this.foeBar.fitName(); }
  /** A fresh sheen pass over both gauges (each new turn). */
  shine(): void { this.heroBar.shine(); window.setTimeout(() => this.foeBar.shine(), 220); }

  update(d: PlateData): void {
    const { hero, foe } = d;
    this.heroBar.update(hero.name, hero.hp, hero.maxHp, 'Your HP');
    this.heroBar.setGuard(hero.guard, hero.maxHp, hero.incoming > 0 && hero.guard >= hero.incoming);
    this.foeBar.update(foe.name, foe.hp, foe.maxHp, 'Enemy HP', foe.boss ? foe.thresholds : []);
    this.foeBar.root.classList.toggle('boss', foe.boss);
    this.foeBar.root.classList.toggle('elite', foe.elite);
    if (foe.boss) this.foeBar.root.setAttribute('aria-label', `Enemy HP: ${foe.name}, phase ${foe.phase + 1} of ${foe.phases}`);
    if (hero.art !== this.heroArt) { this.heroArt = hero.art; (this.heroMedal.firstElementChild as HTMLElement).style.backgroundImage = hero.art ? `url("${hero.art}")` : ''; }
    if (foe.art !== this.foeArt) { this.foeArt = foe.art; (this.foeMedal.firstElementChild as HTMLElement).style.backgroundImage = foe.art ? `url("${foe.art}")` : ''; }
    // borrowed-sprite foes (ch11) carry the same colour grade as the arena sprite
    const tint = foe.tint ?? '';
    if (tint !== this.foeTint) { this.foeTint = tint; (this.foeMedal.firstElementChild as HTMLElement).style.filter = tint; }
    this.foeMedal.classList.toggle('boss', foe.boss);
    this.foeMedal.classList.toggle('elite', foe.elite && !foe.boss);
    if (foe.boss && !this.foeMedal.querySelector('.crown')) this.foeMedal.append(svg(CROWN, 'crown'));
    if (!foe.boss) this.foeMedal.querySelector('.crown')?.remove();
    // armor plate
    const has = foe.maxArmor > 0;
    this.armorRow.classList.toggle('none', !has);
    this.armorRow.setAttribute('aria-label', has ? (foe.armorBroken ? 'Armor broken' : `Armor ${foe.armor} of ${foe.maxArmor}`) : '');
    if (has) {
      this.armorFill.style.transform = `scaleX(${clamp01(foe.armor / Math.max(1, foe.maxArmor))})`;
      this.armorCounter.to(foe.armor, this.reduced());
      if (foe.armorBroken && !this.armorBroken && this.armorShown) this.shatter();
      this.armorRow.classList.toggle('broken', foe.armorBroken);
      this.armorRow.classList.toggle('low', !foe.armorBroken && foe.armor / foe.maxArmor <= 0.34);
    } else this.armorRow.classList.remove('broken', 'low');
    this.armorBroken = foe.armorBroken;
    this.armorShown = has;
    const weak = foe.weak ?? null;
    if (weak !== this.weakId) {
      const moved = this.weakId !== null && weak !== null;
      this.weakId = weak;
      this.weakTag.hidden = !weak;
      if (weak) {
        this.weakTag.className = `weak-tag el-${weak}`;
        this.weakTag.setAttribute('aria-label', `Weak to ${ELEMENT_NAME[weak]}`);
        this.weakTag.replaceChildren(h('span', null, 'Weak'), svg(elementSvg(weak), 'el-ico'));
        if (moved && !this.reduced()) void anim(this.weakTag, [{ transform: 'scale(.5)', opacity: 0 }, { transform: 'scale(1.3)', opacity: 1, offset: 0.55 }, { transform: 'none' }], { duration: 360, easing: 'ease-out' });
      }
    }
    // status gems (round, with a turn counter), rebuilt only when they change
    const key = d.statuses.map((s) => `${s.id}${s.turns}`).join('|');
    if (key !== this.gemKey) {
      const fresh = new Set(this.gemKey.split('|'));
      this.gemKey = key;
      this.gems.replaceChildren(...d.statuses.map((s) => {
        const g = h('button', { class: `gem st-${s.id}`, title: s.text, type: 'button', onclick: (e: Event) => { e.stopPropagation(); this.tip(`${s.label}: ${s.text}.`); }, 'aria-label': `${s.label}, ${s.turns} turn${s.turns === 1 ? '' : 's'}: ${s.text}` }, svg(ICONS[STATUS_ICON[s.id] ?? 'skull'], 'ico'), h('em', { class: 'num' }, String(s.turns)));
        if (!fresh.has(`${s.id}${s.turns}`) && !this.reduced()) void anim(g, [{ transform: 'scale(.4)', opacity: 0 }, { transform: 'scale(1.25)', opacity: 1, offset: 0.6 }, { transform: 'scale(1)' }], { duration: 260, easing: 'ease-out' });
        return g;
      }));
    }
  }

  /** The steel plate cracks and a handful of shards fall off it (bounded: 6 short-lived pieces). */
  private shatter(): void {
    if (this.reduced()) return;
    const bar = this.armorBar;
    void anim(bar, [{ translate: '0 0', opacity: 1 }, { translate: '-3px 1px', offset: 0.15 }, { translate: '3px -1px', offset: 0.3 }, { translate: '-2px 0', offset: 0.45 }, { translate: '0 2px', opacity: 0.2 }], { duration: 380 });
    for (let i = 0; i < 6; i++) {
      const s = h('s', { class: 'shard' });
      s.style.left = `${8 + i * 15}%`;
      bar.appendChild(s);
      void anim(s, [{ transform: 'translate(0,0) rotate(0deg)', opacity: 1 }, { transform: `translate(${(i - 2.5) * 5}px, ${12 + (i % 3) * 6}px) rotate(${(i % 2 ? 1 : -1) * (90 + i * 30)}deg)`, opacity: 0 }], { duration: 420 + i * 30, easing: 'cubic-bezier(.3,.1,.6,1)' }).then(() => s.remove());
    }
  }
}
