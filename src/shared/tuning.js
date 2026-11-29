// Tuning SAM Jet with the pastor's own recordings. A practice session keeps what
// was heard and what was detected; the media team marks each detection right or
// wrong and adds the verses it missed. The report shows how well detection is
// doing and gives the SAM Jet team the exact words to improve it with.
//
// session = {
//   id, name, startedAt, version,
//   lines: [{ t, text, found: [{ ref, kind, confidence, mark: 'right'|'wrong'|null }], missed: ['Psalms 119:8'] }]
// }

/** Counts for a session: what was found, marked right or wrong, and missed. */
export function tuningSummary(session) {
  let found = 0;
  let right = 0;
  let wrong = 0;
  let missed = 0;
  for (const l of session.lines || []) {
    for (const f of l.found || []) {
      found++;
      if (f.mark === 'right') right++;
      if (f.mark === 'wrong') wrong++;
    }
    missed += (l.missed || []).length;
  }
  const expected = right + missed; // verses that should have been found
  return { lines: (session.lines || []).length, found, right, wrong, missed, unmarked: found - right - wrong, caught: expected ? Math.round((right / expected) * 100) : null };
}

/**
 * Runs detection again on the saved words (no audio, no cost), with this version of
 * SAM Jet, and compares it with the marks: which missed verses are now found, and
 * whether verses marked wrong still come up.
 *   detect(text, previousLines) -> ['John 3:16', ...]
 */
export function recheck(session, detect) {
  const results = [];
  let nowFound = 0;
  let stillMissed = 0;
  let stillWrong = 0;
  const lines = session.lines || [];
  lines.forEach((l, i) => {
    const labels = detect(l.text, lines.slice(Math.max(0, i - 2), i).map((x) => x.text));
    const fixed = (l.missed || []).filter((m) => labels.includes(m));
    const missing = (l.missed || []).filter((m) => !labels.includes(m));
    const wrongAgain = (l.found || []).filter((f) => f.mark === 'wrong' && labels.includes(f.ref)).map((f) => f.ref);
    nowFound += fixed.length;
    stillMissed += missing.length;
    stillWrong += wrongAgain.length;
    if (fixed.length || missing.length || wrongAgain.length) results.push({ line: i, text: l.text, fixed, missing, wrongAgain });
  });
  return { nowFound, stillMissed, stillWrong, results };
}

const time = (t) => (t == null ? '' : `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')} `);

/** The report as text, to send to the SAM Jet team (it has the exact words that need work). */
export function tuningReport(session) {
  const s = tuningSummary(session);
  const out = [
    `SAM Jet tuning report: ${session.name || 'practice'}`,
    `SAM Jet ${session.version || ''}, ${new Date(session.startedAt || Date.now()).toLocaleString()}`,
    `${s.lines} lines heard · ${s.found} detections: ${s.right} right, ${s.wrong} wrong, ${s.unmarked} not marked · ${s.missed} missed${s.caught != null ? ` · caught ${s.caught}% of the verses` : ''}`,
    '',
  ];
  const wrong = [];
  const missed = [];
  for (const l of session.lines || []) {
    for (const f of l.found || []) if (f.mark === 'wrong') wrong.push(`${time(l.t)}"${l.text}" -> showed ${f.ref} (${f.kind || 'spoken'}, ${f.confidence}%)`);
    for (const m of l.missed || []) missed.push(`${time(l.t)}"${l.text}" -> should be ${m}`);
  }
  if (missed.length) out.push('MISSED (should have been found):', ...missed.map((x) => `- ${x}`), '');
  if (wrong.length) out.push('WRONG (should not have shown):', ...wrong.map((x) => `- ${x}`), '');
  if (!missed.length && !wrong.length) out.push('Nothing marked wrong or missed.');
  return out.join('\n');
}
