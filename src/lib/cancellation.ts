/**
 * Cancellation & instant alternatives.
 *
 * When someone cancels, the remaining player gets several options at once
 * (one tap each) instead of an empty slot:
 *   1. Reschedule with the same opponent (next mutual slots)
 *   2. Broadcast: invite the top N replacements — first to accept wins
 *   3. Cascade: ask the best replacement, then the next if no answer in X min
 *   4. Swap: pair with another player whose opponent also just cancelled
 *   5. Open court: keep the court and post it on the open-play board
 * See docs/ARCHITECTURE.md for the server-side design (atomic claims, push, SMS).
 */
import type { Match, ReplacementOffer } from './types';
import { availableAt, busyIntervals, nextMutualSlots, scorePair, type MatchData, type Proposal, type ScoreFactor } from './matching';
import { uid } from './time';

export interface ReplacementCandidate {
  playerId: string;
  score: number;
  factors: ScoreFactor[];
  fit: 'available' | 'standby';
}

export const MAX_RATING_GAP = 300; // ≈ 0.75 NTRP

export function reliabilityPenalty(hoursBefore: number): number {
  if (hoursBefore >= 48) return 0;
  if (hoursBefore >= 24) return 2;
  if (hoursBefore >= 3) return 5;
  return 10;
}

export function findReplacements(data: MatchData, match: Match, cancellerId: string, now = new Date(), limit = 8): ReplacementCandidate[] {
  const remainingId = match.playerA === cancellerId ? match.playerB : match.playerA;
  const remaining = data.players.find((p) => p.id === remainingId)!;
  const court = data.courts.find((c) => c.id === match.courtId)!;
  const start = new Date(match.start);
  const sMs = start.getTime();
  const eMs = sMs + match.durationMin * 60000;
  const out: ReplacementCandidate[] = [];
  for (const p of data.players) {
    if (p.id === remainingId || p.id === cancellerId) continue;
    if (Math.abs(p.rating - remaining.rating) > MAX_RATING_GAP) continue;
    const busy = busyIntervals(data.matches.filter((m) => m.id !== match.id), p.id);
    if (busy.some(([a, b]) => sMs < b && eMs > a)) continue;
    const slot = availableAt(data, p.id, start, match.durationMin);
    if (!slot && !p.standby) continue;
    const { score, factors } = scorePair(remaining, p, court, start, data, now);
    const extra: ScoreFactor[] = [];
    if (slot) extra.push({ label: 'Said they are free then', points: 25 });
    else extra.push({ label: 'On standby list', points: 5 });
    if (data.divisions.some((d) => d.playerIds.includes(p.id) && d.id === match.divisionId)) extra.push({ label: 'Same division (counts for standings)', points: 15 });
    if (!p.courtPrefs.includes(court.id) && !(slot?.courtIds.includes(court.id))) extra.push({ label: 'Not their usual court', points: -10 });
    const all = [...factors, ...extra];
    out.push({ playerId: p.id, score: all.reduce((s, x) => s + x.points, 0), factors: all, fit: slot ? 'available' : 'standby' });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}

export function rescheduleOptions(data: MatchData, match: Match, now = new Date()): Proposal[] {
  const orig = new Date(match.start).getTime();
  const after = new Date(Math.max(now.getTime(), orig - 3 * 86400000));
  // A slot right next to the cancelled one rarely helps: keep options at least 4h away.
  return nextMutualSlots(data, match.playerA, match.playerB, after, 8, match.id)
    .filter((p) => Math.abs(p.start.getTime() - orig) >= 4 * 3600000)
    .slice(0, 3);
}

export interface SwapOption {
  otherMatchId: string;
  partnerId: string;
  start: Date;
  courtId: string;
}

/** Other matches cancelled around the same time whose remaining player is a good fit. */
export function orphanSwaps(data: MatchData, match: Match, cancellerId: string, now = new Date()): SwapOption[] {
  const remainingId = match.playerA === cancellerId ? match.playerB : match.playerA;
  const remaining = data.players.find((p) => p.id === remainingId)!;
  const t = new Date(match.start).getTime();
  return data.matches
    .filter((m) => m.id !== match.id && m.status === 'cancelled' && m.cancelledBy && Math.abs(new Date(m.start).getTime() - t) <= 3 * 3600000 &&
      new Date(m.start).getTime() > now.getTime() && !data.matches.some((x) => x.replacesMatchId === m.id && x.status !== 'cancelled'))
    .map((m) => ({ m, partnerId: m.playerA === m.cancelledBy ? m.playerB : m.playerA }))
    .filter(({ partnerId }) => {
      const p = data.players.find((x) => x.id === partnerId);
      return p && p.id !== remainingId && Math.abs(p.rating - remaining.rating) <= MAX_RATING_GAP;
    })
    .map(({ m, partnerId }) => ({ otherMatchId: m.id, partnerId, start: new Date(m.start), courtId: m.courtId }));
}

/** Cascade timeout shrinks as the match approaches so the chain can finish in time. */
export function cascadeTimeoutMinutes(hoursUntilMatch: number, candidates: number): number {
  const budget = Math.max(10, hoursUntilMatch * 60 * 0.5);
  return Math.round(Math.min(60, Math.max(5, budget / Math.max(1, candidates))));
}

export function createOffer(match: Match, mode: ReplacementOffer['mode'], candidates: string[], now = new Date()): ReplacementOffer {
  const hours = (new Date(match.start).getTime() - now.getTime()) / 3600000;
  const per = cascadeTimeoutMinutes(hours, candidates.length);
  const totalMin = mode === 'cascade' ? per * candidates.length : Math.min(hours * 60 - 60, 12 * 60);
  return {
    id: uid('offer'), originalMatchId: match.id, mode, candidates, cursor: 0, declined: [],
    createdAt: now.toISOString(), expiresAt: new Date(now.getTime() + Math.max(15, totalMin) * 60000).toISOString(), status: 'open',
  };
}

/** Candidates currently holding an invitation. */
export function invitedNow(offer: ReplacementOffer): string[] {
  if (offer.status !== 'open') return [];
  if (offer.mode === 'cascade') return offer.candidates.slice(offer.cursor, offer.cursor + 1);
  return offer.candidates.filter((c) => !offer.declined.includes(c));
}

/** Atomic claim: only the first acceptance fills the offer (server enforces with a transaction). */
export function acceptOffer(offer: ReplacementOffer, playerId: string): ReplacementOffer {
  if (offer.status !== 'open' || !invitedNow(offer).includes(playerId)) return offer;
  return { ...offer, status: 'filled', acceptedBy: playerId };
}

export function declineOffer(offer: ReplacementOffer, playerId: string): ReplacementOffer {
  if (offer.status !== 'open') return offer;
  const declined = [...offer.declined, playerId];
  if (offer.mode === 'cascade') {
    const cursor = offer.cursor + 1;
    return { ...offer, declined, cursor, status: cursor >= offer.candidates.length ? 'expired' : 'open' };
  }
  return { ...offer, declined, status: declined.length >= offer.candidates.length ? 'expired' : 'open' };
}
