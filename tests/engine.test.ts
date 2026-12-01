import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSeed, ME } from '../src/lib/seed';
import { candidatePairs, proposeWeek } from '../src/lib/matching';
import { acceptOffer, createOffer, declineOffer, findReplacements, invitedNow, orphanSwaps, rescheduleOptions } from '../src/lib/cancellation';
import { applyLadderResult, divisionStandings, eloUpdate, recomputeRatings, validateScore } from '../src/lib/rating';
import { autoDivisions, combinedScore, splitPot, teamScore, userScore } from '../src/lib/league';
import { addDays, slotDate, weekStartOf } from '../src/lib/time';
import { assessHours, primeCache, slotWeather } from '../src/lib/weather';
import type { Match } from '../src/lib/types';

// A fixed "now": Monday 08:00 of some week.
const NOW = slotDate(weekStartOf(new Date('2026-12-07T12:00:00')), 0, 8 * 60);

function data() {
  const s = buildSeed(NOW);
  return { ...s, players: recomputeRatings(s.players, s.matches) };
}

test('matching: proposals respect weekly caps and never double-book', () => {
  const d = data();
  const wk = addDays(weekStartOf(NOW), 7);
  const props = proposeWeek(d, wk, undefined, NOW);
  assert.ok(props.length > 0, 'expected some proposals');
  const count = new Map<string, number>();
  for (const p of props) for (const id of [p.playerA, p.playerB]) count.set(id, (count.get(id) ?? 0) + 1);
  for (const [id, n] of count) {
    const pl = d.players.find((x) => x.id === id)!;
    assert.ok(n <= pl.maxMatchesPerWeek, `${id} over cap`);
  }
  // shared court required
  for (const p of props) {
    const a = d.players.find((x) => x.id === p.playerA)!;
    const b = d.players.find((x) => x.id === p.playerB)!;
    assert.ok(a.courtPrefs.includes(p.courtId) && b.courtPrefs.includes(p.courtId));
  }
});

test('matching: only confirmed availability is used', () => {
  const d = data();
  const wk = addDays(weekStartOf(NOW), 7);
  // ME's next-week slots are "proposed" in the seed → ME should not be matched
  const pairs = candidatePairs(d, wk, 'd_open35', NOW).filter((p) => p.playerA === ME || p.playerB === ME);
  assert.equal(pairs.length, 0);
  d.availability = d.availability.map((a) => (a.playerId === ME ? { ...a, status: 'confirmed' } : a));
  const after = candidatePairs(d, wk, 'd_open35', NOW).filter((p) => p.playerA === ME || p.playerB === ME);
  assert.ok(after.length > 0);
});

test('matching: bad weather lowers the score of an outdoor slot', () => {
  const d = data();
  const wk = addDays(weekStartOf(NOW), 7);
  d.availability = d.availability.map((a) => ({ ...a, status: 'confirmed' }));
  const before = candidatePairs(d, wk, 'd_open35', NOW)[0];
  const start = before.start;
  const hour = (h: number) => {
    const x = new Date(start.getTime() + h * 3600000);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}T${p(x.getHours())}:00`;
  };
  primeCache(before.courtId, [0, 1].map((h) => ({ time: hour(h), precipProb: 90, precipMm: 3, tempC: 12, windKmh: 10, code: 63 })));
  const court = d.courts.find((c) => c.id === before.courtId)!;
  if (!court.indoor) assert.equal(slotWeather(court, start, 90).risk, 'bad');
  const after = candidatePairs(d, wk, 'd_open35', NOW).find((p) => p.playerA === before.playerA && p.playerB === before.playerB)!;
  assert.ok(after.score <= before.score);
});

test('weather assessment thresholds', () => {
  assert.equal(assessHours([{ time: 'x', precipProb: 10, precipMm: 0, tempC: 20, windKmh: 8, code: 1 }]).risk, 'good');
  assert.equal(assessHours([{ time: 'x', precipProb: 40, precipMm: 0, tempC: 20, windKmh: 8, code: 2 }]).risk, 'fair');
  assert.equal(assessHours([{ time: 'x', precipProb: 80, precipMm: 2, tempC: 20, windKmh: 8, code: 61 }]).risk, 'bad');
});

function upcoming(d: ReturnType<typeof data>): Match {
  const m = d.matches.find((x) => x.id === 'm_up1')!;
  return m;
}

test('cancellation: replacements are free, close in level, and exclude both players', () => {
  const d = data();
  const m = upcoming(d);
  const reps = findReplacements(d, m, ME, NOW);
  assert.ok(reps.length > 0);
  const remaining = d.players.find((p) => p.id === 'p_1')!;
  for (const r of reps) {
    assert.notEqual(r.playerId, ME);
    assert.notEqual(r.playerId, 'p_1');
    const p = d.players.find((x) => x.id === r.playerId)!;
    assert.ok(Math.abs(p.rating - remaining.rating) <= 300);
  }
  // sorted by score
  for (let i = 1; i < reps.length; i++) assert.ok(reps[i - 1].score >= reps[i].score);
});

test('cancellation: reschedule options are in the future and mutual', () => {
  const d = data();
  d.availability = d.availability.map((a) => ({ ...a, status: 'confirmed' }));
  const m = upcoming(d);
  const opts = rescheduleOptions(d, m, NOW);
  for (const o of opts) assert.ok(o.start.getTime() > NOW.getTime());
});

test('cancellation: orphan swap pairs two abandoned players at a similar time', () => {
  const d = data();
  const m = upcoming(d);
  const other: Match = { ...m, id: 'm_other', playerA: 'p_9', playerB: 'p_12', status: 'cancelled', cancelledBy: 'p_12' };
  d.matches.push(other);
  const swaps = orphanSwaps(d, m, ME, NOW);
  assert.equal(swaps.length, 1);
  assert.equal(swaps[0].partnerId, 'p_9');
});

test('offers: broadcast first-accept wins, cascade moves on decline', () => {
  const d = data();
  const m = upcoming(d);
  const b = createOffer(m, 'broadcast', ['x', 'y', 'z'], NOW);
  assert.deepEqual(invitedNow(b), ['x', 'y', 'z']);
  const filled = acceptOffer(b, 'y');
  assert.equal(filled.acceptedBy, 'y');
  assert.equal(acceptOffer(filled, 'x').acceptedBy, 'y', 'second acceptance must not override');

  let c = createOffer(m, 'cascade', ['x', 'y'], NOW);
  assert.deepEqual(invitedNow(c), ['x']);
  assert.equal(acceptOffer(c, 'y').status, 'open', 'y not invited yet');
  c = declineOffer(c, 'x');
  assert.deepEqual(invitedNow(c), ['y']);
  c = declineOffer(c, 'y');
  assert.equal(c.status, 'expired');
});

test('scores: validation', () => {
  assert.ok(validateScore([{ a: 6, b: 4 }, { a: 7, b: 6 }], 'normal').ok);
  assert.ok(validateScore([{ a: 6, b: 4 }, { a: 3, b: 6 }, { a: 10, b: 8 }], 'normal').ok);
  assert.ok(!validateScore([{ a: 6, b: 5 }, { a: 6, b: 4 }], 'normal').ok);
  assert.ok(!validateScore([{ a: 6, b: 4 }, { a: 6, b: 4 }, { a: 6, b: 0 }], 'normal').ok);
  assert.ok(!validateScore([{ a: 6, b: 4 }], 'normal').ok);
  assert.ok(validateScore([{ a: 6, b: 4 }, { a: 2, b: 1 }], 'retired').ok);
});

test('ratings: upset moves more than expected win; blowout more than close', () => {
  const [a1] = eloUpdate(1400, 1600, true, [{ a: 6, b: 4 }, { a: 6, b: 4 }]);
  const [a2] = eloUpdate(1600, 1400, true, [{ a: 6, b: 4 }, { a: 6, b: 4 }]);
  assert.ok(a1 - 1400 > a2 - 1600);
  const [b1] = eloUpdate(1500, 1500, true, [{ a: 6, b: 0 }, { a: 6, b: 0 }]);
  const [b2] = eloUpdate(1500, 1500, true, [{ a: 7, b: 6 }, { a: 7, b: 6 }]);
  assert.ok(b1 > b2);
});

test('ladder: winner below takes the loser spot', () => {
  assert.deepEqual(applyLadderResult(['a', 'b', 'c', 'd'], 'd', 'b'), ['a', 'd', 'b', 'c']);
  assert.deepEqual(applyLadderResult(['a', 'b', 'c'], 'a', 'c'), ['a', 'b', 'c']);
});

test('standings exclude disputed matches and award points', () => {
  const d = data();
  const div = d.divisions.find((x) => x.id === 'd_ladder40')!;
  const rows = divisionStandings(div, d.matches);
  const played = rows.reduce((s, r) => s + r.played, 0);
  const completed = d.matches.filter((m) => m.divisionId === div.id && m.status === 'completed').length;
  assert.equal(played, completed * 2);
});

test('prize split shares tied places', () => {
  const row = (id: string, points: number) => ({ playerId: id, played: 1, won: 0, lost: 0, setsWon: 0, setsLost: 0, gamesWon: 0, gamesLost: 0, points, form: [] });
  const out = splitPot(1000, [50, 30, 20], [row('a', 9), row('b', 6), row('c', 6), row('d', 0)]);
  assert.deepEqual(out.map((o) => [o.place, o.amount, o.playerIds.length]), [[1, 500, 1], [2, 250, 2]]);
});

test('auto divisions merge a tiny remainder', () => {
  const d = data();
  assert.deepEqual(autoDivisions(d.players, 6, 'round-robin', 'S').map((x) => x.playerIds.length), [6, 6, 4]);
  // 16 / 7 → 7, 7, 2 → the 2 are merged into the last group
  assert.deepEqual(autoDivisions(d.players, 7, 'round-robin', 'S').map((x) => x.playerIds.length), [7, 9]);
});

test('ideas ranking blends team analysis and user ratings', () => {
  const base = { id: 'i', title: '', summary: '', audience: 'players' as const, reach: 5, impact: 5, confidence: 5, effort: 5, proposedBy: 'team' as const };
  const loved = { ...base, ratings: { a: 5, b: 5, c: 5, d: 5, e: 5, f: 5 } };
  const hated = { ...base, ratings: { a: 1, b: 1, c: 1, d: 1, e: 1, f: 1 } };
  assert.equal(teamScore(loved), teamScore(hated));
  assert.ok(combinedScore(loved) > combinedScore(hated));
  assert.ok(userScore({ ...base, ratings: { a: 5 } }).score < userScore(loved).score);
});
