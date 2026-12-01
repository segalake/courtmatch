-- Background jobs (Supabase has pg_cron and pg_net available).
-- The HTTP jobs read the project URL and service-role key from Vault secrets
-- named 'project_url' and 'service_role_key' (created by scripts/setup-supabase.mjs).
do $outer$
begin
  create extension if not exists pg_cron;
  create extension if not exists pg_net;
exception when others then
  raise notice 'pg_cron/pg_net not available (%), skipping schedules', sqlerrm;
  return;
end $outer$;

do $outer$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then return; end if;

  -- Cascade timeouts and offer expiry: pure SQL, every 5 minutes.
  perform cron.schedule('courtmatch-advance-offers', '*/5 * * * *', 'select public.advance_offers()');

  -- Drain the notification outbox every minute.
  perform cron.schedule('courtmatch-send-push', '* * * * *', $job$
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/send-push',
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization',
        'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key')),
      body := '{}'::jsonb)
    where exists (select 1 from public.notifications where sent_at is null and error is null)
  $job$);

  -- Propose next week's matches every Sunday 18:00 UTC.
  perform cron.schedule('courtmatch-weekly-schedule', '0 18 * * 0', $job$
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/weekly-schedule',
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization',
        'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key')),
      body := '{}'::jsonb)
  $job$);
end $outer$;
