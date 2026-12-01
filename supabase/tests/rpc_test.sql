-- End-to-end checks of the security rules and RPCs, run as real "authenticated" users.
-- Usage (plain Postgres): psql -v ON_ERROR_STOP=1 -f local_auth_stub.sql -f ../migrations/*.sql -f rpc_test.sql
\set ON_ERROR_STOP 1

-- four sign-ups (the first becomes admin)
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', 'ann@example.com', '{"name":"Ann Admin"}'),
  ('00000000-0000-0000-0000-00000000000b', 'bob@example.com', '{"name":"Bob"}'),
  ('00000000-0000-0000-0000-00000000000c', 'cat@example.com', '{"name":"Cat"}'),
  ('00000000-0000-0000-0000-00000000000d', 'dan@example.com', '{"name":"Dan"}');

create function pg_temp.as_user(u text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000' || u, false);
$$;
create function pg_temp.pid(u text) returns text language sql as $$
  select 'p_00000000000000000000000000000' || '00' || u
$$;
-- player ids are 'p_' + uuid without dashes
create or replace function pg_temp.pid(u text) returns text language sql as $$
  select 'p_' || replace(('00000000-0000-0000-0000-00000000000' || u)::uuid::text, '-', '')
$$;

do $$ begin
  assert (select count(*) from players) = 4, 'players created by trigger';
  assert (select count(*) from players where is_admin) = 1, 'exactly one admin';
  assert (select is_admin from players where name = 'Ann Admin'), 'first user is admin';
end $$;

-- ---------- admin sets up courts and a division
select pg_temp.as_user('a');
set role authenticated;
insert into courts (id, name, region) values ('c1', 'Riverside', 'South');
insert into divisions (id, name, min_level, max_level, format, player_ids, ladder)
values ('d1', '3.5 Ladder', 3, 4, 'ladder',
  array[pg_temp.pid('a'), pg_temp.pid('b'), pg_temp.pid('c'), pg_temp.pid('d')],
  array[pg_temp.pid('a'), pg_temp.pid('b'), pg_temp.pid('c'), pg_temp.pid('d')]);
reset role;

-- ---------- a normal player cannot do admin things or touch others' data
select pg_temp.as_user('b');
set role authenticated;
do $$ begin
  begin
    insert into courts (id, name) values ('c_bad', 'Hack');
    raise exception 'player should not create courts';
  exception when insufficient_privilege then null;
  end;
  update players set rating = 3000, is_admin = true, reliability = 100, name = 'Bobby' where id = pg_temp.pid('b');
  assert (select rating from players where id = pg_temp.pid('b')) = 1500, 'rating protected';
  assert not (select is_admin from players where id = pg_temp.pid('b')), 'admin flag protected';
  assert (select name from players where id = pg_temp.pid('b')) = 'Bobby', 'own name editable';
  update players set name = 'Hacked' where id = pg_temp.pid('c');
  assert (select name from players where id = pg_temp.pid('c')) = 'Cat', 'cannot edit others';
  begin
    insert into availability (id, player_id, week_start, day, start_min, end_min) values ('a_bad', pg_temp.pid('c'), current_date, 1, 600, 720);
    raise exception 'should not write others availability';
  exception when insufficient_privilege then null;
  end;
  insert into availability (id, player_id, week_start, day, start_min, end_min, status) values ('a_b1', pg_temp.pid('b'), current_date, 1, 1080, 1260, 'confirmed');
  begin
    insert into matches (id, player_a, player_b, court_id, start) values ('m_bad', pg_temp.pid('c'), pg_temp.pid('d'), 'c1', now() + interval '2 days');
    raise exception 'should not propose matches for others';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ---------- propose → confirm
insert into matches (id, division_id, player_a, player_b, court_id, start, confirmations)
values ('m1', 'd1', pg_temp.pid('b'), pg_temp.pid('c'), 'c1', now() + interval '2 hours', jsonb_build_object(pg_temp.pid('b'), true));
reset role;
select pg_temp.as_user('c');
set role authenticated;
select confirm_match('m1');
do $$ begin assert (select status from matches where id = 'm1') = 'confirmed', 'confirmed when both agree'; end $$;

-- ---------- late cancellation → penalty, replacement broadcast, first accept wins
select cancel_match('m1', 'Work');
do $$ begin
  assert (select status from matches where id = 'm1') = 'cancelled';
  assert (select late_cancel from matches where id = 'm1');
  assert (select reliability from players where id = pg_temp.pid('c')) = 90, 'cancel under 3h costs 10';
end $$;
reset role;
select pg_temp.as_user('b');
set role authenticated;
select start_offer('o1', 'm1', 'broadcast', array[pg_temp.pid('a'), pg_temp.pid('d')], now() + interval '1 hour');
reset role;
select pg_temp.as_user('d');
set role authenticated;
do $$ begin assert respond_offer('o1', true, 'm_rep') = 'accepted', 'dan accepts first'; end $$;
reset role;
select pg_temp.as_user('a');
set role authenticated;
do $$ begin
  assert respond_offer('o1', true, 'm_rep2') = 'closed', 'second acceptance loses';
  assert (select count(*) from matches where replaces_match_id = 'm1') = 1, 'exactly one replacement match';
  assert (select status from matches where id = 'm_rep') = 'confirmed';
end $$;
reset role;

-- ---------- cascade: decline moves to next, then expires
select pg_temp.as_user('b');
set role authenticated;
insert into matches (id, division_id, player_a, player_b, court_id, start, confirmations)
values ('m2', 'd1', pg_temp.pid('b'), pg_temp.pid('a'), 'c1', now() + interval '3 days', jsonb_build_object(pg_temp.pid('b'), true));
reset role;
select pg_temp.as_user('a'); set role authenticated;
select cancel_match('m2', 'Injury');
select start_offer('o2', 'm2', 'cascade', array[pg_temp.pid('c'), pg_temp.pid('d')], now() + interval '1 hour');
reset role;
select pg_temp.as_user('d'); set role authenticated;
do $$ begin assert respond_offer('o2', true, 'x') = 'not-invited', 'dan is second in the cascade'; end $$;
reset role;
select pg_temp.as_user('c'); set role authenticated;
do $$ begin assert respond_offer('o2', false, 'x') = 'declined'; end $$;
reset role;
select pg_temp.as_user('d'); set role authenticated;
do $$ begin
  assert respond_offer('o2', false, 'x') = 'declined';
  assert (select status from offers where id = 'o2') = 'expired', 'cascade exhausted';
end $$;
reset role;

-- ---------- scores: submit, opponent confirms, ladder & ratings move
select pg_temp.as_user('d'); set role authenticated;
-- dan (4th on ladder) beat bob (2nd) in the replacement match
select submit_score('m_rep', '[{"a":3,"b":6},{"a":4,"b":6}]', 'normal', pg_temp.pid('d'));
do $$ begin
  begin
    perform confirm_score('m_rep');
    raise exception 'submitter cannot confirm own score';
  exception when raise_exception then
    if sqlerrm not like '%opponent%' then raise; end if;
  end;
end $$;
reset role;
select pg_temp.as_user('b'); set role authenticated;
select confirm_score('m_rep');
do $$ begin
  assert (select ladder from divisions where id = 'd1') = array[pg_temp.pid('a'), pg_temp.pid('d'), pg_temp.pid('b'), pg_temp.pid('c')], 'ladder: dan takes bob''s spot';
  assert (select rating from players where id = pg_temp.pid('d')) > 1500, 'winner rating up';
  assert (select rating from players where id = pg_temp.pid('b')) < 1500, 'loser rating down';
  assert jsonb_array_length((select rating_history from players where id = pg_temp.pid('d'))) = 1;
end $$;

-- ---------- dispute → admin resolves
select dispute_score('m_rep', 'It was 7-5 in the second', '[{"a":3,"b":6},{"a":7,"b":5},{"a":10,"b":8}]');
do $$ begin assert (select status from matches where id = 'm_rep') = 'disputed'; end $$;
do $$ begin
  begin
    perform resolve_dispute('m_rep', '[]', pg_temp.pid('b'), 'x');
    raise exception 'player cannot resolve disputes';
  exception when raise_exception then
    if sqlerrm not like '%Admins only%' then raise; end if;
  end;
end $$;
reset role;
select pg_temp.as_user('a'); set role authenticated;
select resolve_dispute('m_rep', '[{"a":3,"b":6},{"a":7,"b":5},{"a":10,"b":8}]', pg_temp.pid('b'), 'Accepted Bob''s version');
do $$ begin
  assert (select status from matches where id = 'm_rep') = 'completed';
  assert (select score ->> 'winnerId' from matches where id = 'm_rep') = pg_temp.pid('b');
  assert (select rating from players where id = pg_temp.pid('b')) > 1500, 'ratings recomputed after resolution';
end $$;
reset role;

-- ---------- open court claim is atomic
select pg_temp.as_user('b'); set role authenticated;
insert into matches (id, division_id, player_a, player_b, court_id, start, confirmations)
values ('m3', 'd1', pg_temp.pid('b'), pg_temp.pid('c'), 'c1', now() + interval '5 days', jsonb_build_object(pg_temp.pid('b'), true));
reset role;
select pg_temp.as_user('c'); set role authenticated;
select cancel_match('m3', 'Family');
select post_open_court('oc1', 'm3', pg_temp.pid('b'));
reset role;
select pg_temp.as_user('d'); set role authenticated;
do $$ begin assert claim_open_court('oc1', 'm_oc') = 'claimed'; end $$;
reset role;
select pg_temp.as_user('a'); set role authenticated;
do $$ begin assert claim_open_court('oc1', 'm_oc2') = 'taken'; end $$;
reset role;

-- ---------- swap: the canceller may pair their abandoned opponent with someone else
select pg_temp.as_user('c'); set role authenticated;
insert into matches (id, division_id, player_a, player_b, court_id, start, confirmations, created_via, replaces_match_id)
values ('m_swap', 'd1', pg_temp.pid('b'), pg_temp.pid('a'), 'c1', now() + interval '5 days', '{}', 'replacement', 'm3');
do $$ begin
  begin
    insert into matches (id, division_id, player_a, player_b, court_id, start, replaces_match_id)
    values ('m_swap_bad', 'd1', pg_temp.pid('b'), pg_temp.pid('a'), 'c1', now() + interval '5 days', 'm_rep');
    raise exception 'cannot pair others via a match you did not cancel';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- ---------- payments, feedback, notifications
select pg_temp.as_user('c'); set role authenticated;
insert into payments (id, division_id, player_id, amount, kind) values ('pay1', 'd1', pg_temp.pid('c'), 30, 'entry');
do $$ begin
  begin
    insert into payments (id, division_id, player_id, amount, kind, status) values ('pay2', 'd1', pg_temp.pid('c'), 30, 'entry', 'paid');
    raise exception 'players cannot mark themselves paid';
  exception when insufficient_privilege then null;
  end;
end $$;
insert into feedback (id, player_id, kind, text) values ('f1', pg_temp.pid('c'), 'feature', 'Doubles please');
select toggle_upvote('f1');
do $$ begin
  assert (select upvotes from feedback where id = 'f1') = array[pg_temp.pid('c')];
  assert (select count(*) from notifications) > 0, 'cat can read own notifications';
  assert (select count(*) from notifications where player_id <> pg_temp.pid('c')) = 0, 'only own notifications visible';
end $$;
reset role;

do $$ begin
  assert (select count(*) from notifications where title = 'Play today? 🎾') >= 3, 'invitations queued for push';
end $$;
select 'ALL DATABASE TESTS PASSED' as result;
