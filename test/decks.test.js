import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pagesFromNotes, suggestPage } from '../src/shared/decks.js';
import { findReferences } from '../src/shared/reference-parser.js';

const kjv = JSON.parse(fs.readFileSync(new URL('../data/bibles/KJV.json', import.meta.url)));
const counts = kjv.books.map((b) => b.map((c) => c.length));
// A line counts as a reference only if the whole line is one.
const isReference = (line) => {
  const r = findReferences(line, { mode: 'search', counts })[0];
  return r && r.match.trim().length >= line.replace(/[.;,]$/, '').trim().length - 1 ? r : null;
};

const NOTES = `The Captain of Our Salvation
Hebrews series, week 3

Hebrews 2:10

1. He leads the way
- He goes before us
- He knows the road ahead
- He never leaves the weak behind

2. He finishes what he starts
Philippians 1:6
“Faith is taking the first step even when you don't see the whole staircase.” — Martin Luther King Jr.

Response: Follow the Captain
Trust him with the next step this week`;

test('sermon notes become pages', () => {
  const pages = pagesFromNotes(NOTES, { isReference });
  assert.deepEqual(
    pages.map((p) => [p.layout, p.title]),
    [
      ['title', 'The Captain of Our Salvation'],
      ['scripture', 'Hebrews 2:10'],
      ['points', 'He leads the way'],
      ['points', 'He finishes what he starts'],
      ['scripture', 'Philippians 1:6'],
      ['quote', 'Martin Luther King Jr.'],
      ['points', 'Follow the Captain'],
    ]
  );
  assert.deepEqual(pages[0].lines, ['Hebrews series, week 3']);
  assert.deepEqual(pages[2].lines, ['He goes before us', 'He knows the road ahead', 'He never leaves the weak behind']);
  assert.equal(pages[4].ref.verseStart, 6);
  assert.match(pages[5].lines[0], /^Faith is taking the first step/);
  assert.deepEqual(pages[6].lines, ['Trust him with the next step this week']);
});

test('long lists continue on a second page', () => {
  const pages = pagesFromNotes(`Title\n\n# Ten things\n${Array.from({ length: 8 }, (_, i) => `- item number ${i + 1}`).join('\n')}`);
  assert.equal(pages[1].lines.length, 6);
  assert.equal(pages[2].title, 'Ten things (cont.)');
  assert.equal(pages[2].lines.length, 2);
});

test('suggests the page the sermon has reached', () => {
  const pages = pagesFromNotes(NOTES, { isReference });
  const said = 'and church I want you to see this, he finishes what he starts. Whatever God begins, he completes.';
  assert.equal(suggestPage(pages, said, 2), 3);
  assert.equal(suggestPage(pages, said, 3), -1); // already on screen
  assert.equal(suggestPage(pages, 'good morning everyone, please be seated', -1), -1);
  assert.equal(suggestPage(pages, 'he goes before us, he knows the road ahead, he never leaves the weak behind', 0), 2);
});
