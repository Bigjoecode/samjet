import test from 'node:test';
import assert from 'node:assert/strict';
import { parseIcsDate, upcomingEvents } from '../src/shared/ical.js';

const ICS = `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
SUMMARY:Sunday Service
DTSTART:20261108T090000
DTEND:20261108T113000
RRULE:FREQ=WEEKLY;BYDAY=SU
LOCATION:Main auditorium
END:VEVENT
BEGIN:VEVENT
SUMMARY:Youth Conference\\, 2026
DTSTART;VALUE=DATE:20261212
DESCRIPTION:Theme: Rise and shine\\nRegistration at the welcome desk
LOCATION:Church hall
END:VEVENT
BEGIN:VEVENT
SUMMARY:Cancelled vigil
STATUS:CANCELLED
DTSTART:20261204T220000
END:VEVENT
BEGIN:VEVENT
SUMMARY:Bible study
DTSTART:20261202T180000
RRULE:FREQ=WEEKLY;INTERVAL=1;COUNT=3
END:VEVENT
BEGIN:VEVENT
SUMMARY:Old event
DTSTART:20250101T100000
END:VEVENT
BEGIN:VEVENT
SUMMARY:Long title that is folded
 over two lines
DTSTART:20261203T180000Z
END:VEVENT
END:VCALENDAR`;

test('dates: with time, in UTC, and all day', () => {
  assert.equal(parseIcsDate('20261206').allDay, true);
  assert.equal(parseIcsDate('20261206T100000Z').date.toISOString(), '2026-12-06T10:00:00.000Z');
  assert.equal(parseIcsDate('20261206T100000').date.getHours(), 10);
  assert.equal(parseIcsDate('nonsense'), null);
});

test('upcoming events over four weeks: repeats expanded, cancelled and old events left out', () => {
  const events = upcomingEvents(ICS, { from: new Date(2026, 10, 29), days: 28 });
  const titles = events.map((e) => `${e.title} ${e.start.getMonth() + 1}/${e.start.getDate()}`);
  assert.deepEqual(titles, [
    'Sunday Service 11/29',
    'Bible study 12/2',
    'Long title that is foldedover two lines 12/3',
    'Sunday Service 12/6',
    'Bible study 12/9',
    'Youth Conference, 2026 12/12',
    'Sunday Service 12/13',
    'Bible study 12/16',
    'Sunday Service 12/20', // 28 days from 29 Nov ends at midnight on 27 Dec, before that day's service
  ]);
  const youth = events.find((e) => e.title.startsWith('Youth'));
  assert.equal(youth.allDay, true);
  assert.equal(youth.location, 'Church hall');
  assert.equal(youth.description, 'Theme: Rise and shine\nRegistration at the welcome desk');
  assert.equal(events[0].end.getHours(), 11);
});
