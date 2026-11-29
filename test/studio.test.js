import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPrompt, KINDS } from '../src/main/studio.js';
import { draftWithoutAI } from '../src/shared/studio-draft.js';

const lines = ['Good morning church, please be seated.', 'Grace is not a reward for the good, it is a gift for the broken.', 'God never wastes a season of waiting.'];
const scriptures = [{ reference: 'Romans 8:28', translation: 'KJV', text: 'And we know that all things work together for good to them that love God.' }];

test('every kind of content has instructions, and the prompt carries the transcript and verses', () => {
  for (const kind of Object.keys(KINDS)) {
    const p = buildPrompt({ kind, transcript: lines.join(' '), scriptures, days: 3, church: 'SGMI' });
    assert.match(p, /<transcript>[\s\S]*God never wastes[\s\S]*<\/transcript>/, kind);
    assert.match(p, /Romans 8:28 \(KJV\): And we know/, kind);
  }
  assert.match(buildPrompt({ kind: 'devotional', transcript: 'x', days: 7 }), /7-day devotional/);
  assert.match(buildPrompt({ kind: 'tract', transcript: 'x', church: 'SGMI' }), /visit SGMI/);
});

test('drafts without AI use the sermon verses and strongest lines', () => {
  const note = draftWithoutAI({ kind: 'sermon-note', transcriptLines: lines, scriptures, title: 'Grace' });
  assert.match(note, /^# Grace/);
  assert.match(note, /Romans 8:28/);
  assert.match(note, /Grace is not a reward/);
  assert.doesNotMatch(note, /please be seated/);
  const dev = draftWithoutAI({ kind: 'devotional', transcriptLines: lines, scriptures, days: 3 });
  assert.equal((dev.match(/^## Day /gm) || []).length, 3);
});
