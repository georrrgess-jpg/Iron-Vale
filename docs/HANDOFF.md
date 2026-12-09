# Ironvale — handoff

> **Overhaul (Update One and Update Two):** see `docs/OVERHAUL_HANDOFF.md` for what changed, how it was verified, and the
> honest limitations. The table below describes the v1 baseline; where they differ, the overhaul handoff is current.

## Status

The game is playable end to end in the browser. It is built against `docs/Ironvale_Game_Design.md` v2.1 and the four concept
sheets.

| Area | State |
| --- | --- |
| Core rules (`src/core`) | **Implemented and tested.** Covers the board, piece pool and fair deals (solver-checked), strike and defense timing windows, hero abilities, the five weapon families and per-weapon perks, enemy intents, statuses, boss phases, and the hazards for chapters 2–10. Rules are deterministic and seeded. |
| Campaign content | **Implemented.** 10 regions × 8 missions (80), 10 bosses with 2–3 phases, a 3-star objective set per mission, first-clear rewards, and hero unlocks per chapter. |
| Progression and economy | **Implemented and tested.** Covers transactions (idempotent per txId), stars, chests with snapshot pools, disclosed odds, the guaranteed Epic+ within 10 opens, the tutorial chest, duplicate → mastery → tokens, the token catalog, pursuit goals, and practice (Try Weapon). |
| Saves | **Implemented and tested.** Writes are synchronous before any animation. A backup copy is kept and loaded if the main save is corrupt, and old saves are migrated. Mid-combat state is saved after every committed action and can be resumed from Home or the mission preview. A committed chest reveal that was never shown resumes on next launch. |
| Menus (from the concept sheets) | **Implemented as live UI.** Includes title with startup animation, Home, campaign map, mission preview, Heroes (heroes and skins, with swing preview), Collection (filters, detail, catalog), Settings and calibration, and pause. |
| Combat screen | **Implemented.** Drag with lift and snap, ghost preview with pending Attack/Guard gains, clear sweep, the strike and guard timing bar, enemy attacks, abilities, breakout from a jammed board, tutorial coaching, pause, and resume. |
| Rewards | **Implemented.** The Victory screen shows stars and unlocks. The chest reel follows the §7 timing, settles on the committed item, offers Skip and odds, and plays a shorter reel for duplicates. The tutorial chest uses a direct reveal. The item result offers Try Weapon / Equip & Play / Keep Current, and the Defeat screen offers Retry (same seed) or Change Loadout. |
| Art | **Generated and integrated.** All 126 images come from Higgsfield; see `docs/asset_manifest.md`. Every enemy, all 24 weapons, 10 maps, 10 battle backdrops, 6 heroes with idle, battle and attack stances, all 15 skins, chest, trophy, logo, and app icon. |
| Audio | **Overhauled.** 10-cue adaptive soundtrack, 17 sample SFX plus procedural voices, buses and ducking; see `docs/AUDIO.md`. |
| Accessibility | **Implemented.** Reduced motion (follows the system setting unless overridden), toggles for screen flash and shake, shape glyphs on tiles for colour-blind players, timing assist (wider windows, same loot), a latency offset and tap-along calibration, 44 px minimum targets, and ARIA labels and roles on controls. |

## Checks performed

- `npm test`: 139 Vitest tests pass. Acceptance scenarios 1, 2, 3, 4, 5, 6 and 8 from brief §12 have explicit tests. Scenario 7
  holds by construction because skins are not an input to the combat core; only the hero and weapon are.
- The economy simulation is in `docs/economy_simulation.md`.
- `npm run build` passes, and so does `tsc --noEmit` in strict mode.
- A browser automation played mission 1-1 through both encounters using real pointer drags and timing taps. It then went through
  victory, the tutorial chest and Equip & Play with no console errors. Normal and duplicate chest reels, odds modal, defeat and
  practice were exercised the same way.
- A separate QA pass covered phone viewports 360×740, 390×844 and 430×932, and 844×390 landscape. It found 4 bugs that trapped or broke
  play: practice could not be exited; calibrating from in-combat Settings left a Pause dialog that would not close; opening
  Settings mid-prompt let the timing bar run; map nodes sat off the painted path. All four were fixed and re-checked in the
  browser. The layout fixes, also re-checked:
  - reveal buttons now fit at 360×740;
  - the Heroes screen no longer shifts sideways;
  - the hint and intent chip on short screens no longer cover the enemy;
  - small-phone text no longer wraps or clips, and tap targets meet 44px.
  Opening several chests in a row now works from both Home and Campaign.

## Known limitations / not yet proven

- **Portrait only.** On short landscape screens (under 560px tall) a rotate-your-device card is shown instead of the game.

- **Fun, balance and retention are unproven.** The brief (§12, §18) calls for playtests with 5–8 target players. Enemy HP and
  damage curves for chapters 3–10 are tuned on paper and by simulation, not by human play.
- **Hero stances.** Every hero has bespoke idle, battle and attack art. Garrick also has bespoke guard and victory poses.
  The other heroes' guard reuses the battle stance with the weapon raised in code, and their victory pose reuses idle.
  Non-default skins have idle art only, so in combat they hold the idle stance.
- **Twin-blade weapons after chapter 1** reuse one dagger sprite in both hands. Twin Fangs has distinct main and off-hand art.
- **Bows** are held like a one-handed weapon, with no draw animation.
- **Campaign map nodes** use one layout for all 10 maps. The later maps were generated to follow the chapter 1 path, so the
  nodes sit on or very near the painted path, but they are not pixel-matched.
- **No server or cloud save.** Progress lives in `localStorage`, with an in-memory fallback when storage is blocked.
- **Haptics** use `navigator.vibrate`, which iOS Safari ignores.
