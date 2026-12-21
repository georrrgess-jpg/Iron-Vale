/**
 * Proving Grounds profile frames (src/core/league.ts pays them at the top tiers). Kept in a module with no imports so
 * core/xp.ts can list them beside the Warden frames without an import cycle.
 */
export const LEAGUE_FRAMES: Readonly<Record<string, string>> = {
  frame_league_sapphire: 'Sapphire Laurel',
  frame_league_ember: 'Ember Crown',
  frame_league_frost: 'Frost Champion',
};

/** League frames this save owns (save.league.frames, read defensively). */
export function leagueFrames(save: object): string[] {
  const f = (save as { league?: { frames?: unknown } }).league?.frames;
  return Array.isArray(f) ? f.filter((x): x is string => typeof x === 'string' && x in LEAGUE_FRAMES) : [];
}
