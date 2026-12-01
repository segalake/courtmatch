import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAvailability } from '../src/lib/voiceParser';
import { COURTS } from '../src/lib/seed';

const fmt = (r: ReturnType<typeof parseAvailability>) =>
  r.slots.map((s) => `${s.day}:${s.start / 60}-${s.end / 60}${s.courtIds.length ? '@' + s.courtIds.join('+') : ''}`);

test('days sharing a period', () => {
  assert.deepEqual(fmt(parseAvailability('Monday and Wednesday evenings')), ['0:17-21', '2:17-21']);
});

test('explicit range with noon and a court', () => {
  assert.deepEqual(fmt(parseAvailability('Saturday from 9 to noon at Riverside', COURTS)), ['5:9-12@c_riverside']);
});

test('after 6 / before 10am', () => {
  assert.deepEqual(fmt(parseAvailability('Tuesday after 6, Thursday before 10am')), ['1:18-22', '3:7-10']);
});

test('weekdays except Wednesday', () => {
  assert.deepEqual(fmt(parseAvailability('weekday evenings except Wednesday')), ['0:17-21', '1:17-21', '3:17-21', '4:17-21']);
});

test('negation of several days then positive statement', () => {
  const r = parseAvailability('Every day after 7pm but not Friday or Saturday. Sunday morning works');
  assert.ok(!r.slots.some((s) => s.day === 4 || s.day === 5));
  assert.ok(r.slots.some((s) => s.day === 6 && s.start === 8 * 60));
});

test('between X and Y with second range on same day', () => {
  assert.deepEqual(fmt(parseAvailability('Sunday between 2 and 4 and 6 to 8pm')), ['6:14-16', '6:18-20']);
});

test('number words and next week', () => {
  const r = parseAvailability('next week friday from six to nine');
  assert.equal(r.weekOffset, 1);
  assert.deepEqual(fmt(r), ['4:18-21']);
});

test('courts-only clause adds courts to the previous slots', () => {
  const r = parseAvailability('Thursday 7 to 9pm at Riverside or Central Park', COURTS);
  assert.deepEqual(fmt(r), ['3:19-21@c_riverside+c_central']);
});

test('day alone means any time', () => {
  assert.deepEqual(fmt(parseAvailability('Saturday')), ['5:8-21']);
});

test('reports when nothing is recognised', () => {
  const r = parseAvailability('hello there');
  assert.equal(r.slots.length, 0);
  assert.ok(r.notes.length > 0);
});
