/**
 * Sounds of the Ascendant update: element bursts and surges, ultimates, the boss's roar, the forge, the low-health
 * heartbeat and softer menu chrome. Recorded material (sfx_el_*, sfx_ult_boom, ...) carries the organic part; notes on
 * top are taken from the key of the music that is playing, so clears, surges and ultimates always fit the score.
 * The voices are built from the helpers of audio.ts, handed over as a kit (no circular import).
 */
type Osc = OscillatorType;
export interface SfxKit {
  thump(at: number, f: number, dur: number, vol: number, to?: number): void;
  burst(at: number, dur: number, vol: number, type: BiquadFilterType, f0: number, f1: number, q: number, grit?: boolean, wet?: number): void;
  ring(at: number, base: number, vol: number, dur: number, ratios?: number[]): void;
  pv(freq: number, dur: number, type: Osc, vol: number, at?: number, glideTo?: number, wet?: number, attack?: number): void;
  ui(freq: number, dur: number, type: Osc, vol: number, at?: number, glideTo?: number, attack?: number): void;
  riser(at: number, dur: number, vol: number, f0: number, f1: number, q?: number, type?: BiquadFilterType): void;
  riseTone(at: number, dur: number, vol: number, f0: number, f1: number): void;
  brass(at: number, f: number, dur: number, vol: number): void;
  padSwell(at: number, freqs: number[], swell: number, hold: number, vol: number): void;
  sample(file: string, o?: { rate?: number; vary?: number; gain?: number; max?: number; at?: number }): boolean;
  duck(hold?: number, db?: number): void;
  note(step: number, base?: number): number;
}

export type AscendSfx =
  // elements: a light burst per cleared colour, and the surge that goes off with the strike (el, n: 1 = the foe is weak to it)
  | 'elementClear' | 'surge' | 'reaction' | 'meterFull'
  // ultimates: the button lights up, the wind-up (n = seconds until the hit), the hit
  | 'ultReady' | 'ultUnleash' | 'ultImpact'
  // foes: a boss's roar (n = chapter 1..11, each has its own size), a struck crystal, the hero's heartbeat (n = 0..1 danger)
  | 'bossRoar' | 'glassCrack' | 'heartbeat' | 'sweepTick'
  // forge and runes: one hammer blow (n = blow index), the finished piece, a rune set in its socket, two runes fused
  | 'forgeHammer' | 'forgeDone' | 'runeSocket' | 'runeFuse'
  // chrome: tab change, sheet sliding in, a purse of coins, one letter of an unvoiced dialogue line (n = speaker)
  | 'tab' | 'sheet' | 'coinRoll' | 'dialogueBlip';
export type ElementTone = 'frost' | 'ember' | 'storm' | 'ward';

// ---------------- key of the music ----------------
/** Tonic (semitones from C) and a five-note scale per loop, measured from the mastered files (chroma profile against 24 keys). */
const KEYS: Record<string, [number, number[]]> = {
  mus_title: [2, [0, 2, 4, 7, 9]], mus_home: [2, [0, 2, 4, 7, 9]],
  mus_battle_plan: [2, [0, 2, 5, 7, 9]],              // D, third left open: the loop moves between major and minor
  mus_battle_action: [2, [0, 3, 5, 7, 10]],           // D minor
  mus_boss: [-1, [0, 3, 5, 7, 10]], mus_boss_p2: [-1, [0, 3, 5, 7, 10]],   // B minor
};
/** Frequency of a scale step above the tonic near `base` (default: the octave of C5) in the key of `cue`; steps run on over octaves. */
export function keyNote(cue: string, step: number, base = 523.25): number {
  const [root, scale] = KEYS[cue] ?? KEYS.mus_home;
  const s = Math.round(step), n = scale.length, oct = Math.floor(s / n);
  return base * Math.pow(2, (root + scale[s - oct * n] + 12 * oct) / 12);
}

const jit = (f: number, amt = 0.03) => f * (1 + (Math.random() * 2 - 1) * amt);

export function playAscend(k: SfxKit, name: AscendSfx, opt: { n?: number; el?: ElementTone; rarity?: string } = {}): void {
  const el = opt.el ?? 'frost', n = opt.n ?? 0;
  switch (name) {
    case 'elementClear': {
      const lines = Math.max(1, Math.min(4, Math.round(n || 1))), v = 0.75 + lines * 0.12;
      if (el === 'frost') {
        for (let i = 0; i < 2 + lines; i++) k.pv(jit(k.note(8 - i, 1046.5), 0.006), 0.2, 'sine', 0.085 * v, i * 0.026, undefined, 0.45, 0.002);
        k.burst(0, 0.12, 0.06 * v, 'highpass', 6500, 9500, 1, false, 0.3);
      } else if (el === 'ember') {
        k.burst(0, 0.26, 0.2 * v, 'bandpass', 500, 1700, 0.8, true, 0.2);
        for (let i = 0; i < 3; i++) k.burst(0.05 + i * 0.045 + Math.random() * 0.02, 0.022, 0.13 * v, 'highpass', 3200, 3200, 1, false, 0.08);
        k.pv(k.note(0, 261.63), 0.24, 'triangle', 0.1 * v, 0, k.note(3, 261.63), 0.2, 0.01);
      } else if (el === 'storm') {
        [0, 0.035, 0.085].forEach((d, i) => k.pv(jit(k.note(9 - i * 3)), 0.07, 'square', 0.1 * v, d, k.note(4 - i), 0.15, 0.002));
        k.burst(0, 0.045, 0.14 * v, 'highpass', 3800, 7000, 1, true, 0.15); k.burst(0.06, 0.1, 0.07 * v, 'bandpass', 4200, 2200, 5, true, 0.1);
      } else {
        k.ring(0, k.note(0), 0.075 * v, 0.5, [1, 2, 3.01]);
        k.pv(k.note(3), 0.42, 'sine', 0.06 * v, 0.03, undefined, 0.4, 0.012); k.thump(0, 150, 0.12, 0.16 * v, 0.6);
      }
      if (lines >= 2) k.sample(`sfx_el_${el}`, { rate: el === 'ember' ? 1.35 : 1.25, vary: 0.04, gain: 0.12 + lines * 0.05, max: 1 });
      break;
    }
    case 'surge': {
      const weak = n > 0, v = weak ? 1.15 : 1;
      k.sample(`sfx_el_${el}`, { rate: weak ? 0.94 : 1, vary: 0.025, gain: 0.78 * v, max: 2 });
      if (el === 'frost') [7, 5, 4, 2].forEach((s, i) => k.pv(k.note(s, 1046.5), 0.5, 'sine', 0.05 * v, 0.02 + i * 0.06, undefined, 0.5, 0.003));
      else if (el === 'ember') { k.brass(0.02, k.note(0, 130.81), 0.5, 0.11 * v); k.brass(0.02, k.note(3, 130.81), 0.5, 0.07 * v); k.thump(0, 120, 0.3, 0.45 * v, 0.4); }
      else if (el === 'storm') { [0, 4, 2, 6].forEach((s, i) => k.pv(k.note(s, 1046.5), 0.09, 'square', 0.035 * v, 0.01 + i * 0.045, k.note(s - 2, 1046.5), 0.25, 0.002)); k.thump(0.01, 150, 0.16, 0.4 * v, 0.35); }
      else { k.padSwell(0, [k.note(0, 261.63), k.note(2, 261.63), k.note(3, 261.63)], 0.09, 0.7, 0.07 * v); k.ring(0.02, k.note(3), 0.07 * v, 0.9, [1, 2, 3.01]); }
      if (weak) { k.pv(k.note(5, 1046.5), 0.35, 'triangle', 0.07, 0.14, undefined, 0.35); k.pv(k.note(7, 1046.5), 0.5, 'sine', 0.06, 0.22, undefined, 0.4); }
      k.duck(0.3, -5); break;
    }
    // two different meters going off together: the bright answer over both surges
    case 'reaction':
      k.sample('sfx_shatter_b', { rate: 0.85, gain: 0.4, max: 1 });
      [0, 2, 3, 5, 7].forEach((s, i) => k.pv(k.note(s), 0.5, i % 2 ? 'sine' : 'triangle', 0.075, i * 0.045, undefined, 0.35, 0.004));
      k.thump(0, 96, 0.4, 0.5, 0.4); k.duck(0.5, -6); break;
    case 'meterFull':
      k.pv(k.note(3), 0.2, 'triangle', 0.09, 0, undefined, 0.25, 0.004); k.pv(k.note(5), 0.4, 'sine', 0.1, 0.07, undefined, 0.35, 0.004);
      k.ring(0.07, k.note(5), 0.05, 0.6, [1, 2.76]); break;

    case 'ultReady':
      [0, 2, 3, 5].forEach((s, i) => { k.pv(k.note(s), 0.32 + i * 0.12, 'triangle', i ? 0.1 : 0.19, i * 0.075, undefined, 0.3, 0.005); k.pv(k.note(s, 1046.5), 0.3, 'sine', 0.035, i * 0.075, undefined, 0.35, 0.005); });
      k.ring(0.225, k.note(5), 0.11, 1.3, [1, 2, 3.01, 4.2]); k.thump(0.225, 120, 0.3, 0.4, 0.45);
      k.riser(0, 0.22, 0.05, 1500, 7000, 1.2, 'highpass'); k.duck(0.5, -5); break;
    case 'ultUnleash': {
      const s = Math.max(0.4, Math.min(2, n || 1.25));
      k.thump(0, 82, 0.5, 0.8, 0.5); k.burst(0, 0.2, 0.26, 'bandpass', 1400, 400, 1, true, 0.25);
      k.riseTone(0.05, s - 0.1, 0.075, k.note(0, 65.41), k.note(5, 130.81));
      k.riser(0.1, s - 0.16, 0.16, 350, 7500, 1.1);
      for (let i = 0; i < 5; i++) k.pv(k.note(i, 523.25), 0.22, 'triangle', 0.05 + i * 0.008, s * (0.3 + i * 0.13), undefined, 0.3, 0.006);
      k.padSwell(0.05, [k.note(0, 130.81), k.note(3, 130.81), k.note(5, 130.81)], s - 0.1, 0.25, 0.09);
      k.duck(s + 0.6, -10); break;
    }
    case 'ultImpact':
      k.sample('sfx_ult_boom', { vary: 0.02, gain: 0.95, max: 1 });
      k.thump(0, 88, 0.8, 0.9, 0.3); k.burst(0, 0.05, 0.42, 'highpass', 2600, 2600, 1, true, 0.2);
      [0, 3, 5].forEach((s) => k.brass(0.03, k.note(s, 130.81), 1.1, 0.085));
      k.ring(0.02, k.note(0), 0.13, 1.8, [1, 1.5, 2, 3.01]);
      for (let i = 0; i < 6; i++) k.pv(k.note(9 - i, 1046.5), 0.4, 'sine', 0.035, 0.18 + i * 0.07, undefined, 0.5);
      k.duck(1.4, -9); break;

    case 'bossRoar': {
      const size = [1, 0.9, 1.12, 0.84, 0.74, 0.88, 1, 0.78, 1.08, 1.05, 0.86, 0.68][Math.max(0, Math.min(11, Math.round(n)))];
      k.sample('sfx_boss_roar', { rate: size, gain: 0.95, max: 1 });
      k.sample('sfx_boss_roar', { rate: size * 0.62, gain: 0.4, max: 1 });
      k.pv(92 * size, 1.1, 'sawtooth', 0.12, 0.02, 55 * size, 0.3, 0.05); k.burst(0.02, 1.0, 0.1, 'bandpass', 420, 240, 0.8, true, 0.35);
      k.thump(0, 74, 0.7, 0.6, 0.6); k.duck(1.5, -9); break;
    }
    case 'glassCrack':
      if (!k.sample('sfx_glass', { vary: 0.07, gain: 0.55, max: 2 })) k.burst(0, 0.07, 0.3, 'highpass', 4200, 8000, 1, true, 0.2);
      break;
    // lub-dub, closer and harder the lower the health
    case 'heartbeat': {
      const p = Math.max(0, Math.min(1, n));
      k.thump(0, 62 + 6 * p, 0.17, 0.3 + 0.16 * p, 0.6); k.thump(0.17 - 0.03 * p, 54 + 6 * p, 0.2, 0.22 + 0.14 * p, 0.6);
      break;
    }
    // the marker crossing the middle of the sweep: a soft wooden tick to tap along with (n = 1: it is inside the window)
    case 'sweepTick': k.ui(n ? 1180 : 760, 0.03, 'triangle', n ? 0.05 : 0.026, 0, n ? 900 : 600, 0.002); break;

    case 'forgeHammer': {
      const i = Math.max(0, Math.round(n));
      k.sample('sfx_hammer', { rate: 0.94 + (i % 4) * 0.045, vary: 0.012, gain: 0.9, max: 2 });
      k.thump(0, 110 - (i % 3) * 6, 0.24, 0.7, 0.35);
      for (let q = 0; q < 5; q++) k.burst(0.02 + q * 0.03 + Math.random() * 0.03, 0.02, 0.1, 'highpass', 4200 + q * 500, 5200, 1, false, 0.1);
      break;
    }
    case 'forgeDone':
      k.sample('sfx_hammer', { rate: 0.8, gain: 1, max: 1 }); k.thump(0, 84, 0.6, 0.85, 0.4);
      k.riser(0, 0.3, 0.07, 1800, 9000, 1.2, 'highpass');
      [0, 2, 3, 5, 7].forEach((s, i) => k.pv(k.note(s), 0.55 + i * 0.12, 'triangle', 0.1 - i * 0.008, 0.1 + i * 0.07, undefined, 0.35, 0.005));
      k.ring(0.38, k.note(5), 0.1, 1.6, [1, 2, 3.01, 4.2]); k.duck(1.1, -6); break;
    case 'runeSocket': {
      const t = Math.max(0, ['common', 'rare', 'epic', 'legendary', 'mythic'].indexOf(opt.rarity ?? 'rare'));
      k.sample('sfx_rune_socket', { vary: 0.02, gain: 0.85, max: 1 }); k.thump(0, 170, 0.12, 0.42, 0.45);
      for (let i = 0; i <= 1 + t; i++) k.pv(k.note(3 + i * 2), 0.45 + t * 0.1, 'sine', 0.06, 0.16 + i * 0.07, undefined, 0.45, 0.006);
      break;
    }
    case 'runeFuse':
      k.pv(k.note(0), 0.4, 'triangle', 0.14, 0, undefined, 0.3, 0.004);
      k.riser(0, 0.42, 0.12, 500, 6500, 1.1); k.riseTone(0, 0.42, 0.05, k.note(0, 130.81), k.note(0, 523.25));
      k.sample('sfx_rune_socket', { rate: 0.82, gain: 0.95, max: 1, at: 0.42 }); k.thump(0.42, 118, 0.35, 0.65, 0.4);
      [0, 3, 5, 7].forEach((s, i) => k.pv(k.note(s), 0.6, i % 2 ? 'sine' : 'triangle', 0.09, 0.44 + i * 0.05, undefined, 0.4, 0.005));
      k.duck(0.9, -5); break;

    case 'tab': k.ui(jit(587.33, 0.012), 0.055, 'triangle', 0.11, 0, 740, 0.003); k.ui(1174.66, 0.07, 'sine', 0.035, 0.022, undefined, 0.004); break;
    case 'sheet': k.burst(0, 0.15, 0.09, 'bandpass', 900, 3600, 0.8, false, 0.05); k.ui(293.66, 0.13, 'sine', 0.1, 0.02, 440, 0.012); k.ui(880, 0.12, 'sine', 0.03, 0.08, undefined, 0.01); break;
    case 'coinRoll':
      k.sample('sfx_coins', { vary: 0.05, gain: 0.7, max: 2 });
      for (let i = 0; i < 4; i++) k.pv(k.note(5 + i), 0.12, 'sine', 0.04, 0.04 + i * 0.06, undefined, 0.25, 0.003);
      break;
    // an unvoiced line "talks": a soft vowel-like blip whose pitch belongs to the speaker
    case 'dialogueBlip': { const f = 170 * Math.pow(2, (Math.abs(Math.round(n)) % 13) / 12); k.ui(jit(f, 0.05), 0.045, 'triangle', 0.05, 0, f * 1.12, 0.006); k.ui(jit(f * 3, 0.05), 0.03, 'sine', 0.015, 0.002, undefined, 0.005); break; }
  }
}
