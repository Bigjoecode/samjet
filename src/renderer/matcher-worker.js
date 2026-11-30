// Background worker for quoted-scripture matching. Building an index takes a
// second or two, so it happens here instead of freezing the operator screen.
import { buildIndex, matchScripture } from '../shared/scripture-matcher.js';

const indexes = new Map();

self.onmessage = ({ data }) => {
  if (data.type === 'index') {
    if (!indexes.has(data.bible.id)) indexes.set(data.bible.id, buildIndex(data.bible));
    self.postMessage({ type: 'ready', id: data.bible.id });
  } else if (data.type === 'match') {
    // Look in every requested translation; the same verse keeps its best score.
    const best = new Map();
    for (const id of data.translations) {
      const index = indexes.get(id);
      if (!index) continue;
      for (const m of matchScripture(index, data.text, { focus: data.focus || null })) {
        const key = `${m.bookIndex}:${m.chapter}:${m.verseStart}`;
        if (!best.has(key) || best.get(key).confidence < m.confidence) best.set(key, m);
      }
    }
    // The best match always counts; runners-up only when they are strong too,
    // so a phrase like "shall not want" doesn't add weak extra verses.
    const matches = [...best.values()]
      .sort((a, b) => b.confidence - a.confidence)
      // In the chapter just named everything scores high, so there a runner-up must be about as good as the best.
      .filter((m, i, all) => i === 0 || (m.confidence >= 60 && (!m.focus || m.confidence >= all[0].confidence - 2)))
      .slice(0, 3);
    self.postMessage({ type: 'matches', seq: data.seq, matches });
  }
};
