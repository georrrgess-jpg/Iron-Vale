/**
 * IRONVALE: the story. Short voiced scenes, each played once: the opening, the start of every chapter, the moment before
 * and after each boss (a hero may join there). Pure data and rules, no DOM: the player is `src/ui/dialogue.ts`.
 *
 * The plot in one breath: Garrick held the gate and opened it when the king told him to. The crown broke, its ten pieces
 * each found someone to ruin, and he walks after them to ask why. Every word is recorded: `docs/VOICE_SCRIPT.json` holds
 * the same lines with their directions (tests/story.test.ts keeps the two in step).
 */
import type { HeroId, SaveState } from '../types';
import { CHAPTERS, isMissionCleared, isMissionUnlocked } from './campaign';

/** A speaker is a hero id or an enemy id (both have painted art). */
export type SpeakerId = string;
export interface StoryLine { id: string; speaker: SpeakerId; text: string }
export type SceneKind = 'open' | 'start' | 'boss' | 'end';
export interface StoryScene {
  id: string;
  kind: SceneKind;
  chapter: number;
  /** title in the Journal's story list */
  title: string;
  lines: readonly StoryLine[];
  /** hero who joins at the end of the scene */
  joins?: HeroId;
}

type Row = readonly [id: string, speaker: SpeakerId, text: string];
const SCRIPT: Readonly<Record<string, readonly Row[]>> = {
  open: [
    ['story_open_1', 'garrick', 'Ten years I held the gate of Ironvale. One night the king told me to open it.'],
    ['story_open_2', 'garrick', 'I did. His crown broke before morning, and so did everything else.'],
    ['story_open_3', 'garrick', 'Ten pieces, ten lands. Each piece found someone worse to wear it.'],
    ['story_open_4', 'c1_ward_cultist', 'Gate\'s shut, old man. The Bell Tyrant says who walks here.'],
    ['story_open_5', 'garrick', 'I was the gate. Move.'],
  ],
  c1_boss: [
    ['story_c1_boss_1', 'garrick', 'That used to be Odo. He rang the noon bell, and he was always late.'],
    ['boss_c1_intro', 'c1_bell_tyrant', 'The hour is whatever I say it is. It is late for you.'],
  ],
  c1_end: [
    ['boss_c1_defeat', 'c1_bell_tyrant', 'Quiet. Oh, that is nice. I had forgotten quiet.'],
    ['story_c1_end_1', 'bast', 'I was asleep under that tower. A whole year. You owe me a nap.'],
    ['story_c1_end_2', 'garrick', 'Walk with me instead. The next piece is in the market.'],
    ['story_c1_end_3', 'bast', 'Walk. Good. I was worried you would say run.'],
  ],
  c2_start: [
    ['story_c2_start_1', 'bast', 'Best cabbages in the realm, once. Now the cabbages bite.'],
    ['story_c2_start_2', 'garrick', 'The marked ones bite first. Clear them before they bloom.'],
  ],
  c2_boss: [
    ['story_c2_boss_1', 'kite', 'I have duelled her twice. I lost politely. You look less polite.'],
    ['boss_c2_intro', 'c2_duchess_of_briars', 'Don\'t step on the roses, dear. They were customers.'],
  ],
  c2_end: [
    ['boss_c2_defeat', 'c2_duchess_of_briars', 'Somebody water them. Please. They were only hungry.'],
    ['story_c2_end_1', 'kite', 'Kite. Duellist. I am joining you, mostly for the story.'],
    ['story_c2_end_2', 'bast', 'He talks fast. I will have a reply for him by winter.'],
  ],
  c3_start: [
    ['story_c3_start_1', 'kite', 'Saltgrave. It smells like a fish that gave up.'],
    ['story_c3_start_2', 'garrick', 'Slow waves, fast waves. Watch the swing, not the water.'],
  ],
  c3_boss: [
    ['story_c3_boss_1', 'sable', 'Knight. That thing sank my ship. I was standing on it.'],
    ['boss_c3_intro', 'c3_anchorjaw', 'Every ship that leaves owes me. Every ship that stays owes me more.'],
  ],
  c3_end: [
    ['boss_c3_defeat', 'c3_anchorjaw', 'Cut the chain. Let me go down light.'],
    ['story_c3_end_1', 'sable', 'Sable. I guard the Frostforge, where that crown was made.'],
    ['story_c3_end_2', 'garrick', 'Can it be unmade?'],
    ['story_c3_end_3', 'sable', 'Bring me every piece, and we will find out.'],
  ],
  c4_start: [
    ['story_c4_start_1', 'kite', 'The lights are going out, one at a time. Something is eating them.'],
    ['story_c4_start_2', 'bast', 'It marks two tiles and sits on them. Plan around its manners.'],
  ],
  c4_boss: [
    ['story_c4_boss_1', 'vela', 'Shh. It ate four hundred lamps. I counted. Get my best one back.'],
    ['boss_c4_intro', 'c4_lantern_eater', 'Little light in a tin suit. Crunchy.'],
  ],
  c4_end: [
    ['boss_c4_defeat', 'c4_lantern_eater', 'Oh. It was warm, once. I remember warm.'],
    ['story_c4_end_1', 'vela', 'Three hundred and ninety-nine. Good enough. I\'m Vela. I\'m coming.'],
  ],
  c5_start: [
    ['story_c5_start_1', 'sable', 'My people taught them to make steel. They did not know when to stop.'],
    ['story_c5_start_2', 'garrick', 'His shield drops every other turn. Save the big one.'],
  ],
  c5_boss: [
    ['story_c5_boss_1', 'bast', 'He has not slept since the crown broke. I find that upsetting.'],
    ['boss_c5_intro', 'c5_furnace_king', 'I have made nine thousand swords. Not one was good enough.'],
  ],
  c5_end: [
    ['boss_c5_defeat', 'c5_furnace_king', 'That sword of yours. It\'s good. Who made it?'],
    ['story_c5_end_1', 'garrick', 'You did, old friend. You did.'],
  ],
  c6_start: [
    ['story_c6_start_1', 'vela', 'It\'s all mirrors up here. I have seen eleven of me. Two waved.'],
    ['story_c6_start_2', 'kite', 'They strike twice, so guard twice. It is only polite.'],
  ],
  c6_boss: [
    ['story_c6_boss_1', 'brann', 'Halt! I guard this pass. Badly, since he came. Go on, then.'],
    ['boss_c6_intro', 'c6_mirror_knight', 'I have your stance, your sword and your doubts. Shall we?'],
  ],
  c6_end: [
    ['boss_c6_defeat', 'c6_mirror_knight', 'So that is what it looks like when you win.'],
    ['story_c6_end_1', 'brann', 'Brann. My shield is chipped and so are my manners. I stay put.'],
    ['story_c6_end_2', 'garrick', 'It wore my face. It knew who opened the gate.'],
  ],
  c7_start: [
    ['story_c7_start_1', 'brann', 'The royal zoo. Nobody ever told the beasts that the king had left.'],
    ['story_c7_start_2', 'sable', 'Something in there has a bite that lingers. Save a trick for it.'],
  ],
  c7_boss: [
    ['story_c7_boss_1', 'bast', 'Somebody put a crown on a hungry animal. That is the whole story.'],
    ['boss_c7_intro', 'c7_crownmaw', 'Cage open. King gone. Mine now.'],
  ],
  c7_end: [
    ['boss_c7_defeat', 'c7_crownmaw', 'Door is open? I go home now?'],
    ['story_c7_end_1', 'garrick', 'Go on. Nobody is locking it this time.'],
    ['story_c7_end_2', 'vela', 'There is singing in the storm. It is off-key. I don\'t like it.'],
  ],
  c8_start: [
    ['story_c8_start_1', 'kite', 'Forty singers, one piece of crown, and they share. How lovely.'],
    ['story_c8_start_2', 'brann', 'They sing slow, then fast. Brace on the beat.'],
  ],
  c8_boss: [
    ['story_c8_boss_1', 'nyx', 'They exiled me for leaving this choir. I stand by it.'],
    ['boss_c8_intro', 'c8_thunder_choir', 'We are all singing. Why are you not singing?'],
  ],
  c8_end: [
    ['boss_c8_defeat', 'c8_thunder_choir', 'Rest. Four bars. Forty bars. Rest.'],
    ['story_c8_end_1', 'nyx', 'Nyx. Exiled twice now, if you count tonight. Where next?'],
  ],
  c9_start: [
    ['story_c9_start_1', 'nyx', 'Everyone here wears a mask. Nobody has taken one off in a year.'],
    ['story_c9_start_2', 'kite', 'She calls the dance. Rows, or columns. Follow her lead, then don\'t.'],
  ],
  c9_boss: [
    ['story_c9_boss_1', 'garrick', 'My queen. I came for the piece of crown. And to say sorry.'],
    ['boss_c9_intro', 'c9_queen_of_knives', 'Garrick. You open my gate, then you come in by the window?'],
  ],
  c9_end: [
    ['boss_c9_defeat', 'c9_queen_of_knives', 'He told you to open it. You never asked him why. Go and ask.'],
    ['story_c9_end_1', 'sable', 'That makes nine. The last piece is still on his head.'],
    ['story_c9_end_2', 'garrick', 'Then I will ask him politely. Once.'],
  ],
  c10_start: [
    ['story_c10_start_1', 'garrick', 'Home. I know every stone of this road. They used to be in order.'],
  ],
  c10_boss: [
    ['story_c10_boss_1', 'garrick', 'Your Majesty. It\'s the gatekeeper. Why did you have me open it?'],
    ['boss_c10_intro', 'c10_dread_regent', 'Something was knocking, Garrick. It had my father\'s voice.'],
  ],
  c10_end: [
    ['boss_c10_defeat', 'c10_dread_regent', 'Close the gate, old friend. The cold is still coming in.'],
    ['story_c10_end_1', 'sable', 'The crown came from my forge. Something there wants it back.'],
    ['story_c10_end_2', 'garrick', 'Good. I am done carrying it.'],
  ],
  c11_start: [
    ['story_c11_start_1', 'sable', 'My home. Mind the ice, mind the fire, and mind the one who wears both.'],
    ['story_c11_start_2', 'brann', 'Ten bad rulers, and this is where they keep the recipe?'],
  ],
  c11_boss: [
    ['story_c11_boss_1', 'sable', 'The first king. We froze him so that he would stop. He did not stop.'],
    ['boss_c11_intro', 'c11_rimeforged_king', 'Ten pieces, carried to my door. You have served me well, gatekeeper.'],
  ],
  c11_end: [
    ['boss_c11_defeat', 'c11_rimeforged_king', 'Then who will rule them now? Who will...'],
    ['story_c11_end_1', 'sable', 'It is melting. All ten pieces. What should I make of it?'],
    ['story_c11_end_2', 'garrick', 'A hinge. The gate sticks.'],
    ['story_c11_end_3', 'bast', 'And then a nap.'],
  ],};

/** Lines a boss says mid-fight when its phase breaks (the fight speaks them; kept here so the whole script is in one place). */
export const PHASE_LINES: Readonly<Record<string, string>> = {
  'boss_c1_phase': 'You cracked my bell. Now everybody gets to hear it.',
  'boss_c2_phase': 'Cut one back and two come up. That is just gardening.',
  'boss_c3_phase': 'Tide\'s turning. Hope you can swim in that suit.',
  'boss_c4_phase': 'Still dark in here. Still hungry. Bring me the moon.',
  'boss_c5_phase': 'Hotter. It was never hot enough.',
  'boss_c6_phase': 'You flinched first. I only copied it.',
  'boss_c7_phase': 'Still hungry. Still king.',
  'boss_c8_phase': 'Faster! From the top! The sky knows the words!',
  'boss_c9_phase': 'Keep up. My last partner lost a hand.',
  'boss_c10_phase': 'There is no king in here. Only the crown, and it is cold.',
  'boss_c11_phase': 'Ice did not hold me. Iron did not hold me. You are only tired.',};

const HEROES_NAME: Readonly<Record<HeroId, { name: string; role: string }>> = {
  garrick: { name: 'Garrick', role: 'Gatekeeper' }, bast: { name: 'Bast', role: 'Sleeper' }, kite: { name: 'Kite', role: 'Duellist' },
  sable: { name: 'Sable', role: 'Forge warden' }, vela: { name: 'Vela', role: 'Lamp counter' }, brann: { name: 'Brann', role: 'Pass guard' }, nyx: { name: 'Nyx', role: 'Exile' },
};
export const isHeroSpeaker = (id: SpeakerId): id is HeroId => id in HEROES_NAME;
/** Name plate of a speaker: name and one short line on who they are. */
export function speakerPlate(id: SpeakerId): { name: string; role: string; foe: boolean } {
  if (isHeroSpeaker(id)) return { ...HEROES_NAME[id], foe: false };
  const c = CHAPTERS.find((x) => x.bossEnemyId === id);
  if (c) return { name: c.boss, role: c.region, foe: true };
  return { name: 'Gate cultist', role: 'Ashgate', foe: true };
}

function build(): StoryScene[] {
  const line = (r: Row): StoryLine => ({ id: r[0], speaker: r[1], text: r[2] });
  const out: StoryScene[] = [{ id: 'open', kind: 'open', chapter: 1, title: 'The gate', lines: SCRIPT.open.map(line) }];
  for (const c of CHAPTERS) {
    const add = (kind: 'start' | 'boss' | 'end', title: string, joins?: HeroId) => {
      const rows = SCRIPT[`c${c.id}_${kind}`];
      if (rows?.length) out.push({ id: `c${c.id}_${kind}`, kind, chapter: c.id, title, lines: rows.map(line), ...(joins ? { joins } : {}) });
    };
    add('start', `The road to ${c.region}`);
    add('boss', c.boss);
    const hero = c.heroUnlock;
    add('end', hero ? `${HEROES_NAME[hero].name} joins` : c.id === CHAPTERS.length ? 'The hinge' : `After ${c.boss}`, hero ?? undefined);
  }
  return out;
}
export const SCENES: readonly StoryScene[] = build();
const byId = new Map(SCENES.map((s) => [s.id, s]));
export const getScene = (id: string): StoryScene | undefined => byId.get(id);

// ---------------------------------------------------------------- when a scene plays

/** Save flag of a scene that has played (or that an older save has already lived past). */
export const sceneFlag = (id: string): string => `story:${id}`;
/** Save flag of a chapter whose "land freed" ceremony has played. */
export const landFlag = (chapter: number): string => `landclear:${chapter}`;
type Flags = Pick<SaveState, 'flags' | 'progress'>;
export const sceneSeen = (save: Flags, id: string): boolean => !!save.flags[sceneFlag(id)];

/** Scene to play before a mission's first fight (null: none, or already seen). A cleared mission never opens a scene. */
export function sceneBefore(save: Flags, missionId: string): StoryScene | null {
  const m = /^c(\d+)m(\d+)$/.exec(missionId);
  if (!m || isMissionCleared(save, missionId)) return null;
  const id = missionId === 'c1m1' ? 'open' : m[2] === '1' ? `c${m[1]}_start` : m[2] === '8' ? `c${m[1]}_boss` : '';
  const s = id ? byId.get(id) : undefined;
  return s && !sceneSeen(save, s.id) ? s : null;
}
/** Scene to play once a boss has fallen for the first time. */
export function sceneAfter(save: Flags, missionId: string): StoryScene | null {
  const m = /^c(\d+)m8$/.exec(missionId);
  const s = m ? byId.get(`c${m[1]}_end`) : undefined;
  return s && !sceneSeen(save, s.id) ? s : null;
}
/** Chapter whose "land freed" ceremony is due (its boss just fell), or 0. */
export function landDue(save: Flags): number {
  for (const c of CHAPTERS) if (isMissionCleared(save, `c${c.id}m8`) && !save.flags[landFlag(c.id)]) return c.id;
  return 0;
}

/**
 * First run of the story on an existing save: every scene whose moment has passed is filed as seen (it can be replayed
 * from the Journal), so a returning player is only ever shown what is new to them. Returns the flags to add, or null.
 */
export function storyCatchUp(save: Flags): Record<string, boolean> | null {
  if (save.flags['story:init']) return null;
  const add: Record<string, boolean> = { 'story:init': true };
  for (const c of CHAPTERS) {
    const started = [1, 2, 3, 4, 5, 6, 7, 8].some((i) => isMissionCleared(save, `c${c.id}m${i}`));
    const done = isMissionCleared(save, `c${c.id}m8`);
    if (started) add[sceneFlag(c.id === 1 ? 'open' : `c${c.id}_start`)] = true;
    if (done) { add[sceneFlag(`c${c.id}_boss`)] = true; add[sceneFlag(`c${c.id}_end`)] = true; add[landFlag(c.id)] = true; }
  }
  return add;
}
/** Scenes the Journal can replay, in story order. */
export const seenScenes = (save: Flags): StoryScene[] => SCENES.filter((s) => sceneSeen(save, s.id));
/** Is this scene's chapter reachable (so the Journal may name it as the next one)? */
export const sceneReachable = (save: Flags, s: StoryScene): boolean => isMissionUnlocked(save, `c${s.chapter}m1`);
