# CourtMatch — architecture & design decisions

## 1. Platform choice

| Requirement | Decision |
|---|---|
| Samsung Galaxy (latest + older) | **Android 7.0+ (API 24)**: covers Galaxy S8 (2017) through S25+, A-series, Z Fold/Flip |
| iPhone 16 down to iPhone 8 | **iOS 16.4+**: iPhone 8/8 Plus/X top out at iOS 16.7, so they work once updated to 16.4 or later. iPhone XR and newer run iOS 17–26 |
| One codebase | **Expo SDK 58 / React Native 0.88 / TypeScript**, file-based routing with Expo Router |

Expo SDK 58 sets the iOS 16.4 minimum, and no current React Native release supports anything lower. An iPhone 8 still on iOS 15 has to update first (Settings → General → Software Update).

## 2. Code layout

```
src/
  app/                 screens (Expo Router: one file = one screen)
    (tabs)/            Home · Availability · Matches · Rankings · More
    match/[id].tsx     match detail: confirm, calendar, advice, score, dispute, review
    cancel/[id].tsx    cancellation with instant alternatives
    find.tsx           best opponents + admin "generate week schedule"
    progress.tsx       rating trajectory, strokes, drills
    level.tsx          video / results / self-rating intake
    admin.tsx          divisions, disputes, coach video reviews
    prizes.tsx         entry fees, sponsors, prize pot, payouts
    feedback.tsx       feedback + upvotes
    ideas.tsx          growth ideas, ranked by RICE score + user stars
    offers.tsx         replacement invitations
  lib/                 pure logic, no UI (unit-tested)
    voiceParser.ts     speech → availability slots
    matching.ts        pairing engine
    cancellation.ts    replacements, reschedule, swaps, offers
    rating.ts          Elo, score validation, standings, ladder
    weather.ts         Open-Meteo forecast + risk rating
    advice.ts          pre-match tips, drills, stroke trajectory
    league.ts          prize split, auto-divisions, idea ranking
    store.ts           app state (zustand + AsyncStorage)
    device.ts          calendar + notifications
    useSpeech.ts       on-device speech recognition
tests/                 node:test unit tests (npm test)
```

All the business logic in `src/lib` is pure TypeScript with no React Native imports, except `device.ts`, `useSpeech.ts` and `store.ts`. The plan is to run the same files on the server.

## 3. From a local prototype to a real multi-user app

The prototype keeps all data on the phone. Real leagues need a shared backend. The recommended setup:

- **Supabase** (Postgres + Auth + Row Level Security + Realtime + Edge Functions). It fits the relational data (players, divisions, matches, payments) and gives transactions for the "first to accept wins" logic. Firebase is the alternative if you prefer NoSQL.
- **Tables**: `players`, `courts`, `divisions`, `division_members`, `availability_slots`, `matches`, `score_submissions` (append-only audit), `disputes`, `replacement_offers`, `offer_responses`, `payments`, `feedback`, `ideas`, `idea_ratings`, `assessments`.
- **Push notifications**: Expo Push Service (one API for APNs and FCM). Store each device's push token on the player.
- **Scheduled jobs** (Edge Function cron):
  - every Sunday, run `proposeWeek` for each division
  - every 15 minutes, advance cascades and expire offers
  - every 6 hours, refresh the weather for upcoming matches and warn players when the forecast turns bad
- **Offline first**: keep the zustand store as the local cache and sync changes through Supabase Realtime. The current actions map one-to-one onto API mutations.

## 4. Voice availability

- **Now**: on-device speech recognition (Siri on iOS, Google on Android) via `expo-speech-recognition`. The text then goes through a rule-based parser (`voiceParser.ts`) that handles days, weekdays/weekends, morning/afternoon/evening, "after 6", "from 9 to noon", "between 2 and 4", number words, court names, "next week", and exclusions such as "but not Friday". It works offline and instantly, and it shows what it understood before anything is saved.
- **Fallback**: Expo Go (or a phone without a speech service) uses the keyboard's dictation mic in the same text box.
- **Later**: send the transcript to an LLM with a JSON schema to handle unusual phrasing, and keep the rule parser for offline use and as a sanity check.

## 5. Matching

`candidatePairs` looks at every pair of players in a division who have **confirmed** availability on the same day overlapping by at least 90 minutes **at a court both of them like**. It scores each 30-minute start time on:

| Factor | Effect |
|---|---|
| Level closeness (rating gap) | +40 for equal levels, falling as the gap grows |
| Court preference rank (each player) | up to +20 |
| New opponent / recent rematch | +8 / down to −20 |
| Weather (outdoor courts) | good +10, fair −8, bad −40 |
| Average reliability | ± |
| Very short notice | −15 |

`proposeWeek` then picks greedily by score, respecting each player's weekly cap and avoiding double-booking. Every proposal shows a **"Why this match?"** breakdown. On the server, replace the greedy step with maximum-weight matching (the blossom algorithm) for slightly better global results.

## 6. Cancellation and instant alternatives (the hard part)

The goal is that a cancellation never just leaves a hole: the remaining player gets a playable alternative within minutes. The prototype implements five strategies, all available from one screen:

| # | Strategy | How it works | Best when |
|---|---|---|---|
| 1 | **Reschedule with the same opponent** | `nextMutualSlots` finds the next 3 times both are free, at least 4 h from the cancelled slot. One tap proposes it and the opponent confirms. | Cancelled ≥ 24 h ahead, or both want the division match |
| 2 | **Broadcast ("first to accept wins")** | Invite the top 5 ranked replacements at once. The first acceptance claims the match atomically and the others see "already taken". | Short notice (< 24 h): the fastest fill |
| 3 | **Cascade (one at a time)** | Ask the best fit first. If there is no answer in X minutes, ask the next. X shrinks as the match approaches (`cascadeTimeoutMinutes`). | Plenty of time; avoids spamming people and disappointing the ones who lose the race |
| 4 | **Swap partners** | Two matches at about the same time both lost a player, so pair the two abandoned players together. | Busy evenings, larger leagues |
| 5 | **Open-court board** | Keep the booked court and post the slot for anyone within ±0.5 of the player's level. The first to claim it plays. | Nobody suitable is on standby |
| + | **Move indoors** | If the reason is weather (or the forecast is bad), propose an indoor court at the same time instead of cancelling. | Rain |

Replacement candidates (`findReplacements`) must be within about 0.75 NTRP of the remaining player, not already busy, and either have declared availability for that time or be on the **standby list** (an opt-in toggle). Bonuses go to people who declared availability, are in the same division (so the result counts for standings), and like that court.

### Other ways to build the replacement flow (pick per league)

- **A. Fully automatic.** If the remaining player turned on "auto-find a replacement", cancelling immediately starts a broadcast and the remaining player only gets "Your new opponent is Sam". This needs the least effort from players. *(Prototype: the auto-replace toggle.)*
- **B. Remaining player chooses.** The remaining player gets a push notification "Alex cancelled — pick an option" with the five buttons above. More control, slower.
- **C. Canceller must offer an alternative.** Cancelling within 48 h requires the canceller to pick a reschedule slot or trigger a replacement search before the cancel goes through. This discourages flaky behaviour. *(Prototype: the cancel screen puts alternatives before the "Just cancel" button.)*
- **D. Hybrid with an escalation timer.** Try a cascade for the first 30 minutes, switch to a broadcast after that, and fall back to the open-court board 3 h before the match.
- **E. Standby pool with commitment.** Players opt into "on call" windows (for example "Tuesday evenings I'm on call"). The engine picks a single on-call player and books them with no race. They earn reliability or ladder bonus points for each fill.
- **F. Pre-matched backups.** When the weekly schedule is generated, also assign each match a backup player who has said they are free. If someone cancels, the backup is promoted with one tap.
- **G. Channels beyond push.** Send invitations by push first, then SMS (Twilio) after 10 minutes for players who opted in. WhatsApp Business is another option in markets where it is the main messaging app.

**Server essentials for any option**: the "accept" step must run as a single database transaction (`UPDATE offers SET accepted_by = :me WHERE id = :id AND accepted_by IS NULL`). Losers of the race get an immediate "too late" response. Offers expire automatically. The cancellation also removes calendar events and reminders. Reliability scores (−2 / −5 / −10 depending on lateness) keep incentives honest.

## 7. Levels: video first, results allowed

- **Intake options**: (1) upload or record a video, which is reviewed by a coach in the admin queue; (2) enter recent results (opponent level plus win/loss); (3) a self-rating questionnaire.
- After intake, **every confirmed match updates the rating** (Elo with margin of victory). The trajectory page flags when results suggest a different level.
- **AI video assessment** (roadmap): pose estimation (MediaPipe or Apple Vision) plus ball tracking, scoring each stroke. Low-confidence results go to a coach. Store videos in Supabase Storage or S3 and process them in a GPU worker.

## 8. Scores and rankings

Score flow: either player submits, the opponent **confirms** or **disputes**. Disputes go to the admin queue, where the admin keeps the submitted score, uses the disputing player's version, or voids the match. Any modification is stored in `history` for auditing, and a modified score has to be confirmed again. Disputed matches are excluded from standings until resolved.

Rankings:

- **Division standings**: 3 points for a win, 1 for a loss after winning a set; ties broken by set %, then game %.
- **Ladder**: challenge up to 3 places above you; winning takes the loser's place.
- **Region and section**: by rating.

## 9. Prize money

- The prototype records payments locally and marks them "demo".
- **Production**: use **Stripe Connect** so the league (or each organiser) is the merchant of record. Players pay with card, Apple Pay or Google Pay; payouts go to winners' bank accounts or debit cards.
- League fees pay for a real-world service, so Apple's and Google's in-app-purchase rules don't apply and Stripe is allowed.
- **Before charging, check local law**: prize competitions with entry fees are regulated in some places (skill vs chance rules, tax reporting for winners).
- Pot = paid entry fees + sponsors − platform fee (5%). The split follows final standings, and tied players share the combined prize for their places.

## 10. Scaling beyond leagues

These ideas live in the app (More → Growth ideas). Each has a team RICE score (reach × impact × confidence ÷ effort) and user star ratings. The overall rank blends the two, giving users up to 60% weight as more of them vote. In short:

- **Coaches**: a lesson marketplace on top of the same availability engine, paid video reviews, and training plans generated from stroke trajectories.
- **Schools**: a portal for groups, terms, junior and parent accounts, with internal leagues that feed into public divisions.
- **Clubs**: white-label instances and court-booking integration (book and pay for the court automatically when a match is confirmed).
- **Platform**: doubles, tournaments and playoffs, UTR/WTN/federation rating sync, and other racket sports (pickleball, padel, squash). The engine is mostly sport-agnostic.
- **Revenue**: platform fee on entries, coach marketplace commission, club SaaS subscription, sponsor placements, and corporate leagues billed per seat.
