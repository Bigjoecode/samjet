// Helpers over a loaded translation: { id, name, books: [chapter[verse text]] }.
import { BOOKS } from './books.js';
import { findReferences, formatReference } from './reference-parser.js';
import { STORIES } from './bible-stories.js';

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

// ---------- story search: "Jesus at the well in Samaria" → John 4:5-7 ----------
// The important words of the search, found close together (in a few verses side by side), not all in one verse.

const STOP = new Set(('a an and the of in on at to for from by with into unto upon about over under after before when where who whom whose what which that this these those '
  + 'is was were be been are am has had have do did does he she it his her him its they them their there then than so as but or not no nor all any '
  + 'i me my we us our you your ye thee thou thy shall will would should could may might out up down off one story verse verses bible scripture passage '
  + 'man men time said say says saith came come went go how why also very').split(/\s+/));

/** A word reduced to its stem, the same for the search and the Bible ("wells" → "well", "loved" → "love"). */
function stem(w) {
  w = w.replace(/'s$/, '').replace(/'/g, '');
  if (w.length > 5 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.length > 5 && /(?:ss|x|ch|sh)es$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us')) w = w.slice(0, -1);
  if (w.length > 5 && w.endsWith('ing')) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith('eth')) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith('ed')) return w.slice(0, -2).replace(/e$/, '');
  if (w.length > 4 && w.endsWith('e')) return w.slice(0, -1);
  return w;
}
const words = (text) => text.toLowerCase().match(/[a-z']+/g) || [];

const INDEX = new WeakMap();
function storyIndex(bible) {
  let ix = INDEX.get(bible);
  if (ix) return ix;
  const verses = []; // [bookIndex, chapter, verse]
  const postings = new Map(); // stem → verse ids
  bible.books.forEach((chapters, b) => chapters.forEach((vs, c) => vs.forEach((text, v) => {
    const id = verses.length;
    verses.push([b, c + 1, v + 1]);
    for (const s of new Set(words(text).map(stem))) {
      let p = postings.get(s);
      if (!p) postings.set(s, (p = []));
      p.push(id);
    }
  })));
  ix = { verses, postings, stems: [...postings.keys()] };
  INDEX.set(bible, ix);
  return ix;
}

/**
 * Passages where the important words of `query` come together, best first. Each is a few verses
 * (the span the words are found in). Words can be a start of a longer one ("Samaria" finds "Samaritan").
 */
const termsOf = (text) => [...new Set(words(text).filter((w) => !STOP.has(w) && w.length > 1).map(stem))];
const sameWord = (a, b) => a === b || (a.length >= 5 && b.startsWith(a)) || (b.length >= 5 && a.startsWith(b));

/** Well-known stories whose names match the search: "prodigal son", "Jesus at the well in Samaria". */
function knownStories(terms) {
  const hits = [];
  for (const st of STORIES) {
    let best = 0;
    for (const name of st.names) {
      const nt = termsOf(name);
      const got = terms.filter((t) => nt.some((n) => sameWord(t, n))).length;
      // Every word searched is in the name, or most of them are and they make up most of the name.
      const ok = got === terms.length ? got >= Math.min(2, nt.length) : got >= 2 && got >= terms.length * 0.6;
      if (ok) best = Math.max(best, got / Math.max(terms.length, nt.length));
    }
    if (best) hits.push({ ref: st.ref, score: best });
  }
  return hits.sort((a, b) => b.score - a.score);
}

export function storySearch(bible, query, limit = 20) {
  const terms = termsOf(query).slice(0, 8);
  if (!terms.length) return [];
  const counts = verseCounts(bible);
  const known = knownStories(terms).map((h) => findReferences(h.ref, { mode: 'search', counts })[0]).filter(Boolean).map((r) => getPassage(bible, r)).filter(Boolean).map((p) => ({ ...p, story: true }));
  const more = wordsNear(bible, terms, limit).filter((p) => !known.some((k) => k.bookIndex === p.bookIndex && k.chapter === p.chapter && p.verseStart <= k.verseEnd && p.verseEnd >= k.verseStart));
  return [...known, ...more].slice(0, limit);
}

function wordsNear(bible, terms, limit) {
  const ix = storyIndex(bible);
  const N = ix.verses.length;
  // Verse id → which search words it has (one bit each), and how rare each word is.
  const has = new Map();
  const weight = terms.map((t, i) => {
    const ids = new Set(ix.postings.get(t) || []);
    if (t.length >= 5) for (const s of ix.stems) if (s !== t && s.startsWith(t)) for (const id of ix.postings.get(s)) ids.add(id);
    for (const id of ids) has.set(id, (has.get(id) || 0) | (1 << i));
    return ids.size ? Math.log(1 + N / ids.size) : 0;
  });
  const found = weight.filter((w) => w > 0).length;
  // A search of several words where only one is in this Bible ("prodigal son") finds nothing useful.
  if (!found || (terms.length > 1 && found < 2)) return [];
  // Most of the words (all of one or two, at least two of three or more) must come together.
  const need = terms.length <= 2 ? found : Math.max(2, Math.ceil(found * 0.6));
  const SPAN = 3;
  const best = new Map(); // `${book}:${chapter}:${start}` → hit
  for (const id of has.keys()) {
    for (let start = id - SPAN + 1; start <= id; start++) {
      if (start < 0) continue;
      const [b, c] = ix.verses[start];
      let mask = 0, first = -1, last = -1;
      for (let k = start; k < start + SPAN && k < N; k++) {
        if (ix.verses[k][0] !== b || ix.verses[k][1] !== c) break;
        const m = has.get(k) || 0;
        if (m) { mask |= m; if (first < 0) first = k; last = k; }
      }
      if (first < 0) continue;
      let count = 0, score = 0;
      terms.forEach((_, i) => { if (mask & (1 << i)) { count++; score += weight[i]; } });
      if (count < need) continue;
      score -= (last - first) * 0.3; // closer together is better
      const key = `${b}:${c}:${ix.verses[first][2]}`;
      if (!best.has(key) || best.get(key).score < score) best.set(key, { score, bookIndex: b, chapter: c, verseStart: ix.verses[first][2], verseEnd: ix.verses[last][2] });
    }
  }
  // One passage per place: overlapping spans in a chapter keep the best one.
  const hits = [...best.values()].sort((a, b) => b.score - a.score || a.bookIndex - b.bookIndex || a.chapter - b.chapter || a.verseStart - b.verseStart);
  const kept = [];
  for (const h of hits) {
    if (kept.some((k) => k.bookIndex === h.bookIndex && k.chapter === h.chapter && h.verseStart <= k.verseEnd + 1 && h.verseEnd >= k.verseStart - 1)) continue;
    kept.push(h);
    if (kept.length >= limit) break;
  }
  return kept.map((h) => getPassage(bible, h));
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
