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
