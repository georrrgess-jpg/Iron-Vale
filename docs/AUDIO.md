# Ironvale audio: cue suite, engine and mix verification

> **Listening status: UNVERIFIED.** Every check below is technical (loudness meters, peak meters, seam
> analysis, spectrograms, runtime state probes). No one on the build side has listened to these assets.
> Musical quality, emotional fit, and how the SFX "feel" must be confirmed by a person on a real device
> with headphones and a phone speaker. See the checklist at the end.

## All names (sounds, voice lines, haptics)

Everything the game can play, by the name the code uses. Call sites use `sfx(name, opt)`, `sfxHit(weapon, grade)`, `vo(id, opt)`,
`haptic(kind)` and `setHeartbeat(level)` from `src/game/audio.ts`. Settings has **All audio**, **Music**, **Sound** and **Voice**, plus **Haptics**.

### Ascendant sounds (`src/game/sfx_ascend.ts`)

| Name | Plays when | Built from |
| --- | --- | --- |
| `elementClear` `{el, n}` | a clear feeds an element meter | keyed run in that element's voice; from 2 lines up also `sfx_el_frost`, `sfx_el_ember`, `sfx_el_storm`, `sfx_el_ward` |
| `surge` `{el, n: 1 = weakness}` | a full meter surges with the strike | the element sample at full weight, a low hit and a keyed chord |
| `reaction` | two elements react | two keyed voices that meet, after the surges |
| `meterFull` | an element meter fills | keyed three-note rise |
| `ultReady` / `ultUnleash` `{n: seconds}` / `ultImpact` | ultimate charged / cut-in / contact | keyed fanfare / riser that lasts as long as the cut-in / `sfx_ult_boom` |
| `bossRoar` `{n: chapter}` | boss introduction and phase change | `sfx_boss_roar`, pitched lower for later chapters |
| `glassCrack`, `sweepTick` | the sweep: glass gives way, marker crosses the centre | `sfx_glass`; a very soft tick |
| `heartbeat` `{n: 0..1}` | health under 30 %, through `setHeartbeat` | two low thumps, faster and harder as health falls |
| `forgeHammer`, `forgeDone`, `runeSocket` `{rarity}`, `runeFuse` | Forge and runes | `sfx_hammer`, `sfx_rune_socket` |
| `tab`, `sheet`, `coinRoll`, `dialogueBlip` `{n: speaker}` | chrome, counters, story text without a recording | soft synthesis on the UI bus; `sfx_coins` |

### Other sound names (`src/game/audio.ts`)

`tap`, `back`, `equip`, `pick`, `place`, `invalid`, `clear`, `clear2`, `cue`, `strike`, `good`, `perfect`, `guard`, `guardPerfect`, `hurt`, `enemyHit`, `armorBreak`, `latch`, `tick`, `reveal`, `fanfare`, `whoosh`, `chestOpen`, `encounterClear`, `victory`, `defeat`, `ability`, `phase`, `glint`, `coin`, `perk`, `skin`, `crest`, `mastery`, `accentGood`, `accentPerfect`, `sweepPerfect`, `sweepGood`, `sweepMiss`, `sweepPress`, `blockThud`, `blockLift`, `blockShimmer`, `blockPerfect`, `clearTier`, `crystalShatter`, `comboTick`, `phaseChange`, `starPop`, `rarityBurst`, `introSting`, `titleReturn`, `logoSlam`, `perfectStamp`, `koHit`, `turnStart`, `nextChip`, `coinTick`, `claim`, `levelUp`, `streakFlame`, `dailyClaim`, `chestShake`, `pageFlip`, `confetti`, `menuOpen`, `menuClose`, `toggleOn`, `toggleOff`, `ubDrop`, `ubCharge`, `ubCreak`, `ubBurst`, `ubStamp`, `ubBeat`, `ubSnap`, `ubHero`, `ubNew`, `ubMythic`, `ubVault`, `xpTick`, `xpFill`, `xpPop`, `levelFanfare`, `levelBand`, `dmgTick`, `dmgThwack`, `dmgThump`, `dmgBoom`, `dmgBell`, `dmgTally`, `dmgHeal`, `gemPop`, `stoneCrack`, `stoneDrop`, `hexSeal`, `barrierHit`, `enrage`, `comboPay`, `nearMiss`.

### Sample files (`public/assets/audio/sfx/`, 29 files)

`sfx_block_a`, `sfx_block_b`, `sfx_boss_roar`, `sfx_chest_crack`, `sfx_chest_lid`, `sfx_chest_open`, `sfx_clear`, `sfx_coins`, `sfx_el_ember`, `sfx_el_frost`, `sfx_el_storm`, `sfx_el_ward`, `sfx_equip`, `sfx_glass`, `sfx_hammer`, `sfx_hit_bow`, `sfx_hit_spear`, `sfx_hit_twin`, `sfx_impact_a`, `sfx_impact_b`, `sfx_invalid`, `sfx_latch`, `sfx_plate_break`, `sfx_reveal_rare`, `sfx_rune_socket`, `sfx_shatter_a`, `sfx_shatter_b`, `sfx_ui_back`, `sfx_ult_boom`.

### Voice lines (`public/assets/audio/vo/`, 57 files)

| Id | Line |
| --- | --- |
| `ann_perfect` | Perfect! |
| `ann_perfect__2` | Perfect! |
| `ann_perfect__3` | Perfect. |
| `ann_double` | Double! |
| `ann_double__2` | Double! |
| `ann_triple` | Triple! |
| `ann_quad` | Quad clear! |
| `ann_clear` | Board clear! |
| `ann_victory` | Victory! |
| `ann_defeat` | Defeat. |
| `ann_level` | Level up! |
| `ann_legendary` | Legendary! |
| `ann_mythic` | Mythic! |
| `garrick_select` / `_attack1` / `_ult` / `_victory` | Gatekeeper. Ready. / Stand aside! / Hold the gate! / Gate's clear. Move on. |
| `bast_select` / `_attack1` / `_ult` / `_victory` | Mm. I was napping. / Heavy! / Mountain, fall! / Good. Nap time. |
| `kite_select` / `_attack1` / `_ult` / `_victory` | Do try to keep up! / En garde! / Dance with the wind! / Applause, please. |
| `vela_select` / `_attack1` / `_ult` / `_victory` | Lantern lit! / Got you! / Every lamp, now! / That's one. I'm counting. |
| `brann_select` / `_attack1` / `_ult` / `_victory` | Aye. Who's first? / Have it! / Tusks and thunder! / Ha! Still standing. |
| `nyx_select` / `_attack1` / `_ult` / `_victory` | Fine. I'll come. / Hush! / Lights out! / Don't follow me. |
| `sable_select` / `_attack1` / `_ult` / `_victory` | The Frostforge answers. / Break! / Winter, answer me! / Clean work. |
| `boss_c1_intro` | The hour is whatever I say it is. It is late for you. |
| `boss_c2_intro` | Don't step on the roses, dear. They were customers. |
| `boss_c3_intro` | Every ship that leaves owes me. Every ship that stays owes me more. |
| `boss_c4_intro` | Little light in a tin suit. Crunchy. |
| `boss_c5_intro` | I have made nine thousand swords. Not one was good enough. |
| `boss_c6_intro` | I have your stance, your sword and your doubts. Shall we? |
| `boss_c7_intro` | Cage open. King gone. Mine now. |
| `boss_c8_intro` | We are all singing. Why are you not singing? |
| `boss_c9_intro` | Garrick. You open my gate, then you come in by the window? |
| `boss_c10_intro` | Something was knocking, Garrick. It had my father's voice. |
| `boss_c11_intro` | Ten pieces, carried to my door. You have served me well, gatekeeper. |
| `story_open_1` | Ten years I held the gate of Ironvale. One night the king told me to open it. |
| `story_open_2` | I did. His crown broke before morning, and so did everything else. |
| `story_open_3` | Ten pieces, ten lands. Each piece found someone worse to wear it. |
| `story_open_4` | Gate's shut, old man. The Bell Tyrant says who walks here. |
| `story_open_5` | I was the gate. Move. |

Ids ending in `__2` or `__3` are alternate takes: ask for the plain id and the engine takes turns.

**Who may speak.** One line at a time. A higher priority cuts in, story and boss lines may wait, everything else is dropped rather than queued.
Rests per line keep it from chattering: Perfect at most every 9 s, Double 22 s, a hero's attack line 11 s, a boss line 240 s (so a line spoken in a
story scene is not repeated when the fight opens). Music dips while a line plays. `voiceOff` or a Voice slider at 0 silences it.

### Haptics (`haptic(kind)`)

Milliseconds on, off, on. Follows the Haptics setting. A lighter pulse never cuts off a heavier pattern that is still running.

`tick` 4, `tap` 8, `lift` 8, `place` 10, `toggle` [6, 20, 10], `error` [12, 30, 12], `clear1` 20, `clear2` 35, `clear3` [30, 25, 40], `clear4` [30, 25, 40, 25, 60], `meter` 12, `surge` 18, `reaction` [20, 30, 30], `good` 14, `perfect` [12, 30, 12], `hit` 18, `hitHeavy` 26, `hitPerfect` 40, `guard` 14, `guardPerfect` 22, `hurt` 30, `armorBreak` [36, 20, 24], `ultReady` [15, 30, 25], `ult` [30, 30, 60], `ultHit` [40, 30, 60], `boss` [30, 40, 60], `phase` [40, 30, 60], `ko` [30, 40, 80], `win` 60, `lose` 80, `claim` [14, 24, 28], `hammer` 24, `forged` [30, 20, 60], `socket` [10, 24, 22], `heartbeat` [9, 110, 7].

### Key of the effects

`keyNote(cue, step)` gives notes of a five-note scale in the key of the track that is playing: D for home, title and the calm battle track, D minor for
the elite track, B minor for both boss tracks. Clears, combos, element runs, surges and the ultimate use it, so a streak climbs in tune with the score.
Chest reveals and level-ups are rooted in D, the key of the home and discovery cues.

### Budget and measurements

* New audio: 57 voice lines (411,672 bytes, 113 s) and 19 effects (83,520 bytes) = **495,192 bytes** of a 500 KB budget. Seven older samples that peaked
  400 to 600 ms late or were mostly low rumble were removed (`sfx_place`, `sfx_combo`, `sfx_armor_break`, `sfx_hit_greatsword`, `sfx_hit_hammer`,
  `sfx_enemy_hurt`, `sfx_guard_perfect`), so the audio on disk grows by about 404 KB.
* Mono MP3: effects 48 kbps, announcer and heroes 32 kbps, boss and story lines 24 kbps (deeper voices, needed to fit the budget).
* Decoded peaks: voice at most 0.91, effects at most 0.73. Onset: voice at most 6 ms, new effects at most 5 ms. No file is noise only.
* Loudness (LUFS): announcer -18.5 to -13.8, ultimates -17.1 to -15.4, attacks -18.4 to -15.5, select -19.6 to -16.7, victory -19.2 to -16.9,
  bosses -19.1 to -16.4, story -21.4 to -19.7.
* Some decoders keep 25 to 50 ms of encoder silence at the head of an MP3. The engine measures it per buffer and starts after it.
* The master ends in a soft ceiling (straight up to 0.8, never above 0.98), so stacked hits cannot clip.

### Rebuilding

* Effects: `python scripts/master_sfx_ascend.py <folder of raw takes>`; voice: `python scripts/master_voice.py <folder of raw takes>` with the cut list
  `art/voice_cuts.json`. Both rewrite the name lists in `src/game/audio_meta.ts` and `src/game/vo_meta.ts`.
* Do not run the older `scripts/master_sfx.py` for the removed samples: it would bring them back.
* In a dev build `window.__renderSfx(name, opt, seconds, true)` renders any sound offline for measuring.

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
`music → duck → voDuck → musicBus`, `voBus`, `stingerBus`, `sfxBus`, `uiBus` → compressor (−12 dB, 3:1, 4 ms / 180 ms) → master 0.92 → soft ceiling.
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
| hit | twin, spear, bow (greatsword, hammer and enemy_hurt since replaced, see the top) | −2.7 … −3.6 | −17.1 … −24.2 |
| guard / break | guard_perfect, armor_break (since replaced) | −3.3 … −4.4 | −19.5 |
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
