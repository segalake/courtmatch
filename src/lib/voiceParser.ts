/**
 * Turns a spoken (or typed) sentence into availability slots.
 *
 *   "Monday and Wednesday evenings, Saturday from 9 to noon at Riverside,
 *    but not Friday"  →  Mon 5pm–9pm, Wed 5pm–9pm, Sat 9am–12pm @ Riverside
 *
 * Deliberately rule-based so it works offline, instantly and on old phones.
 * A server-side LLM parser can be plugged in later (see docs/ARCHITECTURE.md)
 * with this one as the fallback.
 */
import type { Court, Weekday } from './types';

export interface ParsedSlot {
  day: Weekday;
  start: number; // minutes
  end: number;
  courtIds: string[];
}

export interface ParseResult {
  slots: ParsedSlot[];
  weekOffset: number; // 0 = this week, 1 = next week
  courtIds: string[]; // courts mentioned anywhere
  excluded: { day: Weekday; start: number; end: number }[];
  notes: string[];
}

type Range = [number, number];

const DAY_PATTERNS: [RegExp, Weekday[]][] = [
  [/\bmon(day)?s?\b/, [0]],
  [/\btue(s|sday)?s?\b/, [1]],
  [/\bwed(nesday)?s?\b/, [2]],
  [/\bthu(r|rs|rsday)?s?\b/, [3]],
  [/\bfri(day)?s?\b/, [4]],
  [/\bsat(urday)?s?\b/, [5]],
  [/\bsun(day)?s?\b/, [6]],
  [/\bweek ?days?\b/, [0, 1, 2, 3, 4]],
  [/\bweek ?ends?\b/, [5, 6]],
  [/\b(every ?day|daily|any ?day|all week)\b/, [0, 1, 2, 3, 4, 5, 6]],
];

const PERIODS: [RegExp, Range, 'am' | 'pm'][] = [
  [/\bearly morning\b/, [6 * 60, 9 * 60], 'am'],
  [/\blate afternoon\b/, [15 * 60, 18 * 60], 'pm'],
  [/\bmornings?\b/, [8 * 60, 12 * 60], 'am'],
  [/\b(lunch ?time|lunch|midday)\b/, [12 * 60, 14 * 60], 'pm'],
  [/\bafternoons?\b/, [12 * 60, 17 * 60], 'pm'],
  [/\b(evenings?|after work)\b/, [17 * 60, 21 * 60], 'pm'],
  [/\b(tonight|nights?)\b/, [19 * 60, 22 * 60], 'pm'],
  [/\b(all day|any ?time|whenever)\b/, [8 * 60, 21 * 60], 'am'],
];

const NUMBER_WORDS: Record<string, string> = {
  one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7',
  eight: '8', nine: '9', ten: '10', eleven: '11', twelve: '12',
};

const DEFAULT_RANGE: Range = [8 * 60, 21 * 60];
const AT_DURATION = 120;

function normalize(input: string): string {
  let t = ` ${input.toLowerCase()} `;
  t = t.replace(/a\.m\.?/g, 'am').replace(/p\.m\.?/g, 'pm').replace(/o'?clock/g, '');
  t = t.replace(/[’']/g, '');
  t = t.replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/g, (w) => NUMBER_WORDS[w]);
  t = t.replace(/\bhalf past (\d{1,2})/g, '$1:30').replace(/\bquarter past (\d{1,2})/g, '$1:15');
  t = t.replace(/\bnoon\b/g, '12pm').replace(/\bmidnight\b/g, '11:59pm');
  // "between 6 and 8" → "6 to 8" (so the "and" isn't treated as a separator)
  t = t.replace(/\bbetween\s+([\d:apm ]+?)\s+and\s+(\d)/g, '$1 to $2');
  // negations become their own clauses
  t = t.replace(/\b(but not|except( for| on)?|apart from|other than|not on|not|cant do|cannot do|cant make|busy on|busy|unavailable on|unavailable)\b/g, ' , NEG ');
  return t;
}

function to24(h: number, min: number, mer: string | undefined, ctx: 'am' | 'pm' | undefined): number {
  if (mer === 'am') return (h % 12) * 60 + min;
  if (mer === 'pm') return ((h % 12) + 12) * 60 + min;
  if (h > 12) return h * 60 + min; // 24h clock e.g. 18:30
  if (h === 12) return 12 * 60 + min;
  if (ctx === 'pm') return (h + 12) * 60 + min;
  if (ctx === 'am') return h * 60 + min;
  // tennis heuristic: 1–6 means afternoon/evening, 7–11 morning
  return (h <= 6 ? h + 12 : h) * 60 + min;
}

function parseTimes(clause: string, ctx: 'am' | 'pm' | undefined): { ranges: Range[]; rest: string } {
  const ranges: Range[] = [];
  let rest = clause;
  const rangeRe = /(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:-|–|to|until|till|til)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/g;
  rest = rest.replace(rangeRe, (_m, h1, m1, mer1, h2, m2, mer2) => {
    const endMer = mer2 as string | undefined;
    let startMer = mer1 as string | undefined;
    // "9 to 11am", "6 to 8pm" — start shares the end meridiem when that keeps start < end
    if (!startMer && endMer) {
      const s = Number(h1) % 12;
      const e = Number(h2) % 12;
      startMer = s <= e || endMer === 'am' ? endMer : 'am';
    }
    let s = to24(Number(h1), Number(m1 ?? 0), startMer, ctx);
    let e = to24(Number(h2), Number(m2 ?? 0), endMer ?? startMer, ctx);
    if (!endMer && e <= s && e + 12 * 60 <= 24 * 60) e += 12 * 60; // "11 to 1" → 11am–1pm
    if (e > s) ranges.push([s, e]);
    return ' ';
  });
  const singleRe = /\b(at|around|from|after|before|by|starting|start at|until|till)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/g;
  rest = rest.replace(singleRe, (_m, kw, h, m, mer) => {
    const t = to24(Number(h), Number(m ?? 0), mer, ctx);
    if (kw === 'after' || kw === 'from' || kw === 'starting' || kw === 'start at') ranges.push([t, Math.max(t + AT_DURATION, 22 * 60)]);
    else if (kw === 'before' || kw === 'by' || kw === 'until' || kw === 'till') ranges.push([Math.min(7 * 60, t - AT_DURATION), t]);
    else ranges.push([t, t + AT_DURATION]);
    return ' ';
  });
  rest = rest.replace(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/g, (_m, h, m, mer) => {
    const t = to24(Number(h), Number(m ?? 0), mer, ctx);
    ranges.push([t, t + AT_DURATION]);
    return ' ';
  });
  return { ranges, rest };
}

function findCourts(clause: string, courts: Court[]): string[] {
  const found: string[] = [];
  for (const c of courts) {
    const names = [c.name, ...c.aliases].map((n) => n.toLowerCase());
    if (names.some((n) => n.length > 2 && clause.includes(n))) found.push(c.id);
  }
  return found;
}

function mergeSlots(slots: ParsedSlot[]): ParsedSlot[] {
  const sorted = [...slots].sort((a, b) => a.day - b.day || a.start - b.start);
  const out: ParsedSlot[] = [];
  for (const s of sorted) {
    const last = out[out.length - 1];
    if (last && last.day === s.day && s.start <= last.end && sameCourts(last.courtIds, s.courtIds)) {
      last.end = Math.max(last.end, s.end);
    } else out.push({ ...s, courtIds: [...s.courtIds] });
  }
  return out;
}

const sameCourts = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

function subtract(slots: ParsedSlot[], day: Weekday, [s, e]: Range): ParsedSlot[] {
  const out: ParsedSlot[] = [];
  for (const slot of slots) {
    if (slot.day !== day || e <= slot.start || s >= slot.end) {
      out.push(slot);
      continue;
    }
    if (slot.start < s) out.push({ ...slot, end: s });
    if (slot.end > e) out.push({ ...slot, start: e });
  }
  return out;
}

export function parseAvailability(input: string, courts: Court[] = [], today: Date = new Date()): ParseResult {
  const text = normalize(input);
  const notes: string[] = [];
  let weekOffset = 0;
  if (/\bnext week\b/.test(text)) weekOffset = 1;

  const todayWd = ((today.getDay() + 6) % 7) as Weekday;
  // Sentences reset negation; clauses inside a sentence share it.
  const clauses: string[] = [];
  for (const sentence of text.split(/[;.!?]/)) {
    clauses.push(...sentence.split(/,|\band\b|\balso\b|\bthen\b|\bplus\b|\bor\b/).map((c) => c.trim()).filter(Boolean));
    clauses.push('__END__');
  }

  let slots: ParsedSlot[] = [];
  const negations: { days: Weekday[]; ranges: Range[] }[] = [];
  let pendingDays: Weekday[] = [];
  let lastDays: Weekday[] = [];
  let lastCreated: ParsedSlot[] = [];
  const globalCourts = new Set<string>();
  let negMode = false;

  for (const raw of clauses) {
    if (raw === '__END__') {
      negMode = false;
      continue;
    }
    let clause = ` ${raw} `;
    const isNeg = clause.includes('NEG');
    clause = clause.replace(/NEG/g, ' ');
    if (isNeg) negMode = true;

    const days: Weekday[] = [];
    for (const [re, ds] of DAY_PATTERNS) if (re.test(clause)) days.push(...ds);
    if (/\btoday\b/.test(clause)) days.push(todayWd);
    if (/\btomorrow\b/.test(clause)) days.push(((todayWd + 1) % 7) as Weekday);
    if (/\btonight\b/.test(clause)) days.push(todayWd);
    const uniqDays = [...new Set(days)];

    let ctx: 'am' | 'pm' | undefined;
    const periodRanges: Range[] = [];
    for (const [re, r, mer] of PERIODS) {
      if (re.test(clause)) {
        ctx = ctx ?? mer;
        periodRanges.push(r);
        clause = clause.replace(re, ' ');
      }
    }
    const { ranges: explicit } = parseTimes(clause, ctx);
    const ranges = explicit.length ? explicit : periodRanges;
    const clauseCourts = findCourts(raw.toLowerCase(), courts);
    clauseCourts.forEach((c) => globalCourts.add(c));

    // "…but not Friday, Saturday morning works" → positive words end the negation.
    if (!isNeg && /\b(free|available|works?|can do|can play|good|fine|ok|okay)\b/.test(clause)) negMode = false;

    if (negMode) {
      const targetDays = uniqDays.length ? uniqDays : lastDays;
      if (targetDays.length) negations.push({ days: targetDays, ranges });
      continue;
    }

    let targets: Weekday[] = [];
    if (uniqDays.length && ranges.length) targets = [...new Set([...pendingDays, ...uniqDays])];
    else if (uniqDays.length) {
      pendingDays = [...new Set([...pendingDays, ...uniqDays])];
      if (clauseCourts.length) lastCreated = [];
      continue;
    } else if (ranges.length) targets = pendingDays.length ? pendingDays : lastDays;
    else {
      // courts-only clause, e.g. "at Riverside or Central"
      if (clauseCourts.length && lastCreated.length) lastCreated.forEach((s) => s.courtIds.push(...clauseCourts.filter((c) => !s.courtIds.includes(c))));
      continue;
    }
    if (!targets.length) {
      notes.push(`Heard a time ("${raw.trim()}") but no day — add a day to use it.`);
      continue;
    }
    lastCreated = [];
    for (const d of targets) for (const [s, e] of ranges) {
      const slot: ParsedSlot = { day: d, start: s, end: e, courtIds: [...clauseCourts] };
      slots.push(slot);
      lastCreated.push(slot);
    }
    lastDays = targets;
    pendingDays = [];
  }
  for (const d of pendingDays) slots.push({ day: d, start: DEFAULT_RANGE[0], end: DEFAULT_RANGE[1], courtIds: [] });

  const excluded: ParseResult['excluded'] = [];
  for (const n of negations) for (const d of n.days) {
    const rs = n.ranges.length ? n.ranges : [[0, 24 * 60] as Range];
    for (const r of rs) {
      slots = subtract(slots, d, r);
      excluded.push({ day: d, start: r[0], end: r[1] });
    }
  }

  slots = mergeSlots(slots.filter((s) => s.end - s.start >= 60));
  if (!slots.length) notes.push('No availability recognised. Try e.g. "Tuesday after 6 and Saturday morning at Riverside".');
  return { slots, weekOffset, courtIds: [...globalCourts], excluded, notes };
}
