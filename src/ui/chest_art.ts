/**
 * Frostforge chests, drawn in code (no bitmaps): forged midnight steel, glacier-crystal trim and an ember core, with the
 * lid as its own group so the unboxing can lift it. One drawing per tier:
 *
 * - victory: steel with glacier-cyan trim and an ember lock light (every mission chest).
 * - epic:    the Epic+ chest: blackened steel, violet crystal studs and a star seal (rarity colour by exception).
 * - free:    the daily/free chest: pale frost steel with a cyan core.
 * - vault:   the Aurora Vault: obsidian plate, a crown of crimson + cyan crystals and a prismatic heart that shifts.
 *
 * `chestSvg` returns markup (ids are unique per call, so many chests can share a page); `chestEl` wraps it in a sized
 * span. Drop-in for screens that still show the old `chest_closed` bitmap:
 *   `chestEl('victory', 48)` in place of `h('img', { src: img('chest_closed') })`.
 * Groups: `.ca-lid` (the lid, `transform-box: fill-box`), `.ca-body`, `.ca-seam` (light between lid and body),
 * `.ca-core` (the lock light), `.ca-inner` (the glow inside an open chest; hidden while closed).
 */
import { h } from './dom';

export type ChestTier = 'victory' | 'epic' | 'free' | 'vault';
export const CHEST_NAME: Record<ChestTier, string> = { victory: 'Victory Chest', epic: 'Epic+ Chest', free: 'Free Chest', vault: 'Aurora Vault' };

interface Pal { b0: string; b1: string; b2: string; lid0: string; lid1: string; trim: string; trimHi: string; core: string; coreHi: string; strap: string; rivet: string; line: string }
const PAL: Record<ChestTier, Pal> = {
  victory: { b0: '#3e5a80', b1: '#243650', b2: '#121c2c', lid0: '#5578a4', lid1: '#2a3e5a', trim: '#62d8ff', trimHi: '#d6f6ff', core: '#ff8a4c', coreHi: '#ffe0c8', strap: '#45607f', rivet: '#9fc6e6', line: '#0a0f18' },
  epic:    { b0: '#3a2f5c', b1: '#221c3a', b2: '#0e0b18', lid0: '#4e4278', lid1: '#29223f', trim: '#b35cff', trimHi: '#ecd2ff', core: '#d79bff', coreHi: '#ffffff', strap: '#4a4170', rivet: '#c9b2ff', line: '#08060e' },
  free:    { b0: '#3c5672', b1: '#253a52', b2: '#142233', lid0: '#5a7a9c', lid1: '#2e4862', trim: '#9fe8ff', trimHi: '#ffffff', core: '#36e6ff', coreHi: '#e6fdff', strap: '#6c8cae', rivet: '#d6f2ff', line: '#0a121c' },
  vault:   { b0: '#2c2440', b1: '#171a2c', b2: '#080a14', lid0: '#3c3458', lid1: '#1a1e34', trim: '#ff2f5f', trimHi: '#36e6ff', core: '#ffffff', coreHi: '#ffffff', strap: '#2e3654', rivet: '#9ff3ff', line: '#03040a' },
};

let uid = 0;

/** Chest markup. viewBox 224 x 180 (lid y 22..90, body y 86..172); the lock sits at (112, 128). */
export function chestSvg(tier: ChestTier = 'victory', o: { open?: boolean } = {}): string {
  const p = PAL[tier];
  const id = `ca${++uid}`;
  const vault = tier === 'vault', epic = tier === 'epic';
  const trimFill = vault ? `url(#${id}-au)` : p.trim;
  const defs = `<defs>
<linearGradient id="${id}-b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${p.b0}"/><stop offset=".55" stop-color="${p.b1}"/><stop offset="1" stop-color="${p.b2}"/></linearGradient>
<linearGradient id="${id}-l" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${p.lid0}"/><stop offset="1" stop-color="${p.lid1}"/></linearGradient>
<linearGradient id="${id}-s" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${p.strap}" stop-opacity=".7"/><stop offset=".5" stop-color="${p.strap}"/><stop offset="1" stop-color="${p.strap}" stop-opacity=".7"/></linearGradient>
<radialGradient id="${id}-c" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="${p.coreHi}"/><stop offset=".45" stop-color="${p.core}"/><stop offset="1" stop-color="${p.core}" stop-opacity="0"/></radialGradient>
<linearGradient id="${id}-x" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".35" stop-color="${p.trimHi}"/><stop offset="1" stop-color="${p.trim}"/></linearGradient>
<linearGradient id="${id}-au" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ff2f5f"/><stop offset=".5" stop-color="#ff7ac8"/><stop offset="1" stop-color="#36e6ff"/></linearGradient>
<linearGradient id="${id}-pr" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff2f5f"/><stop offset=".35" stop-color="#ffd0f0"/><stop offset=".6" stop-color="#36e6ff"/><stop offset="1" stop-color="#2a5bff"/></linearGradient>
<linearGradient id="${id}-in" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="${vault ? '#ff2f5f' : p.core}" stop-opacity=".95"/><stop offset=".6" stop-color="${vault ? '#36e6ff' : p.coreHi}" stop-opacity=".6"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
</defs>`;

  // body: chamfered steel box with a front panel, two straps with rivets and a hex lock plate with the core light
  const rivets = (x: number) => [100, 120, 140, 160].map((y) => `<circle cx="${x}" cy="${y}" r="2.6" fill="${p.rivet}"/><circle cx="${x - 0.8}" cy="${y - 0.8}" r="1" fill="#fff" opacity=".7"/>`).join('');
  const body = `<g class="ca-body">
<path d="M20 90 H204 L212 98 V164 L204 172 H20 L12 164 V98 Z" fill="${p.line}"/>
<path d="M22 92 H202 L208 98 V162 L202 168 H22 L16 162 V98 Z" fill="url(#${id}-b)"/>
<path d="M30 102 H194 V158 H30 Z" fill="none" stroke="${trimFill}" stroke-width="1.6" opacity=".55"/>
<path d="M22 92 H202 L208 98 H16 Z" fill="#fff" opacity=".1"/>
<rect x="46" y="92" width="16" height="76" fill="url(#${id}-s)"/><rect x="162" y="92" width="16" height="76" fill="url(#${id}-s)"/>
${rivets(54)}${rivets(170)}
<path d="M16 162 L22 168 H202 L208 162" fill="none" stroke="${trimFill}" stroke-width="3"/>
<g class="ca-lock"><path d="M112 106 L131 117 V139 L112 150 L93 139 V117 Z" fill="${p.line}"/><path d="M112 110 L127 119 V137 L112 146 L97 137 V119 Z" fill="${p.strap}" stroke="${trimFill}" stroke-width="2.2"/>
<circle class="ca-core" cx="112" cy="128" r="15" fill="url(#${id}-c)"/>
${vault ? `<path class="ca-prism" d="M112 117 L120 128 L112 139 L104 128 Z" fill="url(#${id}-pr)" stroke="#fff" stroke-width="1.2"/>` : `<path d="M109 122 a3 3 0 1 1 6 0 l-1.4 9 h-3.2 Z" fill="${p.line}" opacity=".85"/>`}
</g>
</g>`;

  // light between lid and body (the seam) and the open glow
  const seam = `<rect class="ca-seam" x="20" y="86" width="184" height="7" rx="3.5" fill="${vault ? `url(#${id}-au)` : p.core}" opacity=".0"/>`;
  const inner = `<path class="ca-inner" d="M24 92 H200 L180 20 H44 Z" fill="url(#${id}-in)" opacity="${o.open ? '.9' : '0'}"/>`;

  // lid: chamfered dome, a crest band, a glacier crystal (vault: a crown of crimson/cyan shards; epic: a star seal)
  const crystal = vault
    ? `<path d="M92 34 L100 6 L108 34 Z" fill="url(#${id}-au)" opacity=".95"/><path d="M106 34 L112 0 L118 34 Z" fill="url(#${id}-pr)"/><path d="M116 34 L124 8 L132 34 Z" fill="url(#${id}-au)" opacity=".95"/>
<path d="M108 34 L112 2" stroke="#fff" stroke-width="1.4" opacity=".8"/><path d="M76 38 L82 22 L88 38 Z" fill="#ff2f5f" opacity=".8"/><path d="M136 38 L142 22 L148 38 Z" fill="#36e6ff" opacity=".8"/>`
    : epic
      ? `<path d="M112 14 L117 27 L131 27 L120 35 L124 48 L112 40 L100 48 L104 35 L93 27 L107 27 Z" fill="url(#${id}-x)" stroke="${p.line}" stroke-width="2" stroke-linejoin="round"/>`
      : `<path d="M112 12 L124 32 L112 46 L100 32 Z" fill="url(#${id}-x)" stroke="${p.line}" stroke-width="2"/><path d="M112 12 L112 46 M100 32 H124" stroke="#fff" stroke-width="1" opacity=".55"/>`;
  const lid = `<g class="ca-lid"${o.open ? ' transform="translate(0 -26) rotate(-9 30 88)"' : ''}>
<path d="M14 90 V60 L34 34 H190 L210 60 V90 Z" fill="${p.line}"/>
<path d="M18 88 V61 L36 38 H188 L206 61 V88 Z" fill="url(#${id}-l)"/>
<path d="M36 38 H188 L194 46 H30 Z" fill="#fff" opacity=".16"/>
<rect x="46" y="38" width="16" height="50" fill="url(#${id}-s)"/><rect x="162" y="38" width="16" height="50" fill="url(#${id}-s)"/>
<path d="M18 80 H206" stroke="${trimFill}" stroke-width="3"/><path d="M36 38 L18 61 M188 38 L206 61" stroke="${trimFill}" stroke-width="2" opacity=".8"/>
<path d="M76 88 V70 L88 58 H136 L148 70 V88" fill="none" stroke="${trimFill}" stroke-width="1.6" opacity=".5"/>
${crystal}
</g>`;
  return `<svg class="ca-svg t-${tier}" viewBox="0 0 224 180" focusable="false" aria-hidden="true">${defs}${inner}${body}${seam}${lid}</svg>`;
}

/** A sized chest picture (`size` px wide; 0 = sized by its container / class) for chips, buttons, toasts and scenes. */
export function chestEl(tier: ChestTier = 'victory', size = 48, cls = ''): HTMLElement {
  return h('span', { class: `ca-chest t-${tier}${cls ? ' ' + cls : ''}`, ...(size > 0 ? { style: `--ca:${size}px` } : {}), 'aria-hidden': 'true', html: chestSvg(tier) });
}

/** The tier to draw for a chest entry (vault > Epic+ gift > guaranteed draw > normal). */
export function chestTierOf(c: { kind?: string; epicPlus?: boolean; source?: string } | null | undefined, guaranteed = false): ChestTier {
  if (!c) return 'victory';
  if (c.kind === 'vault') return 'vault';
  if (c.epicPlus || guaranteed) return 'epic';
  if (c.source === 'free' || c.source === 'daily') return 'free';
  return 'victory';
}
