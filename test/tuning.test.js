import test from 'node:test';
import assert from 'node:assert/strict';
import { recheck, tuningReport, tuningSummary } from '../src/shared/tuning.js';
import { findReferences } from '../src/shared/reference-parser.js';

const session = {
  name: 'Pst Sam, 22 Nov',
  version: '0.12.4',
  startedAt: Date.UTC(2026, 10, 22, 10),
  lines: [
    { t: 65, text: 'Turn with me to Corinthians 8 verse 9.', found: [{ ref: '1 Corinthians 8:9', kind: 'spoken', confidence: 95, mark: 'right' }], missed: [] },
    { t: 130, text: 'The Lord is my shepherd.', found: [{ ref: 'Psalms 23:1', kind: 'quote', confidence: 80, mark: 'right' }], missed: [] },
    { t: 200, text: 'Psalm one one nine verse 8.', found: [{ ref: 'Psalms 1:1', kind: 'spoken', confidence: 85, mark: 'wrong' }], missed: ['Psalms 119:8'] },
    { t: 260, text: 'and he went home', found: [], missed: [] },
  ],
};

test('tuning summary', () => {
  assert.deepEqual(tuningSummary(session), { lines: 4, found: 3, right: 2, wrong: 1, missed: 1, unmarked: 0, caught: 67 });
  assert.equal(tuningSummary({ lines: [] }).caught, null);
});

test('checking a session again with this version (no audio)', () => {
  const detect = (text) => findReferences(text, { mode: 'transcript' }).map((r) => r.label);
  const r = recheck(session, detect);
  // This version reads "one one nine" as 119, so the miss is now found and the wrong one is gone.
  assert.equal(r.nowFound, 1);
  assert.equal(r.stillMissed, 0);
  assert.equal(r.stillWrong, 0);
  assert.deepEqual(r.results[0].fixed, ['Psalms 119:8']);
});

test('the report has the exact words that need work', () => {
  const text = tuningReport(session);
  assert.match(text, /3 detections: 2 right, 1 wrong/);
  assert.match(text, /MISSED[^\n]*\n- 3:20 "Psalm one one nine verse 8\." -> should be Psalms 119:8/);
  assert.match(text, /WRONG[^\n]*\n- 3:20 "Psalm one one nine verse 8\." -> showed Psalms 1:1 \(spoken, 85%\)/);
});
