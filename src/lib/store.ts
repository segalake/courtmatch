/**
 * App state (zustand + AsyncStorage persistence).
 *
 * Two modes:
 *  - demo: everything local with seeded data (no backend configured / signed out)
 *  - live: signed in to Supabase. Actions update the screen immediately (same ids as the
 *    server rows) and are sent to the server; realtime pushes everyone else's changes in.
 *    If the server rejects something, the user is told and the data is reloaded.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alert } from 'react-native';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type {
  AvailabilitySlot, Court, Division, Feedback, Idea, LevelAssessment, Match, OpenCourt, Payment, Player, ReplacementOffer,
  SetScore, SlotStatus, Stroke, StrokeRatings,
} from './types';
import { STROKES } from './types';
import { buildSeed, ME } from './seed';
import { addDays, hoursUntil, uid, weekStartOf } from './time';
import { applyLadderResult, levelToRating, recomputeRatings } from './rating';
import { proposeWeek, type Proposal } from './matching';
import { acceptOffer, createOffer, declineOffer, reliabilityPenalty, type SwapOption } from './cancellation';
import { applyReview } from './advice';
import { autoDivisions } from './league';
import type { ParsedSlot } from './voiceParser';
import { fetchForecast } from './weather';
import { loadAll, remote } from './remote';
import { db } from './supabase';

export interface AppState {
  me: string;
  onboarded: boolean;
  live: boolean;
  userId?: string;
  players: Player[];
  courts: Court[];
  divisions: Division[];
  availability: AvailabilitySlot[];
  matches: Match[];
  payments: Payment[];
  feedback: Feedback[];
  ideas: Idea[];
  offers: ReplacementOffer[];
  openCourts: OpenCourt[];
  assessments: LevelAssessment[];
  weatherVersion: number;
  settings: { autoReplace: boolean; reminders: boolean; addToCalendarOnConfirm: boolean };
}

export interface Actions {
  setMe: (id: string) => void;
  finishOnboarding: () => void;
  updatePlayer: (id: string, patch: Partial<Player>) => void;
  updateSettings: (patch: Partial<AppState['settings']>) => void;
  // live mode
  goLive: (userId: string) => Promise<void>;
  applySlice: (slice: Record<string, unknown>) => void;
  leaveLive: () => void;
  // availability
  addParsedSlots: (slots: ParsedSlot[], weekStart: string, source: AvailabilitySlot['source']) => number;
  addSlot: (slot: Omit<AvailabilitySlot, 'id' | 'playerId' | 'status'>, status?: SlotStatus) => void;
  updateSlot: (id: string, patch: Partial<AvailabilitySlot>) => void;
  removeSlot: (id: string) => void;
  setWeekStatus: (weekStart: string, status: SlotStatus) => void;
  copyWeek: (from: string, to: string) => number;
  // matches
  runMatching: (weekStart: string, divisionId?: string) => Match[];
  createMatch: (p: Proposal, via?: Match['createdVia'], replaces?: string) => Match;
  confirmMatch: (id: string, playerId: string) => void;
  declineMatch: (id: string, playerId: string) => void;
  cancelMatch: (id: string, by: string, reason: string) => void;
  voidMatch: (id: string, reason: string) => void;
  reschedule: (oldId: string, p: Proposal) => Match;
  startOffer: (matchId: string, mode: ReplacementOffer['mode'], candidates: string[]) => ReplacementOffer;
  respondOffer: (offerId: string, playerId: string, accept: boolean) => Match | undefined;
  swapWith: (matchId: string, cancellerId: string, opt: SwapOption) => Match;
  postOpenCourt: (matchId: string, by: string) => void;
  claimOpenCourt: (id: string, playerId: string) => Match | undefined;
  setCalendarEvent: (matchId: string, playerId: string, eventId: string) => void;
  // scores
  submitScore: (matchId: string, by: string, sets: SetScore[], outcome: 'normal' | 'retired' | 'walkover', winnerId: string) => void;
  confirmScore: (matchId: string, by: string) => void;
  disputeScore: (matchId: string, by: string, reason: string, proposedSets?: SetScore[]) => void;
  resolveDispute: (matchId: string, sets: SetScore[], winnerId: string, note: string) => void;
  reviewMatch: (matchId: string, playerId: string, review: Partial<Record<Stroke, -1 | 0 | 1>>) => void;
  // level
  setLevel: (playerId: string, level: number, source: Player['levelSource']) => void;
  addAssessment: (a: Omit<LevelAssessment, 'id' | 'createdAt'>) => void;
  resolveAssessment: (id: string, level: number, notes: string, strokes?: Partial<StrokeRatings>) => void;
  // courts & divisions
  saveCourt: (c: Court) => void;
  deleteCourt: (id: string) => void;
  saveDivision: (d: Division) => void;
  deleteDivision: (id: string) => void;
  setDivisionPlayers: (id: string, playerIds: string[]) => void;
  generateDivisions: (size: number, format: Division['format'], region: string) => Division[];
  // money
  payEntry: (divisionId: string, playerId: string) => void;
  markPayment: (id: string, status: Payment['status']) => void;
  addSponsor: (divisionId: string, name: string, amount: number) => void;
  recordPayouts: (divisionId: string, payouts: { playerId: string; amount: number }[]) => void;
  // feedback & ideas
  addFeedback: (f: Omit<Feedback, 'id' | 'createdAt' | 'status' | 'upvotes'>) => void;
  upvoteFeedback: (id: string, playerId: string) => void;
  setFeedbackStatus: (id: string, status: Feedback['status']) => void;
  rateIdea: (id: string, playerId: string, stars: number) => void;
  addIdea: (title: string, summary: string, audience: Idea['audience'], by: string) => void;
  // misc
  refreshWeather: () => Promise<boolean>;
  resetDemo: () => void;
}

function demoState(): AppState {
  const seed = buildSeed();
  let players = recomputeRatings(seed.players, seed.matches);
  // Synthetic stroke history (8 weekly snapshots) so trajectories have something to show.
  players = players.map((p, i) => {
    const hist: Player['strokeHistory'] = [];
    for (let w = 8; w >= 0; w--) {
      const s = { ...p.strokes };
      for (const k of STROKES) s[k] = Math.max(1, Math.round((p.strokes[k] - (w * ((i + STROKES.indexOf(k)) % 3)) / 8) * 100) / 100);
      hist.push({ date: addDays(weekStartOf(new Date()), -7 * w), strokes: s });
    }
    return { ...p, strokeHistory: hist };
  });
  return {
    me: ME,
    onboarded: false,
    live: false,
    userId: undefined,
    players,
    courts: seed.courts,
    divisions: seed.divisions,
    availability: seed.availability,
    matches: seed.matches,
    payments: seed.payments,
    feedback: seed.feedback,
    ideas: seed.ideas,
    offers: [],
    openCourts: [],
    assessments: [],
    weatherVersion: 0,
    settings: { autoReplace: true, reminders: true, addToCalendarOnConfirm: false },
  };
}

const now = () => new Date().toISOString();

function finalize(state: AppState, matches: Match[], divisions = state.divisions): Partial<AppState> {
  return { matches, divisions, players: recomputeRatings(state.players, matches) };
}

function syncDivisionIds(players: Player[], divisions: Division[]): Player[] {
  return players.map((p) => ({ ...p, divisionIds: divisions.filter((d) => d.playerIds.includes(p.id)).map((d) => d.id) }));
}

export const useApp = create<AppState & Actions>()(
  persist(
    (set, get) => {
      /** Live mode: send to the server; on failure tell the user and reload from the server. */
      const sync = (fn: () => Promise<unknown>, after?: (r: unknown) => void) => {
        if (!get().live) return;
        fn().then((r) => after?.(r)).catch((e: Error) => {
          Alert.alert('Not saved', e.message ?? String(e));
          loadAll().then((s) => get().applySlice(s)).catch(() => undefined);
        });
      };
      const patchMatch = (id: string, fn: (m: Match) => Match) => set((s) => ({ matches: s.matches.map((m) => (m.id === id ? fn(m) : m)) }));
      const newMatch = (p: Proposal, via: Match['createdVia'], replaces?: string, confirmedBy: string[] = []): Match => ({
        id: uid('m'), divisionId: p.divisionId, playerA: p.playerA, playerB: p.playerB, courtId: p.courtId,
        start: p.start.toISOString(), durationMin: p.durationMin, status: 'proposed',
        confirmations: Object.fromEntries(confirmedBy.map((c) => [c, true])), createdVia: via, replacesMatchId: replaces,
      });
      const mySlots = (weekStart?: string) => get().availability.filter((a) => a.playerId === get().me && (!weekStart || a.weekStart === weekStart));

      return {
        ...demoState(),

        setMe: (id) => set({ me: id }),
        finishOnboarding: () => {
          set({ onboarded: true });
          sync(() => remote.setOnboarded(get().me));
        },
        updatePlayer: (id, patch) => {
          set((s) => ({ players: s.players.map((p) => (p.id === id ? { ...p, ...patch } : p)) }));
          sync(() => remote.updateProfile(id, patch));
        },
        updateSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),

        goLive: async (userId) => {
          const slice = await loadAll();
          // Player ids are derived from the login id by the sign-up trigger (see the migration).
          const myId = `p_${userId.replace(/-/g, '')}`;
          if (!(slice.players as Player[]).some((p) => p.id === myId)) {
            throw new Error('Your player profile is still being created. Close and reopen the app in a few seconds.');
          }
          const { data } = await db().from('players').select('onboarded').eq('id', myId).single();
          set({
            ...(slice as Partial<AppState>), live: true, userId, me: myId,
            onboarded: !!(data as { onboarded?: boolean } | null)?.onboarded,
          });
        },
        applySlice: (slice) => set(slice as Partial<AppState>),
        leaveLive: () => set({ ...demoState(), onboarded: true }),

        addParsedSlots: (slots, weekStart, source) => {
          const me = get().me;
          const created: AvailabilitySlot[] = slots.map((x) => ({
            id: uid('a'), playerId: me, weekStart, day: x.day, start: x.start, end: x.end, courtIds: x.courtIds, status: 'proposed', source,
          }));
          set((s) => ({ availability: [...s.availability, ...created] }));
          sync(() => remote.upsertSlots(created));
          return created.length;
        },
        addSlot: (slot, status = 'proposed') => {
          const row: AvailabilitySlot = { ...slot, id: uid('a'), playerId: get().me, status };
          set((s) => ({ availability: [...s.availability, row] }));
          sync(() => remote.upsertSlots([row]));
        },
        updateSlot: (id, patch) => {
          set((s) => ({ availability: s.availability.map((a) => (a.id === id ? { ...a, ...patch } : a)) }));
          sync(() => remote.upsertSlots(get().availability.filter((a) => a.id === id)));
        },
        removeSlot: (id) => {
          set((s) => ({ availability: s.availability.filter((a) => a.id !== id) }));
          sync(() => remote.deleteSlot(id));
        },
        setWeekStatus: (weekStart, status) => {
          set((s) => ({ availability: s.availability.map((a) => (a.playerId === s.me && a.weekStart === weekStart ? { ...a, status } : a)) }));
          sync(() => remote.upsertSlots(mySlots(weekStart)));
        },
        copyWeek: (from, to) => {
          const src = mySlots(from).filter((a) => a.status !== 'declined');
          const copies = src.map((a) => ({ ...a, id: uid('a'), weekStart: to, status: 'proposed' as const, source: 'recurring' as const }));
          set((s) => ({ availability: [...s.availability, ...copies] }));
          sync(() => remote.upsertSlots(copies));
          return copies.length;
        },

        runMatching: (weekStart, divisionId) => {
          const s = get();
          const created = proposeWeek(s, weekStart, divisionId).map((p) => newMatch(p, 'auto'));
          set({ matches: [...s.matches, ...created] });
          sync(() => remote.insertMatches(created));
          return created;
        },
        createMatch: (p, via = 'manual', replaces) => {
          const m = newMatch(p, via, replaces, [get().me]);
          set((s) => ({ matches: [...s.matches, m] }));
          sync(() => remote.insertMatches([m]));
          return m;
        },
        confirmMatch: (id, playerId) => {
          patchMatch(id, (m) => {
            const confirmations = { ...m.confirmations, [playerId]: true };
            const both = confirmations[m.playerA] && confirmations[m.playerB];
            return { ...m, confirmations, status: both && m.status === 'proposed' ? 'confirmed' : m.status };
          });
          sync(() => remote.confirmMatch(id));
        },
        declineMatch: (id, playerId) => {
          patchMatch(id, (m) => ({ ...m, status: 'cancelled', cancelledBy: playerId, cancelReason: 'Declined proposal' }));
          sync(() => remote.cancelMatch(id, 'Declined proposal'));
        },
        cancelMatch: (id, by, reason) => {
          const m = get().matches.find((x) => x.id === id);
          if (!m) return;
          const h = hoursUntil(m.start);
          const pen = m.status === 'confirmed' ? reliabilityPenalty(h) : 0;
          set((s) => ({
            matches: s.matches.map((x) => (x.id === id ? { ...x, status: 'cancelled', cancelledBy: by, cancelReason: reason, lateCancel: h < 24 } : x)),
            players: s.players.map((p) => (p.id === by ? { ...p, reliability: Math.max(0, p.reliability - pen) } : p)),
          }));
          sync(() => remote.cancelMatch(id, reason));
        },
        voidMatch: (id, reason) => {
          const s = get();
          const matches = s.matches.map((x) => (x.id === id ? { ...x, status: 'cancelled' as const, cancelReason: reason } : x));
          set(finalize(s, matches));
          sync(() => remote.voidMatch(id, reason));
        },
        reschedule: (oldId, p) => {
          const old = get().matches.find((m) => m.id === oldId)!;
          const m = newMatch({ ...p, divisionId: old.divisionId }, 'reschedule', oldId, [get().me]);
          set((s) => ({ matches: [...s.matches, m] }));
          // the old match is cancelled first (separate action) so the server accepts this one
          sync(() => remote.insertMatches([m]));
          return m;
        },
        startOffer: (matchId, mode, candidates) => {
          const m = get().matches.find((x) => x.id === matchId)!;
          const o = createOffer(m, mode, candidates);
          set((s) => ({ offers: [...s.offers.filter((x) => x.originalMatchId !== matchId), o] }));
          sync(() => remote.startOffer(o));
          return o;
        },
        respondOffer: (offerId, playerId, accept) => {
          const s = get();
          const o = s.offers.find((x) => x.id === offerId);
          if (!o) return undefined;
          const next = accept ? acceptOffer(o, playerId) : declineOffer(o, playerId);
          let created: Match | undefined;
          if (next.status === 'filled' && o.status === 'open') {
            const orig = s.matches.find((m) => m.id === o.originalMatchId)!;
            const remaining = orig.playerA === orig.cancelledBy ? orig.playerB : orig.playerA;
            created = {
              id: uid('m'), divisionId: orig.divisionId, playerA: remaining, playerB: playerId, courtId: orig.courtId, start: orig.start,
              durationMin: orig.durationMin, status: 'confirmed', confirmations: { [remaining]: true, [playerId]: true },
              createdVia: 'replacement', replacesMatchId: orig.id,
            };
          }
          set((st) => ({ offers: st.offers.map((x) => (x.id === offerId ? next : x)), matches: created ? [...st.matches, created] : st.matches }));
          // The server decides who was first; if someone beat us, undo and say so.
          const newId = created?.id ?? uid('m');
          sync(() => remote.respondOffer(offerId, accept, newId), (r) => {
            if (accept && r !== 'accepted') {
              Alert.alert('Too late', 'Someone else accepted this match first.');
              set((st) => ({ matches: st.matches.filter((m) => m.id !== newId) }));
            }
          });
          return created;
        },
        swapWith: (matchId, cancellerId, opt) => {
          const s = get();
          const m = s.matches.find((x) => x.id === matchId)!;
          const remaining = m.playerA === cancellerId ? m.playerB : m.playerA;
          const created: Match = {
            id: uid('m'), divisionId: m.divisionId, playerA: remaining, playerB: opt.partnerId, courtId: m.courtId,
            start: m.start, durationMin: m.durationMin, status: 'proposed', confirmations: {},
            createdVia: 'replacement', replacesMatchId: m.id,
          };
          set({ matches: [...s.matches, created] });
          sync(() => remote.insertMatches([created]));
          return created;
        },
        postOpenCourt: (matchId, by) => {
          const s = get();
          const m = s.matches.find((x) => x.id === matchId)!;
          const p = s.players.find((x) => x.id === by)!;
          const oc: OpenCourt = { id: uid('oc'), courtId: m.courtId, start: m.start, durationMin: m.durationMin, postedBy: by, minLevel: p.level - 0.5, maxLevel: p.level + 0.5 };
          set({ openCourts: [...s.openCourts, oc] });
          sync(() => remote.postOpenCourt(oc.id, matchId, by));
        },
        claimOpenCourt: (id, playerId) => {
          const s = get();
          const oc = s.openCourts.find((x) => x.id === id);
          if (!oc || oc.claimedBy) return undefined;
          const poster = s.players.find((p) => p.id === oc.postedBy)!;
          const m: Match = {
            id: uid('m'), divisionId: poster.divisionIds[0] ?? '', playerA: oc.postedBy, playerB: playerId, courtId: oc.courtId, start: oc.start,
            durationMin: oc.durationMin, status: 'confirmed', confirmations: { [oc.postedBy]: true, [playerId]: true }, createdVia: 'open-court',
          };
          set({ openCourts: s.openCourts.map((x) => (x.id === id ? { ...x, claimedBy: playerId } : x)), matches: [...s.matches, m] });
          sync(() => remote.claimOpenCourt(id, m.id), (r) => {
            if (r !== 'claimed') {
              Alert.alert('Too late', 'Someone else claimed this court first.');
              set((st) => ({ matches: st.matches.filter((x) => x.id !== m.id) }));
            }
          });
          return m;
        },
        // Calendar event ids are per device, so they stay local.
        setCalendarEvent: (matchId, playerId, eventId) => patchMatch(matchId, (m) => ({ ...m, calendarEventIds: { ...m.calendarEventIds, [playerId]: eventId } })),

        submitScore: (matchId, by, sets, outcome, winnerId) => {
          const s = get();
          const matches = s.matches.map((m) => {
            if (m.id !== matchId) return m;
            const history = m.score ? [...m.score.history, { sets: m.score.sets, winnerId: m.score.winnerId, by: m.score.submittedBy, at: m.score.submittedAt, note: 'modified' }] : [];
            return { ...m, status: 'completed' as const, dispute: undefined, score: { sets, winnerId, outcome, submittedBy: by, submittedAt: now(), history } };
          });
          set(finalize(s, matches));
          sync(() => remote.submitScore(matchId, sets, outcome, winnerId));
        },
        confirmScore: (matchId, by) => {
          const s = get();
          const m = s.matches.find((x) => x.id === matchId);
          if (!m?.score) return;
          const matches = s.matches.map((x) => (x.id === matchId ? { ...x, score: { ...x.score!, confirmedBy: by } } : x));
          const divisions = s.divisions.map((d) => {
            if (d.id !== m.divisionId || d.format !== 'ladder' || !d.ladder) return d;
            const loser = m.score!.winnerId === m.playerA ? m.playerB : m.playerA;
            return { ...d, ladder: applyLadderResult(d.ladder, m.score!.winnerId, loser) };
          });
          set(finalize(s, matches, divisions));
          sync(() => remote.confirmScore(matchId));
        },
        disputeScore: (matchId, by, reason, proposedSets) => {
          patchMatch(matchId, (m) => ({ ...m, status: 'disputed', dispute: { by, reason, proposedSets, status: 'open', createdAt: now() } }));
          sync(() => remote.disputeScore(matchId, reason, proposedSets));
        },
        resolveDispute: (matchId, sets, winnerId, note) => {
          const s = get();
          const matches = s.matches.map((m) => {
            if (m.id !== matchId) return m;
            const history = m.score ? [...m.score.history, { sets: m.score.sets, winnerId: m.score.winnerId, by: m.score.submittedBy, at: m.score.submittedAt, note: 'before dispute resolution' }] : [];
            return {
              ...m, status: 'completed' as const,
              dispute: m.dispute ? { ...m.dispute, status: 'resolved' as const, resolution: note } : undefined,
              score: { sets, winnerId, outcome: 'normal' as const, submittedBy: s.me, submittedAt: now(), confirmedBy: s.me, history },
            };
          });
          set(finalize(s, matches));
          sync(() => remote.resolveDispute(matchId, sets, winnerId, note));
        },
        reviewMatch: (matchId, playerId, review) => {
          const s = get();
          const m = s.matches.find((x) => x.id === matchId);
          const p = s.players.find((x) => x.id === playerId);
          if (!m || !p) return;
          const strokes = applyReview(p.strokes, review, m.score?.winnerId === playerId);
          const strokeHistory = [...p.strokeHistory, { date: now(), strokes }];
          set({
            matches: s.matches.map((x) => (x.id === matchId ? { ...x, reviews: { ...x.reviews, [playerId]: review } } : x)),
            players: s.players.map((x) => (x.id === playerId ? { ...x, strokes, strokeHistory } : x)),
          });
          sync(() => Promise.all([remote.reviewMatch(matchId, review), remote.updateProfile(playerId, { strokes, strokeHistory })]));
        },

        setLevel: (playerId, level, source) => {
          const s = get();
          const players = s.players.map((p) => (p.id === playerId ? { ...p, level, levelSource: source, rating: levelToRating(level) } : p));
          set({ players: recomputeRatings(players, s.matches) });
          if (playerId === s.me) sync(() => remote.setMyLevel(level, source));
        },
        addAssessment: (a) => {
          const row: LevelAssessment = { ...a, id: uid('as'), createdAt: now() };
          set((s) => ({ assessments: [...s.assessments, row] }));
          sync(() => remote.addAssessment(row, get().userId ?? 'unknown'));
        },
        resolveAssessment: (id, level, notes, strokes) => {
          const s = get();
          const a = s.assessments.find((x) => x.id === id);
          if (!a) return;
          set({ assessments: s.assessments.map((x) => (x.id === id ? { ...x, status: 'done', suggestedLevel: level, notes } : x)) });
          const players = get().players.map((p) => (p.id === a.playerId ? { ...p, level, levelSource: (a.method === 'video-ai' ? 'video-ai' : 'video-coach') as Player['levelSource'], rating: levelToRating(level) } : p));
          set({ players: recomputeRatings(players, get().matches) });
          if (strokes) {
            const p = get().players.find((x) => x.id === a.playerId)!;
            const merged = { ...p.strokes, ...strokes };
            set((st) => ({ players: st.players.map((x) => (x.id === a.playerId ? { ...x, strokes: merged, strokeHistory: [...x.strokeHistory, { date: now(), strokes: merged }] } : x)) }));
          }
          sync(() => remote.resolveAssessment(id, level, notes));
        },

        saveCourt: (c) => {
          set((s) => ({ courts: s.courts.some((x) => x.id === c.id) ? s.courts.map((x) => (x.id === c.id ? c : x)) : [...s.courts, c] }));
          sync(() => remote.saveCourt(c));
        },
        deleteCourt: (id) => {
          set((s) => ({ courts: s.courts.filter((c) => c.id !== id), players: s.players.map((p) => ({ ...p, courtPrefs: p.courtPrefs.filter((x) => x !== id) })) }));
          sync(() => remote.deleteCourt(id));
        },
        saveDivision: (d) => {
          set((s) => {
            const exists = s.divisions.some((x) => x.id === d.id);
            const divisions = exists ? s.divisions.map((x) => (x.id === d.id ? d : x)) : [...s.divisions, d];
            return { divisions, players: syncDivisionIds(s.players, divisions) };
          });
          sync(() => remote.saveDivisions([d]));
        },
        deleteDivision: (id) => {
          set((s) => {
            const divisions = s.divisions.filter((d) => d.id !== id);
            return { divisions, players: syncDivisionIds(s.players, divisions) };
          });
          sync(() => remote.deleteDivision(id));
        },
        setDivisionPlayers: (id, playerIds) => {
          set((s) => {
            const divisions = s.divisions.map((d) => (d.id === id ? {
              ...d, playerIds,
              ladder: d.format === 'ladder' ? [...(d.ladder ?? []).filter((x) => playerIds.includes(x)), ...playerIds.filter((x) => !(d.ladder ?? []).includes(x))] : d.ladder,
            } : d));
            return { divisions, players: syncDivisionIds(s.players, divisions) };
          });
          sync(() => remote.saveDivisions(get().divisions.filter((d) => d.id === id)));
        },
        generateDivisions: (size, format, region) => {
          const s = get();
          const season = s.divisions[0]?.season ?? `${new Date().getFullYear()} Season`;
          const created = autoDivisions(s.players, size, format, season, region);
          const divisions = [...s.divisions, ...created];
          set({ divisions, players: syncDivisionIds(s.players, divisions) });
          sync(() => remote.saveDivisions(created));
          return created;
        },

        payEntry: (divisionId, playerId) => {
          const s = get();
          const d = s.divisions.find((x) => x.id === divisionId)!;
          const existing = s.payments.find((p) => p.divisionId === divisionId && p.playerId === playerId && p.kind === 'entry');
          if (s.live) {
            // Real money is not collected in-app yet: record it as pending; an admin marks it paid on receipt.
            if (existing) return;
            const row: Payment = { id: uid('pay'), divisionId, playerId, amount: d.entryFee, kind: 'entry', status: 'pending', at: now() };
            set({ payments: [...s.payments, row] });
            sync(() => remote.insertPayments([row]));
            return;
          }
          if (existing) set({ payments: s.payments.map((p) => (p.id === existing.id ? { ...p, status: 'paid', at: now(), reference: `demo-${uid('tx')}` } : p)) });
          else set({ payments: [...s.payments, { id: uid('pay'), divisionId, playerId, amount: d.entryFee, kind: 'entry', status: 'paid', at: now(), reference: `demo-${uid('tx')}` }] });
        },
        markPayment: (id, status) => {
          set((s) => ({ payments: s.payments.map((p) => (p.id === id ? { ...p, status } : p)) }));
          sync(() => remote.markPayment(id, status));
        },
        addSponsor: (divisionId, name, amount) => {
          const row: Payment = { id: uid('pay'), divisionId, playerId: 'sponsor', amount, kind: 'sponsor', status: 'paid', at: now(), reference: name };
          set((s) => ({ payments: [...s.payments, row] }));
          sync(() => remote.insertPayments([row]));
        },
        recordPayouts: (divisionId, payouts) => {
          const rows: Payment[] = payouts.map((p) => ({ id: uid('pay'), divisionId, playerId: p.playerId, amount: p.amount, kind: 'payout', status: 'paid', at: now() }));
          set((s) => ({ payments: [...s.payments, ...rows] }));
          sync(() => remote.insertPayments(rows));
        },

        addFeedback: (f) => {
          const row: Feedback = { ...f, id: uid('f'), createdAt: now(), status: 'new', upvotes: [] };
          set((s) => ({ feedback: [row, ...s.feedback] }));
          sync(() => remote.addFeedback(row));
        },
        upvoteFeedback: (id, playerId) => {
          set((s) => ({
            feedback: s.feedback.map((f) => (f.id === id ? { ...f, upvotes: f.upvotes.includes(playerId) ? f.upvotes.filter((x) => x !== playerId) : [...f.upvotes, playerId] } : f)),
          }));
          sync(() => remote.toggleUpvote(id));
        },
        setFeedbackStatus: (id, status) => {
          set((s) => ({ feedback: s.feedback.map((f) => (f.id === id ? { ...f, status } : f)) }));
          sync(() => remote.setFeedbackStatus(id, status));
        },
        rateIdea: (id, playerId, stars) => {
          set((s) => ({ ideas: s.ideas.map((i) => (i.id === id ? { ...i, ratings: { ...i.ratings, [playerId]: stars } } : i)) }));
          sync(() => remote.rateIdea(id, playerId, stars));
        },
        addIdea: (title, summary, audience, by) => {
          const id = uid('i');
          set((s) => ({
            ideas: [...s.ideas, { id, title, summary, audience, reach: 5, impact: 5, confidence: 3, effort: 5, ratings: { [by]: 5 }, proposedBy: by }],
          }));
          sync(() => remote.addIdea(id, title, summary, audience, by).then(() => remote.rateIdea(id, by, 5)));
        },

        refreshWeather: async () => {
          const results = await Promise.allSettled(get().courts.filter((c) => !c.indoor).map(fetchForecast));
          set((s) => ({ weatherVersion: s.weatherVersion + 1 }));
          return results.some((r) => r.status === 'fulfilled');
        },
        resetDemo: () => {
          if (get().live) return;
          set({ ...demoState(), onboarded: get().onboarded });
        },
      };
    },
    {
      name: 'courtmatch-v1',
      version: 2,
      storage: createJSONStorage(() => AsyncStorage),
      // v1 → v2 added live/userId; older saved demo data stays usable.
      migrate: (persisted) => ({ live: false, ...(persisted as object) }) as AppState & Actions,
      partialize: (s) => {
        const { weatherVersion: _w, ...rest } = s;
        return Object.fromEntries(Object.entries(rest).filter(([, v]) => typeof v !== 'function')) as Partial<AppState>;
      },
    },
  ),
);

// ---------- selectors ----------
export const usePlayer = (id: string | undefined) => useApp((s) => s.players.find((p) => p.id === id));
export const useMe = () => useApp((s) => s.players.find((p) => p.id === s.me)!);
export const useCourt = (id: string | undefined) => useApp((s) => s.courts.find((c) => c.id === id));
export const opponentOf = (m: Match, me: string) => (m.playerA === me ? m.playerB : m.playerA);
/** Regions in use (from courts and players), so admins aren't limited to fixed names. */
export const useRegions = () => {
  const courts = useApp((s) => s.courts);
  const players = useApp((s) => s.players);
  const set = new Set<string>([...courts.map((c) => c.region), ...players.map((p) => p.region)].filter(Boolean));
  return set.size ? [...set].sort() : ['North', 'South'];
};
