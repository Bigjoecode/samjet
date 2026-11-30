import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildIndex, matchScripture, tokens } from '../src/shared/scripture-matcher.js';
import { formatReference } from '../src/shared/reference-parser.js';

const kjv = JSON.parse(fs.readFileSync(new URL('../data/bibles/KJV.json', import.meta.url)));
const index = buildIndex(kjv);
const top = (text) => {
  const m = matchScripture(index, text)[0];
  return m ? formatReference(m) : null;
};

test('old and new English fold together', () => {
  assert.deepEqual(tokens('Christ which strengtheneth me'), tokens('Christ who strengthens me'));
  assert.deepEqual(tokens('thy word'), tokens('your words'));
});

test('quoted and paraphrased scripture is found without a reference', () => {
  assert.equal(top('the Lord is my shepherd, I shall not want'), 'Psalms 23:1');
  assert.equal(top('for God so loved the world that he gave his only son'), 'John 3:16');
  assert.equal(top('I can do all things through Christ who strengthens me'), 'Philippians 4:13');
  assert.equal(top('even though I walk through the valley of the shadow of death I will fear no evil'), 'Psalms 23:4');
  assert.equal(top('we know all things work together for good to them that love God'), 'Romans 8:28');
  assert.equal(top('trust in the Lord with all your heart and lean not on your own understanding'), 'Proverbs 3:5');
  assert.equal(top('the wages of sin is death, but the gift of God is eternal life'), 'Romans 6:23');
});

test('quotes score below spoken references so Auto mode leaves them to the operator', () => {
  for (const q of ['faith is the substance of things hoped for, the evidence of things not seen', 'the Lord is my shepherd I shall not want']) {
    const m = matchScripture(index, q)[0];
    assert.ok(m.confidence >= 35 && m.confidence <= 89, `${q}: ${m.confidence}`);
    assert.equal(m.kind, 'quote');
  }
});

test('ordinary church talk is not mistaken for scripture', () => {
  for (const q of [
    'good morning church, please be seated, we are so glad you came today',
    'let us bow our heads and pray together as a family this morning',
    'God is good all the time and all the time God is good',
    'the choir will now come forward for a special number',
    'please turn off your phones and greet the person next to you',
  ]) {
    assert.deepEqual(matchScripture(index, q), [], q);
  }
});

test('common church phrases are not mistaken for quotes (from a real sermon)', () => {
  // Each of these was shown as a quote in a tuning session and marked wrong.
  for (const line of [
    'This is the year of prosperity God has given us a word.',
    'Let our life be guided by the word, directed by the word, and let us live by the word of God.',
    'God. So what does the word of God do to us? He builds us up.',
    "And not see glory in your life. You can't look at the word",
    'is made manifest. So when you want to see the nature of God, it is when we',
  ]) assert.equal(top(line), null, line);
  // Real quotes are still found, short ones too.
  assert.equal(top('he said it is more blessed to give than to receive.'), 'Acts 20:35');
  assert.equal(top('the joy of the Lord is your strength'), 'Nehemiah 8:10');
  assert.equal(top('Be still and know that I am God'), 'Psalms 46:10');
  assert.equal(top('The Lord is my shepherd, I shall not want'), 'Psalms 23:1');
});

test('after "Luke chapter four", the verse he reads from it is found from a few words', () => {
  const said = 'he said the spirit of the Lord God is upon me';
  assert.equal(top(said), null); // on its own these words are in too many verses
  const [m] = matchScripture(index, said, { focus: { bookIndex: 41, chapter: 4, anyVerse: true } });
  assert.equal(formatReference(m), 'Luke 4:18');
  assert.ok(m.confidence >= 65 && m.focus); // above the 60% Auto level for quotes
  // Verses elsewhere still need their rare words.
  assert.equal(matchScripture(index, 'This is the year of prosperity God has given us a word.', { focus: { bookIndex: 41, chapter: 4 } })[0], undefined);
});

test('in the chapter just named, one everyday pair is not a quote (John 8 after "John 8:44")', () => {
  const john8 = { focus: { bookIndex: 42, chapter: 8 } };
  const label = (t) => matchScripture(index, t, john8).map((m) => `${m.chapter}:${m.verseStart}`);
  assert.deepEqual(label('Man of God, sat down, told that my daughter is gonna get married to her.'), []);
  assert.deepEqual(label('all loving, hating some people.'), []);
  assert.equal(label('Then what is the lust of your father? He was a murderer from the beginning')[0], '8:44');
});

test('a verse named earlier, or a chapter named minutes ago, needs a rare pair', () => {
  const said = 'Man of God, sat down, told that my daughter is gonna get married';
  assert.equal(matchScripture(index, said, { focus: { bookIndex: 42, chapter: 8, anyVerse: true } })[0]?.verseStart, 2);
  assert.equal(matchScripture(index, said, { focus: { bookIndex: 42, chapter: 8 } })[0], undefined);
  assert.equal(matchScripture(index, 'He say a proud look.', { focus: { bookIndex: 19, chapter: 6 } })[0]?.verseStart, 17);
});
