# Ironvale

A portrait mobile puzzle-RPG for the web. Drop block pieces on an 8×8 board to bank **Attack** and **Guard**, then time
your **Strike** and **Guard** taps against enemy attacks. Ten regions, 80 missions, 10 bosses, 6 heroes with skins,
24 collectible weapons in five families, Victory Chests with disclosed odds, mastery, and persistent saves.

The game design is in `docs/Ironvale_Game_Design.md` (v2.1, authoritative). The build brief is in
`docs/Ironvale_Claude_Build_Prompt.md`, and the concept sheets are in `docs/concept/`.

## Run

Requires Node 20+.

```bash
npm install
```

```bash
npm run dev
```

Open http://127.0.0.1:5173 in a browser. Phone-sized portrait windows work best; use device emulation on desktop.

| Command | What it does |
| --- | --- |
| `npm test` | Vitest suite: board, pieces, combat, timing, progression, chest odds and pity, saves (139 tests) |
| `npm run build` | Type-checks, then writes a static build to `dist/` (relative paths, so any static host works) |
| `npm run preview` | Serves the production build locally |

### Phone testing

Run the commands below, then open `http://<your-computer-ip>:4173` on a phone connected to the same network.

```bash
npm run build
```

```bash
npx vite preview --host
```

## Project layout

| Path | Contents |
| --- | --- |
| `src/core/` | Pure, deterministic game logic. It has no DOM and contains: board and pieces, combat, timing windows, the solver used for fair deals, progression, chests and economy, the save schema with migration and backup, and content data in `content/`. |
| `src/ui/` | DOM/CSS screens: title, home, campaign, preview, heroes, collection, combat, and rewards. Also shared components, the board view, and the hero/weapon rig. |
| `src/app/` | Screen stack and modals (`app.ts`), and the save store (`store.ts`). The store persists synchronously before any animation plays. |
| `src/game/` | Asset registry with real preloading, and audio: music loops plus synthesised Web Audio SFX and haptics. |
| `tests/` | Vitest specs for every core module. |
| `art/` | Generation log (`jobs.tsv`), prompts (`prompts.json`), processing spec, and processed dimensions. Raw PNGs are git-ignored. |
| `scripts/` | `process_art.py` (raw PNG → trimmed WebP), `fetch_art.sh`, and `build_manifest.py`. |
| `docs/asset_manifest.md` | Every asset: purpose, size, alpha, pivot/grip, source job, and generation prompt. |
| `docs/HANDOFF.md` | What is done, what was checked, and known limitations. |

## Development helpers

These are available only on the dev server.

| Helper | What it does |
| --- | --- |
| `window.__iv.store` | The save store. `__iv.store.reset()` wipes progress. |
| `window.__iv.app` | Navigation, e.g. `__iv.app.push('combat', { missionId: 'c3m8' })`. |
| `window.__cb` | Inside combat, exposes the live combat state. |
| `rigtest.html` | Lays out every hero pose and weapon rig. Use it to tune grip and hand anchors. |
