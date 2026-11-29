import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { lookupWords, plain, prepareLexicon, spokenWordStudy } from '../src/shared/lexicon.js';

const lex = prepareLexicon(JSON.parse(fs.readFileSync(new URL('../data/lexicon/strongs.json', import.meta.url))));
const ids = (q, o) => lookupWords(lex, q, o).map((e) => e.id);

test('spellings are compared without accents', () => {
  assert.equal(plain('agápē'), 'agape');
  assert.equal(plain('ʼĕlôhîym'), 'elohiym');
});

test('look up by number, Greek or Hebrew word, or English meaning', () => {
  assert.deepEqual(ids('G26'), ['G26']);
  assert.deepEqual(ids('h430'), ['H430']);
  assert.equal(ids('agape', { lang: 'G' })[0], 'G26');
  assert.equal(ids('charis', { lang: 'G' })[0], 'G5485');
  assert.equal(ids('elohim', { lang: 'H' })[0], 'H430');
  assert.equal(ids('logos', { lang: 'G' })[0], 'G3056');
  assert.equal(ids('chesed', { lang: 'H' })[0], 'H2617');
  assert.equal(ids('shalom', { lang: 'H' })[0], 'H7965');
  assert.ok(ids('grace').includes('G5485'));
  assert.ok(ids('ἀγάπη').includes('G26'));
});

test('hears when the preacher asks for the Greek or Hebrew word', () => {
  assert.deepEqual(spokenWordStudy('Church, the Greek word here is agape.'), { lang: 'G', word: 'agape' });
  assert.deepEqual(spokenWordStudy('In the Hebrew, the word is chesed'), { lang: 'H', word: 'chesed' });
  assert.deepEqual(spokenWordStudy('The word used here is logos in the Greek'), { lang: 'G', word: 'logos' });
  assert.equal(spokenWordStudy('We went to a Greek restaurant last week'), null);
});
