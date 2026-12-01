/**
 * Server sync for live mode. Reads go through loadAll()/reloadTable(); writes are
 * plain table writes where security rules allow it, and RPCs (database functions)
 * for anything involving other players.
 */
import type { RealtimeChannel } from '@supabase/supabase-js';
import { db, supabaseUrl } from './supabase';
import { fromRow, toRow } from './rowmap';
import type {
  AvailabilitySlot, Court, Division, Feedback, LevelAssessment, Match, Payment, Player, ReplacementOffer, SetScore, Stroke,
} from './types';
import { addDays, weekStartOf } from './time';

async function q<T>(p: PromiseLike<{ data: T | null; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(error.message);
  return data as T;
}

export const TABLES = ['players', 'courts', 'divisions', 'availability', 'matches', 'offers', 'open_courts', 'payments', 'feedback', 'ideas', 'idea_ratings', 'assessments'] as const;
export type Table = (typeof TABLES)[number];

/** Loads one table and returns the store slice it maps to. */
export async function reloadTable(t: Table): Promise<Record<string, unknown>> {
  const c = db();
  switch (t) {
    case 'players': {
      const [players, divisions] = await Promise.all([q(c.from('players').select('*')), q(c.from('divisions').select('id, player_ids'))]);
      return {
        players: (players as any[]).map((r) => {
          const p = fromRow.player(r);
          p.divisionIds = (divisions as any[]).filter((d) => (d.player_ids ?? []).includes(p.id)).map((d) => d.id);
          return p;
        }),
      };
    }
    case 'courts': return { courts: (await q(c.from('courts').select('*').order('name')) as any[]).map(fromRow.court) };
    case 'divisions': return { divisions: (await q(c.from('divisions').select('*').order('min_level')) as any[]).map(fromRow.division) };
    case 'availability': {
      const from = addDays(weekStartOf(new Date()), -14);
      return { availability: (await q(c.from('availability').select('*').gte('week_start', from)) as any[]).map(fromRow.slot) };
    }
    case 'matches': return { matches: (await q(c.from('matches').select('*').order('start')) as any[]).map(fromRow.match) };
    case 'offers': return { offers: (await q(c.from('offers').select('*')) as any[]).map(fromRow.offer) };
    case 'open_courts': return { openCourts: (await q(c.from('open_courts').select('*')) as any[]).map(fromRow.openCourt) };
    case 'payments': return { payments: (await q(c.from('payments').select('*')) as any[]).map(fromRow.payment) };
    case 'feedback': return { feedback: (await q(c.from('feedback').select('*').order('created_at', { ascending: false })) as any[]).map(fromRow.feedback) };
    case 'ideas':
    case 'idea_ratings': {
      const [ideas, ratings] = await Promise.all([q(c.from('ideas').select('*')), q(c.from('idea_ratings').select('*'))]);
      return { ideas: (ideas as any[]).map((r) => fromRow.idea(r, ratings as any[])) };
    }
    case 'assessments': return { assessments: (await q(c.from('assessments').select('*')) as any[]).map(fromRow.assessment) };
  }
}

export async function loadAll(): Promise<Record<string, unknown>> {
  const unique: Table[] = TABLES.filter((t) => t !== 'idea_ratings');
  const parts = await Promise.all(unique.map(reloadTable));
  return Object.assign({}, ...parts);
}

/** Realtime: reload a table shortly after any change to it. */
export function subscribe(onSlice: (slice: Record<string, unknown>) => void, onError: (e: Error) => void): () => void {
  const pending = new Set<Table>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const flush = () => {
    const tables = [...pending];
    pending.clear();
    timer = null;
    for (const t of tables) reloadTable(t).then(onSlice).catch(onError);
  };
  let ch: RealtimeChannel = db().channel('league');
  for (const t of TABLES) {
    ch = ch.on('postgres_changes', { event: '*', schema: 'public', table: t }, () => {
      pending.add(t === 'divisions' ? 'divisions' : t);
      if (t === 'divisions') pending.add('players'); // division membership lives on players in the app
      if (!timer) timer = setTimeout(flush, 400);
    });
  }
  ch.subscribe();
  return () => { db().removeChannel(ch); };
}

const rpc = (fn: string, args: Record<string, unknown>) => q(db().rpc(fn, args));

export const remote = {
  updateProfile: (id: string, patch: Partial<Player>) => {
    const row = toRow.playerProfile(patch);
    if (patch.isAdmin !== undefined) row.is_admin = patch.isAdmin; // only admins may (enforced by trigger)
    return Object.keys(row).length ? q(db().from('players').update(row).eq('id', id)) : Promise.resolve(null);
  },
  setOnboarded: (id: string) => q(db().from('players').update({ onboarded: true }).eq('id', id)),
  setMyLevel: (level: number, source: string) => rpc('set_my_level', { p_level: level, p_source: source }),
  setPushToken: (id: string, token: string | null) => q(db().from('players').update({ push_token: token }).eq('id', id)),

  upsertSlots: (slots: AvailabilitySlot[]) => (slots.length ? q(db().from('availability').upsert(slots.map(toRow.slot))) : Promise.resolve(null)),
  deleteSlot: (id: string) => q(db().from('availability').delete().eq('id', id)),

  insertMatches: (ms: Match[]) => (ms.length ? q(db().from('matches').insert(ms.map(toRow.newMatch))) : Promise.resolve(null)),
  confirmMatch: (id: string) => rpc('confirm_match', { p_match: id }),
  cancelMatch: (id: string, reason: string) => rpc('cancel_match', { p_match: id, p_reason: reason }),
  voidMatch: (id: string, reason: string) => rpc('void_match', { p_match: id, p_reason: reason }),
  startOffer: (o: ReplacementOffer) => rpc('start_offer', { p_id: o.id, p_match: o.originalMatchId, p_mode: o.mode, p_candidates: o.candidates, p_expires: o.expiresAt }),
  respondOffer: (offerId: string, accept: boolean, newMatchId: string) =>
    rpc('respond_offer', { p_offer: offerId, p_accept: accept, p_new_match: newMatchId }) as Promise<'accepted' | 'declined' | 'closed' | 'not-invited'>,
  postOpenCourt: (id: string, matchId: string, forPlayer: string) => rpc('post_open_court', { p_id: id, p_match: matchId, p_for: forPlayer }),
  claimOpenCourt: (id: string, newMatchId: string) => rpc('claim_open_court', { p_id: id, p_new_match: newMatchId }) as Promise<'claimed' | 'taken' | 'own'>,

  submitScore: (id: string, sets: SetScore[], outcome: string, winnerId: string) => rpc('submit_score', { p_match: id, p_sets: sets, p_outcome: outcome, p_winner: winnerId }),
  confirmScore: (id: string) => rpc('confirm_score', { p_match: id }),
  disputeScore: (id: string, reason: string, sets?: SetScore[]) => rpc('dispute_score', { p_match: id, p_reason: reason, p_sets: sets ?? null }),
  resolveDispute: (id: string, sets: SetScore[], winnerId: string, note: string) => rpc('resolve_dispute', { p_match: id, p_sets: sets, p_winner: winnerId, p_note: note }),
  reviewMatch: (id: string, review: Partial<Record<Stroke, -1 | 0 | 1>>) => rpc('review_match', { p_match: id, p_review: review }),

  saveCourt: (c: Court) => q(db().from('courts').upsert(toRow.court(c))),
  deleteCourt: (id: string) => q(db().from('courts').delete().eq('id', id)),
  saveDivisions: (ds: Division[]) => q(db().from('divisions').upsert(ds.map(toRow.division))),
  deleteDivision: (id: string) => q(db().from('divisions').delete().eq('id', id)),

  insertPayments: (ps: Payment[]) => q(db().from('payments').insert(ps.map(toRow.payment))),
  markPayment: (id: string, status: Payment['status']) => q(db().from('payments').update({ status }).eq('id', id)),

  addFeedback: (f: Feedback) => q(db().from('feedback').insert({ id: f.id, player_id: f.playerId, kind: f.kind, screen: f.screen ?? null, text: f.text })),
  toggleUpvote: (id: string) => rpc('toggle_upvote', { p_feedback: id }),
  setFeedbackStatus: (id: string, status: Feedback['status']) => q(db().from('feedback').update({ status }).eq('id', id)),
  rateIdea: (ideaId: string, playerId: string, stars: number) => q(db().from('idea_ratings').upsert({ idea_id: ideaId, player_id: playerId, stars })),
  addIdea: (id: string, title: string, summary: string, audience: string, by: string) =>
    q(db().from('ideas').insert({ id, title, summary, audience, proposed_by: by })),

  addAssessment: async (a: LevelAssessment, userId: string) => {
    let path: string | null = null;
    if (a.videoUri && !a.videoUri.startsWith('storage:')) {
      const blob = await (await fetch(a.videoUri)).blob();
      const ext = (blob.type.split('/')[1] ?? 'mp4').replace('quicktime', 'mov');
      path = `${userId}/${a.id}.${ext}`;
      const { error } = await db().storage.from('videos').upload(path, blob, { contentType: blob.type || 'video/mp4' });
      if (error) throw new Error(`Video upload failed: ${error.message}`);
    }
    return q(db().from('assessments').insert({
      id: a.id, player_id: a.playerId, video_path: path ? `storage:videos/${path}` : null, stroke_shown: a.strokeShown ?? null,
      method: a.method, status: a.status, suggested_level: a.suggestedLevel ?? null, results: a.results ?? null,
    }));
  },
  resolveAssessment: (id: string, level: number, notes: string) => rpc('resolve_assessment', { p_id: id, p_level: level, p_notes: notes }),
  /** Signed, short-lived URL for a stored video (coach review). */
  videoUrl: async (stored: string) => {
    if (!stored.startsWith('storage:videos/')) return stored;
    const { data, error } = await db().storage.from('videos').createSignedUrl(stored.slice('storage:videos/'.length), 3600);
    if (error) throw new Error(error.message);
    return data.signedUrl;
  },

  runWeeklySchedule: async (weekStart: string, divisionId?: string) => {
    const { data, error } = await db().functions.invoke('weekly-schedule', { body: { weekStart, divisionId } });
    if (error) throw new Error(error.message);
    return data as { created: number };
  },

  /** Sends recorded audio to the transcribe Edge Function. */
  transcribe: async (uri: string, lang = 'en'): Promise<string> => {
    const { data: s } = await db().auth.getSession();
    if (!s.session) throw new Error('Sign in to use voice input.');
    const form = new FormData();
    const blob = await (await fetch(uri)).blob();
    const ext = blob.type.includes('webm') ? 'webm' : blob.type.includes('wav') ? 'wav' : 'm4a';
    // React Native's FormData accepts {uri,name,type}; browsers need a Blob.
    if (typeof document !== 'undefined') form.append('file', blob, `speech.${ext}`);
    else form.append('file', { uri, name: `speech.${ext}`, type: blob.type || 'audio/m4a' } as unknown as Blob);
    form.append('lang', lang);
    const res = await fetch(`${supabaseUrl}/functions/v1/transcribe`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${s.session.access_token}` },
      body: form,
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error ?? `Transcription failed (${res.status})`);
    return body.text as string;
  },
};
