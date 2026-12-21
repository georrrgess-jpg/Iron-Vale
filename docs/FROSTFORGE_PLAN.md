# Frostforge update — plan

Goal: make Ironvale look and feel like a premium, professional mobile RPG in a brand-new visual style, and
deepen combat, loot, campaign, mastery and progression. Built by a 7-agent swarm, then a critic pass, then fixes.

## The new style: "Frostforge"
- Midnight steel surfaces (`--deep #0F1724`, panel `--plum #1C293C` — old variable names, new values).
- Glacier cyan for action (`--teal*` = #1FB4E8 / #62D8FF / #137FAE).
- Ember for accent and highlight (`--gold*` = #FF8A4C / #FFB68A / #C4541F). It is orange, never yellow.
- Cool white text (`--ivory #EEF5FC`, `--ivory-dim #A9BDD3`), steel lines (`--line #33496A`).
- Shape: chamfered cut corners (`--chamfer`, `--chamfer-s` clip-paths), 1px inner highlight + hairline glacier edge
  (`--edge-glacier`), crisp not puffy. Fewer drop-lips, more light edges and glass.
- **No purple and no yellow in UI chrome.** Those hues appear only as rarity colours (epic violet, legendary amber).
- Rarities: common `#A4B2C2`, rare `#3B9DFF`, epic `#B35CFF`, legendary `#FFA424`, **mythic** crimson `#FF2F5F` +
  cyan `#36E6FF` aurora (new tier above legendary; animated two-tone prismatic treatment).
- Tokens live in `src/ui/styles.css :root`. Use variables; don't hardcode the old plum/gold hexes.

## Streams (disjoint file ownership)
| Stream | Owns |
|---|---|
| A Shell & icons | styles.css, ui.css, screens.css, update_menus.css, update_flow.css, navbar.*, components.ts, icons.ts, navicons.ts, home.ts, journal, goals/retention/saving/progress/feats/ceremony/motion/juice/levelup/damage_help/climb CSS, save_ui |
| B Combat | board.ts, board2.css, sweep*.css, sweep_scale.ts, screens/combat*.ts, combat.css, hud2.css, update_combat.css, battle_hud.ts, battle_fx.ts, damage_fx.* |
| C Loot | Rarity type + mythic, chest.ts odds, new chest, rarity.css, itemkit.*, unbox.*, new chest_art.ts, rewards.ts chest/loot parts |
| D Campaign & content | content/campaign.ts, enemies.ts, WEAPON_DATA in items.ts, campaign screen, map_art, map.css, preview.ts, progression.ts, balance.ts |
| E New feature | Proving Grounds (ranked league): new core + screen + css files, minimal hooks elsewhere |
| F Title & heroes art | title.ts, title_fx.ts, update_title.css, intro, Garrick recolor, new hero (HEROES/SKINS entries additive), hero art module |
| G Mastery & loadout | core/mastery.ts, ui/mastery.ts, screens/mastery.ts, mastery.css, collection.ts, armory.css, heroes.ts/.css, screens/level.ts, level.css |

Shared files (types.ts, save.ts, app.ts, items.ts, audio.ts): small additive edits only; re-read before each edit.

## Rules
- No commits by agents. No dynamic `import()` in src/. Never `playwright install`; never `node scripts/journey.cjs` with no args.
- Own Vite dev port per agent; stop only your own processes.
- Build budget: single-file build must stay under 16.78 MB (now ~16.2). New art = SVG/CSS or in-place recolors.
- Finish with `npx tsc --noEmit` clean and `npx vitest run` passing; screenshots at 390x844 and 320x568.
