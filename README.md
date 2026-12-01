# CourtMatch: tennis league app (Android and iPhone)

CourtMatch matches players, schedules matches, handles cancellations with instant alternatives, records scores and rankings, gives advice, and manages prize money. It is one codebase built with Expo / React Native.

**Runs on:** Android 7.0+ (Samsung Galaxy S8 through the latest models) and iOS 16.4+ (iPhone 8 through iPhone 16 and newer; an iPhone 8 or X needs iOS 16.4 or later).

## Features

| Area | What's there |
|---|---|
| 🎙 Voice availability | Tap the mic and say, for example, "Tuesday after 6 and Saturday morning at Riverside, but not Friday". The app shows what it understood, you add it, then confirm or decline each slot later. You can also copy a week or quick-add slots. |
| ☁️ Weather | Hourly forecast for each court (Open-Meteo, no API key needed). Slots and matches are rated good, fair or bad, the app suggests an indoor court when it will rain, and matching avoids bad weather. |
| 🤝 Matching | Pairs players by overlapping availability, shared court preferences, level, fresh opponents, weather and reliability. Each match has a "Why this match?" breakdown. An admin can generate a whole week's schedule in one tap. |
| 🔔 Reminders | Adds matches to the phone's calendar (with alarms) and sends local notifications 24 h and 2 h before. |
| ❌ Cancellations | One screen offers: reschedule with the same opponent, invite the top 5 replacements (first to accept wins), ask replacements one by one, swap partners with another cancelled match, post the court on an open board, or move indoors. Includes a standby list, auto-replace and a reliability score. |
| 🎚 Levels | Video upload with coach review, recent results, or self-rating at intake. After that, a rating that updates with every match. |
| 🏆 Matches and rankings | Confirm or decline proposals. Submit, modify, confirm or dispute scores (with validation and history). Ladder challenges. Standings by division, ladder, region and section. |
| 📈 Trajectory | Rating history, ratings for 8 strokes (serve, return, forehand, backhand, volley, overhead, footwork, mental game) with trends, a post-match self-review, a focus plan with drills, and a pre-match game plan against each opponent. |
| 🛠 Admin | Create and edit divisions (level range, format, region, fees, prize split, players), auto-generate balanced divisions, resolve disputes, review videos. |
| 💰 Prize money | Entry fees, sponsors, the pot after platform fee, payouts by standings (ties share), close the season. |
| 💬 Feedback | Bugs, changes and feature requests (typed or dictated), with community upvotes and an admin status. |
| 💡 Growth ideas | A catalogue of ways to grow to coaches, schools, clubs and sponsors, ranked by the team's analysis plus user star ratings. Users can add their own ideas. |

**Two modes:**
- **Live league:** connect a Supabase backend and real players sign in with an emailed code. Everyone sees matches, invitations and scores update live, with push notifications. Setup takes about 10 minutes: see [docs/BACKEND.md](docs/BACKEND.md).
- **Offline demo:** without a backend, the app runs locally with demo data (16 players, 5 courts, 3 divisions and a season of results). Use **More → Act as another player** to play the other side, for example to accept an invitation or confirm a score.

## Run it

```bash
npm install --legacy-peer-deps
```

```bash
npx expo start
```

- **Fastest preview:** scan the QR code with **Expo Go**. Voice input then falls back to the keyboard's dictation mic, because Expo Go doesn't include the speech module.
- **Full app on your phone, including the voice mic:** build a development build in the cloud, then install it from the link or QR code EAS gives you:

```bash
npx eas-cli@latest build --profile development --platform android
```

```bash
npx eas-cli@latest build --profile development --platform ios
```

  On iPhone this requires an Apple Developer account ($99/year).
- **Store builds:** `npx eas-cli@latest build --platform all`, then `npx eas-cli@latest submit`.

## Checks

```bash
npm test
```

```bash
npm run typecheck
```

Database tests (needs a local Postgres; see `supabase/tests/run-local.sh`):

```bash
npm run test:db
```

## Docs

- [docs/BACKEND.md](docs/BACKEND.md): setting up the live league on Supabase, security model, push notifications and how the microphone works on each platform.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): device compatibility, backend plan, the matching algorithm, **seven implementation options for cancellations and replacements**, video level assessment, payments and scaling.
