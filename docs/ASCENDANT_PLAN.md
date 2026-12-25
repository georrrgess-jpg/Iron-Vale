# Ascendant update: plan and contracts

Goal: every facet of Ironvale at the quality bar of a top-tier (AAA) mobile game. The look stays **Frostforge**
(midnight steel, glacier cyan, ember orange; no purple or yellow in UI chrome; those hues are rarity colours only).
What changes is *production value* and *depth*: living characters, real 3D-rendered props, elemental combat,
hero ultimates, buildcraft with runes, voiced story and bosses, a cleaner and faster shell.

## The bar

Judge every change as a lead at a top mobile studio would, at phone size (390x844 and 320x568):
1. Would a stranger, shown one screenshot, believe this is a big-budget game?
2. Does every tap answer within 100 ms with motion, sound and light that match its importance?
3. Is there exactly one obvious next thing to do on every screen?
4. Does it hold 60 fps, and does nothing overlap, clip, truncate or jump?
5. Less, but better. Remove or merge clutter before adding.

## Streams and ownership

| Stream | Owns |
|---|---|
| A1 Headroom | `scripts/build_single.py`, `src/game/assets.ts`, asset loading part of `audio.ts`, load time, memory |
| A2 Living stage | new `src/gfx/**` (WebGL stage, bus), the scene/actor part of `screens/combat.ts`, later title/home/heroes hero stages |
| A3 Blocks and board | `src/ui/board.ts`, `board2.css`, `sweep*.css`, `sweep_scale.ts`, block and board renders |
| A4 Chests | `chest_art.ts`, `unbox.ts`, `unbox.css`, `vault_card.*`, chest renders |
| A5 UI kit | icon/emblem/currency/frame renders, `icons.ts`, `navicons.ts`, `frostforge.css`, `ui.css`, `styles.css`, `league_art.ts`, mastery emblem art |
| A6 Arsenal | weapon art (the 8 SVG weapons, mythics), rune art, `rig_data.ts` weapon entries, `rarity.css`, item card art |
| B1 Combat depth | `core/combat.ts`, `core/elements.ts` (new), `core/ultimates.ts` (new), `core/mods.ts`, `core/balance.ts`, `core/damage_explain.ts`, combat HUD (`battle_hud.ts`, `hud2.css`, `combat*.css`), `core/content/enemies.ts` |
| B2 Runes and Forge | `core/runes.ts` (new), `screens/forge.ts` (new), `css/forge.css`, Armory (`collection.ts`, `armory.css`, `itemkit.*`), token economy |
| B3 Story and campaign | `core/content/story.ts` (new), `ui/dialogue.ts` (new), `css/dialogue.css`, `screens/campaign.ts`, `map.css`, `map_art.ts`, `preview.ts`, `core/content/campaign.ts` |
| B4 Audio and voice | `src/game/audio.ts` (sound design, mixing, voice), `public/assets/audio/**`, `docs/AUDIO.md` |
| B5 Shell and first session | `home.ts`, `navbar.*`, `components.ts`, `goals.ts`, `retention.ts`, `announce.ts`, `level_home.ts`, `rewards.ts` layout, settings, onboarding, `update_menus.css`, `update_flow.css`, `screens.css` |

Shared files (`types.ts`, `save.ts`, `app.ts`, `main.ts`, `items.ts`, `screens/combat.ts`): small additive edits with the
Edit tool only; re-read the region right before each edit; never reformat, never overwrite the file.
If you need a change in a file another stream owns, make it only if it is a few lines and additive.

## Contracts (code against these; the owner lands them first)

### Elements (`src/core/elements.ts`, B1)
Tile colours stop being cosmetic. `export type ElementId = 'frost' | 'ember' | 'storm' | 'ward'`,
mapped from TileColor `1 frost (cyan)`, `2 ember (red)`, `3 storm (amber)`, `4 ward (blue)`.
- Every tile cleared charges its element's meter. A full meter **Surges** with that turn's strike:
  Ember = Burn (damage over turns), Frost = Chill (foe's next hit weaker), Storm = Shock (bonus Attack / chain),
  Ward = Barrier (guard and a small heal).
- Foes have a weakness (surge x1.5) shown as an element icon. Exact numbers come from `scripts/sim_combat.ts`.
- Everything deterministic, JSON-safe in the encounter state, additive so old in-progress fights still resume.

### Ultimates (`src/core/ultimates.ts`, B1)
Seven, one per hero. A meter filled by lines and Perfects, kept between fights of a mission. When full, a large ULTIMATE
button; tapping it plays a 1.5 to 2.2 s cinematic (skippable by tap) and resolves a hero-specific effect.

### CombatMods additions (`src/core/mods.ts`, B1 lands in the first 15 minutes)
`elementGain?: Partial<Record<ElementId, number>>` (x charge), `surgePower?: Partial<Record<ElementId, number>>` (x effect),
`startCharge?: Partial<Record<ElementId, number>>` (0..1 at fight start), `ultGain?: number` (x), `ultPower?: number` (x),
`ultStart?: number` (0..1), plus the existing fields. Campaign, league and Belfry fights all accept `mods` from the loadout.

### Runes (`src/core/runes.ts`, B2)
`runeMods(save, loadout): CombatMods` merges equipped runes. Two sockets per loadout, a third at a high Warden level.
Runes come from chests, elites, bosses, league and the Forge; levels 1 to 5, upgraded with duplicates and tokens.

### Effects bus (`src/gfx/bus.ts`, A2 lands in the first 15 minutes)
`gfx.emit(event, data)` is a no-op when no stage is mounted. Events: `surge {element, target: 'foe'|'hero'}`,
`ult {hero, ms}`, `hit {grade, family, amount, heavy}`, `guard {grade}`, `break`, `death {boss}`, `phase`, `heal`, `status {id, on}`.

### Voice (`vo(id)` in `src/game/audio.ts`, B4 lands in the first 15 minutes)
`vo(id: string, opts?: {interrupt?: boolean})` plays `public/assets/audio/vo/<id>.mp3` if present, else does nothing.
Ids: `ann_perfect`, `ann_victory`, `<hero>_ult`, `<hero>_attack1..2`, `<hero>_hurt`, `<hero>_select`, `boss_c<n>_intro`,
`boss_c<n>_phase`, `boss_c<n>_defeat`, `story_<sceneId>_<lineNo>`. B3 writes every story and boss line to
`docs/VOICE_SCRIPT.json` (`[{id, speaker, text, direction}]`); B4 generates and masters them.

### 3D renders (Blender 5.3 as a Python module)
Queue every render through `/tmp/claude-0/s/019174727432/scratchpad/aaa/render.sh yourscript.py` (max 2 jobs, 2 threads each).
Cycles CPU: a 512 px prop takes about 6 to 10 s. Keep sources in `scripts/blender/<name>.py` (committed, reproducible).
Style: matches the painted art. Chunky, readable, bevelled, hand-painted colour with a dark ink outline (inverted-hull),
warm key from the upper left, glacier rim from the right, transparent film, AgX or Standard view, no photoreal noise.
Iterate by looking at the render next to existing art (`public/assets/img/wpn_*.webp`, `garrick_idle.webp`) at in-game size.
No Higgsfield credits exist; ElevenLabs is for audio only, never images.

## Byte budget (raw bytes in the single file; the cap is 16.78 MB of HTML)
Blocks and board 250 KB, chests 900 KB, UI kit 500 KB, arsenal and runes 350 KB, audio and voice 1000 KB,
stage masks 150 KB, story art 100 KB. A1 frees the room. Deliver WebP at the size it is shown x 2 (DPR), quality 70 to 82.

## Rules
- Agents never commit, push, publish or touch the artifact. The lead does.
- No dynamic `import()` in `src/`. Never `playwright install`. Never `node scripts/journey.cjs` with no args.
- Snapshot dev server on your own port (never reloads mid-test; restart it for new code):
  `VITE_CACHE=<your scratch dir>/vc npx vite --config /tmp/claude-0/s/019174727432/scratchpad/aaa/vite.frozen.config.mjs --port <port>`
  Stop only processes you started. The machine has 4 cores shared by about 11 agents: run one browser at a time, close it.
- New saves fields are optional and additive; old saves must load. Persisted combat state must resume.
- Respect reduced motion and the 125% text setting; tap targets at least 44 px; no text baked into art.
- No model names in code, comments or docs. No personal details anywhere.
- Done means: `npx tsc --noEmit` clean, `npx vitest run` green, screenshots looked at (not just taken) at 390x844 and 320x568.
