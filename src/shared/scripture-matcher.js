// Finds scripture that is quoted or paraphrased without a reference, e.g.
// "the Lord is my shepherd, I shall not want" -> Psalms 23:1.
//
// It works offline. Every verse is broken into word pairs ("lord shepherd",
// "shepherd shall"...), with old and new English folded together ("thee" = "you",
// "strengtheneth" = "strengthens"). Speech is broken the same way, and verses that
// share many rare pairs with what was said score highest.
//
//   const index = buildIndex(bible);
//   matchScripture(index, 'I can do all things through Christ who strengthens me')
//   -> [{ bookIndex: 49, chapter: 4, verseStart: 13, verseEnd: 13, confidence: 82, kind: 'quote' }]

// Old English forms and their modern equivalents, applied before stemming.
const FOLD = {
  thee: 'you', thou: 'you', ye: 'you', thy: 'your', thine: 'your', yourselves: 'yourself',
  hath: 'has', hast: 'has', doth: 'does', dost: 'does', art: 'are', wast: 'was', wert: 'were',
  shalt: 'shall', wilt: 'will', canst: 'can', couldest: 'could', wouldest: 'would', shouldest: 'should',
  mayest: 'may', didst: 'did', hadst: 'had', unto: 'to', saith: 'says', spake: 'spoke',
  whosoever: 'whoever', whatsoever: 'whatever', wherefore: 'therefore', thereof: 'of it',
  which: 'who', that: 'who', whom: 'who', o: '', oh: '', yea: '', lo: '', behold: '', verily: 'truly',
  gonna: 'going to', wanna: 'want to', gotta: 'got to',
};
// Words too common to tell verses apart. They still keep their place in a pair
// window, so "the Lord is my shepherd" pairs "lord" with "shepherd".
const STOP = new Set(
  'a an the and or but of to in on at by for with from as is are was were be been being it its this these those you your he him his she her they them their we us our i me my mine who what when where how not no so do does did has have had will shall would should could can may might must also all any some there here then than up out into upon over unto said say says one'.split(' ')
);
// Keep a few important short words that the stop list would otherwise drop.
const KEEP = new Set(['god', 'lord', 'christ', 'jesus', 'love', 'faith', 'grace', 'sin', 'life', 'death', 'not']);

export function stem(word) {
  let w = word;
  for (const suf of ['eth', 'est', 'ing', 'ed', 'es', 's']) {
    if (w.endsWith(suf) && w.length - suf.length >= 3) {
      w = w.slice(0, -suf.length);
      break;
    }
  }
  if (w.length > 3 && w.endsWith('e')) w = w.slice(0, -1);
  return w;
}

// Each distinct word is worked out once; the Bible repeats a small vocabulary.
const wordCache = new Map();
function wordTokens(raw) {
  let out = wordCache.get(raw);
  if (out) return out;
  out = [];
  for (const w of (Object.hasOwn(FOLD, raw) ? FOLD[raw] : raw).split(' ')) {
    if (w && (!STOP.has(w) || KEEP.has(w))) out.push(stem(w));
  }
  if (wordCache.size < 100000) wordCache.set(raw, out);
  return out;
}

/** Turns text into the stemmed content words used for matching. */
export function tokens(text) {
  const out = [];
  for (const raw of String(text).toLowerCase().replace(/[’']/g, '').split(/[^a-z]+/)) {
    if (raw) for (const w of wordTokens(raw)) out.push(w);
  }
  return out;
}

// Each word is paired with the next two, so a skipped or swapped word
// ("who strengthens me" vs "which strengtheneth me") still leaves pairs that match.
// Words become numbers and a pair is one small number, which keeps the index fast
// to build. A translation uses about 5,000-10,000 distinct words; any past 16,384
// are left out of matching.
const MAX_VOCAB = 16384;
function pairs(words, vocab, grow) {
  const ids = [];
  for (const w of words) {
    let id = vocab.get(w);
    if (id === undefined) {
      if (!grow || vocab.size >= MAX_VOCAB) { ids.push(-1); continue; }
      vocab.set(w, (id = vocab.size));
    }
    ids.push(id);
  }
  const set = new Set();
  for (let i = 0; i < ids.length; i++) {
    if (ids[i] < 0) continue;
    for (let j = i + 1; j <= i + 2 && j < ids.length; j++) if (ids[j] >= 0) set.add(ids[i] * MAX_VOCAB + ids[j]);
  }
  return set;
}

const MAX_DF = 250; // pairs found in more verses than this say little about which verse it is

/** Builds the search index for one translation. Takes a few hundred milliseconds. */
export function buildIndex(bible) {
  const refs = []; // verse id -> [bookIndex, chapter, verse]
  const verseKeys = [];
  const vocab = new Map();
  const df = new Map();
  bible.books.forEach((chapters, b) =>
    chapters.forEach((verses, c) =>
      verses.forEach((text, v) => {
        const keys = [...pairs(tokens(text), vocab, true)];
        refs.push([b, c + 1, v + 1]);
        verseKeys.push(keys);
        for (const k of keys) df.set(k, (df.get(k) || 0) + 1);
      })
    )
  );
  const n = refs.length;
  const postings = new Map();
  const idf = new Map();
  const weight = new Float32Array(n);
  verseKeys.forEach((keys, id) => {
    for (const k of keys) {
      const d = df.get(k);
      if (d > MAX_DF) continue;
      let w = idf.get(k);
      if (w === undefined) idf.set(k, (w = Math.log(n / d)));
      weight[id] += w;
      let list = postings.get(k);
      if (!list) postings.set(k, (list = []));
      list.push(id);
    }
  });
  return { id: bible.id, refs, vocab, postings, idf, weight };
}

/**
 * Verses that the text quotes or paraphrases, best first. Confidence runs from
 * 35 to 89, below the 90+ given to spoken references like "John 3:16", so Auto mode
 * leaves these for the operator unless its threshold is lowered.
 */
export function matchScripture(index, text, { limit = 3, minConfidence = 35, focus = null } = {}) {
  // focus: the chapter the preacher just named ("Luke chapter four"), with anyVerse
  // when he named it without a verse moments ago. Its verses need fewer matching
  // words and score higher, so the verse is found as soon as he reads it.
  const query = pairs(tokens(text), index.vocab, false);
  if (query.size < (focus ? 1 : 2)) return [];
  const score = new Map();
  const hits = new Map();
  // Rare word pairs are what make a quote: "shepherd ... want" is in one verse,
  // "word ... God" in seventy. Common phrases preachers say all the time ("the
  // word of God", "see his glory") match many verses through common pairs only.
  const n = index.refs.length;
  const RARE = Math.log(n / 6.5); // a pair in 6 verses or fewer
  const VERY_RARE = Math.log(n / 2.5); // in 2 verses or fewer
  const rare = new Map();
  const veryRare = new Map();
  const onlyPair = new Map(); // verse -> a pair it matched (the only one, when it matched one)
  const inChapter = new Map(); // pair -> how many verses of the focus chapter have it
  for (const k of query) {
    const list = index.postings.get(k);
    if (!list) continue;
    const w = index.idf.get(k);
    for (const id of list) {
      score.set(id, (score.get(id) || 0) + w);
      hits.set(id, (hits.get(id) || 0) + 1);
      onlyPair.set(id, k);
      if (focus && index.refs[id][0] === focus.bookIndex && index.refs[id][1] === focus.chapter) inChapter.set(k, (inChapter.get(k) || 0) + 1);
      if (w >= RARE) rare.set(id, (rare.get(id) || 0) + 1);
      if (w >= VERY_RARE) veryRare.set(id, (veryRare.get(id) || 0) + 1);
    }
  }
  const out = [];
  for (const [id, s] of score) {
    const m = hits.get(id);
    const [fb, fc] = index.refs[id];
    const inFocus = !!focus && focus.bookIndex === fb && focus.chapter === fc;
    // In the chapter just named, one matching pair is enough: any pair right after a
    // chapter named on its own ("Luke chapter four … the spirit of the Lord"), and later,
    // or after a verse was named, only a very rare one ("proud look", not "sat down").
    if (m < (inFocus ? 1 : 2)) continue;
    // A single pair must also point to one verse of the chapter ("Christ Jesus" is in
    // Galatians 3:26 and 3:28), and later on it must be very rare ("even … right" is not).
    if (inFocus && m < 2 && (inChapter.get(onlyPair.get(id)) > 1 || (!focus.anyVerse && !(veryRare.get(id) || 0)))) continue;
    // At least two rare pairs, or one very rare pair with more words around it.
    const r = rare.get(id) || 0;
    if (!inFocus && r < 2 && !((veryRare.get(id) || 0) >= 1 && m >= 3)) continue;
    // How much of the verse was said, and how much evidence there is overall.
    const coverage = Math.min(1, s / index.weight[id]);
    const evidence = Math.min(1, m / 8);
    const strength = 0.55 * coverage + 0.45 * evidence;
    if (!inFocus && m < 3 && coverage < 0.6) continue;
    const confidence = Math.min(95, Math.round(35 + 54 * strength) + (inFocus ? 30 : 0));
    if (confidence < minConfidence) continue;
    const [bookIndex, chapter, verse] = index.refs[id];
    out.push({ bookIndex, chapter, verseStart: verse, verseEnd: verse, confidence, kind: 'quote', score: s, focus: inFocus });
  }
  out.sort((a, b) => b.confidence - a.confidence || b.score - a.score);
  return out.slice(0, limit);
}
