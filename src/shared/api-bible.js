// API.Bible (api.bible, American Bible Society): copyrighted translations such as the
// Amplified, NKJV and NLT, fetched a passage at a time with the church's own free key.
// These helpers have no network code, so they can be tested; src/main/api-bible.js calls the API.

// The book codes API.Bible uses, in the order of BOOKS (USFM codes).
export const BOOK_CODES = [
  'GEN', 'EXO', 'LEV', 'NUM', 'DEU', 'JOS', 'JDG', 'RUT', '1SA', '2SA', '1KI', '2KI', '1CH', '2CH', 'EZR', 'NEH', 'EST', 'JOB',
  'PSA', 'PRO', 'ECC', 'SNG', 'ISA', 'JER', 'LAM', 'EZK', 'DAN', 'HOS', 'JOL', 'AMO', 'OBA', 'JON', 'MIC', 'NAM', 'HAB', 'ZEP',
  'HAG', 'ZEC', 'MAL', 'MAT', 'MRK', 'LUK', 'JHN', 'ACT', 'ROM', '1CO', '2CO', 'GAL', 'EPH', 'PHP', 'COL', '1TH', '2TH', '1TI',
  '2TI', 'TIT', 'PHM', 'HEB', 'JAS', '1PE', '2PE', '1JN', '2JN', '3JN', 'JUD', 'REV',
];

/** "JHN.3.16-JHN.3.18" for John 3:16-18; a single verse is "JHN.3.16". */
export function passageId({ bookIndex, chapter, verseStart, verseEnd }) {
  const code = BOOK_CODES[bookIndex];
  if (!code || !chapter || !verseStart) return null;
  const end = verseEnd && verseEnd > verseStart ? verseEnd : verseStart;
  return end === verseStart ? `${code}.${chapter}.${verseStart}` : `${code}.${chapter}.${verseStart}-${code}.${chapter}.${end}`;
}

/**
 * The verses in a passage's plain text, which marks each verse "[16] For God so loved…".
 * Without markers (one verse), the whole text is the first verse.
 */
export function splitVerses(content, verseStart, verseEnd = verseStart) {
  const text = String(content || '').replace(/\s+/g, ' ').trim();
  const parts = text.split(/\[(\d{1,3})\]\s*/);
  const verses = [];
  for (let i = 1; i < parts.length; i += 2) {
    const n = +parts[i];
    const words = parts[i + 1].trim();
    if (n >= verseStart && n <= verseEnd && words) verses.push({ n, text: words });
  }
  if (!verses.length && text) verses.push({ n: verseStart, text: text.replace(/^\[\d+\]\s*/, '') });
  return verses;
}

/** The short name to show and to match when the preacher names it: "AMP", "NKJV". */
export function shortName(bible) {
  return String(bible.abbreviationLocal || bible.abbreviation || bible.name || '').trim().slice(0, 12);
}

/** Does the translation the preacher named ("AMP") mean this online Bible ("AMP", "NASB2020")? */
export function namesMatch(said, abbr) {
  const a = String(abbr).toUpperCase().replace(/[^A-Z0-9]/g, '');
  const s = String(said).toUpperCase();
  return a === s || (a.startsWith(s) && /^\d*$/.test(a.slice(s.length)));
}
