// Lyrics with chords above the words, for the stage display and the band page.
// Each chord sits over the part of the line it is played on, so the words can
// use any font and still line up.

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** lines: ['Amazing grace'], chords: [[[0, 'G'], [8, 'D']]] -> HTML. */
export function chordHtml(lines, chords) {
  return (lines || [])
    .map((line, i) => {
      const cs = chords?.[i] || [];
      if (!cs.length) return `<div class="cl"><span class="cs"><b>&nbsp;</b><span>${esc(line)}</span></span></div>`;
      const parts = [];
      if (cs[0][0] > 0) parts.push(['', line.slice(0, cs[0][0])]);
      cs.forEach(([at, c], k) => parts.push([c, line.slice(at, cs[k + 1]?.[0] ?? line.length)]));
      return `<div class="cl">${parts.map(([c, w]) => `<span class="cs"><b>${c ? esc(c) : '&nbsp;'}</b><span>${w ? esc(w) : '&nbsp;'}</span></span>`).join('')}</div>`;
    })
    .join('');
}

/** The CSS that goes with chordHtml (the chord colour comes from --chord). */
export const CHORD_CSS = `.cl{line-height:1.1;margin:0 0 .25em}
.cs{display:inline-flex;flex-direction:column;vertical-align:bottom}
.cs>b{color:var(--chord,#e2b64a);font-size:.72em;font-weight:700;padding-right:.35em;font-family:system-ui,'Segoe UI',sans-serif}
.cs>span{white-space:pre}`;
