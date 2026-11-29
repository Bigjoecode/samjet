import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLibrary, recordingTime, searchSermons } from '../src/shared/sermon-library.js';

const at = (h, m) => new Date(2026, 10, 29, h, m).getTime();
const transcripts = [
  {
    id: 'tr1', title: 'Grace for the waiting', startedAt: at(10, 40), lastAt: at(11, 25),
    lines: [{ at: at(10, 41), text: 'Church, we must learn to forgive' }, { at: at(10, 42), text: 'one another, as Christ forgave us.' }, { at: at(10, 50), text: 'Waiting is not wasting.' }],
    refs: [{ reference: 'Ephesians 4:32' }],
  },
  { id: 'tr0', title: '', startedAt: new Date(2026, 10, 22, 10, 30).getTime(), lastAt: new Date(2026, 10, 22, 11, 0).getTime(), lines: [{ at: new Date(2026, 10, 22, 10, 31).getTime(), text: 'Forgive and you will be forgiven.' }], refs: [] },
  { id: 'empty', startedAt: at(9, 0), lines: [] },
];
const logs = {
  '2026-11-29': [
    { at: at(10, 35), kind: 'caption', label: 'Pastor John Doe', role: 'Senior Pastor' },
    { at: at(10, 55), kind: 'verse', label: 'Isaiah 40:31' },
    { at: at(10, 56), kind: 'verse', label: 'Ephesians 4:32' },
    { at: at(13, 0), kind: 'verse', label: 'Psalms 23:1' }, // long after the sermon
  ],
};
const recordings = [{ name: 'Sermon 2026-11-29 10.40.webm', size: 1000 }, { name: 'Sermon 2026-11-15 10.30.webm', size: 500 }, { name: 'notes.txt' }];

test('the sermon library brings each sermon together', () => {
  const lib = buildLibrary({ transcripts, logs, recordings, contents: [{ id: 'c1', kind: 'notes', title: 'Notes', transcriptId: 'tr1', published: true }] });
  assert.deepEqual(lib.map((e) => e.id), ['tr1', 'tr0', 'rec:Sermon 2026-11-15 10.30.webm']);
  const [s] = lib;
  assert.equal(s.day, '2026-11-29');
  assert.equal(s.minutes, 45);
  assert.equal(s.words, 16);
  assert.deepEqual(s.preacher, { name: 'Pastor John Doe', role: 'Senior Pastor' });
  assert.deepEqual(s.scriptures, ['Ephesians 4:32', 'Isaiah 40:31']);
  assert.deepEqual(s.recordings, ['Sermon 2026-11-29 10.40.webm']);
  assert.deepEqual(s.contents, [{ id: 'c1', kind: 'notes', title: 'Notes', published: true }]);
  assert.equal(lib[1].preacher, null);
  assert.equal(recordingTime('notes.txt'), null);
});

test('searching every sermon for words', () => {
  const hits = searchSermons(transcripts, 'forgive');
  assert.deepEqual(hits.map((h) => h.id), ['tr1', 'tr0']);
  assert.match(hits[0].snippet, /forgive one another/);
  // Words split across two lines are still found together.
  assert.equal(searchSermons(transcripts, 'forgive one another').length, 1);
  assert.equal(searchSermons(transcripts, 'waiting wasting')[0].id, 'tr1');
  assert.deepEqual(searchSermons(transcripts, 'x'), []);
  assert.deepEqual(searchSermons(transcripts, 'nothing like this'), []);
});
