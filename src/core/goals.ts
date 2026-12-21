/**
 * IRONVALE — the goal director: "what do I do next, what do I get, how close am I" from REAL save state. Pure and deterministic.
 *
 * `nextGoals(save, nowMs)` returns a short ranked list (the UI shows the first 1 to 3):
 *   1. Almost there  (a Warden level, a Mastery rank or a contract one fight away, a missing star, a ready free chest / daily gift,
 *                     a Today bonus ready or 2/3 done)
 *   2. The next campaign step with what it pays (guaranteed weapon on a first clear, else the chest and its real chance)
 *   3. Collect       (unclaimed Warden levels, Mastery ranks, contracts, milestones, anywhere)
 * No timers are invented (the only clock is the real free-chest and daily-gift state), no guilt copy, and every number is read from the
 * save. Also here: the Today bonus claim, the claimable summary and `claimEverything` for the Rewards hub (claim-all).
 */
import type { HeroId, SaveState } from './types';
import { CHAPTERS, MISSIONS, getMission, isMissionCleared, frontierMission } from './content/campaign';
import { getWeapon, itemName } from './content/items';
import { homeMission, missionRewardPreview, currentChestChapter, chapterStars } from './progression';
import { levelStatus, claimAllLevelRewards, typicalMissionXp, awardXp, summaryOf, type XpRow, type XpSummary } from './level';
import { claimableCount, masteryStatus, heroMasteryStatus, claimWeaponReward, claimHeroReward, nextReward, rewardText, heroRewardForRank } from './mastery';
import { claimableContracts, claimContract, nextContract, rewardLabel as contractReward } from './contracts';
import { dailyStatus, claimDaily, freeChestStatus, claimFreeChest, pendingMilestones, claimMilestone } from './daily';
import { D3_REWARD_LABEL, dailyBoard, ensureDaily3, markDaily3Claimed, D3_BONUS, D3_GOAL_XP, type DailyBoard } from './daily3';
import { makeChest } from './chest';
import { PITY_LIMIT } from './balance';
import { activeRun, climbUnlocked, weeklyBest, CLIMB_NAME, FLOORS } from './run';
import { LEAGUE_NAME, LEAGUE_RANKED_PER_DAY, activeLeagueFight, leagueOf, leagueUnlockProgress, leagueUnlocked, rankOf, rankedLeft } from './league';
import { almostFeat, featText, tierReward, rewardLabel as featReward, tierName, TIER_LABEL, featClaimableCount, claimFeats } from './feats';

export type GoalKind = 'almost' | 'ready' | 'next' | 'collect';
export interface GoalCta {
  label: string;
  /** a screen route to open ('preview' | 'campaign' | 'level' | 'journal' | 'mastery' | 'armory') ... */
  route?: string;
  params?: Record<string, unknown>;
  /** ... or an in-place action the UI performs ('rewards' hub | 'today' sheet | 'daily' gift | 'free' chest) */
  action?: 'rewards' | 'today' | 'daily' | 'free';
}
export interface DirectorGoal {
  id: string;
  kind: GoalKind;
  title: string;
  detail: string;
  /** 0..1 */
  progress: number;
  /** icon key: 'tokens' | 'chest' | 'xp' | 'level' | 'rank' | 'star' | 'gift' | 'flame' | 'item:<itemId>' */
  reward: { icon: string; label: string };
  cta: GoalCta;
  /** higher = shown first (the list is already sorted by it) */
  urgency: number;
}

const clamp01 = (n: number): number => (Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0);
const plural = (n: number, w: string): string => `${n} ${w}${n === 1 ? '' : 's'}`;
const mins = (ms: number): number => Math.max(1, Math.ceil(ms / 60_000));

/** Tier bases: almost > next > collect; ties inside a tier break on progress. */
const U = { ready: 900, almost: 700, next: 500, collect: 300 } as const;

function levelGoal(save: SaveState): DirectorGoal | null {
  const st = levelStatus(save);
  if (st.maxed || !st.nextReward) return null;
  const per = typicalMissionXp(currentChestChapter(save), true);
  if (st.xpToNext > per) return null;
  const r = st.nextReward;
  const icon = r.kind === 'tokens' ? 'tokens' : r.kind === 'chest' || r.kind === 'epicChest' ? 'chest' : 'level';
  return {
    id: `lvl.${st.level + 1}`, kind: 'almost', title: `${st.xpToNext} XP to Level ${st.level + 1}`, detail: 'About one fight away',
    progress: st.progress, reward: { icon, label: r.label }, cta: missionCta(save, 'Fight for it'), urgency: U.almost + 40 + st.progress * 50,
  };
}

function masteryGoal(save: SaveState): DirectorGoal | null {
  const wid = save.loadout.weapon;
  const w = getWeapon(wid);
  const st = masteryStatus(save, wid);
  if (!w || st.maxed || st.next === null) return null;
  const left = st.next - st.xp;
  const nr = nextReward(st);
  if (left > 3 || !nr) return null;
  return {
    id: `mastery.${wid}.${st.rank + 1}`, kind: 'almost', title: `${w.name} rank ${st.rank + 1}: ${left} Mastery to go`, detail: 'One or two wins with it',
    progress: st.progress, reward: { icon: 'rank', label: rewardText(nr.reward) || `Rank ${st.rank + 1}` }, cta: missionCta(save, 'Win with it'), urgency: U.almost + 30 + st.progress * 50,
  };
}

function heroGoal(save: SaveState): DirectorGoal | null {
  const id = save.loadout.hero;
  const st = heroMasteryStatus(save, id);
  if (st.maxed || st.next === null || st.next - st.wins !== 1) return null;
  const rw = heroRewardForRank(st.rank + 1);
  return {
    id: `hero.${id}.${st.rank + 1}`, kind: 'almost', title: `1 win to hero rank ${st.rank + 1}`, detail: 'Win one fight with your equipped hero',
    progress: st.progress, reward: { icon: 'rank', label: rw ? rewardText(rw) || 'Hero rank reward' : 'Hero rank reward' }, cta: missionCta(save, 'Win a fight'), urgency: U.almost + 28 + st.progress * 50,
  };
}

function contractGoal(save: SaveState): DirectorGoal | null {
  const c = nextContract(save);
  if (!c || c.status !== 'active' || c.target < 2) return null;
  const n = Math.min(c.target, Math.max(c.progress, c.def.mode === 'single' ? c.runBest : 0));
  if (c.target - n > 1) return null;
  return {
    id: `contract.${c.def.id}`, kind: 'almost', title: c.def.title, detail: `${c.def.text} (${n}/${c.target})`,
    progress: n / c.target, reward: { icon: c.def.reward.kind === 'chest' ? 'chest' : c.def.reward.kind === 'tokens' ? 'tokens' : 'gift', label: contractReward(save, c.def.reward) },
    cta: missionCta(save, 'Fight on'), urgency: U.almost + 20 + (n / c.target) * 50,
  };
}

/** Feats: the feat closest to its next tier (75%+ of the step). Ranked under the fight-sized "almost" goals. */
function featGoal(save: SaveState): DirectorGoal | null {
  const v = almostFeat(save);
  if (!v || v.next === null) return null;
  const f = v.def, t = f.targets[v.next];
  const left = Math.max(1, t - v.value);
  const r = tierReward(f, v.next);
  return {
    id: `feat.${f.id}.${v.next + 1}`, kind: 'almost', title: `${f.name} ${TIER_LABEL[tierName(f.targets.length, v.next)]}: ${left} to go`, detail: featText(f, v.next),
    progress: v.progress, reward: { icon: r.chest ? 'chest' : r.tokens ? 'tokens' : 'xp', label: featReward(r) }, cta: { label: 'See feats', route: 'feats' }, urgency: U.almost - 20 + v.stepProgress * 20,
  };
}

/** A cleared mission of the current chapter that is one star short. */
function starGoal(save: SaveState): DirectorGoal | null {
  const front = getMission(frontierMission(save));
  const ch = front?.chapter ?? 1;
  let pick: { id: string; text: string; stars: number } | null = null;
  for (const m of MISSIONS) {
    if (m.chapter !== ch || !isMissionCleared(save, m.id)) continue;
    const flags = [0, 1, 2].map((k) => !!save.flags[`star:${m.id}:${k}`]);
    if (flags.filter(Boolean).length !== 2) continue;
    const missing = flags.findIndex((f) => !f);
    const text = missing === 1 ? `Finish with over ${Math.round(m.hpStarThreshold * 100)}% health` : missing === 2 ? m.skill.text : 'Win the mission';
    pick = { id: m.id, text, stars: 2 };
  }
  if (!pick) return null;
  const m = getMission(pick.id)!;
  return {
    id: `star.${pick.id}`, kind: 'almost', title: `Third star in ${m.name}`, detail: pick.text,
    progress: 2 / 3, reward: { icon: 'star', label: `${chapterStars(save, ch)}/24 chapter stars` }, cta: { label: 'Replay for the star', route: 'preview', params: { missionId: pick.id } }, urgency: U.almost + 10,
  };
}

function timeGoals(save: SaveState, nowMs: number): DirectorGoal[] {
  const out: DirectorGoal[] = [];
  const d = dailyStatus(save, nowMs);
  if (d.canClaim) {
    const r = d.rewards[d.day - 1];
    out.push({ id: `daily.${d.day}`, kind: 'ready', title: `Daily gift, day ${d.day} of 7`, detail: d.streak > 0 ? `${plural(d.streak, 'day')} streak, keep it going` : 'Start a streak', progress: (d.day - 1) / 7,
      reward: { icon: r?.kind === 'chest' ? 'chest' : r?.kind === 'tokens' ? 'tokens' : 'gift', label: r?.label ?? 'Daily reward' }, cta: { label: 'Claim', action: 'daily' }, urgency: U.ready + 20 });
  }
  const f = freeChestStatus(save, nowMs);
  if (!f.locked) {
    if (f.ready) out.push({ id: 'free.ready', kind: 'ready', title: 'Free chest is ready', detail: 'Ready every 8 hours', progress: 1, reward: { icon: 'chest', label: 'Victory Chest' }, cta: { label: 'Claim', action: 'free' }, urgency: U.ready + 30 });
    else if (f.msLeft <= 30 * 60_000) out.push({ id: 'free.soon', kind: 'almost', title: `Free chest in ${mins(f.msLeft)} min`, detail: 'A free Victory Chest every 8 hours', progress: f.progress, reward: { icon: 'chest', label: 'Victory Chest' }, cta: { label: 'See rewards', action: 'rewards' }, urgency: U.almost + 5 + f.progress * 20 });
  }
  return out;
}

function todayGoal(board: DailyBoard | null): DirectorGoal | null {
  if (!board || board.claimed) return null;
  const r = { icon: 'chest', label: D3_REWARD_LABEL };
  if (board.claimable) return { id: 'today.bonus', kind: 'ready', title: 'Today 3/3 done', detail: 'Claim the Today bonus', progress: 1, reward: r, cta: { label: 'Claim', action: 'today' }, urgency: U.ready + 40 };
  if (board.doneCount === 2) {
    const left = board.goals.find((g) => !g.done)!;
    return { id: 'today.last', kind: 'almost', title: 'Today 2/3: one goal left', detail: left.title, progress: left.progress / left.target * (1 / 3) + 2 / 3, reward: r, cta: { label: 'See Today', action: 'today' }, urgency: U.almost + 25 };
  }
  const left = board.goals.find((g) => !g.done);
  if (!left) return null;
  return { id: 'today.progress', kind: 'next', title: `Today ${board.doneCount}/3: ${left.title}`, detail: left.detail, progress: (board.doneCount + left.progress / left.target) / 3, reward: r, cta: { label: 'See Today', action: 'today' }, urgency: U.next - 10 };
}

/** The "next campaign step" goal: the mission Play opens, with the reward it pays. */
export function nextStepGoal(save: SaveState): DirectorGoal {
  const id = homeMission(save);
  const m = getMission(id)!;
  const rp = missionRewardPreview(save, id);
  const ch = CHAPTERS[m.chapter - 1];
  const cleared = isMissionCleared(save, id);
  const resuming = !!save.activeEncounter && !save.activeEncounter.practice && save.activeEncounter.missionId === id;
  const guaranteed = rp.kind !== 'chest';
  const reward = guaranteed ? { icon: `item:${rp.itemId}`, label: `${itemName(rp.itemId)} (guaranteed)` } : { icon: 'chest', label: 'Victory Chest' };
  const detail = guaranteed ? `First clear: guaranteed ${itemName(rp.itemId)}` : cleared ? `Replay in ${ch.region}. Chest after the win` : `${ch.region}. Victory Chest after the win`;
  const stars = save.progress[id]?.stars ?? 0;
  return {
    id: `mission.${id}`, kind: 'next', title: resuming ? `Resume: ${m.name}` : `Next mission: ${m.name}`, detail,
    progress: cleared ? stars / 3 : 0, reward, cta: { label: resuming ? 'Resume' : 'Play', route: 'preview', params: { missionId: id } }, urgency: U.next,
  };
}
/** The Belfry (src/core/run.ts): a run in progress ranks with the "almost there" goals; once unlocked, a week with no climb yet is a quiet next step. */
function belfryGoal(save: SaveState, nowMs: number): DirectorGoal | null {
  if (!climbUnlocked(save)) return null;
  const run = activeRun(save);
  if (run) {
    const floor = Math.min(FLOORS, run.floor + 1);
    const fight = run.stage === 'fight';
    return {
      id: `climb.run.${run.id}`, kind: 'next', title: `${CLIMB_NAME}: floor ${floor} of ${FLOORS}`, detail: fight ? 'A fight is in progress' : 'Your climb is waiting',
      progress: clamp01(run.floor / FLOORS), reward: { icon: 'xp', label: 'Run rewards' }, cta: { label: fight ? 'Resume' : 'Climb', route: 'climbrun' }, urgency: U.almost + 5,
    };
  }
  if (weeklyBest(save, nowMs).runs > 0) return null;
  return {
    id: 'climb.week', kind: 'next', title: `Climb the ${CLIMB_NAME}`, detail: `This week's tower: ${FLOORS} floors`,
    progress: 0, reward: { icon: 'xp', label: 'XP and tokens' }, cta: { label: 'Open', route: 'climb' }, urgency: U.next - 20,
  };
}
/** The Proving Grounds (src/core/league.ts): an open bout or unclaimed season rewards rank high; ranked fights left today are a next step. */
function leagueGoal(save: SaveState, nowMs: number): DirectorGoal | null {
  if (!leagueUnlocked(save)) {
    // locked teaser (after the first win): the long-term hook is visible from the start
    const u = leagueUnlockProgress(save);
    if (u.done < 1) return null;
    return { id: 'league.locked', kind: 'next', title: `${LEAGUE_NAME}: beat ${u.label}`, detail: 'Ranked duels, weekly seasons, Aurora Vaults', progress: clamp01(u.done / u.total), reward: { icon: 'chest', label: 'Aurora Vaults' }, cta: { label: 'Preview', route: 'league' }, urgency: U.next - 8 };
  }
  const l = leagueOf(save);
  const r = rankOf(l.glory ?? 0);
  if (activeLeagueFight(save)) {
    return { id: 'league.bout', kind: 'next', title: `${LEAGUE_NAME}: bout in progress`, detail: r.name, progress: clamp01(r.progress), reward: { icon: 'xp', label: 'Glory and XP' }, cta: { label: 'Resume', route: 'league' }, urgency: U.almost + 4 };
  }
  if (l.results && !l.results.claimed) {
    return { id: `league.season.${l.results.key}`, kind: 'collect', title: `Season over: #${l.results.place}`, detail: 'Placement rewards wait', progress: 1, reward: { icon: 'chest', label: 'Season rewards' }, cta: { label: 'Claim', route: 'league' }, urgency: U.collect + 28 };
  }
  const left = rankedLeft(save, nowMs);
  if (left <= 0) return null;
  return {
    id: 'league.ranked', kind: 'next', title: `Ranked: ${left} of ${LEAGUE_RANKED_PER_DAY} bouts left`, detail: r.next ? `${r.name}, ${r.next - (l.glory ?? 0)} Glory to ${rankOf(r.next).name}` : r.name,
    progress: clamp01(r.progress), reward: { icon: 'xp', label: 'Bonus Glory' }, cta: { label: 'Fight', route: 'league' }, urgency: U.next - 15,
  };
}
const missionCta = (save: SaveState, label: string): GoalCta => ({ label, route: 'preview', params: { missionId: homeMission(save) } });

function collectGoals(save: SaveState, nowMs: number): DirectorGoal[] {
  const out: DirectorGoal[] = [];
  const lv = levelStatus(save).claimable.length;
  if (lv) out.push({ id: 'claim.level', kind: 'collect', title: `${plural(lv, 'Warden reward')} to claim`, detail: 'Every level pays something', progress: 1, reward: { icon: 'level', label: 'Level rewards' }, cta: { label: 'Claim', route: 'level' }, urgency: U.collect + 30 });
  const ms = claimableCount(save);
  if (ms) out.push({ id: 'claim.mastery', kind: 'collect', title: `${plural(ms, 'Mastery reward')} ready`, detail: 'Weapon and hero ranks', progress: 1, reward: { icon: 'rank', label: 'Mastery rewards' }, cta: { label: 'Claim', action: 'rewards' }, urgency: U.collect + 20 });
  const cs = claimableContracts(save);
  if (cs.length) out.push({ id: 'claim.contract', kind: 'collect', title: cs.length === 1 ? `Contract done: ${cs[0].def.title}` : `${cs.length} contracts done`, detail: 'Claim your pay', progress: 1,
    reward: { icon: cs[0].def.reward.kind === 'chest' ? 'chest' : 'tokens', label: cs.length === 1 ? contractReward(save, cs[0].def.reward) : 'Contract rewards' }, cta: { label: 'Claim', route: 'journal', params: { tab: 'contracts' } }, urgency: U.collect + 25 });
  const pm = pendingMilestones(save);
  if (pm.length) out.push({ id: 'claim.milestone', kind: 'collect', title: `${plural(pm.length, 'milestone')} reached`, detail: pm[0].label, progress: 1, reward: { icon: 'tokens', label: pm[0].reward.label }, cta: { label: 'Claim', action: 'rewards' }, urgency: U.collect + 10 });
  const fc = featClaimableCount(save);
  if (fc) out.push({ id: 'claim.feats', kind: 'collect', title: `${plural(fc, 'feat reward')} to claim`, detail: 'Badges, XP and tokens', progress: 1, reward: { icon: 'xp', label: 'Feat rewards' }, cta: { label: 'Claim', route: 'feats' }, urgency: U.collect + 15 });
  void nowMs;
  return out;
}

/** The ranked goal list (all of them; show the first 1 to 3). Never empty on a playable save: the next mission is always there. */
export function nextGoals(save: SaveState, nowMs: number): DirectorGoal[] {
  const list: DirectorGoal[] = [];
  const add = (g: DirectorGoal | null) => { if (g) list.push(g); };
  try { add(todayGoal(dailyBoard(save, nowMs))); } catch { /* optional */ }
  for (const g of timeGoals(save, nowMs)) add(g);
  for (const f of [levelGoal, masteryGoal, heroGoal, contractGoal, starGoal, featGoal]) { try { add(f(save)); } catch { /* one goal never blocks the rest */ } }
  try { add(belfryGoal(save, nowMs)); } catch { /* optional */ }
  try { add(leagueGoal(save, nowMs)); } catch { /* optional */ }
  list.push(nextStepGoal(save));
  try { for (const g of collectGoals(save, nowMs)) add(g); } catch { /* optional */ }
  return list.sort((a, b) => b.urgency - a.urgency || (a.id < b.id ? -1 : 1));
}

/** One goal for a result screen: the best thing to do right after a fight (never a claim that the screen itself is showing). */
export function bestNextGoal(save: SaveState, nowMs: number, exclude: (g: DirectorGoal) => boolean = () => false): DirectorGoal {
  const l = nextGoals(save, nowMs).filter((g) => !exclude(g));
  return l[0] ?? nextStepGoal(save);
}

// ---------------------------------------------------------------- Today bonus

export interface TodayClaim { save: SaveState; ok: boolean; tokens: number; chestId: string | null; xp?: XpSummary }
/** Pay the Today bonus once: a Victory Chest and XP (per goal plus the 3/3 share). Idempotent per day. */
export function claimDailyBonus(save: SaveState, nowMs: number): TodayClaim {
  const none: TodayClaim = { save, ok: false, tokens: 0, chestId: null };
  let s = ensureDaily3(save, nowMs);
  const b = dailyBoard(s, nowMs);
  if (!b || !b.claimable) return none;
  const chestId = `chest_goals_${b.day}`;
  s = markDaily3Claimed(s, nowMs);
    if (D3_BONUS.chest && !s.chests.some((c) => c.id === chestId)) s = { ...s, chests: [...s.chests, makeChest(s, chestId, Math.max(1, currentChestChapter(s)), 'today')] };
  const rows: XpRow[] = [{ key: 'today_goals', label: 'Today goals', amount: D3_GOAL_XP * 3 }, { key: 'today_all', label: 'Today 3/3', amount: D3_BONUS.xp }];
  const xa = awardXp(s, rows);
  return { save: xa.save, ok: true, tokens: 0, chestId, xp: summaryOf(xa) };
}

// ---------------------------------------------------------------- Rewards summary + claim all

export interface ClaimItem { id: string; icon: string; title: string; detail: string }
/** Everything claimable right now, in the order claimEverything pays it. */
export function claimables(save: SaveState, nowMs: number): ClaimItem[] {
  const out: ClaimItem[] = [];
  const d = dailyStatus(save, nowMs);
  if (d.canClaim) out.push({ id: 'daily', icon: 'gift', title: `Daily gift, day ${d.day}`, detail: d.rewards[d.day - 1]?.label ?? '' });
  const f = freeChestStatus(save, nowMs);
  if (!f.locked && f.ready) out.push({ id: 'free', icon: 'chest', title: 'Free chest', detail: 'Victory Chest' });
  const b = dailyBoard(save, nowMs);
  if (b?.claimable) out.push({ id: 'today', icon: 'chest', title: 'Today 3/3 bonus', detail: 'Victory Chest and XP' });
  for (const c of claimableContracts(save)) out.push({ id: `contract:${c.def.id}`, icon: 'tokens', title: c.def.title, detail: contractReward(save, c.def.reward) });
  for (const w of save.ownedWeapons) { const st = masteryStatus(save, w); if (st.claimable.length) out.push({ id: `weapon:${w}`, icon: 'rank', title: `${getWeapon(w)?.name ?? w} Mastery`, detail: plural(st.claimable.length, 'rank reward') }); }
  for (const h of save.unlockedHeroes) { const st = heroMasteryStatus(save, h); if (st.claimable.length) out.push({ id: `hero:${h}`, icon: 'rank', title: 'Hero Mastery', detail: plural(st.claimable.length, 'rank reward') }); }
  for (const m of pendingMilestones(save)) out.push({ id: `ms:${m.id}`, icon: 'tokens', title: m.label, detail: m.reward.label });
  const fc = featClaimableCount(save);
  if (fc) out.push({ id: 'feats', icon: 'xp', title: plural(fc, 'feat reward'), detail: 'Badges, XP and tokens' });
  const lv = levelStatus(save).claimable.length;
  if (lv) out.push({ id: 'levels', icon: 'level', title: `${plural(lv, 'Warden level reward')}`, detail: 'Tokens, chests, frames and perks' });
  return out;
}

export interface ClaimAllResult { save: SaveState; claimed: ClaimItem[]; tokens: number; chests: number; xp: number; levelsGained: number[] }
/** Claim every item of `claimables` in one go (level rewards last, so XP from the other claims is counted). Free chest included. */
export function claimEverything(save: SaveState, nowMs: number): ClaimAllResult {
  let s = save;
  const claimed: ClaimItem[] = [];
  const tok0 = save.tokens, ch0 = save.chests.length;
  let xp = 0;
  const levelsGained: number[] = [];
  const addXp = (x?: XpSummary) => { if (x) { xp += x.total; levelsGained.push(...x.levelsGained); } };
  const items = claimables(save, nowMs);
  const chapter = Math.max(1, currentChestChapter(save));
  for (const it of items) {
    if (it.id === 'daily') { const r = claimDaily(s, nowMs); if (r.claimed) { s = r.save; addXp(r.xp); claimed.push(it); } }
    else if (it.id === 'free') { const r = claimFreeChest(s, nowMs); if (r.chestId) { s = r.save; claimed.push(it); } }
    else if (it.id === 'today') { const r = claimDailyBonus(s, nowMs); if (r.ok) { s = r.save; addXp(r.xp); claimed.push(it); } }
    else if (it.id.startsWith('contract:')) { const r = claimContract(s, it.id.slice(9)); if (r.ok) { s = r.save; addXp(r.xp); claimed.push(it); } }
    else if (it.id.startsWith('weapon:')) { const r = claimWeaponReward(s, it.id.slice(7), chapter); if (r.ok) { s = r.save; addXp(r.xp); claimed.push(it); } }
    else if (it.id.startsWith('hero:')) { const r = claimHeroReward(s, it.id.slice(5) as HeroId, chapter); if (r.ok) { s = r.save; addXp(r.xp); claimed.push(it); } }
    else if (it.id.startsWith('ms:')) { const r = claimMilestone(s, it.id.slice(3)); if (r.ok) { s = r.save; addXp(r.xp); claimed.push(it); } }
    else if (it.id === 'feats') { const r = claimFeats(s); if (r.ok) { s = r.save; addXp(r.xp); claimed.push(it); } }
  }
  const lv = claimAllLevelRewards(s);
  if (lv.rewards.length) { s = lv.save; claimed.push(...items.filter((i) => i.id === 'levels')); }
  // Level rewards (frames, levels) and feat XP can complete each other's next step: settle both, a few rounds at most.
  for (let round = 0; round < 3; round++) {
    const f = claimFeats(s);
    if (f.ok) { s = f.save; addXp(f.xp); if (!claimed.some((c) => c.id === 'feats')) claimed.push({ id: 'feats', icon: 'xp', title: 'Feat rewards', detail: 'Badges, XP and tokens' }); }
    const l2 = claimAllLevelRewards(s);
    if (l2.rewards.length) { s = l2.save; if (!claimed.some((c) => c.id === 'levels')) claimed.push({ id: 'levels', icon: 'level', title: 'Warden level rewards', detail: '' }); }
    if (!f.ok && !l2.rewards.length) break;
  }
  return { save: s, claimed, tokens: s.tokens - tok0, chests: s.chests.length - ch0, xp, levelsGained };
}

// ---------------------------------------------------------------- chest clarity

/** Chests until the guaranteed Epic+ draw: 'Epic+ guaranteed within N chests' (N = 1 means the next opening). */
export function pityLine(save: SaveState): { left: number; text: string } {
  const left = Math.max(1, PITY_LIMIT - save.pity);
  return { left, text: left === 1 ? 'Next chest: Epic or better, guaranteed' : `Epic or better guaranteed within ${left} chests` };
}
