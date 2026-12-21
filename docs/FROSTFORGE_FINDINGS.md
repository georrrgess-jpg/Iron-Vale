# Frostforge update: critic and QA findings

Reviewer pass over the 7-stream Frostforge swarm (plan: `docs/FROSTFORGE_PLAN.md`), played on a fresh save and an
advanced save (chapters 1-10 cleared, chapter 11 open, level 22, every hero) at 390x844 and 320x568 in headless
Chromium (Vite dev server, port 5190).

Screenshots are under `/tmp/claude-0/s/019174727432/scratchpad/critic/` (written `…/` below):
- `…/390x844/` and `…/320x568/` hold the scripted playthrough. File names are `<phase>-<step>.png`, with these phases:
  `intro`, `combat`, `unbox`, `menus`, `league` and `extra` (season settle, real defeat, chapter 11 victory).
- `…/la/<vp>/` holds the layout-audit state captures.
- `…/sheet_*.png` and `…/s_*.png` are contact sheets of the above.

Severity: **P0** broken, **P1** clearly bad (fix before shipping), **P2** polish.

## Gate results

| Check | Result |
|---|---|
| `npx tsc --noEmit` | clean |
| `npx vitest run` | 35 files, 603 tests, all pass |
| `node scripts/route_stress.cjs --url :5190` | all checks PASS (warm switch p50 28.6 ms, p95 106.7 ms at 1x) |
| `node scripts/layout_audit.cjs` (390x844, 320x568) | 39 + 33 errors, 32 + 63 warnings (details in findings A8, G4, G7, G8, C6; the rest are long-name stress truncations) |
| `node scripts/layout_audit.cjs --no-shots --text 125` | see the end of this file |
| Console / page errors during all playthroughs | none |

No P0s were found: every flow completed (intro, tutorial, mission, boss, defeat, victory, every rarity reveal, vault,
league bout, promotion, Frost tier, season settle and claim, Belfry, Feats, Journal and Settings).

---

## A. Shell, menus and icons (Stream A)

**A1. P1. All screens: the "Feats are here" toast follows the player everywhere and covers content.**
- What's wrong: on an advanced save the toast ("29 rewards already earned") stays up across Home, Campaign, the
  mission preview and the Proving Grounds hub. It sits over the preview art, fades over the boss title and covers the
  league rank emblem.
- Evidence: `…/390x844/menus-campaign-c11.png`, `menus-preview-c11.png`, `menus-preview-c11boss.png`,
  `extra-season-claimed.png`, `320x568/league-hub.png`.
- Files: `src/ui/feats.ts` (toast), `src/ui/retention.ts`.
- Fix: show it once, on Home only. Auto-dismiss it after about 4 s, never render it over pushed screens, and anchor it
  below the top bar, not mid-screen.

**A2. P1. Returning player: announcements stack.**
- What's wrong: on one session, the first trip to Campaign fires the Belfry "New mode unlocked" modal while the Feats
  toast is up, and the league announcement is queued behind it. That is three interruptions before the first tap. My
  scripted run was blocked by the modal intercepting taps.
- Evidence: `…/390x844/menus-error.png`, `s_m1.png`.
- Files: `src/ui/screens/climb.ts` (announcement), `src/ui/screens/league.ts:528`, `src/ui/feats.ts`.
- Fix: one global announcement queue, at most one per session, shown on Home after a victory, never on a tab switch.

**A3. P1. Home: too many competing claim CTAs.**
- What's wrong: the advanced Home shows all of these at once:
  - a gift icon with a "15" badge
  - a "Claim 21" level chip
  - "Open chest ×2"
  - "Claim all"
  - "0/3 goals"
  - a "READY NOW: Free chest. Claim" card
  - the "RANKED 3/3" chip

  That is seven reward affordances fighting PLAY. It does not read as a professional mobile home screen.
- Evidence: `…/390x844/league-home.png`, `…/la/390x844/stress-home.png`.
- Files: `src/ui/screens/home.ts`, `src/ui/goals.ts`, `src/ui/level_home.ts`.
- Fix:
  - Fold the claimables into the one Rewards button, which carries the count badge.
  - Keep one contextual "next step" card under PLAY.
  - Move goals into the Rewards hub.

**A4. P1. Home: the Proving Grounds entry is a tiny unnamed chip.**
- What's wrong: the new headline feature appears only as a 100 px "RANKED 3/3 today" chip floating over the hero art.
  It never says "Proving Grounds", and it overlaps the mission card. Layout audit at 320x568: `control-overlap
  mission-card <> lg-entry 109x48`, `text-over-control "Ranked"`.
- Evidence: `…/390x844/league-home.png`, `…/la/320x568/stress-feat-toast.png`, `layout.txt`.
- Files: `src/ui/screens/league.ts:113` (`leagueEntry`), `src/ui/screens/home.ts`.
- Fix: a full-width Proving Grounds card with the tier emblem, Glory bar and "3 ranked fights left", in the slot under
  PLAY, or a sixth nav destination.

**A5. P2. Victory screen: the sticky token pill covers the XP total.**
- What's wrong: when the screen is scrolled, the "1045" token pill sits on top of the "+212 XP" value in the Experience
  card.
- Evidence: `…/390x844/extra-victory-final.png`, `extra-victory-final-bottom.png`.
- Files: `src/ui/screens/rewards.ts` (victory), `src/ui/css/update_flow.css`.
- Fix: reserve the pill's height in the scroll padding, or keep the pill in the non-scrolling header.

**A6. P2. Copy still says "gold" where the colour is now ember.**
- What's wrong: the Today sheet says "Hit the gold zone while you win", and the first-use sweep hint says "The gold
  centre is Perfect". The Perfect band is ember/white now.
- Evidence: `…/la/390x844/stress-today-sheet.png`, `…/crop_sweep.png`.
- Files: `src/ui/screens/combat.ts:1290`, the daily-goal copy in `src/core/daily3.ts` and `src/ui/goals.ts`.
- Fix: "the bright centre" or "the ember centre". Grep for `gold zone|gold centre`.

**A7. P2. Warden Path: the sticky chips hide the rank-band header.**
- What's wrong: the "Now" and "Next big reward" chips sit over the band title, so "SLAG WARDEN" is half hidden.
- Evidence: `…/390x844/menus-level.png`, `…/la/390x844/stress-level-mid.png`.
- Files: `src/ui/css/level.css`, `src/ui/screens/level.ts`.
- Fix: add the chips' height to the band header's `scroll-margin-top` or `top` offset.

**A8. P2. Campaign: the chapter-brief bar is under-height and its star counters spill out.**
- What's wrong: `button.cmp-brief` is 34 px tall at 320 and 40 px at 390, under the 48 px target, and the `12` and `24`
  star numbers render outside the button. `chb-go` is 52x34.
- Evidence: `…/layout.txt` (campaign-c1, campaign-c5, campaign-rewards), `…/la/390x844/fresh-campaign-c1.png`.
- Files: `src/ui/css/map.css`, `src/ui/screens/campaign.ts`.
- Fix: min-height 48 px, and put the star ticks inside the button's padding box.

**A9. P2. Chapter picker and brief: chapter themes still carry lavender and gold.**
- What's wrong: `--p` and `--a` come from `CHAPTERS[].theme`:
  - Ashgate is `#9D85C4` lavender with `#D9AC5C` gold.
  - The Broken Crown is `#2E2440` violet with gold.

  The brief header tint and the left stripes in the World Map are lavender and yellow-gold.
- Evidence: `…/s_br.png` (`390x844/brief-c1.png`, `390x844/chapters.png`).
- Files: `src/core/content/campaign.ts:39-48`, `src/ui/screens/campaign.ts:165,249`.
- Fix: remap the theme colours to the Frostforge palette, or derive the stripe from `--teal` and `--gold` with a
  per-chapter hue only in art, not in chrome.

**A10. P2. Defeat: the XP nudge appears twice.**
- What's wrong: "Almost there! 61 XP to Level 24. The next run gets you closer." appears in the Consolation card, and
  then an "ALMOST THERE 61 XP to Level 24. Fight for it" card repeats it. "Fight for it" duplicates RETRY directly
  below it.
- Evidence: `…/390x844/extra-defeat1.png`.
- Files: `src/ui/xp_tally.ts`, `src/ui/screens/rewards.ts` (defeat `defeatNext`).
- Fix: drop the second card when it targets the same level, or replace it with a different nudge (a hero rank, a
  contract).

## B. Combat (Stream B)

**B1. P1. Battle arenas: the backgrounds are still purple and magenta.**
- What's wrong: the Ashgate training-yard arena, used by chapter 1 and by Practice, is a pink and lavender sunset with
  violet arches. It is the first thing a new player fights in, and it is exactly the purple the user asked to remove.
  Chapter 10 is a violet storm as well.
- Evidence: `…/390x844/intro-after-play.png`, `sheet_tut.png`, `combat-pause.png`, `…/320x568/intro-tut-sweep0.png`.
- Files: battle art under `src/assets` (chapter 1 and 10 arenas), the `chapterArt` filter in
  `src/core/content/campaign.ts:320`, `scripts/recolor_frostforge.py`.
- Fix: run the Frostforge recolour over the chapter 1 and 10 arena and map art (desaturate magenta, shift to dusk
  blue), or add a per-chapter CSS grade filter like the one chapter 11 uses.

**B2. P1. Sweep panel: the first-use hint box is purple with a gold border.**
- What's wrong: `.combat-screen .thint.first` uses `background: rgba(74,48,98,.55)` and
  `border: rgba(217,172,92,.6)`. The sampled fill is rgb(45,35,69). It sits in the middle of the new glass sweep panel
  on every first-use prompt, campaign and league alike.
- Evidence: `…/crop_sweep.png`, `crop_sweeplive.png`, `390x844/league-bout-sweep0.png`.
- Files: `src/ui/css/update_combat.css:170`.
- Fix: `background: rgba(15,23,36,.7); border: 1px solid var(--line); color: var(--ivory)`.

**B3. P2. Boss intro card is nearly illegible and truncated.**
- What's wrong: "BOSS / THE RIMEFORGED KING" is drawn in dark brown serif on near-black. The description ends in
  "…shatter its Rime..." with an ellipsis.
- Evidence: `…/390x844/combat-boss-start.png`.
- Files: `src/ui/screens/combat.ts` (boss intro), `src/ui/css/update_combat.css` or `combat_frost.css`.
- Fix: ivory title with an ember underline, and the full description (2-3 lines) with no clamp.

**B4. P2. HUD intent row truncates move names.**
- What's wrong: the intent row shows "Raise Ham...", "Next: Glacier Fall ...", "Rose ..." and "Next: Thorn ...". At
  320 almost every boss move is cut.
- Evidence: `…/390x844/combat-boss-sweep1.png`, `…/320x568/league-bout-start.png`.
- Files: `src/ui/battle_hud.ts`, `src/ui/css/hud2.css`.
- Fix: drop the "Next:" prefix into an icon, allow 2 lines, or show the next move only on tap.

**B5. P2. HUD name labels are tiny and wrap.**
- What's wrong: the foe name is set in about 8 px caps inside the HP bar, and "THE RIMEFORGED KING" wraps to two lines
  in that space. "HP 120/120" is similarly small.
- Evidence: `…/390x844/combat-boss-phase.png`.
- Files: `src/ui/css/hud2.css`.
- Fix: put the name above the bar at 11-12 px, shorten boss names with a `shortName`, and keep the number in the bar.

**B6. P2. Sweep: the cue state reads as disabled.**
- What's wrong: during the cue ("READY ◆◆◆"), STRIKE and GUARD sit under a 55% dark overlay (`.tb-dim`) with grey text.
  The biggest control on screen looks disabled until the cursor moves.
- Evidence: `…/crop_sweeplive.png` (left: cue, right: sweeping).
- Files: `src/ui/css/combat_frost.css:405`, `sweep2.css:106-108`.
- Fix: dim to about 25% and keep the label white, or pulse the button in once on cue.

**B7. P2. Sweep: the "»" and "«" chips beside the track look like buttons.**
- What's wrong: they are unexplained, and they read as small (about 32x16) tap targets.
- Evidence: `…/crop_sweep.png`.
- Files: `src/ui/css/sweep2.css` and `src/ui/screens/combat.ts` (timing panel markup).
- Fix: replace them with subtle arrows inside the track ends, or remove them.

**B8. P2. Strike preview vs dealt damage on shielded turns (verify).**
- What's wrong: on the Slag Golem ("Shielded turns halve your damage"), the panel read "22 DAMAGE" at Perfect, and the
  hit popup showed 11.
- Evidence: `…/390x844/combat-m-sweep0-hit.png`, `combat-post300.png`.
- Files: `src/ui/screens/combat.ts` (timing card damage), `src/core/damage_explain.ts`.
- Fix: if the halving is real, show "22 → 11 (shielded)" in the card.

**B9. P2. Combat: the "+1 BONUS" dashed chip has no explanation.**
- What's wrong: it sits beside Attack and Guard with no label and no tap-help.
- Evidence: `…/390x844/combat-start.png`, `combat-boss-phase.png`.
- Files: `src/ui/battle_hud.ts`, `src/ui/css/hud2.css`.
- Fix: label it ("Gem +1 Guard") or give it a tap tooltip like the other chips.

**B10. P2. Defeat: the cause line contradicts itself.**
- What's wrong: "Mire Stalker's Reed Lash hit you for 4, through a Perfect guard. Your guard of 4 absorbed 4 first."
  If 4 were absorbed, the hit was 0.
- Evidence: `…/390x844/extra-defeat1.png`.
- Files: `src/ui/defeat_copy.ts`.
- Fix: compute the line from the actual pre-mitigation and post-mitigation numbers, and skip the guard clause when
  `absorbed >= raw`.

**B11. P2. Combat CSS: a large leftover purple and yellow literal debt.**
- What's wrong: most of it is masked by `combat_frost.css` today, but it leaks wherever an override is missing (B2 is
  one such leak). Purple and yellow hex/rgba literals outside rarity rules, from a scan of hue 255-330 and 42-65 with
  S above 0.25:

  | File | Purple | Yellow |
  |---|---|---|
  | `update_combat.css` | 57 | 44 |
  | `combat.css` | 54 | 23 |
  | `hud2.css` | 24 | 17 |
  | `board2.css` | 15 | 13 |
  | `sweep2.css` | 6 | 26 |
  | `sweep.css` | 3 | 14 |
  | `damage_fx.css` | 3 | 12 |

- Evidence: run `python3 …/hue.py`.
- Files: as listed.
- Fix: replace the literals with tokens, or delete the dead legacy rules that `combat_frost.css` fully overrides.

## C. Loot and chests (Stream C)

**C1. P1. Economy: the Mythic guarantee can never trigger, and most players will never see a Mythic.**
- `MYTHIC_PITY_LIMIT = 15` (`balance.ts:22`). There are only 14 Aurora Vaults in the game:
  - 11 boss first clears (`progression.ts:322`)
  - Warden levels 20, 40 and 60 (`xp.ts:117`)

  The 15th vault never exists.
- Expected Mythics for a 100% player:
  - Vaults: 14 × 3% ≈ 0.42.
  - Normal chests: about 1 in 440 per chest (simulated with pity), so about 0.2 over the whole campaign.
  - That gives about a 55% chance of finishing everything without a single Mythic.
- Mythics are also region-gated: Starfall is region 10 and Auroracleave region 6. Vaults from the chapter 1-5 bosses
  have no eligible Mythic, so the 3% shown on early vaults is redistributed.
- Legendaries are fine: about 1 per 34 normal chests, plus about 11% per vault. That is rare, as requested.
- Evidence: `…/390x844/unbox-vault-odds.png` ("15 vaults at most"), `src/core/chest.ts:170-176`.
- Files: `src/core/balance.ts`, `src/core/chest.ts`, `src/core/xp.ts`.
- Fix:
  - Set `MYTHIC_PITY_LIMIT = 8`.
  - Add vault sources: first Frost tier, season #1, Feats score milestones.
  - Make Mythics region-free in vaults, so every vault can roll one.

**C2. P1. Mythic reveal is labelled "SIDEGRADE".**
- What's wrong: the most epic moment in the game (Starfall, Mythic) ends on a grey "SIDEGRADE" pill, because base ATK 10
  is not above the equipped weapon's. The CTA also drops from gold to plain.
- Evidence: `…/390x844/unbox-mythic-4.png`.
- Files: `src/ui/screens/rewards.ts:816` (`sidegrade`).
- Fix: never show sidegrade or downgrade for legendary and mythic. Lead with the unique perk, and keep the gold glowing
  CTA.

**C3. P1. The Aurora Vault has no presence outside the reveal.**
- What's wrong: with a vault in inventory, Home shows the generic "Open chest ×2" with the generic chest icon. The
  Rewards hub has no vault row. The player cannot tell they own a premium chest until it opens.
- Evidence: `…/390x844/unbox-home-with-vault.png`, `unbox-rewards-hub.png`.
- Files: `src/ui/screens/home.ts`, `src/ui/goals.ts` (rewards hub), `src/ui/chest_art.ts`.
- Fix:
  - Add a dedicated "Aurora Vault" row with the vault art, the "Mythic 3%" odds and the mythic-pity meter.
  - Open vaults first, or let the player choose.
  - Show the vault icon on Home with an aurora shimmer.

**C4. P1. Chest art: both chests share one silhouette with crossed chains and a padlock.**
- What's wrong: the Victory Chest and the Aurora Vault are the same box. The X of chains and the padlock read as
  "locked" or "forbidden" rather than "reward". The vault differs only by a crystal crown and a dark plum-grey body,
  which is not a distinct, appealing new chest.
- Evidence: `…/sheet_u_common.png`, `sheet_u_mythic.png`, `sheet_u_legendary-vault.png`.
- Files: `src/ui/chest_art.ts`, `src/ui/css/unbox.css`.
- Fix:
  - Remove the X chains; use banded steel straps and a glowing clasp.
  - Give the vault its own silhouette: taller, rounded crystal lid, aurora ribbons, a cyan and crimson inner glow.
  - Give the vault body glacier steel, not plum.

**C5. P1. Victory loot tiles: item names break mid-word.**
- What's wrong: "CINDERMA / UL", "ANCHORJA / W", "KINGSFORG / E" and "CROWNFAL / L" are real names, not stress names.
- Evidence: `…/la/390x844/stress-victory-loot.png`, `…/390x844/extra-victory-final.png`.
- Files: `src/ui/css/itemkit.css` (a `word-break: break-all` or a too-narrow fixed-width `.ik-tile` name).
- Fix: `overflow-wrap: normal; word-break: normal`, a font-size step-down for names over 9 characters, and a 2-line
  clamp on word boundaries.

**C6. P2. Mythic opening: the giant "MYTHIC" backdrop word is clipped at both screen edges.**
- Evidence: `…/390x844/unbox-mythic-3.png`.
- Files: `src/ui/css/unbox.css`.
- Fix: `font-size: min(22vw, …)`, or letter-space it inside the safe width.

**C7. P2. Reveal shows the family line instead of the weapon's perk.**
- What's wrong: the Epic "Ruin" and the Common "Gatekeeper" reveal cards both say "Double clears break armor", the
  greatsword family text from `components.ts:62`. Nothing tells the player why the Epic is better.
- Evidence: `…/390x844/unbox-common-4.png`, `unbox-epic-4.png`.
- Files: `src/ui/screens/rewards.ts` (reveal stat line), `src/ui/components.ts`.
- Fix: show `Perk: <weapon perk>` on the reveal, with the family line secondary.

**C8. P2. Attack numbers are inconsistent between screens.**
- What's wrong: Sunspear is base 10. The Armory showcase shows "ATK 12", while the reveal and the detail sheet show
  "13.2". Other cards show decimals ("ATK 11.3").
- Evidence: `…/la/390x844/fresh-armory.png`, `…/390x844/unbox-legendary-4.png`, `menus-armory-detail.png`.
- Files: `src/ui/screens/collection.ts`, `src/ui/screens/rewards.ts`, `src/ui/itemkit.ts`.
- Fix: one formatter, integer display everywhere, and "(+x mastery)" as a secondary line.

**C9. P2. Reveal pacing is long for frequent rarities.**
- Measured from the tap to the actions appearing:

  | Rarity | Time |
  |---|---|
  | Rare | 6.0 s |
  | Epic | 6.6 s |
  | Legendary | 7.6 s |
  | Mythic | 8.7 s |

  A Rare comes from most chests, and 6 s each gets tedious with "Open next".
- Evidence: `…/timing.cjs` output; frames in `…/sheet_u_rare.png`.
- Files: `src/ui/unbox.ts`.
- Fix:
  - Rare at most 3 s, Epic 4.5 s.
  - Keep the long build-up for Legendary and Mythic.
  - Tap anywhere to fast-forward a stage.

**C10. P2. The odds modal for normal chests omits Mythic, with no explanation.**
- What's wrong: the header tiles show Common, Rare, Epic and Legendary only, with no line saying Mythic exists or that
  it comes from Aurora Vaults. The plan says 0.2%.
- Evidence: `…/la/390x844/stress-chest-odds.png`.
- Files: `src/ui/screens/rewards.ts` (`oddsModal`).
- Fix: always show the Mythic tile (0% or 0.2%) with "Mostly from Aurora Vaults".

**C11. P2. Aurora Vault odds title wraps and crowds the close button.**
- What's wrong: the plaque reads "AURORA VAULT / ODDS" on two lines.
- Evidence: `…/390x844/unbox-vault-odds.png`.
- Files: `src/ui/screens/rewards.ts`, `src/ui/css/rarity.css`.
- Fix: title "Vault odds", or a smaller plaque size.

**C12. P2. Loot CSS: leftover purple and yellow literal debt.**
- What's wrong: `itemkit.css` has 30 purple and 21 yellow literals, `unbox.css` 19 and 6, `rarity.css` 7 purple,
  outside rarity selectors.
- Evidence: `…/hue.py`.
- Files: as listed.
- Fix: tokens only. Violet and amber allowed only under `.r-epic` and `.r-legendary`.

## D. Campaign and content (Stream D)

**D1. P1. Campaign maps for chapters 1-10 are still purple-dominated.**
- What's wrong: Ashgate has magenta trees and a violet sky, and The Broken Crown has a violet storm. The campaign is
  the most-seen screen. Chapter 11 (teal Frostforge) shows the new style well, which makes the contrast worse.
- Evidence: `…/la/390x844/fresh-campaign-c1.png`, `stress-campaign-c10.png`, `…/390x844/menus-campaign-c11.png`.
- Files: map art in `src/assets`, `src/ui/screens/map_art.ts`, `scripts/recolor_frostforge.py`.
- Fix: a Frostforge pass on the chapter 1 and 10 maps (pull magenta toward dusk blue), or a CSS grade per chapter.

**D2. P1. Chapter 11, the headline new content, is recoloured chapter 5.**
- What's wrong: `art: { chapter: 5, filter: 'hue-rotate(172deg)…' }`. The map, the arena, the boss and the regulars are
  all hue-rotated reuse:
  - the boss (The Rimeforged King) is a recoloured Furnace King
  - the Frost Acolyte is a recoloured cultist
  - the Ember Wraith is a recoloured existing foe

  Players who reach chapter 11 will notice.
- Evidence: `…/390x844/menus-preview-c11.png`, `menus-preview-c11boss.png`, `combat-boss-phase.png`.
- Files: `src/core/content/campaign.ts:49`, `src/core/content/enemies.ts`.
- Fix: at minimum, give the boss its own silhouette with an SVG overlay (ice crown, frost hammer, crystal growth) and
  the chapter its own map layout. Ideally, use new art.

**D3. P1. Rarity does not map to power, and the new chapter 11 legendary is the weakest weapon class.**
- Base attack by rarity:

  | Weapon | Rarity | ATK |
  |---|---|---|
  | Rimeforge (chapter 11 signature) | Legendary | 9 |
  | Starfall | Mythic | 10 |
  | Gatekeeper (starter) | Common | 10 |
  | Anchorfall, Kingsforge, Thunderpeal | Epic | 12 |

  So the chapter 11 reward sits below the starter, and a Mythic sits below three Epics. Combined with C2, this is why
  progression "doesn't make sense".
- Evidence: `src/core/content/items.ts` WEAPON_DATA (listed by rarity in the review notes), `…/390x844/unbox-mythic-4.png`.
- Files: `src/core/content/items.ts`, `src/core/balance.ts`.
- Fix: a floor per rarity (common 9-10, rare 10-11, epic 11-12, legendary 12-13, mythic 13-14), or explicit
  "sidegrade by design" messaging with perks that clearly scale.

**D4. P2. Preview: boss names truncate in the title.**
- What's wrong: "THE RIMEFORGED..." is cut. With the stress names, mission titles also clamp.
- Evidence: `…/390x844/menus-preview-c11boss.png`, `…/la/390x844/stress-preview-boss.png`.
- Files: `src/ui/screens/preview.ts` and its CSS.
- Fix: 2-line title with an auto-shrink step. Move "REC Lv" and "BOSS" below the name when it is long.

**D5. P2. Preview loadout breaks the hero name letter by letter.**
- What's wrong: with a long hero name, the name renders as "IRONHEA / RT THE / STEADFAS / T".
- Evidence: `…/la/390x844/stress-preview-boss.png`.
- Files: `src/ui/screens/preview.ts` and its CSS (`.pv-hero` name).
- Fix: `word-break: normal`, and an ellipsis on the second line.

## E. Proving Grounds league (Stream E)

**E1. P1. League rewards are far too small to make the feature feel rewarding.**
- All tier rewards together pay **38 tokens** for the lifetime of the save.
- Weekly placement pays at most **8 tokens** and one Epic+ chest (for 1st place):
  - 2nd-3rd place: 5 tokens.
  - 4th-10th place: 0 tokens.
  - 11th and below: XP only.
- Single bouts pay XP only ("Tokens never come from single fights").
- Reaching Frost Champion, the top tier, pays the same Epic+ chest as Ember, and no Aurora Vault.
- For comparison, chapter bounties are 20-45 tokens and mastery ranks pay 10-60 tokens.
- The season modal I got paid "+60 XP" (screenshot below).
- Evidence: `src/core/league.ts:76-90`, `…/390x844/league-promo3.png`, `league-frost3.png`, `extra-season-a.png`.
- Files: `src/core/league.ts`.
- Fix:
  - Weekly tokens 40/25/15/10/5 by band.
  - A Victory Chest per 3 ranked wins a day.
  - An Aurora Vault for the first Frost and for season #1.
  - Ember and Frost frames as animated frames.

**E2. P1. Bout result screen looks unfinished.**
- What's wrong:
  - The background is a flat dark gradient.
  - The only art is a 32 px opponent avatar, with no hero, rival or scene.
  - The bottom 45% of the screen is empty.
  - The "VICTORY" banner (a tilted cyan slab) does not match the campaign Victory plaque.
- Evidence: `…/390x844/league-result3.png`, `league-promo1.png`, `…/320x568/league-result1.png`.
- Files: `src/ui/screens/league.ts` (`leagueresult`), `src/ui/screens/league_art.ts`, the league CSS.
- Fix:
  - Reuse the campaign victory scene (hero rig against the defeated rival).
  - Use the shared ribbon plaque.
  - Animate the Glory bar filling and the emblem pulsing.
  - Put the next challenger teaser in the empty space.

**E3. P1. Proving Grounds hub: the token pill is clipped off the right edge.**
- What's wrong: at both viewports the "640" pill runs past the screen edge. The long title plaque pushes it out.
- Evidence: `…/390x844/league-hub.png`, `…/320x568/league-hub.png`.
- Files: the league CSS (header) and `src/ui/screens/league.ts`.
- Fix: use the shared top-bar component (back, title, pill) used by Mastery and Warden Path, and let the title shrink.

**E4. P2. Promotion: the rank card contradicts itself.**
- What's wrong: before the tier overlay the card reads "IRON I · 299 +42" with the bar full but labelled "0 / 100".
- Evidence: `…/390x844/league-promo1.png`.
- Files: `src/ui/screens/league.ts` (result Glory tally).
- Fix: tally the bar and label from the same animated value, and show "Promoted!" at the rollover.

**E5. P2. Challenger cards show unlabelled numbers.**
- What's wrong: each card shows "13" over "+35 -6" in tiny type, with no "Glory" label and no win/loss icons.
- Evidence: `…/390x844/league-hub.png`.
- Files: `src/ui/screens/league.ts`.
- Fix: "Glory 13" and "Win +35 / Loss −6", with ▲ and ▼ icons.

**E6. P2. Season settle: the placement does not match the hub.**
- What's wrong: the modal says "#17 of 21 · Bronze I", while the hub behind it reads "#15". The reward is XP only (see
  E1).
- Evidence: `…/390x844/extra-season-a.png`.
- Files: `src/core/league.ts` (`syncLeague` and `standings`), `src/ui/screens/league.ts`.
- Fix: label the hub "This week", label the modal "Last week", and render last week's final table behind the modal.

**E7. P2. Ranked twists are invisible in the fight.**
- What's wrong: the twist rule (for example Colossus: "+25% HP, hits 10% softer") shows only as a word in the top
  title.
- Evidence: `…/390x844/league-bout-start.png`.
- Files: `src/ui/screens/league.ts` (fight hook), `src/ui/screens/combat.ts`.
- Fix: a twist chip with an icon under the foe's HP bar, and tap for the rule.

**E8. P2. "NEXT BOUT" wraps onto two lines at 320.**
- Evidence: `…/320x568/league-result1.png`.
- Files: the league CSS.
- Fix: label it "Next", or reduce letter-spacing on narrow screens.

**E9. P2. New players get no teaser for the Proving Grounds.**
- What's wrong: the league unlocks after the chapter 2 boss. A fresh Home and Campaign never mention it, although the
  chapter 2 brief lists it.
- Evidence: `…/390x844/league-home-fresh-noleague.png`.
- Files: `src/ui/screens/league.ts` (`leagueEntry` returns null while locked).
- Fix: a locked card, "Proving Grounds: beat Thornmother (2-8)", so the long-term hook is visible from minute one.

## F. Title, intro and hero art (Stream F)

**F1. P1. Sable is visibly out of style next to the painted heroes.**
- What's wrong: Sable is flat vector with boxy tube limbs, flat fills, almost no shading and a deadpan cartoon face. Next
  to the painted Garrick on the title and in the Heroes roster, it reads as clip-art. The roster thumbnail is also paler
  and smaller than the others.
- Evidence: `…/crop_title_heroes.png`, `…/390x844/menus-heroes-sable.png`, `menus-heroes.png`, `intro-t7000.png`.
- Files: `src/ui/hero_art_sable.ts`.
- Fix:
  - Layered gradients per shape (form shading plus rim light in `--teal-hi`).
  - Fur strokes on the ruff and tail.
  - Darker ink outline that varies in weight.
  - A painted-style cloak with folds.
  - Proportions closer to the painted rigs.
  - Scale the thumbnail to match the others' fill.

**F2. P1. Heroes screen: Sable's weapon and ears overlap the identity line.**
- What's wrong: the identity line "ICE-WOLF WARDEN OF THE FROST…" is crossed by the sword and the ear, and it is also
  truncated.
- Evidence: `…/390x844/menus-heroes-sable.png`, `menus-heroes-sable-pushed.png`.
- Files: `src/ui/hero_art_sable.ts` (viewBox and anchor), `src/ui/css/heroes.css`.
- Fix: fit Sable into the same box as the painted heroes (left column), and give the identity line 2 lines.

**F3. P2. Title composition.**
- What's wrong:
  - Sable stands at the far left edge, with the tail cut at x≈0, while Garrick is centred on the pedestal.
  - The arches and sky still carry a lavender haze.
  - At 320 the "PLACE. STRIKE. CONQUER." tagline nearly touches both edges.
- Evidence: `…/crop_title_heroes.png`, `…/320x568/intro-t7000.png`.
- Files: `src/ui/screens/title.ts`, `src/ui/css/update_title.css`, the title background art.
- Fix: bring Sable inside the pedestal at 85% scale behind Garrick, grade the background, and clamp the tagline font
  size.

**F4. P2. Intro is short and generic.**
- What's wrong: the first about 900 ms are near-black with a faded "TAP FOR SOUND". Then the logo glints in over the
  same title art. There is no Frostforge-specific beat (frost sweeping across the logo, aurora, an ember spark), and
  "TAP FOR SOUND" sits over the scene until PLAY appears.
- Evidence: `…/sheet_intro.png` (`390x844/intro-t300.png` … `intro-t7000.png`).
- Files: `src/ui/screens/title.ts`, `src/ui/screens/title_fx.ts`.
- Fix: a 2.5 s sequence (aurora band sweeps in, frost crystallises the logo, an ember spark lights the diamond), and
  move "Tap for sound" to a small corner icon.

## G. Mastery, loadout and levels (Stream G)

**G1. P1. The mastery rank-up moment is not epic.**
- What's wrong: it is a static panel with a grey hex medallion, small type, a reward list and an orange button. It has
  no tier-coloured burst, no weapon art and no aura reveal. "Silver tier: Silver aura now glows on Gatekeeper" is
  stated, not shown.
- Evidence: `…/390x844/menus-rankup-1.png`, `…/la/390x844/stress-mastery-rankup.png`.
- Files: `src/ui/mastery.ts` (`rankUpMoment`), `src/ui/css/mastery.css`.
- Fix:
  - Full-screen moment.
  - The weapon icon rises with the new aura applied.
  - The medallion flips from the old rank to the new one, in tier colour.
  - Rays in the tier colour, then a reward cascade.
  - Prismatic (rank 10) gets the mythic-style two-tone treatment.

**G2. P1. Mastery tiers: the order is confusing, and "Gold" is yellow.**
- What's wrong: mastery runs Steel (1-2) < Bronze (3-4) < Silver (5-6) < Gold (7-9) < Prismatic (10), while the league
  runs Iron < Bronze < Steel < Sapphire < Ember < Frost. Steel is the floor in one ladder and above Bronze in the other.
  The Gold tier uses a yellow-gold medallion and diamond, sampled at rgb(220,149,49), the colour the user disliked.
- Evidence: `…/390x844/menus-mastery.png`, `…/la/390x844/fresh-mastery.png`, `league-hub-end.png`.
- Files: `src/core/mastery.ts:341`, `src/ui/css/mastery.css`, `src/ui/mastery.ts`.
- Fix: share one ladder vocabulary. For example Iron → Bronze → Steel → Ember → Aurora (prismatic), in Frostforge
  colours.

**G3. P1. Armory: a fresh save claims a locked weapon is "Equipped on GARRICK".**
- What's wrong: the showcase poses Garrick holding Sunspear (Legendary, not owned) under "Equipped on Garrick". The
  player owns only the Gatekeeper.
- Evidence: `…/la/390x844/fresh-armory.png`.
- Files: `src/ui/screens/collection.ts` (showcase uses the selected card, not the equipped weapon).
- Fix: for a locked selection, show the "Not owned · Chests or N tokens" state and a ghosted silhouette. Never show
  "Equipped on" for an unowned item.

**G4. P2. Armory: the showcase eats the screen, and the selection bar covers the grid.**
- What's wrong: the hero showcase takes about 45% of the height, so a fresh player sees two weapon cards. The "Sunspear
  / Set goal" bar sits over them. The layout audit flags `text-over-control` on the weapons, skins and crests tabs at
  390.
- Evidence: `…/la/390x844/fresh-armory.png`, `…/layout.txt` (armory-top, armory-skins, armory-crests).
- Files: `src/ui/css/armory.css`, `src/ui/screens/collection.ts`.
- Fix: collapse the showcase to about 180 px on scroll, add bottom padding equal to the selection bar's height, and use
  three columns at 390 and up.

**G5. P2. Victory mastery plaque clips its stat lines.**
- What's wrong: "Perfect guards +1" and "Triple clear +2" run past the clip-path plaque edge at 320 (layout audit).
- Evidence: `…/layout.txt` (victory-xp, victory-loot), `…/la/320x568/stress-victory-xp.png`.
- Files: `src/ui/css/mastery.css` (`.mst-vs`).
- Fix: increase the plaque's side padding to the chamfer size, and let the chips wrap.

**G6. P2. Heroes: the locked-hero text runs under the sticky unlock bar.**
- What's wrong: "Defeat Bell Tyrant, the boss of Chapter 1 (Ashgate), at…" is cut by the BAST / "Go to Ch. 1" bar, and
  "0/8 cleared" peeks out below it.
- Evidence: `…/la/390x844/fresh-heroes-locked.png`.
- Files: `src/ui/css/heroes.css`.
- Fix: add bottom padding equal to the bar's height to `.he-scroll`.

**G7. P2. Mastery: the title shown doesn't match the rank.**
- What's wrong: at rank 7 "Champion" the header says "Title: Gatekeeper Master" (rank 6's title).
- Evidence: `…/390x844/menus-mastery.png`.
- Files: `src/ui/screens/mastery.ts`.
- Fix: "Title earned: Gatekeeper Master (rank 6)", or upgrade the title per tier.

**G8. P2. Level-up: the reward card uses violet chrome.**
- What's wrong: the "Epic+ Chest" card in the level-up and Warden overlays is a purple-filled panel with a violet
  border. That is rarity colour used as a whole panel fill, which the plan reserves for rarity accents.
- Evidence: `…/la/390x844/stress-levelup-band.png`, `…/390x844/menus-levelup-1.png`.
- Files: `src/ui/levelup.ts`, `src/ui/css/level.css`.
- Fix: a steel card with a violet edge and icon only.

---

## Top 10 to fix first

1. C1: the Mythic economy (an unreachable guarantee, so most players never get a Mythic).
2. E1: league rewards (the new feature isn't rewarding).
3. B1 and D1: purple battle arenas and campaign maps (the exact complaint, on the most-seen screens).
4. F1: Sable's flat clip-art style next to the painted heroes.
5. D3 and C2: rarity versus power, and the Mythic "SIDEGRADE" pill.
6. C3 and C4: the Aurora Vault is invisible outside the reveal, and both chests share a "locked" silhouette.
7. G1 and G2: a flat mastery rank-up, a confusing tier ladder, and yellow "Gold".
8. A1, A2 and A3: toast, modal and CTA clutter on Home and every screen.
9. E2 and E3: the bare league result screen and the clipped header.
10. C5 and B2: mid-word item names on victory loot, and the purple sweep hint box.

## Counts

| Severity | Count |
|---|---|
| P0 | 0 |
| P1 | 22 |
| P2 | 37 |
| Total | 59 |

## Appendix: layout audit at 125% text

`node scripts/layout_audit.cjs --no-shots --text 125 --vp 390x844,320x568 --url http://127.0.0.1:5190/` reported:

| Viewport | Errors | Warnings | Allowed |
|---|---|---|---|
| 320x568 | 29 | 117 | 242 |
| 390x844 | 50 | 79 | 246 |

There were no page errors. The errors group into the findings above:

- **Armory text-over-control** (41 errors across weapons, skins, crests, filter and locked): G4.
- **Campaign brief bar under-height** (12): A8.
- **Victory mastery plaque clipping** (8): G5.
- **Home Proving Grounds chip overlapping the mission card** (7): A4.

Some failures appear only at 125%, and each is a P2 polish item for its owner:

- The Mastery "Claim all 9 rewards" label spills out of its button (Stream G, `mastery.css`).
- The Home Rewards rail badge "14" spills out of `rewards-btn` (Stream A, `home.ts` / `ui.css`).
- The "Boss challenges" ribbon collides with its Close button (Stream D, campaign challenges modal).
- The Settings "Erase everything" danger button label overflows (Stream A, `save_ui.ts`).
- The Title subtitle is clipped (Stream F, `update_title.css`).
