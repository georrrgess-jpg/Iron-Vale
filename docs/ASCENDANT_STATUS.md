# Ascendant update: status and safe resume

Read this first if the work stopped part-way (for example, usage ran out).

| | |
|---|---|
| Last version known good and live in the artifact | the commit titled "Ascendant update, part 2" (artifact version `1798196960-776b`). Before it: part 1, version `1798192185-7a2f` |
| Work in progress | later commits marked `WIP`; may not build |
| Parts set aside for later waves | commit `45efd3a` (home hub, sheets, unlock road, story flow, rune hooks in chest/league/run/progression/xp) |

## Safety rules
1. The live game only ever changes to a build that passed every gate: typecheck, all tests, size under 16.78 MB, single-file smoke test.
2. Work goes in waves of at most four agents. Each wave is a complete, shippable step; the artifact is updated after each one.
3. The branch is saved to GitHub every 20 minutes, so nothing depends on this machine.
4. Each wave has a token ceiling. No new agent starts past it.

## To resume
1. `git log --oneline` and the table below show the last finished wave.
2. If the tree is broken, `git diff <last good commit>` shows the unfinished part; drop it or finish it.
3. Ship: `npx vite build`, `python3 -I scripts/build_single.py`, smoke test, then update the artifact.

## Waves
| Wave | Contents | State |
|---|---|---|
| 1 | Room in the file, elements and ultimates, 3D blocks and sweep, 3D chests, living battle stage | done, live |
| 2 | UI kit, runes and Forge with the new Armory, voice and sound, weapon art | done, live |
| 3 | Story and campaign map, Home, rewards and first session, critic and fixes for battle, chests and Forge | in progress |
| 4 | One critic pass over the whole game, fixes, final update | not started |
