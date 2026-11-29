import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReport, dayKey, isRepeat, reportText, reportHtml } from '../src/shared/service-report.js';

const t0 = new Date(2026, 10, 29, 9, 0).getTime();
const min = (m) => t0 + m * 60000;
const verse = (m, v) => ({ at: min(m), kind: 'verse', label: `John 3:${v}`, bookIndex: 42, chapter: 3, verseStart: v, verseEnd: v, translation: 'KJV' });

const log = [
  { at: min(0), kind: 'plan', label: 'Praise and worship', minutes: 20 },
  { at: min(1), kind: 'song', label: 'Great Is Thy Faithfulness', songId: 's1', ccli: '18723', author: 'Chisholm' },
  { at: min(8), kind: 'song', label: 'Way Maker', songId: 's2' },
  { at: min(25), kind: 'plan', label: 'Sermon', minutes: 40 },
  { at: min(25), kind: 'caption', label: 'Pastor John', role: 'Senior Pastor' },
  { at: min(26), kind: 'listen', on: true },
  verse(30, 16),
  verse(31, 17),
  verse(32, 18),
  { at: min(40), kind: 'verse', label: 'Romans 8:28', bookIndex: 44, chapter: 8, verseStart: 28, verseEnd: 28, translation: 'KJV' },
  verse(45, 16),
  { at: min(50), kind: 'quote', label: 'Faith is the bridge' },
  { at: min(70), kind: 'listen', on: false },
  { at: min(72), kind: 'plan', label: 'Announcements', minutes: 5 },
  { at: min(73), kind: 'media', label: 'Youth Conference', mediaType: 'video', playId: 1 },
];

test('a service report from the day log', () => {
  const r = buildReport(log, { requests: [{ kind: 'prayer', at: min(30) }, { kind: 'question', at: min(31) }, { kind: 'prayer', at: min(-60 * 24) }] });
  assert.equal(r.day, '2026-11-29');
  assert.deepEqual(r.scriptures.map((s) => s.reference), ['John 3:16-18', 'Romans 8:28']);
  assert.deepEqual(r.songs.map((s) => s.title), ['Great Is Thy Faithfulness', 'Way Maker']);
  assert.deepEqual(r.parts.map((p) => [p.label, p.planned, p.actual]), [['Praise and worship', 20, 25], ['Sermon', 40, 47], ['Announcements', 5, null]]);
  assert.equal(r.listeningMinutes, 44);
  assert.deepEqual(r.requests, { prayer: 1, question: 1, testimony: 0 });
  assert.equal(r.speakers[0].role, 'Senior Pastor');
  assert.equal(r.media[0].label, 'Youth Conference');
  assert.ok(!r.timeline.some((e) => e.kind === 'listen'));
});

test('the report as text and as a page', () => {
  const r = buildReport(log);
  const text = reportText(r, 'SGMI');
  assert.match(text, /^SGMI: Service report/);
  assert.match(text, /Songs \(2\)\n- Great Is Thy Faithfulness – Chisholm \(CCLI 18723\)/);
  assert.match(text, /John 3:16-18 \(KJV\)/);
  const html = reportHtml({ ...r, quotes: [{ text: '<script>' }] }, 'SGMI');
  assert.ok(html.includes('&lt;script&gt;') && !html.includes('<script>'));
});

test('stepping through a song or deck is logged once', () => {
  const l = [{ at: min(0), kind: 'song', songId: 's1', label: 'A' }];
  assert.equal(isRepeat(l, { at: min(2), kind: 'song', songId: 's1', label: 'A' }), true);
  assert.equal(isRepeat(l, { at: min(2), kind: 'song', songId: 's2', label: 'B' }), false);
  assert.equal(isRepeat(l, { at: min(45), kind: 'song', songId: 's1', label: 'A' }), false);
  assert.equal(isRepeat([], { at: 1, kind: 'verse', label: 'John 3:16' }), false);
  assert.equal(dayKey(t0), '2026-11-29');
  assert.equal(buildReport([]).day, null);
});

import { normalizeAttendance } from '../src/shared/service-report.js';

test("the ushers' attendance goes into the report", () => {
  const a = normalizeAttendance({ men: '40', women: 55.4, children: -3, firstTimers: [{ name: ' Ada Obi ', from: 'Enugu' }, { name: '' }, { phone: '0803' }] });
  assert.deepEqual(a, { men: 40, women: 55, children: 0, firstTimers: [{ name: 'Ada Obi', from: 'Enugu' }], total: 95 });
  const r = buildReport([...log, { at: min(20), kind: 'attendance', men: 10, women: 12, children: 3, firstTimers: [] }, { at: min(40), kind: 'attendance', ...a }]);
  assert.equal(r.attendance.total, 95);
  assert.ok(!r.timeline.some((e) => e.kind === 'attendance'));
  assert.match(reportText(r), /Attendance: 95 \(men 40, women 55, children 0\)\nFirst timers \(1\): Ada Obi \(Enugu\)/);
  assert.equal(buildReport(log).attendance, null);
});
