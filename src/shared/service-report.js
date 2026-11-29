// Service report: what happened in a service, built from the day's log of what
// went on screen. For the pastor, the media team and the church records.
//
// Log entries: { at, kind, label, ... }
//   verse   { bookIndex, chapter, verseStart, verseEnd, translation }
//   song    { songId, ccli, author }
//   deck    { deckId }
//   media   { mediaType }
//   quote   (an excerpt from the sermon)
//   caption { role }
//   plan    { minutes }      a service plan item was started
//   listen  { on }           live listening started or stopped
//   music   (a background music track started)
//   attendance { men, women, children, total, firstTimers: [{ name, from }] }  from the ushers' phones
import { formatReference } from './reference-parser.js';

/** The local date of a time, as YYYY-MM-DD (the name of the day's log). */
export function dayKey(t = Date.now()) {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Whether a new log entry repeats the last one of its kind (stepping through a song or deck). */
export function isRepeat(log, entry) {
  const last = [...log].reverse().find((e) => e.kind === entry.kind);
  if (!last) return false;
  if (entry.kind === 'song') return last.songId === entry.songId && entry.at - last.at < 30 * 60 * 1000;
  if (entry.kind === 'deck') return last.deckId === entry.deckId && entry.at - last.at < 30 * 60 * 1000;
  if (entry.kind === 'media') return last.playId === entry.playId;
  if (entry.kind === 'verse') return last.label === entry.label && last.translation === entry.translation;
  if (entry.kind === 'listen') return last.on === entry.on;
  return last.label === entry.label && entry.at - last.at < 60 * 1000;
}

const count = (v) => Math.max(0, Math.min(100000, Math.round(+v || 0)));

/** The ushers' figures, cleaned up: counts, and first timers' names (no phone numbers or addresses). */
export function normalizeAttendance(d = {}) {
  const firstTimers = (Array.isArray(d.firstTimers) ? d.firstTimers : [])
    .map((f) => ({ name: String(f?.name || '').trim().slice(0, 60), from: String(f?.from || '').trim().slice(0, 60) }))
    .filter((f) => f.name)
    .slice(0, 200);
  const a = { men: count(d.men), women: count(d.women), children: count(d.children), firstTimers };
  return { ...a, total: a.men + a.women + a.children };
}

/** "1 prayer request", "3 questions". */
export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const minutes = (ms) => Math.max(0, Math.round(ms / 60000));

/** Verses read one after another in the same chapter become one passage (John 3:16–18). */
function mergeVerses(entries) {
  const out = [];
  for (const e of entries) {
    const prev = out.at(-1);
    if (prev && prev.kind === 'verse' && e.kind === 'verse' && prev.bookIndex === e.bookIndex && prev.chapter === e.chapter && prev.translation === e.translation
      && e.verseStart != null && prev.verseStart != null && e.verseStart <= prev.verseEnd + 1 && e.verseEnd >= prev.verseStart - 1) {
      prev.verseStart = Math.min(prev.verseStart, e.verseStart);
      prev.verseEnd = Math.max(prev.verseEnd, e.verseEnd);
      prev.label = formatReference(prev);
      continue;
    }
    out.push(e.kind === 'verse' ? { ...e, verseEnd: e.verseEnd ?? e.verseStart } : e);
  }
  return out;
}

/**
 * The report for one day. `requests` are the Inbox items (only that day's are counted).
 */
export function buildReport(log, { requests = [], day = null } = {}) {
  const sorted = [...log].sort((a, b) => a.at - b.at);
  // The ushers' latest figures for the day.
  const lastCount = sorted.filter((e) => e.kind === 'attendance').at(-1);
  const entries = mergeVerses(sorted.filter((e) => e.kind !== 'attendance'));
  const shown = entries.filter((e) => e.kind !== 'listen');
  const first = entries[0]?.at ?? null;
  const last = entries.at(-1)?.at ?? null;
  const unique = (kind, key = (e) => e.label) => {
    const seen = new Set();
    return entries.filter((e) => e.kind === kind && !seen.has(key(e)) && seen.add(key(e)));
  };

  // Plan parts: planned length against the time until the next part started.
  const plan = entries.filter((e) => e.kind === 'plan');
  const parts = plan.map((p, i) => ({ label: p.label, at: p.at, planned: p.minutes || 0, actual: minutes((plan[i + 1]?.at ?? last) - p.at) }));
  if (parts.length) parts.at(-1).actual = null; // the last part's end isn't known

  // Time spent listening (usually the sermon).
  let listening = 0;
  let since = null;
  for (const e of entries.filter((x) => x.kind === 'listen')) {
    if (e.on && since == null) since = e.at;
    if (!e.on && since != null) { listening += e.at - since; since = null; }
  }
  if (since != null && last != null) listening += last - since;

  const today = day || (first ? dayKey(first) : null);
  const reqs = requests.filter((r) => today && dayKey(r.at) === today);
  const count = (k) => reqs.filter((r) => r.kind === k).length;

  return {
    day: today,
    start: first,
    end: last,
    // A verse read again is listed once, also when it was part of a longer passage.
    scriptures: entries.filter((e, i) => e.kind === 'verse' && !entries.slice(0, i).some((p) => p.kind === 'verse' && p.translation === e.translation
      && (p.label === e.label || (p.bookIndex === e.bookIndex && p.chapter === e.chapter && p.verseStart != null && e.verseStart != null && p.verseStart <= e.verseStart && p.verseEnd >= e.verseEnd)))).map((e) => ({ reference: e.label, translation: e.translation || '', at: e.at })),
    songs: unique('song', (e) => e.songId || e.label).map((e) => ({ title: e.label, author: e.author || '', ccli: e.ccli || '', at: e.at })),
    decks: unique('deck', (e) => e.deckId || e.label).map((e) => ({ title: e.label, at: e.at })),
    media: unique('media').map((e) => ({ label: e.label, type: e.mediaType || '', at: e.at })),
    music: unique('music').map((e) => ({ label: e.label, at: e.at })),
    quotes: unique('quote').map((e) => ({ text: e.label, at: e.at })),
    speakers: unique('caption').map((e) => ({ name: e.label, role: e.role || '', at: e.at })),
    parts,
    listeningMinutes: minutes(listening),
    attendance: lastCount ? normalizeAttendance(lastCount) : null,
    requests: { prayer: count('prayer'), question: count('question'), testimony: count('testimony') },
    timeline: shown.map((e) => ({ at: e.at, kind: e.kind, label: e.label })),
  };
}

const time = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const longDay = (day) => (day ? new Date(`${day}T12:00:00`).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : '');

/** The report as plain text, to paste into a message or the church records. */
export function reportText(r, church = '') {
  const lines = [`${church ? `${church}: ` : ''}Service report, ${longDay(r.day)}`];
  if (r.start) lines.push(`${time(r.start)} to ${time(r.end)}`);
  const list = (title, items, fmt) => { if (items.length) lines.push('', `${title} (${items.length})`, ...items.map((x) => `- ${fmt(x)}`)); };
  if (r.attendance) {
    const a = r.attendance;
    lines.push('', `Attendance: ${a.total} (men ${a.men}, women ${a.women}, children ${a.children})`);
    if (a.firstTimers.length) lines.push(`First timers (${a.firstTimers.length}): ${a.firstTimers.map((f) => f.name + (f.from ? ` (${f.from})` : '')).join(', ')}`);
  }
  list('Order of service', r.parts, (p) => `${time(p.at)} ${p.label}${p.planned ? `, planned ${p.planned} min` : ''}${p.actual != null ? `, took ${p.actual} min` : ''}`);
  list('Speakers', r.speakers, (s) => `${s.name}${s.role ? ` (${s.role})` : ''}`);
  list('Scriptures', r.scriptures, (s) => `${s.reference}${s.translation ? ` (${s.translation})` : ''}`);
  list('Songs', r.songs, (s) => `${s.title}${s.author ? ` – ${s.author}` : ''}${s.ccli ? ` (CCLI ${s.ccli})` : ''}`);
  list('Slides', r.decks, (d) => d.title);
  list('Videos and pictures', r.media, (m) => m.label);
  list('Background music', r.music, (m) => m.label);
  list('Quotes from the sermon', r.quotes, (q) => `“${q.text}”`);
  if (r.listeningMinutes) lines.push('', `Live listening: ${r.listeningMinutes} min`);
  const q = r.requests;
  if (q.prayer + q.question + q.testimony) lines.push('', `From members' phones: ${plural(q.prayer, 'prayer request')}, ${plural(q.question, 'question')}, ${q.testimony === 1 ? '1 testimony' : `${q.testimony} testimonies`}`);
  return lines.join('\n');
}

const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** The report as a printable page (A4). */
export function reportHtml(r, church = '') {
  const sec = (title, items, fmt) => (items.length ? `<h2>${esc(title)} <small>${items.length}</small></h2><ul>${items.map((x) => `<li>${fmt(x)}</li>`).join('')}</ul>` : '');
  const q = r.requests;
  const parts = r.parts.length
    ? `<h2>Order of service</h2><table><tr><th>Started</th><th>Part</th><th>Planned</th><th>Took</th></tr>${r.parts.map((p) => `<tr><td>${time(p.at)}</td><td>${esc(p.label)}</td><td>${p.planned ? `${p.planned} min` : ''}</td><td>${p.actual != null ? `${p.actual} min` : ''}</td></tr>`).join('')}</table>`
    : '';
  return `<!doctype html><html><head><meta charset="utf-8"><title>Service report ${esc(r.day)}</title><style>
body{font:11pt/1.45 'Segoe UI',system-ui,sans-serif;color:#16181d;margin:0}
h1{font-size:20pt;margin:0;color:#0a1a3f}.sub{color:#5d6475;margin:2px 0 14px}
h2{font-size:12pt;margin:16px 0 4px;color:#0a1a3f;border-bottom:1px solid #e2b64a;padding-bottom:2px}h2 small{color:#9a6b00;font-weight:400}
ul{margin:0;padding-left:18px}li{margin:1px 0}table{border-collapse:collapse;width:100%}td,th{text-align:left;padding:3px 6px;border-bottom:1px solid #eee}th{color:#5d6475;font-weight:600}
.stats{display:flex;gap:18px;margin:8px 0}.stat b{display:block;font-size:16pt;color:#0a1a3f}.stat{color:#5d6475}
.foot{margin-top:24px;color:#8b93ab;font-size:9pt}</style></head><body>
<h1>${esc(church || 'Service report')}</h1><p class="sub">${church ? 'Service report · ' : ''}${esc(longDay(r.day))}${r.start ? ` · ${time(r.start)} to ${time(r.end)}` : ''}</p>
<div class="stats"><div class="stat"><b>${r.scriptures.length}</b>scriptures</div><div class="stat"><b>${r.songs.length}</b>songs</div>${r.listeningMinutes ? `<div class="stat"><b>${r.listeningMinutes} min</b>live listening</div>` : ''}<div class="stat"><b>${q.prayer + q.question + q.testimony}</b>from phones</div></div>
${r.attendance ? `<h2>Attendance <small>${r.attendance.total}</small></h2><p>Men ${r.attendance.men} · Women ${r.attendance.women} · Children ${r.attendance.children}</p>${r.attendance.firstTimers.length ? `<p><b>First timers (${r.attendance.firstTimers.length}):</b> ${r.attendance.firstTimers.map((f) => esc(f.name) + (f.from ? ` <i>(${esc(f.from)})</i>` : '')).join(', ')}</p>` : ''}` : ''}
${parts}
${sec('Speakers', r.speakers, (s) => `${esc(s.name)}${s.role ? ` <i>${esc(s.role)}</i>` : ''}`)}
${sec('Scriptures', r.scriptures, (s) => `${esc(s.reference)}${s.translation ? ` <i>(${esc(s.translation)})</i>` : ''}`)}
${sec('Songs', r.songs, (s) => `${esc(s.title)}${s.author ? ` – ${esc(s.author)}` : ''}${s.ccli ? ` <i>CCLI ${esc(s.ccli)}</i>` : ''}`)}
${sec('Slides', r.decks, (d) => esc(d.title))}
${sec('Videos and pictures', r.media, (m) => esc(m.label))}
${sec('Background music', r.music, (m) => esc(m.label))}
${sec('Quotes from the sermon', r.quotes, (x) => `“${esc(x.text)}”`)}
${q.prayer + q.question + q.testimony ? `<h2>From members' phones</h2><p>${plural(q.prayer, 'prayer request')} · ${plural(q.question, 'question')} · ${q.testimony === 1 ? '1 testimony' : `${q.testimony} testimonies`} (see the Inbox)</p>` : ''}
<p class="foot">Made by SAM Jet from what went on screen.</p></body></html>`;
}
