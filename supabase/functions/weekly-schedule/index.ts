// Proposes next week's matches for every division using the app's own matching
// engine (src/lib/matching.ts, copied to ./lib). Called by pg_cron on Sundays
// with the service-role key; an admin can also trigger it from the app.
import { createClient } from 'npm:@supabase/supabase-js@2.120.0';
import { fromRow } from './lib/rowmap.ts';
import { proposeWeek } from './lib/matching.ts';
import { addDays, uid, weekStartOf } from './lib/time.ts';
import { fetchForecast } from './lib/weather.ts';

Deno.serve(async (req) => {
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const url = Deno.env.get('SUPABASE_URL')!;
  const auth = req.headers.get('Authorization') ?? '';
  const db = createClient(url, serviceKey);

  // Allow the cron (service key) or a signed-in admin.
  if (auth !== `Bearer ${serviceKey}`) {
    const user = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
    const { data } = await user.rpc('is_admin');
    if (data !== true) return new Response('Admins only', { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const weekStart: string = body.weekStart ?? addDays(weekStartOf(new Date()), 7);

  const [players, courts, divisions, availability, matches] = await Promise.all([
    db.from('players').select('*'), db.from('courts').select('*'), db.from('divisions').select('*'),
    db.from('availability').select('*').gte('week_start', addDays(weekStart, -7)),
    db.from('matches').select('*').gte('start', new Date(Date.now() - 120 * 86400000).toISOString()),
  ]);
  for (const r of [players, courts, divisions, availability, matches]) if (r.error) return new Response(r.error.message, { status: 500 });

  // The engine works in "wall-clock" time. The server runs in UTC, so shift real
  // instants into the league's local wall clock and back again afterwards.
  const tz = Deno.env.get('LEAGUE_TIMEZONE') ?? 'UTC';
  const data = {
    players: players.data!.map(fromRow.player),
    courts: courts.data!.map(fromRow.court),
    divisions: divisions.data!.map(fromRow.division),
    availability: availability.data!.map(fromRow.slot),
    matches: matches.data!.map(fromRow.match).map((m) => ({ ...m, start: toWall(new Date(m.start), tz).toISOString() })),
  };
  for (const p of data.players) p.divisionIds = data.divisions.filter((d) => d.playerIds.includes(p.id)).map((d) => d.id);
  // Warm the weather cache so bad-weather slots score lower.
  await Promise.allSettled(data.courts.filter((c) => !c.indoor).map(fetchForecast));

  const proposals = divisionsToRun(body.divisionId, data.divisions.map((d) => d.id))
    .flatMap((id) => proposeWeek(data, weekStart, id, toWall(new Date(), tz)));
  if (!proposals.length) return Response.json({ weekStart, created: 0 });

  const rows = proposals.map((p) => ({
    id: uid('m'), division_id: p.divisionId, player_a: p.playerA, player_b: p.playerB, court_id: p.courtId,
    start: fromWall(p.start, tz).toISOString(), duration_min: p.durationMin, status: 'proposed', confirmations: {}, created_via: 'auto',
  }));
  const { error } = await db.from('matches').insert(rows);
  if (error) return new Response(error.message, { status: 500 });
  return Response.json({ weekStart, created: rows.length });
});

function divisionsToRun(one: string | undefined, all: string[]) {
  return one ? all.filter((d) => d === one) : all;
}

/** Offset (ms) of `tz` from UTC at instant `d`. */
function tzOffset(d: Date, tz: string): number {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(d).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return asUtc - Math.floor(d.getTime() / 1000) * 1000;
}
/** Real instant → Date whose UTC fields show the league's local wall-clock time. */
function toWall(d: Date, tz: string): Date {
  return new Date(d.getTime() + tzOffset(d, tz));
}
/** Inverse of toWall (handles DST by re-checking the offset at the result). */
function fromWall(wall: Date, tz: string): Date {
  const guess = new Date(wall.getTime() - tzOffset(wall, tz));
  return new Date(wall.getTime() - tzOffset(guess, tz));
}
