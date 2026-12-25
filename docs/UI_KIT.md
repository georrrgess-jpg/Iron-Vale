# UI kit (Frostforge, forged)

One look for everything outside the battle: rendered props on solid steel. Three rules.
1. **Edges are bevels, not outlines.** A surface is a plate, a panel, or nothing. No glowing 1 px boxes, no box in a box.
2. **Ember pays, glacier acts, steel waits.** One ember or glacier key per screen is the next thing to do.
3. **Pictures stand on the plate.** An icon never gets its own tile.

## Frames (`--ff-*` in `src/ui/styles.css`, written by `python3 scripts/ui_frames.py`; edit the script, not the tokens)
| Token | Use | border-image |
|---|---|---|
| `--ff-btn`, `-ember`, `-steel`, `-danger`, `-quiet` | action, claim or spend, secondary, destructive, disabled | `14 fill / 11px` (big keys 14px, small claim keys 10px) |
| `--ff-panel`, `-hi`, `-ember` | groups and sheets; `-hi` for header banner and notices | `16 fill / 13px` |
| `--ff-plate`, `-ready`, `-ember` | rows and pills; `-ready` = selected or can act; `-ember` = a reward waits | `12 fill / 9px` |
| `--ff-chip`, `--ff-chip-on` | tabs, filters, segmented controls | `12 fill / 8px` |

Set `border-width: 0; background: none; clip-path: none` on the element: a frame paints its own body, and nothing is clipped,
so badges may overhang. A surface that floats over moving content (campaign dock, map keys) also needs a solid inset
background, as in the last rules of `frostforge.css`: plates are 94% opaque, and the layout audit only trusts a real background. Light comes from the upper left in every facet, as in the renders.

## Icons and emblems
- `scripts/blender/ui_icons.py` and `ui_emblems.py` render, `ui_pack.py` packs (64 px drawing grid, ink outline, warm key, glacier rim).
  `RENDER_DIR/big/level.png` is the shield at `--size 512`. Total 144 KB; the budget is 150 KB.
- `ui_kit.webp` is one atlas (6 columns of 96 px). `src/ui/uiart.ts` maps selectors to cells and sets `html.ui-on` once it has
  decoded; the SVG icons in `icons.ts` and `navicons.ts` stay as the instant fallback and for glyphs under about 22 px.
- New markup: `h('i', { class: uiArt('belfry'), style: '--ua:32px' })`. Names: `KIT` in `uiart.ts` (same order as `ui_pack.py`).
- League crests `lg_0..5` (plain shield, laurel, crossed blades, wings, wings and crown, ice crown) come through
  `league_art.ts emblemSvg`; mastery medallions `ms_iron..aurora` through `mastery.ts emblemSvg`, with the ring and number drawn on top.
- The bottom bar has two renders per tab: moonlit steel when idle, full colour when active.

## Controls
- `.btn` = glacier, `.gold` = ember, `.plum` = steel, `[disabled]` = quiet. Press: sinks 2 px in 50 ms, light and shadow shrink,
  springs back in 260 ms. Focus: 3 px pale glacier ring, 3 px clear of the edge.
- Wide ember keys and Play carry a shimmer (one pass every 4.6 s). Off with reduced motion.
- Progress is a glass tube in a dark groove: glacier for progress, the tier colour for Glory. Never ember, except XP being paid out.
- Tags (`.lg-chip`, `.mst-chip`, `.mr-rec`) are a tint and a word. If it looks like a key it must be a key.

## Type and rhythm
Cinzel for names, titles and big keys; Barlow Semi Condensed for everything you read. Roles are the `--t-*` tokens: display 26,
title 20, body 16, secondary 14, label 13. Eyebrows are sentence case, 13 px, no tracking; nothing informative below 12 px.
Capitals are for the header banner and the main key only. Spacing steps are 4, 8, 12, 16, 24 (`--sp-*`), with 8 between rows.
