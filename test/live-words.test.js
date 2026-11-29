import test from 'node:test';
import assert from 'node:assert/strict';
import { addWords, createChunker } from '../src/shared/live-words.js';

test('live words are grouped into passages for translation', () => {
  const c = createChunker({ min: 8, max: 20 });
  assert.equal(c.add('For God so loved the world'), null); // 6 words, no sentence end yet
  assert.equal(c.add('that he gave his only son.'), 'For God so loved the world that he gave his only son.');
  assert.equal(c.waiting, false);
  assert.equal(c.add('Short line.'), null); // a sentence end, but too few words
  assert.equal(c.flush(), 'Short line.');
  assert.equal(c.flush(), null);
  // A long run without a full stop is cut at the maximum.
  const long = 'and the church went on and on praising the Lord with songs and dancing all night long until the morning';
  assert.equal(c.add(long), long);
  assert.equal(c.add('   '), null);
});

test('the newest live words are kept, and translations join their passage', () => {
  let list = [];
  for (let i = 0; i < 5; i++) list = addWords(list, { id: i, text: `line ${i}` }, 3);
  assert.deepEqual(list.map((e) => e.id), [2, 3, 4]);
  list = addWords(list, { id: 3, translated: 'ila 3', lang: 'Yoruba' }, 3);
  assert.deepEqual(list[1], { id: 3, text: 'line 3', translated: 'ila 3', lang: 'Yoruba' });
});
