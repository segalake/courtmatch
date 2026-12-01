// GENERATED from src/lib/matching.ts by scripts/sync-shared.mjs — do not edit.
/**
 * Matching engine: pairs players who share a time window and a court they like,
 * preferring similar levels, fresh opponents, good weather and reliable players.
 * Pure functions — the same code can run on the server (see docs/ARCHITECTURE.md).
 */
import type { AvailabilitySlot, Court, Division, Match, Player } from './types.ts';
import { slotDate } from './time.ts';
import { slotWeather, type WeatherRisk } from './weather.ts';

export interface MatchData {
  players: Player[];
  courts: Court[];
  divisions: Division[];
  availability: AvailabilitySlot[];
  matches: Match[];
}

export interface ScoreFactor {
  label: string;
  points: number;
}

export interface Proposal {
  playerA: string;
  playerB: string;
  divisionId: string;
  courtId: string;
  start: Date;
  durationMin: number;
  score: number;
  factors: ScoreFactor[];
  weather: WeatherRisk;
}

export const MATCH_MIN = 90;
const STEP = 30;

export function courtsFor(slot: AvailabilitySlot | undefined, player: Player): string[] {
  return slot && slot.courtIds.length ? slot.courtIds : player.courtPrefs;
}

/** Busy intervals (ms) from non-cancelled matches. */
export function busyIntervals(matches: Match[], playerId: string): [number, number][] {
  return matches
    .filter((m) => (m.playerA === playerId || m.playerB === playerId) && (m.status === 'confirmed' || m.status === 'proposed'))
    .map((m) => {
      const s = new Date(m.start).getTime();
      return [s - 30 * 60000, s + (m.durationMin + 30) * 60000] as [number, number];
    });
}

const overlapsAny = (s: number, e: number, iv: [number, number][]) => iv.some(([a, b]) => s < b && e > a);

export function matchesThisWeek(matches: Match[], playerId: string, weekStart: string): number {
  const ws = slotDate(weekStart, 0, 0).getTime();
  const we = ws + 7 * 86400000;
  return matches.filter((m) => (m.playerA === playerId || m.playerB === playerId) && m.status !== 'cancelled' &&
    new Date(m.start).getTime() >= ws && new Date(m.start).getTime() < we).length;
}

export function lastPlayed(matches: Match[], a: string, b: string): Date | undefined {
  const ds = matches.filter((m) => m.status === 'completed' && ((m.playerA === a && m.playerB === b) || (m.playerA === b && m.playerB === a))).map((m) => new Date(m.start).getTime());
  return ds.length ? new Date(Math.max(...ds)) : undefined;
}

/** Score a pairing at a given time/court; higher is better. Factors explain the score in the UI. */
export function scorePair(a: Player, b: Player, court: Court, start: Date, data: MatchData, now = new Date()): { score: number; factors: ScoreFactor[]; weather: WeatherRisk } {
  const f: ScoreFactor[] = [];
  const diff = Math.abs(a.rating - b.rating);
  f.push({ label: diff < 60 ? 'Very close level' : diff < 150 ? 'Similar level' : 'Level gap', points: Math.round(40 - diff / 5) });
  const prefA = a.courtPrefs.indexOf(court.id);
  const prefB = b.courtPrefs.indexOf(court.id);
  f.push({ label: 'Court preference', points: (prefA < 0 ? 0 : 10 - prefA * 3) + (prefB < 0 ? 0 : 10 - prefB * 3) });
  const lp = lastPlayed(data.matches, a.id, b.id);
  if (lp) {
    const weeks = (now.getTime() - lp.getTime()) / (7 * 86400000);
    f.push({ label: `Played ${Math.max(1, Math.round(weeks))} wk ago`, points: -Math.round(Math.max(0, 20 - weeks * 3)) });
  } else f.push({ label: 'New opponent', points: 8 });
  const w = slotWeather(court, start, MATCH_MIN);
  const wp = { good: 10, indoor: 8, unknown: 0, fair: -8, bad: -40 }[w.risk];
  f.push({ label: `Weather: ${w.risk}`, points: wp });
  const rel = (a.reliability + b.reliability) / 2;
  f.push({ label: 'Reliability', points: Math.round((rel - 80) / 4) });
  const hoursAhead = (start.getTime() - now.getTime()) / 3600000;
  if (hoursAhead < 12) f.push({ label: 'Very short notice', points: -15 });
  return { score: f.reduce((s, x) => s + x.points, 0), factors: f, weather: w.risk };
}

/** Earliest good start in the overlap of two slots on a shared court. */
function bestStartInOverlap(a: Player, b: Player, sa: AvailabilitySlot, sb: AvailabilitySlot, data: MatchData, now: Date) {
  const s = Math.max(sa.start, sb.start);
  const e = Math.min(sa.end, sb.end);
  if (e - s < MATCH_MIN) return undefined;
  const shared = courtsFor(sa, a).filter((c) => courtsFor(sb, b).includes(c));
  if (!shared.length) return undefined;
  const busyA = busyIntervals(data.matches, a.id);
  const busyB = busyIntervals(data.matches, b.id);
  let best: Omit<Proposal, 'divisionId'> | undefined;
  for (let t = s; t + MATCH_MIN <= e; t += STEP) {
    const start = slotDate(sa.weekStart, sa.day, t);
    const sMs = start.getTime();
    if (sMs < now.getTime() + 2 * 3600000) continue;
    const eMs = sMs + MATCH_MIN * 60000;
    if (overlapsAny(sMs, eMs, busyA) || overlapsAny(sMs, eMs, busyB)) continue;
    for (const cid of shared) {
      const court = data.courts.find((c) => c.id === cid);
      if (!court) continue;
      const r = scorePair(a, b, court, start, data, now);
      if (!best || r.score > best.score) best = { playerA: a.id, playerB: b.id, courtId: cid, start, durationMin: MATCH_MIN, ...r };
    }
  }
  return best;
}

/** All feasible pairings for a week inside one division (or all divisions). */
export function candidatePairs(data: MatchData, weekStart: string, divisionId?: string, now = new Date()): Proposal[] {
  const out: Proposal[] = [];
  const divisions = data.divisions.filter((d) => !divisionId || d.id === divisionId);
  for (const d of divisions) {
    const ps = d.playerIds.map((id) => data.players.find((p) => p.id === id)!).filter(Boolean);
    for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
      const a = ps[i];
      const b = ps[j];
      const sa = data.availability.filter((s) => s.playerId === a.id && s.weekStart === weekStart && s.status === 'confirmed');
      const sb = data.availability.filter((s) => s.playerId === b.id && s.weekStart === weekStart && s.status === 'confirmed');
      let best: Proposal | undefined;
      for (const x of sa) for (const y of sb) {
        if (x.day !== y.day) continue;
        const p = bestStartInOverlap(a, b, x, y, data, now);
        if (p && (!best || p.score > best.score)) best = { ...p, divisionId: d.id };
      }
      if (best) out.push(best);
    }
  }
  return out.sort((x, y) => y.score - x.score);
}

/**
 * Greedy weighted matching with per-player weekly caps. Greedy is within ~2x of optimal
 * and fast enough on-device; the server version can use a blossom algorithm.
 */
export function proposeWeek(data: MatchData, weekStart: string, divisionId?: string, now = new Date()): Proposal[] {
  const pairs = candidatePairs(data, weekStart, divisionId, now);
  const count = new Map<string, number>();
  const cap = (id: string) => {
    const p = data.players.find((x) => x.id === id)!;
    const d = data.divisions.find((x) => x.id === (divisionId ?? p.divisionIds[0]));
    return Math.min(p.maxMatchesPerWeek, d?.matchesPerWeek ?? 1);
  };
  const used = (id: string) => (count.get(id) ?? matchesThisWeek(data.matches, id, weekStart));
  const chosen: Proposal[] = [];
  const takenSlots: { id: string; s: number; e: number }[] = [];
  for (const p of pairs) {
    if (p.score < 0) continue;
    if (used(p.playerA) >= cap(p.playerA) || used(p.playerB) >= cap(p.playerB)) continue;
    const s = p.start.getTime();
    const e = s + p.durationMin * 60000;
    if (takenSlots.some((t) => (t.id === p.playerA || t.id === p.playerB) && s < t.e && e > t.s)) continue;
    chosen.push(p);
    count.set(p.playerA, used(p.playerA) + 1);
    count.set(p.playerB, used(p.playerB) + 1);
    takenSlots.push({ id: p.playerA, s, e }, { id: p.playerB, s, e });
  }
  return chosen;
}

/** Is the player free (by declared availability) for the whole interval? */
export function availableAt(data: MatchData, playerId: string, start: Date, durationMin: number): AvailabilitySlot | undefined {
  const sMin = start.getHours() * 60 + start.getMinutes();
  const day = (start.getDay() + 6) % 7;
  return data.availability.find((s) => {
    if (s.playerId !== playerId || s.day !== day || s.status === 'declined') return false;
    const ws = slotDate(s.weekStart, s.day, 0);
    return ws.toDateString() === new Date(start.getFullYear(), start.getMonth(), start.getDate()).toDateString() &&
      s.start <= sMin && s.end >= sMin + durationMin;
  });
}

/** Next N times two players are both available (used for rescheduling). */
export function nextMutualSlots(data: MatchData, a: string, b: string, after: Date, n = 3, excludeMatchId?: string): Proposal[] {
  const pa = data.players.find((p) => p.id === a)!;
  const pb = data.players.find((p) => p.id === b)!;
  const d = data.divisions.find((x) => x.playerIds.includes(a) && x.playerIds.includes(b));
  const others = { ...data, matches: data.matches.filter((m) => m.id !== excludeMatchId) };
  const out: Proposal[] = [];
  const sa = data.availability.filter((s) => s.playerId === a && s.status !== 'declined');
  const sb = data.availability.filter((s) => s.playerId === b && s.status !== 'declined');
  for (const x of sa) for (const y of sb) {
    if (x.weekStart !== y.weekStart || x.day !== y.day) continue;
    const p = bestStartInOverlap(pa, pb, x, y, others, after);
    if (p) out.push({ ...p, divisionId: d?.id ?? pa.divisionIds[0] ?? '' });
  }
  return out.sort((x, y) => x.start.getTime() - y.start.getTime()).slice(0, n);
}
