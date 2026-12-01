/**
 * Demo data so every screen works on first launch (no backend needed).
 * Replace with your API in src/lib/api.ts when the backend is ready.
 */
import type {
  AvailabilitySlot, Court, Division, Feedback, Idea, Match, Payment, Player, StrokeRatings, Weekday,
} from './types';
import { addDays, slotDate, weekStartOf } from './time';
import { levelToRating } from './rating';

export const COURTS: Court[] = [
  { id: 'c_riverside', name: 'Riverside', aliases: ['river side', 'river'], lat: 45.508, lon: -73.554, surface: 'hard', indoor: false, region: 'South' },
  { id: 'c_central', name: 'Central Park', aliases: ['central'], lat: 45.515, lon: -73.575, surface: 'clay', indoor: false, region: 'South' },
  { id: 'c_northside', name: 'Northside Indoor', aliases: ['northside', 'north side', 'indoor'], lat: 45.56, lon: -73.6, surface: 'hard', indoor: true, region: 'North' },
  { id: 'c_lakeside', name: 'Lakeside', aliases: ['lake side', 'lake'], lat: 45.47, lon: -73.62, surface: 'hard', indoor: false, region: 'South' },
  { id: 'c_hilltop', name: 'Hilltop Club', aliases: ['hilltop', 'hill top'], lat: 45.53, lon: -73.63, surface: 'clay', indoor: false, region: 'North' },
];

const COLORS = ['#2E7D32', '#1565C0', '#AD1457', '#EF6C00', '#6A1B9A', '#00838F', '#5D4037', '#C62828', '#283593', '#558B2F', '#4E342E', '#00695C', '#9E9D24', '#37474F', '#D84315', '#7B1FA2'];

function strokes(level: number, bias: Partial<StrokeRatings> = {}): StrokeRatings {
  const base = Math.round(Math.min(10, Math.max(1, (level - 1.5) * 1.8)));
  return {
    serve: base, return: base, forehand: base + 1, backhand: base - 1, volley: base - 1,
    overhead: base, movement: base, mental: base, ...bias,
  };
}

/** Small deterministic PRNG so the demo looks the same on every device. */
function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

const PEOPLE: [string, number, string, string[], Partial<StrokeRatings>?][] = [
  ['You', 3.5, 'South', ['c_riverside', 'c_central', 'c_northside'], { backhand: 4, serve: 5, forehand: 7 }],
  ['Alex Martin', 3.5, 'South', ['c_riverside', 'c_lakeside']],
  ['Sam Rivera', 3.5, 'South', ['c_central', 'c_riverside'], { volley: 7 }],
  ['Jordan Lee', 4.0, 'North', ['c_northside', 'c_hilltop']],
  ['Priya Shah', 3.0, 'South', ['c_riverside', 'c_central']],
  ['Noah Dubois', 4.0, 'South', ['c_central', 'c_northside'], { serve: 8 }],
  ['Mia Chen', 3.5, 'North', ['c_northside', 'c_riverside']],
  ['Leo Rossi', 3.0, 'South', ['c_lakeside', 'c_riverside']],
  ['Emma Novak', 4.5, 'North', ['c_hilltop', 'c_northside']],
  ['Lucas Tremblay', 3.5, 'South', ['c_riverside', 'c_central', 'c_lakeside']],
  ['Zoe Adams', 3.0, 'North', ['c_northside']],
  ['Omar Haddad', 4.0, 'South', ['c_central', 'c_riverside']],
  ['Chloe Martin', 3.5, 'South', ['c_central', 'c_northside']],
  ['Ethan Wong', 4.5, 'North', ['c_hilltop', 'c_northside']],
  ['Sofia Lopez', 3.0, 'South', ['c_riverside', 'c_lakeside']],
  ['Ben Okafor', 3.5, 'North', ['c_northside', 'c_central']],
];

export const ME = 'p_0';

export function buildSeed(now = new Date()) {
  const r = rng(42);
  const players: Player[] = PEOPLE.map(([name, level, region, prefs, bias], i) => ({
    id: `p_${i}`,
    name,
    level,
    levelSource: i === 0 ? 'self' : 'matches',
    rating: levelToRating(level),
    ratingHistory: [],
    region,
    section: 'Metro',
    divisionIds: [],
    courtPrefs: prefs,
    strokes: strokes(level, bias),
    strokeHistory: [],
    standby: i % 3 !== 1,
    reliability: 85 + Math.round(r() * 15),
    maxMatchesPerWeek: 1 + (i % 3 === 0 ? 1 : 0),
    isAdmin: i === 0,
    color: COLORS[i % COLORS.length],
  }));

  const season = `${now.getFullYear()} Winter`;
  const divisions: Division[] = [
    {
      id: 'd_open35', name: '3.5 Open', minLevel: 3.25, maxLevel: 3.75, region: 'All', format: 'round-robin',
      playerIds: players.filter((p) => p.level === 3.5).map((p) => p.id), season, entryFee: 40, currency: 'USD',
      sponsorAmount: 150, prizeSplit: [50, 30, 20], matchesPerWeek: 1,
    },
    {
      id: 'd_ladder40', name: '4.0+ Ladder', minLevel: 3.75, maxLevel: 5, region: 'All', format: 'ladder',
      playerIds: players.filter((p) => p.level >= 4).map((p) => p.id), season, entryFee: 30, currency: 'USD',
      sponsorAmount: 0, prizeSplit: [60, 40], matchesPerWeek: 1,
    },
    {
      id: 'd_box30', name: '3.0 Box South', minLevel: 2.75, maxLevel: 3.25, region: 'South', format: 'box',
      playerIds: players.filter((p) => p.level === 3).map((p) => p.id), season, entryFee: 25, currency: 'USD',
      sponsorAmount: 50, prizeSplit: [70, 30], matchesPerWeek: 1,
    },
  ];
  divisions[1].ladder = [...divisions[1].playerIds].sort((a, b) => (players.find((p) => p.id === b)!.level - players.find((p) => p.id === a)!.level));
  for (const d of divisions) for (const id of d.playerIds) players.find((p) => p.id === id)!.divisionIds.push(d.id);

  // Availability: this week and next week, 2–4 windows each.
  const thisWeek = weekStartOf(now);
  const availability: AvailabilitySlot[] = [];
  const windows: [number, number][] = [[7 * 60, 10 * 60], [12 * 60, 14 * 60], [17 * 60 + 30, 21 * 60], [18 * 60, 21 * 60], [9 * 60, 13 * 60]];
  for (const p of players) {
    for (const w of [thisWeek, addDays(thisWeek, 7)]) {
      const n = 2 + Math.floor(r() * 3);
      const days = new Set<number>();
      while (days.size < n) days.add(Math.floor(r() * 7));
      for (const d of days) {
        const [s, e] = d >= 5 ? windows[4] : windows[Math.floor(r() * 4)];
        availability.push({
          id: `a_${p.id}_${w}_${d}`, playerId: p.id, weekStart: w, day: d as Weekday, start: s, end: e,
          courtIds: [], status: p.id === ME && w !== thisWeek ? 'proposed' : 'confirmed', source: 'recurring',
        });
      }
    }
  }
  // Guarantee the demo user overlaps with several people on Tue & Sat.
  for (const id of [ME, 'p_1', 'p_2', 'p_9', 'p_12', 'p_15']) {
    availability.push({ id: `a_${id}_tue`, playerId: id, weekStart: thisWeek, day: 1, start: 18 * 60, end: 21 * 60, courtIds: [], status: 'confirmed', source: 'manual' });
    availability.push({ id: `a_${id}_sat`, playerId: id, weekStart: addDays(thisWeek, 7), day: 5, start: 9 * 60, end: 12 * 60, courtIds: [], status: id === ME ? 'proposed' : 'confirmed', source: 'manual' });
  }

  // History: completed matches over the last 8 weeks for trajectories & standings.
  const matches: Match[] = [];
  let mi = 0;
  for (const d of divisions) {
    const ids = d.playerIds;
    for (let wk = 8; wk >= 1; wk--) {
      for (let k = 0; k + 1 < ids.length; k += 2) {
        const rot = (k + wk) % ids.length;
        const a = ids[rot];
        const b = ids[(rot + 1 + (wk % Math.max(1, ids.length - 1))) % ids.length];
        if (a === b) continue;
        const start = slotDate(addDays(thisWeek, -7 * wk), 1 + (k % 5), 18 * 60);
        const aWins = r() < 0.5 + (levelOf(players, a) - levelOf(players, b)) * 0.4 + (a === ME ? 0.1 : 0);
        const sets = aWins
          ? [{ a: 6, b: 2 + Math.floor(r() * 4) }, { a: 6, b: Math.floor(r() * 5) }]
          : [{ a: 3 + Math.floor(r() * 3), b: 6 }, { a: 6, b: 4 }, { a: 4 + Math.floor(r() * 2), b: 7 }];
        const id = `m_${mi++}`;
        matches.push({
          id, divisionId: d.id, playerA: a, playerB: b, courtId: players.find((p) => p.id === a)!.courtPrefs[0],
          start: start.toISOString(), durationMin: 90, status: 'completed', confirmations: { [a]: true, [b]: true },
          createdVia: 'auto',
          score: {
            sets, winnerId: aWins ? a : b, outcome: 'normal', submittedBy: a, submittedAt: start.toISOString(),
            confirmedBy: b, history: [],
          },
        });
      }
    }
  }
  // Upcoming
  const tue = slotDate(thisWeek, 1, 18 * 60 + 30);
  const upcomingStart = tue.getTime() > now.getTime() ? tue : slotDate(addDays(thisWeek, 7), 1, 18 * 60 + 30);
  matches.push({
    id: 'm_up1', divisionId: 'd_open35', playerA: ME, playerB: 'p_1', courtId: 'c_riverside', start: upcomingStart.toISOString(),
    durationMin: 90, status: 'confirmed', confirmations: { [ME]: true, p_1: true }, createdVia: 'auto',
  });
  matches.push({
    id: 'm_up2', divisionId: 'd_open35', playerA: 'p_2', playerB: ME, courtId: 'c_central',
    start: slotDate(addDays(thisWeek, 7), 5, 9 * 60 + 30).toISOString(), durationMin: 90, status: 'proposed',
    confirmations: { p_2: true }, createdVia: 'auto',
  });
  // One awaiting my score confirmation, one disputed (for the admin queue)
  const lastWeek = slotDate(addDays(thisWeek, -7), 3, 19 * 60).toISOString();
  matches.push({
    id: 'm_conf', divisionId: 'd_open35', playerA: 'p_12', playerB: ME, courtId: 'c_central', start: lastWeek, durationMin: 90,
    status: 'completed', confirmations: { p_12: true, [ME]: true }, createdVia: 'auto',
    score: { sets: [{ a: 6, b: 4 }, { a: 3, b: 6 }, { a: 10, b: 7 }], winnerId: 'p_12', outcome: 'normal', submittedBy: 'p_12', submittedAt: lastWeek, history: [] },
  });
  matches.push({
    id: 'm_disp', divisionId: 'd_ladder40', playerA: 'p_3', playerB: 'p_5', courtId: 'c_northside', start: lastWeek, durationMin: 90,
    status: 'disputed', confirmations: { p_3: true, p_5: true }, createdVia: 'ladder-challenge',
    score: { sets: [{ a: 6, b: 4 }, { a: 7, b: 6, tb: 5 }], winnerId: 'p_3', outcome: 'normal', submittedBy: 'p_3', submittedAt: lastWeek, history: [] },
    dispute: { by: 'p_5', reason: 'Second set was 6-7, I won the tiebreak 7-5. Third set not played due to court time.', status: 'open', createdAt: lastWeek },
  });

  const payments: Payment[] = [];
  for (const d of divisions) {
    d.playerIds.forEach((pid, i) => payments.push({
      id: `pay_${d.id}_${pid}`, divisionId: d.id, playerId: pid, amount: d.entryFee, kind: 'entry',
      status: pid === ME || i % 4 === 3 ? 'pending' : 'paid', at: now.toISOString(),
    }));
    if (d.sponsorAmount) payments.push({ id: `pay_${d.id}_sponsor`, divisionId: d.id, playerId: 'sponsor', amount: d.sponsorAmount, kind: 'sponsor', status: 'paid', at: now.toISOString(), reference: 'Local Pro Shop' });
  }

  const feedback: Feedback[] = [
    { id: 'f_1', playerId: 'p_3', kind: 'feature', text: 'Let me set a recurring availability so I do not repeat it every week.', createdAt: now.toISOString(), status: 'planned', upvotes: ['p_1', 'p_5', 'p_8'] },
    { id: 'f_2', playerId: 'p_7', kind: 'improvement', text: 'Show court surface next to the court name.', createdAt: now.toISOString(), status: 'done', upvotes: ['p_2'] },
  ];

  return { players, courts: COURTS, divisions, availability, matches, payments, feedback, ideas: IDEAS };
}

function levelOf(players: Player[], id: string) {
  return players.find((p) => p.id === id)!.level;
}

/** Scaling ideas — scored by the product team (RICE-like) and rated by users in-app. */
export const IDEAS: Idea[] = [
  { id: 'i_coach_market', title: 'Coach marketplace', summary: 'Certified coaches list lesson slots; the same availability engine matches players to lessons. Coaches get paid in-app, we take a small fee.', audience: 'coaches', reach: 8, impact: 9, confidence: 7, effort: 6, ratings: { p_3: 5, p_8: 4 }, proposedBy: 'team' },
  { id: 'i_video_review', title: 'Paid video reviews by coaches', summary: 'Players upload a clip; a coach returns stroke-by-stroke annotations and a level. Reuses the intake video flow.', audience: 'coaches', reach: 6, impact: 8, confidence: 8, effort: 3, ratings: { p_1: 5 }, proposedBy: 'team' },
  { id: 'i_school_portal', title: 'Tennis school portal', summary: 'Schools manage groups, courts, coaches and term enrolment; their students flow into internal leagues and our public divisions.', audience: 'schools', reach: 7, impact: 9, confidence: 6, effort: 8, ratings: { p_5: 4 }, proposedBy: 'team' },
  { id: 'i_court_booking', title: 'Court booking integration', summary: 'Book and pay for the court automatically when a match is confirmed (club APIs / municipal booking systems).', audience: 'clubs', reach: 9, impact: 9, confidence: 5, effort: 7, ratings: { p_2: 5, p_9: 5, p_12: 4 }, proposedBy: 'team' },
  { id: 'i_club_whitelabel', title: 'White-label for clubs', summary: 'Clubs get their own branded app instance with members, internal ladders and court rules. SaaS subscription.', audience: 'clubs', reach: 6, impact: 8, confidence: 6, effort: 7, ratings: {}, proposedBy: 'team' },
  { id: 'i_ai_level', title: 'AI level estimation from video', summary: 'Pose estimation + ball tracking to estimate NTRP and per-stroke ratings; coach reviews low-confidence cases.', audience: 'platform', reach: 9, impact: 7, confidence: 4, effort: 9, ratings: { p_4: 3 }, proposedBy: 'team' },
  { id: 'i_sponsors', title: 'Local sponsor prize pools', summary: 'Pro shops and brands sponsor divisions, adding to prize money in exchange for in-app placement.', audience: 'sponsors', reach: 7, impact: 6, confidence: 7, effort: 3, ratings: { p_0: 4 }, proposedBy: 'team' },
  { id: 'i_doubles', title: 'Doubles & mixed doubles', summary: 'Team formation, partner matching by level and availability of 4 people.', audience: 'players', reach: 9, impact: 8, confidence: 8, effort: 5, ratings: { p_6: 5, p_10: 5, p_14: 4 }, proposedBy: 'team' },
  { id: 'i_junior', title: 'Junior programs & parent accounts', summary: 'Parents manage child profiles, consent, transport; age-group divisions run by schools.', audience: 'schools', reach: 6, impact: 7, confidence: 6, effort: 6, ratings: {}, proposedBy: 'team' },
  { id: 'i_training_plans', title: 'Personal training plans', summary: 'Weekly drills generated from stroke trajectory; coaches can assign and track plans for their students.', audience: 'coaches', reach: 7, impact: 7, confidence: 7, effort: 4, ratings: { p_0: 5 }, proposedBy: 'team' },
  { id: 'i_tournaments', title: 'Tournaments & play-offs', summary: 'End-of-season brackets from division standings with seeding, draws and live scores.', audience: 'players', reach: 8, impact: 7, confidence: 8, effort: 5, ratings: { p_8: 4 }, proposedBy: 'team' },
  { id: 'i_wearables', title: 'Smartwatch & sensor stats', summary: 'Import serve speed / shot counts from Apple Watch, Wear OS, or racket sensors into the trajectory page.', audience: 'players', reach: 4, impact: 5, confidence: 5, effort: 6, ratings: {}, proposedBy: 'team' },
  { id: 'i_federation', title: 'Federation / UTR rating sync', summary: 'Import and export official ratings (national federation, UTR, WTN) to seed levels and gain credibility.', audience: 'platform', reach: 7, impact: 6, confidence: 5, effort: 5, ratings: {}, proposedBy: 'team' },
  { id: 'i_corporate', title: 'Corporate leagues', summary: 'Companies sponsor internal leagues for employees as a wellness benefit; billed per seat.', audience: 'sponsors', reach: 5, impact: 7, confidence: 5, effort: 4, ratings: {}, proposedBy: 'team' },
  { id: 'i_pickleball', title: 'Other racket sports', summary: 'Same engine for pickleball, padel, squash and badminton — most code is sport-agnostic.', audience: 'platform', reach: 9, impact: 8, confidence: 6, effort: 5, ratings: { p_11: 4 }, proposedBy: 'team' },
];
