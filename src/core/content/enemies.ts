/**
 * IRONVALE — enemy roster: per chapter two regulars + one major boss (brief §8).
 *
 * Pacing targets (prototype): player deals ~10 base x 2-4 strike units per tray (~25-40 with timing),
 * so regulars (~110-200 HP) last ~4-7 turns and bosses (~300-460 HP) ~8-12 turns.
 * HP and damage scale per chapter by balance.ts (ENEMY_*_PER_CHAPTER); bosses also use BOSS_*_FACTOR.
 * Shared hero HP is 120. Values tuned with scripts/sim_combat.ts (see docs/balance_report.md).
 *
 * Mechanic per chapter ("main new demand"):
 *  1 armor + announced heavy swings (Interruptible)   6 two-hit attacks (hits: 2)
 *  2 thorns                                           7 telegraphed status attacks
 *  3 slow (tempo 1.4) / fast (tempo 0.7) guard rhythm  8 alternating tempo across boss phases
 *  4 two reserved cells for the next tray             9 stance switches (rows vs cols)
 *  5 shielded / exposed alternation                   10 combination of the above, three phases
 *  11 (Frostforge) every depth-pass move: Barrier, Stones, Hex, Mend, Windup, Enrage
 *
 * Ascendant: every foe is weak to one element (WEAK below, core/elements.ts), every regular has at least one signature move,
 * and every boss phase carries one arena rule about elements (ARENAS below). Titles are for the boss name plate.
 *
 * Challenge missions use `elite()` copies (id suffix `_elite`); art can key off `baseEnemyId()`.
 */
import type { EnemyDef, EncounterMechanic, Intent, StatusId } from '../types';
import type { ArenaTwist, ElementId } from '../elements';
import { BOSS_DAMAGE_BY_CHAPTER, BOSS_DAMAGE_FACTOR, CHAPTER_DAMAGE_TUNE, CHAPTER_HP_TUNE, BOSS_HP_BY_CHAPTER, BOSS_HP_FACTOR, ELITE_DAMAGE_FACTOR, ELITE_HP_FACTOR, ENEMY_DAMAGE_PER_CHAPTER, ENEMY_HP_PER_CHAPTER } from '../balance';

const hpScale = (ch: number) => 1 + ENEMY_HP_PER_CHAPTER * (ch - 1);
const dmgScale = (ch: number) => 1 + ENEMY_DAMAGE_PER_CHAPTER * (ch - 1);

interface IntentOpts {
  hits?: 1 | 2;
  interruptible?: boolean;
  status?: StatusId;
  tempo?: number;
  /** depth pass (Dec 2026): Barrier absorb, Stones dropped, Hex row, Mend heal, Windup hint */
  barrier?: number;
  stones?: number;
  hex?: boolean;
  heal?: number;
  windup?: boolean;
  /** Ascendant: takes charge from your fullest meter / shakes off its Burn */
  siphon?: number;
  cleanse?: boolean;
}

function mk(ch: number) {
  return (name: string, damage: number, o: IntentOpts = {}): Intent => {
    const it: Intent = { name, damage: Math.round(damage * dmgScale(ch)), hits: o.hits ?? 1 };
    if (o.interruptible) it.interruptible = true;
    if (o.status) it.status = o.status;
    if (o.tempo !== undefined) it.tempo = o.tempo;
    // Barrier and Mend scale with the chapter like the foe's HP (they are HP-side numbers)
    if (o.barrier) it.barrier = Math.round(o.barrier * hpScale(ch));
    if (o.heal) it.heal = Math.round(o.heal * hpScale(ch));
    if (o.stones) it.stones = o.stones;
    if (o.hex) it.hex = true;
    if (o.windup) it.windup = true;
    if (o.siphon) it.siphon = o.siphon;
    if (o.cleanse) it.cleanse = true;
    return it;
  };
}

/** The element each foe is weak to (base id; Veteran and variant copies inherit it unless listed). */
const WEAK: Readonly<Record<string, ElementId>> = {
  c1_ward_cultist: 'frost', c1_iron_sentry: 'storm', c1_bell_tyrant: 'storm',
  c2_thornling: 'ember', c2_briar_peddler: 'ember', c2_duchess_of_briars: 'ember',
  c3_drowned_dockhand: 'storm', c3_gull_harrier: 'frost', c3_anchorjaw: 'storm',
  c4_bog_wisp: 'ward', c4_mire_stalker: 'ember', c4_lantern_eater: 'ward',
  c5_slag_golem: 'frost', c5_bellows_imp: 'frost', c5_furnace_king: 'frost',
  c6_shard_wraith: 'ember', c6_glass_sentinel: 'storm', c6_mirror_knight: 'ember',
  c7_gaolhound: 'frost', c7_beastkeeper: 'ember', c7_crownmaw: 'ember',
  c8_storm_acolyte: 'ward', c8_belfry_gargoyle: 'frost', c8_thunder_choir: 'ward',
  c9_pale_duelist: 'frost', c9_court_herald: 'ember', c9_queen_of_knives: 'storm',
  c10_crown_revenant: 'ward', c10_regent_guard: 'storm', c10_dread_regent: 'ward',
  c11_rime_golem: 'ember', c11_ember_wraith: 'frost', c11_rime_adept: 'ember', c11_forge_sentinel: 'storm', c11_rimeforged_king: 'ember',
};
/** Boss name plate: one line under the name. */
const TITLES: Readonly<Record<string, string>> = {
  c1_bell_tyrant: 'Keeper of Ashgate', c2_duchess_of_briars: 'Ruler of the Thorn Market', c3_anchorjaw: 'Terror of Saltgrave',
  c4_lantern_eater: 'Hunger of the Marsh', c5_furnace_king: 'Lord of the Foundry', c6_mirror_knight: 'Blade of Glass Peaks',
  c7_crownmaw: 'King of the Menagerie', c8_thunder_choir: 'Voice of Stormbell', c9_queen_of_knives: 'First of the Pale Court',
  c10_dread_regent: 'Wearer of the Broken Crown', c11_rimeforged_king: 'Master of the Frostforge',
};
const boost = (name: string, element: ElementId, why: string): ArenaTwist => ({ name, boost: element, text: `${why} ${cap(element)} tiles charge twice as fast.` });
const resist = (name: string, element: ElementId, why: string): ArenaTwist => ({ name, resist: element, text: `${why} ${cap(element)} surges are half as strong.` });
const drain = (name: string, element: ElementId, by: number, why: string): ArenaTwist => ({ name, drain: element, drainBy: by, text: `${why} You lose ${by} ${cap(element)} charge every turn.` });
const weakTo = (name: string, element: ElementId, why: string): ArenaTwist => ({ name, weak: element, text: `${why} It is weak to ${cap(element)} now.` });
const cap = (e: string) => e[0].toUpperCase() + e.slice(1);
/** One arena rule per boss phase. */
const ARENAS: Readonly<Record<string, ArenaTwist[]>> = {
  c1_bell_tyrant: [boost('Humming iron', 'storm', 'The bell hums.'), weakTo('Hot metal', 'frost', 'The cracked bell glows.')],
  c2_duchess_of_briars: [boost('Dry briars', 'ember', 'The hedge is dry.'), drain('Thirsty roots', 'ward', 2, 'Roots drink your wards.'), resist('Frosted petals', 'frost', 'Her crown is wilted and cold.')],
  c3_anchorjaw: [boost('Cold tide', 'frost', 'The tide is icy.'), drain('Sea spray', 'ember', 3, 'Spray douses the flames.'), weakTo('Soaked through', 'frost', 'Anchorjaw is drenched.')],
  c4_lantern_eater: [drain('Swallowed light', 'storm', 2, 'It eats every spark.'), boost('Marsh gas', 'ember', 'The gas burns.'), boost('Last lantern', 'ward', 'One lantern still shines.')],
  c5_furnace_king: [resist('Banked coals', 'ember', 'Fire feeds him.'), boost('Cold draft', 'frost', 'The bellows suck in cold air.'), drain('Wildfire', 'frost', 3, 'The heat melts your frost.')],
  c6_mirror_knight: [boost('Charged glass', 'storm', 'Lightning runs through the glass.'), weakTo('Split image', 'storm', 'The reflection is cracked.'), resist('True edge', 'frost', 'His blade is colder than ice.')],
  c7_crownmaw: [boost('Torchlight', 'ember', 'Torches line the cage.'), drain('Blood scent', 'ward', 3, 'He tears at your wards.'), weakTo('Iron crown', 'storm', 'The crown draws lightning.')],
  c8_thunder_choir: [boost('Static air', 'storm', 'The air crackles.'), drain('Allegro', 'frost', 3, 'The rhythm shakes the ice loose.'), resist('Finale', 'storm', 'The Choir drinks thunder.')],
  c9_queen_of_knives: [boost('Cold court', 'frost', 'The hall is freezing.'), weakTo('Silk and flame', 'ember', 'Her silks catch fire.'), drain('Final waltz', 'ward', 3, 'Knives cut your wards.')],
  c10_dread_regent: [boost('Old oath', 'ward', 'The old wards wake.'), drain('Hollow throne', 'storm', 3, 'The throne drinks the storm.'), weakTo('Broken crown', 'storm', 'The crown is split.')],
  c11_rimeforged_king: [resist('Frozen anvil', 'frost', 'The King is ice.'), boost('Splitting ice', 'storm', 'The ice cracks with sparks.'), weakTo('Heart of fire', 'frost', 'The old fire wakes.')],
};

function regular(
  ch: number, id: string, name: string, hp: number, armor: number, pattern: Intent[], mechanics?: EncounterMechanic[], extra: Pick<EnemyDef, 'enrage'> = {},
): EnemyDef {
  const tune = CHAPTER_DAMAGE_TUNE[ch] ?? 1;
  const e: EnemyDef = { id, name, maxHp: Math.round(hp * hpScale(ch) * (CHAPTER_HP_TUNE[ch] ?? 1)), armor, pattern: pattern.map((i) => ({ ...i, damage: Math.round(i.damage * tune) })) };
  if (mechanics?.length) e.mechanics = mechanics;
  if (extra.enrage) e.enrage = extra.enrage;
  const weak = WEAK[id] ?? WEAK[stripVariant(id)];
  if (weak) e.weak = weak;
  return e;
}

/** Enrage at half HP: the following moves hit 25% harder (announced on the HP bar and in the intent). */
const ENRAGE = { at: 0.5, mult: 1.25 } as const;

function boss(
  ch: number, id: string, name: string, hp: number, armor: number,
  phases: NonNullable<EnemyDef['boss']>['phases'], mechanics?: EncounterMechanic[],
): EnemyDef {
  const thresholds = phases.length >= 3 ? [0.6, 0.25] : [0.6];
  const arenas = ARENAS[id];
  const scaled = phases.map((ph, i) => ({ ...ph, ...(arenas?.[i] ? { arena: arenas[i] } : {}), pattern: ph.pattern.map((i) => ({ ...i, damage: Math.round(i.damage * BOSS_DAMAGE_FACTOR * (BOSS_DAMAGE_BY_CHAPTER[ch] ?? 1)) })) }));
  phases = scaled;
  const e: EnemyDef = {
    id, name, maxHp: Math.round(hp * hpScale(ch) * BOSS_HP_FACTOR * (BOSS_HP_BY_CHAPTER[ch] ?? 1)), armor, pattern: phases[0].pattern,
    boss: { phases, thresholds },
  };
  if (WEAK[id]) e.weak = WEAK[id];
  if (TITLES[id]) e.title = TITLES[id];
  if (mechanics?.length) e.mechanics = mechanics;
  return e;
}

const SLOW = 1.4;
const FAST = 0.7;

// ---------------- Chapter 1: Ashgate ----------------
const i1 = mk(1);
/** Tutorial-only Training Yard opponent: first intent deals no damage so the player can learn placement. */
export const C1_NOVICE_CULTIST = regular(1, 'c1_ward_cultist_novice', 'Cultist', 44, 0, [
  i1('Gathering Ash', 0), i1('Hex Bolt', 5), i1('Hex Bolt', 6),
]);
// Ward Cultist: the first shielder. Ash Ward takes the edge off one strike.
const C1_A = regular(1, 'c1_ward_cultist', 'Ward Cultist', 110, 0, [
  i1('Hex Bolt', 8), i1('Ash Lash', 10), i1('Ash Ward', 7, { barrier: 8 }),
]);
// Iron Sentry: the charger. It raises its axe for a turn (no attack), then Cleaves hard: break its armor to cancel it.
const C1_B = regular(1, 'c1_iron_sentry', 'Iron Sentry', 140, 4, [
  i1('Bash', 10), i1('Raise Axe', 0, { windup: true }), i1('Cleave', 20, { interruptible: true }), i1('Spear Thrust', 12),
]);
/**
 * Chapter 1 variants (critic P1-7): each early mission meets a foe it has not met before. They reuse the cultist and
 * sentry art (id = base id + a variant suffix, see `baseEnemyId`) and teach the chapter's rules one at a time:
 *  - Ash Initiate (1-1, fight 2): a lighter cultist for the first real fight (short, 5-7 turns).
 *  - Ash Acolyte (1-3): a lightly armored cultist that Kindles (a windup) before an interruptible Ash Flare.
 *  - Sentry Recruit (1-4): a sentry without armor, quick and steady spear jabs.
 *  - Bell Warden (1-5): a heavily armored sentry with the Bell Tyrant's armor (6): the boss's rehearsal.
 * The tutorial fights (1-1, 1-2) are ~30% shorter than the regular cultist and sentry (critic P1-35).
 */
export const C1_ASH_INITIATE = regular(1, 'c1_ward_cultist_initiate', 'Ash Initiate', 76, 0, [
  i1('Hex Bolt', 6), i1('Ash Lash', 8), i1('Hex Bolt', 6),
]);
export const C1_ASH_ACOLYTE = regular(1, 'c1_ward_cultist_acolyte', 'Ash Acolyte', 104, 2, [
  i1('Hex Bolt', 8), i1('Kindle', 0, { windup: true }), i1('Ash Flare', 17, { interruptible: true }),
]);
export const C1_SENTRY_RECRUIT = regular(1, 'c1_iron_sentry_recruit', 'Sentry Recruit', 118, 0, [
  i1('Spear Jab', 9), i1('Shield Bash', 11), i1('Spear Jab', 9), i1('Lunge', 13),
]);
export const C1_BELL_WARDEN = regular(1, 'c1_iron_sentry_warden', 'Bell Warden', 150, 6, [
  i1('Bash', 10), i1('Raise Axe', 0, { windup: true }), i1('Cleave', 19, { interruptible: true }), i1('Bell Strike', 12),
]);
/** Tutorial copies of the regulars (1-2): same moves, 20-28% less HP, so the lessons land in 5-7 turns. */
export const C1_CULTIST_TUTOR: EnemyDef = { ...C1_A, maxHp: Math.round(C1_A.maxHp * 0.8), pattern: [i1('Hex Bolt', 8), i1('Ash Lash', 10), i1('Hex Bolt', 8)] };
export const C1_SENTRY_TUTOR: EnemyDef = { ...C1_B, maxHp: Math.round(C1_B.maxHp * 0.72) };
const C1_BOSS = boss(1, 'c1_bell_tyrant', 'Bell Tyrant', 300, 6, [
  {
    name: 'Tolling Iron',
    notice: 'The Bell Tyrant raises its hammer. Heavy swings are announced — break its armor to interrupt them.',
    pattern: [i1('Bell Clap', 12), i1('Cleave', 18, { interruptible: true }), i1('Bell Clap', 12)],
  },
  {
    name: 'Cracked Bell',
    notice: 'The bell cracks! The Tyrant re-armors and swings harder.',
    restoreArmor: true,
    pattern: [i1('Cleave', 18, { interruptible: true }), i1('Raise Bell', 0, { windup: true }), i1('Iron Toll', 26, { interruptible: true }), i1('Bell Clap', 16)],
  },
]);

// ---------------- Chapter 2: Thorn Market (thorns) ----------------
const i2 = mk(2);
const thorns = (every: number, deadline: number, damage: number): EncounterMechanic => ({ kind: 'thorns', every, deadline, damage });
// Bramble: the thief. Sap Drain takes charge from your fullest meter: spend it before the third move.
const C2_A = regular(2, 'c2_thornling', 'Bramble', 110, 0, [i2('Bramble Jab', 8), i2('Seed Spit', 10), i2('Sap Drain', 7, { siphon: 4 })], [thorns(3, 2, 8)]);
// Briar Peddler: the healer. Rose Tonic mends it unless you break its armor that turn.
const C2_B = regular(2, 'c2_briar_peddler', 'Briar Peddler', 140, 4, [
  i2('Cart Shove', 9), i2('Rose Tonic', 6, { heal: 14, interruptible: true }), i2('Thorn Toss', 11), i2('Heavy Basket', 14, { interruptible: true }),
], [thorns(3, 2, 8)]);
const C2_BOSS = boss(2, 'c2_duchess_of_briars', 'Thornmother', 300, 6, [
  { name: 'Garden Court', notice: 'The Duchess plants thorns. Clear marked tiles before their deadline.', pattern: [i2('Rose Whip', 12), i2('Briar Lunge', 16, { interruptible: true })] },
  { name: 'Overgrowth', notice: 'Thorns spread faster!', pattern: [i2('Rose Whip', 13), i2('Thornmaw', 18, { interruptible: true }), i2('Rose Whip', 13)] },
  { name: 'Wilted Crown', notice: 'She drinks from her roses: Rose Tonic heals her unless you break her armor.', restoreArmor: true, pattern: [i2('Thornmaw', 18, { interruptible: true }), i2('Rose Tonic', 8, { heal: 18, interruptible: true }), i2('Briar Storm', 20)] },
], [thorns(3, 2, 6)]);

// ---------------- Chapter 3: Saltgrave (slow / fast rhythm) ----------------
const i3 = mk(3);
// Drowned: enrages at half HP (hits 25% harder from then on). Burst it down, or guard up.
const C3_A = regular(3, 'c3_drowned_dockhand', 'Drowned', 120, 0, [
  i3('Slow Haul', 12, { tempo: SLOW }), i3('Hook Swipe', 9), i3('Slow Haul', 12, { tempo: SLOW }),
], undefined, { enrage: ENRAGE });
// Gull Raider: circles for a turn, then dives (a big fast hit) that an armor break cancels.
const C3_B = regular(3, 'c3_gull_harrier', 'Gull Raider', 125, 3, [
  i3('Dive', 9, { tempo: FAST }), i3('Peck', 8), i3('Circle', 0, { windup: true }), i3('Screeching Dive', 20, { tempo: FAST, interruptible: true }),
]);
const C3_BOSS = boss(3, 'c3_anchorjaw', 'Anchorjaw', 300, 6, [
  { name: 'Low Tide', notice: 'Anchorjaw swings slowly — wait for the mark.', pattern: [i3('Anchor Drag', 13, { tempo: SLOW }), i3('Chain Sweep', 15, { tempo: SLOW, interruptible: true })] },
  { name: 'Riptide', notice: 'The tide turns! Anchorjaw strikes fast, then hauls its anchor high for a crushing drop.', pattern: [i3('Snap Bite', 12, { tempo: FAST }), i3('Haul Anchor', 0, { windup: true }), i3('Anchor Drop', 25, { tempo: SLOW, interruptible: true }), i3('Snap Bite', 12, { tempo: FAST })] },
  { name: 'Undertow', notice: 'Anchorjaw mixes slow and fast blows. Read each windup.', restoreArmor: true, pattern: [i3('Dead Weight', 19, { tempo: SLOW, interruptible: true }), i3('Snap Bite', 14, { tempo: FAST })] },
]);

// ---------------- Chapter 4: Lantern Marsh (reserved cells) ----------------
const i4 = mk(4);
const reserved = (count: 1 | 2, every: number): EncounterMechanic => ({ kind: 'reserved', count, every });
// Bog Wisp: the hexer. Marsh Glare seals your fullest row for the tray: finish lines the other way.
const C4_A = regular(4, 'c4_bog_wisp', 'Bog Wisp', 115, 0, [i4('Will-o-Flicker', 9), i4('Marsh Glare', 11, { hex: true }), i4('Will-o-Flicker', 9)], [reserved(2, 3)]);
// Mire Stalker: the summoner. Mire Call drops two stone blocks (two clears each) after its attack.
const C4_B = regular(4, 'c4_mire_stalker', 'Mire Stalker', 145, 4, [
  i4('Reed Lash', 10), i4('Mire Call', 9, { stones: 2 }), i4('Ambush', 15, { interruptible: true }), i4('Reed Lash', 10),
], [reserved(2, 3)]);
const C4_BOSS = boss(4, 'c4_lantern_eater', 'The Lantern Eater', 300, 6, [
  { name: 'Lurking Glow', notice: 'The Lantern Eater claims two cells for its next tray. Plan around the marked sockets.', pattern: [i4('Lure', 12), i4('Swallow Light', 16, { interruptible: true })] },
  { name: 'Hungry Dark', notice: 'It spits mud: Mire Spit drops stone blocks on your board. Each needs two clears.', pattern: [i4('Gulp', 14), i4('Mire Spit', 11, { stones: 2 }), i4('Swallow Light', 17, { interruptible: true })] },
  { name: 'Last Lantern', notice: 'The last lantern flares! Armor restored, and its glare seals your fullest row.', restoreArmor: true, pattern: [i4('Devour', 21, { interruptible: true }), i4('Lantern Glare', 15, { hex: true }), i4('Gulp', 15)] },
], [reserved(2, 1)]);

// ---------------- Chapter 5: Foundry (shielded / exposed) ----------------
const i5 = mk(5);
const shielded: EncounterMechanic = { kind: 'shielded', every: 2 };
// Slag Golem: spills slag that sets into stone blocks.
const C5_A = regular(5, 'c5_slag_golem', 'Slag Golem', 150, 4, [i5('Slag Slam', 12), i5('Slag Spill', 10, { stones: 2 }), i5('Molten Fist', 10)], [shielded]);
// Bellows Imp: born in fire. Stoke shakes off your Burn and winds up a Bellows Blast.
const C5_B = regular(5, 'c5_bellows_imp', 'Bellows Imp', 110, 0, [i5('Spark Gust', 9), i5('Stoke', 0, { windup: true, cleanse: true }), i5('Bellows Blast', 20), i5('Cinder Hop', 9)], [shielded]);
const C5_BOSS = boss(5, 'c5_furnace_king', 'Furnace King', 250, 6, [
  { name: 'Banked Coals', notice: 'The Furnace King shields every other turn. Save big clears for exposed turns.', pattern: [i5('Coal Toss', 12), i5('Anvil Fall', 17, { interruptible: true })] },
  { name: 'White Heat', notice: 'The furnace roars hotter!', pattern: [i5('Slag Tide', 15), i5('Anvil Fall', 18, { interruptible: true }), i5('Coal Toss', 13)] },
  { name: 'Wildfire', notice: 'The King re-armors in slag and floods your board with it.', restoreArmor: true, pattern: [i5('Crown of Fire', 22, { interruptible: true }), i5('Slag Tide', 14, { stones: 2 })] },
], [shielded]);

// ---------------- Chapter 6: Glass Peaks (two-hit attacks) ----------------
const i6 = mk(6);
// Glasswraith: gathers shards for a turn, then fires a heavy double volley.
const C6_A = regular(6, 'c6_shard_wraith', 'Glasswraith', 120, 0, [i6('Glint', 9), i6('Gather Shards', 0, { windup: true }), i6('Shard Storm', 22, { hits: 2 }), i6('Twin Shards', 14, { hits: 2 })]);
// Glass Sentinel: the shielder. Prism Wall absorbs your strike unless that strike breaks its armor.
const C6_B = regular(6, 'c6_glass_sentinel', 'Glass Sentinel', 150, 4, [
  i6('Prism Bash', 11), i6('Prism Wall', 10, { barrier: 14 }), i6('Double Cleave', 16, { hits: 2, interruptible: true }),
]);
const C6_BOSS = boss(6, 'c6_mirror_knight', 'Mirror Knight', 300, 6, [
  { name: 'Reflection', notice: 'The Mirror Knight strikes twice. Guard each pulse separately.', pattern: [i6('Glass Cut', 12), i6('Echo', 16, { hits: 2 })] },
  { name: 'Shattered Image', notice: 'Its reflection splits! A Mirror Wall absorbs strikes that do not break its armor.', pattern: [i6('Echo', 17, { hits: 2 }), i6('Mirror Wall', 12, { barrier: 16 }), i6('Shard Thrust', 14, { interruptible: true })] },
  { name: 'True Edge', notice: 'The Knight re-forms its armor.', restoreArmor: true, pattern: [i6('Twin Verdict', 22, { hits: 2, interruptible: true }), i6('Glass Cut', 14)] },
]);

// ---------------- Chapter 7: Menagerie (status attacks) ----------------
const i7 = mk(7);
// Gaolhound: enrages at half HP.
const C7_A = regular(7, 'c7_gaolhound', 'Gaolhound', 125, 0, [i7('Snap', 10), i7('Fever Bite', 11, { status: 'burn' })], undefined, { enrage: ENRAGE });
// Beastkeeper: the healer. Salve mends it unless an armor break cancels it.
const C7_B = regular(7, 'c7_beastkeeper', 'Beastkeeper', 150, 4, [
  i7('Whip Crack', 11), i7('Hobbling Net', 10, { status: 'weaken' }), i7('Salve', 8, { heal: 14, interruptible: true }), i7('Prod', 14, { interruptible: true }),
]);
const C7_BOSS = boss(7, 'c7_crownmaw', 'Crownmaw', 300, 6, [
  { name: 'Caged Fury', notice: 'Crownmaw telegraphs a status bite. Save your ability for it.', pattern: [i7('Maul', 13), i7('Searing Bite', 14, { status: 'burn' })] },
  { name: 'Broken Bars', notice: 'Crownmaw breaks loose and gorges to heal. Break its armor to stop the feast.', pattern: [i7('Maul', 15), i7('Roar', 12, { status: 'seal' }), i7('Gorge', 10, { heal: 20, interruptible: true }), i7('Rend', 17, { interruptible: true })] },
  { name: 'Crowned Beast', notice: 'Crownmaw dons its crown — armor restored.', restoreArmor: true, pattern: [i7('Weakening Howl', 15, { status: 'weaken' }), i7('Royal Rend', 21, { interruptible: true })] },
]);

// ---------------- Chapter 8: Stormbell (alternating rhythm across phases) ----------------
const i8 = mk(8);
// Stormcaller: the hexer. Static Hex seals your fullest row for the tray.
const C8_A = regular(8, 'c8_storm_acolyte', 'Stormcaller', 125, 0, [
  i8('Crackle', 10, { tempo: FAST }), i8('Static Hex', 11, { hex: true }), i8('Rolling Thunder', 13, { tempo: SLOW }),
]);
// Belfry Gargoyle: the summoner. Rubble Fall drops stone blocks.
const C8_B = regular(8, 'c8_belfry_gargoyle', 'Belfry Gargoyle', 155, 4, [
  i8('Stone Dive', 12, { tempo: SLOW }), i8('Rubble Fall', 11, { stones: 2 }), i8('Wing Buffet', 14, { hits: 2 }), i8('Toll Crash', 15, { interruptible: true }),
]);
const C8_BOSS = boss(8, 'c8_thunder_choir', 'The Thunder Choir', 300, 6, [
  { name: 'Low Chorus', notice: 'The Choir sings slowly. Wait for each long note.', pattern: [i8('Low Hymn', 14, { tempo: SLOW }), i8('Bass Peal', 18, { tempo: SLOW, interruptible: true })] },
  { name: 'Allegro', notice: 'The tempo jumps! Fast strikes, and a Static Chord that seals your fullest row.', pattern: [i8('Quick Verse', 13, { tempo: FAST }), i8('Static Chord', 14, { hex: true, tempo: FAST }), i8('Thunder Duet', 17, { hits: 2, tempo: FAST })] },
  { name: 'Finale', notice: 'Armor restored. The Choir Wall absorbs strikes that do not break it.', restoreArmor: true, pattern: [i8('Low Hymn', 16, { tempo: SLOW }), i8('Choir Wall', 14, { barrier: 18 }), i8('Quick Verse', 15, { tempo: FAST }), i8('Thunderclap', 23, { interruptible: true })] },
]);

// ---------------- Chapter 9: Pale Court (stance) ----------------
const i9 = mk(9);
const stance: EncounterMechanic = { kind: 'stance', every: 2 };
// Pale Duelist: takes guard for a turn, then lunges.
const C9_A = regular(9, 'c9_pale_duelist', 'Pale Duelist', 130, 0, [i9('Riposte', 12), i9('En Garde', 0, { windup: true }), i9('Lunge', 24)], [stance]);
// Court Herald: the shielder. Gilded Wall absorbs your strike unless it breaks the Herald's armor.
const C9_B = regular(9, 'c9_court_herald', 'Court Herald', 155, 4, [
  i9('Decree', 12), i9('Gilded Wall', 12, { barrier: 16 }), i9('Gilded Mace', 15), i9('Heralding Blow', 17, { hits: 2 }),
], [stance]);
const C9_BOSS = boss(9, 'c9_queen_of_knives', 'Queen of Knives', 300, 6, [
  { name: 'Courtly Stance', notice: 'The Queen announces her stance: clear rows or columns to match it.', pattern: [i9('Knife Fan', 14), i9('Royal Lunge', 18, { interruptible: true })] },
  { name: 'Dance of Blades', notice: 'Her stance shifts more often!', pattern: [i9('Twin Daggers', 18, { hits: 2 }), i9('Knife Fan', 15)] },
  { name: 'Final Waltz', notice: 'Armor restored. Her Silk Wall absorbs strikes that do not break it.', restoreArmor: true, pattern: [i9('Thousand Cuts', 24, { hits: 2, interruptible: true }), i9('Silk Wall', 15, { barrier: 18 }), i9('Royal Lunge', 18)] },
], [stance]);

// ---------------- Chapter 10: The Broken Crown (combination) ----------------
const i10 = mk(10);
// Revenant: enrages at half HP.
const C10_A = regular(10, 'c10_crown_revenant', 'Revenant', 135, 0, [
  i10('Grave Slash', 12), i10('Echo Strike', 16, { hits: 2 }), i10('Soul Sip', 11, { siphon: 5 }),
], [thorns(3, 2, 10)], { enrage: ENRAGE });
// Regent's Guard: raises its halberd (windup) before an Execution an armor break cancels.
const C10_B = regular(10, 'c10_regent_guard', 'Regent\'s Guard', 145, 4, [
  i10('Halberd Sweep', 14, { tempo: SLOW }), i10('Cursed Pommel', 12, { status: 'weaken' }), i10('Raise Halberd', 0, { windup: true }), i10('Execution', 26, { interruptible: true }),
], [shielded]);
const C10_BOSS = boss(10, 'c10_dread_regent', 'The Hollow King', 300, 6, [
  { name: 'Usurper\'s Court', notice: 'The Regent plants thorns, strikes on a slow beat and hexes your fullest row.', pattern: [i10('Scepter Strike', 14, { tempo: SLOW }), i10('Hollow Hex', 13, { hex: true }), i10('Thorned Decree', 16, { interruptible: true })] },
  { name: 'Hollow Throne', notice: 'The throne crumbles onto your board as stone, and the Regent drinks its power back.', pattern: [i10('Twin Judgement', 18, { hits: 2 }), i10('Throne Rubble', 13, { stones: 2 }), i10('Sealing Edict', 14, { status: 'seal' }), i10('Usurp', 10, { heal: 22, interruptible: true })] },
  { name: 'Broken Crown', notice: 'The crown shatters — the Regent re-armors and shifts stance.', restoreArmor: true, pattern: [i10('Crown Breaker', 25, { hits: 2, interruptible: true }), i10('Pyre Edict', 16, { status: 'burn' }), i10('Swift Verdict', 15, { tempo: FAST })] },
], [thorns(3, 2, 10), reserved(1, 3), { kind: 'stance', every: 3 }]);

// ---------------- Chapter 11: The Frostforge (Frostforge update: every rule at once, cold and fire) ----------------
const i11 = mk(11);
/*
 * The glacier-locked forge under the old crown. No new rule: each foe leans on one of the depth-pass moves the player has
 * already met (Barrier, Stones, Hex, Mend, Windup, Enrage), and the boss chains them across three phases. The art reuses
 * earlier sprites through ENEMY_ART (below) with a colour grade, so the chapter costs no new bitmaps.
 */
// Rime Golem: the summoner. Ice Spill drops stone blocks; Frost Wall absorbs a strike that does not break its armor.
const C11_A = regular(11, 'c11_rime_golem', 'Rime Golem', 150, 4, [
  i11('Frost Slam', 12), i11('Ice Spill', 10, { stones: 2 }), i11('Glacial Fist', 13), i11('Frost Wall', 9, { barrier: 14 }),
]);
// Ember Wraith: enrages at half HP, gathers embers (windup) before a heavy double volley.
const C11_B = regular(11, 'c11_ember_wraith', 'Ember Wraith', 125, 0, [
  i11('Cinder Flick', 10), i11('Gather Embers', 0, { windup: true }), i11('Ember Storm', 21, { hits: 2 }), i11('Searing Touch', 11, { status: 'burn' }),
], undefined, { enrage: ENRAGE });
/** Chapter 11 variants (like chapter 1): missions 3-5 each bring a foe the chapter has not shown yet. */
export const C11_FROST_ACOLYTE = regular(11, 'c11_rime_adept', 'Frost Acolyte', 130, 2, [
  i11('Rime Bolt', 11), i11('Frost Hex', 12, { hex: true }), i11('Chill Mend', 7, { heal: 16, interruptible: true }),
]);
export const C11_FORGE_SENTINEL = regular(11, 'c11_forge_sentinel', 'Forge Sentinel', 160, 5, [
  i11('Anvil Bash', 12), i11('Rime Wall', 10, { barrier: 16 }), i11('Raise Hammer', 0, { windup: true }), i11('Quench Strike', 25, { interruptible: true }),
]);
const C11_BOSS = boss(11, 'c11_rimeforged_king', 'The Rimeforged King', 300, 6, [
  { name: 'Cold Anvil', notice: 'The Rimeforged King raises a frozen hammer. Break its armor to cancel the Glacier Fall, and to shatter its Rime Wall.',
    pattern: [i11('Frost Toss', 13), i11('Raise Hammer', 0, { windup: true }), i11('Glacier Fall', 23, { interruptible: true }), i11('Rime Wall', 10, { barrier: 16 })] },
  { name: 'Shattering Ice', notice: 'The forge ice splits! Stone blocks rain on your board and its glare seals your fullest row.',
    pattern: [i11('Ice Spill', 12, { stones: 2 }), i11('Frozen Glare', 13, { hex: true }), i11('Twin Shards', 18, { hits: 2 })] },
  { name: 'Heart of the Forge', notice: 'The old fire wakes. Armor restored, and it mends in the flames unless you break its armor.', restoreArmor: true,
    pattern: [i11('Frostfire', 18, { status: 'burn' }), i11('Molten Mend', 9, { heal: 20, interruptible: true }), i11('Forgefall', 25, { hits: 2, interruptible: true })] },
]);

/**
 * Art reuse (Frostforge, no new bitmaps): enemy base id -> the sprite it borrows and a CSS filter colour grade.
 * `baseEnemyId` resolves the sprite; `enemyTint` gives the grade (screens apply it to the foe image or its box).
 */
export const ENEMY_ART: Readonly<Record<string, { sprite: string; tint: string }>> = {
  c11_rime_golem: { sprite: 'c5_slag_golem', tint: 'grayscale(.9) sepia(.45) hue-rotate(172deg) saturate(2.6) brightness(1.12) contrast(1.08) drop-shadow(0 0 4px rgba(98, 216, 255, .6))' },
  c11_ember_wraith: { sprite: 'c6_shard_wraith', tint: 'hue-rotate(110deg) saturate(1.6)' },
  c11_rime_adept: { sprite: 'c8_storm_acolyte', tint: 'sepia(.3) hue-rotate(150deg) saturate(1.3) brightness(1.08)' },
  c11_forge_sentinel: { sprite: 'c6_glass_sentinel', tint: 'saturate(.25) brightness(1.05) sepia(.35) hue-rotate(160deg) saturate(1.6)' },
  // The ice-forged king: the furnace king drained to monochrome (so the violet cloak and gold do not hue-shift to green and
  // blue), re-toned glacier steel, with a two-ring frost glow. `hue-rotate(169deg)` is the hook css/map.css uses to grow
  // his crystal crown and shoulder rime behind the sprite (img background), so it moves and glows with him.
  c11_rimeforged_king: { sprite: 'c5_furnace_king', tint: 'grayscale(1) sepia(.55) hue-rotate(169deg) saturate(3) brightness(1.08) contrast(1.12) drop-shadow(0 0 5px rgba(98, 216, 255, .9)) drop-shadow(0 0 14px rgba(31, 180, 232, .45))' },
};
/** CSS filter colour grade of a borrowed-sprite enemy ('' for enemies with their own art). */
export function enemyTint(id: string): string {
  return ENEMY_ART[stripVariant(id)]?.tint ?? '';
}

export interface ChapterRoster {
  chapter: number;
  regulars: [EnemyDef, EnemyDef];
  boss: EnemyDef;
}

export const ROSTER: readonly ChapterRoster[] = [
  { chapter: 1, regulars: [C1_A, C1_B], boss: C1_BOSS },
  { chapter: 2, regulars: [C2_A, C2_B], boss: C2_BOSS },
  { chapter: 3, regulars: [C3_A, C3_B], boss: C3_BOSS },
  { chapter: 4, regulars: [C4_A, C4_B], boss: C4_BOSS },
  { chapter: 5, regulars: [C5_A, C5_B], boss: C5_BOSS },
  { chapter: 6, regulars: [C6_A, C6_B], boss: C6_BOSS },
  { chapter: 7, regulars: [C7_A, C7_B], boss: C7_BOSS },
  { chapter: 8, regulars: [C8_A, C8_B], boss: C8_BOSS },
  { chapter: 9, regulars: [C9_A, C9_B], boss: C9_BOSS },
  { chapter: 10, regulars: [C10_A, C10_B], boss: C10_BOSS },
  { chapter: 11, regulars: [C11_A, C11_B], boss: C11_BOSS },
];

/** Tougher copy for challenge missions: +10% HP, +8% damage, same pattern shape. */
export function elite(e: EnemyDef): EnemyDef {
  const scale = (p: Intent[]) => p.map((i) => ({ ...i, damage: Math.round(i.damage * ELITE_DAMAGE_FACTOR) }));
  return {
    ...e,
    id: `${e.id}_elite`,
    name: `Veteran ${e.name}`,
    maxHp: Math.round(e.maxHp * ELITE_HP_FACTOR),
    pattern: scale(e.pattern),
  };
}

/** Strip variant suffixes so art/audio can key off the base enemy. */
export function baseEnemyId(id: string): string {
  const b = stripVariant(id);
  return ENEMY_ART[b]?.sprite ?? b;
}
function stripVariant(id: string): string {
  // a Veteran copy of a variant ('..._warden_elite') strips both suffixes
  let b = id;
  for (let k = 0; k < 2; k++) b = b.replace(/_(elite|novice|initiate|acolyte|recruit|warden)$/, '');
  return b;
}

/** Practice / Try Weapon dummy: harmless, enough HP for a few trays. */
export const PRACTICE_DUMMY: EnemyDef = {
  id: 'practice_dummy', name: 'Training Dummy', maxHp: 150, armor: 4, weak: 'storm',
  pattern: [{ name: 'Wobble', damage: 0, hits: 1 }, { name: 'Straw Swing', damage: 5, hits: 1, interruptible: true }],
};

/**
 * Weapon mastery trial opponents (curated, short). Ids reuse existing art keys: `practice_dummy`
 * variants keep dummy art, `_elite` variants use their base enemy's art. Not part of ENEMIES lookups.
 */
export const TRIAL_ENEMIES: Readonly<Record<string, EnemyDef>> = {
  greatsword_double: { id: 'c1_iron_sentry_elite', name: 'Trial Sentry', maxHp: 120, armor: 6, pattern: [i1('Bash', 7), i1('Cleave', 11, { interruptible: true })] },
  twin_chain: { id: 'c1_ward_cultist_elite', name: 'Trial Cultist', maxHp: 130, armor: 0, pattern: [i1('Hex Bolt', 7), i1('Ash Lash', 9)] },
  hammer_release: { id: 'practice_dummy', name: 'Iron Dummy', maxHp: 150, armor: 0, pattern: [i1('Wobble', 0), i1('Straw Swing', 8)] },
  bell_toll: {
    id: 'c1_iron_sentry_elite', name: 'Bell Warden', maxHp: 160, armor: 4, pattern: [i1('Bash', 8)],
    boss: {
      thresholds: [0.5],
      phases: [
        { name: 'First Peal', notice: 'Break the Warden\'s armor.', pattern: [i1('Bash', 8), i1('Cleave', 12, { interruptible: true })] },
        { name: 'Second Peal', notice: 'The Warden re-armors. Break it again!', restoreArmor: true, pattern: [i1('Cleave', 12, { interruptible: true }), i1('Bash', 9)] },
      ],
    },
  },
  spear_cross: { id: 'c2_thornling_elite', name: 'Trial Bramble', maxHp: 140, armor: 0, pattern: [i2('Bramble Jab', 8), i2('Seed Spit', 9)] },
  bow_open: { id: 'c2_briar_peddler_elite', name: 'Trial Peddler', maxHp: 130, armor: 0, pattern: [i2('Cart Shove', 10), i2('Thorn Toss', 12)] },
  dawn_perfect: { id: 'practice_dummy', name: 'Sun Dummy', maxHp: 140, armor: 0, pattern: [i1('Straw Swing', 6), i1('Wobble', 0)] },
};

const all: EnemyDef[] = [C1_NOVICE_CULTIST, C1_ASH_INITIATE, C1_ASH_ACOLYTE, C1_SENTRY_RECRUIT, C1_BELL_WARDEN, C11_FROST_ACOLYTE, C11_FORGE_SENTINEL, PRACTICE_DUMMY];
for (const r of ROSTER) all.push(r.regulars[0], r.regulars[1], r.boss, elite(r.regulars[0]), elite(r.regulars[1]));
export const ENEMIES: Readonly<Record<string, EnemyDef>> = Object.fromEntries(all.map((e) => [e.id, e]));
