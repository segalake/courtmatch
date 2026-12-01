// Drains public.notifications and sends them through the Expo Push Service
// (works for both Android/FCM and iOS/APNs). Called every minute by pg_cron
// with the service-role key, so it is not reachable by normal players.
import { createClient } from 'npm:@supabase/supabase-js@2.120.0';

Deno.serve(async (req) => {
  const auth = req.headers.get('Authorization') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  if (auth !== `Bearer ${serviceKey}`) return new Response('Forbidden', { status: 403 });

  const db = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey);
  const { data: rows, error } = await db
    .from('notifications')
    .select('id, title, body, data, player_id, players(push_token)')
    .is('sent_at', null)
    .is('error', null)
    .order('id')
    .limit(100);
  if (error) return new Response(error.message, { status: 500 });
  if (!rows?.length) return Response.json({ sent: 0 });

  const withToken = rows.filter((r) => (r as any).players?.push_token);
  const noToken = rows.filter((r) => !(r as any).players?.push_token).map((r) => r.id);
  if (noToken.length) await db.from('notifications').update({ sent_at: new Date().toISOString(), error: 'no push token' }).in('id', noToken);

  let sent = 0;
  for (let i = 0; i < withToken.length; i += 100) {
    const batch = withToken.slice(i, i + 100);
    const res = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(batch.map((r: any) => ({
        to: r.players.push_token, title: r.title, body: r.body, data: r.data, sound: 'default', channelId: 'matches',
      }))),
    });
    const out = await res.json().catch(() => ({}));
    const tickets: any[] = out.data ?? [];
    for (let j = 0; j < batch.length; j++) {
      const t = tickets[j];
      const ok = t?.status === 'ok';
      if (ok) sent++;
      await db.from('notifications').update({
        sent_at: new Date().toISOString(), error: ok ? null : (t?.message ?? `HTTP ${res.status}`),
      }).eq('id', batch[j].id);
      // Expired tokens: forget them so we stop trying.
      if (t?.details?.error === 'DeviceNotRegistered') await db.from('players').update({ push_token: null }).eq('id', batch[j].player_id);
    }
  }
  return Response.json({ sent, skipped: noToken.length });
});
