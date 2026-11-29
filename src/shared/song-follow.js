// Hearing songs: which library song is being sung, and which slide the singers
// are on. Uses the same word folding as scripture matching ("thee" = "you").
//
//   const index = buildSongIndex(songs);
//   recogniseSong(index, 'amazing grace how sweet the sound') -> [{ songId, confidence }]
//   followSlide(slides, 'I once was lost but now am found', current) -> slide index or -1

import { tokens } from './scripture-matcher.js';

function pairs(words) {
  const set = new Set();
  for (let i = 0; i < words.length; i++) {
    for (let j = i + 1; j <= i + 2 && j < words.length; j++) set.add(`${words[i]} ${words[j]}`);
  }
  return set;
}

export function buildSongIndex(songs) {
  const postings = new Map(); // pair -> Set of song ids
  for (const song of songs) {
    if (song.draft) continue;
    for (const s of song.sections) {
      // Pairs are taken across the whole section so they span line breaks.
      for (const k of pairs(tokens(s.lines.join(' ')))) {
        if (!postings.has(k)) postings.set(k, new Set());
        postings.get(k).add(song.id);
      }
    }
  }
  const n = Math.max(1, songs.length);
  const idf = new Map();
  for (const [k, ids] of postings) idf.set(k, Math.log(1 + n / ids.size));
  return { postings, idf };
}

/** Songs whose words match what was just sung, best first. */
export function recogniseSong(index, text, { min = 55 } = {}) {
  const query = [...pairs(tokens(text))];
  if (query.length < 3) return [];
  const score = new Map();
  const hits = new Map();
  for (const k of query) {
    const ids = index.postings.get(k);
    if (!ids) continue;
    for (const id of ids) {
      score.set(id, (score.get(id) || 0) + index.idf.get(k));
      hits.set(id, (hits.get(id) || 0) + 1);
    }
  }
  const out = [];
  for (const [songId, s] of score) {
    const m = hits.get(songId);
    if (m < 3) continue;
    const coverage = m / query.length; // how much of what was heard belongs to this song
    const confidence = Math.round(Math.min(99, 30 + 70 * coverage + Math.min(10, m)));
    if (confidence >= min) out.push({ songId, confidence, score: s });
  }
  return out.sort((a, b) => b.confidence - a.confidence || b.score - a.score);
}

/**
 * The slide the singers have reached, or -1 to stay put. Looks at the last few
 * words sung. When the same words appear on several slides (a repeated chorus),
 * it picks the next one after the current slide.
 */
export function followSlide(slides, text, current = -1) {
  const words = tokens(text).slice(-14);
  const query = pairs(words);
  if (query.size < 2) return -1;
  const scores = slides.map((s) => {
    const own = pairs(tokens(s.lines.join(' ')));
    let m = 0;
    for (const k of query) if (own.has(k)) m++;
    return m / query.size;
  });
  const best = Math.max(...scores);
  if (best < 0.45) return -1;
  // Among the best-matching slides, prefer the current one, then the nearest one ahead.
  const candidates = scores.map((v, i) => (v >= best - 0.05 ? i : -1)).filter((i) => i >= 0);
  if (candidates.includes(current)) return -1;
  const ahead = candidates.filter((i) => i > current).sort((a, b) => a - b);
  const pick = ahead[0] ?? candidates[0];
  // Only move when the new slide is clearly a better match than where we are.
  if (current >= 0 && scores[pick] < (scores[current] || 0) + 0.15) return -1;
  return pick;
}
