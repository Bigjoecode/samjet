// Builds data/lexicon/strongs.json from Open Scriptures' Strong's dictionaries.
//
//   node scripts/build-lexicon.mjs <strongs-greek-dictionary.js> <strongs-hebrew-dictionary.js>
//
// Source: https://github.com/openscriptures/strongs (greek/ and hebrew/ folders).
// The files are read as data (the JSON object inside them), never run.
// Licence of the result: CC-BY-SA, like the source; see data/lexicon/LICENSE.txt.
import fs from 'node:fs';

const [greekFile, hebrewFile] = process.argv.slice(2);
if (!greekFile || !hebrewFile) {
  console.error('Usage: node scripts/build-lexicon.mjs <greek.js> <hebrew.js>');
  process.exit(1);
}

function readObject(file) {
  const text = fs.readFileSync(file, 'utf8');
  const start = text.indexOf('{', text.indexOf('='));
  const end = text.lastIndexOf('}');
  return JSON.parse(text.slice(start, end + 1));
}

const out = {};
for (const [file, prefix] of [[greekFile, 'G'], [hebrewFile, 'H']]) {
  const dict = readObject(file);
  for (const [id, e] of Object.entries(dict)) {
    if (!id.startsWith(prefix)) continue;
    const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    out[id] = {
      l: clean(e.lemma), // the word in Greek or Hebrew
      x: clean(e.xlit || e.translit), // transliteration
      p: clean(e.pron), // pronunciation
      d: clean(e.strongs_def), // Strong's definition
      k: clean(e.kjv_def), // how the KJV translates it
      v: clean(e.derivation), // where the word comes from
    };
  }
}
fs.mkdirSync(new URL('../data/lexicon/', import.meta.url), { recursive: true });
fs.writeFileSync(new URL('../data/lexicon/strongs.json', import.meta.url), JSON.stringify(out));
fs.writeFileSync(
  new URL('../data/lexicon/LICENSE.txt', import.meta.url),
  `Strong's Greek and Hebrew dictionaries (data/lexicon/strongs.json)

Built from the JSON versions by Open Scriptures, https://github.com/openscriptures/strongs
  Greek: Copyright 2009, Open Scriptures. CC-BY-SA. From the XML e-text by Ulrik Petersen,
         from James Strong, Dictionary of Greek Words, Strong's Exhaustive Concordance (1890).
  Hebrew: Copyright 2010, Open Scriptures. CC-BY-SA. XML e-text from David Instone-Brewer,
         edited by David Troidl, from James Strong, A Concise Dictionary of the Words in the
         Hebrew Bible (1894).

This file is shared under the Creative Commons Attribution-ShareAlike licence
(https://creativecommons.org/licenses/by-sa/4.0/). SAM Jet only changed the layout of the data
(shorter field names). The licence covers this data file, not the rest of SAM Jet.
`
);
console.log(`${Object.keys(out).length} entries written to data/lexicon/strongs.json`);
