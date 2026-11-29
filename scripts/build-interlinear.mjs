// Builds data/interlinear/<book>.json: the Greek or Hebrew words of each verse,
// with transliteration, an English gloss and the Strong's number, so Word study
// can show the original words of the verse on screen.
//
//   node scripts/build-interlinear.mjs <folder with the TAGNT and TAHOT .txt files>
//
// Source: STEPBible.org, Translators Amalgamated Greek NT (TAGNT) and Hebrew OT
// (TAHOT), https://github.com/STEPBible/STEPBible-Data, CC BY 4.0, from Tyndale
// House Cambridge. Verses use the English (KJV) numbering given in the source.
// Greek: only words in the text the KJV translated (edition codes with "K").
// Hebrew: the Leningrad text with the marginal readings (Qere) the KJV follows.
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2];
if (!dir) {
  console.error('Usage: node scripts/build-interlinear.mjs <folder>');
  process.exit(1);
}

// STEPBible book codes in canonical order (SAM Jet's book index = position).
const CODES = 'Gen Exo Lev Num Deu Jos Jdg Rut 1Sa 2Sa 1Ki 2Ki 1Ch 2Ch Ezr Neh Est Job Psa Pro Ecc Sng Isa Jer Lam Ezk Dan Hos Jol Amo Oba Jon Mic Nam Hab Zep Hag Zec Mal Mat Mrk Luk Jhn Act Rom 1Co 2Co Gal Eph Php Col 1Th 2Th 1Ti 2Ti Tit Phm Heb Jas 1Pe 2Pe 1Jn 2Jn 3Jn Jud Rev'.split(' ');
const BOOK = new Map(CODES.map((c, i) => [c, i]));

const books = CODES.map(() => ({}));
const strongNum = (s, max) => {
  const m = String(s || '').match(/[GH]0*(\d+)/);
  const n = m ? +m[1] : 0;
  return n > 0 && n <= max ? n : 0; // STEPBible's extra numbers (prefixes etc.) are not in Strong's
};
let kept = 0;
let skipped = 0;

for (const file of fs.readdirSync(dir).filter((f) => /^TA[GH][NO]T.*\.txt$/.test(f))) {
  const greek = file.startsWith('TAGNT');
  for (const line of fs.readFileSync(path.join(dir, file), 'utf8').split(/\r?\n/)) {
    const cols = line.split('\t');
    const ref = cols[0].match(/^([1-3]?[A-Z][a-z]{1,2})\.(\d+)\.(\d+)(?:\([^)]*\))?#\d+=(\S+)/);
    if (!ref) continue;
    const [, code, ch, vs, type] = ref;
    const b = BOOK.get(code);
    if (b === undefined) { skipped++; continue; }
    // Psalm titles are verse 0 in the source; the KJV prints them as part of verse 1.
    let word, translit, gloss, strong;
    if (greek) {
      if (!/K/.test(type)) { skipped++; continue; }
      const m = cols[1]?.match(/^(.*?)\s*\((.*)\)\s*$/);
      word = m ? m[1] : cols[1];
      translit = m ? m[2] : '';
      gloss = cols[2];
      strong = strongNum(cols[3]?.split('=')[0], 5624);
    } else {
      if (!/[LQ]/.test(type) || /K/.test(type)) { skipped++; continue; }
      word = (cols[1] || '').replace(/[/\\]/g, '');
      translit = (cols[2] || '').replace(/[/\\.]/g, '');
      gloss = (cols[3] || '').replace(/\/\s*/g, ' ').replace(/\\\s*/g, ' ');
      strong = strongNum(cols[8] || (cols[4]?.match(/\{(H\d+)/) || [])[1], 8674);
    }
    if (!word) continue;
    const key = `${+ch}:${Math.max(1, +vs)}`;
    (books[b][key] ||= []).push([word.trim(), translit.trim(), gloss.replace(/\s+/g, ' ').trim(), strong]);
    kept++;
  }
}

const out = new URL('../data/interlinear/', import.meta.url);
fs.mkdirSync(out, { recursive: true });
let bytes = 0;
books.forEach((verses, i) => {
  const json = JSON.stringify(verses);
  bytes += json.length;
  fs.writeFileSync(new URL(`${i}.json`, out), json);
});
fs.writeFileSync(
  new URL('LICENSE.txt', out),
  `Greek and Hebrew words of each verse (data/interlinear/*.json)

From STEPBible.org: Translators Amalgamated Greek NT (TAGNT) and Translators Amalgamated
Hebrew OT (TAHOT), data created by www.STEPBible.org based on work at Tyndale House Cambridge,
licensed CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/).
https://github.com/STEPBible/STEPBible-Data

Changes made by SAM Jet: reformatted to one file per book; only the words of the text the KJV
was translated from are kept (Greek words marked "K"; Hebrew with the Qere readings); each word
keeps its text, transliteration, English gloss and Strong's number.
`
);
console.log(`${kept} words kept, ${skipped} lines skipped, ${(bytes / 1e6).toFixed(1)} MB written`);
