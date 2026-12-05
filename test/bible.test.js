import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { getPassage, search, stepPassage, storySearch } from '../src/shared/bible.js';
import { explainDeepgram } from '../src/renderer/transcriber.js';

const kjv = JSON.parse(fs.readFileSync(new URL('../data/bibles/KJV.json', import.meta.url)));
const index = JSON.parse(fs.readFileSync(new URL('../data/bibles/index.json', import.meta.url)));

test('every bundled translation has 66 books and loads', () => {
  for (const t of index) {
    const b = JSON.parse(fs.readFileSync(new URL(`../data/bibles/${t.id}.json`, import.meta.url)));
    assert.equal(b.books.length, 66, t.id);
    assert.ok(b.books[42][2][15].length > 40, `${t.id} John 3:16`);
  }
});

test('getPassage returns verses and a label', () => {
  const p = getPassage(kjv, { bookIndex: 42, chapter: 3, verseStart: 16, verseEnd: 17 });
  assert.equal(p.reference, 'John 3:16-17');
  assert.equal(p.verses.length, 2);
  assert.match(p.verses[0].text, /^For God so loved the world/);
  const ps = getPassage(kjv, { bookIndex: 18, chapter: 23, verseStart: null, verseEnd: null });
  assert.equal(ps.reference, 'Psalms 23:1-6');
});

test('search by reference and by words', () => {
  assert.equal(search(kjv, 'jn 3:16')[0].reference, 'John 3:16');
  const hits = search(kjv, 'the lord is my shepherd');
  assert.equal(hits[0].reference, 'Psalms 23:1');
  assert.deepEqual(search(kjv, '   '), []);
});

test('stepping crosses chapter boundaries', () => {
  const end = getPassage(kjv, { bookIndex: 42, chapter: 3, verseStart: 36, verseEnd: 36 });
  assert.equal(stepPassage(kjv, end, 1).reference, 'John 4:1');
  const start = getPassage(kjv, { bookIndex: 42, chapter: 4, verseStart: 1, verseEnd: 1 });
  assert.equal(stepPassage(kjv, start, -1).reference, 'John 3:36');
  assert.equal(stepPassage(kjv, getPassage(kjv, { bookIndex: 0, chapter: 1, verseStart: 1, verseEnd: 1 }), -1), null);
});

import { splitPassage } from '../src/shared/bible.js';

test('long passages are split into readable parts between verses', () => {
  const bible = { id: 'T', books: Array.from({ length: 19 }, () => [[]]) };
  bible.books[18] = Array.from({ length: 23 }, () => []);
  bible.books[18][22] = ['one two three four five six seven eight nine ten', 'a b c d e f g h i j', 'k l m n o p q r s t', 'u v w x y', 'z z z z z', 'y y y y y'];
  const whole = getPassage(bible, { bookIndex: 18, chapter: 23, verseStart: 1, verseEnd: 6 });
  assert.equal(splitPassage(whole, 0).length, 1);
  assert.equal(splitPassage(whole, 100).length, 1);
  const parts = splitPassage(whole, 25);
  assert.deepEqual(parts.map((p) => p.reference), ['Psalms 23:1-2', 'Psalms 23:3-6']);
  assert.deepEqual(parts[1].part, { index: 1, count: 2, whole: 'Psalms 23:1-6' });
  assert.equal(parts[1].verses[0].n, 3);
  assert.deepEqual(splitPassage(whole, 12).map((p) => p.reference), ['Psalms 23:1', 'Psalms 23:2', 'Psalms 23:3', 'Psalms 23:4-5', 'Psalms 23:6']);
  // One very long verse still goes on screen whole.
  assert.equal(splitPassage(getPassage(bible, { bookIndex: 18, chapter: 23, verseStart: 1, verseEnd: 1 }), 3).length, 1);
});

test('story search: a story by what people call it, or its words close together', () => {
  const first = (q) => storySearch(kjv, q, 5)[0]?.reference;
  assert.equal(first('jesus at the well in samaria'), 'John 4:5-26');
  assert.equal(first('Woman at the well'), 'John 4:5-26');
  assert.equal(first('prodigal son'), 'Luke 15:11-32');
  assert.equal(first('feeding of the five thousand'), 'Matthew 14:13-21');
  assert.equal(first('daniel in the lions den'), 'Daniel 6:10-23');
  assert.equal(first('peter denied jesus three times'), 'Matthew 26:69-75');
  // Not in the list: the words found together in a few verses.
  assert.match(first('jacob well sychar'), /^John 4:/);
  // Only one of several words in the Bible: nothing, rather than every verse with "son".
  assert.deepEqual(storySearch(kjv, 'zorblax son'), []);
  assert.deepEqual(storySearch(kjv, 'the of and'), []);
});

test('why Deepgram cannot be reached, in plain words', () => {
  assert.equal(explainDeepgram({ status: 401 }).fatal, true);
  assert.match(explainDeepgram({ status: 401 }).message, /refused this API key/);
  assert.match(explainDeepgram({ status: 402 }).message, /run out of credit/);
  assert.match(explainDeepgram({ status: 200 }).message, /blocking the live connection/);
  assert.match(explainDeepgram({ error: 'net::ERR_CONNECTION_RESET' }).message, /cannot reach Deepgram.*antivirus/);
});
