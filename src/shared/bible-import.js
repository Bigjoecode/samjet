// Importing a Bible the church already has, from the file formats Bible software
// uses. Each reader turns the file into verses { book, chapter, verse, text }
// (book 0-65, Genesis to Revelation); layoutBible() then fits them to SAM Jet's
// verse layout (the KJV's), so references and verse stepping work the same.
//
//   VPL text   "GEN 1:1 In the beginning..." or "Genesis 1:1 In the beginning..."
//   Zefania    <XMLBIBLE><BIBLEBOOK bnumber="1"><CHAPTER cnumber="1"><VERS vnumber="1">
//   OSIS       <verse osisID="Gen.1.1">...</verse> or milestones (sID / eID)
//   USFM       \id GEN, \c 1, \v 1 ...
//   e-Sword / MySword  SQLite table Bible(Book, Chapter, Verse, Scripture)
//   MyBible    SQLite table verses(book_number, chapter, verse, text)

// Paratext / USFM / eBible book codes, in order.
export const USFM = 'GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV'.split(' ');
// Other spellings of the same codes (eBible's older VPL files use some of these).
const USFM_ALT = { SOL: 21, EZE: 25, JOE: 28, NAH: 33, MAR: 40, JOH: 42, PHI: 49, JAM: 58, '1JO': 61, '2JO': 62, '3JO': 63 };
export const OSIS = 'Gen Exod Lev Num Deut Josh Judg Ruth 1Sam 2Sam 1Kgs 2Kgs 1Chr 2Chr Ezra Neh Esth Job Ps Prov Eccl Song Isa Jer Lam Ezek Dan Hos Joel Amos Obad Jonah Mic Nah Hab Zeph Hag Zech Mal Matt Mark Luke John Acts Rom 1Cor 2Cor Gal Eph Phil Col 1Thess 2Thess 1Tim 2Tim Titus Phlm Heb Jas 1Pet 2Pet 1John 2John 3John Jude Rev'.split(' ');
// MyBible numbers its books 10, 20, ... (Esther 190, Job 220, Isaiah 290 ...).
export const MYBIBLE = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160, 190, 220, 230, 240, 250, 260, 290, 300, 310, 330, 340, 350, 360, 370, 380, 390, 400, 410, 420, 430, 440, 450, 460, 470, 480, 490, 500, 510, 520, 530, 540, 550, 560, 570, 580, 590, 600, 610, 620, 630, 640, 650, 660, 670, 680, 690, 700, 710, 720, 730];

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENTITIES[e.toLowerCase()] ?? m));
const tidy = (s) => decode(s).replace(/\s+/g, ' ').replace(/\s+([,.;:!?])/g, '$1').trim();

/** Verse text without markup: notes, headings and Strong's numbers go, the words stay. */
export function cleanVerse(text) {
  return tidy(String(text)
    // Notes and cross-references (XML / HTML-like formats)
    .replace(/<(note|NOTE|f|n|title|TITLE|h|rdg|RF|TS)\b[^>]*>[\s\S]*?<\/\1>/g, ' ')
    // MySword (GBF) notes and titles: <RF>...<Rf>, <TS>...<Ts>
    .replace(/<RF>[\s\S]*?<Rf>/g, ' ')
    .replace(/<TS>[\s\S]*?<Ts>/g, ' ')
    // Strong's numbers and morphology: <S>1234</S>, <WG1234>, <WTN-NSM>
    .replace(/<S>\d+<\/S>/g, '')
    .replace(/<W[GHT][^>]*>/g, '')
    // e-Sword RTF: {\cf2 ...}, \par, \i0
    .replace(/\\[a-z]+-?\d* ?/g, ' ')
    .replace(/[{}]/g, '')
    // every other tag
    .replace(/<[^>]+>/g, ' '));
}

// ---------- readers ----------

/** "GEN 1:1 text", "Gen 1:1 text" or "Genesis 1:1 text" per line. `bookIndex` turns a name into 0-65. */
export function readVpl(text, bookIndex = () => -1) {
  const out = [];
  for (const line of String(text).split(/\r?\n/)) {
    const m = line.match(/^\s*((?:[1-3]\s?)?[A-Za-z][A-Za-z.]*(?:\s(?:of\s)?[A-Za-z]+)*)\s+(\d+):(\d+)\s+(.+)$/);
    if (!m) continue;
    const code = m[1].toUpperCase().replace(/\s/g, '');
    let book = USFM.indexOf(code);
    if (book < 0) book = USFM_ALT[code] ?? -1;
    if (book < 0) book = OSIS.findIndex((o) => o.toUpperCase() === code);
    if (book < 0) book = bookIndex(m[1]);
    if (book < 0) continue;
    out.push({ book, chapter: +m[2], verse: +m[3], text: cleanVerse(m[4]) });
  }
  return out;
}

export function readZefania(xml) {
  const out = [];
  for (const b of xml.matchAll(/<BIBLEBOOK\b[^>]*\bbnumber="(\d+)"[^>]*>([\s\S]*?)<\/BIBLEBOOK>/gi)) {
    const book = +b[1] - 1;
    if (book < 0 || book > 65) continue;
    for (const c of b[2].matchAll(/<CHAPTER\b[^>]*\bcnumber="(\d+)"[^>]*>([\s\S]*?)<\/CHAPTER>/gi)) {
      for (const v of c[2].matchAll(/<VERS\b[^>]*\bvnumber="(\d+)"[^>]*>([\s\S]*?)<\/VERS>/gi)) {
        out.push({ book, chapter: +c[1], verse: +v[1], text: cleanVerse(v[2]) });
      }
    }
  }
  return out;
}

export function readOsis(xml) {
  const out = [];
  const body = xml.replace(/<note\b[\s\S]*?<\/note>/g, ' ').replace(/<title\b[\s\S]*?<\/title>/g, ' ');
  // Every <verse ...> tag; the words of a verse run until the next verse tag.
  const tags = [...body.matchAll(/<verse\b([^>]*?)(\/?)>|<\/verse>/g)];
  tags.forEach((t, i) => {
    const attrs = t[1] || '';
    const id = attrs.match(/\b(?:osisID|sID)="([^"]+)"/);
    if (!id || /\beID=/.test(attrs) || t[2] === '/' && !/\bsID=/.test(attrs)) return;
    const end = tags[i + 1]?.index ?? body.length;
    const text = cleanVerse(body.slice(t.index + t[0].length, end));
    // osisID can list several verses ("Gen.1.1 Gen.1.2"); the words go with the first.
    const m = id[1].split(/\s+/)[0].match(/^([1-3]?[A-Za-z]+)\.(\d+)\.(\d+)/);
    const book = m ? OSIS.indexOf(m[1]) : -1;
    if (book >= 0) out.push({ book, chapter: +m[2], verse: +m[3], text });
  });
  return out;
}

/** One or more USFM files (one book each, usually). */
export function readUsfm(texts) {
  const out = [];
  for (const text of [].concat(texts)) {
    const id = text.match(/\\id\s+([1-3A-Z]{3})/);
    const book = id ? (USFM.includes(id[1]) ? USFM.indexOf(id[1]) : USFM_ALT[id[1]] ?? -1) : -1;
    if (book < 0) continue;
    let chapter = 0;
    let current = null;
    const body = text
      .replace(/\\f\s[\s\S]*?\\f\*/g, ' ') // footnotes
      .replace(/\\x\s[\s\S]*?\\x\*/g, ' ') // cross-references
      .replace(/\\(s\d?|ms\d?|mr|r|d|sp|toc\d|h|mt\d?|ide|rem|sts|cl|cp|is\d?|ip|io\d?|iot)\b[^\n]*/g, ' ') // headings and book details
      .replace(/\\w\s+([^|\\]*)\|[^\\]*\\w\*/g, '$1'); // \w word|strong="..."\w*
    for (const m of body.matchAll(/\\c\s+(\d+)|\\v\s+(\d+)(?:-\d+)?\s?([\s\S]*?)(?=\\v\s|\\c\s|$)/g)) {
      if (m[1]) { chapter = +m[1]; continue; }
      current = { book, chapter, verse: +m[2], text: tidy(m[3].replace(/\\[a-z]+\d*\*?/g, ' ')) };
      if (chapter) out.push(current);
    }
  }
  return out;
}

/** Rows from an e-Sword, MySword (Book, Chapter, Verse, Scripture) or MyBible (book_number, ...) table. */
export function readRows(rows, { mybible = false } = {}) {
  const out = [];
  for (const r of rows) {
    const book = mybible ? MYBIBLE.indexOf(+r.book) : +r.book - 1;
    if (book < 0 || book > 65) continue;
    out.push({ book, chapter: +r.chapter, verse: +r.verse, text: cleanVerse(r.text || '') });
  }
  return out;
}

/** Which reader a file needs, from its first bytes. */
export function detectFormat(head) {
  if (head.startsWith('SQLite format 3')) return 'sqlite';
  if (head.startsWith('PK')) return 'zip';
  if (/<XMLBIBLE\b/i.test(head)) return 'zefania';
  if (/<osis\b/i.test(head)) return 'osis';
  if (/\\id\s+[1-3A-Z]{3}/.test(head)) return 'usfm';
  return 'vpl';
}

/** The translation's name and abbreviation, when the file says. */
export function bibleDetails(format, text = '') {
  const tag = (re) => decode(text.match(re)?.[1] || '').trim();
  if (format === 'zefania') return { name: tag(/<title>([^<]*)<\/title>/i) || tag(/biblename="([^"]*)"/i), abbreviation: tag(/<identifier>([^<]*)<\/identifier>/i) };
  if (format === 'osis') return { name: tag(/<work\b[^>]*>[\s\S]*?<title>([^<]*)<\/title>/), abbreviation: tag(/osisIDWork="([^"]*)"/) };
  if (format === 'usfm') return { name: tag(/\\ide?\s+[1-3A-Z]{3}\s+[-–]?\s*([^\n\\]*)/), abbreviation: '' };
  return { name: '', abbreviation: '' };
}

// ---------- fitting to SAM Jet's layout ----------

/**
 * Verses -> books[66][chapters][verses] shaped like `layout` (the KJV). Verses
 * the layout doesn't have are added to the last verse of their chapter; verses
 * the translation leaves out stay empty.
 */
export function layoutBible(verses, layout) {
  const books = layout.map((chapters) => chapters.map((vs) => vs.map(() => '')));
  let placed = 0;
  let joined = 0;
  for (const { book, chapter, verse, text } of verses) {
    const ch = books[book]?.[chapter - 1];
    if (!ch || !text || verse < 1) continue;
    const i = Math.min(verse, ch.length) - 1;
    if (verse > ch.length) joined++;
    ch[i] = ch[i] ? `${ch[i]} ${text}` : text;
    placed++;
  }
  const filled = books.reduce((n, chs) => n + chs.reduce((m, vs) => m + vs.filter(Boolean).length, 0), 0);
  const total = layout.reduce((n, chs) => n + chs.reduce((m, vs) => m + vs.length, 0), 0);
  const booksFound = books.filter((chs) => chs.some((vs) => vs.some(Boolean))).length;
  return { books, placed, joined, filled, total, booksFound };
}

/** A short ID for a translation's name: "New King James Version" -> "NKJV". */
export function suggestId(name, taken = []) {
  const words = String(name).replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
  let id = words.length > 1 ? words.filter((w) => !/^(the|of|and|in)$/i.test(w)).map((w) => (/^\d+$/.test(w) ? w : w[0])).join('').toUpperCase() : (words[0] || 'MINE').slice(0, 6).toUpperCase();
  id = id.slice(0, 10) || 'MINE';
  let n = 2;
  const base = id;
  while (taken.includes(id)) id = `${base}${n++}`;
  return id;
}
