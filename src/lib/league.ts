/** Prize money, division building and idea ranking. */
import type { Division, Idea, Payment, Player } from './types';
import type { StandingRow } from './rating';

// ---------- prize money ----------

export interface PoolSummary {
  collected: number;
  pending: number;
  sponsor: number;
  platformFee: number;
  pot: number;
  paidOut: number;
  payouts: { place: number; percent: number; amount: number; playerIds: string[] }[];
}

export const PLATFORM_FEE_PCT = 5;

export function poolSummary(division: Division, payments: Payment[], standings: StandingRow[]): PoolSummary {
  const ps = payments.filter((p) => p.divisionId === division.id);
  const collected = ps.filter((p) => p.kind === 'entry' && p.status === 'paid').reduce((s, p) => s + p.amount, 0);
  const pending = ps.filter((p) => p.kind === 'entry' && p.status === 'pending').reduce((s, p) => s + p.amount, 0);
  const sponsor = ps.filter((p) => p.kind === 'sponsor' && p.status === 'paid').reduce((s, p) => s + p.amount, 0);
  const paidOut = ps.filter((p) => p.kind === 'payout' && p.status === 'paid').reduce((s, p) => s + p.amount, 0);
  const platformFee = Math.round(collected * PLATFORM_FEE_PCT) / 100;
  const pot = Math.round((collected + sponsor - platformFee) * 100) / 100;
  return { collected, pending, sponsor, platformFee, pot, paidOut, payouts: splitPot(pot, division.prizeSplit, standings) };
}

/**
 * Split the pot by percentages. Players tied on points/sets/games share the
 * combined prize of the places they occupy.
 */
export function splitPot(pot: number, split: number[], standings: StandingRow[]) {
  const out: PoolSummary['payouts'] = [];
  const key = (r: StandingRow) => `${r.points}|${r.setsWon - r.setsLost}|${r.gamesWon - r.gamesLost}`;
  let place = 0;
  while (place < split.length && place < standings.length) {
    const k = key(standings[place]);
    let end = place;
    while (end + 1 < standings.length && key(standings[end + 1]) === k) end++;
    const pct = split.slice(place, end + 1).reduce((s, x) => s + x, 0);
    const ids = standings.slice(place, end + 1).map((r) => r.playerId);
    const each = Math.floor((pot * pct) / 100 / ids.length * 100) / 100;
    out.push({ place: place + 1, percent: pct, amount: each, playerIds: ids });
    place = end + 1;
  }
  return out;
}

// ---------- divisions ----------

/**
 * Auto-build divisions: sort by rating, cut into groups of `size`, keep the last
 * group from being tiny by merging it, and name them by level band.
 */
export function autoDivisions(players: Player[], size: number, format: Division['format'], season: string, region = 'All'): Division[] {
  const pool = players.filter((p) => region === 'All' || p.region === region).sort((a, b) => b.rating - a.rating);
  const groups: Player[][] = [];
  for (let i = 0; i < pool.length; i += size) groups.push(pool.slice(i, i + size));
  if (groups.length > 1 && groups[groups.length - 1].length < Math.ceil(size / 2)) {
    const last = groups.pop()!;
    groups[groups.length - 1].push(...last);
  }
  return groups.map((g, i) => {
    const lv = g.map((p) => p.level);
    const min = Math.min(...lv);
    const max = Math.max(...lv);
    return {
      id: `d_auto_${Date.now().toString(36)}_${i}`,
      name: `${min === max ? min.toFixed(1) : `${min.toFixed(1)}–${max.toFixed(1)}`} ${format === 'ladder' ? 'Ladder' : format === 'box' ? 'Box' : 'Division'} ${String.fromCharCode(65 + i)}`,
      minLevel: min, maxLevel: max, region, format, playerIds: g.map((p) => p.id),
      ladder: format === 'ladder' ? g.map((p) => p.id) : undefined,
      season, entryFee: 30, currency: 'USD', sponsorAmount: 0, prizeSplit: [50, 30, 20], matchesPerWeek: 1,
    };
  });
}

// ---------- ideas ----------

/** Team score 0..100 from RICE: reach × impact × confidence / effort. */
export function teamScore(i: Idea): number {
  const raw = (i.reach * i.impact * i.confidence) / Math.max(1, i.effort); // max 1000
  return Math.round(Math.min(100, (raw / 300) * 100));
}

/** Bayesian average so one 5-star vote doesn't beat twenty 4-star votes. */
export function userScore(i: Idea, prior = 3, weight = 3): { avg: number; count: number; score: number } {
  const vals = Object.values(i.ratings);
  const count = vals.length;
  const sum = vals.reduce((s, x) => s + x, 0);
  const avg = count ? sum / count : 0;
  const bayes = (sum + prior * weight) / (count + weight);
  return { avg, count, score: Math.round(((bayes - 1) / 4) * 100) };
}

/** Combined rank: user voice grows with participation (up to 60% weight). */
export function combinedScore(i: Idea): number {
  const u = userScore(i);
  const w = Math.min(0.6, 0.2 + u.count * 0.05);
  return Math.round(teamScore(i) * (1 - w) + u.score * w);
}
