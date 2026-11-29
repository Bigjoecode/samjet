// Reads calendar files (iCalendar / .ics, as Google Calendar, Outlook and
// church management tools export them) and lists the upcoming events, for
// announcement slides.
//
//   upcomingEvents(icsText, { from: new Date(), days: 28 })
//   -> [{ title, start: Date, end: Date|null, allDay, location, description }]

function unfold(text) {
  return String(text).replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '');
}
const unescape = (s) => String(s || '').replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1').trim();

/** "20261206T100000Z", "20261206T100000" (local) or "20261206" (all day). */
export function parseIcsDate(value) {
  const m = String(value).match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/);
  if (!m) return null;
  const [, y, mo, d, h, mi, s, z] = m;
  if (!h) return { date: new Date(+y, +mo - 1, +d), allDay: true };
  return { date: z ? new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +s)) : new Date(+y, +mo - 1, +d, +h, +mi, +s), allDay: false };
}

export function parseEvents(text) {
  const events = [];
  let cur = null;
  for (const line of unfold(text).split('\n')) {
    if (line === 'BEGIN:VEVENT') { cur = {}; continue; }
    if (line === 'END:VEVENT') { if (cur) events.push(cur); cur = null; continue; }
    if (!cur) continue;
    const i = line.indexOf(':');
    if (i < 0) continue;
    const [name, ...params] = line.slice(0, i).split(';');
    const value = line.slice(i + 1);
    const key = name.toUpperCase();
    if (key === 'SUMMARY') cur.title = unescape(value);
    else if (key === 'LOCATION') cur.location = unescape(value);
    else if (key === 'DESCRIPTION') cur.description = unescape(value).replace(/<[^>]+>/g, ' ').replace(/[ \t]+/g, ' ');
    else if (key === 'DTSTART') cur.start = parseIcsDate(value);
    else if (key === 'DTEND') cur.end = parseIcsDate(value);
    else if (key === 'RRULE') cur.rrule = Object.fromEntries(value.split(';').map((p) => p.split('=')));
    else if (key === 'STATUS') cur.status = value.toUpperCase();
    else if (key === 'EXDATE') (cur.exdates ||= []).push(...value.split(',').map((v) => parseIcsDate(v)?.date?.getTime()).filter(Boolean));
    void params;
  }
  return events.filter((e) => e.start && e.title && e.status !== 'CANCELLED');
}

/**
 * Events between `from` and `days` later, earliest first. Daily, weekly and
 * monthly repeats are expanded (with INTERVAL, COUNT, UNTIL and BYDAY for weekly).
 */
export function upcomingEvents(text, { from = new Date(), days = 28, limit = 30 } = {}) {
  const to = new Date(from.getTime() + days * 86400000);
  const out = [];
  const DAY = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
  for (const e of parseEvents(text)) {
    const start = e.start.date;
    const length = e.end ? e.end.date - start : 0;
    const push = (d) => {
      if (d >= from - (e.start.allDay ? 86400000 : 0) && d <= to && !(e.exdates || []).includes(d.getTime())) {
        out.push({ title: e.title, start: d, end: length ? new Date(d.getTime() + length) : null, allDay: e.start.allDay, location: e.location || '', description: e.description || '' });
      }
    };
    const r = e.rrule;
    if (!r || !['DAILY', 'WEEKLY', 'MONTHLY'].includes(r.FREQ)) { push(start); continue; }
    const interval = Math.max(1, +r.INTERVAL || 1);
    const until = r.UNTIL ? parseIcsDate(r.UNTIL)?.date : null;
    const count = +r.COUNT || Infinity;
    const days = r.FREQ === 'WEEKLY' && r.BYDAY ? r.BYDAY.split(',').map((d) => DAY[d.slice(-2)]).filter((d) => d !== undefined) : null;
    let n = 0;
    for (let k = 0; k < 2000 && n < count; k++) {
      const base = new Date(start);
      if (r.FREQ === 'DAILY') base.setDate(base.getDate() + k * interval);
      else if (r.FREQ === 'WEEKLY') base.setDate(base.getDate() + k * 7 * interval);
      else base.setMonth(base.getMonth() + k * interval);
      if ((until && base > until) || base > to) break;
      const dates = days
        ? days.map((dow) => { const d = new Date(base); d.setDate(d.getDate() - d.getDay() + dow); return d; }).filter((d) => d >= start).sort((a, b) => a - b)
        : [base];
      for (const d of dates) {
        if (n >= count || (until && d > until)) break;
        n++;
        push(d);
      }
    }
  }
  return out.sort((a, b) => a.start - b.start).slice(0, limit);
}
