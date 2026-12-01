// GENERATED from src/lib/rating.ts by scripts/sync-shared.mjs — do not edit.
import type { Division, Match, Player, SetScore } from './types.ts';

/** NTRP 3.5 ≈ 1500. Every 0.5 NTRP ≈ 200 rating points. */
export const levelToRating = (level: number) => Math.round(1500 + (level - 3.5) * 400);
export const ratingToLevel = (rating: number) => Math.round((3.5 + (rating - 1500) / 400) * 4) / 4;

export function expected(ra: number, rb: number) {
  return 1 / (1 + 10 ** ((rb - ra) / 400));
}

/**
 * Elo with margin of victory: a 6-0 6-0 moves ratings more than a 7-6 in the third.
 * Returns new [ratingA, ratingB].
 */
export function eloUpdate(ra: number, rb: number, aWon: boolean, sets: SetScore[], k = 32): [number, number] {
  const ga = sets.reduce((s, x) => s + x.a, 0);
  const gb = sets.reduce((s, x) => s + x.b, 0);
  const share = ga + gb > 0 ? (aWon ? ga : gb) / (ga + gb) : 0.6; // winner's game share 0.5..1
  const mov = 0.75 + Math.min(0.5, Math.max(0, (share - 0.5) * 1.5));
  const ea = expected(ra, rb);
  const delta = k * mov * ((aWon ? 1 : 0) - ea);
  return [Math.round(ra + delta), Math.round(rb - delta)];
}

/** Recompute every player's rating & history from confirmed results, oldest first. */
export function recomputeRatings(players: Player[], matches: Match[]): Player[] {
  const next = players.map((p) => ({ ...p, rating: levelToRating(baseLevel(p)), ratingHistory: [] as Player['ratingHistory'] }));
  const byId = new Map(next.map((p) => [p.id, p]));
  const done = matches.filter(countsForRating).sort((a, b) => a.start.localeCompare(b.start));
  for (const m of done) {
    const a = byId.get(m.playerA);
    const b = byId.get(m.playerB);
    if (!a || !b || !m.score) continue;
    const [na, nb] = eloUpdate(a.rating, b.rating, m.score.winnerId === a.id, m.score.sets);
    a.rating = na;
    b.rating = nb;
    a.ratingHistory.push({ date: m.start, rating: na, matchId: m.id });
    b.ratingHistory.push({ date: m.start, rating: nb, matchId: m.id });
  }
  return next;
}

function baseLevel(p: Player) {
  return p.level;
}

export const countsForRating = (m: Match) => m.status === 'completed' && !!m.score && m.score.outcome !== 'walkover';

// ---------- score validation ----------

export function validateSet(s: SetScore, isDecider: boolean): string | null {
  const hi = Math.max(s.a, s.b);
  const lo = Math.min(s.a, s.b);
  if (s.a < 0 || s.b < 0) return 'Games cannot be negative';
  // match tie-break in lieu of a 3rd set: first to 10, win by 2
  if (isDecider && hi >= 10) {
    if (hi === 10 && lo <= 8) return null;
    if (hi > 10 && hi - lo === 2) return null;
    return 'Match tie-break must be won by 2 (e.g. 10-8, 12-10)';
  }
  if (hi === 6 && lo <= 4) return null;
  if (hi === 7 && (lo === 5 || lo === 6)) return null;
  return `${s.a}-${s.b} is not a valid set score`;
}

export function validateScore(sets: SetScore[], outcome: 'normal' | 'retired' | 'walkover'): { ok: boolean; error?: string; aSets: number; bSets: number } {
  if (outcome === 'walkover') return { ok: true, aSets: 0, bSets: 0 };
  if (!sets.length) return { ok: false, error: 'Enter at least one set', aSets: 0, bSets: 0 };
  let aSets = 0;
  let bSets = 0;
  for (let i = 0; i < sets.length; i++) {
    const s = sets[i];
    const err = validateSet(s, i === 2);
    if (err && outcome === 'normal') return { ok: false, error: `Set ${i + 1}: ${err}`, aSets, bSets };
    if (!err) {
      if (s.a > s.b) aSets++;
      else bSets++;
    }
    if ((aSets === 2 || bSets === 2) && i < sets.length - 1) return { ok: false, error: 'Match was already decided before the last set', aSets, bSets };
  }
  if (outcome === 'normal' && aSets !== 2 && bSets !== 2) return { ok: false, error: 'Best of 3: someone needs 2 sets (or mark as retired)', aSets, bSets };
  return { ok: true, aSets, bSets };
}

export function formatScore(sets: SetScore[], flip = false): string {
  return sets.map((s) => {
    const [x, y] = flip ? [s.b, s.a] : [s.a, s.b];
    return `${x}-${y}${s.tb !== undefined ? `(${s.tb})` : ''}`;
  }).join(' ');
}

// ---------- standings ----------

export interface StandingRow {
  playerId: string;
  played: number;
  won: number;
  lost: number;
  setsWon: number;
  setsLost: number;
  gamesWon: number;
  gamesLost: number;
  points: number;
  form: ('W' | 'L')[];
}

/** Points: win 3, loss in 3 sets 1, loss 0. Ties broken by set % then game %. */
export function divisionStandings(division: Division, matches: Match[]): StandingRow[] {
  const rows = new Map<string, StandingRow>();
  for (const id of division.playerIds) rows.set(id, { playerId: id, played: 0, won: 0, lost: 0, setsWon: 0, setsLost: 0, gamesWon: 0, gamesLost: 0, points: 0, form: [] });
  const ms = matches.filter((m) => m.divisionId === division.id && m.status === 'completed' && m.score).sort((a, b) => a.start.localeCompare(b.start));
  for (const m of ms) {
    const s = m.score!;
    for (const [pid, isA] of [[m.playerA, true], [m.playerB, false]] as const) {
      const r = rows.get(pid);
      if (!r) continue;
      const won = s.winnerId === pid;
      r.played++;
      if (won) { r.won++; r.points += 3; } else r.lost++;
      let sw = 0;
      let sl = 0;
      for (const set of s.sets) {
        const mine = isA ? set.a : set.b;
        const theirs = isA ? set.b : set.a;
        r.gamesWon += mine;
        r.gamesLost += theirs;
        if (mine > theirs) sw++; else sl++;
      }
      r.setsWon += sw;
      r.setsLost += sl;
      if (!won && sw > 0) r.points += 1;
      r.form = [...r.form, won ? 'W' : 'L'].slice(-5) as ('W' | 'L')[];
    }
  }
  const pct = (a: number, b: number) => (a + b ? a / (a + b) : 0);
  return [...rows.values()].sort((x, y) =>
    y.points - x.points || pct(y.setsWon, y.setsLost) - pct(x.setsWon, x.setsLost) || pct(y.gamesWon, y.gamesLost) - pct(x.gamesWon, x.gamesLost));
}

/** Ladder: a challenger who beats a higher-ranked player takes their spot; everyone between drops one. */
export function applyLadderResult(ladder: string[], winnerId: string, loserId: string): string[] {
  const wi = ladder.indexOf(winnerId);
  const li = ladder.indexOf(loserId);
  if (wi < 0 || li < 0 || wi < li) return ladder; // winner already above → no change
  const next = ladder.filter((id) => id !== winnerId);
  next.splice(li, 0, winnerId);
  return next;
}

/** Who may a ladder player challenge? Up to `reach` spots above. */
export function ladderChallengeable(ladder: string[], playerId: string, reach = 3): string[] {
  const i = ladder.indexOf(playerId);
  if (i <= 0) return [];
  return ladder.slice(Math.max(0, i - reach), i);
}

export type RankingScope = 'division' | 'ladder' | 'region' | 'section' | 'overall';

export function ratingRanking(players: Player[], filter: (p: Player) => boolean) {
  return players.filter(filter).sort((a, b) => b.rating - a.rating);
}
