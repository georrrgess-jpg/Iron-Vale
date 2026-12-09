/**
 * IRONVALE — progress events, chapter contracts and mastery trials (shared contract; owned by the
 * progression workstream). The combat screen only *emits* events; all rules live here.
 *
 * Event ids must be unique per real occurrence (e.g. `${txId}:${encounterIndex}:${seq}`) so that
 * pause/reload/retry can never double count: an id already in `save.seenEvents` is ignored.
 * Practice never emits events.
 */
import type { SaveState, WeaponId, HeroId } from './types';

export type ProgressEventKind =
  | 'encounter_won'
  | 'mission_won'
  | 'boss_won'
  | 'strike'        // grade carried in `grade`
  | 'guard'         // one per defense pulse, grade carried in `grade`
  | 'armor_break'
  | 'multi_clear'   // lines carried in `value`
  | 'ability_used';

export interface ProgressEvent {
  /** globally unique, stable id for this occurrence */
  id: string;
  kind: ProgressEventKind;
  missionId: string;
  chapter: number;
  weapon: WeaponId;
  hero: HeroId;
  grade?: 'miss' | 'good' | 'perfect';
  value?: number;
}

/** Apply events (idempotent by id). Stub until the progression workstream lands. */
export function recordProgressEvents(save: SaveState, events: readonly ProgressEvent[]): SaveState {
  void events;
  return save;
}
