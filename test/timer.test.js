import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LOOK, adjust, newTimer, nextPart, parseRunOrder, pause, resume, startPart, timerView } from '../src/shared/timer.js';

const parts = [
  { name: 'Worship', seconds: 1200 },
  { name: 'Sermon', seconds: 2700 },
];
const MIN = 60000;

test('counts down, turns amber near the end, then counts over', () => {
  let t = startPart(newTimer(parts), 0, 0);
  assert.deepEqual(timerView(t, DEFAULT_LOOK, 0), { active: true, name: 'Worship', text: '20:00', phase: 'ok', running: true, next: 'Sermon' });
  assert.equal(timerView(t, DEFAULT_LOOK, 1000).text, '19:59');
  assert.equal(timerView(t, DEFAULT_LOOK, 18 * MIN + 1).phase, 'warn');
  assert.equal(timerView(t, DEFAULT_LOOK, 20 * MIN).text, '0:00');
  assert.equal(timerView(t, DEFAULT_LOOK, 20 * MIN).phase, 'over');
  assert.equal(timerView(t, DEFAULT_LOOK, 21 * MIN + 5000).text, '+1:05');
  assert.equal(timerView(t, { ...DEFAULT_LOOK, atZero: 'timeUp' }, 21 * MIN).text, 'Time up');
});

test('pause, resume, add and take off a minute', () => {
  let t = startPart(newTimer(parts), 1, 0);
  t = pause(t, 5 * MIN);
  assert.equal(timerView(t, DEFAULT_LOOK, 30 * MIN).text, '40:00'); // paused time does not count
  t = resume(t, 30 * MIN);
  assert.equal(timerView(t, DEFAULT_LOOK, 31 * MIN).text, '39:00');
  t = adjust(t, 60);
  assert.equal(timerView(t, DEFAULT_LOOK, 31 * MIN).text, '40:00');
  t = adjust(adjust(t, -60), -60);
  assert.equal(timerView(t, DEFAULT_LOOK, 31 * MIN).text, '38:00');
});

test('next part moves through the run order and stops after the last', () => {
  let t = startPart(newTimer(parts), 0, 0);
  t = nextPart(t, MIN);
  assert.equal(timerView(t, DEFAULT_LOOK, MIN).name, 'Sermon');
  assert.equal(timerView(t, DEFAULT_LOOK, MIN).text, '45:00');
  assert.equal(timerView(t, DEFAULT_LOOK, MIN).next, null);
  t = nextPart(t, 2 * MIN);
  assert.equal(timerView(t, DEFAULT_LOOK, 2 * MIN).active, false);
});

test('reads an order of service with durations', () => {
  assert.deepEqual(
    parseRunOrder(`Order of Service
1. Opening prayer - 5 mins
2. Praise and Worship (20 min)
• Choir: 10 minutes
- Sermon 1hr
Offering 7m
Announcements`),
    [
      { name: 'Opening prayer', seconds: 300 },
      { name: 'Praise and Worship', seconds: 1200 },
      { name: 'Choir', seconds: 600 },
      { name: 'Sermon', seconds: 3600 },
      { name: 'Offering', seconds: 420 },
      { name: 'Announcements', seconds: 300 },
    ]
  );
});

test('reads an order of service with start times', () => {
  assert.deepEqual(
    parseRunOrder(`9:00am Prayer
9:15 Praise and worship
9:45 - Special number
10:00 Sermon
11:00 Closing`),
    [
      { name: 'Prayer', seconds: 900 },
      { name: 'Praise and worship', seconds: 1800 },
      { name: 'Special number', seconds: 900 },
      { name: 'Sermon', seconds: 3600 },
      { name: 'Closing', seconds: 300 },
    ]
  );
});
