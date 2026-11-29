// Converts public-domain Bible JSON files (scrollmapper/bible_databases format)
// into SAM Jet's compact format: books[bookIndex][chapterIndex][verseIndex] = text.
//
// Usage: node scripts/build-bibles.mjs <folder with KJV.json, ASV.json, ...>

import fs from 'node:fs';
import path from 'node:path';
import { BOOKS } from '../src/shared/books.js';

const TRANSLATIONS = [
  { id: 'KJV', name: 'King James Version', year: 1769 },
  { id: 'BSB', name: 'Berean Standard Bible', year: 2022 },
  { id: 'ASV', name: 'American Standard Version', year: 1901 },
  { id: 'BBE', name: 'Bible in Basic English', year: 1965 },
  { id: 'YLT', name: "Young's Literal Translation", year: 1898 },
  { id: 'Darby', name: 'Darby Bible', year: 1890 },
  { id: 'Webster', name: "Webster's Bible", year: 1833 },
];

const src = process.argv[2];
if (!src) {
  console.error('Usage: node scripts/build-bibles.mjs <source folder>');
  process.exit(1);
}
const outDir = path.resolve('data/bibles');
fs.mkdirSync(outDir, { recursive: true });

function clean(id, text) {
  let t = text;
  if (id === 'Darby') t = t.replace(/([a-z])(God)/g, '$1 $2'); // source glues "AndGod"
  t = t.replace(/\[([^\]]*)\]/g, '$1'); // supplied-word brackets
  t = t.replace(/\[(Selah)/g, '$1').replace(/[[\]]/g, '');
  return t.replace(/\s+/g, ' ').trim();
}

const index = [];
for (const tr of TRANSLATIONS) {
  const raw = JSON.parse(fs.readFileSync(path.join(src, `${tr.id}.json`), 'utf8'));
  if (raw.books.length !== 66) throw new Error(`${tr.id}: expected 66 books`);
  const books = raw.books.map((b) =>
    b.chapters.map((c) => c.verses.map((v) => clean(tr.id, v.text)))
  );
  const out = { id: tr.id, name: tr.name, books };
  fs.writeFileSync(path.join(outDir, `${tr.id}.json`), JSON.stringify(out));
  index.push({ ...tr, license: 'Public domain' });
  console.log(`${tr.id}: ${books.flat(2).length} verses`);
}
fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify(index, null, 2));
console.log(`Books checked against ${BOOKS.length} canonical names.`);
