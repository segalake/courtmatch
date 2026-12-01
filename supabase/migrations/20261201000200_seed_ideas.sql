-- Growth-ideas catalogue (team analysis). Players rate them in the app.
insert into public.ideas (id, title, summary, audience, reach, impact, confidence, effort, proposed_by) values
  ('i_coach_market', 'Coach marketplace', 'Certified coaches list lesson slots; the same availability engine matches players to lessons. Coaches get paid in-app, we take a small fee.', 'coaches', 8, 9, 7, 6, 'team'),
  ('i_video_review', 'Paid video reviews by coaches', 'Players upload a clip; a coach returns stroke-by-stroke annotations and a level. Reuses the intake video flow.', 'coaches', 6, 8, 8, 3, 'team'),
  ('i_school_portal', 'Tennis school portal', 'Schools manage groups, courts, coaches and term enrolment; their students flow into internal leagues and our public divisions.', 'schools', 7, 9, 6, 8, 'team'),
  ('i_court_booking', 'Court booking integration', 'Book and pay for the court automatically when a match is confirmed (club APIs / municipal booking systems).', 'clubs', 9, 9, 5, 7, 'team'),
  ('i_club_whitelabel', 'White-label for clubs', 'Clubs get their own branded app instance with members, internal ladders and court rules. SaaS subscription.', 'clubs', 6, 8, 6, 7, 'team'),
  ('i_ai_level', 'AI level estimation from video', 'Pose estimation + ball tracking to estimate NTRP and per-stroke ratings; coach reviews low-confidence cases.', 'platform', 9, 7, 4, 9, 'team'),
  ('i_sponsors', 'Local sponsor prize pools', 'Pro shops and brands sponsor divisions, adding to prize money in exchange for in-app placement.', 'sponsors', 7, 6, 7, 3, 'team'),
  ('i_doubles', 'Doubles & mixed doubles', 'Team formation, partner matching by level and availability of 4 people.', 'players', 9, 8, 8, 5, 'team'),
  ('i_junior', 'Junior programs & parent accounts', 'Parents manage child profiles, consent, transport; age-group divisions run by schools.', 'schools', 6, 7, 6, 6, 'team'),
  ('i_training_plans', 'Personal training plans', 'Weekly drills generated from stroke trajectory; coaches can assign and track plans for their students.', 'coaches', 7, 7, 7, 4, 'team'),
  ('i_tournaments', 'Tournaments & play-offs', 'End-of-season brackets from division standings with seeding, draws and live scores.', 'players', 8, 7, 8, 5, 'team'),
  ('i_wearables', 'Smartwatch & sensor stats', 'Import serve speed / shot counts from Apple Watch, Wear OS, or racket sensors into the trajectory page.', 'players', 4, 5, 5, 6, 'team'),
  ('i_federation', 'Federation / UTR rating sync', 'Import and export official ratings (national federation, UTR, WTN) to seed levels and gain credibility.', 'platform', 7, 6, 5, 5, 'team'),
  ('i_corporate', 'Corporate leagues', 'Companies sponsor internal leagues for employees as a wellness benefit; billed per seat.', 'sponsors', 5, 7, 5, 4, 'team'),
  ('i_pickleball', 'Other racket sports', 'Same engine for pickleball, padel, squash and badminton — most code is sport-agnostic.', 'platform', 9, 8, 6, 5, 'team')
on conflict (id) do nothing;
