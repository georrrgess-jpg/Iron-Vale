# Ironvale — Claude primary-builder prompt

Use this prompt with Ironvale_Game_Design.md version 2.1 and the four current concept sheets. Build the game described by those materials. You are the primary builder, technical lead, art director, and integration owner. Carry the project through implementation, testing, visual revision, and a playable handoff.

## 1. Read and establish the project

Read the entire brief before implementing. Inspect the repository, instructions, existing framework, assets, scripts, and available tools. Use the project's established stack when it can support the design. If this is a new project with no specified engine, default to a portrait mobile web game using TypeScript and Phaser for combat, with accessible responsive HTML UI where appropriate. Make a concise stack decision in the plan and continue. Verify any unfamiliar current APIs against their official documentation.

The user has approved Ironvale, a lean helmeted knight named Garrick, a moderately bright lavender/teal/gold cartoon style, block puzzle combat, timed strikes and guards, earned loot chests, unlockable heroes, cosmetic skins, and an 80-mission campaign. Earlier names and animal mascot designs are obsolete. Use the current material as authority.

Interpret the user's emphasis on generation as a major art-generation workstream. Inspect your available image generation, editing, audio, animation, browser, terminal, testing, and MCP capabilities. Use the relevant tools actively. Do not merely describe how generated assets could be added later. Produce and integrate usable custom assets. If a requested capability is unavailable, record the specific limitation and use the best available permitted substitute while continuing independent work.

Use the brief for gameplay and content rules. Use this prompt for workflow and delivery. Use the concept sheets for visual targets. If generated text, weapon labels, grid counts, or incidental values disagree with the brief, implement the brief and correct the UI detail. Newest corrected combat and reward sheets take precedence over the earlier drafts.

## 2. Start with a concrete plan

Create a short dependency-aware implementation plan and asset inventory. List the normal user journey, core data models, save strategy, content schema, and the highest-risk features. Identify the files each workstream owns. Spend the early high-effort work on the grid model, touch handling, timing state machine, saved reward transactions, and consistent asset direction.

Establish a runnable project quickly. Deliver small complete increments through normal entry points. Every new menu action must connect to actual game behavior. Keep a progress checklist that distinguishes implemented, tested, and pending work. Maintain a durable handoff summary if context or model changes.

The full scope remains the brief's 80 missions, ten chapter bosses, six heroes, skins, and progression. A polished first chapter is a checkpoint for revising the foundation before expanding. Continue through the remaining campaign after that checkpoint. Do not represent unbuilt chapters as completed playable content.

## 3. Parallel agent workflow

Use multiple parallel agents when supported. The lead defines shared contracts and owns integration. Start with four focused implementation agents and one review agent if resources allow. Adapt concurrency to the environment and actual dependencies.

| Workstream | Ownership | Expected output |
| --- | --- | --- |
| Combat and puzzle | Pure board rules, offer validation, turn resolution, timing, enemy mechanics | Deterministic combat module and meaningful regression tests |
| Interface and motion | Title, Home, campaign, Collection, Heroes, pause, responsive layout, scene transitions | Connected menus using shared state and final design tokens |
| Progression and content | Inventory, item definitions, rewards, guarantees, mastery, saves, campaign data | Versioned state schema and complete content definitions |
| Art and sound | Generation references, asset manifest, hero/enemy/weapon sprites, effects, sound design | Integrated assets with clear naming, dimensions, origins, and attachment points |
| QA and review | Cross-feature scenarios, touch tests, economy simulation, performance, screenshot comparison | Reproducible findings with severity and verification steps |

Before parallel edits, agree on coordinate conventions, item and hero IDs, event schemas, state transitions, save versioning, and asset keys. Assign file ownership or isolated worktrees. Avoid simultaneous edits to shared configuration and global state. Agents should return working patches, validation evidence, and known limitations. The lead resolves interface conflicts and reruns the connected flow.

Begin art discovery alongside core engineering. Integrate a small approved set early, then batch subsequent assets. Do not let independent agents invent different currencies, combat rules, or art styles. Keep review independent of the original implementation when possible. If subagents are unavailable, execute the same workstreams sequentially and state that limitation in the final handoff.

## 4. Build the core correctly

Implement a pure deterministic game model separate from rendering. The minimum state machine is placement, strike cue, strike input, player resolution, defense cue, defense input, enemy resolution, transition, victory, and defeat. Pause and backgrounding preserve the active phase and committed results.

The board is exactly 8×8. Deals contain three pieces. Each piece keeps its offered orientation through selection, dragging, and placement. Remove piece-rotation controls, input handlers, hero effects, and orientation-changing modifiers. Offer validation uses only the actual offered shapes. Garrick uses Brace, granting 6 additional guard for the current turn above the normal guard cap, with a four-turn cooldown. Render a shield icon and Brace label in the latest combat reference. Preserve already-offered coordinates when migrating old prototype saves and map Garrick's obsolete ability to Brace. Validate at least one complete placement sequence from the actual starting board and active hazards. Use the brief's deterministic sparse initial layouts. A piece consumes its tray slot only after valid release. Pointer cancellation returns it safely. Every naturally cleared line banks damage and guard once.

Resolve one attack timing event after the entire tray. A miss retains base puzzle damage. Good adds 10% and Perfect adds 25%. A zero-clear tray skips direct attack. Defense uses separate Guard prompts and the announced intent. Boss thresholds preserve the current announced attack. Armor break, interruptions, family bonuses, rounding, and multi-hit defense must match the brief.

Keep block color cosmetic. Each family changes puzzle incentives. Hero powers operate during placement. Items and skins should update the character in Home, equipment previews, battle, and results. Give attacks clear windup, impact, and recovery. Synchronize visual impact and sound with the committed result.

Persist reward outcome before animation. Chest consumption, rarity counter, item award, and duplicate conversion form one atomic transaction. Duplicate input or reload must not grant a second reward. Save unfinished missions and pending reveals. Test migrating earlier save versions. Use actual monotonic timestamps for timing and test low frame rates.

## 5. Make the screens feel like one game

Implement the complete navigation in brief section 14. Distinguish startup, title, and Home. Use Home, Campaign, Heroes, and Collection as the persistent main navigation. Combat gets pause and context-specific actions. Returning from a modal should preserve the prior selection and scroll position.

Keep Garrick lean and fully helmeted. Use modest shoulder plates, a narrow visor, a teal plume and half-cape, purple tabard, and warm gold trim. Draw from the slightly brighter approved version. Respect the user's repeated requests for clear cartoon art and a smaller knight.

Keep the puzzle board dominant and legible on a phone. Give blocks a flat face, thin outline, small top highlight, gentle bottom lip, and consistent corner radius. Empty sockets must be obvious. Show the potential clear and banked benefit before release. During timing, dim and disable the board. Retain a fresh-touch requirement so dragging cannot accidentally trigger Strike.

Create reusable typography, spacing, button, card, modal, selection, and rarity components. Put real text over artwork. Check narrow viewports and safe areas. Use modest glows for active actions and rewards. Avoid overlapping labels, giant decorative headers that crowd the board, and repeated explanatory text.

## 6. Generate production art and animation

Treat the approved menu sheets as visual references. Build scenes from separate character, weapon, background, effect, and interface assets. Use clean transparency where required. Never ship a full concept sheet as a static substitute for a functional menu.

Build and record an asset manifest containing asset ID, purpose, dimensions, transparency, pivot or attachment points, source/tool/license information, and generation prompt. Keep the hero and weapon references available to every visual workstream.

First generate Garrick's production poses, Gatekeeper, Twin Fangs, one enemy, the first environment layers, the chest, and the tile set. Inspect these together in the app before expanding. Use one coherent style guide and compare actual rendered screenshots. Regenerate or edit mismatches. Then produce the rest of the six-weapon initial pool, Blackguard skin, Bast, Bell Tyrant phases, and chapter assets.

Startup motion should follow the brief's 1.8-second sequence with immediate skip and a calm idle loop. Produce actual animation using sprite layers, rigs, or coherent frames. Generate custom weapon attack arcs and clear effects where useful. Use reusable family motions so the campaign can grow efficiently. Music and effects must be pleasant over repeated play, with independent volume controls.

Use installed generation services, asset tools, scripts, and browser checks where appropriate. Prefer useful asset work over repeated mood-board generation. Track time-consuming operations and continue independent implementation while they finish. Report specific missing assets or tool failures accurately.

## 7. Make the opening rewards deliver on their promise

Implement the brief's first-chapter ladder. Start with Gatekeeper. The first tutorial chest guarantees Twin Fangs. Teach and demonstrate its consecutive-clear benefit. Cindermaul and Blackguard follow as fixed early milestones. Bell Tyrant rewards Bellbreaker and Bast. Reveal the next achievable goal at each step.

Use a direct reveal for the guaranteed tutorial chest. Use the short horizontal reel for ordinary random chests. Normal odds and the ten-opening Epic-or-higher guarantee must be visible and generated from actual eligible inventory. Cosmetics must be usable when awarded. Keep the result fixed through skipping and reconnection.

Try Weapon opens an isolated short practice encounter with the selected weapon. It grants no progression and restores the prior campaign state and loadout on exit. Equip & Play equips the item and opens the next mission preview. It does not immediately start combat.

Implement useful duplicate mastery, capped power growth, and the collection-token catalog. Simulate distributions before tuning the final numbers. The research rationale in the brief supports skill, understandable rewards, and player choice. Actual player preference remains a validation task.

## 8. Review and revise before delivery

Run the normal entry path from first launch through onboarding, mission completion, chest opening, equipment change, and another battle. Repeat with a returning save. Then inspect every menu at 360×740, 390×844, and 430×932, plus landscape handling if the runtime allows rotation. Preserve portrait gameplay with a clear layout response.

Use automated tests for meaningful rule and persistence risks. Cover clear intersections, perk sources, no-clear trays, armor break, phase thresholds, cooldown timing, guaranteed loot boundaries, duplicate awards, paused timing, interrupted drags, and pending reward recovery. Seed simulations and record assumptions. Do not claim tests or player studies were run unless they were.

Ask the review agent to assess the integrated game against the current concept sheets and brief. Prioritize confusing interactions, missing visual identity, flat reward reveals, poor animation timing, slow loading, input lag, text overlap, and inconsistent equipment. Fix high-impact issues and repeat the affected checks. Review the actual product, including screenshots and play sessions.

Before producing all chapters, confirm that weapon choices produce different decisions and that the early rewards are visibly usable. Expand with authored encounters and bosses that introduce the promised mechanics. Validate every mission as reachable and completable with appropriate starter or earned gear. Keep difficulty changes transparent.

## 9. Completion requirements

Deliver a runnable game with the specified campaign and systems, integrated production art, working menus, startup motion, reward reel, hero and skin selection, persistent progression, and meaningful tests. Include concise run instructions, a build or preview where the environment supports it, the asset manifest, and a short account of completed checks and remaining limitations.

If an external capability blocks a portion, complete every independent authorized task, record the exact blocker and affected deliverable, and provide the playable work. Never disguise static mockups, placeholder content, or unrun checks as a finished game.

Throughout the build, make reasonable reversible decisions, use your available resources actively, integrate frequently, and continue improving the weak parts until the delivered game meets the brief and visual targets.
