import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { getPassage, search, stepPassage } from '../src/shared/bible.js';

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
