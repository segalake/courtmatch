#!/usr/bin/env node
/**
 * One-command backend setup for CourtMatch on an existing Supabase project.
 *
 *   SUPABASE_ACCESS_TOKEN=sbp_... node scripts/setup-supabase.mjs <project-ref> [--tz America/Toronto]
 *
 * The access token comes from https://supabase.com/dashboard/account/tokens.
 * The project ref is the id in your project's URL (https://<ref>.supabase.co).
 *
 * What it does (safe to run again; each step is idempotent):
 *   1. applies supabase/migrations/*.sql (tracked in public._courtmatch_migrations)
 *   2. turns on email sign-in with a 6-digit code (email templates include the code)
 *   3. stores the project URL + service key in Vault for the scheduled jobs
 *   4. deploys the Edge Functions: transcribe, send-push, weekly-schedule
 *   5. sets the LEAGUE_TIMEZONE secret
 *   6. writes .env with EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY
 * It never prints secret keys.
 */
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const API = 'https://api.supabase.com/v1';
const token = process.env.SUPABASE_ACCESS_TOKEN;
const args = process.argv.slice(2);
const tzAt = args.indexOf('--tz');
const tz = tzAt >= 0 ? args[tzAt + 1] : Intl.DateTimeFormat().resolvedOptions().timeZone;
const ref = args.filter((_, i) => i !== tzAt && i !== tzAt + 1 || tzAt < 0).find((a) => !a.startsWith('--'));

if (!token || !ref) {
  console.error('Usage: SUPABASE_ACCESS_TOKEN=... node scripts/setup-supabase.mjs <project-ref> [--tz Area/City]');
  process.exit(1);
}

async function api(method, path, body, isForm = false) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(isForm || !body ? {} : { 'Content-Type': 'application/json' }) },
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${text.slice(0, 400)}`);
  try { return JSON.parse(text); } catch { return text; }
}
const sql = (query) => api('POST', `/projects/${ref}/database/query`, { query });
const step = (n, msg) => console.log(`\n[${n}/6] ${msg}`);

// ---------- 1. migrations
step(1, 'Database schema');
await sql('create table if not exists public._courtmatch_migrations (name text primary key, applied_at timestamptz default now())');
await sql('alter table public._courtmatch_migrations enable row level security');
const applied = new Set((await sql('select name from public._courtmatch_migrations')).map((r) => r.name));
const dir = 'supabase/migrations';
for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
  if (applied.has(f)) { console.log(`  ✓ ${f} (already applied)`); continue; }
  const body = readFileSync(join(dir, f), 'utf8');
  await sql(`begin;\n${body}\n;insert into public._courtmatch_migrations (name) values ('${f.replace(/'/g, "''")}');\ncommit;`);
  console.log(`  + ${f}`);
}

// ---------- 2. auth: email codes
step(2, 'Email sign-in with 6-digit codes');
const codeEmail = (title) => `<h2>${title}</h2><p>Your CourtMatch code is:</p><p style="font-size:28px;font-weight:bold;letter-spacing:4px">{{ .Token }}</p><p>It expires in 15 minutes. If you didn't ask for it, ignore this email.</p>`;
const authBase = { external_email_enabled: true, disable_signup: false, mailer_otp_exp: 900, mailer_otp_length: 6 };
const templates = {
  mailer_subjects_magic_link: 'Your CourtMatch code',
  mailer_templates_magic_link_content: codeEmail('Sign in to CourtMatch'),
  mailer_subjects_confirmation: 'Your CourtMatch code',
  mailer_templates_confirmation_content: codeEmail('Welcome to CourtMatch'),
};
try {
  await api('PATCH', `/projects/${ref}/config/auth`, { ...authBase, ...templates });
  console.log('  ✓ sign-in emails now contain the 6-digit code');
} catch (e) {
  if (!String(e.message).includes('entitlement_required')) throw e;
  await api('PATCH', `/projects/${ref}/config/auth`, authBase);
  console.log('  ! Supabase only allows custom email templates once the project uses your own email (SMTP).');
  console.log(`    Set up SMTP at https://supabase.com/dashboard/project/${ref}/auth/smtp (e.g. Resend's free plan),`);
  console.log('    then run this script again so sign-in emails include the 6-digit code.');
}

// ---------- keys
const keys = await api('GET', `/projects/${ref}/api-keys?reveal=true`);
const pick = (...names) => keys.find((k) => names.includes(k.name) || names.includes(k.type))?.api_key;
const anonKey = pick('anon', 'publishable');
const serviceKey = pick('service_role', 'secret');
if (!anonKey || !serviceKey) throw new Error('Could not read the project API keys.');
const url = `https://${ref}.supabase.co`;

// ---------- 3. vault for cron jobs
step(3, 'Scheduled jobs (Vault secrets)');
const esc = (s) => s.replace(/'/g, "''");
await sql(`
  do $$ begin
    perform vault.create_secret('${esc(url)}', 'project_url');
  exception when unique_violation then
    perform vault.update_secret((select id from vault.secrets where name = 'project_url'), '${esc(url)}');
  end $$;
  do $$ begin
    perform vault.create_secret('${esc(serviceKey)}', 'service_role_key');
  exception when unique_violation then
    perform vault.update_secret((select id from vault.secrets where name = 'service_role_key'), '${esc(serviceKey)}');
  end $$;`);
const jobs = await sql("select jobname from cron.job where jobname like 'courtmatch-%' order by 1").catch(() => []);
console.log(`  ✓ jobs: ${jobs.map((j) => j.jobname).join(', ') || 'none (enable pg_cron in Database → Extensions, then re-run)'}`);

// ---------- 4. functions
step(4, 'Edge Functions');
const functions = [
  { slug: 'transcribe', verify_jwt: true },
  { slug: 'send-push', verify_jwt: false },
  { slug: 'weekly-schedule', verify_jwt: false },
];
for (const fn of functions) {
  const root = join('supabase/functions', fn.slug);
  const files = [];
  const walk = (d, rel = '') => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(join(d, e.name), join(rel, e.name));
      else if (e.name.endsWith('.ts')) files.push(join(rel, e.name));
    }
  };
  walk(root);
  const form = new FormData();
  form.append('metadata', JSON.stringify({ entrypoint_path: 'index.ts', name: fn.slug, verify_jwt: fn.verify_jwt }));
  for (const f of files) form.append('file', new Blob([readFileSync(join(root, f))], { type: 'application/typescript' }), f);
  await api('POST', `/projects/${ref}/functions/deploy?slug=${fn.slug}`, form, true);
  console.log(`  ✓ ${fn.slug} (${files.length} file${files.length > 1 ? 's' : ''})`);
}

// ---------- 5. secrets
step(5, 'Function settings');
await api('POST', `/projects/${ref}/secrets`, [{ name: 'LEAGUE_TIMEZONE', value: tz }]);
const secrets = await api('GET', `/projects/${ref}/secrets`);
console.log(`  ✓ LEAGUE_TIMEZONE = ${tz}`);
if (!secrets.some((s) => s.name === 'OPENAI_API_KEY')) {
  console.log('  ! OPENAI_API_KEY is not set yet: voice transcription on Expo Go/web will say "not configured".');
  console.log('    Add it in the dashboard: Edge Functions → Secrets → OPENAI_API_KEY.');
}

// ---------- 6. app env
step(6, 'App configuration');
const envPath = '.env';
const lines = existsSync(envPath) ? readFileSync(envPath, 'utf8').split('\n').filter((l) => l && !l.startsWith('EXPO_PUBLIC_SUPABASE_')) : [];
lines.push(`EXPO_PUBLIC_SUPABASE_URL=${url}`, `EXPO_PUBLIC_SUPABASE_ANON_KEY=${anonKey}`);
writeFileSync(envPath, lines.join('\n') + '\n');
console.log(`  ✓ wrote ${envPath} (public URL and anon key only)`);

console.log(`\nDone. Restart "npx expo start" so the app picks up .env.\nThe first person to sign up becomes the league admin.`);
