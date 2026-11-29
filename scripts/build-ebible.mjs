// Adds a Bible from an eBible.org "VPL" text file (one verse per line: "GEN 1:1 text")
// to data/bibles, in SAM Jet's format, and lists it in data/bibles/index.json.
//
//   node scripts/build-ebible.mjs <file_vpl.txt> <ID> "<Name>" <year> "<licence>"
//
// Used for the Yoruba (yor), Igbo (ibo) and Hausa (hausa) Bibles from Biblica,
// shared under CC BY-SA 4.0 (https://ebible.org). The verse text is unchanged;
// only the file layout differs. See data/bibles/LICENSE-Biblica.txt.
import fs from 'node:fs';

const [file, id, name, year, license] = process.argv.slice(2);
if (!file || !/^[A-Z]{2,6}$/.test(id || '') || !name) {
  console.error('Usage: node scripts/build-ebible.mjs <file_vpl.txt> <ID> "<Name>" <year> "<licence>"');
  process.exit(1);
}

// eBible / Paratext book codes in canonical order.
const CODES = 'GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SOL ISA JER LAM EZE DAN HOS JOE AMO OBA JON MIC NAH HAB ZEP HAG ZEC MAL MAT MAR LUK JOH ACT ROM 1CO 2CO GAL EPH PHI COL 1TH 2TH 1TI 2TI TIT PHM HEB JAM 1PE 2PE 1JO 2JO 3JO JUD REV'.split(' ');
const BOOK = new Map(CODES.map((c, i) => [c, i]));

// Lay the verses out like the KJV, so references and verse stepping line up.
// A verse this translation joins to the one before stays empty.
const kjv = JSON.parse(fs.readFileSync(new URL('../data/bibles/KJV.json', import.meta.url), 'utf8'));
const books = kjv.books.map((chapters) => chapters.map((verses) => verses.map(() => '')));
let n = 0;
let extra = 0;
for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
  const m = line.match(/^([1-3A-Z][A-Z0-9]{2}) (\d+):(\d+) (.*)$/);
  if (!m) continue;
  const b = BOOK.get(m[1]);
  const c = +m[2] - 1;
  const v = +m[3] - 1;
  const text = m[4].replace(/[‪-‮‎‏]/g, '').trim();
  if (b === undefined || !books[b][c]) { extra++; continue; }
  if (v >= books[b][c].length) {
    // A verse number the KJV doesn't have: add it to the last verse.
    const last = books[b][c].length - 1;
    books[b][c][last] = `${books[b][c][last]} ${text}`.trim();
    extra++;
  } else books[b][c][v] = text;
  n++;
}
fs.writeFileSync(new URL(`../data/bibles/${id}.json`, import.meta.url), JSON.stringify({ id, name, books }));

const indexFile = new URL('../data/bibles/index.json', import.meta.url);
const index = JSON.parse(fs.readFileSync(indexFile, 'utf8')).filter((t) => t.id !== id);
index.push({ id, name, year: +year || null, license });
fs.writeFileSync(indexFile, `${JSON.stringify(index, null, 2)}\n`);
console.log(`${id}: ${n} verses written${extra ? `, ${extra} placed by hand` : ''}`);
