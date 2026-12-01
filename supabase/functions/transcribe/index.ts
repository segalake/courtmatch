// Speech-to-text for the availability mic when the phone's own recognizer isn't
// available (Expo Go, web browsers). Signed-in players only (JWT verified by Supabase).
//
// POST multipart/form-data with field "file" (m4a/webm/wav), optional "lang".
// Response: { text: string }
//
// Secret: OPENAI_API_KEY (supabase secrets set OPENAI_API_KEY=...)
// Optional: TRANSCRIBE_MODEL (default gpt-4o-mini-transcribe)

const MAX_BYTES = 10 * 1024 * 1024; // ~2 minutes of compressed audio is far below this

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const PROMPT =
  'Tennis players describing when they can play: weekdays, times like 6pm or noon, ' +
  'morning/afternoon/evening, court names, "but not Friday".';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const key = Deno.env.get('OPENAI_API_KEY');
  if (!key) return json({ error: 'Transcription is not configured on the server (OPENAI_API_KEY missing).' }, 503);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return json({ error: 'Send the audio as multipart/form-data with a "file" field.' }, 400);
  }
  const file = form.get('file');
  if (!(file instanceof File)) return json({ error: 'Missing "file".' }, 400);
  if (file.size > MAX_BYTES) return json({ error: 'Recording too long.' }, 413);

  const out = new FormData();
  out.append('file', file, file.name || 'speech.m4a');
  out.append('model', Deno.env.get('TRANSCRIBE_MODEL') ?? 'gpt-4o-mini-transcribe');
  out.append('prompt', PROMPT);
  const lang = form.get('lang');
  if (typeof lang === 'string' && /^[a-z]{2}$/.test(lang)) out.append('language', lang);

  const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}` },
    body: out,
  });
  if (!res.ok) {
    const detail = await res.text();
    console.error('transcription failed', res.status, detail.slice(0, 500));
    return json({ error: `Transcription service error (${res.status}).` }, 502);
  }
  const data = await res.json();
  return json({ text: String(data.text ?? '').trim() });
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}
