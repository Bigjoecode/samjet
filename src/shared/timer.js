// Service timer: a run order of named parts (Worship, Sermon, Choir...) and a
// clock for the current one. The state is a plain object so it can be saved and
// sent to the output windows; each window works out the time from it.
//
//   let t = newTimer([{ name: 'Sermon', seconds: 2700 }]);
//   t = startPart(t, 0, Date.now());
//   timerView(t, look, Date.now()) -> { active: true, name: 'Sermon', text: '45:00', phase: 'ok', ... }

export const DEFAULT_LOOK = {
  warnSeconds: 120, // turns amber when this much time is left
  atZero: 'countOver', // 'countOver' (+0:42) or 'timeUp' (shows "Time up")
  font: 'system', // 'system' | 'serif' | 'mono' | 'condensed'
  color: '#ffffff',
  warnColor: '#f5a524',
  overColor: '#e5484d',
  corner: 'top-right', // where it glides when scripture, a song or a slide is live
  background: 'panel', // 'panel' (dark box) | 'transparent' (text only, for NDI/keying)
  showOnMain: true, // show on the main output as well as any stage screen
  stageDisplayId: null,
};

export function newTimer(parts = []) {
  return { parts, index: -1, running: false, startedAt: null, banked: 0, extra: 0 };
}

const elapsed = (t, now) => t.banked + (t.running ? now - t.startedAt : 0);

/** Milliseconds left in the current part; negative once it runs over. */
export function remainingMs(t, now) {
  const part = t.parts[t.index];
  if (!part) return 0;
  return (part.seconds + t.extra) * 1000 - elapsed(t, now);
}

export function startPart(t, index, now) {
  if (!t.parts[index]) return t;
  return { ...t, index, running: true, startedAt: now, banked: 0, extra: 0 };
}
export function pause(t, now) {
  if (!t.running) return t;
  return { ...t, running: false, banked: elapsed(t, now), startedAt: null };
}
export function resume(t, now) {
  if (t.running || t.index < 0) return t;
  return { ...t, running: true, startedAt: now };
}
/** Add (or with a negative number, take off) time from the current part. */
export function adjust(t, seconds) {
  if (t.index < 0) return t;
  return { ...t, extra: t.extra + seconds };
}
/** Start the next part, or stop after the last one. */
export function nextPart(t, now) {
  return t.index + 1 < t.parts.length ? startPart(t, t.index + 1, now) : stop(t);
}
export function stop(t) {
  return { ...t, index: -1, running: false, startedAt: null, banked: 0, extra: 0 };
}

export function formatClock(ms) {
  const total = Math.ceil(Math.abs(ms) / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** What to draw: the part's name, the clock text and its colour phase. */
export function timerView(t, look = DEFAULT_LOOK, now = Date.now()) {
  const part = t?.parts?.[t.index];
  if (!part) return { active: false };
  const left = remainingMs(t, now);
  let phase = 'ok';
  let text = formatClock(left);
  if (left <= 0) {
    phase = 'over';
    // Over time counts up in whole seconds: 0:00, +0:01, +0:02...
    const over = Math.floor(-left / 1000) * 1000;
    text = look.atZero === 'timeUp' ? 'Time up' : over ? `+${formatClock(over)}` : '0:00';
  } else if (left <= look.warnSeconds * 1000) {
    phase = 'warn';
  }
  return {
    active: true,
    name: part.name,
    text,
    phase,
    running: t.running,
    next: t.parts[t.index + 1]?.name || null,
  };
}

// ---------- reading an order of service ----------

const CLOCK = /^\s*(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?\s*(?:[-–—:]\s*)?/i;
const DURATION = /(?:\(|\b)(\d+(?:\.\d+)?)\s*(h|hr|hrs|hours?)\b(?:\s*(\d+)\s*(?:m|min|mins|minutes?)\b)?|(?:\(|\b)(\d+)\s*(?:m|min|mins|minutes?)\b\)?|(?:\(|\b)(\d+):(\d{2})\s*(?:mins?|minutes?)?\)?\s*$/i;
const DEFAULT_SECONDS = 5 * 60;

/**
 * Turns pasted text into run-order parts. Understands lines such as
 *   "Worship - 20 mins", "Sermon (45 min)", "Choir 1hr", "Offering: 10 minutes",
 * and an order of service with start times ("10:00 Praise and worship",
 * "10:30 Sermon"), where each part lasts until the next one starts.
 */
export function parseRunOrder(text) {
  const rows = [];
  for (let line of String(text).split(/\r?\n/)) {
    line = line.replace(/^\s*(?:[-*•·]|\d+[.)])\s+/, '').trim();
    if (!line || !/[a-z]/i.test(line)) continue;
    if (/^(order of (service|worship)|(sunday |church )?(service )?program+e?|run ?(sheet|order)|agenda)\b[\s:]*$/i.test(line)) continue;

    let seconds = null;
    const d = line.match(DURATION);
    if (d) {
      if (d[1]) seconds = Math.round(parseFloat(d[1]) * 3600 + (d[3] ? +d[3] * 60 : 0));
      else if (d[4]) seconds = +d[4] * 60;
      else if (d[5]) seconds = +d[5] * 60 + +d[6];
      line = (line.slice(0, d.index) + line.slice(d.index + d[0].length)).trim();
    }

    let start = null;
    const c = line.match(CLOCK);
    if (c && c[0].trim() && (c[2] || c[3]) && seconds == null) {
      let h = +c[1] % 12;
      if (/pm/i.test(c[3] || '') || (!c[3] && +c[1] === 12)) h += 12;
      if (!c[3] && +c[1] < 7) h += 12; // "1:30 Closing" in a morning service is afternoon
      start = h * 60 + (+c[2] || 0);
      line = line.slice(c[0].length);
    }

    const name = line.replace(/[\s:–—\-()]+$/g, '').replace(/^[\s:–—\-]+/, '').trim();
    if (name) rows.push({ name, seconds, start });
  }

  // Parts with a start time last until the next part's start time.
  rows.forEach((r, i) => {
    if (r.seconds != null || r.start == null) return;
    const next = rows.slice(i + 1).find((n) => n.start != null);
    if (next && next.start > r.start) r.seconds = (next.start - r.start) * 60;
  });
  return rows.map((r) => ({ name: r.name.slice(0, 60), seconds: r.seconds ?? DEFAULT_SECONDS }));
}
