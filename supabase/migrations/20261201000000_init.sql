-- CourtMatch schema: one league per Supabase project.
-- Ids are text so the app can create rows optimistically with its own ids.
-- Security model:
--   * every signed-in player can read league data (needed for matching & rankings)
--   * players write only their own rows; admins manage courts/divisions/payments
--   * multi-party actions (accepting an invitation, confirming a score, cancelling)
--     go through SECURITY DEFINER functions that check who is calling.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- tables

create table public.players (
  id text primary key,
  user_id uuid unique references auth.users (id) on delete cascade,
  name text not null default 'New player',
  level numeric(3,2) not null default 3.5,
  level_source text not null default 'self',
  rating int not null default 1500,
  rating_history jsonb not null default '[]',
  region text not null default 'South',
  section text not null default 'Metro',
  court_prefs text[] not null default '{}',
  strokes jsonb not null default '{"serve":5,"return":5,"forehand":5,"backhand":5,"volley":5,"overhead":5,"movement":5,"mental":5}',
  stroke_history jsonb not null default '[]',
  standby boolean not null default true,
  reliability int not null default 100,
  max_matches_per_week int not null default 1,
  is_admin boolean not null default false,
  onboarded boolean not null default false,
  color text not null default '#2E7D32',
  push_token text,
  created_at timestamptz not null default now()
);

create table public.courts (
  id text primary key,
  name text not null,
  aliases text[] not null default '{}',
  lat double precision not null default 0,
  lon double precision not null default 0,
  surface text not null default 'hard' check (surface in ('hard','clay','grass','carpet')),
  indoor boolean not null default false,
  region text not null default 'South'
);

create table public.divisions (
  id text primary key,
  name text not null,
  min_level numeric(3,2) not null,
  max_level numeric(3,2) not null,
  region text not null default 'All',
  format text not null check (format in ('round-robin','ladder','box')),
  player_ids text[] not null default '{}',
  ladder text[],
  season text not null default '',
  entry_fee numeric(10,2) not null default 0,
  currency text not null default 'USD',
  sponsor_amount numeric(10,2) not null default 0,
  prize_split int[] not null default '{50,30,20}',
  matches_per_week int not null default 1
);

create table public.availability (
  id text primary key,
  player_id text not null references public.players (id) on delete cascade,
  week_start date not null,
  day int not null check (day between 0 and 6),
  start_min int not null check (start_min between 0 and 1440),
  end_min int not null check (end_min between 0 and 1440 and end_min > start_min),
  court_ids text[] not null default '{}',
  status text not null default 'proposed' check (status in ('proposed','confirmed','declined')),
  source text not null default 'manual'
);
create index on public.availability (week_start);
create index on public.availability (player_id);

create table public.matches (
  id text primary key,
  division_id text not null default '',
  player_a text not null references public.players (id),
  player_b text not null references public.players (id),
  court_id text not null,
  start timestamptz not null,
  duration_min int not null default 90,
  status text not null default 'proposed' check (status in ('proposed','confirmed','cancelled','completed','disputed')),
  confirmations jsonb not null default '{}',
  score jsonb,
  dispute jsonb,
  created_via text not null default 'manual',
  replaces_match_id text,
  cancelled_by text,
  cancel_reason text,
  late_cancel boolean,
  reviews jsonb not null default '{}',
  created_at timestamptz not null default now(),
  check (player_a <> player_b)
);
create index on public.matches (start);
create index on public.matches (player_a);
create index on public.matches (player_b);

create table public.offers (
  id text primary key,
  original_match_id text not null references public.matches (id) on delete cascade,
  mode text not null check (mode in ('broadcast','cascade','standby-auto')),
  candidates text[] not null,
  cursor int not null default 0,
  declined text[] not null default '{}',
  accepted_by text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  status text not null default 'open' check (status in ('open','filled','expired'))
);

create table public.open_courts (
  id text primary key,
  court_id text not null,
  start timestamptz not null,
  duration_min int not null,
  posted_by text not null references public.players (id),
  min_level numeric(3,2) not null,
  max_level numeric(3,2) not null,
  claimed_by text
);

create table public.payments (
  id text primary key,
  division_id text not null references public.divisions (id) on delete cascade,
  player_id text not null, -- a player id or 'sponsor'
  amount numeric(10,2) not null check (amount >= 0),
  kind text not null check (kind in ('entry','sponsor','payout','refund')),
  status text not null default 'pending' check (status in ('pending','paid','failed')),
  at timestamptz not null default now(),
  reference text
);

create table public.feedback (
  id text primary key,
  player_id text not null references public.players (id) on delete cascade,
  kind text not null,
  screen text,
  text text not null,
  created_at timestamptz not null default now(),
  status text not null default 'new' check (status in ('new','planned','done','wontfix')),
  upvotes text[] not null default '{}'
);

create table public.ideas (
  id text primary key,
  title text not null,
  summary text not null,
  audience text not null,
  reach int not null default 5,
  impact int not null default 5,
  confidence int not null default 3,
  effort int not null default 5,
  proposed_by text not null default 'team'
);

create table public.idea_ratings (
  idea_id text not null references public.ideas (id) on delete cascade,
  player_id text not null references public.players (id) on delete cascade,
  stars int not null check (stars between 1 and 5),
  primary key (idea_id, player_id)
);

create table public.assessments (
  id text primary key,
  player_id text not null references public.players (id) on delete cascade,
  video_path text,
  stroke_shown text,
  method text not null,
  status text not null default 'pending' check (status in ('pending','done')),
  suggested_level numeric(3,2),
  notes text,
  results jsonb,
  created_at timestamptz not null default now()
);

-- Outbox for push notifications, drained by the send-push Edge Function.
create table public.notifications (
  id bigint generated always as identity primary key,
  player_id text not null references public.players (id) on delete cascade,
  title text not null,
  body text not null,
  data jsonb not null default '{}',
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  error text
);

-- ---------------------------------------------------------------- helpers

create or replace function public.current_player_id() returns text
language sql stable security definer set search_path = public as $$
  select id from public.players where user_id = auth.uid()
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from public.players where user_id = auth.uid()), false)
$$;

create or replace function public.notify(p_player text, p_title text, p_body text, p_data jsonb default '{}')
returns void language sql security definer set search_path = public as $$
  insert into public.notifications (player_id, title, body, data) values (p_player, p_title, p_body, p_data)
$$;
revoke execute on function public.notify(text, text, text, jsonb) from public, anon, authenticated;

create or replace function public.player_name(p text) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select name from public.players where id = p), 'Someone')
$$;

create or replace function public.cancelled_by_me(p_match text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.matches where id = p_match and status = 'cancelled' and cancelled_by = public.current_player_id())
$$;

-- New sign-up → player row. The very first player becomes the league admin.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  colors text[] := array['#2E7D32','#1565C0','#AD1457','#EF6C00','#6A1B9A','#00838F','#5D4037','#C62828','#283593','#558B2F'];
begin
  insert into public.players (id, user_id, name, is_admin, color)
  values (
    'p_' || replace(new.id::text, '-', ''),
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'name', ''), split_part(coalesce(new.email, 'player'), '@', 1)),
    not exists (select 1 from public.players where is_admin),
    colors[1 + floor(random() * array_length(colors, 1))::int]
  );
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

-- Players may edit their profile but not their rating, reliability or admin flag.
create or replace function public.protect_player_columns() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if current_setting('courtmatch.internal', true) = 'on' or public.is_admin() then
    return new;
  end if;
  new.id := old.id;
  new.user_id := old.user_id;
  new.rating := old.rating;
  new.rating_history := old.rating_history;
  new.reliability := old.reliability;
  new.is_admin := old.is_admin;
  return new;
end $$;
create trigger protect_player_columns before update on public.players
for each row execute function public.protect_player_columns();

-- ---------------------------------------------------------------- ratings (mirror of src/lib/rating.ts)

create or replace function public.recompute_ratings() returns void
language plpgsql security definer set search_path = public as $$
declare
  m record; ra numeric; rb numeric; ga int; gb int; share numeric; mov numeric; ea numeric; delta numeric; a_won boolean;
begin
  perform set_config('courtmatch.internal', 'on', true);
  create temp table if not exists _r (id text primary key, rating numeric, hist jsonb) on commit drop;
  truncate _r;
  insert into _r select id, round(1500 + (level - 3.5) * 400), '[]'::jsonb from players;
  for m in
    select * from matches
    where status = 'completed' and score is not null and coalesce(score ->> 'outcome', 'normal') <> 'walkover'
    order by start
  loop
    select rating into ra from _r where id = m.player_a;
    select rating into rb from _r where id = m.player_b;
    continue when ra is null or rb is null;
    select coalesce(sum((s ->> 'a')::int), 0), coalesce(sum((s ->> 'b')::int), 0) into ga, gb
      from jsonb_array_elements(m.score -> 'sets') s;
    a_won := (m.score ->> 'winnerId') = m.player_a;
    share := case when ga + gb > 0 then (case when a_won then ga else gb end)::numeric / (ga + gb) else 0.6 end;
    mov := 0.75 + least(0.5, greatest(0, (share - 0.5) * 1.5));
    ea := 1 / (1 + power(10, (rb - ra) / 400));
    delta := 32 * mov * ((case when a_won then 1 else 0 end) - ea);
    ra := round(ra + delta); rb := round(rb - delta);
    update _r set rating = ra, hist = hist || jsonb_build_object('date', m.start, 'rating', ra, 'matchId', m.id) where id = m.player_a;
    update _r set rating = rb, hist = hist || jsonb_build_object('date', m.start, 'rating', rb, 'matchId', m.id) where id = m.player_b;
  end loop;
  update players p set rating = r.rating::int, rating_history = r.hist from _r r where r.id = p.id
    and (p.rating is distinct from r.rating::int or p.rating_history is distinct from r.hist);
  perform set_config('courtmatch.internal', 'off', true);
end $$;
revoke execute on function public.recompute_ratings() from public, anon, authenticated;

-- ---------------------------------------------------------------- match lifecycle RPCs

create or replace function public._my_match(p_match text) returns public.matches
language plpgsql security definer set search_path = public as $$
declare m matches; me text := current_player_id();
begin
  select * into m from matches where id = p_match for update;
  if m.id is null then raise exception 'Match not found'; end if;
  if me is null or (me not in (m.player_a, m.player_b) and not is_admin()) then
    raise exception 'Not your match';
  end if;
  return m;
end $$;
revoke execute on function public._my_match(text) from public, anon, authenticated;

create or replace function public.confirm_match(p_match text) returns void
language plpgsql security definer set search_path = public as $$
declare m matches := _my_match(p_match); me text := current_player_id(); c jsonb;
begin
  c := m.confirmations || jsonb_build_object(me, true);
  update matches set confirmations = c,
    status = case when status = 'proposed' and (c ? player_a) and (c ? player_b) then 'confirmed' else status end
  where id = m.id;
  perform notify(case when me = m.player_a then m.player_b else m.player_a end,
    'Match confirmed', player_name(me) || ' confirmed your match.', jsonb_build_object('matchId', m.id));
end $$;

create or replace function public.cancel_match(p_match text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare m matches := _my_match(p_match); me text := current_player_id(); h numeric; pen int := 0;
begin
  if m.status in ('completed', 'cancelled') then raise exception 'Match can no longer be cancelled'; end if;
  h := extract(epoch from (m.start - now())) / 3600;
  if m.status = 'confirmed' then
    pen := case when h >= 48 then 0 when h >= 24 then 2 when h >= 3 then 5 else 10 end;
  end if;
  update matches set status = 'cancelled', cancelled_by = me, cancel_reason = p_reason, late_cancel = h < 24 where id = m.id;
  if pen > 0 then
    perform set_config('courtmatch.internal', 'on', true);
    update players set reliability = greatest(0, reliability - pen) where id = me;
    perform set_config('courtmatch.internal', 'off', true);
  end if;
  perform notify(case when me = m.player_a then m.player_b else m.player_a end,
    'Match cancelled', player_name(me) || ' cancelled: ' || coalesce(p_reason, '') || '. Tap for alternatives.', jsonb_build_object('matchId', m.id));
end $$;

create or replace function public.submit_score(p_match text, p_sets jsonb, p_outcome text, p_winner text) returns void
language plpgsql security definer set search_path = public as $$
declare m matches := _my_match(p_match); me text := current_player_id(); hist jsonb := '[]';
begin
  if p_winner not in (m.player_a, m.player_b) then raise exception 'Winner must be one of the players'; end if;
  if p_outcome not in ('normal', 'retired', 'walkover') then raise exception 'Bad outcome'; end if;
  if m.status not in ('confirmed', 'completed', 'disputed') then raise exception 'Match is not confirmed'; end if;
  if m.score is not null then
    hist := coalesce(m.score -> 'history', '[]') || jsonb_build_object('sets', m.score -> 'sets', 'winnerId', m.score -> 'winnerId',
      'by', m.score -> 'submittedBy', 'at', m.score -> 'submittedAt', 'note', 'modified');
  end if;
  update matches set status = 'completed', dispute = null,
    score = jsonb_build_object('sets', p_sets, 'winnerId', p_winner, 'outcome', p_outcome, 'submittedBy', me, 'submittedAt', now(), 'history', hist)
  where id = m.id;
  perform recompute_ratings();
  perform notify(case when me = m.player_a then m.player_b else m.player_a end,
    'Confirm the score', player_name(me) || ' submitted a score. Confirm or dispute it.', jsonb_build_object('matchId', m.id));
end $$;

create or replace function public.confirm_score(p_match text) returns void
language plpgsql security definer set search_path = public as $$
declare m matches := _my_match(p_match); me text := current_player_id(); d divisions; loser text; wi int; li int; lad text[];
begin
  if m.score is null then raise exception 'No score to confirm'; end if;
  if m.score ->> 'submittedBy' = me and not is_admin() then raise exception 'Your opponent has to confirm'; end if;
  update matches set score = score || jsonb_build_object('confirmedBy', me) where id = m.id;
  select * into d from divisions where id = m.division_id for update;
  if d.format = 'ladder' and d.ladder is not null then
    loser := case when m.score ->> 'winnerId' = m.player_a then m.player_b else m.player_a end;
    wi := array_position(d.ladder, m.score ->> 'winnerId');
    li := array_position(d.ladder, loser);
    if wi is not null and li is not null and wi > li then
      lad := array_remove(d.ladder, m.score ->> 'winnerId');
      lad := lad[1:li - 1] || array[m.score ->> 'winnerId'] || lad[li:];
      update divisions set ladder = lad where id = d.id;
    end if;
  end if;
  perform recompute_ratings();
end $$;

create or replace function public.dispute_score(p_match text, p_reason text, p_sets jsonb default null) returns void
language plpgsql security definer set search_path = public as $$
declare m matches := _my_match(p_match); me text := current_player_id(); a record;
begin
  update matches set status = 'disputed',
    dispute = jsonb_build_object('by', me, 'reason', p_reason, 'proposedSets', p_sets, 'status', 'open', 'createdAt', now())
  where id = m.id;
  perform recompute_ratings();
  for a in select id from players where is_admin loop
    perform notify(a.id, 'Score disputed', player_name(me) || ' disputed a score.', jsonb_build_object('matchId', m.id));
  end loop;
end $$;

create or replace function public.resolve_dispute(p_match text, p_sets jsonb, p_winner text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare m matches; me text := current_player_id(); hist jsonb;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  select * into m from matches where id = p_match for update;
  hist := coalesce(m.score -> 'history', '[]');
  if m.score is not null then
    hist := hist || jsonb_build_object('sets', m.score -> 'sets', 'winnerId', m.score -> 'winnerId', 'by', m.score -> 'submittedBy',
      'at', m.score -> 'submittedAt', 'note', 'before dispute resolution');
  end if;
  update matches set status = 'completed',
    dispute = case when dispute is null then null else dispute || jsonb_build_object('status', 'resolved', 'resolution', p_note) end,
    score = jsonb_build_object('sets', p_sets, 'winnerId', p_winner, 'outcome', 'normal', 'submittedBy', me,
      'submittedAt', now(), 'confirmedBy', me, 'history', hist)
  where id = p_match;
  perform recompute_ratings();
  perform notify(m.player_a, 'Dispute resolved', p_note, jsonb_build_object('matchId', m.id));
  perform notify(m.player_b, 'Dispute resolved', p_note, jsonb_build_object('matchId', m.id));
end $$;

create or replace function public.void_match(p_match text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  update matches set status = 'cancelled', cancel_reason = p_reason, cancelled_by = current_player_id() where id = p_match;
  perform recompute_ratings();
end $$;

create or replace function public.review_match(p_match text, p_review jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare m matches := _my_match(p_match);
begin
  update matches set reviews = reviews || jsonb_build_object(current_player_id(), p_review) where id = m.id;
end $$;

-- ---------------------------------------------------------------- replacements

create or replace function public.start_offer(p_id text, p_match text, p_mode text, p_candidates text[], p_expires timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare m matches := _my_match(p_match); c text; remaining text;
begin
  if m.status <> 'cancelled' then raise exception 'Cancel the match first'; end if;
  remaining := case when m.cancelled_by = m.player_a then m.player_b else m.player_a end;
  update offers set status = 'expired' where original_match_id = m.id and status = 'open';
  insert into offers (id, original_match_id, mode, candidates, expires_at) values (p_id, m.id, p_mode, p_candidates, p_expires);
  foreach c in array (case when p_mode = 'cascade' then p_candidates[1:1] else p_candidates end) loop
    perform notify(c, 'Play today? 🎾', player_name(remaining) || ' needs an opponent at ' || to_char(m.start, 'Dy HH24:MI') ||
      case when p_mode = 'broadcast' then '. First to accept plays!' else '.' end, jsonb_build_object('offerId', p_id));
  end loop;
end $$;

-- Atomic: the row lock means only the first acceptance wins.
create or replace function public.respond_offer(p_offer text, p_accept boolean, p_new_match text) returns text
language plpgsql security definer set search_path = public as $$
declare o offers; m matches; me text := current_player_id(); invited text[]; remaining text; nxt text;
begin
  select * into o from offers where id = p_offer for update;
  if o.id is null or o.status <> 'open' or o.expires_at < now() then return 'closed'; end if;
  invited := case when o.mode = 'cascade' then o.candidates[o.cursor + 1:o.cursor + 1]
    else array(select x from unnest(o.candidates) x where not x = any(o.declined)) end;
  if not me = any(invited) then return 'not-invited'; end if;
  select * into m from matches where id = o.original_match_id;
  remaining := case when m.cancelled_by = m.player_a then m.player_b else m.player_a end;
  if p_accept then
    update offers set status = 'filled', accepted_by = me where id = o.id;
    insert into matches (id, division_id, player_a, player_b, court_id, start, duration_min, status, confirmations, created_via, replaces_match_id)
    values (p_new_match, m.division_id, remaining, me, m.court_id, m.start, m.duration_min, 'confirmed',
      jsonb_build_object(remaining, true, me, true), 'replacement', m.id);
    perform notify(remaining, 'New opponent found ✅', player_name(me) || ' will play you at the same time and court.', jsonb_build_object('matchId', p_new_match));
    return 'accepted';
  end if;
  if o.mode = 'cascade' then
    update offers set declined = declined || me, cursor = cursor + 1,
      status = case when cursor + 1 >= array_length(candidates, 1) then 'expired' else 'open' end
    where id = o.id returning candidates[cursor + 1] into nxt;
    if nxt is not null then
      perform notify(nxt, 'Play today? 🎾', player_name(remaining) || ' needs an opponent.', jsonb_build_object('offerId', o.id));
    end if;
  else
    update offers set declined = declined || me,
      status = case when cardinality(declined) + 1 >= cardinality(candidates) then 'expired' else 'open' end
    where id = o.id;
  end if;
  return 'declined';
end $$;

-- Cascade timeouts and expiry; scheduled every 5 minutes with pg_cron (see setup).
create or replace function public.advance_offers() returns void
language plpgsql security definer set search_path = public as $$
declare o offers; m matches; per interval; nxt text;
begin
  update offers set status = 'expired' where status = 'open' and expires_at < now();
  for o in select * from offers where status = 'open' and mode = 'cascade' loop
    select * into m from matches where id = o.original_match_id;
    per := ((o.expires_at - o.created_at) / greatest(1, array_length(o.candidates, 1)));
    if now() > o.created_at + per * (o.cursor + 1) then
      update offers set declined = declined || o.candidates[o.cursor + 1], cursor = cursor + 1,
        status = case when cursor + 1 >= array_length(candidates, 1) then 'expired' else 'open' end
      where id = o.id returning candidates[cursor + 1] into nxt;
      if nxt is not null then
        perform notify(nxt, 'Play today? 🎾', 'A player needs an opponent at ' || to_char(m.start, 'Dy HH24:MI') || '.', jsonb_build_object('offerId', o.id));
      end if;
    end if;
  end loop;
end $$;
revoke execute on function public.advance_offers() from public, anon, authenticated;

create or replace function public.post_open_court(p_id text, p_match text, p_for text) returns void
language plpgsql security definer set search_path = public as $$
declare m matches := _my_match(p_match); lvl numeric;
begin
  select level into lvl from players where id = p_for;
  insert into open_courts (id, court_id, start, duration_min, posted_by, min_level, max_level)
  values (p_id, m.court_id, m.start, m.duration_min, p_for, lvl - 0.5, lvl + 0.5);
end $$;

create or replace function public.claim_open_court(p_id text, p_new_match text) returns text
language plpgsql security definer set search_path = public as $$
declare oc open_courts; me text := current_player_id(); div text;
begin
  select * into oc from open_courts where id = p_id for update;
  if oc.id is null or oc.claimed_by is not null then return 'taken'; end if;
  if oc.posted_by = me then return 'own'; end if;
  update open_courts set claimed_by = me where id = p_id;
  select coalesce((select d.id from divisions d where oc.posted_by = any(d.player_ids) limit 1), '') into div;
  insert into matches (id, division_id, player_a, player_b, court_id, start, duration_min, status, confirmations, created_via)
  values (p_new_match, div, oc.posted_by, me, oc.court_id, oc.start, oc.duration_min, 'confirmed',
    jsonb_build_object(oc.posted_by, true, me, true), 'open-court');
  perform notify(oc.posted_by, 'Court claimed', player_name(me) || ' will play you.', jsonb_build_object('matchId', p_new_match));
  return 'claimed';
end $$;

-- ---------------------------------------------------------------- misc RPCs

create or replace function public.toggle_upvote(p_feedback text) returns void
language plpgsql security definer set search_path = public as $$
declare me text := current_player_id();
begin
  if me is null then raise exception 'Sign in first'; end if;
  update feedback set upvotes = case when me = any(upvotes) then array_remove(upvotes, me) else upvotes || me end where id = p_feedback;
end $$;

create or replace function public.resolve_assessment(p_id text, p_level numeric, p_notes text) returns void
language plpgsql security definer set search_path = public as $$
declare a assessments;
begin
  if not is_admin() then raise exception 'Coaches/admins only'; end if;
  update assessments set status = 'done', suggested_level = p_level, notes = p_notes where id = p_id returning * into a;
  update players set level = p_level, level_source = case when a.method = 'video-ai' then 'video-ai' else 'video-coach' end where id = a.player_id;
  perform recompute_ratings();
  perform notify(a.player_id, 'Your level assessment is ready', 'Level ' || p_level || coalesce(' — ' || p_notes, ''), '{}');
end $$;

-- Self-set level (intake) also re-bases the rating.
create or replace function public.set_my_level(p_level numeric, p_source text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_level < 1.5 or p_level > 7 then raise exception 'Level out of range'; end if;
  update players set level = p_level, level_source = p_source where id = current_player_id();
  perform recompute_ratings();
end $$;

-- Notify the opponent when a match is proposed.
create or replace function public.on_match_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'proposed' then
    if not (new.confirmations ? new.player_a) then
      perform notify(new.player_a, 'New match proposed', 'vs ' || player_name(new.player_b) || ' on ' || to_char(new.start, 'Dy DD Mon HH24:MI') || '. Confirm?', jsonb_build_object('matchId', new.id));
    end if;
    if not (new.confirmations ? new.player_b) then
      perform notify(new.player_b, 'New match proposed', 'vs ' || player_name(new.player_a) || ' on ' || to_char(new.start, 'Dy DD Mon HH24:MI') || '. Confirm?', jsonb_build_object('matchId', new.id));
    end if;
  end if;
  return new;
end $$;
create trigger on_match_insert after insert on public.matches for each row execute function public.on_match_insert();

-- ---------------------------------------------------------------- row level security

alter table public.players enable row level security;
alter table public.courts enable row level security;
alter table public.divisions enable row level security;
alter table public.availability enable row level security;
alter table public.matches enable row level security;
alter table public.offers enable row level security;
alter table public.open_courts enable row level security;
alter table public.payments enable row level security;
alter table public.feedback enable row level security;
alter table public.ideas enable row level security;
alter table public.idea_ratings enable row level security;
alter table public.assessments enable row level security;
alter table public.notifications enable row level security;

-- read access for league members
create policy "members read players" on public.players for select to authenticated using (true);
create policy "members read courts" on public.courts for select to authenticated using (true);
create policy "members read divisions" on public.divisions for select to authenticated using (true);
create policy "members read availability" on public.availability for select to authenticated using (true);
create policy "members read matches" on public.matches for select to authenticated using (true);
create policy "members read open courts" on public.open_courts for select to authenticated using (true);
create policy "members read feedback" on public.feedback for select to authenticated using (true);
create policy "members read ideas" on public.ideas for select to authenticated using (true);
create policy "members read idea ratings" on public.idea_ratings for select to authenticated using (true);
create policy "involved read offers" on public.offers for select to authenticated using (
  current_player_id() = any(candidates) or is_admin() or exists (
    select 1 from public.matches m where m.id = original_match_id and current_player_id() in (m.player_a, m.player_b)));
create policy "own or admin read payments" on public.payments for select to authenticated using (
  player_id = current_player_id() or player_id = 'sponsor' or kind = 'payout' or is_admin());
create policy "own or admin read assessments" on public.assessments for select to authenticated using (player_id = current_player_id() or is_admin());
create policy "own notifications" on public.notifications for select to authenticated using (player_id = current_player_id());

-- players: edit own profile (sensitive columns protected by trigger), admins edit anyone
create policy "update own player" on public.players for update to authenticated
  using (user_id = auth.uid() or is_admin()) with check (user_id = auth.uid() or is_admin());

-- admin-managed tables
create policy "admins write courts" on public.courts for all to authenticated using (is_admin()) with check (is_admin());
create policy "admins write divisions" on public.divisions for all to authenticated using (is_admin()) with check (is_admin());
create policy "admins write payments" on public.payments for all to authenticated using (is_admin()) with check (is_admin());
create policy "admins write ideas" on public.ideas for all to authenticated using (is_admin()) with check (is_admin());

-- players record their own entry fee as pending; an admin marks it paid
create policy "players add own pending entry" on public.payments for insert to authenticated
  with check (player_id = current_player_id() and kind = 'entry' and status = 'pending');

-- availability: own rows only
create policy "own availability" on public.availability for all to authenticated
  using (player_id = current_player_id()) with check (player_id = current_player_id());

-- matches: propose a match you play in (or admin schedules); everything else via RPCs
-- (also: after cancelling, a player may pair their abandoned opponent with someone else — "swap")
create policy "propose own matches" on public.matches for insert to authenticated with check (
  status = 'proposed' and (
    current_player_id() in (player_a, player_b) or is_admin()
    or public.cancelled_by_me(replaces_match_id)));

-- feedback & ideas
create policy "add own feedback" on public.feedback for insert to authenticated with check (player_id = current_player_id() and status = 'new');
create policy "admins update feedback" on public.feedback for update to authenticated using (is_admin()) with check (is_admin());
create policy "players suggest ideas" on public.ideas for insert to authenticated with check (proposed_by = current_player_id());
create policy "own idea ratings" on public.idea_ratings for all to authenticated
  using (player_id = current_player_id()) with check (player_id = current_player_id());

-- assessments
create policy "add own assessment" on public.assessments for insert to authenticated with check (player_id = current_player_id());

-- ---------------------------------------------------------------- grants & realtime

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke all on public.notifications from authenticated;
grant select on public.notifications to authenticated;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.players, public.courts, public.divisions, public.availability,
      public.matches, public.offers, public.open_courts, public.payments, public.feedback, public.ideas, public.idea_ratings, public.assessments;
  end if;
end $$;

-- ---------------------------------------------------------------- storage for level videos

do $$ begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public) values ('videos', 'videos', false) on conflict do nothing;
    create policy "upload own videos" on storage.objects for insert to authenticated
      with check (bucket_id = 'videos' and (storage.foldername(name))[1] = auth.uid()::text);
    create policy "read own videos or admin" on storage.objects for select to authenticated
      using (bucket_id = 'videos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
  end if;
end $$;
