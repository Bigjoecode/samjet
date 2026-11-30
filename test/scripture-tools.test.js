import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { voiceCommands } from '../src/shared/voice-commands.js';
import { suggestExcerpts } from '../src/shared/excerpts.js';
import { chapterPassage } from '../src/shared/bible.js';

const kjv = JSON.parse(fs.readFileSync(new URL('../data/bibles/KJV.json', import.meta.url)));

test('"next verse" and "back a verse" move the verse on screen', () => {
  assert.deepEqual(voiceCommands('and the next verse says'), [{ type: 'step', delta: 1 }]);
  assert.deepEqual(voiceCommands("let's go back a verse"), [{ type: 'step', delta: -1 }]);
  assert.deepEqual(voiceCommands('this verse is powerful'), []);
});

test('naming a translation switches to it', () => {
  const ids = (t) => voiceCommands(t).filter((c) => c.type === 'translation').map((c) => c.id);
  assert.deepEqual(ids('read that in NLT'), ['NLT']);
  assert.deepEqual(ids('let me read it from the Basic English.'), ['BBE']);
  assert.deepEqual(ids('in the New King James version it says'), ['NKJV']);
  assert.deepEqual(ids('look at it in the King James'), ['KJV']);
  assert.deepEqual(ids('in the Amplified it says'), ['AMP']);
  assert.deepEqual(ids('we were in the house of God'), []);
  assert.deepEqual(ids('I read it in the newspaper'), []);
});

test('excerpts pick strong sermon lines and skip filler', () => {
  const lines = [
    'Good morning church, please be seated.',
    'Turn with me to John chapter 3 verse 16.',
    'Your past does not disqualify you from the future God has prepared for you.',
    'Um, you know, I was, uh, driving here today.',
    'Grace is not a reward for the good, it is a gift for the broken.',
    'Amen? Say amen!',
    'God never wastes a season of waiting.',
  ];
  const picks = suggestExcerpts(lines);
  assert.ok(picks.includes('Your past does not disqualify you from the future God has prepared for you.'));
  assert.ok(picks.includes('Grace is not a reward for the good, it is a gift for the broken.'));
  assert.ok(picks.includes('God never wastes a season of waiting.'));
  assert.equal(picks.length, 3);
});

test('chapters step across books', () => {
  assert.equal(chapterPassage(kjv, 42, 3).reference, 'John 3:1-36');
  assert.equal(chapterPassage(kjv, 42, 21, 1).reference, 'Acts 1:1-26');
  assert.equal(chapterPassage(kjv, 43, 1, -1).reference, 'John 21:1-25');
  assert.equal(chapterPassage(kjv, 0, 1, -1), null);
});

test('naming a Nigerian-language Bible switches to it', () => {
  const ids = (t) => voiceCommands(t).filter((c) => c.type === 'translation').map((c) => c.id);
  assert.deepEqual(ids('let me read it in Yoruba'), ['YOR']);
  assert.deepEqual(ids('in the Igbo bible it says'), ['IBO']);
  assert.deepEqual(ids('read that in Hausa.'), ['HAU']);
});

test('a hymn number said aloud', () => {
  assert.deepEqual(voiceCommands('Let us all rise and sing hymn number 123.'), [{ type: 'hymn', number: '123' }]);
  assert.deepEqual(voiceCommands('Turn to hymn 45 in your hymnal'), [{ type: 'hymn', number: '45' }]);
  assert.deepEqual(voiceCommands('we will sing song number 007'), [{ type: 'hymn', number: '7' }]);
  assert.deepEqual(voiceCommands('this hymn has meant so much to me'), []);
  assert.deepEqual(voiceCommands('in 1990 we sang this song'), []);
});

test('a translation named on its own: "Amplified version.", "New Living Translation?"', () => {
  const tr = (t) => voiceCommands(t).find((c) => c.type === 'translation')?.id ?? null;
  assert.equal(tr('Amplified version.'), 'AMP');
  assert.equal(tr('New Living Translation?'), 'NLT');
  assert.equal(tr('with the new King James version.'), 'NKJV');
  assert.equal(tr('Okay.'), null);
  assert.equal(tr('I love the King James'), null);
});

import { passageId, splitVerses, shortName, namesMatch } from '../src/shared/api-bible.js';
test('API.Bible: passage ids, verses from plain text, names the preacher says', () => {
  assert.equal(passageId({ bookIndex: 42, chapter: 3, verseStart: 16, verseEnd: 16 }), 'JHN.3.16');
  assert.equal(passageId({ bookIndex: 57, chapter: 5, verseStart: 13, verseEnd: 14 }), 'HEB.5.13-HEB.5.14');
  assert.equal(passageId({ bookIndex: 21, chapter: 1, verseStart: 2, verseEnd: 2 }), 'SNG.1.2');
  assert.deepEqual(splitVerses('     [13] For everyone who lives on milk is [doctrinally inexperienced]. [14] But solid food is for the [spiritually] mature,', 13, 14),
    [{ n: 13, text: 'For everyone who lives on milk is [doctrinally inexperienced].' }, { n: 14, text: 'But solid food is for the [spiritually] mature,' }]);
  assert.deepEqual(splitVerses('For God so loved the world', 16), [{ n: 16, text: 'For God so loved the world' }]);
  assert.equal(shortName({ abbreviation: 'AMP', abbreviationLocal: 'AMP', name: 'Amplified Bible' }), 'AMP');
  assert.ok(namesMatch('AMP', 'AMP') && namesMatch('NASB', 'NASB2020') && !namesMatch('NKJV', 'NIV'));
});

test('a translation right after the reference: "1 Corinthians 10:13 amplified"', () => {
  const tr = (t) => voiceCommands(t).find((c) => c.type === 'translation')?.id ?? null;
  assert.equal(tr('1 Corinthians 10:13 amplified.'), 'AMP');
  assert.equal(tr('John 3:16 in the NKJV.'), 'NKJV');
  assert.equal(tr('John 3:16 the message is clear.'), null);
  assert.equal(tr('John 3:16 the message version.'), 'MSG');
});
