// Live words: what the preacher says, shared with members' phones and shown as
// subtitles, and optionally translated. Speech arrives as short final lines;
// for translation they are grouped into passages of a sentence or two, so each
// translation has enough context and there are fewer requests.

const words = (t) => (String(t).match(/\S+/g) || []).length;

/**
 * Groups final transcript lines into passages. add() returns a passage when one
 * is ready (a sentence end after `min` words, or `max` words); flush() returns
 * whatever is waiting (call it after a pause).
 */
export function createChunker({ min = 12, max = 40 } = {}) {
  let parts = [];
  const take = () => { const text = parts.join(' ').replace(/\s+/g, ' ').trim(); parts = []; return text || null; };
  return {
    add(line) {
      const t = String(line || '').trim();
      if (!t) return null;
      parts.push(t);
      const n = words(parts.join(' '));
      if (n >= max || (n >= min && /[.!?]["”’)]?$/.test(t))) return take();
      return null;
    },
    flush: take,
    get waiting() { return parts.length > 0; },
  };
}

/** Languages offered for live translation (the church can type another). */
export const LIVE_LANGUAGES = ['Yoruba', 'Igbo', 'Hausa', 'Nigerian Pidgin', 'French', 'Spanish', 'Portuguese', 'Arabic', 'Swahili', 'Twi', 'Efik'];

/** The newest entries the phones and subtitles keep. */
export function addWords(list, entry, keep = 60) {
  const i = list.findIndex((e) => e.id === entry.id);
  const next = i >= 0 ? list.map((e, n) => (n === i ? { ...e, ...entry } : e)) : [...list, entry];
  return next.slice(-keep);
}
