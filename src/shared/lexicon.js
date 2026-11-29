// Word study: Strong's Greek and Hebrew dictionary.
//
//   const lex = prepareLexicon(json)            // data/lexicon/strongs.json
//   lookupWords(lex, 'agape')                   -> [{ id: 'G26', l: 'ἀγάπη', x: 'agápē', ... }]
//   lookupWords(lex, 'G26') / lookupWords(lex, 'love')
//   spokenWordStudy('the Greek word here is agape') -> { lang: 'G', word: 'agape' }

/** Plain letters for comparing spellings: "agápē" -> "agape", "ʼĕlôhîym" -> "elohiym". */
export function plain(s) {
  return String(s)
    .replace(/[çÇ]/g, 's') // in Strong's, ç is the s sound (samekh): chêçêd = chesed
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');
}

// Spoken forms drop the doubled vowels and silent letters transliterations keep.
const spokenForm = (s) => plain(s).replace(/iy/g, 'i').replace(/ow/g, 'o').replace(/(.)\1+/g, '$1').replace(/h$/, '');

export function prepareLexicon(data) {
  const entries = Object.entries(data).map(([id, e]) => ({ id, ...e, key: plain(e.x), spoken: spokenForm(e.x), pron: plain(e.p) }));
  const byId = new Map(entries.map((e) => [e.id, e]));
  return { entries, byId };
}

function distance(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return row[b.length];
}

/**
 * Entries for a Strong's number, a Greek/Hebrew word (any spelling close to the
 * transliteration), or an English word (in the definition or the KJV renderings).
 * lang 'G' or 'H' limits the search to Greek or Hebrew.
 */
export function lookupWords(lex, query, { lang = null, limit = 12 } = {}) {
  const q = String(query).trim();
  if (!q) return [];
  const num = q.match(/^([GHgh])\s*0*(\d{1,5})$/);
  if (num) return [lex.byId.get(`${num[1].toUpperCase()}${+num[2]}`)].filter(Boolean);
  const pool = lang ? lex.entries.filter((e) => e.id[0] === lang) : lex.entries;

  // Greek or Hebrew word typed or spoken in English letters.
  const p = plain(q);
  const s = spokenForm(q);
  const scored = [];
  if (/^[a-z\s'-]+$/i.test(q) && !q.includes(' ') && p.length >= 3) {
    for (const e of pool) {
      let score = 0;
      if (e.key === p) score = 100;
      else if (e.spoken === s) score = 95;
      else if (e.pron && e.pron === p) score = 90;
      else if (p.length >= 4) {
        const d = Math.min(distance(e.spoken, s), distance(e.key, p));
        if (d === 1) score = 70;
        else if (d === 2 && p.length >= 6) score = 50;
      }
      if (score) scored.push({ e, score });
    }
  }
  // Greek or Hebrew letters.
  if (/[Ͱ-Ͽἀ-῿֐-׿]/.test(q)) {
    const bare = q.normalize('NFD').replace(/[̀-֑ͯ-ׇ]/g, '');
    for (const e of pool) if (e.l.normalize('NFD').replace(/[̀-֑ͯ-ׇ]/g, '') === bare) scored.push({ e, score: 100 });
  }
  // English meaning.
  if (!scored.some((x) => x.score >= 90) && /^[a-z\s-]+$/i.test(q)) {
    const word = new RegExp(`\\b${q.toLowerCase().replace(/[^a-z\s-]/g, '')}\\b`);
    for (const e of pool) {
      if (word.test(e.k.toLowerCase())) scored.push({ e, score: 40 - Math.min(20, e.k.length / 20) });
      else if (word.test(e.d.toLowerCase())) scored.push({ e, score: 20 - Math.min(10, e.d.length / 40) });
    }
  }
  const seen = new Set();
  return scored
    .sort((a, b) => b.score - a.score)
    .filter(({ e }) => !seen.has(e.id) && seen.add(e.id))
    .slice(0, limit)
    .map(({ e }) => e);
}

/**
 * "The Greek word here is agape", "in the Hebrew, chesed", "the word used is
 * 'logos' in the Greek" -> { lang: 'G' | 'H', word }. Null when nothing is asked.
 */
export function spokenWordStudy(text) {
  const t = String(text).toLowerCase().replace(/[“”"']/g, '');
  const lang = (s) => (/hebrew/.test(s) ? 'H' : 'G');
  const patterns = [
    /\b(greek|hebrew)\s+word\s+(?:here\s+|used\s+|for\s+(?:this|that|it)\s+|translated\s+\w+\s+)?(?:is|was|there is)\s+([a-z-]{3,20})/,
    /\bin\s+the\s+(greek|hebrew)\b,?\s+(?:the\s+word\s+)?(?:is\s+|it\s+is\s+|its\s+|it'?s\s+)?([a-z-]{3,20})/,
    /\bthe\s+word\s+(?:used\s+)?(?:here\s+)?(?:is\s+)?([a-z-]{3,20})\s+in\s+the\s+(greek|hebrew)\b/,
  ];
  const skip = new Set(['the', 'a', 'an', 'is', 'it', 'its', 'this', 'that', 'there', 'here', 'word', 'means', 'used', 'translated', 'actually', 'very', 'same']);
  for (const [i, re] of patterns.entries()) {
    const m = t.match(re);
    if (!m) continue;
    const word = i === 2 ? m[1] : m[2];
    const which = i === 2 ? m[2] : m[1];
    if (!skip.has(word)) return { lang: lang(which), word };
  }
  return null;
}
