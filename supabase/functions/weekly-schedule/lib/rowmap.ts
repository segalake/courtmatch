// GENERATED from src/lib/rowmap.ts by scripts/sync-shared.mjs — do not edit.
/**
 * Converts between database rows (snake_case, see supabase/migrations) and app types.
 * Pure TS: also copied into supabase/functions/_shared for the weekly-schedule job.
 */
import type {
  AvailabilitySlot, Court, Division, Feedback, Idea, LevelAssessment, Match, OpenCourt, Payment, Player, ReplacementOffer,
} from './types.ts';

type Row = Record<string, any>;
const num = (v: unknown) => (v === null || v === undefined ? v : Number(v)) as number;

export const fromRow = {
  player: (r: Row): Player => ({
    id: r.id, name: r.name, level: num(r.level), levelSource: r.level_source, rating: r.rating, ratingHistory: r.rating_history ?? [],
    region: r.region, section: r.section, divisionIds: [], courtPrefs: r.court_prefs ?? [], strokes: r.strokes,
    strokeHistory: r.stroke_history ?? [], standby: r.standby, reliability: r.reliability, maxMatchesPerWeek: r.max_matches_per_week,
    isAdmin: r.is_admin, color: r.color,
  }),
  court: (r: Row): Court => ({
    id: r.id, name: r.name, aliases: r.aliases ?? [], lat: r.lat, lon: r.lon, surface: r.surface, indoor: r.indoor, region: r.region,
  }),
  division: (r: Row): Division => ({
    id: r.id, name: r.name, minLevel: num(r.min_level), maxLevel: num(r.max_level), region: r.region, format: r.format,
    playerIds: r.player_ids ?? [], ladder: r.ladder ?? undefined, season: r.season, entryFee: num(r.entry_fee), currency: r.currency,
    sponsorAmount: num(r.sponsor_amount), prizeSplit: r.prize_split ?? [], matchesPerWeek: r.matches_per_week,
  }),
  slot: (r: Row): AvailabilitySlot => ({
    id: r.id, playerId: r.player_id, weekStart: String(r.week_start).slice(0, 10), day: r.day, start: r.start_min, end: r.end_min,
    courtIds: r.court_ids ?? [], status: r.status, source: r.source,
  }),
  match: (r: Row): Match => ({
    id: r.id, divisionId: r.division_id, playerA: r.player_a, playerB: r.player_b, courtId: r.court_id,
    start: new Date(r.start).toISOString(), durationMin: r.duration_min, status: r.status, confirmations: r.confirmations ?? {},
    score: r.score ?? undefined, dispute: r.dispute ?? undefined, createdVia: r.created_via, replacesMatchId: r.replaces_match_id ?? undefined,
    cancelledBy: r.cancelled_by ?? undefined, cancelReason: r.cancel_reason ?? undefined, lateCancel: r.late_cancel ?? undefined,
    reviews: r.reviews ?? {},
  }),
  offer: (r: Row): ReplacementOffer => ({
    id: r.id, originalMatchId: r.original_match_id, mode: r.mode, candidates: r.candidates, cursor: r.cursor, declined: r.declined ?? [],
    acceptedBy: r.accepted_by ?? undefined, createdAt: r.created_at, expiresAt: r.expires_at, status: r.status,
  }),
  openCourt: (r: Row): OpenCourt => ({
    id: r.id, courtId: r.court_id, start: new Date(r.start).toISOString(), durationMin: r.duration_min, postedBy: r.posted_by,
    minLevel: num(r.min_level), maxLevel: num(r.max_level), claimedBy: r.claimed_by ?? undefined,
  }),
  payment: (r: Row): Payment => ({
    id: r.id, divisionId: r.division_id, playerId: r.player_id, amount: num(r.amount), kind: r.kind, status: r.status, at: r.at,
    reference: r.reference ?? undefined,
  }),
  feedback: (r: Row): Feedback => ({
    id: r.id, playerId: r.player_id, kind: r.kind, screen: r.screen ?? undefined, text: r.text, createdAt: r.created_at, status: r.status,
    upvotes: r.upvotes ?? [],
  }),
  idea: (r: Row, ratings: Row[]): Idea => ({
    id: r.id, title: r.title, summary: r.summary, audience: r.audience, reach: r.reach, impact: r.impact, confidence: r.confidence,
    effort: r.effort, proposedBy: r.proposed_by,
    ratings: Object.fromEntries(ratings.filter((x) => x.idea_id === r.id).map((x) => [x.player_id, x.stars])),
  }),
  assessment: (r: Row): LevelAssessment => ({
    id: r.id, playerId: r.player_id, videoUri: r.video_path ?? undefined, strokeShown: r.stroke_shown ?? undefined, method: r.method,
    status: r.status, suggestedLevel: r.suggested_level === null ? undefined : num(r.suggested_level), notes: r.notes ?? undefined,
    createdAt: r.created_at, results: r.results ?? undefined,
  }),
};

export const toRow = {
  /** Only the columns a player may edit on their own profile. */
  playerProfile: (p: Partial<Player>): Row => strip({
    name: p.name, region: p.region, section: p.section, court_prefs: p.courtPrefs, strokes: p.strokes, stroke_history: p.strokeHistory,
    standby: p.standby, max_matches_per_week: p.maxMatchesPerWeek, color: p.color,
  }),
  court: (c: Court): Row => ({ id: c.id, name: c.name, aliases: c.aliases, lat: c.lat, lon: c.lon, surface: c.surface, indoor: c.indoor, region: c.region }),
  division: (d: Division): Row => ({
    id: d.id, name: d.name, min_level: d.minLevel, max_level: d.maxLevel, region: d.region, format: d.format, player_ids: d.playerIds,
    ladder: d.ladder ?? null, season: d.season, entry_fee: d.entryFee, currency: d.currency, sponsor_amount: d.sponsorAmount,
    prize_split: d.prizeSplit, matches_per_week: d.matchesPerWeek,
  }),
  slot: (s: AvailabilitySlot): Row => ({
    id: s.id, player_id: s.playerId, week_start: s.weekStart, day: s.day, start_min: s.start, end_min: s.end, court_ids: s.courtIds,
    status: s.status, source: s.source,
  }),
  newMatch: (m: Match): Row => ({
    id: m.id, division_id: m.divisionId, player_a: m.playerA, player_b: m.playerB, court_id: m.courtId, start: m.start,
    duration_min: m.durationMin, status: 'proposed', confirmations: m.confirmations, created_via: m.createdVia,
    replaces_match_id: m.replacesMatchId ?? null,
  }),
  payment: (p: Payment): Row => ({
    id: p.id, division_id: p.divisionId, player_id: p.playerId, amount: p.amount, kind: p.kind, status: p.status, at: p.at,
    reference: p.reference ?? null,
  }),
};

function strip(o: Row): Row {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
}
