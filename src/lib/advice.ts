import type { Match, Player, Stroke, StrokeRatings } from './types';
import { STROKES } from './types';
import type { SlotWeather } from './weather';
import { expected } from './rating';

export const STROKE_LABEL: Record<Stroke, string> = {
  serve: 'Serve', return: 'Return', forehand: 'Forehand', backhand: 'Backhand', volley: 'Volley',
  overhead: 'Overhead', movement: 'Footwork', mental: 'Mental game',
};

export const DRILLS: Record<Stroke, string[]> = {
  serve: ['Toss consistency: 20 tosses landing on your racket placed 30cm in front', 'Target practice: 10 serves to each box corner, then 2nd serves with kick', 'Shadow serves with a towel to groove the pronation'],
  return: ['Split-step timing: partner serves, you only split and block back deep middle', 'Return from 1m further back on 2nd serves to take a cut', 'Chip-and-charge returns 10 in a row'],
  forehand: ['Cross-court rally to a target cone, 20 in a row', 'Inside-out forehands from the backhand corner', 'Heavy topspin over a rope 1m above the net'],
  backhand: ['Slice backhand deep cross-court, 15 in a row', 'Two-hand: down-the-line on short balls only', 'Wall drill: 50 backhands, focus on unit turn'],
  volley: ['Volley-volley at the net with a partner, 2 minutes nonstop', 'First volley from service line after a split step', 'Drop volley touch: catch the ball on the strings'],
  overhead: ['Turn sideways, point at the lob, 10 overheads per side', 'Backpedal footwork with crossover steps', 'Smash to the open court after a lob from baseline'],
  movement: ['Spider drill: 5 cones, 3 rounds, time it', 'Recovery steps after each shot in rallies', 'Skipping rope 3 × 2 minutes'],
  mental: ['Between-point routine: strings, breath, plan (15s)', 'Play sets starting at 3-5 down', 'Write one tactical goal per match and review after'],
};

/** Strokes sorted weakest first (ties broken by order of importance). */
export function weakest(strokes: StrokeRatings, n = 3): Stroke[] {
  return [...STROKES].sort((a, b) => strokes[a] - strokes[b]).slice(0, n);
}

export function strongest(strokes: StrokeRatings, n = 2): Stroke[] {
  return [...STROKES].sort((a, b) => strokes[b] - strokes[a]).slice(0, n);
}

/** Change in each stroke between oldest and latest snapshot. */
export function strokeTrend(p: Player): Record<Stroke, number> {
  const first = p.strokeHistory[0]?.strokes ?? p.strokes;
  return Object.fromEntries(STROKES.map((s) => [s, p.strokes[s] - first[s]])) as Record<Stroke, number>;
}

/**
 * After a match players can say each stroke was worse/normal/better than usual.
 * Those small nudges (± 0.25) build the per-stroke trajectory over time.
 */
export function applyReview(strokes: StrokeRatings, review: Partial<Record<Stroke, -1 | 0 | 1>>, won: boolean): StrokeRatings {
  const next = { ...strokes };
  for (const s of STROKES) {
    const v = review[s] ?? 0;
    const nudge = v * 0.25 + (won ? 0.05 : 0);
    next[s] = Math.round(Math.min(10, Math.max(1, next[s] + nudge)) * 100) / 100;
  }
  return next;
}

export function preMatchAdvice(me: Player, opp: Player, weather?: SlotWeather): string[] {
  const tips: string[] = [];
  const p = expected(me.rating, opp.rating);
  tips.push(p > 0.6 ? `You are favoured (${Math.round(p * 100)}%). Stay patient and avoid going for too much early.`
    : p < 0.4 ? `${opp.name.split(' ')[0]} is rated higher (${Math.round((1 - p) * 100)}%). Play high-percentage tennis and make them earn points.`
      : `Even match (${Math.round(p * 100)}%). The first-serve percentage will probably decide it.`);
  const oppWeak = weakest(opp.strokes, 1)[0];
  const myBest = strongest(me.strokes, 1)[0];
  tips.push(`Target their ${STROKE_LABEL[oppWeak].toLowerCase()} — it is their weakest rated shot.`);
  tips.push(`Build points around your ${STROKE_LABEL[myBest].toLowerCase()}.`);
  if (opp.strokes.volley >= 7) tips.push('They like the net: keep the ball low and use passing shots or lobs.');
  if (opp.strokes.movement <= 4) tips.push('Move them side to side and use drop shots.');
  if (weather) {
    const wind = Math.max(0, ...weather.hours.map((h) => h.windKmh));
    const t = weather.hours.length ? weather.hours[0].tempC : undefined;
    if (wind >= 20) tips.push('Windy: aim bigger margins, shorten the toss, and play with the wind on lobs.');
    if (t !== undefined && t >= 28) tips.push('Hot: drink every changeover and bring electrolytes.');
    if (t !== undefined && t <= 10) tips.push('Cold: the ball will be slower — warm up longer and add topspin.');
  }
  return tips;
}

export function improvementPlan(p: Player, matches: Match[]): { focus: Stroke; why: string; drills: string[] }[] {
  const recent = matches.filter((m) => m.status === 'completed' && (m.playerA === p.id || m.playerB === p.id)).slice(-6);
  const reviewSums: Partial<Record<Stroke, number>> = {};
  for (const m of recent) {
    const r = m.reviews?.[p.id];
    if (r) for (const [k, v] of Object.entries(r)) reviewSums[k as Stroke] = (reviewSums[k as Stroke] ?? 0) + (v ?? 0);
  }
  const trend = strokeTrend(p);
  return weakest(p.strokes, 3).map((s) => ({
    focus: s,
    why: `Rated ${p.strokes[s].toFixed(1)}/10` +
      (trend[s] < 0 ? `, down ${Math.abs(trend[s]).toFixed(1)} this season` : trend[s] > 0 ? `, up ${trend[s].toFixed(1)} — keep going` : '') +
      ((reviewSums[s] ?? 0) < 0 ? ', and you flagged it after recent matches' : ''),
    drills: DRILLS[s],
  }));
}

/** Estimate NTRP from intake results (opponent level + win/loss). */
export function levelFromResults(results: { opponentLevel: number; won: boolean }[]): number | undefined {
  if (!results.length) return undefined;
  const avg = results.reduce((s, r) => s + r.opponentLevel + (r.won ? 0.25 : -0.25), 0) / results.length;
  return Math.round(Math.min(7, Math.max(1.5, avg)) * 4) / 4;
}

/** Self-assessment questionnaire → level. */
export const SELF_LEVELS: { level: number; label: string; desc: string }[] = [
  { level: 2.5, label: '2.5 Beginner+', desc: 'Can rally slowly, learning to keep score, serve is inconsistent.' },
  { level: 3.0, label: '3.0 Improver', desc: 'Consistent at medium pace, lacks control on direction and depth.' },
  { level: 3.5, label: '3.5 Intermediate', desc: 'Directional control, starting to come to the net, reliable first serve.' },
  { level: 4.0, label: '4.0 Advanced', desc: 'Dependable strokes with depth, uses spin, plans points.' },
  { level: 4.5, label: '4.5 Strong', desc: 'Uses power and spin, varies tactics, strong serve and volley.' },
  { level: 5.0, label: '5.0+ Tournament', desc: 'Weapons on both wings, plays competitive tournaments.' },
];
