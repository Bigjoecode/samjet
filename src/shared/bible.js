// Helpers over a loaded translation: { id, name, books: [chapter[verse text]] }.
import { BOOKS } from './books.js';
import { findReferences, formatReference } from './reference-parser.js';

export function verseCounts(bible) {
  return bible.books.map((chapters) => chapters.map((verses) => verses.length));
}

/** The verses for a reference. A chapter-only reference returns the whole chapter. */
export function getPassage(bible, ref) {
  const chapter = bible.books[ref.bookIndex]?.[ref.chapter - 1];
  if (!chapter) return null;
  const start = ref.verseStart ?? 1;
  const end = ref.verseStart == null ? chapter.length : Math.min(ref.verseEnd ?? start, chapter.length);
  const verses = [];
  for (let n = start; n <= end; n++) verses.push({ n, text: chapter[n - 1] });
  return {
    kind: 'verse',
    bookIndex: ref.bookIndex,
    chapter: ref.chapter,
    verseStart: start,
    verseEnd: end,
    reference: formatReference({ ...ref, verseStart: start, verseEnd: end }),
    translation: bible.id,
    verses,
  };
}

/**
 * A long passage in parts of about `maxWords` words, split between verses, so the
 * words stay big enough to read. Each part says which part it is.
 */
export function splitPassage(passage, maxWords) {
  const words = (t) => (String(t || '').match(/\S+/g) || []).length;
  if (!maxWords || passage.verses.length < 2) return [passage];
  const total = passage.verses.reduce((n, v) => n + words(v.text), 0);
  if (total <= maxWords) return [passage];
  // Aim for parts of even size rather than a long one and a short one.
  const target = total / Math.ceil(total / maxWords);
  const groups = [];
  let cur = [];
  let n = 0;
  for (const v of passage.verses) {
    const w = words(v.text);
    if (cur.length && (n + w > maxWords || n >= target)) { groups.push(cur); cur = []; n = 0; }
    cur.push(v);
    n += w;
  }
  if (cur.length) groups.push(cur);
  if (groups.length < 2) return [passage];
  return groups.map((vs, index) => {
    const range = { bookIndex: passage.bookIndex, chapter: passage.chapter, verseStart: vs[0].n, verseEnd: vs.at(-1).n };
    return { ...passage, ...range, verses: vs, reference: formatReference(range), part: { index, count: groups.length, whole: passage.reference } };
  });
}

/** Move a single-verse passage forward or back, crossing chapters. */
export function stepPassage(bible, passage, delta) {
  let { bookIndex, chapter } = passage;
  let verse = (delta > 0 ? passage.verseEnd : passage.verseStart) + delta;
  const book = bible.books[bookIndex];
  if (verse < 1) {
    if (chapter === 1) return null;
    chapter -= 1;
    verse = book[chapter - 1].length;
  } else if (verse > book[chapter - 1].length) {
    if (chapter === book.length) return null;
    chapter += 1;
    verse = 1;
  }
  return getPassage(bible, { bookIndex, chapter, verseStart: verse, verseEnd: verse });
}

/**
 * Operator search box. A reference ("jn 3:16") goes straight to it; anything else
 * searches the words of the current translation.
 */
export function search(bible, query, limit = 60) {
  const q = query.trim();
  if (!q) return [];
  const refs = findReferences(q, { mode: 'search', counts: verseCounts(bible) });
  if (refs.length) return refs.map((r) => getPassage(bible, r)).filter(Boolean);

  const words = q.toLowerCase().replace(/[^a-z0-9' ]/g, ' ').split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const phrase = words.join(' ');
  const hits = [];
  bible.books.forEach((chapters, bookIndex) =>
    chapters.forEach((verses, ci) =>
      verses.forEach((text, vi) => {
        const t = text.toLowerCase();
        if (!words.every((w) => t.includes(w))) return;
        const score = t.includes(phrase) ? 2 : 1;
        hits.push({ score, bookIndex, chapter: ci + 1, verseStart: vi + 1, verseEnd: vi + 1 });
      })
    )
  );
  hits.sort((a, b) => b.score - a.score);
  return hits.slice(0, limit).map((h) => getPassage(bible, h));
}

export { BOOKS };

/** A whole chapter, or the next/previous one when delta is ±1 (crossing books). */
export function chapterPassage(bible, bookIndex, chapter, delta = 0) {
  let b = bookIndex;
  let c = chapter + delta;
  if (c < 1) {
    if (b === 0) return null;
    b -= 1;
    c = bible.books[b].length;
  } else if (c > bible.books[b].length) {
    if (b === bible.books.length - 1) return null;
    b += 1;
    c = 1;
  }
  return getPassage(bible, { bookIndex: b, chapter: c, verseStart: null, verseEnd: null });
}
