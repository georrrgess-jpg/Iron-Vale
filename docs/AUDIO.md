# Ironvale audio: cue suite, engine and mix verification

> **Listening status: UNVERIFIED.** Every check below is technical (loudness meters, peak meters, seam
> analysis, spectrograms, runtime state probes). No one on the build side has listened to these assets.
> Musical quality, emotional fit, and how the SFX "feel" must be confirmed by a person on a real device
> with headphones and a phone speaker. See the checklist at the end.

## Cue map (adaptive music)

| Game state | Cue | Behaviour |
| --- | --- | --- |
| Startup logo | `mus_logo` (stinger, 7.2 s) | `stinger('logo')`; ducks anything under it |
| Title | `mus_title` (loop 65.7 s, 96 BPM) | `playMusic('title')` |
| Home, campaign, heroes, collection, journal, rewards | `mus_home` (loop 86.2 s, 92 BPM) | `playMusic('home')` / legacy `'menu'` |
| Standard encounter | `mus_battle_plan` (loop 54.3 s) | `playMusic('battle')` |
| Elite / final encounter | `mus_battle_action` (loop 68.7 s) | `playMusic('battle_action')` |
| Boss phase 1 → 2 | `mus_boss` → `mus_boss_p2` | `sfx('phase')` calls `bossPhase()`; swap on the next beat |
| Victory / defeat | `mus_victory` 7.5 s / `mus_defeat` 4.1 s | end the loop (0.5 s release); the next loop waits for the stinger |
| Epic/legendary find | `mus_discovery` 5.8 s | ducks the loop −10 dB for its length |

### Transition rules (`src/game/audio.ts`)
* **Debounce:** cue requests settle for 220 ms, so quick screen hops never start a track only to drop it.
  A browser probe sent battle → boss within one frame; only `mus_boss` started.
* **Musical boundary:** loop → loop changes start on the next beat of the playing cue (capped at one bar),
  with a 1.4 s equal-power crossfade.
* **Stinger hold:** after a stinger fires, loop requests are deferred until it ends (probe: `cue=''` while the victory stinger played,
  then `mus_home` started after it).
* **Seamless loops:** decoded `AudioBuffer`s loop sample-accurately between `loopStart`/`loopEnd` from
  `art/audio_meta.json`. Each file carries 0.5 s of pre/post roll, so MP3 decoder priming never lands on silence.
* **No duplicates:** the engine keeps one loop voice and a token guard. If a cue that was still decoding gets superseded, it is dropped.
  Suspend and resume act on the AudioContext, so no element is restarted and no track doubles.
* **Mute first:** buses are created at the stored volume, so a muted setting is silent from the first sample.

### Buses and ducking
`music → duck → musicBus`, `stingerBus`, `sfxBus`, `uiBus` → compressor (−12 dB, 3:1, 4 ms / 180 ms) → master 0.92.
* Music bus = slider × 0.62 (headroom for SFX). UI bus = SFX slider × 0.85.
* Ducking: perfect hit −7 dB/0.3 s, perfect guard −7 dB/0.4 s, armour break −7 dB/0.5 s,
  rare reveal −7 dB/0.8 s, boss phase −10 dB/0.8 s, discovery stinger −10 dB for its length. Release is 0.6 s.
* Voice control: at most 18 sample voices in total and 1–3 per sound; retriggers inside 35 ms are swallowed (probe: 10 rapid
  `place` calls produced 1 voice). Frequent sounds get ±3–6 % pitch variation.

## Mastering results (technical)

Music: target −17 to −19 LUFS integrated, true peak ≤ −1.5 dBTP. All loops passed the seam check (the sample step at the seam
is within the typical step, and RMS either side is within 2 dB). Full numbers are in `docs/asset_manifest.md` and `art/audio_meta.json`.

SFX (integrated loudness measured with 0.5 s of padding, so short sounds read lower than they are perceived):

| Group | Files | Peak dBFS | Integrated LUFS |
| --- | --- | --- | --- |
| hit | greatsword, twin, hammer, spear, bow, enemy_hurt | −2.7 … −3.6 | −17.1 … −24.2 |
| guard / break | guard_perfect, armor_break | −3.3 … −4.4 | −19.5 |
| reward | latch, chest_open, reveal_rare | −5.4 … −5.7 | −20.0 … −28.9 |
| clear | clear, combo | −6.4 … −6.5 | −20.7 … −29.1 |
| tile / ui | place, invalid, ui_back, equip | −8.4 … −9.4 | −30.4 … −34.5 |

**Mix check at default settings** (music 0.6, SFX 0.8): music plays at about −26 to −28 LUFS after the bus gain. Combat
impacts sit about 3–9 LU above it, so they cut through. Board and UI ticks sit at or below the music, which is intended
for high-frequency sounds. Critical cues duck the music on top of that.

### Rejected generations (kept procedural)
Spectrogram review (`art/sfx_sheet.png`) rejected seven sources: `pick`, `ui_press`, `reel_tick`, `guard`
and `cue` were near-silent (peak RMS −38 to −44 dB) and needed +21 to +29 dB of gain, leaving broadband hiss.
`windup` and `phase` were mostly sub-bass rumble with no transient. Those events keep their Web Audio synth voices,
which also stand in for any sample that hasn't decoded yet.

## Human listening checklist (open)
- [ ] Loop seams for all six loops: listen across the loop point twice each.
- [ ] Battle → boss → phase two transitions land on the beat and don't clash.
- [ ] Hits read distinctly per weapon on a phone speaker.
- [ ] Ticks and clears aren't fatiguing over a 10-minute session.
- [ ] Victory, defeat and discovery stingers fit the score's key and mood.
- [ ] No clipping or pumping when perfect hit, armour break and clear happen together.

## Load-time behaviour and new SFX (load pass)

- `unlockAudio()` only creates the context and buses (about 10 ms at 4x after the context exists). The noise table, room tail and the SFX sample decodes run after the tap returns; samples decode one per idle slice, hit/place/clear/combo/UI first.
- Single-file music bytes are read lazily from the inline data block (`Uint8Array.fromBase64` where available, else `atob`) after a macrotask yield. Decoded loop buffers other than the playing and wanted cue are evicted once the crossfade ends.
- New SFX names: `clearTier {n 1..4}`, `comboTick {n}` (pentatonic steps, capped at 8), `phaseChange` (sting only; `phase` still swaps to the boss_p2 loop), `starPop {n 1..3}`, `rarityBurst {rarity: common|rare|epic|legendary}`. Offline renders (`__renderSfx`): peaks 0.15-0.63, low-band (<250 Hz) share 0.03-0.46 (phaseChange highest), all under the limits.

## Polish pass: intro sting and UI/reward SFX (title implementer)

All synthesized (no new audio files), routed through the impact bus (limiter + short room tail) except the menu/toggle chirps, which use the UI bus. Measured with the DEV `window.__renderSfx(name, opt, seconds)` offline renderer: every peak is below 0.85 (largest: `introSting` 0.80, `levelUp` 0.69, `logoSlam` 0.68, `chestShake` 0.65) and the share of energy under 250 Hz is 0.00-0.42 (`koHit` and `chestShake` highest), so nothing leans on sub-bass a phone speaker cannot play. UI-sized sounds (`nextChip`, `coinTick`, menu and toggle chirps) peak near 0.1 like `tap`.

| Name | Option | Character |
| --- | --- | --- |
| `introSting` | `n` = seconds until the hit (default 1.5, max 3) | Rising detuned-saw build + filtered noise riser + accelerating heartbeat, then the `logoSlam` hit exactly at `n`. Ducks the music bus for `n + 1.2` s. The title schedules it against the audio clock only when the context is already running. |
| `logoSlam` | - | Hit + bell + rising pentatonic shimmer (what the sting lands on). Played on the first tap when audio was still locked, i.e. the tap that skips the intro. |
| `perfectStamp` | - | Grade stamp slap, bright ting, short sparkle. |
| `koHit` | - | Final blow: cracking body, shatter, falling shards, ducks the music. |
| `turnStart` | - | Soft two-note call (a fifth apart). |
| `nextChip` | - | Tiny rising tick for the next-piece chip. |
| `coinTick` | `n` = tick index | Rising plink, pitch climbs about 1.2 semitones per tick (caps at tick 14). |
| `claim` | - | Bright major arpeggio with a sparkle top. |
| `levelUp` | - | Five-note rising fanfare, bell, wide shimmer, ducks the music. |
| `streakFlame` | `n` = streak day (1-10) | Fire woosh and crackle, pitch rises with the streak. |
| `dailyClaim` | - | Bell chord + coin shower, ducks the music. |
| `chestShake` | - | Three knocks with clinks. |
| `pageFlip` | - | Dry paper swish + flick. |
| `confetti` | - | Pop, air burst, falling tinkles. |
| `menuOpen` / `menuClose` | - | Soft rising / falling chirp (UI bus). |
| `toggleOn` / `toggleOff` | - | Up / down two-tone click (UI bus). |

`audioUnlocked()` (new export) reports whether the context exists and is running, so cinematics can decide between scheduling a sting and waiting for the first gesture. Mute and volume settings apply as before: the buses start at their stored volume and nothing plays before a gesture.
