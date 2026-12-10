/**
 * Audio engine.
 *
 * Graph:  music sources ─▶ musicDuck ─▶ musicBus ─┐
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
import { INLINE } from './assets';

type Sfx =
  | 'tap' | 'back' | 'equip' | 'pick' | 'place' | 'invalid' | 'clear' | 'clear2' | 'cue' | 'strike' | 'good' | 'perfect'
  | 'guard' | 'guardPerfect' | 'hurt' | 'enemyHit' | 'armorBreak' | 'latch' | 'tick' | 'reveal' | 'fanfare'
  | 'whoosh' | 'chestOpen' | 'encounterClear' | 'victory' | 'defeat' | 'ability' | 'phase' | 'glint' | 'coin'
  // master update: sidegrade perk procs, cosmetic and mastery rewards
  | 'perk' | 'skin' | 'crest' | 'mastery';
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
let sfxVol = 0.8;
let musicVol = 0.6;
let noiseBuf: AudioBuffer | null = null;

const buffers = new Map<string, AudioBuffer>();
const loading = new Map<string, Promise<AudioBuffer | null>>();

/** Bytes of an audio file: inlined base64 in single-file builds, otherwise fetched. */
async function audioBytes(name: string): Promise<ArrayBuffer | null> {
  const inline = INLINE?.['audio/' + name];
  if (inline) {
    const bin = atob(inline.slice(inline.indexOf(',') + 1));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out.buffer;
  }
  if (INLINE) return null;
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
      return buf;
    } catch { return null; }
  })();
  loading.set(file, p);
  return p;
}

// ---------------- setup ----------------
export function unlockAudio(): void {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume().catch(() => undefined); return; }
  try {
    const AC = (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext);
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0.92; master.connect(ctx.destination);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12; comp.knee.value = 8; comp.ratio.value = 3; comp.attack.value = 0.004; comp.release.value = 0.18;
    comp.connect(master);
    musicBus = ctx.createGain(); musicBus.gain.value = musicVol * MUSIC_LEVEL; musicBus.connect(comp);
    musicDuck = ctx.createGain(); musicDuck.gain.value = 1; musicDuck.connect(musicBus);
    stingerBus = ctx.createGain(); stingerBus.gain.value = musicVol * MUSIC_LEVEL; stingerBus.connect(comp);
    sfxBus = ctx.createGain(); sfxBus.gain.value = sfxVol; sfxBus.connect(comp);
    uiBus = ctx.createGain(); uiBus.gain.value = sfxVol * 0.85; uiBus.connect(comp);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    for (const f of SFX_FILES) void load(f, 'sfx/');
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
interface SampleOpt { rate?: number; vary?: number; gain?: number; bus?: 'sfx' | 'ui'; max?: number }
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
  src.start(t);
  return true;
}

const HIT: Record<Weapon, string> = {
  greatsword: 'sfx_hit_greatsword', twin: 'sfx_hit_twin', hammer: 'sfx_hit_hammer', spear: 'sfx_hit_spear', bow: 'sfx_hit_bow',
};

/** Weapon-specific impact layered with the timing-quality accent. */
export function sfxHit(weapon: Weapon | string, quality: 'miss' | 'good' | 'perfect' = 'good'): void {
  if (!ctx) return;
  const f = HIT[weapon as Weapon] ?? HIT.greatsword;
  const ok = sample(f, { vary: 0.04, gain: quality === 'miss' ? 0.55 : quality === 'perfect' ? 1 : 0.85, max: 2 });
  if (quality === 'perfect') { [1046.5, 1318.5, 1568].forEach((fr, i) => tone(fr, 0.3, 'triangle', 0.1, 0.05 + i * 0.05)); duck(0.3); }
  if (!ok) sfx(quality === 'perfect' ? 'perfect' : quality === 'good' ? 'good' : 'strike');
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
const jitter = (f: number, amt = 0.04) => f * (1 + (Math.random() * 2 - 1) * amt);
const PENTA = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.5];

let clearStep = 0;
export function sfx(name: Sfx, opt: { n?: number; weapon?: Weapon | string } = {}): void {
  if (!ctx) return;
  switch (name) {
    // UI bus
    case 'tap': tone(jitter(880), 0.06, 'triangle', 0.12, 0, undefined, 0.005, uiBus); break;
    case 'back': if (!sample('sfx_ui_back', { bus: 'ui', vary: 0.03 })) tone(jitter(660), 0.07, 'triangle', 0.1, 0, 520, 0.005, uiBus); break;
    case 'equip': if (!sample('sfx_equip', { bus: 'ui' })) { tone(300, 0.15, 'triangle', 0.18, 0, 420); noise(0.06, 0.15, 2500, 2); } break;
    // board
    case 'pick': tone(jitter(520), 0.08, 'sine', 0.18, 0, 700); break;
    case 'place': if (!sample('sfx_place', { vary: 0.05, gain: 0.9 })) { tone(jitter(196), 0.12, 'triangle', 0.3, 0, 150); noise(0.06, 0.12, 1800, 1.5); } break;
    case 'invalid': if (!sample('sfx_invalid', { max: 1 })) tone(220, 0.14, 'square', 0.06, 0, 160); break;
    case 'clear': case 'clear2': {
      // musical identity (rising pentatonic) stays procedural; the sample supplies the body
      const base = clearStep++ % 3;
      const n = Math.min(4, opt.n ?? 1);
      for (let i = 0; i < 2 + n; i++) tone(PENTA[(base + i * 2) % PENTA.length], 0.22, 'sine', 0.1, i * 0.045);
      const big = name === 'clear2' || n >= 2;
      if (!sample(big ? 'sfx_combo' : 'sfx_clear', { vary: 0.03, gain: big ? 0.8 : 0.9, max: 2 })) noise(0.25, 0.08, 3000, 0.8, 0, 'highpass');
      break;
    }
    case 'cue': tone(660, 0.08, 'sine', 0.15); tone(990, 0.12, 'sine', 0.12, 0.09); break;
    // combat
    case 'whoosh': noise(0.28, 0.22, 600, 0.8, 0, 'bandpass', 2400); break;
    case 'strike':
      if (opt.weapon) { sfxHit(opt.weapon, 'miss'); break; }
      noise(0.12, 0.35, 900, 1); tone(110, 0.18, 'triangle', 0.35, 0, 60); break;
    case 'good':
      if (opt.weapon) { sfxHit(opt.weapon, 'good'); break; }
      noise(0.12, 0.4, 1400, 1); tone(140, 0.2, 'triangle', 0.4, 0, 70); tone(1320, 0.12, 'sine', 0.12, 0.02); break;
    case 'perfect':
      if (opt.weapon) { sfxHit(opt.weapon, 'perfect'); break; }
      noise(0.18, 0.5, 1200, 0.8); tone(90, 0.3, 'sine', 0.6, 0, 45);
      [1046.5, 1318.5, 1568].forEach((f, i) => tone(f, 0.3, 'triangle', 0.12, 0.05 + i * 0.05));
      duck(0.3);
      break;
    case 'guard': tone(jitter(620), 0.25, 'square', 0.07); tone(jitter(930), 0.2, 'triangle', 0.1); noise(0.08, 0.2, 3000, 2); break;
    case 'guardPerfect':
      if (!sample('sfx_guard_perfect', { max: 1 })) { [784, 1175, 1568].forEach((f, i) => tone(f, 0.4, 'triangle', 0.12, i * 0.02)); noise(0.1, 0.25, 4000, 2); }
      duck(0.4); break;
    case 'hurt': tone(160, 0.22, 'sawtooth', 0.12, 0, 80); noise(0.15, 0.25, 500, 1); break;
    case 'enemyHit': if (!sample('sfx_enemy_hurt', { vary: 0.06, gain: 0.8, max: 2 })) { noise(0.1, 0.3, 700, 1); tone(jitter(240), 0.16, 'triangle', 0.25, 0, 120); } break;
    case 'armorBreak':
      if (!sample('sfx_armor_break', { max: 1 })) { noise(0.35, 0.4, 2500, 0.6, 0, 'bandpass', 500); [880, 660, 440].forEach((f, i) => tone(f, 0.18, 'square', 0.06, i * 0.05)); }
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
    case 'coin': tone(1318.5, 0.08, 'square', 0.06); tone(1760, 0.2, 'square', 0.06, 0.07); break;
    // a weapon perk firing (edge break, two-line bonus guard, carried strike): bright metal ping over a low thud
    case 'perk': tone(jitter(1568, 0.01), 0.18, 'triangle', 0.09); tone(2349, 0.14, 'sine', 0.05, 0.03); tone(196, 0.12, 'triangle', 0.14, 0, 150); break;
    // a skin reveal or equip: cloth swish then a soft shimmer
    case 'skin': noise(0.22, 0.16, 900, 0.7, 0, 'bandpass', 3200); [1318.5, 1567.98, 2093].forEach((f, i) => tone(f, 0.35, 'sine', 0.045, 0.12 + i * 0.06)); break;
    // a boss crest: struck bell (partials) with a long tail
    case 'crest': duck(1.2, -8); [[392, 0.16], [784, 0.08], [1175, 0.05], [1568, 0.03]].forEach(([f, v]) => tone(f, 1.4, 'sine', v)); noise(0.05, 0.18, 4000, 2); break;
    // mastery goal met in a challenge: rising fifths into the discovery stinger
    case 'mastery': [392, 587.33, 783.99, 1174.66].forEach((f, i) => tone(f, 0.28, 'triangle', 0.12, i * 0.08)); setTimeout(() => stinger('discovery'), 340); break;
  }
}

/** Test/debug view of engine state. */
export function audioState(): { cue: string; wanted: string; voices: number; ctx: string } {
  return { cue: current?.file ?? '', wanted, voices, ctx: ctx?.state ?? 'none' };
}

let hapticsOn = true;
export function setHaptics(on: boolean): void { hapticsOn = on; }
export function buzz(ms: number | number[]): void {
  if (!hapticsOn) return;
  try { navigator.vibrate?.(ms); } catch { /* unsupported */ }
}
