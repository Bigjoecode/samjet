// Sermon library: every sermon SAM Jet has heard, with its transcript, the
// scriptures read, who preached, the audio recording and anything written from
// it in the Content Studio. Search finds the words across all of them.

import { dayKey } from './service-report.js';

/** "Sermon 2026-11-29 10.42.webm" -> the time it started (local), or null. */
export function recordingTime(name) {
  const m = String(name).match(/(\d{4})-(\d{2})-(\d{2}) (\d{2})\.(\d{2})/);
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime() : null;
}

const NEAR = 15 * 60 * 1000;

/**
 * Builds the library, newest first.
 *   transcripts: [{ id, title, startedAt, lastAt, lines: [{ at, text }], refs: [{ reference, translation }] }]
 *   logs: { 'YYYY-MM-DD': [service log entries] }   (captions and verses from that day)
 *   recordings: [{ name, size }]
 *   contents: [{ id, kind, title, transcriptId, published }]
 */
export function buildLibrary({ transcripts = [], logs = {}, recordings = [], contents = [] } = {}) {
  const usedRec = new Set();
  const entries = transcripts.filter((t) => t.lines?.length).map((t) => {
    const start = t.startedAt;
    const end = t.lastAt || t.lines.at(-1)?.at || start;
    const day = dayKey(start);
    const log = logs[day] || [];
    // Who preached: the last speaker caption shown before or during the sermon.
    const caption = log.filter((e) => e.kind === 'caption' && e.at <= end + NEAR).at(-1);
    // Scriptures: those noted in the transcript, then verses shown while it ran.
    const seen = new Set();
    const scriptures = [];
    for (const r of t.refs || []) if (!seen.has(r.reference)) { seen.add(r.reference); scriptures.push(r.reference); }
    for (const e of log) if (e.kind === 'verse' && e.at >= start - NEAR && e.at <= end + NEAR && !seen.has(e.label)) { seen.add(e.label); scriptures.push(e.label); }
    const recs = recordings.filter((r) => {
      const at = recordingTime(r.name);
      const ok = at != null && at >= start - NEAR && at <= end + NEAR;
      if (ok) usedRec.add(r.name);
      return ok;
    });
    return {
      id: t.id,
      day,
      title: t.title || '',
      startedAt: start,
      minutes: Math.max(1, Math.round((end - start) / 60000)),
      words: t.lines.reduce((n, l) => n + (String(l.text).match(/\S+/g) || []).length, 0),
      preacher: caption ? { name: caption.label, role: caption.role || '' } : null,
      scriptures,
      recordings: recs.map((r) => r.name),
      contents: contents.filter((c) => c.transcriptId === t.id).map((c) => ({ id: c.id, kind: c.kind, title: c.title, published: !!c.published })),
    };
  });
  // Recordings with no transcript (listening without live words) still get an entry.
  for (const r of recordings) {
    const at = recordingTime(r.name);
    if (at == null || usedRec.has(r.name)) continue;
    entries.push({ id: `rec:${r.name}`, day: dayKey(at), title: '', startedAt: at, minutes: null, words: 0, preacher: null, scriptures: [], recordings: [r.name], contents: [] });
  }
  return entries.sort((a, b) => b.startedAt - a.startedAt);
}

const norm = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9\s]/g, ' ');

/**
 * Searches every transcript for the words of `query` (all of them, within a few
 * lines of each other). Returns [{ id, at, snippet }] best first, up to `limit`.
 */
export function searchSermons(transcripts, query, { limit = 50 } = {}) {
  const terms = norm(query).split(/\s+/).filter((w) => w.length > 1);
  if (!terms.length) return [];
  const hits = [];
  for (const t of transcripts) {
    const lines = t.lines || [];
    for (let i = 0; i < lines.length; i++) {
      // A window of this line and the next two, so a phrase split across lines is found.
      const windowText = norm(lines.slice(i, i + 3).map((l) => l.text).join(' '));
      if (!terms.every((w) => windowText.includes(w))) continue;
      if (!norm(lines[i].text).includes(terms[0]) && i + 1 < lines.length) continue; // start where the first word is
      const exact = windowText.includes(terms.join(' '));
      hits.push({ id: t.id, at: lines[i].at, score: exact ? 2 : 1, snippet: lines.slice(Math.max(0, i - 1), i + 2).map((l) => l.text).join(' ').slice(0, 300) });
      i += 2; // don't report the same passage three times
    }
  }
  return hits.sort((a, b) => b.score - a.score || b.at - a.at).slice(0, limit).map(({ score, ...h }) => h);
}
