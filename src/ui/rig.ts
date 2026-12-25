/**
 * Hero rig: layered body sprite + weapon sprite(s) seated in the hand(s) of the body.
 * All numbers live in rig_data.ts (hand anchors per body sprite, handle + length per weapon, stance per family).
 * A clipped copy of the body (the "fist overlay") is drawn above the weapon so the fingers wrap the handle.
 */
import { h } from './dom';
import { img } from '../game/assets';
import { DEFAULT_SKIN } from '../core/content/items';
import { mythicLight } from './mythic';
import { LAYOUT, WEAPON_ART, STANCE, STANCE_TWEAK, GRIP_SPAN, HEROES_WITH_RIG, type Pose, type Layout, type WeaponArt } from './rig_data';

export type { Pose } from './rig_data';

/** Pose actually drawn for a hero/skin: missing poses fall back to battle, then idle. */
export function resolvePose(hero: string, skin: string, pose: Pose): Pose {
  const base = baseHero(hero);
  const suffix = skinSuffix(skin);
  const ok = (p: Pose) => !!img(suffix ? `${base}_${suffix}_${p}` : `${base}_${p}`);
  if (ok(pose)) return pose;
  if ((pose === 'attack' || pose === 'guard') && ok('battle')) return 'battle';
  if (pose === 'victory' && ok('idle')) return 'idle';
  if (ok('battle') && pose !== 'idle') return 'battle';
  return 'idle';
}

function baseHero(hero: string): string {
  return (HEROES_WITH_RIG as readonly string[]).includes(hero) ? hero : 'garrick';
}

export function skinSuffix(skin: string): string {
  if (!skin || skin.endsWith('_vanguard') || Object.values(DEFAULT_SKIN).includes(skin)) return '';
  return skin.replace(/^[a-z]+_/, '');
}

/** Sprite key actually drawn (skin sprite when it exists for that pose, else the hero's base sprite). */
export function bodyKey(hero: string, skin: string, pose: Pose): string {
  const base = baseHero(hero);
  const suffix = skinSuffix(skin);
  const k = suffix ? `${base}_${suffix}_${pose}` : `${base}_${pose}`;
  if (img(k)) return k;
  return img(`${base}_${pose}`) ? `${base}_${pose}` : `${base}_idle`;
}

/** Layout of a sprite key; skin crops of a base pose (same size) share the hero's `<hero>_<pose>` entry. */
export function layoutFor(spriteKey: string, size?: { w: number; h: number }): Layout | undefined {
  const own = LAYOUT[spriteKey];
  if (own) return own;
  const m = /^([a-z]+)_(?:[a-z_]+_)?(idle|battle|attack|guard|victory)$/.exec(spriteKey);
  const base = m ? LAYOUT[`${m[1]}_${m[2]}`] : undefined;
  if (base && (!size || (base.w === size.w && base.h === size.h))) return base;
  return undefined;
}

/** What weapon rig data a catalog weapon has (title screen preloads `.key`). */
export function weaponRig(id: string, _family?: string): WeaponArt & { off?: WeaponArt } {
  const d = WEAPON_ART[id];
  if (!d) {
    if (typeof console !== 'undefined') console.warn(`[rig] no weapon rig data for "${id}"`);
    return WEAPON_ART.gatekeeper.main;
  }
  return { ...d.main, off: d.off };
}

export interface RigOpts {
  hero: string;
  skin: string;
  weapon: string | null;
  /** ignored: the family comes from the weapon's own rig data (kept so callers need no change) */
  family?: string;
  pose: Pose;
  /** standing character height in px */
  height: number;
  flip?: boolean;
  breathe?: boolean;
  /** dev contact sheets: draw hand anchors (main red, off blue) and weapon handle points (green) */
  debug?: boolean;
}

export interface PlacedWeapon {
  part: 'main' | 'off';
  art: WeaponArt;
  /** box of the (unrotated) weapon image inside the rig, px */
  left: number; top: number; width: number; height: number;
  /** rotation / mirror origin = the handle point, px inside the weapon box */
  ox: number; oy: number;
  rot: number;
  /** the hand it sits in, px inside the rig */
  hx: number; hy: number; hr: number;
  /** second fist wrapped on the same shaft (two-handed hold) */
  hand2?: { x: number; y: number; r: number };
  /** drawn under the body (hand hidden behind the art) */
  behind?: boolean;
}
export interface RigGeometry {
  pose: Pose;
  body: string;
  W: number; H: number;
  weapons: PlacedWeapon[];
}

/** Resolved weapon angle for a family pose (per-weapon tweak first). */
export function stanceAngle(weaponId: string, family: keyof typeof STANCE, pose: Pose, part: 'main' | 'off'): number {
  const tw = STANCE_TWEAK[weaponId]?.[pose];
  const st = STANCE[family][pose];
  if (part === 'off') return tw?.offRot ?? st.offRot ?? st.rot;
  return tw?.rot ?? st.rot;
}

/** Two-handed hold: aim the shaft through both fists when they fit inside the family's grip span. */
export function twoHand(a: WeaponArt, family: keyof typeof STANCE, lay: Layout, W: number, H: number, charH: number) {
  const [t0, t1] = GRIP_SPAN[family];
  const m = lay.main, f = lay.off;
  const [rear, front] = m.x === f.x ? (m.y > f.y ? [m, f] : [f, m]) : (m.x < f.x ? [m, f] : [f, m]);
  const dx = (front.x - rear.x) * W, dy = (front.y - rear.y) * H;
  const dist = Math.hypot(dx, dy);
  const frac = dist / (a.len * charH);
  if (t1 - frac < t0) return null;
  return { rear, front, rot: (Math.atan2(dx, -dy) * 180) / Math.PI, t: t1 };
}

/** Pure geometry of a rig (no DOM): used by buildRig, the contact-sheet overlay and tests. */
export function rigGeometry(o: RigOpts, size?: { w: number; h: number }): RigGeometry {
  const pose = resolvePose(o.hero, o.skin, o.pose);
  const body = bodyKey(o.hero, o.skin, pose);
  const lay = layoutFor(body, size);
  if (!lay) throw new Error(`[rig] no layout for sprite "${body}"`);
  const H = o.height * lay.figH;
  const W = (H * lay.w) / lay.h;
  const weapons: PlacedWeapon[] = [];
  // a pose that falls back to the standing sprite (skins that only ship an idle sprite) is held as idle
  const sp: Pose = pose === 'idle' ? 'idle' : o.pose;
  const def = o.weapon ? WEAPON_ART[o.weapon] : undefined;
  if (o.weapon && !def && typeof console !== 'undefined') console.warn(`[rig] no weapon rig data for "${o.weapon}"`);
  const wd = def ?? (o.weapon ? WEAPON_ART.gatekeeper : undefined);
  if (wd) {
    const place = (part: 'main' | 'off', a: WeaponArt, hand: { x: number; y: number; r: number; behind?: boolean }, rotOverride?: number, gyOverride?: number) => {
      const wh = a.len * o.height;
      const ww = (wh * a.w) / a.h;
      const gy = gyOverride ?? a.gy;
      const hx = hand.x * W, hy = hand.y * H;
      weapons.push({
        part, art: a, width: ww, height: wh, left: hx - a.gx * ww, top: hy - gy * wh,
        ox: a.gx * ww, oy: gy * wh, rot: rotOverride ?? stanceAngle(o.weapon!, wd.family, sp, part), hx, hy, hr: hand.r * H, ...(hand.behind ? { behind: true } : {}),
      });
    };
    const st = STANCE[wd.family][sp];
    const gripOff = st.hand === 'off' && pose === 'guard';
    const two = st.two ? twoHand(wd.main, wd.family, lay, W, H, o.height) : null;
    if (two) {
      place('main', wd.main, { x: two.rear.x, y: two.rear.y, r: two.rear.r }, two.rot, two.t);
      const w0 = weapons[0];
      w0.hx = two.rear.x * W; w0.hy = two.rear.y * H; w0.hr = two.rear.r * H;
      w0.hand2 = { x: two.front.x * W, y: two.front.y * H, r: two.front.r * H };
    } else {
      place('main', wd.main, gripOff ? lay.off : lay.main);
      if (wd.off) place('off', wd.off, lay.off);
    }
  }
  return { pose, body, W, H, weapons };
}

/**
 * Build a rig element. Its box is the body sprite; position it with left/bottom by the caller.
 * Returns element whose width/height are set in px.
 */
export function buildRig(o: RigOpts): HTMLDivElement {
  const g = rigGeometry(o);
  const root = h('div', { class: 'rig' + (o.breathe ? ' breath' : ''), style: { width: `${g.W}px`, height: `${g.H}px`, transform: o.flip ? 'scaleX(-1)' : '' } });
  root.dataset.pose = g.pose;
  const bodyImg = h('img', { src: img(g.body), alt: '', draggable: 'false' });
  const weaponEl = (p: PlacedWeapon) => {
    const el = h('img', { class: 'wpn', src: img(p.art.key), alt: '', draggable: 'false' });
    Object.assign(el.style, {
      width: `${p.width}px`, height: `${p.height}px`, left: `${p.left}px`, top: `${p.top}px`,
      transformOrigin: `${p.ox}px ${p.oy}px`, transform: `rotate(${p.rot}deg)${p.art.mirror ? ' scaleX(-1)' : ''}`,
    });
    el.dataset.part = p.part;
    if (!p.art.tint && !p.art.myth) return el;
    // a colour grade and the living light of a mythic sit on a wrapper, so aura / state filters on the weapon image still compose with it
    el.style.position = 'absolute';
    const live = p.art.myth ? mythicLight(p.art.key, p.height) : null;
    if (live) Object.assign(live.style, { inset: 'auto', width: el.style.width, height: el.style.height, left: el.style.left, top: el.style.top, transformOrigin: el.style.transformOrigin, transform: el.style.transform });
    return h('span', { class: 'wpn-tint', style: { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%', pointerEvents: 'none', filter: p.art.tint ?? '' } }, el, live);
  };
  for (const p of g.weapons) if (p.behind) root.appendChild(weaponEl(p));
  root.appendChild(bodyImg);
  for (const p of g.weapons) if (!p.behind) root.appendChild(weaponEl(p));
  // fist overlays: the gauntlet closes over the handle
  for (const p of g.weapons) {
    if (p.behind) continue;
    for (const f of [{ x: p.hx, y: p.hy, r: p.hr }, ...(p.hand2 ? [p.hand2] : [])]) {
      const fist = h('img', { src: img(g.body), alt: '', draggable: 'false' });
      fist.style.clipPath = `circle(${f.r}px at ${f.x}px ${f.y}px)`;
      fist.dataset.fist = p.part;
      root.appendChild(fist);
    }
  }
  if (o.debug) {
    const dot = (x: number, y: number, c: string, r: number) => {
      const d = h('i', { style: { position: 'absolute', left: `${x - r}px`, top: `${y - r}px`, width: `${2 * r}px`, height: `${2 * r}px`, borderRadius: '50%', border: `2px solid ${c}`, boxSizing: 'border-box', pointerEvents: 'none' } });
      root.appendChild(d);
    };
    const lay = layoutFor(g.body)!;
    dot(lay.main.x * g.W, lay.main.y * g.H, '#f33', 5);
    dot(lay.off.x * g.W, lay.off.y * g.H, '#39f', 5);
    for (const p of g.weapons) { dot(p.hx, p.hy, p.part === 'main' ? '#3f3' : '#fd0', 3); if (p.hand2) dot(p.hand2.x, p.hand2.y, '#3f3', 3); }
  }
  return root;
}
