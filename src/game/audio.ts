/**
 * Audio: WebAudio-synthesised sound effects (pleasant, short, low-volume, varied pitch so they
 * don't fatigue over repeated play) plus a looping music track with independent volume.
 * Audio starts only after a user gesture.
 */
type Sfx =
  | 'tap' | 'pick' | 'place' | 'invalid' | 'clear' | 'clear2' | 'cue' | 'strike' | 'good' | 'perfect'
  | 'guard' | 'guardPerfect' | 'hurt' | 'enemyHit' | 'armorBreak' | 'latch' | 'tick' | 'reveal' | 'fanfare'
  | 'whoosh' | 'victory' | 'defeat' | 'ability' | 'phase' | 'glint' | 'coin';

let ctx: AudioContext | null = null;
let sfxGain: GainNode | null = null;
let musicGain: GainNode | null = null;
let master: GainNode | null = null;
let sfxVol = 0.8;
let musicVol = 0.6;
let musicEl: HTMLAudioElement | null = null;
let musicSrc: MediaElementAudioSourceNode | null = null;
let currentTrack = '';
let noiseBuf: AudioBuffer | null = null;

export function unlockAudio(): void {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume().catch(() => undefined); return; }
  try {
    const AC = (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext);
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0.9; master.connect(ctx.destination);
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; comp.connect(master);
    sfxGain = ctx.createGain(); sfxGain.gain.value = sfxVol; sfxGain.connect(comp);
    musicGain = ctx.createGain(); musicGain.gain.value = musicVol * 0.55; musicGain.connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    if (currentTrack) playMusic(currentTrack);
  } catch { ctx = null; }
}

export function setVolumes(music: number, sfx: number): void {
  musicVol = music; sfxVol = sfx;
  if (sfxGain) sfxGain.gain.value = sfx;
  if (musicGain) musicGain.gain.value = music * 0.55;
  if (musicEl && !musicSrc) musicEl.volume = Math.min(1, music * 0.55);
}

export function suspendAudio(): void { ctx?.suspend().catch(() => undefined); musicEl?.pause(); }
export function resumeAudio(): void { ctx?.resume().catch(() => undefined); if (musicEl && currentTrack) musicEl.play().catch(() => undefined); }

/** Loop a music file from public/assets/audio. Crossfades between tracks. */
export function playMusic(track: string): void {
  currentTrack = track;
  if (!ctx || !musicGain) return;
  const url = `./assets/audio/${track}.mp3`;
  if (musicEl && musicEl.dataset.track === track) { musicEl.play().catch(() => undefined); return; }
  const old = musicEl;
  const el = new Audio(url);
  el.loop = true; el.preload = 'auto'; el.dataset.track = track; el.crossOrigin = 'anonymous';
  try {
    const src = ctx.createMediaElementSource(el);
    const g = ctx.createGain(); g.gain.value = 0;
    src.connect(g); g.connect(musicGain);
    g.gain.linearRampToValueAtTime(1, ctx.currentTime + 1.2);
    musicSrc = src;
    (el as unknown as { _g: GainNode })._g = g;
  } catch { el.volume = Math.min(1, musicVol * 0.55); musicSrc = null; }
  el.play().catch(() => undefined);
  musicEl = el;
  if (old) {
    const og = (old as unknown as { _g?: GainNode })._g;
    if (og && ctx) { og.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.8); setTimeout(() => old.pause(), 900); } else old.pause();
  }
}

// ---------------- synthesis helpers ----------------
function tone(freq: number, dur: number, type: OscillatorType, vol: number, at = 0, glideTo?: number, attack = 0.005): void {
  if (!ctx || !sfxGain) return;
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(sfxGain);
  o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur: number, vol: number, freq: number, q = 1, at = 0, type: BiquadFilterType = 'bandpass', sweepTo?: number): void {
  if (!ctx || !sfxGain || !noiseBuf) return;
  const t = ctx.currentTime + at;
  const s = ctx.createBufferSource(); s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
  if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(sfxGain);
  s.start(t); s.stop(t + dur + 0.02);
}
const jitter = (f: number, amt = 0.04) => f * (1 + (Math.random() * 2 - 1) * amt);
const PENTA = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.5];

let clearStep = 0;
export function sfx(name: Sfx, opt: { n?: number } = {}): void {
  if (!ctx) return;
  switch (name) {
    case 'tap': tone(jitter(880), 0.06, 'triangle', 0.12); break;
    case 'pick': tone(jitter(520), 0.08, 'sine', 0.18, 0, 700); break;
    case 'place': tone(jitter(196), 0.12, 'triangle', 0.3, 0, 150); noise(0.06, 0.12, 1800, 1.5); break;
    case 'invalid': tone(220, 0.14, 'square', 0.06, 0, 160); break;
    case 'clear': case 'clear2': {
      const base = clearStep++ % 3;
      const n = Math.min(4, opt.n ?? 1);
      for (let i = 0; i < 2 + n; i++) tone(PENTA[(base + i * 2) % PENTA.length], 0.22, 'sine', 0.14, i * 0.045);
      noise(0.25, 0.08, 3000, 0.8, 0, 'highpass');
      break;
    }
    case 'cue': tone(660, 0.08, 'sine', 0.15); tone(990, 0.12, 'sine', 0.12, 0.09); break;
    case 'whoosh': noise(0.28, 0.22, 600, 0.8, 0, 'bandpass', 2400); break;
    case 'strike': noise(0.12, 0.35, 900, 1); tone(110, 0.18, 'triangle', 0.35, 0, 60); break;
    case 'good': noise(0.12, 0.4, 1400, 1); tone(140, 0.2, 'triangle', 0.4, 0, 70); tone(1320, 0.12, 'sine', 0.12, 0.02); break;
    case 'perfect':
      noise(0.18, 0.5, 1200, 0.8); tone(90, 0.3, 'sine', 0.6, 0, 45);
      [1046.5, 1318.5, 1568].forEach((f, i) => tone(f, 0.3, 'triangle', 0.12, 0.05 + i * 0.05));
      break;
    case 'guard': tone(jitter(620), 0.25, 'square', 0.07); tone(jitter(930), 0.2, 'triangle', 0.1); noise(0.08, 0.2, 3000, 2); break;
    case 'guardPerfect': [784, 1175, 1568].forEach((f, i) => tone(f, 0.4, 'triangle', 0.12, i * 0.02)); noise(0.1, 0.25, 4000, 2); break;
    case 'hurt': tone(160, 0.22, 'sawtooth', 0.12, 0, 80); noise(0.15, 0.25, 500, 1); break;
    case 'enemyHit': noise(0.1, 0.3, 700, 1); tone(jitter(240), 0.16, 'triangle', 0.25, 0, 120); break;
    case 'armorBreak': noise(0.35, 0.4, 2500, 0.6, 0, 'bandpass', 500); [880, 660, 440].forEach((f, i) => tone(f, 0.18, 'square', 0.06, i * 0.05)); break;
    case 'latch': tone(1200, 0.05, 'square', 0.08); noise(0.06, 0.2, 2500, 3); tone(300, 0.2, 'triangle', 0.2, 0.06, 500); break;
    case 'tick': tone(jitter(1600, 0.02), 0.03, 'square', 0.05); break;
    case 'reveal': [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, 0.5, 'triangle', 0.13, i * 0.07)); noise(0.6, 0.08, 6000, 0.5, 0, 'highpass'); break;
    case 'fanfare': [392, 523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, 0.55, 'triangle', 0.14, i * 0.09)); break;
    case 'victory': [523.25, 659.25, 783.99].forEach((f, i) => tone(f, 0.25, 'triangle', 0.16, i * 0.12)); tone(1046.5, 0.8, 'triangle', 0.16, 0.36); break;
    case 'defeat': [392, 349.23, 311.13, 261.63].forEach((f, i) => tone(f, 0.4, 'sine', 0.14, i * 0.18)); break;
    case 'ability': tone(330, 0.35, 'sine', 0.2, 0, 660); tone(990, 0.3, 'triangle', 0.08, 0.1); break;
    case 'phase': tone(110, 0.8, 'sawtooth', 0.12, 0, 55); noise(0.8, 0.12, 300, 0.7); break;
    case 'glint': tone(2093, 0.4, 'sine', 0.05); tone(3136, 0.3, 'sine', 0.03, 0.05); break;
    case 'coin': tone(1318.5, 0.08, 'square', 0.06); tone(1760, 0.2, 'square', 0.06, 0.07); break;
  }
}

let hapticsOn = true;
export function setHaptics(on: boolean): void { hapticsOn = on; }
export function buzz(ms: number | number[]): void {
  if (!hapticsOn) return;
  try { navigator.vibrate?.(ms); } catch { /* unsupported */ }
}
