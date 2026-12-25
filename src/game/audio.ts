/**
 * Audio engine.
 *
 * Graph:  music sources ─▶ musicDuck ─▶ voDuck ─▶ musicBus ─┐
 *         voice lines (one at a time) ─▶ voBus ───┤
 *         stingers ─────────────────▶ stingerBus ─┤
 *         sample/synth SFX ────────────▶ sfxBus ──┼─▶ compressor ─▶ master ─▶ destination
 *         UI SFX ───────────────────────▶ uiBus ──┘
 *
 * Music is decoded into AudioBuffers and looped sample-accurately between loopStart/loopEnd from
 * the mastering metadata (each file carries 0.5 s of pre/post roll so decoder offsets never land
 * on silence). Cue changes are debounced and scheduled on the next beat of the playing cue, then
 * equal-power crossfaded. Critical gameplay cues duck the music bus. Stingers (victory, defeat,
 * discovery, logo) hold off loop changes until they finish.
 *
 * Generated SFX samples (public/assets/audio/sfx) are used where they passed inspection; the
 * rest keep their procedural WebAudio voices, which also act as a fallback until samples decode.
 * Nothing is created or played before a user gesture, and every bus starts at its stored volume,
 * so muted settings never blip.
 */
import { MUSIC_META, SFX_FILES } from './audio_meta';
import { VO_META } from './vo_meta';
import { SINGLE, inlineBytes } from './assets';
import { playAscend, keyNote, type AscendSfx, type ElementTone, type SfxKit } from './sfx_ascend';

type Sfx =
  | AscendSfx   // Ascendant update: elements, ultimates, bosses, forge and runes, soft chrome (sfx_ascend.ts)
  | 'tap' | 'back' | 'equip' | 'pick' | 'place' | 'invalid' | 'clear' | 'clear2' | 'cue' | 'strike' | 'good' | 'perfect'
  | 'guard' | 'guardPerfect' | 'hurt' | 'enemyHit' | 'armorBreak' | 'latch' | 'tick' | 'reveal' | 'fanfare'
  | 'whoosh' | 'chestOpen' | 'encounterClear' | 'victory' | 'defeat' | 'ability' | 'phase' | 'glint' | 'coin'
  // master update: sidegrade perk procs, cosmetic and mastery rewards
  | 'perk' | 'skin' | 'crest' | 'mastery'
  // timing accents (a light ping when the tap is graded; the weapon impact lands at contact)
  | 'accentGood' | 'accentPerfect'
  // sweep result layers (n: 1 = strike, 2 = guard, where the guard hit supplies its own thump) and the button press
  | 'sweepPerfect' | 'sweepGood' | 'sweepMiss' | 'sweepPress'
  // combat feel pass: line-clear tiers, placement streak, boss phase sting, victory stars, chest rarity landing
  | 'blockThud' | 'blockLift' | 'blockShimmer' | 'blockPerfect'
  | 'clearTier' | 'crystalShatter' | 'comboTick' | 'phaseChange' | 'starPop' | 'rarityBurst'
  // polish pass: cinematic intro, combat accents, reward/claim moments and menu chrome
  | 'introSting' | 'titleReturn' | 'logoSlam' | 'perfectStamp' | 'koHit' | 'turnStart' | 'nextChip' | 'coinTick' | 'claim' | 'levelUp'
  | 'streakFlame' | 'dailyClaim' | 'chestShake' | 'pageFlip' | 'confetti' | 'menuOpen' | 'menuClose' | 'toggleOn' | 'toggleOff'
  // chest unboxing: drop thud, charge (rattle + riser + tell), lid creak, tiered burst, name-plate stamp
  | 'ubDrop' | 'ubCharge' | 'ubCreak' | 'ubBurst' | 'ubStamp'
  // chest unboxing, second pass: heartbeat pulse, chain/lock snap, item rising out of the chest, NEW / duplicate stamp
  | 'ubBeat' | 'ubSnap' | 'ubHero' | 'ubNew'
  // Frostforge loot: the Mythic tear (fake-out break + aurora choir) and the Aurora Vault's crystal chime on landing
  | 'ubMythic' | 'ubVault'
  // player level: XP tally tick ladder, bar-fill sweep, badge pop, level-up fanfare and the bigger band ceremony
  | 'xpTick' | 'xpFill' | 'xpPop' | 'levelFanfare' | 'levelBand'
  // damage pop sounds (layered by tier: tick, thwack, thump, boom; Perfect bell; tally ticks; heal chime)
  | 'dmgTick' | 'dmgThwack' | 'dmgThump' | 'dmgBoom' | 'dmgBell' | 'dmgTally' | 'dmgHeal'
  // board specials and foe mechanics: gem payout, stone crack / drop, hex seal, barrier hit, enrage roar, combo payout, near miss
  | 'gemPop' | 'stoneCrack' | 'stoneDrop' | 'hexSeal' | 'barrierHit' | 'enrage' | 'comboPay' | 'nearMiss';
export type Weapon = 'greatsword' | 'twin' | 'hammer' | 'spear' | 'bow';
export type MusicCue = 'title' | 'home' | 'battle' | 'battle_action' | 'boss' | 'boss_p2';
export type Stinger = 'victory' | 'defeat' | 'discovery' | 'logo';

const CUE_FILE: Record<string, string> = {
  title: 'mus_title', home: 'mus_home', menu: 'mus_home', battle: 'mus_battle_plan', battle_plan: 'mus_battle_plan',
  battle_action: 'mus_battle_action', elite: 'mus_battle_action', boss: 'mus_boss', boss_p2: 'mus_boss_p2',
};
const MUSIC_LEVEL = 0.62;   // music bus headroom relative to the user's slider
const XFADE = 1.4;          // seconds, loop → loop
const DEBOUNCE_MS = 220;    // ignore cue flapping during quick screen hops
const DUCK_DB = -7;

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let musicBus: GainNode | null = null;
let musicDuck: GainNode | null = null;
let stingerBus: GainNode | null = null;
let sfxBus: GainNode | null = null;
let uiBus: GainNode | null = null;
let voBus: GainNode | null = null;
let voDuck: GainNode | null = null;     // music dips here while a voice line plays, independent of the gameplay ducking
let voVol = 0.9;
let sfxVol = 0.8;
let musicVol = 0.6;
let noiseBuf: AudioBuffer | null = null;
let verbSend: GainNode | null = null;   // short room tail shared by impacts
let impactBus: GainNode | null = null;  // trim + fast limiter so stacked impact layers never clip

const buffers = new Map<string, AudioBuffer>();
const loading = new Map<string, Promise<AudioBuffer | null>>();

/** Seconds of encoder silence at the head of a decoded one-shot (some decoders keep it): skipped, so a hit lands on its frame. */
const leads = new Map<string, number>();
function leadIn(buf: AudioBuffer): number {
  const d = buf.getChannelData(0), end = Math.min(d.length, Math.floor(buf.sampleRate * 0.08));
  let i = 0;
  while (i < end && Math.abs(d[i]) < 0.006) i++;
  return i >= end ? 0 : Math.max(0, i / buf.sampleRate - 0.002);
}

/** Bytes of an audio file: read lazily from its inline data block in single-file builds, otherwise fetched. */
async function audioBytes(name: string): Promise<ArrayBuffer | null> {
  if (SINGLE) {
    await new Promise<void>((r) => setTimeout(r, 0));          // never decode inside the caller's task (a tap)
    return inlineBytes('audio/' + name)?.buffer ?? null;
  }
  const res = await fetch(`./assets/audio/${name}.mp3`);
  return res.ok ? res.arrayBuffer() : null;
}

function load(file: string, dir = ''): Promise<AudioBuffer | null> {
  const hit = loading.get(file);
  if (hit) return hit;
  const p = (async () => {
    if (!ctx) return null;
    try {
      const data = await audioBytes(`${dir}${file}`);
      if (!data) return null;
      const buf = await new Promise<AudioBuffer>((ok, bad) => ctx!.decodeAudioData(data, ok, bad));
      buffers.set(file, buf);
      if (dir) leads.set(file, leadIn(buf));
      return buf;
    } catch { return null; }
  })();
  loading.set(file, p);
  return p;
}

// ---------------- setup ----------------
/** Decode the SFX samples one per idle slice (the tap-critical ones first) so the first tap never pays for all of them. */
function queueSfxDecode(): void {
  const first = /sfx_(impact|hit_|block|clear|shatter|glass|ui_back|invalid|equip)/;
  const files = [...SFX_FILES].sort((a, b) => Number(first.test(b)) - Number(first.test(a)));
  const ric = (window as unknown as { requestIdleCallback?: (f: () => void, o: { timeout: number }) => number }).requestIdleCallback;
  const next = () => {
    const f = files.shift();
    if (!f || !ctx) return;
    void load(f, 'sfx/').then(() => { if (ric) ric(next, { timeout: 1500 }); else setTimeout(next, 60); });
  };
  setTimeout(next, 0);
}

/** Last stage: straight through up to 0.8, then a smooth bend that never reaches full scale. Stacked hits cannot clip, and it adds no delay. */
function softCeiling(c: AudioContext): AudioNode {
  const n = 4097, curve = new Float32Array(n), range = 3;
  for (let i = 0; i < n; i++) {
    const x = ((i / (n - 1)) * 2 - 1) * range, a = Math.abs(x);
    curve[i] = a <= 0.8 ? x : Math.sign(x) * (0.8 + 0.18 * Math.tanh((a - 0.8) / 0.18));
  }
  const pre = c.createGain(); pre.gain.value = 1 / range;
  const sh = c.createWaveShaper(); sh.curve = curve;
  pre.connect(sh); sh.connect(c.destination);
  return pre;
}

export function unlockAudio(): void {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume().catch(() => undefined); return; }
  try {
    const AC = (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext);
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0.92; master.connect(softCeiling(ctx));
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12; comp.knee.value = 8; comp.ratio.value = 3; comp.attack.value = 0.004; comp.release.value = 0.18;
    comp.connect(master);
    musicBus = ctx.createGain(); musicBus.gain.value = musicVol * MUSIC_LEVEL; musicBus.connect(comp);
    musicDuck = ctx.createGain(); musicDuck.gain.value = 1;
    voDuck = ctx.createGain(); voDuck.gain.value = 1; musicDuck.connect(voDuck); voDuck.connect(musicBus);
    voBus = ctx.createGain(); voBus.gain.value = voVol; voBus.connect(comp);
    stingerBus = ctx.createGain(); stingerBus.gain.value = musicVol * MUSIC_LEVEL; stingerBus.connect(comp);
    sfxBus = ctx.createGain(); sfxBus.gain.value = sfxVol; sfxBus.connect(comp);
    uiBus = ctx.createGain(); uiBus.gain.value = sfxVol * 0.85; uiBus.connect(comp);
    // The noise table and the room tail are 20-30 ms of sample filling each on a phone: build them just after the tap
    // returns (tone-only SFX such as the tap itself need neither), then queue the sample decodes.
    const c0 = ctx;
    setTimeout(() => {
      if (ctx !== c0) return;
      const nb = c0.createBuffer(1, Math.floor(c0.sampleRate * 0.5), c0.sampleRate);
      fillNoise(nb.getChannelData(0));
      noiseBuf = nb;
      setTimeout(() => { if (ctx === c0 && sfxBus) buildVerb(c0, sfxBus); }, 0);
    }, 0);
    queueSfxDecode();
    if (wanted) requestCue(wanted, true);
  } catch { ctx = null; }
}

export function setVolumes(music: number, sfxV: number): void {
  musicVol = music; sfxVol = sfxV;
  if (!ctx) return;
  const t = ctx.currentTime;
  musicBus?.gain.setTargetAtTime(music * MUSIC_LEVEL, t, 0.05);
  stingerBus?.gain.setTargetAtTime(music * MUSIC_LEVEL, t, 0.05);
  sfxBus?.gain.setTargetAtTime(sfxV, t, 0.03);
  uiBus?.gain.setTargetAtTime(sfxV * 0.85, t, 0.03);
}

/** Voice volume (0 = off). Its own setting, separate from music and effects. */
export function setVoiceVolume(v: number): void {
  voVol = Math.max(0, Math.min(1, v));
  if (voVol <= 0) voStop();
  if (ctx) voBus?.gain.setTargetAtTime(voVol, ctx.currentTime, 0.03);
}

/** True once a gesture has created the context and it is running (so a cinematic can schedule a sting against its clock). */
export function audioUnlocked(): boolean { return !!ctx && ctx.state === 'running'; }
export function suspendAudio(): void { ctx?.suspend().catch(() => undefined); }
export function resumeAudio(): void { ctx?.resume().catch(() => undefined); }

// ---------------- adaptive music ----------------
interface Voice { file: string; src: AudioBufferSourceNode; gain: GainNode; startedAt: number }
let current: Voice | null = null;
let wanted = '';            // file the game wants looping
let debounce = 0;
let stingerUntil = 0;       // ctx time until which loop changes wait
let musicToken = 0;

/** Request a music cue. Accepts cue names (title, home, battle, battle_action, boss, boss_p2) and legacy names (menu). */
export function playMusic(track: MusicCue | 'menu' | string): void {
  const file = CUE_FILE[track] ?? (track.startsWith('mus_') ? track : 'mus_home');
  wanted = file;
  if (!ctx) return;
  requestCue(file, false);
}

/** Boss phase two: swap the boss loop for its escalated variant on the next beat. */
export function bossPhase(): void { if (wanted === 'mus_boss') playMusic('boss_p2'); }

function requestCue(file: string, immediate: boolean): void {
  clearTimeout(debounce);
  const go = () => {
    if (!ctx) return;
    const wait = stingerUntil - ctx.currentTime;
    if (wait > 0.05) { debounce = window.setTimeout(go, wait * 1000); return; }
    void startLoop(file);
  };
  if (immediate) go(); else debounce = window.setTimeout(go, DEBOUNCE_MS);
}

/** Next beat of the playing loop at or after `from` (ctx time), capped at one bar ahead. */
function nextBoundary(v: Voice, from: number): number {
  const m = MUSIC_META[v.file];
  if (!m) return from;
  const beat = 60 / m.bpm;
  const pos = from - v.startedAt;
  const next = Math.ceil(pos / beat) * beat;
  return Math.min(v.startedAt + next, from + beat * 4);
}

async function startLoop(file: string): Promise<void> {
  if (!ctx || !musicDuck) return;
  if (current && current.file === file) return;
  const token = ++musicToken;
  const buf = buffers.get(file) ?? await load(file);
  if (!buf || !ctx || !musicDuck || token !== musicToken || wanted !== file) return;
  const m = MUSIC_META[file];
  const now = ctx.currentTime + 0.03;
  const at = current ? nextBoundary(current, now) : now;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const offset = m?.loop ? m.loopStart : 0;
  if (m?.loop) { src.loop = true; src.loopStart = m.loopStart; src.loopEnd = m.loopEnd; }
  const gain = ctx.createGain();
  gain.gain.value = 0;
  src.connect(gain); gain.connect(musicDuck);
  src.start(at, offset);
  const fade = current ? XFADE : 0.9;
  gain.gain.setValueCurveAtTime(curve(true), at, fade);
  if (current) {
    const old = current;
    const g = old.gain.gain, v = g.value;
    g.cancelScheduledValues(ctx.currentTime);
    g.setValueAtTime(v, ctx.currentTime);
    try { g.setValueCurveAtTime(curve(false, v), at, XFADE); } catch { g.setValueAtTime(v, at); g.linearRampToValueAtTime(0, at + XFADE); }
    old.src.stop(at + XFADE + 0.05);
  }
  // startedAt is the ctx time at which musical beat 0 (loopStart) plays
  current = { file, src, gain, startedAt: at };
  trimMusic(at - ctx.currentTime + XFADE + 0.2);
}

const LOOP_FILES = new Set(Object.values(CUE_FILE));
/** Keep decoded loops for the playing cue and the one wanted next only (each is tens of MB decoded); the rest reload on demand. */
function trimMusic(afterSec: number): void {
  window.setTimeout(() => {
    for (const f of [...buffers.keys()]) {
      if (LOOP_FILES.has(f) && f !== current?.file && f !== wanted) { buffers.delete(f); loading.delete(f); }
    }
  }, Math.max(0, afterSec) * 1000);
}

/** Equal-power fade curve. */
function curve(up: boolean, from = 1): Float32Array {
  const n = 32, c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = i / (n - 1);
    c[i] = up ? Math.sin(x * Math.PI / 2) : from * Math.cos(x * Math.PI / 2);
  }
  return c;
}

function stopLoop(release: number): void {
  if (!ctx || !current) return;
  const v = current; current = null; musicToken++;
  const t = ctx.currentTime;
  v.gain.gain.cancelScheduledValues(t);
  v.gain.gain.setValueAtTime(v.gain.gain.value, t);
  v.gain.gain.linearRampToValueAtTime(0, t + release);
  v.src.stop(t + release + 0.05);
}

/** One-shot musical stinger. Victory/defeat end the loop; discovery/logo duck it. */
export function stinger(name: Stinger): void {
  if (!ctx || !stingerBus) return;
  const file = `mus_${name}`;
  const fire = (buf: AudioBuffer | null) => {
    if (!ctx || !stingerBus) return;
    if (!buf) { synthStinger(name); return; }
    const t = ctx.currentTime + 0.02;
    const src = ctx.createBufferSource(); src.buffer = buf; src.connect(stingerBus); src.start(t);
    const len = buf.duration;
    stingerUntil = Math.max(stingerUntil, t + len - 0.6);
    if (name === 'victory' || name === 'defeat') { stopLoop(0.5); }
    else duck(len, -10);
  };
  const buf = buffers.get(file);
  if (buf) fire(buf); else void load(file).then(fire);
}

function synthStinger(name: Stinger): void {
  if (name === 'victory') { [523.25, 659.25, 783.99].forEach((f, i) => tone(f, 0.25, 'triangle', 0.16, i * 0.12)); tone(1046.5, 0.8, 'triangle', 0.16, 0.36); }
  else if (name === 'defeat') [392, 349.23, 311.13, 261.63].forEach((f, i) => tone(f, 0.4, 'sine', 0.14, i * 0.18));
  else [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, 0.5, 'triangle', 0.13, i * 0.07));
}

/** Pull the music down for `hold` seconds so a critical cue reads clearly. */
export function duck(hold = 0.35, db = DUCK_DB): void {
  if (!ctx || !musicDuck) return;
  const t = ctx.currentTime, g = musicDuck.gain;
  const to = Math.pow(10, db / 20);
  g.cancelScheduledValues(t);
  g.setValueAtTime(g.value, t);
  g.linearRampToValueAtTime(Math.min(g.value, to), t + 0.04);
  g.setValueAtTime(Math.min(g.value, to), t + 0.04 + hold);
  g.linearRampToValueAtTime(1, t + 0.04 + hold + 0.6);
}

// ---------------- samples ----------------
interface SampleOpt { rate?: number; vary?: number; gain?: number; bus?: 'sfx' | 'ui'; max?: number; at?: number }
const active = new Map<string, number>();
const lastAt = new Map<string, number>();
let voices = 0;
const MAX_VOICES = 18;
const RETRIGGER = 0.035;

/** Play a decoded sample; false if it isn't ready (caller falls back to synthesis). */
function sample(file: string, o: SampleOpt = {}): boolean {
  if (!ctx || !sfxBus || !uiBus) return false;
  const buf = buffers.get(file);
  if (!buf) return false;
  const t = ctx.currentTime;
  if (t - (lastAt.get(file) ?? -1) < RETRIGGER) return true;           // swallow machine-gun retriggers
  if ((active.get(file) ?? 0) >= (o.max ?? 3) || voices >= MAX_VOICES) return true;
  lastAt.set(file, t);
  const src = ctx.createBufferSource(); src.buffer = buf;
  const vary = o.vary ?? 0;
  src.playbackRate.value = (o.rate ?? 1) * (1 + (Math.random() * 2 - 1) * vary);
  const g = ctx.createGain(); g.gain.value = o.gain ?? 1;
  src.connect(g); g.connect(o.bus === 'ui' ? uiBus : sfxBus);
  active.set(file, (active.get(file) ?? 0) + 1); voices++;
  src.onended = () => { active.set(file, (active.get(file) ?? 1) - 1); voices--; g.disconnect(); };
  src.start(t + (o.at ?? 0), leads.get(file) ?? 0);
  return true;
}

/** Recorded body per weapon: file and playback rate (a hammer is the same blow, far lower). */
const HIT: Record<Weapon, [string, number]> = {
  greatsword: ['sfx_impact_a', 0.92], twin: ['sfx_hit_twin', 1], hammer: ['sfx_impact_b', 0.66], spear: ['sfx_hit_spear', 1.1], bow: ['sfx_hit_bow', 1],
};

/** Weapon-specific impact: a recorded hit underneath, a layered synthesized impact on top. */
export function sfxHit(weapon: Weapon | string, quality: 'miss' | 'good' | 'perfect' = 'good'): void {
  if (!ctx) return;
  const [f, rate] = HIT[weapon as Weapon] ?? HIT.greatsword;
  sample(f, { rate, vary: 0.05, gain: quality === 'miss' ? 0.45 : quality === 'perfect' ? 0.8 : 0.65, max: 2 });
  if (quality === 'perfect' && f !== 'sfx_impact_b') sample('sfx_impact_b', { rate: 0.85, vary: 0.04, gain: 0.5, max: 1 });   // a second, deeper crunch under a Perfect
  impactHit(weapon, quality);
}

// ---------------- synthesis helpers ----------------
function tone(freq: number, dur: number, type: OscillatorType, vol: number, at = 0, glideTo?: number, attack = 0.005, bus?: GainNode | null): void {
  const out = bus ?? sfxBus;
  if (!ctx || !out) return;
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(out);
  o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur: number, vol: number, freq: number, q = 1, at = 0, type: BiquadFilterType = 'bandpass', sweepTo?: number): void {
  if (!ctx || !sfxBus || !noiseBuf) return;
  const t = ctx.currentTime + at;
  const s = ctx.createBufferSource(); s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
  if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(sfxBus);
  s.start(t); s.stop(t + dur + 0.02);
}

// ---------------- impact engine ----------------
// Hits are built from layers so each one has weight and a material: a pitch-dropping body thump, a bright crack, a
// gritty crunch (noise through a soft clipper), a metallic ring (inharmonic partials), and a short room tail.
const GRIT = (() => {
  const n = 1024, c = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(x * 4) / Math.tanh(4); }
  return c;
})();

/** White noise from a xorshift generator (several times faster than Math.random on phones). */
function fillNoise(d: Float32Array): void {
  let x = (Math.random() * 0xffffffff) | 1;
  for (let i = 0; i < d.length; i++) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; d[i] = (x | 0) / 2147483648; }
}

function buildVerb(c: BaseAudioContext, bus: AudioNode): GainNode {
  const len = Math.floor(c.sampleRate * 0.42);
  const ir = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    fillNoise(d);
    for (let i = 0; i < len; i++) { const k = 1 - i / len; d[i] *= k * k * k; }
  }
  const conv = c.createConvolver(); conv.buffer = ir;
  const send = c.createGain(); send.gain.value = 0.7;
  const ret = c.createGain(); ret.gain.value = 0.5;
  send.connect(conv); conv.connect(ret); ret.connect(bus);
  verbSend = send;
  const lim = c.createDynamicsCompressor();
  lim.threshold.value = -10; lim.knee.value = 6; lim.ratio.value = 12; lim.attack.value = 0.001; lim.release.value = 0.1;
  const trim = c.createGain(); trim.gain.value = 0.95;
  trim.connect(lim); lim.connect(bus);
  impactBus = trim;
  return send;
}

function toBus(node: AudioNode, wet = 0.15): void {
  if (!ctx || !sfxBus) return;
  node.connect(impactBus ?? sfxBus);
  if (verbSend && wet > 0) { const w = ctx.createGain(); w.gain.value = wet; node.connect(w); w.connect(verbSend); }
}

/** Sine body with a fast pitch drop: the "weight" of a hit. */
function thump(at: number, f: number, dur: number, vol: number, to = 0.3): void {
  if (!ctx) return;
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(f, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(24, f * to), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol * 0.42, t + 0.004);   // sub body: felt on good speakers, absent on phones
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); toBus(g, 0.04);
  o.start(t); o.stop(t + dur + 0.03);
  // Phone speakers cannot reproduce the sub body, so a falling triangle two and a bit octaves up carries the weight.
  if (f >= 60) {
    const h = ctx.createOscillator(), hg = ctx.createGain(), d2 = dur * 0.65;
    h.type = 'triangle';
    h.frequency.setValueAtTime(f * 3.4, t);
    h.frequency.exponentialRampToValueAtTime(Math.max(80, f * 3.4 * to), t + d2);
    hg.gain.setValueAtTime(0.0001, t);
    hg.gain.exponentialRampToValueAtTime(vol * 0.9, t + 0.004);
    hg.gain.exponentialRampToValueAtTime(0.0001, t + d2);
    h.connect(hg); toBus(hg, 0.05);
    h.start(t); h.stop(t + d2 + 0.03);
  }
}

/** Filtered noise burst (crack, crunch, slash, rumble). `grit` runs it through a soft clipper first. */
function burst(at: number, dur: number, vol: number, type: BiquadFilterType, f0: number, f1: number, q: number, grit = false, wet = 0.15): void {
  if (!ctx || !noiseBuf) return;
  const t = ctx.currentTime + at;
  const s = ctx.createBufferSource(); s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.003);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f);
  if (grit) { const w = ctx.createWaveShaper(); w.curve = GRIT; f.connect(w); w.connect(g); } else f.connect(g);
  toBus(g, wet);
  s.start(t, Math.random() * 0.12); s.stop(t + dur + 0.03);
}

/** Metallic ring: inharmonic partials that decay faster the higher they are. */
function ring(at: number, base: number, vol: number, dur: number, ratios: number[] = [1, 2.76, 5.4, 8.93]): void {
  if (!ctx) return;
  const t = ctx.currentTime + at;
  ratios.forEach((r, i) => {
    const o = ctx!.createOscillator(), g = ctx!.createGain();
    const d = dur / (1 + i * 0.7);
    o.type = 'sine'; o.frequency.value = base * r;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol / (1 + i * 0.8), t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g); toBus(g, 0.22);
    o.start(t); o.stop(t + d + 0.03);
  });
}

/** A short pained grunt: a falling saw through two vowel-like formants. */
function grunt(at: number, f0: number, vol: number, dur: number): void {
  if (!ctx) return;
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator(); o.type = 'sawtooth';
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f0 * 0.62, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  for (const [f1, f2, q, mix] of [[700, 480, 5, 1], [1150, 900, 6, 0.6]] as const) {
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = q;
    bp.frequency.setValueAtTime(f1, t); bp.frequency.exponentialRampToValueAtTime(f2, t + dur);
    const m = ctx.createGain(); m.gain.value = mix;
    o.connect(bp); bp.connect(m); m.connect(g);
  }
  toBus(g, 0.1);
  o.start(t); o.stop(t + dur + 0.03);
}

/** What a strike sounds like on the enemy, per weapon and timing quality. */
function impactHit(weapon: string, q: 'miss' | 'good' | 'perfect'): void {
  const p = (q === 'perfect' ? 1.2 : q === 'good' ? 0.95 : 0.7) * (weapon === 'hammer' ? 1.5 : 1);
  const j = 1 + (Math.random() * 2 - 1) * 0.06;
  // shared: the crunch of a blow landing
  burst(0.003, 0.13, 0.4 * p, 'bandpass', 1500 * j, 260, 0.9, true, 0.2);
  switch (weapon) {
    case 'hammer':
      thump(0, 96 * j, 0.42, 0.7 * p, 0.3);
      thump(0.01, 52, 0.5, 0.3 * p, 0.55);
      burst(0, 0.2, 0.5 * p, 'bandpass', 650, 320, 1.1, true, 0.2);       // mid slap that survives small speakers
      burst(0, 0.14, 0.55 * p, 'bandpass', 700, 180, 0.8, true, 0.25);
      burst(0.01, 0.36, 0.3 * p, 'lowpass', 420, 70, 0.7, false, 0.3);
      ring(0, 210 * j, 0.14 * p, 0.35, [1, 2.4, 4.1]);
      [0.05, 0.1, 0.16].forEach((d) => burst(d, 0.03, 0.12 * p, 'highpass', 3200, 3200, 1, false, 0.1)); // debris
      break;
    case 'spear':
      burst(0, 0.085, 0.34 * p, 'bandpass', 1400, 6200, 1.6);            // thrust zip
      burst(0.055, 0.05, 0.5 * p, 'highpass', 2600, 2600, 1, true, 0.1);  // point strikes
      thump(0.05, 175 * j, 0.17, 0.5 * p, 0.4);
      ring(0.055, 1900 * j, 0.1 * p, 0.2, [1, 2.76]);
      break;
    case 'twin':
      for (const d of [0, 0.075]) {
        burst(d, 0.07, 0.3 * p, 'bandpass', 2600, 7600, 1.4);
        burst(d + 0.03, 0.05, 0.38 * p, 'highpass', 2200, 2200, 1, true, 0.1);
        thump(d + 0.03, 190 * j * (d ? 1.08 : 1), 0.13, 0.38 * p, 0.4);
        ring(d + 0.03, 2300 * j * (d ? 1.1 : 1), 0.08 * p, 0.16, [1, 2.76]);
      }
      break;
    case 'bow':
      tone(jitter(310), 0.2, 'triangle', 0.13 * p, 0, 150);               // string
      burst(0.03, 0.06, 0.5 * p, 'highpass', 1300, 1300, 1, true, 0.12);  // thwack
      thump(0.03, 130 * j, 0.15, 0.55 * p, 0.4);
      ring(0.035, 1500 * j, 0.06 * p, 0.14, [1, 3.1]);
      break;
    default: // greatsword: slash, bite, ring
      burst(0, 0.09, 0.4 * p, 'bandpass', 2200, 7200, 1.2);              // blade through air
      burst(0.05, 0.06, 0.5 * p, 'highpass', 1800, 1800, 1, true, 0.1);
      thump(0.05, 140 * j, 0.24, 0.65 * p, 0.35);
      ring(0.05, 1150 * j, 0.18 * p, 0.42);
  }
  if (q !== 'miss') grunt(0.07, 128 * j, 0.1 * p, 0.2);
  if (q === 'perfect') {
    // critical: a deep boom, a bell and a bright upward shimmer
    thump(0.02, 66, 0.6, 0.85, 0.6);
    ring(0.04, 1568, 0.14, 0.7, [1, 1.5, 2.0, 3.0]);
    burst(0.05, 0.28, 0.14, 'highpass', 4200, 9000, 1.2, false, 0.35);
    duck(0.35, -9);
  }
}

/** The hero taking a hit: heavier and lower than a strike, with armor clang and a grunt. `power` is 0..1. */
function hurtHit(power = 0.6): void {
  const p = 1.05 + Math.min(1, Math.max(0, power)) * 0.6;
  const j = 1 + (Math.random() * 2 - 1) * 0.05;
  thump(0, 92 * j, 0.36, 0.7 * p, 0.3);
  thump(0.01, 48, 0.46, 0.28 * p, 0.6);
  burst(0, 0.22, 0.5 * p, 'bandpass', 620, 300, 1.1, true, 0.2);       // mid slap that survives small speakers
  burst(0, 0.17, 0.52 * p, 'bandpass', 950, 170, 0.8, true, 0.25);   // crunch
  burst(0, 0.05, 0.45 * p, 'highpass', 2400, 2400, 1, true, 0.12);    // crack
  burst(0.01, 0.32, 0.3 * p, 'lowpass', 480, 75, 0.7, false, 0.3);   // whomp
  ring(0.005, 640 * j, 0.2 * p, 0.38, [1, 2.4, 4.1, 6.3]);            // armor clang
  grunt(0.05, 150 * j, 0.2 * p, 0.24);
  duck(0.25, -5);
}

/** Shield contact: bright clank plus a solid thud. */
function guardHit(perfect: boolean): void {
  const j = 1 + (Math.random() * 2 - 1) * 0.05;
  burst(0, 0.05, 0.4, 'highpass', 2800, 2800, 1, true, 0.12);
  ring(0, 1320 * j, perfect ? 0.22 : 0.16, perfect ? 0.6 : 0.34, [1, 2.76, 5.4]);
  thump(0, 150 * j, 0.16, perfect ? 0.5 : 0.4, 0.5);
  if (perfect) { ring(0.02, 1975, 0.1, 0.8, [1, 1.5, 2]); burst(0.03, 0.25, 0.12, 'highpass', 5000, 9000, 1.2, false, 0.3); }
}
const jitter = (f: number, amt = 0.04) => f * (1 + (Math.random() * 2 - 1) * amt);
const PENTA = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.5];

/** Oscillator voice routed through the impact bus (limiter + short room tail). */
function pv(freq: number, dur: number, type: OscillatorType, vol: number, at = 0, glideTo?: number, wet = 0.2, attack = 0.006): void {
  if (!ctx || !sfxBus) return;
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); toBus(g, wet);
  o.start(t); o.stop(t + dur + 0.03);
}
const semis = (f: number, n: number) => f * Math.pow(2, n / 12);
const MAJ = [0, 2, 4, 7, 9, 12, 14, 16];
/** Step of the five-note scale of the music that is playing (D or B minor, see sfx_ascend.ts), so effects sit in its key. */
const inKey = (step: number, base?: number) => keyNote(current?.file ?? wanted, step, base);
const D4 = 293.66;   // the home, title and discovery cues are in D: chests and level-ups answer in it

/** Lines cleared at once (1..4): a rising sweep and chime stack that gets brighter and heavier per line. */
function clearTier(n: number, step = 0): void {
  const k = Math.min(4, Math.max(1, Math.round(n)));
  // consecutive clears climb the scale of the track that is playing (step 0 = first clear, capped at 8 steps), so a streak
  // audibly rises and never fights the score
  const at = Math.min(8, Math.max(0, Math.round(step))) + k - 1, root = inKey(at);
  pv(root, 0.14 + 0.05 * k, k === 1 ? 'sine' : 'triangle', 0.09 + 0.02 * k, 0, root * 2, 0.15);
  for (let i = 0; i <= k; i++) pv(inKey(at + [0, 2, 3, 5, 7][i]), 0.28 + 0.09 * k, 'sine', 0.075 - i * 0.006, 0.03 + i * 0.045, undefined, 0.25);
  if (k >= 2) burst(0.02, 0.16 + 0.04 * k, 0.04 + 0.02 * k, 'highpass', 3000, 6500, 1, false, 0.25);
  if (k >= 3) for (let i = 0; i < 5; i++) pv(inKey(5 + ((i * 2) % 5), 1046.5), 0.22, 'sine', 0.04, 0.12 + i * 0.05, undefined, 0.35);   // sparkle
  if (k === 4) {
    burst(0.1, 0.6, 0.1, 'highpass', 4500, 9500, 1.2, false, 0.4);                                   // shimmer
    pv(inKey(5), 0.9, 'sine', 0.07, 0.1, undefined, 0.4); pv(inKey(8), 0.9, 'sine', 0.05, 0.12, undefined, 0.4);
    thump(0, 110, 0.4, 0.45, 0.4);                                                                   // low thump (carried by its upper harmonic on phones)
  }
  if (k >= 3) duck(0.3, -4);
}

/** Frostforge clear: the crystal blocks shatter. A glassy tinkle of high partials (brighter and longer per line) over a short icy hiss. */
function crystalShatter(n: number): void {
  const k = Math.min(4, Math.max(1, Math.round(n)));
  // recorded crystal, two takes, lower and fuller per line; the drawn tinkle below stays as its sparkle
  if (sample(Math.random() < 0.5 ? 'sfx_shatter_a' : 'sfx_shatter_b', { rate: 1.12 - 0.06 * k, vary: 0.05, gain: 0.3 + 0.12 * k, max: 2 }) && k < 3) return;
  burst(0, 0.09 + 0.03 * k, 0.05 + 0.015 * k, 'highpass', 5200, 8800, 0.9, false, 0.3);
  const base = [2637, 3136, 3520, 3951, 4699];
  for (let i = 0; i < 2 + k; i++) pv(jitter(base[(i * 3) % base.length]), 0.07 + 0.03 * k, 'sine', 0.028, 0.012 + i * 0.028, undefined, 0.35, 0.002);
}

/** Block set down: a body thump whose pitch falls and weight grows with the piece size (1..6+ cells), plus a stone click. */
function blockThud(cells: number): void {
  const k = Math.min(6, Math.max(1, Math.round(cells)));
  const f = 190 - k * 14;
  thump(0, f, 0.1 + k * 0.02, 0.2 + k * 0.05, 0.4);
  pv(jitter(f * 2.2), 0.07 + k * 0.01, 'triangle', 0.1, 0, f * 1.6, 0.08, 0.003);
  burst(0, 0.04 + k * 0.01, 0.07 + k * 0.01, 'bandpass', 2400 - k * 150, 900, 1.4, false, 0.1);
  pv(jitter(1900), 0.04, 'square', 0.03, 0.004, undefined, 0, 0.002);
}
/** Piece picked up from the tray: a short airy rise. */
function blockLift(): void {
  const f = inKey(Math.floor(Math.random() * 3), 392);      // three pitches, so picking up pieces never machine-guns one note
  pv(jitter(f, 0.01), 0.11, 'sine', 0.34, 0, f * 1.5, 0.1, 0.004); pv(f * 2, 0.07, 'triangle', 0.12, 0.012, undefined, 0.1, 0.003);
  burst(0, 0.05, 0.04, 'highpass', 3000, 5000, 1, false, 0.05);
}
/** Ghost snapped onto a spot that completes lines: a soft ascending sparkle (n = lines). */
function blockShimmer(n: number): void {
  const k = Math.min(4, Math.max(1, Math.round(n)));
  for (let i = 0; i <= k; i++) pv(semis(1318.5, MAJ[i * 2 % 8]), 0.12, 'sine', 0.05, i * 0.035, undefined, 0.25, 0.004);
}
/** Perfect board clear: a bright rising arpeggio over a shimmer and a low swell. */
function blockPerfect(): void {
  [0, 2, 3, 5, 7, 8].forEach((q, i) => pv(inKey(q), 0.5, 'triangle', 0.1, i * 0.07, undefined, 0.4));
  sample('sfx_shatter_a', { rate: 0.8, gain: 0.6, max: 1 });
  burst(0.05, 0.8, 0.09, 'highpass', 4000, 9000, 1.2, false, 0.4);
  thump(0, 90, 0.5, 0.5, 0.4);
  pv(inKey(10), 1.0, 'sine', 0.06, 0.4, undefined, 0.45);
  duck(0.5, -5);
}

/** Placement streak step: a short pluck that climbs a major pentatonic, capped at 8 steps. */
function comboTick(n: number): void {
  const step = Math.min(8, Math.max(1, Math.round(n)));
  const f = inKey(step - 1);
  pv(f, 0.14, 'triangle', 0.5, 0, f * 0.985, 0.12, 0.008);
  pv(f * 2, 0.09, 'sine', 0.2, 0, undefined, 0.12, 0.008);
  burst(0, 0.03, 0.08, 'highpass', 3500, 3500, 1, false, 0);
}

/** Boss phase change sting: a low swell with a falling dissonant bell and a rising noise sweep. */
function phaseSting(): void {
  pv(110, 0.9, 'sawtooth', 0.07, 0, 55, 0.2, 0.02);
  pv(311, 0.7, 'triangle', 0.1, 0, 233, 0.2, 0.02);
  thump(0, 100, 0.5, 0.5, 0.4);
  burst(0, 0.7, 0.16, 'bandpass', 300, 2600, 0.9, false, 0.3);
  ring(0.04, 330, 0.12, 0.9, [1, 1.414, 2.2, 3.7]);
  pv(1175, 0.5, 'sine', 0.06, 0.35, 880, 0.3);
  duck(0.8, -10);
}

/** Victory stars 1..3: a rising bell chime, each brighter. */
function starPop(n: number): void {
  const k = Math.min(3, Math.max(1, Math.round(n)));
  const f = [784, 987.77, 1318.5][k - 1];
  pv(f, 0.5, 'sine', 0.13, 0, undefined, 0.3, 0.004);
  pv(f * 2, 0.35, 'triangle', 0.05, 0, undefined, 0.3, 0.004);
  pv(f * 3, 0.22, 'sine', 0.03, 0.02, undefined, 0.3, 0.004);
  ring(0, f * 0.5, 0.05 + 0.02 * k, 0.5, [1, 2.76]);
  if (k === 3) { burst(0.03, 0.45, 0.07, 'highpass', 5000, 9000, 1.2, false, 0.4); pv(2093, 0.6, 'sine', 0.05, 0.08, undefined, 0.4); }
}

/** Chest landing by rarity: soft puff, bright chime, big bloom, huge reveal. */
function rarityBurst(rarity: string): void {
  const r = ['common', 'rare', 'epic', 'legendary', 'mythic'].indexOf(rarity.toLowerCase());
  const tier = r < 0 ? 0 : Math.min(3, r);
  if (r === 4) ubMythic(1);
  if (tier === 0) { pv(587.33, 0.3, 'triangle', 0.2, 0, 660, 0.2); pv(880, 0.34, 'sine', 0.12, 0.05, undefined, 0.25); burst(0, 0.12, 0.05, 'bandpass', 900, 1800, 1, false, 0.1); return; }
  const roots = [0, 440, D4 * 2, D4 * 2][tier];
  const notes = tier === 1 ? [0, 4, 7] : tier === 2 ? [0, 4, 7, 12] : [0, 4, 7, 12, 16];
  notes.forEach((s, i) => pv(semis(roots, s), 0.5 + tier * 0.15, i % 2 ? 'sine' : 'triangle', 0.1 - i * 0.008, i * 0.06, undefined, 0.3));
  ring(0, roots * 2, 0.06 + 0.03 * tier, 0.6 + tier * 0.3, [1, 2.76, 5.4]);
  burst(0.02, 0.3 + tier * 0.15, 0.06 + 0.02 * tier, 'highpass', 4000, 9500, 1.2, false, 0.4);
  if (tier >= 2) { thump(0, 120, 0.4, 0.4 + 0.1 * tier, 0.4); duck(0.5 + 0.3 * tier, -6); }
  if (tier === 2) { sample('sfx_glass', { rate: 0.85, gain: 0.4, max: 1 }); padSwell(0.02, [D4, semis(D4, 7), semis(D4, 12), semis(D4, 16)], 0.2, 1.1, 0.05); }
  if (tier === 3) {
    sample('sfx_ult_boom', { rate: 1.12, gain: 0.6, max: 1 });
    [0, 7, 12, 16].forEach((q) => brass(0.04, semis(D4 / 2, q), 1.7, 0.06)); padSwell(0.1, [D4, semis(D4, 7), semis(D4, 12), semis(D4, 16)], 0.4, 1.8, 0.05);
    for (let i = 0; i < 9; i++) pv(semis(D4 * 8, MAJ[(i * 3) % 8]), 0.35, 'sine', 0.032 * (1 - i / 12), 0.45 + i * 0.13, undefined, 0.45);
    thump(0.01, 70, 0.7, 0.5, 0.6); pv(semis(roots, 24), 1.1, 'sine', 0.05, 0.3, undefined, 0.45); ring(0.02, D4, 0.1, 1.4, [1, 2, 3, 4.2]);
  }
}

// ---------------- polish pass voices ----------------
/** Noise that builds instead of decaying: a filtered riser (peak at `dur`, then a short release). */
function riser(at: number, dur: number, vol: number, f0: number, f1: number, q = 1.2, type: BiquadFilterType = 'bandpass'): void {
  if (!ctx || !noiseBuf) return;
  const t = ctx.currentTime + at;
  const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
  const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + dur);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.06);
  s.connect(f); f.connect(g); toBus(g, 0.1);
  s.start(t); s.stop(t + dur + 0.1);
}
/** Detuned saw pair that climbs (lowpassed so the top opens as it rises): the body of a cinematic build. */
function riseTone(at: number, dur: number, vol: number, f0: number, f1: number): void {
  if (!ctx) return;
  const t = ctx.currentTime + at;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.8;
  lp.frequency.setValueAtTime(500, t); lp.frequency.exponentialRampToValueAtTime(5200, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + dur);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.05);
  lp.connect(g); toBus(g, 0.15);
  for (const det of [-7, 7]) {
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.detune.value = det;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    o.connect(lp); o.start(t); o.stop(t + dur + 0.1);
  }
}
/** The logo landing: weighty hit (carried by upper harmonics on phones), bell, and a rising sparkle shimmer. */
function logoHit(at: number): void {
  thump(at, 118, 0.7, 0.8, 0.35);
  thump(at + 0.01, 58, 0.8, 0.25, 0.6);
  burst(at, 0.22, 0.5, 'bandpass', 900, 250, 0.9, true, 0.25);
  burst(at, 0.06, 0.4, 'highpass', 2600, 2600, 1, true, 0.15);
  burst(at + 0.01, 0.5, 0.26, 'lowpass', 520, 90, 0.7, false, 0.35);
  ring(at + 0.005, 523.25, 0.16, 1.5, [1, 2.0, 2.76, 4.1, 5.4]);
  ring(at + 0.02, 1046.5, 0.1, 1.9, [1, 1.5, 2, 3]);
  // shimmer: an upward major-pentatonic scatter over a bright air sweep
  burst(at + 0.06, 1.1, 0.12, 'highpass', 4200, 9500, 1.1, false, 0.45);
  for (let i = 0; i < 7; i++) pv(semis(1568, MAJ[i]), 0.7 - i * 0.04, 'sine', 0.05, at + 0.12 + i * 0.065, undefined, 0.45, 0.004);
}
/** Low drone swell under the intro pre-roll: a sub fifth that opens a lowpass and swells into the hit, then falls away. */
function introDrone(lead: number): void {
  if (!ctx) return;
  const t = ctx.currentTime, end = t + lead + 0.9;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.7;
  lp.frequency.setValueAtTime(90, t); lp.frequency.exponentialRampToValueAtTime(700, t + lead);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.2, t + lead * 0.92);
  g.gain.exponentialRampToValueAtTime(0.0001, end);
  lp.connect(g); toBus(g, 0.3);
  for (const [f, det] of [[55, -4], [55, 5], [82.41, 0], [110, 3]] as Array<[number, number]>) {
    const o = ctx.createOscillator(); o.type = f > 100 ? 'triangle' : 'sawtooth'; o.frequency.value = f; o.detune.value = det;
    o.connect(lp); o.start(t); o.stop(end + 0.05);
  }
}
/** Returning players: a soft bell and a short rising shimmer (no slam), keyed to the small logo landing. */
function titleReturn(): void {
  thump(0, 96, 0.4, 0.4, 0.4);
  ring(0.005, 523.25, 0.1, 1.2, [1, 2.0, 2.76, 4.1]);
  ring(0.02, 1046.5, 0.05, 1.4, [1, 1.5, 2]);
  burst(0.04, 0.7, 0.06, 'highpass', 4200, 9000, 1.1, false, 0.4);
  for (let i = 0; i < 4; i++) pv(semis(1568, MAJ[i * 2 % 8]), 0.5 - i * 0.05, 'sine', 0.035, 0.1 + i * 0.07, undefined, 0.45, 0.004);
  duck(0.6, -4);
}
/** The pre-roll + hit of the current intro sting go through one gain so a skip can pull the pending hit and play its own. */
let stingGain: GainNode | null = null, stingHitAt = 0;
function introSting(lead: number): void {
  if (!ctx) return;
  const L = Math.max(0.05, Math.min(3.5, lead));
  const real = impactBus ?? sfxBus;
  const g = ctx.createGain(); g.gain.value = 0.7;   // headroom: the stacked hit peaked at 0.78-0.86 across renders (limiter-shaped)
  if (real) g.connect(real);
  const keep = impactBus;
  if (real) impactBus = g;
  try {
    if (L > 0.3) {
      introDrone(L);
      riseTone(0, L, 0.1, 196, 392);
      riseTone(0, L, 0.05, 293.66, 587.33);
      riser(0, L, 0.18, 350, 6200, 1.1);
      // heartbeat pulses accelerating into the hit
      for (let i = 0; i < 4; i++) { const d = L * (0.35 + i * 0.17); thump(d, 128, 0.2, 0.2 + i * 0.06, 0.5); }
      pv(semis(783.99, 0), L, 'triangle', 0.04, 0, semis(783.99, 12), 0.3, L * 0.9);
    }
    logoHit(L);
  } finally { impactBus = keep; }
  stingGain = g; stingHitAt = ctx.currentTime + L;
  duck(L + 1.2, -6);
}
/**
 * Schedule the intro sting so its hit lands exactly when `impactAt` (a performance.now() time) is on screen.
 * Uses the audio clock's output timestamp, so output latency is already accounted for. False when the context is not running.
 */
export function playIntroSting(impactAt: number): boolean {
  if (!ctx || ctx.state !== 'running') return false;
  let lead = (impactAt - performance.now()) / 1000 - Math.min(0.12, ctx.outputLatency || ctx.baseLatency || 0);
  try {
    const ts = ctx.getOutputTimestamp();
    if (ts.contextTime && ts.performanceTime) lead = ts.contextTime + (impactAt - ts.performanceTime) / 1000 - ctx.currentTime;
  } catch { /* older engines: the latency-corrected estimate above */ }
  if (lead < 0.05) { sfx('logoSlam'); return true; }
  sfx('introSting', { n: lead });
  return true;
}
/** Pull a pending intro sting (the hit has not sounded yet) so a skip can play the hit at once. True when something was cancelled. */
export function cancelSting(): boolean {
  if (!ctx || !stingGain || ctx.currentTime >= stingHitAt - 0.01) return false;
  const g = stingGain.gain, t = ctx.currentTime;
  g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.setTargetAtTime(0, t, 0.01);
  stingGain = null;
  return true;
}
/** Grade stamp: a punchy slap, bright ting and short sparkle. */
function perfectStamp(): void {
  thump(0, 160, 0.2, 0.7, 0.45);
  burst(0, 0.1, 0.4, 'bandpass', 1500, 400, 1, true, 0.2);
  burst(0.0, 0.04, 0.4, 'highpass', 3000, 3000, 1, true, 0.1);
  ring(0.015, 1568, 0.16, 0.7, [1, 2.76, 4.1]);
  pv(2349, 0.5, 'sine', 0.07, 0.06, undefined, 0.4); pv(3136, 0.4, 'sine', 0.045, 0.1, undefined, 0.4);
  burst(0.05, 0.3, 0.07, 'highpass', 5000, 9500, 1.1, false, 0.35);
  duck(0.3, -5);
}
/** Final blow on an enemy: crack, big body, shatter, falling tail. */
function koHit(): void {
  thump(0, 100, 0.55, 0.85, 0.3);
  thump(0.01, 54, 0.6, 0.28, 0.6);
  burst(0, 0.26, 0.55, 'bandpass', 800, 220, 0.9, true, 0.3);
  burst(0, 0.06, 0.5, 'highpass', 2400, 2400, 1, true, 0.15);
  burst(0.04, 0.5, 0.2, 'highpass', 3500, 9000, 1, true, 0.3);
  ring(0.01, 330, 0.16, 0.9, [1, 1.414, 2.2, 3.7]);
  pv(1175, 0.5, 'triangle', 0.07, 0.03, 330, 0.3);
  [0.12, 0.2, 0.3].forEach((d) => burst(d, 0.03, 0.12, 'highpass', 3600, 3600, 1, false, 0.1));   // falling shards
  duck(0.5, -7);
}
/** Start of a turn: a soft two-note horn-like call. */
function turnStart(): void {
  pv(392, 0.3, 'triangle', 0.1, 0, undefined, 0.25, 0.02);
  pv(587.33, 0.45, 'triangle', 0.1, 0.1, undefined, 0.25, 0.02);
  pv(1174.66, 0.35, 'sine', 0.035, 0.1, undefined, 0.3, 0.01);
  burst(0, 0.14, 0.05, 'bandpass', 800, 2400, 1, false, 0.1);
}
/** Next-piece chip sliding in: a tiny tick. */
/** Gem cleared: two bright glassy pings. */
function gemPop(): void { pv(jitter(1760), 0.18, 'sine', 0.09, 0, undefined, 0.3); pv(2637, 0.22, 'sine', 0.06, 0.06, undefined, 0.3); burst(0, 0.05, 0.05, 'highpass', 5000, 8000, 1, false, 0.1); }
/** Stone cracked by a clear: a gritty snap over a dull knock. */
function stoneCrack(): void { burst(0, 0.12, 0.16, 'bandpass', 1800, 700, 1.6, false, 0.05); thump(0, 140, 0.12, 0.3, 0.2); }
/** Stones dropped onto the board: heavy low knocks. */
function stoneDrop(): void { thump(0, 80, 0.3, 0.5, 0.3); burst(0.02, 0.14, 0.12, 'lowpass', 900, 300, 1, false, 0.1); thump(0.09, 95, 0.2, 0.35, 0.2); }
/** Row hexed: a falling, wavering violet tone. */
function hexSeal(): void { pv(659.25, 0.5, 'triangle', 0.07, 0, 392, 0.25, 0.02); pv(698.46, 0.5, 'sine', 0.05, 0.02, 415.3, 0.25, 0.02); }
/** Strike hits a barrier: a dull glassy thunk. */
function barrierHit(): void { pv(330, 0.2, 'triangle', 0.1, 0, 247, 0.15); burst(0, 0.08, 0.08, 'bandpass', 2600, 1800, 2, false, 0.1); }
/** Foe enrages: a low growl swell. */
function enrageRoar(): void { sample('sfx_boss_roar', { rate: 1.18, gain: 0.55, max: 1 }); pv(82.4, 0.6, 'sawtooth', 0.08, 0, 110, 0.2, 0.03); burst(0, 0.5, 0.12, 'lowpass', 500, 1400, 1, false, 0.3); duck(0.6, -6); }
/** Combo x3 payout: a quick rising triad. */
function comboPay(): void { [783.99, 987.77, 1174.66].forEach((f, i) => pv(f, 0.16, 'triangle', 0.08, i * 0.05, undefined, 0.2)); }
/** Near miss: a short soft falling blip. */
function nearMiss(): void { pv(523.25, 0.12, 'sine', 0.05, 0, 440, 0.1); }

function nextChip(): void {
  pv(920, 0.07, 'sine', 0.42, 0, 1380, 0.08, 0.004);
  burst(0, 0.025, 0.14, 'highpass', 4000, 4000, 1, false, 0);
}
/** Counting a number up: a rising plink per tick (n = tick index). */
function coinTick(n: number): void {
  const f = semis(1318.5, Math.min(14, Math.max(0, n)) * 1.2 % 19);
  pv(f, 0.09, 'square', 0.2, 0, undefined, 0.1, 0.003);
  pv(f * 2, 0.16, 'sine', 0.34, 0.005, undefined, 0.2, 0.003);
}
/** Reward claim: bright major arpeggio with a sparkle top. */
function claimSfx(): void {
  [0, 4, 7, 12].forEach((s, i) => { pv(semis(783.99, s), 0.45, i % 2 ? 'sine' : 'triangle', 0.11 - i * 0.008, i * 0.055, undefined, 0.3, 0.004); });
  sample('sfx_coins', { vary: 0.05, gain: 0.32, max: 1 });
  ring(0, 1568, 0.08, 0.6, [1, 2.76, 5.4]);
  burst(0.05, 0.35, 0.07, 'highpass', 5000, 9500, 1.2, false, 0.4);
  for (let i = 0; i < 4; i++) pv(semis(2093, MAJ[(i * 3) % 8]), 0.2, 'sine', 0.035, 0.18 + i * 0.05, undefined, 0.4);
}
/** Level up: a rising fanfare with a bell and a wide shimmer. */
function levelUp(): void {
  [0, 4, 7, 12, 16].forEach((s, i) => pv(semis(523.25, s), 0.45 + i * 0.05, 'triangle', 0.11, i * 0.085, undefined, 0.3, 0.006));
  pv(semis(523.25, 19), 1.2, 'sine', 0.09, 0.45, undefined, 0.4, 0.01);
  pv(semis(523.25, 24), 1.4, 'sine', 0.06, 0.47, undefined, 0.45, 0.01);
  ring(0.4, 1046.5, 0.12, 1.4, [1, 2, 3, 4.2]);
  thump(0.4, 130, 0.35, 0.4, 0.45);
  burst(0.42, 0.9, 0.09, 'highpass', 4200, 9500, 1.1, false, 0.45);
  for (let i = 0; i < 6; i++) pv(semis(2093, MAJ[i]), 0.35, 'sine', 0.04, 0.55 + i * 0.06, undefined, 0.45);
  duck(1.4, -7);
}
/** Daily streak flame: a woosh of fire with a crackle; pitch climbs with the streak (n). */
function streakFlame(n: number): void {
  const k = Math.min(10, Math.max(1, n));
  riser(0, 0.22, 0.22, 500, 2600 + k * 160, 0.9);
  burst(0.2, 0.4, 0.14, 'bandpass', 1800, 700, 0.7, true, 0.2);
  pv(semis(392, k * 1.5), 0.4, 'triangle', 0.09, 0.1, semis(392, k * 1.5 + 5), 0.25, 0.04);
  for (let i = 0; i < 4; i++) burst(0.25 + i * 0.07, 0.025, 0.12, 'highpass', 3000 + Math.random() * 2000, 3000, 1, false, 0.05);
  pv(semis(1046.5, k % 8), 0.4, 'sine', 0.05, 0.28, undefined, 0.4);
}
/** Daily claim: bell chord plus a coin shower. */
function dailyClaim(): void {
  [0, 7, 12].forEach((s, i) => ring(i * 0.06, semis(659.25, s), 0.1, 1.3, [1, 2, 3, 4.2]));
  [0, 4, 7, 12, 16].forEach((s, i) => pv(semis(783.99, s), 0.5, 'triangle', 0.09, 0.02 + i * 0.06, undefined, 0.3));
  for (let i = 0; i < 7; i++) { pv(semis(1568, MAJ[i % 8]), 0.12, 'square', 0.03, 0.25 + i * 0.045, undefined, 0.2); pv(semis(2093, MAJ[(i + 2) % 8]), 0.2, 'sine', 0.04, 0.26 + i * 0.045, undefined, 0.3); }
  burst(0.1, 0.6, 0.08, 'highpass', 4500, 9500, 1.2, false, 0.4);
  duck(0.9, -6);
}
/** A chest rattling before it opens: three knocks with clinks. */
function chestShake(): void {
  [0, 0.11, 0.2].forEach((d, i) => {
    thump(d, 150 - i * 8, 0.12, 0.35, 0.5);
    burst(d, 0.08, 0.22, 'bandpass', 700 + i * 120, 400, 1.3, true, 0.1);
    ring(d + 0.01, 1900 + i * 140, 0.05, 0.14, [1, 2.76]);
  });
}
/** Page flip: dry paper swish, then a flick. */
function pageFlip(): void {
  burst(0, 0.16, 0.2, 'bandpass', 1500, 5200, 0.8, false, 0.05);
  burst(0.12, 0.05, 0.1, 'highpass', 3500, 3500, 1, false, 0.05);
}
/** Confetti cannon: pop, air burst and tinkling falling bits. */
function confetti(): void {
  thump(0, 190, 0.14, 0.5, 0.4);
  burst(0, 0.05, 0.4, 'highpass', 2500, 2500, 1, true, 0.15);
  burst(0.02, 0.45, 0.14, 'bandpass', 3000, 7500, 0.8, false, 0.3);
  for (let i = 0; i < 9; i++) pv(semis(1568, MAJ[(i * 3) % 8]) * (1 + Math.random() * 0.02), 0.18, 'sine', 0.03, 0.08 + i * 0.05 + Math.random() * 0.02, undefined, 0.4);
  [0.15, 0.25, 0.33].forEach((d) => burst(d, 0.03, 0.08, 'highpass', 4500, 4500, 1, false, 0.1));
}

// ---------------- chest unboxing voices ----------------
const UB_TIER: Record<string, number> = { common: 0, rare: 1, epic: 2, legendary: 3, mythic: 4 };
/** A synth brass note: two detuned saws through a lowpass that opens on the attack (fanfare body). */
function brass(at: number, f: number, dur: number, vol: number): void {
  if (!ctx) return;
  const t = ctx.currentTime + at;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 1.1;
  lp.frequency.setValueAtTime(380, t); lp.frequency.exponentialRampToValueAtTime(3200, t + 0.09); lp.frequency.exponentialRampToValueAtTime(900, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.05);
  g.gain.setValueAtTime(vol * 0.8, t + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  lp.connect(g); toBus(g, 0.25);
  for (const det of [-6, 6]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.detune.value = det; o.frequency.value = f; o.connect(lp); o.start(t); o.stop(t + dur + 0.05); }
}
/** Slow-attack choir-like pad: detuned triangles with a gentle lowpass, swelling to `at + swell`. */
function padSwell(at: number, freqs: number[], swell: number, hold: number, vol: number): void {
  if (!ctx) return;
  const t = ctx.currentTime + at;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200; lp.Q.value = 0.5;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + swell); g.gain.exponentialRampToValueAtTime(0.0001, t + swell + hold);
  lp.connect(g); toBus(g, 0.3);
  freqs.forEach((f) => { for (const det of [-9, 9]) { const o = ctx!.createOscillator(); o.type = 'triangle'; o.detune.value = det; o.frequency.value = f; o.connect(lp); o.start(t); o.stop(t + swell + hold + 0.05); } });
}
/**
 * Charge: accelerating rattle + a riser; the tier shows up in the last third as the "tell". `ms` is the charge length.
 * Built in two halves (part 0 at the tap, part 1 about 40% in) so no single frame creates every audio node.
 */
function ubCharge(ms: number, rarity: string, part: number): void {
  const tier = UB_TIER[rarity] ?? 0, dur = ms / 1000, base = dur * 0.4;
  let t = 0, gap = 0.22, i = 0;
  while (t < dur * 0.92 && i < 18) {
    const k = t / dur;
    if ((part === 0) === (t < base)) {
      const at = part === 0 ? t : t - base;
      burst(at, 0.07, 0.04 + 0.08 * k, 'bandpass', 700 + 900 * k, 420, 1.3, true, 0.08);
      if (i % 3 === 1) ring(at + 0.01, 1700 + 900 * k, 0.025 + 0.03 * k, 0.12, [1, 2.76]);
    }
    t += gap; gap = Math.max(0.07, gap * 0.88); i++;
  }
  if (part === 0) {
    riseTone(0, dur * 0.95, 0.028 + 0.012 * tier, 90, 300 + tier * 140);
    if (tier >= 1) riser(dur * 0.4, dur * 0.55, 0.05 + 0.02 * tier, 1200, 8000, 1.4, 'highpass');
    return;
  }
  const tell = dur * 0.62 - base;
  if (tier === 1) { pv(1568, 0.5, 'sine', 0.06, tell, undefined, 0.35); pv(2093, 0.4, 'sine', 0.035, tell + 0.08, undefined, 0.35); }
  if (tier === 2) padSwell(tell - 0.1, [220, 329.63, 440, 554.37], dur - tell - base, 0.4, 0.045);
  if (tier >= 3) { padSwell(tell - 0.15, [196, 293.66, 392, 493.88, 587.33], dur - tell - base, 0.5, 0.05); ring(tell, 392, 0.08, 1.2, [1, 2, 3.01]); }
}
/**
 * The Mythic tear: the legendary tell breaks. A sub drop, a reversed-feeling noise swell, a glassy Lydian shimmer
 * and a two-choir aurora pad (crimson low, cyan high) that hangs over the reveal.
 */
function ubMythic(part: number): void {
  if (part === 1) {
    // crystalline aurora tail, a beat after the burst
    for (let i = 0; i < 12; i++) pv(semis(1174.66, [0, 6, 11, 14, 18, 23][i % 6]) * (1 + Math.random() * 0.006), 0.5, 'sine', 0.04 * (1 - i / 16), 0.2 + i * 0.12, undefined, 0.5);
    padSwell(0.1, [146.83, 220, 277.18, 415.3, 554.37, 830.61], 0.6, 2.6, 0.05);
    return;
  }
  thump(0, 52, 1.2, 1.0, 0.6); thump(0.02, 38, 1.4, 0.6, 0.7);
  riser(0, 0.55, 0.09, 300, 12000, 1.6, 'bandpass');
  burst(0.5, 0.6, 0.22, 'highpass', 1800, 11000, 1, true, 0.4);
  ring(0.52, 293.66, 0.14, 2.4, [1, 2, 3.01, 4.2, 5.4]);
  [0, 6, 11, 18].forEach((n, i) => brass(0.55 + i * 0.05, semis(146.83, n), 1.8, 0.07));
  duck(3, -8);
}
/** Aurora Vault landing: a heavy stone knock, a cold crystal chord, then an airy aurora shimmer that hangs over the relic. */
function ubVault(): void {
  thump(0, 70, 0.5, 0.8, 0.4); burst(0, 0.3, 0.1, 'lowpass', 900, 300, 0.7, false, 0.2);
  [0, 7, 11, 18].forEach((n, i) => pv(semis(1046.5, n), 0.9, 'sine', 0.05, 0.05 + i * 0.05, undefined, 0.5));
  ring(0.03, 1567.98, 0.06, 1.4, [1, 2.76, 5.4]);
  riser(0.12, 0.7, 0.03, 2400, 9000, 1.4, 'highpass');
  padSwell(0.2, [523.25, 783.99, 987.77, 1318.51], 0.5, 1.2, 0.022);
}
/**
 * Heartbeat pulse for the charge: a "lub-dub" that gets higher, tighter and louder with progress `k` (0..1);
 * epic and legendary add a low sub swell so the pulse feels heavier before the tell.
 */
function ubBeat(k: number, rarity: string): void {
  const tier = UB_TIER[rarity] ?? 0;
  thump(0, 92 + 26 * k, 0.13, (0.2 + 0.28 * k) * (1 + 0.12 * tier), 0.45);
  thump(0.085 - 0.03 * k, 74 + 20 * k, 0.1, 0.12 + 0.22 * k, 0.45);
  // the weight of the higher tiers rides on the first thump's level instead of extra voices (this fires every beat)
  void tier;
}
/**
 * A seal piece bursting off (`n` = piece 0..4): the four steel strap halves give a bright banded-steel "tang" that climbs
 * piece by piece; the clasp seal (the last) shatters like ice with a short crystal chord over a dull knock.
 */
function ubSnap(n: number, rarity: string): void {
  const tier = UB_TIER[rarity] ?? 0, last = n >= 4;
  sample('sfx_chest_crack', { rate: 0.92 + Math.min(4, n) * 0.05, vary: 0.02, gain: 0.32 + 0.08 * Math.min(4, n), max: 2 });
  burst(0, 0.05, 0.2, 'highpass', 3600, 3600, 1, true, 0.1);
  ring(0.005, 1180 + n * 150, 0.07 + 0.02 * tier, 0.42, [1, 2.4, 3.9]);
  thump(0.01, 150 - n * 8, 0.1, 0.26 + 0.06 * n, 0.5);
  if (last) {
    burst(0.01, 0.18, 0.18, 'highpass', 5000, 9000, 1, true, 0.3);
    [0, 7, 12].forEach((st, i) => pv(semis(1318.51, st), 0.5, 'sine', 0.045, 0.02 + i * 0.035, undefined, 0.45));
    thump(0.02, 80, 0.3, 0.45, 0.4);
  }
}
/** The item lifting out of the chest: a rising airy shimmer whose pitch ladder grows with the tier. */
function ubHero(rarity: string): void {
  const tier = UB_TIER[rarity] ?? 0;
  riser(0, 0.5 + tier * 0.12, 0.05 + 0.015 * tier, 1800, 9000, 1.2, 'highpass');
  const steps = [[0, 7], [0, 4, 7], [0, 4, 7, 12], [0, 4, 7, 12, 16], [0, 6, 11, 14, 18, 23]][Math.min(4, tier)];
  steps.forEach((n, i) => pv(semis(880, n), 0.45, 'sine', 0.05, 0.04 + i * 0.07, undefined, 0.4));
}
/** NEW! stamp: a bright two-note chime over a stamp knock; a duplicate gets the softer coin-like version. */
function ubNew(dup: boolean): void {
  thump(0, 190, 0.12, 0.4, 0.45); burst(0, 0.05, 0.16, 'highpass', 3000, 3000, 1, true, 0.1);
  if (dup) { pv(988, 0.3, 'triangle', 0.07, 0.02, undefined, 0.3); pv(740, 0.35, 'triangle', 0.06, 0.1, undefined, 0.3); return; }
  pv(1319, 0.35, 'sine', 0.09, 0.02, undefined, 0.35); pv(1760, 0.5, 'sine', 0.08, 0.1, undefined, 0.4); pv(2637, 0.5, 'sine', 0.04, 0.18, undefined, 0.45);
}
/** Lid creak: a groaning saw with a moving formant. */
function ubCreak(): void {
  tone(132, 0.6, 'sawtooth', 0.05, 0, 205, 0.04);
  tone(139, 0.6, 'sawtooth', 0.035, 0, 214, 0.04);
  burst(0, 0.55, 0.06, 'bandpass', 520, 250, 6, false, 0.1);
}
/** The moment the lid goes: layered per tier (clean chime, ping + shimmer, impact + choir, brass fanfare + sparkle tail). */
function ubBurst(rarity: string, part = 0): void {
  const tier = UB_TIER[rarity] ?? 0;
  if (part === 1) {
    // legendary sparkle tail, created a beat after the impact so the hit frame stays light
    for (let i = 0; i < 14; i++) pv(semis(2093, MAJ[(i * 3) % 8]) * (1 + Math.random() * 0.01), 0.3, 'sine', 0.045 * (1 - i / 18), 0.3 + i * 0.16, undefined, 0.45);
    riser(0.1, 1.2, 0.05, 4000, 11000, 1.2, 'highpass');
    return;
  }
  sample('sfx_chest_lid', { rate: 1.06 - tier * 0.04, gain: tier >= 3 ? 0.5 : 0.55 + tier * 0.08, max: 1 });
  if (tier >= 1) sample('sfx_coins', { rate: 0.96, gain: 0.3, max: 1, at: 0.16 });
  if (tier >= 3) sample('sfx_ult_boom', { gain: 0.5, max: 1 });
  if (tier === 0) { pv(880, 0.4, 'sine', 0.17, 0, 1000, 0.25); pv(1318.5, 0.55, 'sine', 0.12, 0.07, undefined, 0.3); pv(1760, 0.5, 'sine', 0.05, 0.14, undefined, 0.35); burst(0, 0.2, 0.08, 'highpass', 5000, 9000, 1, false, 0.3); return; }
  if (tier === 1) {
    thump(0, 130, 0.25, 0.6, 0.4); ring(0.02, 1760, 0.14, 1.0, [1, 2.76, 5.4]);
    [0, 4, 7, 12].forEach((n, i) => pv(semis(784, n), 0.5, 'sine', 0.07, 0.06 + i * 0.06, undefined, 0.4));
    burst(0.03, 0.7, 0.08, 'highpass', 5000, 10000, 1.2, false, 0.4); duck(0.8, -4); return;
  }
  if (tier === 2) {
    thump(0, 95, 0.6, 0.9, 0.4); thump(0.01, 60, 0.7, 0.3, 0.6);
    burst(0, 0.35, 0.18, 'highpass', 2500, 9000, 1, true, 0.3);
    [0.05, 0.14, 0.24].forEach((d) => burst(d, 0.05, 0.12, 'highpass', 3500, 9500, 1, true, 0.2));
    padSwell(0, [220, 277.18, 329.63, 440, 554.37], 0.25, 1.5, 0.07);
    ring(0.03, 523.25, 0.12, 1.6, [1, 2, 3.01, 4.2]);
    [0, 4, 7, 12, 16].forEach((n, i) => pv(semis(1046.5, n), 0.6, 'sine', 0.05, 0.12 + i * 0.07, undefined, 0.4));
    duck(1.4, -6); return;
  }
  thump(0, 72, 1.0, 1.0, 0.5); thump(0.01, 130, 0.5, 0.5, 0.4);
  burst(0, 0.5, 0.22, 'highpass', 2000, 9500, 1, true, 0.35);
  // brass motif: root, fifth, octave, then a held major triad
  const root = D4;
  [[0, 0, 0.32], [0.26, 7, 0.32], [0.52, 12, 0.5]].forEach(([d, n, l]) => brass(d, semis(root, n), l, 0.1));
  [0, 4, 7, 12].forEach((n) => brass(0.95, semis(root, n), 1.6, 0.07));
  ring(0.02, D4 * 2, 0.12, 2.2, [1, 2, 3.01, 4.2]);
  ring(0.6, D4 * 4, 0.08, 1.8, [1, 2.76, 5.4]);
  padSwell(0.1, [0, 4, 7, 12].map((q) => semis(D4, q)), 0.4, 2.2, 0.06);
  duck(2.6, -7);
}
/** Name-plate stamp: a short, weighty knock whose ring grows with the tier. */
function ubStamp(rarity: string): void {
  const tier = UB_TIER[rarity] ?? 0;
  thump(0, 170 - tier * 18, 0.16, 0.35 + 0.1 * tier, 0.45);
  burst(0, 0.07, 0.18 + 0.04 * tier, 'highpass', 2500, 2500, 1, true, 0.1);
  if (tier >= 1) ring(0.01, 880 + tier * 110, 0.05 + 0.02 * tier, 0.5 + tier * 0.25, [1, 2.76]);
}

/** Damage pop, tier 0 (small): a dry little tick under the weapon hit. */
function dmgTick(): void {
  tone(jitter(1900, 0.03), 0.035, 'square', 0.035);
  thump(0, 210, 0.07, 0.22, 0.5);
  burst(0, 0.03, 0.1, 'highpass', 3600, 3600, 1, false, 0.04);
}
/** Damage pop, tier 1 (medium): a thwack, body plus a short crack. */
function dmgThwack(): void {
  thump(0, 170, 0.14, 0.42, 0.4);
  burst(0, 0.08, 0.26, 'bandpass', 1900, 700, 1, true, 0.1);
  tone(jitter(2400, 0.03), 0.05, 'triangle', 0.05, 0.01);
}
/** Damage pop, tier 2 (big): a heavy thump with a short shimmer on top. */
function dmgThump(): void {
  thump(0, 125, 0.3, 0.62, 0.35);
  thump(0.01, 64, 0.36, 0.24, 0.6);
  burst(0, 0.12, 0.34, 'bandpass', 1500, 380, 1, true, 0.18);
  ring(0.02, 2093, 0.06, 0.32, [1, 2.76]);
  burst(0.04, 0.22, 0.05, 'highpass', 5200, 9000, 1, false, 0.3);
}
/** Damage pop, tier 3+ (overkill): a boom with a rumbling tail and a falling shimmer. */
function dmgBoom(): void {
  thump(0, 92, 0.62, 0.8, 0.3);
  thump(0.012, 52, 0.7, 0.3, 0.6);
  burst(0, 0.3, 0.45, 'bandpass', 900, 200, 0.9, true, 0.3);
  burst(0, 0.05, 0.4, 'highpass', 2600, 2600, 1, true, 0.15);
  ring(0.03, 1175, 0.1, 0.8, [1, 1.5, 2.76]);
  burst(0.08, 0.5, 0.07, 'highpass', 4500, 9500, 1, false, 0.35);
  duck(0.5, -6);
}
/** Perfect: a bright bell that rings out over the hit. */
function dmgBell(): void {
  ring(0.01, 1568, 0.17, 0.9, [1, 2.76, 4.1]);
  pv(2349, 0.55, 'sine', 0.06, 0.05, undefined, 0.4);
  pv(3136, 0.45, 'sine', 0.04, 0.1, undefined, 0.4);
  pv(1568, 0.18, 'triangle', 0.08, 0, 1760, 0.2);
}
/** The total ticking up as part chips merge: n quick rising ticks. */
function dmgTally(n: number): void {
  const k = Math.max(1, Math.min(4, Math.round(n)));
  for (let i = 0; i < k; i++) tone(1175 * Math.pow(2, (i * 3) / 12), 0.04, 'triangle', 0.045, i * 0.065);
  pv(2093, 0.22, 'sine', 0.04, k * 0.065, undefined, 0.3);
}
/** Heal: a soft rising chime. */
function dmgHeal(): void {
  [659.25, 987.77, 1318.5].forEach((f, i) => pv(f, 0.3, 'sine', 0.06, i * 0.07, undefined, 0.3, 0.01));
}

// ---------------- player level (XP tally + level-up) ----------------
/** XP row tick: n climbs a major-pentatonic ladder (about two octaves, then holds), so a tally audibly rises. */
function xpTick(n: number): void {
  const k = Math.max(0, Math.min(11, Math.round(n)));
  const f = Math.min(2600, semis(784, MAJ[k % 8] + 12 * Math.floor(k / 8)));
  pv(f, 0.1, 'triangle', 0.42, 0, undefined, 0.15, 0.003);
  pv(f * 2, 0.2, 'sine', 0.2, 0.004, undefined, 0.3, 0.003);
  burst(0, 0.02, 0.1, 'highpass', 5200, 5200, 1, false, 0.05);
}
/** Bar fill: a soft rising sweep with a faint shimmer; p (0..1) is how far up the bar it is, so it climbs per row. */
function xpFill(p: number): void {
  const k = Math.max(0, Math.min(1, p));
  const f0 = 330 + k * 330;
  pv(f0, 0.34, 'sine', 0.06, 0, f0 * 1.9, 0.3, 0.14);
  pv(f0 * 2, 0.3, 'triangle', 0.02, 0.03, f0 * 3.6, 0.35, 0.14);
  burst(0.04, 0.28, 0.02, 'highpass', 4200, 8200, 1, false, 0.3);
}
/** Level badge pop: a round knock under a bright bell. */
function xpPop(): void {
  thump(0, 190, 0.2, 0.5, 0.45);
  ring(0.005, 1318.5, 0.12, 0.7, [1, 2.76, 4.1]);
  pv(2637, 0.22, 'sine', 0.05, 0.02, undefined, 0.35);
}
/** Level-up fanfare: a bright brass and bell arpeggio that lands on a held chord; `sig` (0..3) adds weight and sparkle. */
function levelFanfare(sig: number): void {
  const k = Math.max(0, Math.min(3, Math.round(sig)));
  const root = D4 * 2;
  const arp = [0, 4, 7, 12, 16, 19];
  arp.forEach((st, i) => {
    const f = semis(root, st), at = i * 0.07;
    pv(f, 0.34 + i * 0.03, 'sawtooth', 0.035, at, undefined, 0.2, 0.012);   // brass body
    pv(f, 0.4 + i * 0.04, 'triangle', 0.09, at, undefined, 0.25, 0.01);
    pv(f * 2, 0.3, 'sine', 0.03, at + 0.01, undefined, 0.35, 0.01);
  });
  const t = arp.length * 0.07 + 0.03;
  [0, 4, 7, 12].forEach((st) => { pv(semis(root, st), 1.1 + k * 0.2, 'triangle', 0.07, t, undefined, 0.3, 0.02); pv(semis(root, st + 12), 1.0, 'sawtooth', 0.02, t, undefined, 0.3, 0.03); });
  ring(t, D4 * 4, 0.12 + k * 0.02, 1.4, [1, 2, 3, 4.2]);
  thump(t, 135, 0.3, 0.38 + k * 0.05, 0.45);
  burst(t + 0.02, 0.8, 0.07, 'highpass', 4200, 9500, 1.1, false, 0.45);
  for (let i = 0; i < 3 + k * 2; i++) pv(semis(2093, MAJ[(i * 3) % 8]), 0.3, 'sine', 0.035, t + 0.08 + i * 0.06, undefined, 0.45);
  duck(1.4, -7);
}
/** Band ceremony: a bigger two-chord brass rise with a choir pad (soft detuned voices), a deep boom and a long shimmer. */
function levelBand(): void {
  levelFanfare(3);
  const t = 0.62, root = D4;
  // choir pad: open C major (C3 G3 C4 E4 G4), slow swell, each voice a pair of slightly detuned sines + a soft triangle breath
  [0, 7, 12, 16, 19].forEach((st, i) => {
    const f = semis(root, st);
    pv(f * 0.997, 2.4, 'sine', 0.05, t, undefined, 0.5, 0.5 + i * 0.04);
    pv(f * 1.004, 2.4, 'sine', 0.05, t, undefined, 0.5, 0.55 + i * 0.04);
    pv(f * 2, 2.2, 'triangle', 0.016, t + 0.05, undefined, 0.5, 0.6);
  });
  burst(t, 1.6, 0.03, 'bandpass', 900, 1500, 2.2, false, 0.55);   // airy "ahh" breath
  thump(0.02, 80, 0.7, 0.7, 0.4);
  ring(t + 0.05, 783.99, 0.1, 2.2, [1, 2, 3, 5.4]);
  [0, 7, 12, 16].forEach((st, i) => pv(semis(1046.5, st), 0.9, 'sine', 0.045, t + 0.1 + i * 0.12, undefined, 0.5, 0.01));
  burst(t + 0.2, 1.6, 0.06, 'highpass', 5000, 10500, 1.1, false, 0.55);
  duck(2.6, -9);
}

/** The helpers above, as the voices of sfx_ascend.ts see them. */
const KIT: SfxKit = {
  thump, burst, ring, pv, riser, riseTone, brass, padSwell, duck, sample, note: inKey,
  ui: (f, dur, type, vol, at = 0, glide, attack = 0.005) => tone(f, dur, type, vol, at, glide, attack, uiBus),
};

let clearStep = 0;
export function sfx(name: Sfx, opt: { n?: number; step?: number; weapon?: Weapon | string; rarity?: string; el?: ElementTone } = {}): void {
  if (!ctx) return;
  switch (name) {
    // UI bus
    // a soft wooden key: a falling body with a tiny click on top
    case 'tap': tone(jitter(620), 0.07, 'triangle', 0.13, 0, 430, 0.003, uiBus); tone(jitter(1860), 0.028, 'sine', 0.045, 0, undefined, 0.002, uiBus); break;
    case 'back': if (!sample('sfx_ui_back', { bus: 'ui', vary: 0.03 })) tone(jitter(660), 0.07, 'triangle', 0.1, 0, 520, 0.005, uiBus); break;
    case 'equip': if (!sample('sfx_equip', { bus: 'ui' })) { tone(300, 0.15, 'triangle', 0.18, 0, 420); noise(0.06, 0.15, 2500, 2); } break;
    // board
    case 'pick': tone(jitter(520), 0.08, 'sine', 0.18, 0, 700); break;
    case 'place': if (!sample(Math.random() < 0.5 ? 'sfx_block_a' : 'sfx_block_b', { vary: 0.07, gain: 0.95, max: 2 })) { tone(jitter(196), 0.12, 'triangle', 0.3, 0, 150); noise(0.06, 0.12, 1800, 1.5); } break;
    case 'invalid': if (!sample('sfx_invalid', { max: 1 })) tone(220, 0.14, 'square', 0.06, 0, 160); break;
    case 'clear': case 'clear2': {
      // musical identity (rising pentatonic) stays procedural; the sample supplies the body
      const base = clearStep++ % 3;
      const n = Math.min(4, opt.n ?? 1);
      for (let i = 0; i < 2 + n; i++) tone(PENTA[(base + i * 2) % PENTA.length], 0.22, 'sine', 0.1, i * 0.045);
      const big = name === 'clear2' || n >= 2;
      if (!sample(big ? 'sfx_shatter_b' : 'sfx_clear', { vary: 0.03, gain: big ? 0.8 : 0.9, max: 2 })) noise(0.25, 0.08, 3000, 0.8, 0, 'highpass');
      break;
    }
    case 'cue': tone(660, 0.08, 'sine', 0.15); tone(990, 0.12, 'sine', 0.12, 0.09); break;
    // combat
    case 'whoosh': noise(0.28, 0.22, 600, 0.8, 0, 'bandpass', 2400); break;
    case 'strike':
      if (opt.weapon) { sfxHit(opt.weapon, 'miss'); break; }
      impactHit('greatsword', 'miss'); break;
    case 'good':
      if (opt.weapon) { sfxHit(opt.weapon, 'good'); break; }
      impactHit('greatsword', 'good'); break;
    case 'perfect':
      if (opt.weapon) { sfxHit(opt.weapon, 'perfect'); break; }
      impactHit('greatsword', 'perfect'); break;
    case 'accentGood': tone(1318.5, 0.14, 'sine', 0.1); tone(1760, 0.16, 'sine', 0.06, 0.05); break;
    case 'accentPerfect': tone(1568, 0.22, 'triangle', 0.12); tone(2093, 0.26, 'sine', 0.08, 0.05); tone(3136, 0.3, 'sine', 0.04, 0.1); break;
    case 'sweepPress': tone(jitter(420, 0.03), 0.05, 'triangle', 0.07, 0, 300, 0.003, uiBus); break;
    case 'sweepGood': tone(1318.5, 0.16, 'sine', 0.09); tone(1760, 0.2, 'sine', 0.05, 0.045); if (opt.n !== 2) thump(0, 130, 0.1, 0.16, 0.5); break;
    // Perfect: a layered bell (fundamental + inharmonic partials) over a bright triad, with a low thump underneath
    case 'sweepPerfect':
      sample('sfx_glass', { vary: 0.06, gain: 0.5, max: 1 });   // the pane gives way
      ring(0, 1568, 0.07, 0.9, [1, 2.76, 5.4]);
      tone(2093, 0.3, 'sine', 0.07, 0.02); tone(2637, 0.34, 'sine', 0.05, 0.06); tone(3136, 0.4, 'sine', 0.035, 0.1);
      if (opt.n !== 2) { thump(0, 105, 0.22, 0.34, 0.4); burst(0, 0.05, 0.1, 'highpass', 5000, 7000, 1, false, 0.1); }
      break;
    case 'sweepMiss': tone(180, 0.07, 'square', 0.05, 0, 120); noise(0.05, 0.05, 700, 1.2); break;
    case 'guard': guardHit(false); break;
    case 'guardPerfect':
      sample('sfx_el_ward', { rate: 1.3, max: 1, gain: 0.5 }); guardHit(true);
      duck(0.4); break;
    case 'hurt': hurtHit(opt.n ?? 0.6); break;
    case 'enemyHit': sample('sfx_impact_b', { rate: 1.05, vary: 0.06, gain: 0.6, max: 2 }); impactHit('greatsword', 'good'); break;
    case 'armorBreak':
      thump(0, 96, 0.4, 0.6, 0.35);
      if (!sample('sfx_plate_break', { vary: 0.03, max: 1 })) { noise(0.35, 0.4, 2500, 0.6, 0, 'bandpass', 500); [880, 660, 440].forEach((f, i) => tone(f, 0.18, 'square', 0.06, i * 0.05)); }
      duck(0.5); break;
    case 'ability': tone(330, 0.35, 'sine', 0.2, 0, 660); tone(990, 0.3, 'triangle', 0.08, 0.1); break;
    case 'phase': tone(110, 0.8, 'sawtooth', 0.12, 0, 55); noise(0.8, 0.12, 300, 0.7); duck(0.8, -10); bossPhase(); break;
    // rewards
    case 'latch': if (!sample('sfx_latch', { max: 1 })) { tone(1200, 0.05, 'square', 0.08); noise(0.06, 0.2, 2500, 3); tone(300, 0.2, 'triangle', 0.2, 0.06, 500); } break;
    case 'chestOpen': if (!sample('sfx_chest_open', { max: 1 })) noise(0.28, 0.22, 600, 0.8, 0, 'bandpass', 2400); break;
    case 'tick': tone(jitter(1600, 0.02), 0.03, 'square', 0.05); break;
    case 'reveal': if (!sample('sfx_reveal_rare', { max: 1 })) { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, 0.5, 'triangle', 0.13, i * 0.07)); noise(0.6, 0.08, 6000, 0.5, 0, 'highpass'); } duck(0.8); break;
    case 'fanfare': stinger('discovery'); break;
    case 'victory': stinger('victory'); break;
    // between fights of one mission: a short accent over a ducked loop (the mission stinger is kept for the end)
    case 'encounterClear': duck(0.9, -9); [523.25, 659.25, 783.99].forEach((f, i) => tone(f, 0.3, 'triangle', 0.14, i * 0.09)); tone(1046.5, 0.6, 'triangle', 0.13, 0.27); break;
    case 'defeat': stinger('defeat'); break;
    case 'glint': tone(2093, 0.4, 'sine', 0.05); tone(3136, 0.3, 'sine', 0.03, 0.05); break;
    case 'coin': sample('sfx_coins', { rate: 1.1, vary: 0.05, gain: 0.5, max: 1 }); tone(1318.5, 0.08, 'triangle', 0.07); tone(1760, 0.2, 'triangle', 0.07, 0.07); break;
    // a weapon perk firing (edge break, two-line bonus guard, carried strike): bright metal ping over a low thud
    case 'perk': tone(jitter(1568, 0.01), 0.18, 'triangle', 0.09); tone(2349, 0.14, 'sine', 0.05, 0.03); tone(196, 0.12, 'triangle', 0.14, 0, 150); break;
    // a skin reveal or equip: cloth swish then a soft shimmer
    case 'skin': noise(0.22, 0.16, 900, 0.7, 0, 'bandpass', 3200); [1318.5, 1567.98, 2093].forEach((f, i) => tone(f, 0.35, 'sine', 0.045, 0.12 + i * 0.06)); break;
    // a boss crest: struck bell (partials) with a long tail
    case 'crest': duck(1.2, -8); [[392, 0.16], [784, 0.08], [1175, 0.05], [1568, 0.03]].forEach(([f, v]) => tone(f, 1.4, 'sine', v)); noise(0.05, 0.18, 4000, 2); break;
    // mastery goal met in a challenge: rising fifths into the discovery stinger
    case 'clearTier': clearTier(opt.n ?? 1, opt.step ?? 0); break;
    case 'crystalShatter': crystalShatter(opt.n ?? 1); break;
    case 'blockThud': blockThud(opt.n ?? 3); break;
    case 'blockLift': blockLift(); break;
    case 'blockShimmer': blockShimmer(opt.n ?? 1); break;
    case 'blockPerfect': blockPerfect(); break;
    case 'comboTick': comboTick(opt.n ?? 1); break;
    case 'phaseChange': phaseSting(); break;
    case 'starPop': starPop(opt.n ?? 1); break;
    case 'rarityBurst': rarityBurst(opt.rarity ?? 'common'); break;
    case 'introSting': introSting(opt.n ?? 1.5); break;
    case 'logoSlam': logoHit(0); duck(1.2, -6); break;
    case 'titleReturn': titleReturn(); break;
    case 'perfectStamp': perfectStamp(); break;
    case 'dmgTick': dmgTick(); break;
    case 'dmgThwack': dmgThwack(); break;
    case 'dmgThump': dmgThump(); break;
    case 'dmgBoom': dmgBoom(); break;
    case 'dmgBell': dmgBell(); break;
    case 'dmgTally': dmgTally(opt.n ?? 2); break;
    case 'dmgHeal': dmgHeal(); break;
    case 'koHit': koHit(); break;
    case 'turnStart': turnStart(); break;
    case 'nextChip': nextChip(); break;
    case 'coinTick': coinTick(opt.n ?? 0); break;
    case 'claim': claimSfx(); break;
    case 'levelUp': levelUp(); break;
    case 'xpTick': xpTick(opt.n ?? 0); break;
    case 'xpFill': xpFill(opt.n ?? 0); break;
    case 'xpPop': xpPop(); break;
    case 'gemPop': gemPop(); break;
    case 'stoneCrack': stoneCrack(); break;
    case 'stoneDrop': stoneDrop(); break;
    case 'hexSeal': hexSeal(); break;
    case 'barrierHit': barrierHit(); break;
    case 'enrage': enrageRoar(); break;
    case 'comboPay': comboPay(); break;
    case 'nearMiss': nearMiss(); break;
    case 'levelFanfare': levelFanfare(opt.n ?? 0); break;
    case 'levelBand': levelBand(); break;
    case 'streakFlame': streakFlame(opt.n ?? 1); break;
    case 'dailyClaim': dailyClaim(); break;
    case 'chestShake': chestShake(); break;
    case 'pageFlip': pageFlip(); break;
    case 'confetti': confetti(); break;
    case 'ubDrop': thump(0, 105, 0.3, 0.7, 0.4); burst(0, 0.2, 0.1, 'lowpass', 900, 300, 0.7, false, 0.15); ring(0.02, 1500, 0.04, 0.2, [1, 2.76]); break;
    case 'ubCharge': ubCharge(opt.n ?? 1000, opt.rarity ?? 'common', opt.step ?? 0); break;
    case 'ubCreak': ubCreak(); break;
    case 'ubBeat': ubBeat((opt.n ?? 0) / 100, opt.rarity ?? 'common'); break;
    case 'ubSnap': ubSnap(opt.n ?? 0, opt.rarity ?? 'common'); break;
    case 'ubHero': ubHero(opt.rarity ?? 'common'); break;
    case 'ubNew': ubNew((opt.step ?? 0) === 1); break;
    case 'ubBurst': ubBurst(opt.rarity ?? 'common', opt.step ?? 0); break;
    case 'ubStamp': ubStamp(opt.rarity ?? 'common'); break;
    case 'ubMythic': ubMythic(opt.step ?? 0); break;
    case 'ubVault': ubVault(); break;
    // menu chrome (UI bus, soft)
    case 'menuOpen': playAscend(KIT, 'sheet'); break;
    case 'menuClose': tone(700, 0.14, 'sine', 0.09, 0, 400, 0.005, uiBus); break;
    case 'toggleOn': tone(680, 0.08, 'triangle', 0.1, 0, 1020, 0.004, uiBus); tone(1360, 0.1, 'sine', 0.04, 0.04, undefined, 0.004, uiBus); break;
    case 'toggleOff': tone(720, 0.09, 'triangle', 0.09, 0, 440, 0.004, uiBus); break;
    case 'mastery': [392, 587.33, 783.99, 1174.66].forEach((f, i) => tone(f, 0.28, 'triangle', 0.12, i * 0.08)); setTimeout(() => stinger('discovery'), 340); break;
    default: playAscend(KIT, name, opt);
  }
}

// ---------------- voice ----------------
/**
 * Voice lines live in public/assets/audio/vo/<id>.mp3 and are listed in vo_meta.ts (seconds per id), so a line that was
 * never recorded is a silent no-op and never a failed request. `<id>__2`, `<id>__3` are alternative takes of `<id>`:
 * asking for `<id>` picks one of them, never the same twice in a row. One line plays at a time; a more important line
 * cuts a lesser one off, an equal one waits for its turn, a lesser one is dropped.
 */
export interface VoOpt { interrupt?: boolean; delay?: number; always?: boolean }
interface VoPlaying { id: string; prio: number; src: AudioBufferSourceNode; gain: GainNode; endsAt: number }
let voNow: VoPlaying | null = null;
let voNext: { id: string; prio: number; at: number } | null = null;
let voToken = 0;
const voLast = new Map<string, number>();       // id or group -> ctx time it last played
const voTake = new Map<string, string>();       // id -> last take
const voRecent: string[] = [];                  // decoded lines, most recent last (the rest are dropped again)
const VO_KEEP = 40;
/** Announcer calls that would wear out: seconds before the same call (first number) and any call of the group may repeat. */
const VO_REST: Record<string, [number, number]> = {
  ann_perfect: [9, 3.5], ann_double: [22, 5], ann_triple: [8, 3], ann_quad: [3, 1], ann_clear: [2, 0],
  attack: [11, 0], hurt: [8, 8], low: [25, 25], select: [5, 0], boss: [240, 0],
};
function voPrio(id: string): number {
  if (id.startsWith('story_')) return 5;
  if (/^boss_/.test(id) || /_ult$/.test(id)) return 4;
  if (/^ann_(victory|defeat|level|legendary|mythic|record|rank)/.test(id)) return 3;
  if (/^ann_(quad|clear|triple)|_(select|victory|low)$/.test(id)) return 2;
  return 1;
}
const voTakes = (id: string): string[] => [id, `${id}__2`, `${id}__3`].filter((k) => VO_META[k] !== undefined);
/** Is there a recording of this line? */
export function hasVo(id: string): boolean { return voTakes(id).length > 0; }
/** Length of a line in seconds (0 when it was never recorded), so a dialogue can pace itself. */
export function voLength(id: string): number { const t = voTakes(id); return t.length ? VO_META[t[0]] : 0; }
/** The line playing right now ('' when silent). */
export function voPlaying(): string { return voNow && ctx && ctx.currentTime < voNow.endsAt ? voNow.id : ''; }

function voLoad(file: string): Promise<AudioBuffer | null> {
  const i = voRecent.indexOf(file);
  if (i >= 0) voRecent.splice(i, 1);
  voRecent.push(file);
  while (voRecent.length > VO_KEEP) { const old = voRecent.shift()!; if (old !== voNow?.id) { buffers.delete(old); loading.delete(old); } }
  return load(file, 'vo/');
}
/** Decode lines ahead of time (a fight's announcer calls and hero barks), one after another, off the tap. */
export function voWarm(ids: string[]): void {
  if (!ctx || voVol <= 0) return;
  const files = ids.flatMap(voTakes).filter((f) => !buffers.has(f));
  const next = () => { const f = files.shift(); if (f && ctx) void voLoad(f).then(() => setTimeout(next, 40)); };
  setTimeout(next, 300);
}
/** Stop the current line (a skipped cutscene, a closed dialogue) and forget a waiting one. */
export function voStop(): void {
  voNext = null; voToken++;
  const v = voNow; voNow = null;
  if (!ctx || !v) return;
  const t = ctx.currentTime;
  try { v.gain.gain.cancelScheduledValues(t); v.gain.gain.setValueAtTime(v.gain.gain.value, t); v.gain.gain.linearRampToValueAtTime(0, t + 0.06); v.src.stop(t + 0.08); } catch { /* already ended */ }
  voUnduck();
}
function voUnduck(): void {
  if (!ctx || !voDuck) return;
  const t = ctx.currentTime, g = voDuck.gain;
  g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(1, t + 0.5);
}
/**
 * Say a line. Returns its length in seconds, or 0 when it will not play (never recorded, voice off, resting, outranked).
 * Never throws. `interrupt` cuts the current line off, `delay` waits (ms), `always` skips the repeat limits.
 */
export function vo(id: string, opts: VoOpt = {}): number {
  try {
    const takes = voTakes(id);
    if (!takes.length || !ctx || !voBus || voVol <= 0) return 0;
    if (opts.delay) { const { delay, ...rest } = opts; const tk = voToken; window.setTimeout(() => { if (tk === voToken) vo(id, rest); }, delay); return VO_META[takes[0]]; }
    const now = ctx.currentTime, prio = voPrio(id);
    const kind = /_attack\d?$/.test(id) ? 'attack' : id.endsWith('_hurt') ? 'hurt' : id.endsWith('_low') ? 'low' : id;
    // a hero's greeting rests per hero; a boss line a story scene has just spoken is not said again when the fight opens
    const rest = VO_REST[kind] ?? (id.endsWith('_select') ? VO_REST.select : id.startsWith('boss_') ? VO_REST.boss : undefined);
    if (rest && !opts.always) {
      if (now - (voLast.get(kind) ?? -1e9) < rest[0] || (id.startsWith('ann_') && now - (voLast.get('ann') ?? -1e9) < rest[1])) return 0;
    }
    if (voNow && now < voNow.endsAt - 0.08) {
      if (!(opts.interrupt || prio > voNow.prio)) {
        if (prio < voNow.prio || prio < 3) return 0;
        voNext = { id, prio, at: performance.now() };
        return VO_META[takes[0]];
      }
      const keep = voToken; voStop(); voToken = keep;
    }
    const last = voTake.get(id);
    const pool = takes.length > 1 ? takes.filter((t) => t !== last) : takes;
    const file = pool[Math.floor(Math.random() * pool.length)];
    voTake.set(id, file); voLast.set(kind, now); if (id.startsWith('ann_')) voLast.set('ann', now);
    const token = ++voToken, asked = performance.now();
    const start = (buf: AudioBuffer | null) => {
      if (!buf || !ctx || !voBus || token !== voToken) return;
      if (prio < 3 && performance.now() - asked > 350) return;       // a late reaction is worse than none
      const t = ctx.currentTime + 0.005;
      const src = ctx.createBufferSource(); src.buffer = buf;
      const gain = ctx.createGain(); gain.gain.value = 1;
      src.connect(gain); gain.connect(voBus);
      const me: VoPlaying = { id: file, prio, src, gain, endsAt: t + buf.duration };
      voNow = me;
      src.onended = () => {
        gain.disconnect();
        if (voNow !== me) return;
        voNow = null; voUnduck();
        const n = voNext; voNext = null;
        if (n && performance.now() - n.at < 3500) vo(n.id, { always: true });
      };
      src.start(t, leads.get(file) ?? 0);
      if (voDuck) {
        const g = voDuck.gain;
        g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(0.5, t + 0.08);   // about -6 dB
      }
    };
    const buf = buffers.get(file);
    if (buf) start(buf); else void voLoad(file).then(start);
    return VO_META[file];
  } catch { return 0; }
}

let voPreviewTimer = 0;
/** Settings: say one short line at the new level, once the slider rests. */
export function voPreview(): void {
  clearTimeout(voPreviewTimer);
  voPreviewTimer = window.setTimeout(() => vo('ann_perfect', { interrupt: true, always: true }), 220);
}

/** Test/debug view of engine state. */
export function audioState(): { cue: string; wanted: string; voices: number; ctx: string; vo: string } {
  return { cue: current?.file ?? '', wanted, voices, ctx: ctx?.state ?? 'none', vo: voPlaying() };
}

// ---------------- haptics ----------------
/** One pattern per class of event (ms on, off, on ...). Small things stay under 10 ms; weight and pulses mean importance. */
const HAPTIC = {
  tick: 4, tap: 8, lift: 8, place: 10, toggle: [6, 20, 10], error: [12, 30, 12],
  clear1: 20, clear2: 35, clear3: [30, 25, 40], clear4: [30, 25, 40, 25, 60], meter: 12, surge: 18, reaction: [20, 30, 30],
  good: 14, perfect: [12, 30, 12], hit: 18, hitHeavy: 26, hitPerfect: 40, guard: 14, guardPerfect: 22, hurt: 30, armorBreak: [36, 20, 24],
  ultReady: [15, 30, 25], ult: [30, 30, 60], ultHit: [40, 30, 60], boss: [30, 40, 60], phase: [40, 30, 60], ko: [30, 40, 80],
  win: 60, lose: 80, claim: [14, 24, 28], hammer: 24, forged: [30, 20, 60], socket: [10, 24, 22], heartbeat: [9, 110, 7],
} as const;
export type HapticKind = keyof typeof HAPTIC;
let hapticsOn = true;
let buzzUntil = 0, buzzWeight = 0;
export function setHaptics(on: boolean): void { hapticsOn = on; if (!on) buzzUntil = 0; }
/** Vibrate. A lighter pulse never cuts off a heavier pattern that is still running (the browser would drop the rest of it). */
export function buzz(ms: number | readonly number[]): void {
  if (!hapticsOn) return;
  const list = typeof ms === 'number' ? [ms] : [...ms], weight = list.reduce((n, v, i) => (i % 2 ? n : n + v), 0), now = performance.now();
  if (now < buzzUntil && weight < buzzWeight) return;
  buzzUntil = now + list.reduce((n, v) => n + v, 0); buzzWeight = weight;
  try { navigator.vibrate?.(list); } catch { /* unsupported */ }
}
/** Vibrate for a class of event: the one place its pattern is defined. */
export function haptic(kind: HapticKind): void { buzz(HAPTIC[kind]); }

// ---------------- low health ----------------
let beatLevel = 0, beatTimer = 0;
/** The hero's heartbeat while health is low: 0 = off, up to 1 = nearly dead (faster and harder). Safe to call on every render. */
export function setHeartbeat(level: number): void {
  const was = beatLevel;
  beatLevel = Math.max(0, Math.min(1, level));
  if (!beatLevel) { clearTimeout(beatTimer); beatTimer = 0; return; }
  if (was || beatTimer) return;
  const beat = () => {
    if (!beatLevel) { beatTimer = 0; return; }
    if (ctx?.state === 'running' && !document.hidden) sfx('heartbeat', { n: beatLevel });
    beatTimer = window.setTimeout(beat, 1250 - 480 * beatLevel);
  };
  beatTimer = window.setTimeout(beat, 500);
}

// ---------------- dev: offline render (measures a sound without playing it) ----------------
if (import.meta.env.DEV) {
  (window as unknown as { __renderSfx: unknown }).__renderSfx = async (name: Sfx, opt: { n?: number; weapon?: string; rarity?: string; el?: ElementTone } = {}, seconds = 1.2, raw = false) => {
    lastAt.clear(); active.clear();
    const sr = 44100;
    const off = new OfflineAudioContext(1, Math.floor(sr * seconds), sr);
    const keep = { ctx, sfxBus, uiBus, noiseBuf, verbSend, impactBus, musicDuck };
    const bus = off.createGain(); bus.connect(off.destination);
    ctx = off as unknown as AudioContext; sfxBus = bus; uiBus = bus; musicDuck = null;
    noiseBuf = off.createBuffer(1, sr, sr);
    fillNoise(noiseBuf.getChannelData(0));
    buildVerb(off, bus);
    try { sfx(name, opt); } finally { ({ ctx, sfxBus, uiBus, noiseBuf, verbSend, impactBus, musicDuck } = keep); stingGain = null; }
    const d = (await off.startRendering()).getChannelData(0);
    if (raw) return d;
    let peak = 0, sum = 0, last = 0;
    for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > peak) peak = a; sum += d[i] * d[i]; if (a > 0.01) last = i; }
    // crude band energy: low (<250 Hz), mid, high (>2.5 kHz) via first-order splits
    let lo = 0, hi = 0, lp = 0, hp = 0;
    const aLo = 1 - Math.exp(-2 * Math.PI * 250 / sr), aHi = 1 - Math.exp(-2 * Math.PI * 2500 / sr);
    for (let i = 0; i < d.length; i++) { lp += aLo * (d[i] - lp); hp += aHi * (d[i] - hp); const h = d[i] - hp; lo += lp * lp; hi += h * h; }
    return { peak: +peak.toFixed(3), rms: +Math.sqrt(sum / d.length).toFixed(4), tailMs: Math.round(last / sr * 1000), lowShare: +(lo / (sum || 1)).toFixed(2), highShare: +(hi / (sum || 1)).toFixed(2) };
  };
}

// ---------------- Belfry (climb mode) sounds: additive, all names prefixed `climb` ----------------
export type ClimbSfx = 'climbDeal' | 'climbHover' | 'climbPick' | 'climbStep' | 'climbRest' | 'climbToll' | 'climbScore' | 'climbRecord' | 'climbUnlock' | 'climbFall';
/** Belfry sounds. `n`: boon rarity (0 common, 1 rare, 2 epic) for climbPick, toll level for climbToll, step index for climbScore. */
export function climbSfx(name: ClimbSfx, opt: { n?: number } = {}): void {
  if (!ctx) return;
  const n = Math.max(0, opt.n ?? 0);
  switch (name) {
    // three cards land: a soft paper tick each
    case 'climbDeal': [0, 0.07, 0.14].forEach((t, i) => { noise(0.05, 0.07, 2600 + i * 400, 2, t); tone(740 + i * 110, 0.06, 'triangle', 0.05, t, undefined, 0.004, uiBus); }); break;
    case 'climbHover': tone(jitter(1046.5, 0.02), 0.07, 'sine', 0.05, 0, 1174.66, 0.004, uiBus); break;
    // the pick: a bell struck once, brighter and longer with rarity, over a low thump
    case 'climbPick': {
      const base = [784, 988, 1175][Math.min(2, n)];
      thump(0, 120, 0.18, 0.3, 0.4);
      ring(0.01, base, 0.08 + n * 0.02, 0.9 + n * 0.4, [1, 2.76, 5.4]);
      PENTA.slice(0, 3 + n * 2).forEach((f, i) => tone(f * 2, 0.16, 'sine', 0.04, 0.06 + i * 0.045));
      if (n >= 2) burst(0.05, 0.4, 0.05, 'highpass', 6000, 9000, 1, false, 0.3);
      break;
    }
    // walking up to the next floor: one deep toll
    case 'climbStep': ring(0, 196, 0.1, 1.2, [1, 2.0, 2.76]); thump(0, 90, 0.2, 0.25, 0.4); break;
    case 'climbRest': [261.63, 329.63, 392, 523.25].forEach((f, i) => tone(f, 0.9, 'sine', 0.06, i * 0.09, undefined, 0.05)); break;
    // Toll (difficulty) picker: deeper and heavier as it rises
    case 'climbToll': ring(0, 392 / (1 + n * 0.18), 0.08 + n * 0.012, 1.1 + n * 0.15, [1, 2.0, 2.76, 5.4]); if (n >= 3) thump(0, 70, 0.3, 0.3, 0.4); break;
    case 'climbScore': tone(PENTA[Math.min(PENTA.length - 1, n)] * 1.5, 0.09, 'triangle', 0.07, 0, undefined, 0.003, uiBus); break;
    case 'climbRecord': [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, 0.3, 'triangle', 0.1, i * 0.08)); ring(0.32, 1568, 0.08, 1.2, [1, 2.76, 5.4]); break;
    case 'climbUnlock': ring(0, 196, 0.12, 1.6, [1, 2.0, 2.76]); ring(0.45, 294, 0.1, 1.4, [1, 2.0, 2.76]); ring(0.9, 392, 0.1, 1.6, [1, 2.0, 2.76, 5.4]); break;
    case 'climbFall': tone(392, 0.5, 'sine', 0.1, 0, 196, 0.02); ring(0.2, 147, 0.08, 1.4, [1, 2.0]); break;
  }
}

// ---------------- Proving Grounds (ranked league) sounds: additive, all names prefixed `league` ----------------
export type LeagueSfx = 'leagueSelect' | 'leagueVersus' | 'leagueGlory' | 'leaguePromote' | 'leagueTierUp' | 'leagueDemote' | 'leagueShield' | 'leagueSeason' | 'leagueSpoils';
/** League sounds. `n`: tier index (0 Iron .. 5 Frost) for promotions, step index for leagueGlory ticks. */
export function leagueSfx(name: LeagueSfx, opt: { n?: number } = {}): void {
  if (!ctx) return;
  const n = Math.max(0, opt.n ?? 0);
  switch (name) {
    case 'leagueSelect': tone(jitter(880, 0.02), 0.08, 'triangle', 0.06, 0, 1318.5, 0.004, uiBus); noise(0.04, 0.05, 4200, 2, 0); break;
    // two blades meet: a low thump, a metallic scrape and a bright clang
    case 'leagueVersus':
      thump(0, 110, 0.25, 0.4, 0.35);
      burst(0.02, 0.28, 0.08, 'bandpass', 3200, 1400, 3, true, 0.25);
      ring(0.12, 523.25, 0.1, 1.2, [1, 2.76, 5.4, 8.93]);
      ring(0.14, 784, 0.06, 0.9, [1, 2.76]);
      break;
    case 'leagueGlory': tone(PENTA[Math.min(PENTA.length - 1, n)] * 2, 0.08, 'sine', 0.06, 0, undefined, 0.003, uiBus); break;
    // promotion: a rising brass-like arpeggio over a deep swell, brighter with the tier
    case 'leaguePromote': {
      const root = 261.63 * Math.pow(2, Math.min(5, n) / 12);
      thump(0, 70, 0.45, 0.35, 0.5);
      [1, 1.25, 1.5, 2].forEach((m, i) => { tone(root * m, 0.55, 'sawtooth', 0.035, 0.08 + i * 0.11, undefined, 0.02); tone(root * m, 0.6, 'triangle', 0.06, 0.08 + i * 0.11, undefined, 0.01); });
      ring(0.55, root * 4, 0.08, 1.6, [1, 2.76, 5.4]);
      burst(0.5, 0.6, 0.04, 'highpass', 5000, 9000, 1, false, 0.4);
      break;
    }
    // a new tier: the promotion fanfare, then a held chord and shimmering bells
    case 'leagueTierUp': {
      const root = 196 * Math.pow(2, Math.min(5, n) / 12);
      thump(0, 55, 0.6, 0.45, 0.6);
      [1, 1.5, 2, 2.5, 3].forEach((m, i) => tone(root * m, 1.4 - i * 0.12, 'triangle', 0.07, 0.1 + i * 0.09, undefined, 0.02));
      [1, 1.26, 1.5].forEach((m) => tone(root * 2 * m, 1.8, 'sine', 0.05, 0.6, undefined, 0.2));
      PENTA.forEach((f, i) => tone(f * 4, 0.25, 'sine', 0.035, 0.7 + i * 0.07));
      ring(1.0, root * 8, 0.07, 1.8, [1, 2.76, 5.4]);
      break;
    }
    case 'leagueDemote': tone(392, 0.5, 'triangle', 0.08, 0, 262, 0.02); tone(294, 0.7, 'sine', 0.06, 0.2, 196, 0.03); break;
    case 'leagueShield': ring(0, 660, 0.1, 0.9, [1, 2.0, 3.0]); thump(0, 140, 0.15, 0.3, 0.4); break;
    case 'leagueSeason': [392, 493.88, 587.33, 783.99, 987.77].forEach((f, i) => tone(f, 0.6, 'triangle', 0.08, i * 0.1)); ring(0.55, 1567.98, 0.09, 1.6, [1, 2.76, 5.4]); break;
    // Daily Spoils earned: a lid thunk, a coin shimmer and a bright two-note chime
    case 'leagueSpoils':
      thump(0, 120, 0.2, 0.35, 0.3);
      burst(0.05, 0.35, 0.05, 'highpass', 4000, 8000, 1, false, 0.3);
      [659.25, 987.77].forEach((f, i) => tone(f, 0.5, 'triangle', 0.07, 0.1 + i * 0.12, undefined, 0.01));
      ring(0.32, 1975.5, 0.06, 1.2, [1, 2.76, 5.4]);
      break;
  }
}
