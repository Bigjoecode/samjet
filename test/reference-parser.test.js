import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { findReferences, wordsToDigits, formatReference } from '../src/shared/reference-parser.js';

const kjv = JSON.parse(fs.readFileSync(new URL('../data/bibles/KJV.json', import.meta.url)));
const counts = kjv.books.map((b) => b.map((c) => c.length));

const labels = (text, opts = {}) => findReferences(text, { counts, ...opts }).map((r) => r.label);
const spoken = (text, opts = {}) => labels(text, { mode: 'transcript', ...opts });

test('spoken numbers become digits', () => {
  assert.equal(wordsToDigits('John three sixteen'), 'John 3 16');
  assert.equal(wordsToDigits('Psalm one hundred and nineteen verse one hundred and five'), 'Psalm 119 verse 105');
  assert.equal(wordsToDigits('chapter twenty-one verse twenty three'), 'chapter 21 verse 23');
  assert.equal(wordsToDigits('verses sixteen and seventeen.'), 'verses 16 and 17.');
});

test('typed references in search', () => {
  assert.deepEqual(labels('John 3:16'), ['John 3:16']);
  assert.deepEqual(labels('jn 3.16'), ['John 3:16']);
  assert.deepEqual(labels('1 cor 13:4-7'), ['1 Corinthians 13:4-7']);
  assert.deepEqual(labels('1cor 13'), ['1 Corinthians 13']);
  assert.deepEqual(labels('ps 23'), ['Psalms 23']);
  assert.deepEqual(labels('Rev 21 4'), ['Revelation 21:4']);
  assert.deepEqual(labels('song of solomon 2:4'), ['Song of Solomon 2:4']);
  assert.deepEqual(labels('III John 1:2'), ['3 John 1:2']);
  assert.deepEqual(labels('Gen 1:1; Heb 11:1'), ['Genesis 1:1', 'Hebrews 11:1']);
});

test('spoken references in a transcript', () => {
  assert.deepEqual(spoken('turn with me to John chapter three verse sixteen'), ['John 3:16']);
  assert.deepEqual(spoken('the Bible says in Romans 8:28 that all things'), ['Romans 8:28']);
  assert.deepEqual(spoken('first Corinthians thirteen verse four to seven'), ['1 Corinthians 13:4-7']);
  assert.deepEqual(spoken('second Timothy one seven'), ['2 Timothy 1:7']);
  assert.deepEqual(spoken('Psalm twenty three'), ['Psalms 23']);
  assert.deepEqual(spoken('Philippians 4 13 says I can do all things'), ['Philippians 4:13']);
  assert.deepEqual(spoken('look at Isaiah 53, verse 5 and 6'), ['Isaiah 53:5-6']);
});

test('follow-on verses use the last reference', () => {
  const last = findReferences('John 3:16', { counts })[0];
  assert.deepEqual(spoken('and verse seventeen says', { lastRef: last }), ['John 3:17']);
  assert.deepEqual(spoken('John 3 16. Now verse 18'), ['John 3:16', 'John 3:18']);
  assert.deepEqual(spoken('verse 4', {}), []); // nothing to follow on from
});

test('ordinary speech is not mistaken for scripture', () => {
  assert.deepEqual(spoken('it is 3 o clock and I am 2 minutes late'), []);
  assert.deepEqual(spoken('mark my words, I have 1 thing to say'), []);
  assert.deepEqual(spoken('John said 3 things to me'), []);
  assert.deepEqual(spoken('my job 3 years ago'), []);
});

test('references that do not exist are dropped', () => {
  assert.deepEqual(labels('John 22:1'), []);
  assert.deepEqual(labels('Jude 1:40'), []);
  assert.deepEqual(labels('Psalm 117:1-10'), ['Psalms 117:1-2']);
});

test('formatReference', () => {
  assert.equal(formatReference({ bookIndex: 42, chapter: 3, verseStart: 16, verseEnd: 18 }), 'John 3:16-18');
  assert.equal(formatReference({ bookIndex: 18, chapter: 23, verseStart: null, verseEnd: null }), 'Psalms 23');
});

test('references as Deepgram writes them, with a comma', () => {
  assert.deepEqual(spoken('Turn to first Corinthians 13, four to seven.'), ['1 Corinthians 13:4-7']);
  assert.deepEqual(spoken('Romans 8, 28 says'), ['Romans 8:28']);
  assert.deepEqual(spoken('Please turn with me to Romans chapter eight, verse 28.'), ['Romans 8:28']);
  assert.deepEqual(labels('1 cor 13, 4-7'), ['1 Corinthians 13:4-7']);
});

import { correctBookName } from '../src/shared/reference-parser.js';

test('typed book names forgive spelling mistakes', () => {
  const first = (q) => findReferences(q, { mode: 'search' })[0];
  assert.equal(first('mattew 5').label, 'Matthew 5');
  assert.equal(first('mattew 5').corrected, 'Matthew');
  assert.equal(first('galations 2:20').label, 'Galatians 2:20');
  assert.equal(first('phillipians 4:13').label, 'Philippians 4:13');
  assert.equal(first('jhon 3:16').label, 'John 3:16');
  assert.equal(first('1 corintians 13:4').label, '1 Corinthians 13:4');
  assert.equal(first('revelations 21').label, 'Revelation 21');
  assert.equal(first('John 3:16').corrected, undefined); // right already
  assert.equal(correctBookName('hello world'), null); // nothing close
  // Speech is never "corrected", so ordinary words don't become books.
  assert.deepEqual(findReferences('the mattew 5 thing', { mode: 'transcript' }), []);
});

import { pendingContext } from '../src/shared/reference-parser.js';

test('a reference split by a pause: "James 1." then "verse 5"', () => {
  const t = (text, lastRef) => findReferences(text, { mode: 'transcript', lastRef }).map((r) => r.label);
  // Line 1 ends with a book and chapter: nothing shown, but it is remembered.
  assert.deepEqual(t('Turn with me to James 1.'), []);
  const pending = pendingContext('Turn with me to James 1.');
  assert.equal(pending.chapter, 1);
  // Line 2 finishes it.
  assert.deepEqual(t('Verse 5.', pending), ['James 1:5']);
  assert.deepEqual(t('verses five to six', pending), ['James 1:5-6']);
  // A book alone, then "chapter 1 verse 5".
  const bookOnly = pendingContext('Let us go to the book of James.');
  assert.equal(bookOnly.chapter, null);
  assert.deepEqual(t('Chapter one verse five.', bookOnly), ['James 1:5']);
  assert.deepEqual(t('verse five', bookOnly), []); // which chapter? not known
  // A full stop between chapter and verse, in one line.
  assert.deepEqual(t('James 1. Verse 5.'), ['James 1:5']);
  // Only the end of a line counts, and ordinary words are not books.
  assert.equal(pendingContext('James 1 verse 5 says ask for wisdom'), null);
  assert.equal(pendingContext('I went to the market.'), null);
});

import { verseCounts } from '../src/shared/bible.js';

test('Psalm numbers said the short way: "one one nine", "one twenty"', () => {
  const counts = verseCounts(JSON.parse(fs.readFileSync(new URL('../data/bibles/KJV.json', import.meta.url), 'utf8')));
  const say = (t) => findReferences(t, { mode: 'transcript', counts }).map((r) => r.label);
  assert.deepEqual(say('psalm one one nine verse 8'), ['Psalms 119:8']);
  assert.deepEqual(say('Psalm one nineteen verse eight'), ['Psalms 119:8']);
  assert.deepEqual(say('Psalm one twenty verse two'), ['Psalms 120:2']);
  assert.deepEqual(say('Psalm one twenty one verse one'), ['Psalms 121:1']);
  assert.deepEqual(say('Psalm one thirty nine verse fourteen'), ['Psalms 139:14']);
  assert.deepEqual(say('Psalm one fifty'), ['Psalms 150']);
  assert.deepEqual(say('Psalm 1 20 verse 2'), ['Psalms 120:2']); // digits written the same way
  // Readings that exist stay as they are.
  assert.deepEqual(say('John three sixteen'), ['John 3:16']);
  assert.deepEqual(say('Psalm one verse five'), ['Psalms 1:5']);
  assert.deepEqual(say('Genesis one one'), ['Genesis 1:1']);
  assert.deepEqual(say('Romans 8 28'), ['Romans 8:28']);
  assert.deepEqual(say('Psalm twenty three verse one'), ['Psalms 23:1']);
});

test('"Corinthians 8 verse 9" with no number means 1 Corinthians (or 2 when only that fits)', () => {
  const counts = verseCounts(JSON.parse(fs.readFileSync(new URL('../data/bibles/KJV.json', import.meta.url), 'utf8')));
  const say = (t) => findReferences(t, { mode: 'transcript', counts }).map((r) => r.label);
  assert.deepEqual(say('Corinthians 8 verse 9'), ['1 Corinthians 8:9']);
  assert.deepEqual(say('Timothy three verse sixteen'), ['1 Timothy 3:16']);
  assert.deepEqual(say('Second Corinthians 8 verse 9'), ['2 Corinthians 8:9']);
  assert.deepEqual(say('Thessalonians 3 verse 18'), ['2 Thessalonians 3:18']); // 1 Thessalonians 3 has 13 verses
  assert.deepEqual(say('Kings 25 verse 1'), ['2 Kings 25:1']); // 1 Kings has 22 chapters
  assert.deepEqual(say('John 3 verse 16'), ['John 3:16']); // the Gospel, not 1 John
  assert.deepEqual(say('the story of Samuel and Eli'), []);
});

import { settledReferences } from '../src/shared/reference-parser.js';

test('references are taken while the preacher is still talking, once they are finished', () => {
  const counts = verseCounts(JSON.parse(fs.readFileSync(new URL('../data/bibles/KJV.json', import.meta.url), 'utf8')));
  const live = (t) => settledReferences(t, { counts }).map((r) => r.label);
  assert.deepEqual(live('turn with me to Romans 8 28 it says'), ['Romans 8:28']);
  assert.deepEqual(live('John three sixteen for God so'), ['John 3:16']);
  assert.deepEqual(live('James chapter 1 verse 5 if any'), ['James 1:5']);
  // Not finished yet: more of the reference may come.
  assert.deepEqual(live('turn to Romans 8 28'), []);
  assert.deepEqual(live('John 3 16 to'), []);
  assert.deepEqual(live('Psalm one one'), []);
  assert.deepEqual(live('Psalm one one nine'), []);
  assert.deepEqual(live('Psalm one one nine verse eight and'), []);
  assert.deepEqual(live('Psalm one one nine verse eight the psalmist'), ['Psalms 119:8']);
  // A chapter alone is not shown while talking.
  assert.deepEqual(live('James chapter 1 if any'), []);
});

test('"verse number 12" and "chapter number 4" as Pst Sam says them', () => {
  assert.deepEqual(spoken('Hebrews chapter 4 verse number 12'), ['Hebrews 4:12']);
  assert.deepEqual(spoken('Matthew chapter seven verse number twenty four'), ['Matthew 7:24']);
  assert.deepEqual(spoken('Acts chapter number 20 verse number 32'), ['Acts 20:32']);
  assert.deepEqual(spoken('Romans 1 verse no. 16'), ['Romans 1:16']);
  const counts = verseCounts(JSON.parse(fs.readFileSync(new URL('../data/bibles/KJV.json', import.meta.url), 'utf8')));
  // Not cut short at "verse number" while he is still saying it.
  assert.deepEqual(settledReferences('Hebrews chapter 4 verse number', { counts }).map((r) => r.label), []);
  assert.deepEqual(settledReferences('Hebrews chapter 4 verse number 12 for the word', { counts }).map((r) => r.label), ['Hebrews 4:12']);
});

test('"Proverbs chapter six verse number" … pause … "17" is Proverbs 6:17', () => {
  const p = pendingContext('A proud look. Proverbs chapter six verse number', { counts });
  assert.deepEqual(p, { bookIndex: 19, chapter: 6, awaitingVerse: true });
  assert.deepEqual(spoken('17. Then he said number two, a lying tongue.', { lastRef: p }), ['Proverbs 6:17']);
  assert.deepEqual(spoken('16 to 18.', { lastRef: p }), ['Proverbs 6:16-18']);
  // Without "verse" at the end, a number starting the next line is not a verse.
  assert.deepEqual(spoken('17 people came', { lastRef: pendingContext('turn to Proverbs 6.', { counts }) }), []);
});

test('references finished on the next line, misheard numbers, corrections, reading on (The Language of Faith)', () => {
  // "Hebrew chapter number" … pause … "13 verse number five"
  const heb = pendingContext('Hebrew chapter number', { counts });
  assert.equal(heb.awaitingChapter, true);
  assert.deepEqual(spoken('13 verse number five. We are gonna begin with it.', { lastRef: heb }), ['Hebrews 13:5']);
  assert.deepEqual(spoken('Hebrews number 13 verse 5'), ['Hebrews 13:5']);
  // "verse 30" in a chapter of 14 verses is "verse 13" misheard.
  assert.deepEqual(spoken('Hebrews chapter five verse 30'), ['Hebrews 5:13']);
  assert.equal(findReferences('Hebrews chapter five verse 30', { counts, mode: 'transcript' })[0].confidence, 90);
  // Just after "Romans 8 verse 15", a number on its own is the verse he moves to.
  const r815 = { bookIndex: 44, chapter: 8, verseStart: 15, verseEnd: 15, bareVerse: true };
  assert.deepEqual(spoken('14, the bible says, for as many as are led of the spirit', { lastRef: r815 }), ['Romans 8:14']);
  assert.deepEqual(spoken('17 people came to church', { lastRef: r815 }), []);
  assert.deepEqual(spoken('14, the bible says', { lastRef: { ...r815, bareVerse: false } }), []);
  // Reading on from a verse goes up at once (Auto's 90%).
  const next = findReferences('Who walk not after the flesh. Verse two, for the law', { counts, mode: 'transcript', lastRef: { bookIndex: 44, chapter: 8, verseStart: 1, verseEnd: 1 } });
  assert.deepEqual(next.map((r) => [r.label, r.confidence]), [['Romans 8:2', 90]]);
  // "Verse one, Galatians four one": the reference right after it wins.
  assert.deepEqual(spoken('Verse one, Galatians four one.', { lastRef: { bookIndex: 47, chapter: 3, verseStart: 4, verseEnd: 4 } }), ['Galatians 4:1']);
});

test('Faith on His Love: "Corinthian 10 verse 13", "Isaiah 53 … from verse seven to 12", not after a quote', () => {
  assert.deepEqual(spoken('Look at the bible book of Corinthian 10 verse 13 again.'), ['1 Corinthians 10:13']);
  assert.deepEqual(spoken('Thessalonian chapter 5 verse 23'), ['1 Thessalonians 5:23']);
  // A bare chapter is only given when asked for, and never for books that are everyday words.
  assert.deepEqual(spoken('I told you about this love from Isaiah 53 in our last meeting'), []);
  const i53 = findReferences('I told you about this love from Isaiah 53 in our last meeting', { counts, mode: 'transcript', bareChapters: true });
  assert.deepEqual(i53.map((r) => [r.label, r.verseStart]), [['Isaiah 53', null]]);
  assert.deepEqual(spoken('my job 3 years ago', { bareChapters: true }), []);
  const after = (t, lastRef) => findReferences(t, { counts, mode: 'transcript', lastRef }).map((r) => [r.label, r.confidence]);
  assert.deepEqual(after('I want again to refresh your mind from verse seven to 12.', { ...i53[0] }), [['Isaiah 53:7-12', 90]]);
  // After a verse found from his words (a quote), "verse 10" is only a guess, not for Auto.
  assert.deepEqual(after('verse 10 says', { bookIndex: 0, chapter: 21, verseStart: 19, verseEnd: 19, fromQuote: true }), [['Genesis 21:10', 75]]);
  // After two chapters at once, too.
  assert.deepEqual(after('to verse four', { bookIndex: 47, chapter: 3, verseStart: null, verseEnd: null, ambiguous: true }), [['Galatians 3:4', 75]]);
});

test('Dimensions of Vision: "Job ten eight verse number one" is not sure enough for Auto', () => {
  const found = findReferences('spoke to Job in Job ten eight verse number one.', { counts, mode: 'transcript' });
  assert.ok(found.every((r) => r.confidence <= 60), JSON.stringify(found.map((r) => [r.label, r.confidence])));
  // Two numbers with no "verse" after them are still chapter and verse.
  assert.equal(findReferences('John 3 16 for God so loved', { counts, mode: 'transcript' })[0].confidence, 90);
});
