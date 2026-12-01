// Finds Bible references in typed searches and in live sermon transcripts.
//
//   findReferences('turn with me to John three sixteen', { mode: 'transcript' })
//   -> [{ bookIndex: 42, book: 'John', chapter: 3, verseStart: 16, verseEnd: 16, confidence: 85, ... }]
//
// mode 'search' accepts short abbreviations ("jn 3:16", "1 cor 13").
// mode 'transcript' only accepts names people actually say, so ordinary words like
// "is" or "am" are not mistaken for Isaiah or Amos.

import { BOOKS } from './books.js';

// ---------- spoken numbers -> digits ----------

const UNITS = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };

/** Replace spoken numbers ("one hundred and nineteen", "twenty-one") with digits. */
export function wordsToDigits(text) {
  const tokens = text.split(/(\s+|-)/);
  const out = [];
  let i = 0;
  const word = (k) => (tokens[k] || '').toLowerCase().replace(/[.,;:!?]$/, '');
  const isSep = (k) => /^(\s+|-)$/.test(tokens[k] || '');
  const nextWord = (k) => { let j = k + 1; while (j < tokens.length && isSep(j)) j++; return j; };

  while (i < tokens.length) {
    const w = word(i);
    if (!(w in UNITS) && !(w in TENS) && w !== 'hundred') { out.push(tokens[i]); i++; continue; }
    let value = 0;
    let lastIdx = i;
    let j = i;
    let stage = 'start'; // start -> (hundred) -> tens -> units
    while (j < tokens.length) {
      const cw = word(j);
      if (cw in UNITS && (stage === 'start' || stage === 'hundred' || (stage === 'tens' && UNITS[cw] < 10 && UNITS[cw] > 0))) {
        if (stage === 'start') {
          // "one hundred" keeps going; otherwise a lone unit ends the number
          const n = nextWord(j);
          if (word(n) === 'hundred') { value = UNITS[cw] * 100; stage = 'hundred'; lastIdx = n; j = nextWord(n); continue; }
        }
        value += UNITS[cw]; lastIdx = j; stage = 'units'; break;
      } else if (cw in TENS && (stage === 'start' || stage === 'hundred')) {
        value += TENS[cw]; lastIdx = j; stage = 'tens'; j = nextWord(j); continue;
      } else if (cw === 'hundred' && stage === 'start') {
        value = 100; lastIdx = j; stage = 'hundred'; j = nextWord(j); continue;
      } else if (cw === 'and' && stage === 'hundred') {
        const n = nextWord(j);
        if (word(n) in UNITS || word(n) in TENS) { j = n; continue; }
        break;
      } else break;
    }
    const trail = (tokens[lastIdx] || '').match(/[.,;:!?]$/);
    out.push(String(value) + (trail ? trail[0] : ''));
    i = lastIdx + 1;
  }
  return out.join('');
}

// ---------- book name matching ----------

const PREFIX_FORMS = {
  1: ['1', '1st', 'first', 'i'],
  2: ['2', '2nd', 'second', 'ii'],
  3: ['3', '3rd', 'third', 'iii'],
};
// Names that are also common words or very short: only allowed when typed into search.
const SEARCH_ONLY = new Set(['is', 'am', 'ac', 'co', 're', 'la', 'ho', 'ex', 'ge', 'pe', 'jo', 'ti', 'es', 'ob', 'mr', 'na', 'pr', 'ch', 'sa', 'le', 'nu', 'ru', 'da', 'ro', 'ga', 'pp', 'th', 'pt', 'jd', 'rv', 'sm', 'ml', 'mc', 'hg', 'hb', 'zp', 'zc', 'jl', 'jr', 'je', 'ne', 'dt', 'dn', 'ec', 'ps', 'mt', 'mk', 'lk', 'jn', 'jb', 'gn', 'lv', 'nm', 'pr', 'kin', 'tit', 'act', 'col', 'mar', 'jon', 'can', 'song', 'songs', 'num', 'pro', 'mic', 'hos', 'am', 'rom', 'gal', 'eph', 'phil', 'heb', 'jas', 'rev', 'ki', 'jos', 'est', 'job', 'sos']);
const KEEP_IN_TRANSCRIPT = new Set(['job', 'psalm', 'psalms', 'proverb', 'song of songs', 'song of solomon', 'acts', 'mark']);

function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

// Names that are the same as a book without a number ("john") stay that book.
const PLAIN_NAMES = new Set(BOOKS.filter((b) => !b.num).flatMap((b) => b.aliases));

function buildBookTable(mode) {
  const entries = []; // { form, bookIndex }
  const bare = new Set(); // "corinthians" with no number: 1 Corinthians, or 2 if only that fits
  BOOKS.forEach((b, bookIndex) => {
    for (const alias of b.aliases) {
      const allowed = mode === 'search' || KEEP_IN_TRANSCRIPT.has(alias) || (!SEARCH_ONLY.has(alias) && alias.length >= 4);
      if (!allowed) continue;
      if (b.num) {
        // Said without a number ("Corinthians 8 verse 9"): the first book of the set.
        if (b.num === 1 && alias.length >= 4 && !PLAIN_NAMES.has(alias)) { entries.push({ form: alias, bookIndex }); bare.add(alias); }
        for (const p of PREFIX_FORMS[b.num]) {
          // Roman "i john" etc. only with a full name, so "I am" or "I Sam" in speech stay safe
          if (/^i+$/.test(p) && (alias.length < 4 || mode === 'transcript')) continue;
          entries.push({ form: `${p} ${alias}`, bookIndex });
          if (/^\d$/.test(p) && mode === 'search') entries.push({ form: `${p}${alias}`, bookIndex });
        }
      } else {
        entries.push({ form: alias, bookIndex });
      }
    }
  });
  // Longest first so "1 john" wins over "john" and "song of solomon" over "song".
  entries.sort((a, b) => b.form.length - a.form.length);
  const lookup = new Map();
  for (const e of entries) if (!lookup.has(e.form)) lookup.set(e.form, e.bookIndex);
  const alternation = [...lookup.keys()].map((f) => escapeRe(f).replace(/ /g, '\\s+')).join('|');
  return { lookup, alternation, bare };
}

const COMMON_WORDS = new Set(['job', 'mark', 'acts', 'numbers', 'proverb', 'kings', 'judges', 'lamentations', 'revelation']);
const TABLES = { search: buildBookTable('search'), transcript: buildBookTable('transcript') };
const TABLES_ALT = { search: TABLES.search.alternation, transcript: TABLES.transcript.alternation };
const BOOK_WORD = Object.fromEntries(['search', 'transcript'].map((mode) => [mode, new RegExp(`(?<![a-z])(${TABLES_ALT[mode]})(?![a-z])`, 'gi')]));

const NUM = '(\\d{1,3})';
const RANGE = `(?:\\s*(?:-|–|—|to|through|thru|and|&)\\s*(?:verses?\\s*)?${NUM}(?!\\s*:))?`;

function refRegex(alternation) {
  return new RegExp(
    `(?<![a-z])(${alternation})\\.?` +
      `\\s*(?:,\\s*)?(?:chapter\\s*(?:number\\s*|no\\.?\\s*)?|number\\s*|no\\.\\s*)?${NUM}` +
      `(?:` +
        `\\s*[:.]\\s*${NUM}` + // John 3:16
        `|\\s*[,.]?\\s*(?:verses?|vv?\\.?|vs\\.?)\\s*(?:number\\s*|no\\.?\\s*|#\\s*)?${NUM}` + // John 3 verse 16, "verse number 16", or "John 3. Verse 16." after a pause
        `|(?:\\s*,\\s*|\\s+)${NUM}(?![\\d:])` + // John 3 16 (spoken numbers), or "John 3, 16" as Deepgram writes it
      `)?` +
      RANGE +
      `(?![a-z])`,
    'gi'
  );
}
const REGEX = { search: refRegex(TABLES.search.alternation), transcript: refRegex(TABLES.transcript.alternation) };
const RELATIVE_RE = new RegExp(`(?<![a-z])(?:(?:chapter\\s*(?:number\\s*)?${NUM}\\s*,?\\s*)?verses?|vv?\\.)\\s*(?:number\\s*|no\\.?\\s*)?${NUM}${RANGE}(?![a-z])`, 'gi');

// ---------- main API ----------

/**
 * @param {string} text
 * @param {object} [opts]
 * @param {'search'|'transcript'} [opts.mode='search']
 * @param {number[][]} [opts.counts] verse counts: counts[bookIndex][chapterIndex]; references that don't exist are dropped
 * @param {object} [opts.lastRef] previous reference, so "verse 17" on its own follows on from it
 */
export function findReferences(text, opts = {}) {
  const found = findExact(text, opts);
  if (found.length || (opts.mode || 'search') !== 'search' || opts.fuzzy === false) return found;
  // Typed searches forgive spelling: "mattew 5" -> Matthew 5, "galations 2:20" -> Galatians 2:20.
  const fixed = correctBookName(text);
  if (!fixed) return found;
  return findExact(fixed.text, opts).map((r) => ({ ...r, corrected: fixed.book }));
}

// ---------- references while the preacher is still talking ----------

// Words that can carry a reference on: "John 3 16 to 18", "verse 16 and 17", "chapter".
const CARRIES_ON = /^\s*[,.;:!?]?\s*(?:\d|verses?\b|vv?\b|vs\b|chapter\b|number\b|no\b|to\b|through\b|thru\b|and\b|&|-|–|—|:)/i;

/**
 * References in words that are still coming in (Deepgram's interim results), only
 * when they are finished: a word follows that can't be part of them. "Romans 8 28
 * says" is finished; "Psalm one one" is not ("nine" may follow).
 */
export function settledReferences(text, opts = {}) {
  const normalized = joinSplitChapter(wordsToDigits(text).toLowerCase().replace(/[’']/g, "'"), 'transcript', opts.counts);
  return findReferences(text, { ...opts, mode: 'transcript' }).filter((r) => {
    if (r.verseStart == null || r.confidence < 85) return false;
    const at = normalized.indexOf(r.match.toLowerCase(), Math.max(0, r.index - 2));
    if (at < 0) return false;
    const rest = normalized.slice(at + r.match.length);
    return /[a-z]/i.test(rest) && !CARRIES_ON.test(rest);
  });
}

// ---------- chapter numbers written in pieces ----------

const VERSE_AFTER = /^\s*[,.]?\s*(?:verses?\b|vv?\.|vs\.?|:)/;
const SPLIT = {};
/**
 * A chapter said in pieces, as people say Psalm numbers: "one nineteen" or "one one nine"
 * reach here as "1 19" and "1 1 9". They are joined into one chapter (119) when "verse"
 * follows, or when the split reading doesn't exist but the joined chapter does
 * ("Psalm 1 20": Psalm 1 has 6 verses, so it is Psalm 120). "John 3 16" stays John 3:16.
 */
function joinSplitChapter(text, mode, counts) {
  const { lookup, alternation } = TABLES[mode];
  SPLIT[mode] ||= new RegExp(`((?<![a-z])(${alternation})\\.?\\s*,?\\s*(?:chapter\\s*)?)([1-9])[\\s,]+(?:(\\d{2})|(\\d)[\\s,]+(\\d))(?![\\d:])`, 'gi');
  return text.replace(SPLIT[mode], (all, head, form, a, two, b, c, offset) => {
    const joined = +`${a}${two ?? `${b}${c}`}`;
    const bookIndex = lookup.get(form.replace(/\s+/g, ' ').toLowerCase());
    const chapters = counts?.[bookIndex];
    if (chapters && joined > chapters.length) return all; // there is no such chapter
    if (VERSE_AFTER.test(text.slice(offset + all.length))) return `${head}${joined}`;
    if (!chapters) return all;
    // No "verse" after: join only when the split reading doesn't exist.
    const splitVerse = two != null ? +two : +b;
    return splitVerse > chapters[+a - 1] ? `${head}${joined}` : all;
  });
}

// ---------- a reference split by a pause ----------

/**
 * When a spoken line ends with a book, or a book and chapter, and no verse
 * ("Turn to James 1." then a pause, then "verse 5"), the next line finishes it.
 * Returns { bookIndex, chapter } (chapter may be null), or null.
 */
export function pendingContext(text, opts = {}) {
  const { lookup, alternation } = TABLES.transcript;
  const normalized = wordsToDigits(text).toLowerCase().replace(/[’']/g, "'");
  const m = normalized.match(new RegExp(`(?<![a-z])(${alternation})\\.?(?:\\s*,?\\s*(?:chapter\\s*(?:number\\s*)?)?${NUM}(\\s*[,.]?\\s*verses?(?:\\s*number|\\s*no\\.?)?)?|\\s*,?\\s*chapter(?:\\s*number|\\s*no\\.?)?|\\s+number)?\\s*[.,!?:;]*\\s*$`, 'i'));
  if (!m) return null;
  const bookIndex = lookup.get(m[1].replace(/\s+/g, ' ').toLowerCase());
  if (bookIndex === undefined) return null;
  const chapter = m[2] ? +m[2] : null;
  if (chapter && opts.counts && chapter > (opts.counts[bookIndex]?.length || 0)) return null;
  // "Proverbs chapter six verse number" … pause … "17": the next line starts with the verse.
  if (!chapter) return /chapter|number/.test(m[0]) ? { bookIndex, chapter: null, awaitingChapter: true } : { bookIndex, chapter: null };
  if (m[3]) return { bookIndex, chapter, awaitingVerse: true };
  // "…not in Genesis one." without "chapter": a mention, maybe not where he is reading (bare).
  return /chapter|number/.test(m[0]) ? { bookIndex, chapter } : { bookIndex, chapter, bare: true };
}

// ---------- spelling mistakes in typed book names ----------

/** Edit distance, counting a swapped pair of letters as one ("mathew", "jhon"). */
function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}
const FULL_NAMES = BOOKS.flatMap((b, bookIndex) => b.aliases.filter((a) => a.length >= 4).map((alias) => ({ alias, bookIndex, num: b.num || null })));

/**
 * "mattew 5" -> { text: 'matthew 5', book: 'Matthew' }, or null when no book name is close.
 * Short words need to be closer: one wrong letter up to 5 letters, two up to 8, three beyond.
 */
export function correctBookName(text) {
  const m = String(text).toLowerCase().match(/^\s*((?:[1-3]|first|second|third|i{1,3})\s*)?([a-z][a-z ]*?[a-z])\s*(\d.*)?$/);
  if (!m) return null;
  const prefix = (m[1] || '').trim();
  const word = m[2].replace(/\s+/g, ' ');
  const num = prefix ? ({ 1: 1, first: 1, i: 1, 2: 2, second: 2, ii: 2, 3: 3, third: 3, iii: 3 })[prefix] : null;
  const allowed = word.length <= 5 ? 1 : word.length <= 8 ? 2 : 3;
  let best = null;
  for (const c of FULL_NAMES) {
    if (num && c.num !== num) continue;
    const d = distance(word, c.alias);
    if (d <= allowed && (!best || d < best.d || (d === best.d && c.alias.length > best.alias.length))) best = { ...c, d };
  }
  if (!best || best.d === 0) return null;
  return { text: `${prefix ? `${prefix} ` : ''}${best.alias} ${m[3] || ''}`.trim(), book: BOOKS[best.bookIndex].name };
}

function findExact(text, opts = {}) {
  const mode = opts.mode || 'search';
  const { lookup, bare } = TABLES[mode];
  const normalized = joinSplitChapter(wordsToDigits(text).toLowerCase().replace(/[’']/g, "'"), mode, opts.counts);
  const results = [];
  const taken = [];

  for (const m of normalized.matchAll(REGEX[mode])) {
    const form = m[1].replace(/\s+/g, ' ').toLowerCase();
    let bookIndex = lookup.get(form);
    if (bookIndex === undefined) continue;
    // No number said: the first book, unless the chapter and verse only exist in the second.
    if (bare.has(form) && opts.counts) {
      const fits = (bi) => {
        const ch = opts.counts[bi]?.[+m[2] - 1];
        const v = m[3] || m[4] || m[5];
        return ch != null && (!v || +v <= ch);
      };
      if (!fits(bookIndex) && BOOKS[bookIndex + 1]?.num === 2 && fits(bookIndex + 1)) bookIndex += 1;
    }
    const chapter = +m[2];
    const verse = m[3] || m[4] || m[5];
    const verseStart = verse ? +verse : null;
    let verseEnd = m[6] ? +m[6] : verseStart;
    let confidence;
    if (m[3]) confidence = 98;
    else if (m[4]) confidence = 95;
    // "John 3 16": the chapter and verse are checked against the Bible below. But "Job ten eight
    // verse number one" ("thirty-eight" misheard) is not 10:8: with "verse" after the two numbers,
    // neither number is sure, so it waits for the operator.
    else if (m[5]) confidence = mode === 'transcript' && /^\s*[,.]?\s*(?:verses?\b|vv?\.)/i.test(normalized.slice(m.index + m[0].length)) ? 60 : 90;
    else if (mode === 'search') confidence = 75;
    else if (/chapter/.test(m[0]) || BOOKS[bookIndex].name === 'Psalms') confidence = 60;
    // "Isaiah 53" in speech, without "chapter": asked for (opts.bareChapters) as the chapter a
    // following "verse seven" is from; never shown on its own. Not for books that are everyday words.
    else if (opts.bareChapters && !COMMON_WORDS.has(form)) confidence = 50;
    else continue; // "Mark 1" alone in speech is too often not a reference
    if (verseStart === null && m[6]) { verseEnd = null; } // "Psalm 23 and 24": treat as chapter only
    const ref = validate({ bookIndex, chapter, verseStart, verseEnd, confidence, kind: verseStart ? 'verse' : 'chapter', match: m[0], index: m.index }, opts.counts, mode === 'transcript');
    if (ref) { results.push(ref); taken.push([m.index, m.index + m[0].length]); }
  }

  // A line that starts with the numbers the line before was waiting for:
  //   "… chapter six verse number" | "17"            -> verse 17
  //   "… Hebrew chapter number"    | "13 verse five"  -> 13:5
  //   "Romans 8 verse number 15,"  | "14, the bible says" -> 8:14 (he corrected himself, or reads on)
  const last = opts.lastRef;
  if (mode === 'transcript' && last && !results.some((r) => r.index < 4)) {
    const lead = (re) => normalized.match(new RegExp(`^\\s*(?:and\\s+)?${re}`, 'i'));
    let m;
    let ref = null;
    if (last.chapter == null && (m = lead(`${NUM}\\s*[,.:]?\\s*(?:verses?\\s*(?:number\\s*|no\\.?\\s*)?)?${NUM}${RANGE}(?![\\d:])`)) && (/verse/.test(m[0]) || /:/.test(m[0]) || last.awaitingChapter)) {
      ref = validate({ bookIndex: last.bookIndex, chapter: +m[1], verseStart: +m[2], verseEnd: m[3] ? +m[3] : +m[2], confidence: 95, kind: 'verse', match: m[0].trim(), index: m[0].search(/\d/) }, opts.counts, true);
    } else if (last.chapter == null && last.awaitingChapter && (m = lead(`${NUM}(?=\\s*[.,!?;]|\\s*$)`))) {
      ref = validate({ bookIndex: last.bookIndex, chapter: +m[1], verseStart: null, verseEnd: null, confidence: 60, kind: 'chapter', match: m[0].trim(), index: m[0].search(/\d/) }, opts.counts, true);
    } else if (last.chapter && (last.awaitingVerse || (last.bareVerse && last.verseStart != null)) &&
      (m = lead(`(?:verses?\\s*)?(?:number\\s*)?${NUM}${RANGE}(?![\\d:])(?=\\s*[.,!?;]|\\s*$|\\s+(?:the|he|she|it|verse|says?|said|for|and|which|that|where|in)\\b)`))) {
      ref = validate({ bookIndex: last.bookIndex, chapter: last.chapter, verseStart: +m[1], verseEnd: m[2] ? +m[2] : +m[1], confidence: last.awaitingVerse ? 95 : 90, kind: 'verse', match: m[0].trim(), index: m[0].search(/\d/) }, opts.counts, true);
    }
    if (ref) { results.unshift(ref); taken.push([0, m[0].length]); }
  }

  if (mode === 'transcript' && (opts.lastRef || results.length)) {
    for (const m of normalized.matchAll(RELATIVE_RE)) {
      if (taken.some(([a, b]) => m.index < b && m.index + m[0].length > a)) continue;
      // "Verse one, Galatians four one": the full reference straight after says which book.
      if (results.some((r) => r.kind !== 'follow-on' && r.index > m.index && r.index - (m.index + m[0].length) < 25)) continue;
      const base = [...results].reverse().find((r) => r.index < m.index) || opts.lastRef;
      if (!base) continue;
      const chapter = m[1] ? +m[1] : base.chapter;
      if (!chapter) continue; // "Turn to James." then "verse 5": which chapter isn't known
      const verseStart = +m[2];
      const verseEnd = m[3] ? +m[3] : verseStart;
      // Reading on from a verse he named ("verse two"), or a verse of the chapter he just named
      // ("Isaiah 53 … verse seven"), is as sure as a full reference. After a quoted verse found
      // from his words, or when he named two chapters at once, it is a guess.
      // And when another book is named just before it ("the book of Romans about eight verse
      // number 14", where "about eight" wasn't caught), it is not from the earlier chapter.
      const otherBook = [...normalized.slice(0, m.index).matchAll(BOOK_WORD[mode])].some((b) => lookup.get(b[1].replace(/\s+/g, ' ').toLowerCase()) !== base.bookIndex);
      // From a verse that was itself a guess ("Job ten eight verse number one"), it is a guess too.
      const guessed = base.verseStart != null && base.confidence < 85;
      const sure = !m[1] && !base.fromQuote && !base.ambiguous && !guessed;
      const ref = validate({ bookIndex: base.bookIndex, chapter, verseStart, verseEnd, confidence: otherBook || guessed ? 60 : sure ? 90 : 75, kind: 'follow-on', match: m[0], index: m.index }, opts.counts, true);
      if (ref) results.push(ref);
    }
    results.sort((a, b) => a.index - b.index);
  }
  return results;
}

// Speech recognition often hears "thirteen" as "thirty" (and "fourteen" as "forty"...).
// When the number said doesn't exist but its teen does, it is the teen.
const TEEN = { 30: 13, 40: 14, 50: 15, 60: 16, 70: 17, 80: 18, 90: 19 };

function validate(ref, counts, spoken = false) {
  if (spoken && counts) {
    const chapters = counts[ref.bookIndex];
    if (chapters && ref.chapter > chapters.length && TEEN[ref.chapter] && TEEN[ref.chapter] <= chapters.length) ref = { ...ref, chapter: TEEN[ref.chapter], confidence: Math.min(ref.confidence, 90) };
    const max = chapters?.[ref.chapter - 1];
    if (max && ref.verseStart > max && TEEN[ref.verseStart] && TEEN[ref.verseStart] <= max) {
      ref = { ...ref, verseStart: TEEN[ref.verseStart], verseEnd: ref.verseEnd === ref.verseStart ? TEEN[ref.verseStart] : ref.verseEnd, confidence: Math.min(ref.confidence, 90) };
    }
  }
  if (ref.chapter < 1) return null;
  if (ref.verseStart !== null && ref.verseStart < 1) return null;
  if (ref.verseEnd !== null && ref.verseStart !== null && ref.verseEnd < ref.verseStart) ref.verseEnd = ref.verseStart;
  if (counts) {
    const chapters = counts[ref.bookIndex];
    if (!chapters || ref.chapter > chapters.length) return null;
    const max = chapters[ref.chapter - 1];
    if (ref.verseStart !== null) {
      if (ref.verseStart > max) return null;
      if (ref.verseEnd > max) ref.verseEnd = max;
    }
  }
  return { ...ref, book: BOOKS[ref.bookIndex].name, label: formatReference(ref) };
}

/** "John 3:16-17", "Psalms 23" */
export function formatReference({ bookIndex, chapter, verseStart, verseEnd }) {
  const name = BOOKS[bookIndex].name;
  if (verseStart == null) return `${name} ${chapter}`;
  if (verseEnd == null || verseEnd === verseStart) return `${name} ${chapter}:${verseStart}`;
  return `${name} ${chapter}:${verseStart}-${verseEnd}`;
}
