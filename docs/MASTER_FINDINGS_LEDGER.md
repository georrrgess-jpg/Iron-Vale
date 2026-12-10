<!-- Independent critic report for the master update (Update Two). Captured verbatim from the critic agent;
     the Status column in "Final statuses" below is maintained by the lead after fixes. Evidence paths under critic/,
     battle2/, shell2/ and journey_* refer to the session scratchpad captures. -->

# Ironvale master update: independent critic report

**Scope and method.** I read the master prompt (sections 4–10 and 14), the master-update parts of `docs/balance_report.md`, `src/core/challenges.ts`, `src/core/content/items.ts`, `src/core/balance.ts`, `src/core/progression.ts` (pursuit tiers), the navbar, router, rewards, combat UI and the CSS. I looked at the existing captures myself. I also ran new Playwright captures against the live server at deviceScaleFactor 1, isMobile, 320×568 and 390×844. They covered:
- nav at its real size and its pressed state
- tab switching with filter and scroll
- Escape back
- skin previews and challenge lock states
- 125% root text on menus
- a real touch drag (CDP touch events) for the ghost
- a real Double Tide win to see the challenge reveal
- dot clearing
- 30 timed tab switches

My scripts and screenshots are in `/tmp/claude-0/s/019174727432/scratchpad/critic/`. I did not edit any repository files.

Some older captures show copy bugs that the latest commits already fix ("1 turns", the ".." on the defeat card, "OPEN CHEST" in caps). I left those out.

**Severity.** I found no Blockers. Nothing I checked loses saves or blocks progression.

## Findings ledger

| ID | Area | Severity | Finding | Evidence | Suggested fix |
|---|---|---|---|---|---|
| M-01 | Content | Major | Keystone Maul is a strict superset of Cindermaul: same attack (6), same rarity (rare), the same charge-and-release rule, plus +3 bonus guard on two-line clears. The prompt bans "a renamed copy". The balance report admits "against Cindermaul alone it is an upgrade". | `src/core/balance.ts:133-135`; `src/core/content/items.ts:42-44, 91-93`; `docs/balance_report.md` "Region 3" reading | Remove the charge rule from Keystone Maul, or give it a real cost (lower attack, or no charge), so it is a different plan, not Cindermaul+. |
| M-02 | Content | Major | Bastion Lance is the strongest region-2 weapon on the chapter-2 boss: c2m8 mostlyGood 83% vs Gatekeeper 45% and Bellbreaker (epic) 60%. It also reuses Rosethorn Pike's and Dawnspike's "row + column in one tray: +1 Attack" perk. Against an armored boss it is a required upgrade, and part of its identity is a copy. | `docs/balance_report.md` sidegrade table and Addendum 2; `src/core/content/items.ts:76-78` | Drop the copied cross perk, so edge-break is its only identity. Re-run c2m8 until it lands within ±15 of Bellbreaker. |
| M-03 | Content | Major | The "Chapter" pursuit tier is taken over by any unlocked, uncleared Boss Challenge, whatever the chapter. A player who skips or can't beat Iron Peal (25% win rate, planned policy with mixed timing; 0% greedy) sees "Boss Challenge: Iron Peal 0/1" as their chapter goal for the rest of the game. The Lanternguard and Kingsguard star goals never show in that tier. | `src/core/progression.ts:687-695`; `critic/320_home_125.png` | Limit `openChal` to the current contract chapter's challenge. Otherwise fall back to stars. |
| M-04 | Block feel / Content | Major | Perk state chips cannot be explained on touch. The Warden "+1 now/next" chip, the hammer "⚡ 1/1" chip and the dashed "+3" bonus-guard chip explain themselves only through the `title` attribute, and touch devices don't show titles. A player can't learn what "+1 NOW" means. | `src/ui/screens/combat.ts:383-389`; `battle2/fx_390_warden_marker.png`, `battle2/fx_390_guard_perfect.png` | Tap a chip to open a one-line explainer, or write a short visible label ("Bank +1 next clear"). |
| M-05 | Readability | Major | 125% text does nothing in battle. `combat.css` sets 62 font sizes in px and none in rem. The board, intent, counters, coach text and challenge cards look the same at 100% and 125%. | `src/ui/css/combat.css` (px only, many at 10.5–12 px); compare `battle2/t125_320_board.png` with `battle2/after_320_board.png` | Move combat type to rem or the shared `--fs-*` tokens. Re-run the 320 layout at 125%. |
| M-06 | Readability | Major | Skin card names are clipped for 5 of 7 skins (Blackguard, Kingsguard, Duskguard, Lanternguard, Ironbound) at both widths. They render at 10–11 px, and the full names have no accessible fallback on the card. | Live measurement (`scrollWidth > clientWidth`); `critic/320_skin_Lanternguard.png`, `critic/390_skin_Ironbound.png`; `src/ui/css/ui.css:222-227` | Allow two lines or a smaller tracked display face. Don't drop below 12 px. |
| M-07 | Readability | Major | The Home pursuit strip breaks words at 320 with 125% text: "Ironboun / d armor", and "Boss Challenge / : Iron Peal" with the colon on its own line. The hero is squeezed down to his helmet. | `critic/320_home_125.png` | Use `overflow-wrap: normal` plus hyphenation, and shorter titles ("Iron Peal challenge"). Stack the tiles in a column below 360 px at large text. |
| M-08 | Victory | Major | The victory summary uses fixed 11–12 px type for labels, star conditions and mastery/contract rows, below the 14 px secondary target, and it doesn't scale. On screens shorter than 640 px the star conditions are hidden entirely (`display:none`). At 320 the player sees an empty star with no reason, such as the missed "Make 1 Perfect guard". | `src/ui/css/progress.css:173-180, 211-216`; `battle2/after_320_victory.png` | Use token sizes of at least 12–14 px. On short screens, show the missed condition as one line instead of hiding all of them. |
| M-09 | Victory / reveal | Major | The challenge result card has only Retry and Exit. Winning Warden's Edge or Ironbound gives no Equip, even though the prompt says a new weapon or skin "can be equipped" from the reveal. The player has to go through Heroes → Skins → card → Use. | `src/ui/screens/combat.ts:1355-1360`; `critic/390_anchor_result.png` | Reuse `equipButton()` from rewards.ts on the challenge result whenever a weapon or skin was granted. |
| M-10 | Victory / reveal | Major | At 320 the "Challenge cleared" ribbon is clipped on both sides and reads "HALLENGE CLEARI". The personal-best row is pushed out of view under the buttons. | `critic/320_anchor_result.png` | Let the ribbon wrap to two lines as it does at 390, or shrink it. Make the card body scroll with the buttons pinned. |
| M-11 | Navigation | Major | Browser and OS back aren't handled. The router has no `popstate` or `pushState` handler, and back works only through Escape. With an Android back gesture in a standalone PWA, back leaves the game instead of popping a screen or returning Home. | `src/app/app.ts:12, 65, 132-139` (no popstate anywhere in `src/`) | Push a history entry per pushed screen or non-Home tab, and route `popstate` to `app.back()`. |
| M-12 | Navigation | Major | Armory scroll is lost on return. At 390, with the Hammer filter on, I scrolled to 137 px, opened Journal and came back: the scroll was 0. At 320 it went from 200 to 109. The filter itself was kept. The likely cause: `onShow` rebuilds the grid when the save changed, and `keep = grid.scrollTop` is read while the screen is parked (`display:none`, so it reads 0). | `critic/390_armory_hammer.png` vs `critic/390_armory_return.png`; `src/ui/screens/collection.ts:72-74, 183-189` | Restore scroll from the router's saved offsets after the rebuild, or diff the cards instead of rebuilding. |
| M-13 | Block feel | Major | At 320 the enemy can't be seen. The arena shrinks to a strip, and the "8 Hex Bolt" intent chip sits over the Ward Cultist, so it has no readable pose before its threat. The hero is cut off at the left edge. | `battle2/after_320_board.png`, `critic/zoom_guard320.png` | Move the intent chip into the name/HP row on narrow screens, and keep both sprites at least 40 px wide. |
| M-14 | Block feel | Minor | On an invalid touch drag, the lifted piece (grey, with its own ✕) overlaps about 60% of the dashed red ghost. It hides the broken outline and half of the tile that causes the conflict. Two ✕ badges stack about 8 px apart. | `critic/390_touch_valid.png`, `critic/z_touch_invalid.png`; `src/ui/css/combat.css:121-143, 352-353` | Make the floating piece about 50% translucent when invalid, and drop its ✕. Mark the actual conflicting cells instead of one centre cross. |
| M-15 | Block feel | Minor | Perk toasts ("Edge clear: +2 armor break", "Two lines: +3 bonus guard") sit across the arena edge and over the Attack/Guard counters, at the moment those counters increment. | `battle2/fx_390_lance_jump.png`, `battle2/fx_390_maul_chip.png` | Anchor perk toasts above the arena floor or beside the counters, never on top of them. |
| M-16 | Block feel | Minor | The "PERFECT" result floater is drawn semi-transparent over busy art. At 320 it is clipped by the screen edge and overlaps the HP bar. | `critic/zoom_guard320.png`; `battle2/fx_390_guard_perfect.png` | Clamp the floater inside the arena, use a solid plate behind it, and centre it over the hero. |
| M-17 | Block feel | Minor | The Guard prompt still runs when guard covers the whole attack. For example "Hex Bolt: 4 damage, Guard 6 + 3 bonus" still asks for a timing tap that "blocks 50%" of 0. Except for Warden's Edge, the input is meaningless. | `battle2/fx_390_guard_perfect.png`; `src/ui/screens/combat.ts:945-953` (no skip) | Skip the prompt with a "Fully guarded" beat, or keep it only when a perk such as Warden's Edge needs the grade, and say so. |
| M-18 | Content | Minor | Warden's Edge doesn't fit where it's gated. It is a timing-skill weapon: it banks Attack on a Perfect guard, and at 9 attack it trails Gatekeeper by up to 10 points with mixed timing. It is locked behind Iron Peal, an armor-break planning puzzle that greedy play wins 0% of the time. Its description has three clauses (family perk, Perfect bank, the 6-guard bonus). | `src/core/content/items.ts:61-63`; `src/core/challenges.ts:155-168`; `docs/balance_report.md` Addendum 2 | Gate it behind Double Tide (the guard challenge), or give Iron Peal a planning weapon. Cut the description to one trigger plus one payoff. |
| M-19 | Content / copy | Minor | "Bank" means three different things. The Strike prompt says "2 Attack banked" for ordinary attack. Hammers "bank 1 charge". Warden's Edge "banks +1 Attack for next turn". | `journey_after/05_timing_scale.png`; `src/core/content/items.ts:43, 62, 93` | Keep "bank" for Warden only. Use "Attack ready" on the strike prompt and "charge" for hammers. |
| M-20 | Content | Minor | The Home pursuit tiles show bare progress: "Collection: Ironbound armor 0/3" and "Earn stars 5/24" don't say 3 of what, or that 24 stars earn Lanternguard. The reward appears only in the Journal. Home also labels the tiers "Next / Chapter / Collection" while the Journal says "Next / This chapter / Collection". | `shell2/final/390_home.png`, `shell2/final/320_journal.png` | Add a reward line or icon per tile ("→ Lanternguard"), add units ("0/3 challenges"), and use the same tier names. |
| M-21 | Navigation | Minor | The Armory dot stays after visiting the Armory. It clears only when each new weapon card is opened one by one: after visiting, newItems still held `["twin_fangs","cindermaul"]`. Campaign never gets a dot, even when a new Boss Challenge unlocks, which is the one new actionable thing there. | `critic/dots.cjs` output; `src/ui/navbar.ts:30-42` | Clear "new weapon" dots when the tab is viewed (keep the per-card NEW badge). Add a Campaign dot for a newly unlocked, unplayed challenge. |
| M-22 | Navigation | Minor | The pressed state is a small icon squash with no plaque, tint or label change. At its real 28 px size it is barely visible. | `critic/z_320_nav_1x_x3.png` vs `critic/z_320_nav_pressed_x3.png` | Add a short pressed plaque or tint on `:active` (an inset pill at about 40% opacity). |
| M-23 | Navigation / readability | Minor | Nav labels are 12 px at 320 and 13 px at 390, and 12.5 px at 125%, which is clamped below the 14 px secondary target. The Home crest icon at 28 px reads as "shield with a yellow blob": the castle detail is lost. | Live measurement in `critic/live.cjs` output; `critic/320_nav_1x.png` | Use 13–14 px labels. Simplify the Home icon to a bold keep silhouette for 28 px. |
| M-24 | Readability | Minor | The Armory's docked detail sheet takes about 40% of the viewport. It stays on Gatekeeper even with the Hammer filter on, so a greatsword's details cover a hammer-only grid. | `critic/390_armory_hammer.png`, `shell2/final/320_armory.png` | Collapse the sheet to a one-row bar until a card in the current filter is tapped, or follow the filter. |
| M-25 | Readability | Minor | At 320 and 125% text, the Journal pursuit rows wrap their text column to about 100 px ("Land 4 / Perfect / strikes."), because big secondary pill buttons sit beside the text. | `critic/320_journal_125.png` | Put the action button under the text on narrow screens, and make it a text link or a smaller button. |
| M-26 | Victory | Minor | The victory card's next-goal row is cut off at 320 with 125% text. A first clear with two new weapons (Cindermaul and Twin Fangs) offers only "Equip Cindermaul". Four actions compete (Open chest, Equip, Continue, and the next-goal row). | `battle2/t125_320_victory.png`, `battle2/after_390_victory.png`; `src/ui/screens/rewards.ts:246-260` | Scroll the summary body with the buttons pinned. Let Equip open a two-item chooser. |
| M-27 | Victory / reveal | Minor | If one challenge win grants both a crest and Ironbound (the final challenge, with mastery met), the crest gets the big reveal. Ironbound, the long-term goal, is demoted to a small reward row, because `find()` picks the first skin-or-crest in reward order and the crest comes first. | `src/ui/screens/combat.ts:1343-1346`; reward order in `src/core/challenges.ts:356-374` | Rank skin above crest, or show both reveals in sequence. |
| M-28 | Victory | Polish | The victory "Skip" link sits on top of the right laurel ornament. The generic star-shield "crest flourish" overlaps the chest lid at 320, and it isn't tied to the mission or boss. | `critic/z_skip.png`; `battle2/after_320_victory.png` | Move Skip into a clear corner with a 48 px hit target. Use the region or boss crest art, and avoid overlapping the chest. |
| M-29 | Block feel | Polish | The clear-preview badge ("1 line +1 Attack +3 Guard") sits on the column it previews, covering one of the cells about to clear. | `critic/zoom_valid.png` | Offset the badge outside the clearing line, beside the ghost. |

## Area verdicts

**1. Bottom navigation.** This is the most improved area. Five illustrated icons are readable at their real 28–32 px. The selected state doesn't rely on colour: it uses a raised plaque, a gold notch, a gold label and `aria-current`. Nav hides in combat and on full-screen rewards. Repeated taps on the active tab are ignored, and switches are fast (click to next frame: p50 27 ms, p95 79 ms over 30 switches).

It falls short on routing behaviour rather than looks:
- OS/browser back isn't wired (M-11).
- Armory scroll is lost when the save changed in between visits (M-12).
- The pressed state is nearly invisible (M-22).
- Dots don't map well to actions: Armory needs per-card visits to clear, and Campaign never signals a new challenge (M-21).
- Labels and the Home icon are a size too small at 320 (M-23).

**2. Readability and typography.** The menu type system (Barlow for body, Cinzel for headings, rem tokens) is a real step up. Sentence case is mostly consistent. But the system stops at the battle screen: combat.css is px-only, so 125% text does nothing there (M-05). The densest information, the victory summary and skin cards, runs at 10–12 px and either truncates or hides content (M-06, M-08). At 320 with 125% text, Home and Journal break words or squeeze columns (M-07, M-25). The prompt's "never silently truncate" rule fails in several of these places.

**3. Block feel.** The tile material is good and matches the brief: enamel face, top highlight, bottom lip, dark recessed sockets, and the same geometry in tray and board. The invalid state passes the letter of the requirement: a dashed outline plus a ✕, not colour alone. But with a real touch drag, the lifted piece covers most of the dashed ghost and the conflicting tile, and shows a second ✕ (M-14). Effects mostly stay off the timing track. The problems are the arena around it:
- Perk toasts cover the counters (M-15).
- The Perfect floater clips at 320 (M-16).
- At 320 the enemy is hidden behind its intent chip (M-13).
- Perk state chips can't be explained on a phone (M-04).

**4. Content choices.** The Boss Challenges are the strongest part of the package:
- Each one teaches a distinct lesson on an authored, solvable board.
- The rule cards are clear.
- Locked challenges state their exact condition.
- Replays say up front that they pay nothing again.
- First-clear and mastery rewards are entitlement-guarded.

The three sidegrades are weak as choices:
- Keystone Maul strictly dominates Cindermaul (M-01).
- Bastion Lance copies the Rosethorn/Dawnspike perk and is the best boss pick in its region (M-02).
- Warden's Edge was redesigned mid-build into a Perfect-guard weapon. It is gated behind a planning challenge that doesn't match it, and its "bank" vocabulary collides with other UI copy (M-18, M-19).

The skins and crests are well gated, with live previews and exact unlock text. The pursuit tiers are the right idea, but the chapter tier can get stuck on an old challenge (M-03), and Home doesn't show what each goal pays (M-20).

**5. Victory choreography and the single grouped summary; skin/crest reveal.** The choreography is restrained and quick: settle, a crest flourish at about 200–620 ms, and the card at 560 ms. Skip works, rewards are committed first, and everything is grouped into one card with "First clear" and the new weapons leading. That meets the brief's structure.

The execution is cramped:
- Type is tiny and star reasons are hidden on short screens (M-08).
- Four actions compete, and Equip covers only the first new item (M-26).
- Skip collides with ornament (M-28).

The skin and crest silhouette reveal looks good: Ironbound resolves from silhouette to a convincing teal-and-copper knight. But the challenge result has no Equip (M-09), its header is clipped at 320 (M-10), and the reveal priority can bury the headline skin (M-27).

## What works

- The block material and board are crisp, consistent and properly recessed. Tray and board shapes match.
- The timing scale reads well: a centred green target, a nested Perfect band with hatching, labels below the track, and no white strip.
- The challenge panel is well built: lesson line, rule bullets, loaner loadout with art, first-clear and cosmetic mastery rewards, a no-farming note, and exact lock text for later challenges.
- Challenges are authored on fixed, solvable boards with stable entitlement IDs, and the mastery goals are never a Perfect streak. The `completeChallenge()` reward path is idempotent and clean.
- The skin preview in Heroes shows the actual rig, the exact unlock text and a progress bar ("16/24 stars", "0/3 challenges cleared").
- The nav shell stays mounted, the selected state doesn't rely on colour, nav hides in combat and rewards, and warm switches are fast.
- The balance report is honest: sample sizes, seeds and caveats are documented, and it flags its own weaknesses (Warden's dormant trait, Keystone being an upgrade over Cindermaul).


## Re-verification by the critic (against commit 25cabff)

I re-checked all 29 findings against commit 25cabff. **17 are fixed, 12 are partly fixed, none are unfixed**, and the fixes introduced 5 new problems (2 Major). Two of the fixes caused the Major ones:
- The challenge-result Equip chooser now strands the player on a finished battle (N-1).
- At 320 px the enemy's attack name is no longer shown (N-2).

Every capture and script is in `/tmp/claude-0/s/019174727432/scratchpad/critic/verify/` (written as `verify/` below). I ran Playwright live at 320×568 and 390×844, DPR 1, at 100% and 125% text, plus a real touch drag. I didn't edit any repository files.

| ID | Final status | Verification note (one sentence with an evidence path) |
|---|---|---|
| M-01 | Partially fixed | Keystone Maul no longer has the charge (attack 10, `src/core/combat.ts:420` skips the hammer perk for it), but Addendum 3 still puts it far above Cindermaul on c3m6: +18 with mostly-Good timing (88 vs 70) and +32 with mixed timing (55 vs 23), outside the ±15 band (`docs/balance_report.md` Addendum 3). |
| M-02 | Fixed | Bastion Lance has lost the copied row-and-column perk (`src/core/content/items.ts:76-78`), and at attack 11 it sits within ±7 of Bellbreaker in every region-2 cell (c2m8: 63 vs 60) (`docs/balance_report.md` Addendum 3). |
| M-03 | Fixed | The chapter tier now offers only the challenge of the current contract chapter or the latest defeated boss (`src/core/progression.ts`, the `frontier` set in `pursuitTiers`). |
| M-04 | Fixed | Tapping a perk chip on touch shows its full explanation, e.g. "Hammer charge 1 of 1: a placement that clears nothing charges it…" (`verify/320_chip_tap.png`). |
| M-05 | Fixed | `combat.css` now has 0 px font sizes; the intent text measures 12→15 px at 320 and 13→16.25 px at 390 when text goes to 125% (`verify/battle.cjs` output, `verify/320_125_board.png`). |
| M-06 | Fixed | All 7 skin names render at 12 px with none clipped, at both widths (`verify/320_skins.png`, `verify/shell.cjs` output). |
| M-07 | Partially fixed | No more mid-word breaks: the tiers stack with units and rewards. But at 320 with 125% text the hero is now pushed entirely out of view and the Collection tier falls below the fold (`verify/320_home_125.png`). |
| M-08 | Fixed | The smallest victory text is now 12 px and scales to 15 px at 125%, and short screens show a "Missed: Make 1 Perfect guard" line (`verify/320_victory.png`). |
| M-09 | Fixed | The challenge result now has an "Equip new…" button that offers both Warden's Edge and Ironbound (`verify/320_anchor_result.png`). It causes the new problem N-1. |
| M-10 | Fixed | The ribbon wraps to two lines and isn't clipped (it spans 54–266 px on a 320 px screen); the body scrolls (473/329 px) with Equip, Retry and Exit pinned (`verify/320_anchor_result.png`). |
| M-11 | Fixed | Browser back on Armory returns Home and keeps the app alive; back after a pushed screen pops it (stack length back to 1) (`verify/shell.cjs` output). |
| M-12 | Fixed | Armory scroll stays at 250 → 250 even when the save changes between visits, at both widths (`verify/shell.cjs` output). |
| M-13 | Fixed | At 320 the intent moved into the name/HP row, so the enemy sprite has 0 px of overlap (`verify/320_board.png`). It causes the new problems N-2 and N-4. |
| M-14 | Fixed | On an invalid touch drag the lifted piece is 50% transparent and has no ✕ of its own; the dashed ghost shows a single ✕ on the blocking tile (`verify/390_touch_invalid2.png`). |
| M-15 | Partially fixed | At 390 the perk label stays in the arena (y 255–277, counters start at 287). At 320 "Edge clear: +2 armor break" wraps to two lines and spills down to y=171, over the counters, which start at 158 (`verify/320_lance_label.png`). |
| M-16 | Fixed | The guard Perfect pop is drawn on a solid plate and stays inside the arena below the HP plates (320: pop at 12,105–171,147 inside an arena of 8,49–312,154). This is from measured positions; I didn't catch the frame in a screenshot (`verify/guard.cjs` output). |
| M-17 | Fixed | With guard above the attack's damage, no Guard prompt appears and a "Fully guarded" beat plays instead, at both widths (`verify/320_fully_guarded.png`). It causes the new problem N-3. |
| M-18 | Fixed | Warden's Edge is now earned from Double Tide, has a one-line description, and showed up as a "New weapon" on a live Double Tide win (`src/core/challenges.ts:190`, `verify/390_anchor_result.png`). |
| M-19 | Fixed | The strike prompt says "N Attack ready", hammers "store" a charge, and "banked" now appears only in Warden's Edge copy (`src/ui/screens/combat.ts:737`, `src/core/content/items.ts`). |
| M-20 | Fixed | The Home and Journal tiers now show units and rewards ("0/4 done → Victory Chest", "0/3 challenges → Ironbound armor") and both say "This chapter" (`verify/320_home_125.png`). |
| M-21 | Fixed | The Armory dot clears when the tab is visited, Campaign gets a dot when a challenge unlocks, and both stay cleared after a reload (`verify/shell.cjs` output). |
| M-22 | Fixed | A pressed tab now shows a plaque outline, a notch and a gold label (`verify/z_nav_cmp.png`). |
| M-23 | Fixed | Nav labels are 13 px (14 px at 125%), and the Home icon is now a bold castle that reads at 28 px (`verify/z_nav_cmp.png`). |
| M-24 | Partially fixed | The sheet now follows the filter (Hammer shows Cindermaul), but it still covers about 36–38% of the screen (207/568 px and 317/844 px) (`verify/320_armory_hammer.png`). |
| M-25 | Fixed | The Journal buttons now sit under full-width text at 320 with 125% text (`verify/320_journal_125.png`). |
| M-26 | Partially fixed | "Equip new…" opens a chooser and the next goal can be reached by scrolling, but at 320 with 125% text the Twin Fangs loot chip is cut off at the card edge with no scroll cue ("New wea / Twin Far"), and four actions still compete (`verify/320_125_victory.png`). |
| M-27 | Fixed | A skin now takes the big reveal over a crest (`src/ui/screens/combat.ts:1387`); Ironbound took the reveal on a live win (`verify/320_anchor_result.png`). |
| M-28 | Partially fixed | Skip is now a pill in a clear corner, but the flourish is still the generic star shield and at 390 it sits over the knight's helmet and arm (`verify/390_victory_early.png`). |
| M-29 | Partially fixed | The badge avoids horizontal clearing lines (0 cells covered), but on a single vertical-line clear it still covers 1 clearing cell at both widths (`verify/390_badge_col4.png`; I forced the boards through `__cb`, so the rendered tiles don't match the logical board). |

**New problems introduced by the fixes**

- **N-1 (Major).** The challenge-result "Equip new…" chooser replaces the result dialog instead of opening on top of it, because `openModal` removes the current modal (`src/app/app.ts:354`, `src/ui/screens/rewards.ts:278-281`). After the player picks an item, taps "Not now" or taps the backdrop, the result card is gone. They are left on a finished battle (empty tray, Brace disabled) with no Retry or Exit, only the pause menu. Only one of the two new items can be equipped. Evidence: `verify/320_anchor_after_equip_3s.png`.
- **N-2 (Major).** At 320 the intent chip hides the attack name and the interruptible label (`combat.css:399-400`), so it shows only "⚔ 8". In Iron Peal at 320 you can't tell a Great Toll turn from a Bell Clap, and the rule card depends on that ("Break armor on a Great Toll turn"). Evidence: `verify/320_board.png`.
- **N-3 (Minor).** A fully-guarded skip records Good guards with no tap (`combat.ts:960-964`). Those count toward goals that are meant to teach timing: the Double Tide crest ("15 Good or Perfect guards"), the Good-guard contract (`contracts.ts:282`) and the 3-Good-guard trial (`trials.ts:144`). A player can meet them by over-guarding.
- **N-4 (Minor).** Moving the intent into the name row squeezes enemy names at 320: "WARD CULTI…" when HP has three digits, "WARD CUL…" at 125%, "ANCHORJ…". Evidence: `verify/320_guard_perfect.png`, `verify/320_125_board.png`, `verify/320_anchor_after_equip.png`.
- **N-5 (Polish).** The perk-chip explainer toast is translucent and covers the HP plates; at 320 the floating "Hammer charge" text shows through it (`verify/320_chip_tap.png`).


## Final statuses (critic's second re-verification, against commit cc749eb)

Summary: 32 of 34 verified Fixed (M-25 was verified Fixed in the first re-verification and showed no regression),
M-01 Partially fixed (accepted residual), M-28 Won't fix (accepted residual). Two new Minor findings, N-6 and N-7,
are left Open and listed under limitations in docs/MASTER_HANDOFF.md.

On commit cc749eb, 32 of the 34 items are now fixed and the other 2 are your accepted residuals. M-01 is still partly fixed (Keystone Maul's c3m6 balance) and M-28 is "Won't fix" (the generic flourish art). I found two small new problems. All captures and scripts are in `/tmp/claude-0/s/019174727432/scratchpad/critic/verify2/`, written as `verify2/` below.

My previous report miscounted: it said 12 items were partly fixed, but its table marked only 7 (M-01, M-07, M-15, M-24, M-26, M-28, M-29) and 22 as fixed. This pass re-checked those 7 and N-1…N-5 live at 320 and 390, at 100% and 125% text. I re-ran the navigation, battle, victory and challenge-win scripts as well, and saw no regressions in the items marked Fixed before.

| ID | Final status | Note |
|---|---|---|
| M-01 | Partially fixed (accepted residual) | Keystone Maul no longer stores a charge (attack 10), but it is still +32 over Cindermaul on c3m6 with mixed timing (55 vs 23) (`docs/balance_report.md` Addendum 3). |
| M-02 | Fixed | Unchanged from last pass: Bastion Lance is edge-break only at attack 11, within ±7 of Bellbreaker (`docs/balance_report.md` Addendum 3). |
| M-03 | Fixed | Unchanged: the chapter tier only shows the frontier challenge (`src/core/progression.ts`, `pursuitTiers`). |
| M-04 | Fixed | Tapping a chip still shows its explainer, now on a solid panel (`verify2/320_chip_tap.png`); see N-7. |
| M-05 | Fixed | Combat text still scales: intent 12→15 px at 320 and 13→16.25 px at 390 (`verify2/battle.cjs` output). |
| M-06 | Fixed | All 7 skin names show unclipped at 12 px at both widths (`verify2/shell.cjs` output). |
| M-07 | Fixed | At 320 with 125% text, Home shows a compact three-row tier list with the hero visible and no mid-word breaks (`verify2/320_home_125.png`); see N-6. |
| M-08 | Fixed | Victory text is at least 12 px, scales to 15 px, and the missed-star line shows on short screens (`verify2/320_victory.png`). |
| M-09 | Fixed | The challenge result lists each new item with its own Equip button (`verify2/320_anchor_after_equip.png`). |
| M-10 | Fixed | The ribbon wraps without clipping and the action buttons stay pinned (`verify2/320_anchor_after_equip.png`). |
| M-11 | Fixed | Browser back on Armory returns Home, and back after a pushed screen pops it (`verify2/shell.cjs` output). |
| M-12 | Fixed | Armory scroll stays at 250 → 250 after the save changes, at both widths (`verify2/shell.cjs` output). |
| M-13 | Fixed | At 320 the intent chip has 0 px of overlap with the enemy sprite (`verify2/320_board.png`). |
| M-14 | Fixed | The invalid touch drag still shows a 50% transparent piece, a dashed ghost and a single ✕ (`verify2/battle2.cjs` output). |
| M-15 | Fixed | At 320 the Edge-clear label is now one line at y 132–154, above the counters at 158 (`verify2/perk.cjs` output, `verify2/320_lance_label.png`). |
| M-16 | Fixed | The Perfect pop stays inside the arena on a solid plate (320: 13,107–170,148 inside 8,49–312,154) (`verify2/guard.cjs` output). |
| M-17 | Fixed | A covered attack still plays the "Fully guarded" beat with no prompt, at both widths (`verify2/guard.cjs` output). |
| M-18 | Fixed | Unchanged: Warden's Edge comes from Double Tide and dropped as a new weapon on a live win (`verify2/320_anchor_after_equip.png`). |
| M-19 | Fixed | Unchanged: "Attack ready", "stores a charge", and "banked" only for Warden's Edge (`src/ui/screens/combat.ts:737`). |
| M-20 | Fixed | Units and rewards show on Home at 390 and in the Journal (`verify2/shell.cjs` output); the 320/125% compact list drops them, see N-6. |
| M-21 | Fixed | The Armory dot clears on visit, Campaign gets a dot for a new challenge, and both stay cleared after a reload (`verify2/shell.cjs` output). |
| M-22 | Fixed | Unchanged: a pressed tab shows a plaque outline and a gold label (`verify/z_nav_cmp.png`). |
| M-23 | Fixed | Nav labels are 13 px (14 px at 125%) with the bold castle icon (`verify2/shell.cjs` output). |
| M-24 | Fixed | The Armory sheet can be collapsed: at 320 it starts collapsed to a 64 px bar, and at 390 it is open with a collapse chevron (`verify2/320_armory_hammer.png`, `verify2/390_armory_hammer.png`). |
| M-26 | Fixed | At 320 with 125% text, the loot chips wrap instead of clipping, the card scrolls (332/202 px) so the next goal can be reached, and new items are listed inline (`verify2/320_125_victory.png`). |
| M-27 | Fixed | Unchanged: the skin takes the big reveal over a crest (`src/ui/screens/combat.ts:1387`, `verify2/320_anchor_after_equip.png`). |
| M-28 | Won't fix (accepted residual) | Skip is a clear corner pill, but the flourish is still the generic star shield over the knight at 390 (`verify2/390_victory_early.png`). |
| M-29 | Fixed | The preview badge covered 0 clearing cells on the row, column and row-plus-column boards at both widths (`verify2/badge.cjs` output). |
| N-1 | Fixed | The result card stays open after equipping; I equipped both Warden's Edge and Ironbound, the button reads "All equipped", and Retry and Exit remain (`verify2/320_anchor_after_equip.png`). |
| N-2 | Fixed | At 320 the intent chip shows "8 Hex Bolt" (`verify2/320_board.png`, `verify2/320_125_board.png`). |
| N-3 | Fixed | A covered guard records no grades: `resolveDefense(..., { covered: true })` gives `[]` (`src/core/combat.ts:793-801`, `combat.ts:975`), and `tests/covered_guard.test.ts` passes 3/3. |
| N-4 | Fixed | "WARD CULTIST" wraps to two lines at 320 at both text sizes instead of truncating (`verify2/320_board.png`, `verify2/320_125_board.png`). |
| N-5 | Fixed | The chip explainer is now a solid, opaque panel (`verify2/320_chip_tap.png`); see N-7. |

**New problems**

- **N-6 (Minor).** At 320 with 125% text, the compact Home list cuts off goal titles ("Boss Challen…", "Clear Bos…") and drops the reward text ("→ Victory Chest", "→ Ironbound armor") that 390 still shows. Evidence: `verify2/320_home_125.png`, `verify2/shell.cjs` output.
- **N-7 (Minor).** At 320, a chip explainer and the boss-intro toast can show at the same time at the start of a boss fight. The intro toast is drawn on top and hides the explainer's first line, and the explainer reaches down over the Attack/Guard counters. Evidence: `verify2/320_chip_tap.png`, c1m8.
