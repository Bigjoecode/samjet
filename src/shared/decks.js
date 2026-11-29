// Slide decks: building pages from sermon notes, and noticing when the sermon
// reaches a page.
//
// A deck is { id, title, pages: [page] }. A page is
//   { id, layout: 'title' | 'points' | 'scripture' | 'quote' | 'image' | 'text', title, lines, ref, image, notes }

import { tokens } from './scripture-matcher.js';

export const newId = (p = 'p') => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export const LAYOUTS = {
  title: 'Title',
  points: 'Points',
  text: 'Announcement',
  scripture: 'Scripture',
  quote: 'Quote',
  image: 'Picture',
};

const MAX_LINES = 6;
const BULLET = /^\s*(?:[-*•·–]|\d+[.)])\s+/;
const HEADING = /^\s*(?:#{1,3}\s+|(?:point|part|step|section)\s+\d+\s*[:.\-–]\s*|(?:main point|response|application|conclusion|introduction|intro|summary|prayer|closing)\s*[:.\-–]\s*|\d+[.)]\s+)/i;
const QUOTE = /^\s*(?:>\s*|["“'‘])/;

/**
 * Sermon notes or an outline -> pages. The first line is the title page. Headings
 * ("# ...", "Point 2: ...", "1. ...", "Response: ...") start a page of points;
 * bullets fill it. A line that is only a Bible reference becomes a scripture page
 * (isReference(line) decides, so the caller supplies the reference parser). A line
 * in quotation marks becomes a quote page.
 */
export function pagesFromNotes(text, { isReference = () => null } = {}) {
  const pages = [];
  let current = null;
  const push = (page) => {
    pages.push({ id: newId(), lines: [], notes: '', ...page });
    current = pages.at(-1);
    return current;
  };
  const addLine = (line) => {
    if (!current || current.layout === 'scripture' || current.layout === 'quote' || current.layout === 'image') push({ layout: 'text', title: '' });
    if (current.lines.length >= MAX_LINES) push({ layout: current.layout, title: current.title ? `${current.title} (cont.)` : '' });
    current.lines.push(line);
  };

  const rows = String(text).replace(/\r/g, '').split('\n');
  let i = 0;
  // Title page: the first line, plus any lines right under it before a gap.
  while (i < rows.length && !rows[i].trim()) i++;
  if (i < rows.length) {
    push({ layout: 'title', title: rows[i].replace(/^#+\s*/, '').trim() });
    i++;
    while (i < rows.length && rows[i].trim()) {
      const ref = isReference(rows[i].trim());
      if (ref) break;
      current.lines.push(rows[i].trim());
      i++;
    }
    current.lines = current.lines.slice(0, 2);
  }

  for (; i < rows.length; i++) {
    const raw = rows[i];
    const line = raw.trim();
    if (!line) continue;
    const ref = isReference(line);
    if (ref) {
      push({ layout: 'scripture', title: ref.label || line, ref });
      continue;
    }
    if (QUOTE.test(line) && line.length > 12) {
      const credit = line.match(/[”"’']\s*[-–—]\s*(.+)$/)?.[1] || '';
      const body = line.replace(/^>\s*/, '').replace(/[-–—]\s*[^-–—]+$/, (m) => (credit ? '' : m)).replace(/^["“'‘]|["”'’]\s*$/g, '').trim();
      push({ layout: 'quote', title: credit, lines: [body] });
      continue;
    }
    if (HEADING.test(line) && !(BULLET.test(raw) && current?.layout === 'points' && !/^\s*\d+[.)]/.test(raw))) {
      const title = line.replace(HEADING, '').trim() || line;
      push({ layout: 'points', title });
      continue;
    }
    if (BULLET.test(raw)) {
      if (!current || current.layout !== 'points') push({ layout: 'points', title: '' });
      addLine(line.replace(BULLET, ''));
      continue;
    }
    addLine(line);
  }
  return pages;
}

// ---------- noticing which page the sermon has reached ----------

function pairs(words) {
  const set = new Set();
  for (let i = 0; i < words.length; i++) {
    for (let j = i + 1; j <= i + 2 && j < words.length; j++) set.add(`${words[i]} ${words[j]}`);
  }
  return set;
}

export const pageText = (p) => [p.title, ...(p.lines || [])].filter(Boolean).join(' ');

/**
 * The page the preacher has just reached, or -1. A page matches when most of
 * its own words were said in the last few sentences. Title and picture-only
 * pages, and the page already on screen, are never suggested.
 */
export function suggestPage(pages, speech, current = -1) {
  const said = pairs(tokens(speech));
  let best = -1;
  let bestScore = 0;
  pages.forEach((p, i) => {
    if (i === current || p.layout === 'image' || p.layout === 'title') return;
    const own = pairs(tokens(pageText(p)));
    if (!own.size) return;
    let m = 0;
    for (const k of own) if (said.has(k)) m++;
    // A short page ("He finishes what he starts") must be heard in full.
    const needed = own.size < 3 ? own.size : 3;
    const score = m / own.size;
    if (m >= needed && score > bestScore) { best = i; bestScore = score; }
  });
  return bestScore >= 0.5 ? best : -1;
}
