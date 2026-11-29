import test from 'node:test';
import assert from 'node:assert/strict';
import { announcementsFromText, celebrationPages, quickSlide, DEFAULT_QUICK } from '../src/shared/announce.js';

test('announcements pasted from WhatsApp become one slide each', () => {
  const text = `*ANNOUNCEMENTS*

1. *Youth Conference*: Saturday 4pm at the main auditorium. Come with a friend.
2. Choir rehearsal holds on Thursday by 6pm
3. Thanksgiving service next Sunday

Building fund: please see the account officer after service.`;
  const pages = announcementsFromText(text);
  assert.deepEqual(pages.map((p) => p.title), ['Youth Conference', 'Choir rehearsal holds on Thursday by 6pm', 'Thanksgiving service next Sunday', 'Building fund']);
  assert.deepEqual(pages[0].lines, ['Saturday 4pm at the main auditorium. Come with a friend.']);
  assert.deepEqual(pages[3].lines, ['please see the account officer after service.']);
  assert.ok(pages.every((p) => p.layout === 'text'));
});

test('a long announcement keeps its words, split into lines', () => {
  const long = 'All members are invited to the special thanksgiving service holding next Sunday at the church auditorium. There will be a reception after the service. Please come along with your family and friends.';
  const [p] = announcementsFromText(long);
  assert.equal(p.title, '');
  assert.equal(p.lines.length, 3);
  assert.deepEqual(announcementsFromText('\n\n'), []);
});

test("this week's celebrants", () => {
  const pages = celebrationPages({ birthdays: 'Ada Obi\nTunde Bakare, Ngozi Eze\nAda Obi', anniversaries: '• Mr & Mrs Okafor' });
  assert.deepEqual(pages, [
    { layout: 'text', title: 'Happy Birthday', lines: ['Ada Obi', 'Tunde Bakare', 'Ngozi Eze'] },
    { layout: 'text', title: 'Happy Wedding Anniversary', lines: ['Mr & Mrs Okafor'] },
  ]);
  const many = celebrationPages({ birthdays: Array.from({ length: 10 }, (_, i) => `Person ${i + 1}`).join('\n') });
  assert.deepEqual(many.map((p) => p.lines.length), [8, 2]);
  assert.deepEqual(celebrationPages({}), []);
});

test('quick slides', () => {
  assert.ok(DEFAULT_QUICK.length >= 6);
  assert.deepEqual(quickSlide({ id: 'seated', title: 'Please be seated', text: '' }), { kind: 'page', layout: 'text', title: 'Please be seated', lines: [], reference: 'Please be seated', quick: 'seated' });
});
