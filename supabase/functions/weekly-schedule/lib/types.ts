// GENERATED from src/lib/types.ts by scripts/sync-shared.mjs — do not edit.
// Core domain model for CourtMatch.

export type ID = string;

/** 0 = Monday … 6 = Sunday (ISO weekday order, easier for weekly planning). */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export const STROKES = ['serve', 'return', 'forehand', 'backhand', 'volley', 'overhead', 'movement', 'mental'] as const;
export type Stroke = (typeof STROKES)[number];
export type StrokeRatings = Record<Stroke, number>; // 1..10

export type LevelSource = 'self' | 'results' | 'video-coach' | 'video-ai' | 'matches';

export interface Player {
  id: ID;
  name: string;
  /** NTRP-style level, 1.5 … 7.0 */
  level: number;
  levelSource: LevelSource;
  /** Elo-style rating derived from match results (starts from level). */
  rating: number;
  ratingHistory: { date: string; rating: number; matchId?: ID }[];
  region: string;
  section: string;
  divisionIds: ID[];
  courtPrefs: ID[];
  strokes: StrokeRatings;
  strokeHistory: { date: string; strokes: StrokeRatings }[];
  /** Opted in to be offered last-minute replacement matches. */
  standby: boolean;
  /** 0..100 — drops with late cancellations / no-shows. */
  reliability: number;
  maxMatchesPerWeek: number;
  isAdmin?: boolean;
  color: string;
}

export interface Court {
  id: ID;
  name: string;
  aliases: string[];
  lat: number;
  lon: number;
  surface: 'hard' | 'clay' | 'grass' | 'carpet';
  indoor: boolean;
  region: string;
}

export type SlotStatus = 'proposed' | 'confirmed' | 'declined';

export interface AvailabilitySlot {
  id: ID;
  playerId: ID;
  /** ISO date (yyyy-mm-dd) of the Monday starting the week. */
  weekStart: string;
  day: Weekday;
  /** minutes since midnight */
  start: number;
  end: number;
  /** empty = any of the player's preferred courts */
  courtIds: ID[];
  status: SlotStatus;
  source: 'voice' | 'manual' | 'recurring';
}

export type MatchStatus = 'proposed' | 'confirmed' | 'cancelled' | 'completed' | 'disputed';

export interface SetScore {
  a: number;
  b: number;
  /** tiebreak points of the loser of a 7-6 set (optional) */
  tb?: number;
}

export interface ScoreRecord {
  sets: SetScore[];
  winnerId: ID;
  outcome: 'normal' | 'retired' | 'walkover';
  submittedBy: ID;
  submittedAt: string;
  confirmedBy?: ID;
  /** previous versions, for audit when modified */
  history: { sets: SetScore[]; winnerId: ID; by: ID; at: string; note?: string }[];
}

export interface Dispute {
  by: ID;
  reason: string;
  proposedSets?: SetScore[];
  status: 'open' | 'resolved';
  resolution?: string;
  createdAt: string;
}

export interface Match {
  id: ID;
  divisionId: ID;
  playerA: ID;
  playerB: ID;
  courtId: ID;
  /** ISO datetime */
  start: string;
  durationMin: number;
  status: MatchStatus;
  confirmations: Record<ID, boolean>;
  score?: ScoreRecord;
  dispute?: Dispute;
  createdVia: 'auto' | 'manual' | 'replacement' | 'reschedule' | 'open-court' | 'ladder-challenge';
  replacesMatchId?: ID;
  cancelledBy?: ID;
  cancelReason?: string;
  lateCancel?: boolean;
  calendarEventIds?: Record<ID, string>;
  /** Post-match self review per stroke: -1 worse than usual, 0, +1 better. */
  reviews?: Record<ID, Partial<Record<Stroke, -1 | 0 | 1>>>;
}

export type DivisionFormat = 'round-robin' | 'ladder' | 'box';

export interface Division {
  id: ID;
  name: string;
  minLevel: number;
  maxLevel: number;
  region: string;
  format: DivisionFormat;
  playerIds: ID[];
  /** Ladder order (index 0 = top). Only for ladder format. */
  ladder?: ID[];
  season: string;
  entryFee: number;
  currency: string;
  sponsorAmount: number;
  /** percentages, e.g. [50, 30, 20] */
  prizeSplit: number[];
  matchesPerWeek: number;
}

export interface Payment {
  id: ID;
  divisionId: ID;
  playerId: ID | 'sponsor';
  amount: number;
  kind: 'entry' | 'sponsor' | 'payout' | 'refund';
  status: 'pending' | 'paid' | 'failed';
  at: string;
  reference?: string;
}

export interface Feedback {
  id: ID;
  playerId: ID;
  kind: 'bug' | 'improvement' | 'feature' | 'praise';
  screen?: string;
  text: string;
  createdAt: string;
  status: 'new' | 'planned' | 'done' | 'wontfix';
  upvotes: ID[];
}

export interface Idea {
  id: ID;
  title: string;
  summary: string;
  audience: 'players' | 'coaches' | 'schools' | 'clubs' | 'sponsors' | 'platform';
  /** RICE-like scoring from the product team (1..10 each). */
  reach: number;
  impact: number;
  confidence: number;
  effort: number;
  /** user star ratings 1..5 */
  ratings: Record<ID, number>;
  proposedBy: 'team' | ID;
}

export interface LevelAssessment {
  id: ID;
  playerId: ID;
  videoUri?: string;
  strokeShown?: Stroke | 'rally' | 'match';
  method: 'video-coach' | 'video-ai' | 'results' | 'self';
  status: 'pending' | 'done';
  suggestedLevel?: number;
  notes?: string;
  createdAt: string;
  results?: { opponentLevel: number; won: boolean }[];
}

export interface ReplacementOffer {
  id: ID;
  originalMatchId: ID;
  mode: 'broadcast' | 'cascade' | 'standby-auto';
  candidates: ID[];
  /** index of candidate currently asked (cascade) */
  cursor: number;
  declined: ID[];
  acceptedBy?: ID;
  createdAt: string;
  expiresAt: string;
  status: 'open' | 'filled' | 'expired';
}

export interface OpenCourt {
  id: ID;
  courtId: ID;
  start: string;
  durationMin: number;
  postedBy: ID;
  minLevel: number;
  maxLevel: number;
  claimedBy?: ID;
}
