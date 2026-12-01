# CourtMatch backend (Supabase)

With the backend configured, CourtMatch is a real multi-player app: players sign in with an emailed code, see each other's availability and matches live, and get push notifications. Without it, the app runs in offline demo mode.

## What's in `supabase/`

| Path | What it is |
|---|---|
| `migrations/…_init.sql` | Tables, security rules (row-level security) and server functions for every multi-player action |
| `migrations/…_schedules.sql` | Background jobs: invitation timeouts (every 5 min), push sending (every minute), weekly match proposals (Sundays 18:00 UTC) |
| `migrations/…_seed_ideas.sql` | The growth-ideas catalogue |
| `functions/transcribe` | Voice → text for the mic when the phone's own recognizer isn't available (Expo Go, Safari/Firefox) |
| `functions/send-push` | Sends queued notifications through Expo's push service (Android and iOS) |
| `functions/weekly-schedule` | Runs the app's matching engine on the server and proposes next week's matches |
| `tests/` | Database tests that run as real signed-in users (`npm run test:db` against any local Postgres) |

### Security model

- Every signed-in player can **read** league data. Matching and rankings need it.
- Players **write only their own rows**: profile, availability, feedback, idea ratings and pending entry fees. A database trigger stops them from changing their own rating, reliability score or admin flag.
- **Admins** manage courts, divisions, payments and disputes. The **first person to sign up becomes the admin**.
- Anything involving two players runs as a server function that checks who is calling: confirming or cancelling matches, scores, disputes, invitations and claiming open courts.
- "First to accept wins" for replacement invitations and open courts uses a row lock, so two people can never both get the match.
- Ratings, ladder moves and late-cancellation penalties are calculated on the server.

## Set it up (about 10 minutes)

1. **Create a Supabase project** at <https://supabase.com/dashboard> (the free tier is fine). Pick the region closest to your players. The **project ref** is the part of the project URL before `.supabase.co`.
2. **Create an access token** at <https://supabase.com/dashboard/account/tokens>.
3. **Run the setup.** It applies the database, configures email codes, deploys the functions, schedules the jobs, and writes `.env` for the app:

   ```bash
   SUPABASE_ACCESS_TOKEN=sbp_xxx npm run setup:supabase -- <project-ref> --tz America/Toronto
   ```

   Use your league's time zone (the IANA name of the nearest big city).
4. **Voice transcription:** in the dashboard, go to Edge Functions → Secrets and add `OPENAI_API_KEY` (an OpenAI API key). This powers the mic in Expo Go and browsers. The full app build doesn't need it, because it uses the phone's own recognizer.
5. **Email for a real league:** Supabase's built-in email only sends a few messages per hour. Under Authentication → SMTP, connect a mail provider (Resend, Postmark, SendGrid…) before inviting everyone.
6. Restart `npx expo start`. Sign up first (you become the admin). Then in **More → Admin → Courts**, add your courts, and in **Divisions**, create divisions and add players as they join.

## Push notifications

The server queues a notification whenever something needs a player's attention: a proposed match, a cancellation, an invitation, a score to confirm, or a resolved dispute. To receive them on phones:

- Run `npx eas-cli@latest init` once. This links the app to your Expo account and adds `extra.eas.projectId` to `app.json`.
- Use a development or store build. Expo Go on Android can't receive remote push, so there you'll only get local reminders.

## The microphone

| Where | How voice works |
|---|---|
| Full app build (EAS) on iPhone/Android | The phone's own speech recognizer (instant, free) |
| Expo Go | Records audio and sends it to `transcribe` (needs the backend plus `OPENAI_API_KEY`) |
| Web, Chrome/Edge | The browser's speech recognizer |
| Web, Safari/Firefox | Records audio and sends it to `transcribe` |
| Claude-hosted demo page | Not possible: that page blocks the microphone and outside connections. Use it as an offline demo only |

If none of these are available, the keyboard's own dictation mic still works in the text box.

## Hosting the web version for players

The web build talks to Supabase, so host it on a normal web host. Example with Expo's hosting:

```bash
npx expo export --platform web
```

```bash
npx eas-cli@latest deploy --prod
```

## Changing the matching engine

The server's weekly job uses a copy of `src/lib`. After changing the matching logic, run `npm run sync:shared` and redeploy (`npm run setup:supabase …` is safe to re-run).

## Not built yet

- **Card payments:** entry fees are recorded as "pending" and the admin marks them paid. Stripe is the next step; see `ARCHITECTURE.md`.
- **One league per project:** a club running several separate leagues would need a `league_id` on every table.
