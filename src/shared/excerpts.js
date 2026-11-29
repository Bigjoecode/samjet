// Picks lines from the sermon that would work on screen as a quote slide, e.g.
// "Your past does not disqualify your future." It works offline with simple rules:
// short, complete sentences that say something strong, not filler or instructions.

const FILLER = /\b(?:um+|uh+|you know|i mean|kind of|sort of|like i said|amen\?|can i get|turn to your neighbou?r|say amen|praise the lord|hallelujah|good morning|be seated|open your bibles?|turn with me|let us pray|let's pray|bow your heads?|thank you|clap|somebody shout|are you with me)\b/i;
const STRONG = /\b(?:god|jesus|christ|lord|spirit|grace|faith|love|hope|mercy|truth|cross|heaven|kingdom|purpose|future|past|fear|peace|power|never|always|every|nothing|everything|cannot|will not|won't|must|until|because)\b/gi;
const CONTRAST = /\b(?:but|not .{3,30} but|instead|rather|yet)\b/i;

/** Splits transcript text into sentences. */
export function sentences(text) {
  return String(text)
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+(?=[A-Z"“])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function scoreLine(line) {
  const words = line.split(/\s+/).length;
  if (words < 5 || words > 26) return 0;
  if (FILLER.test(line)) return 0;
  if (/\d+\s*:\s*\d+|\bchapter\b|\bverse\b/i.test(line)) return 0; // references belong on scripture slides
  if (/\?$/.test(line) && words < 8) return 0;
  let score = 1;
  score += Math.min(3, (line.match(STRONG) || []).length);
  if (CONTRAST.test(line)) score += 1.5;
  if (/\b(?:you|your)\b/i.test(line)) score += 1; // speaks to the listener
  if (/[.!]$/.test(line)) score += 0.5;
  if (words >= 7 && words <= 18) score += 1; // fits a slide comfortably
  return score;
}

/** The strongest lines from a list of transcript lines, best first, without repeats. */
export function suggestExcerpts(lines, { limit = 5, exclude = [] } = {}) {
  const seen = new Set(exclude.map((e) => e.toLowerCase()));
  return lines
    .flatMap(sentences)
    .map((text) => ({ text: text.replace(/^(?:and|so|now|but)\s+/i, (m) => '').replace(/^\w/, (c) => c.toUpperCase()), score: scoreLine(text) }))
    .filter((c) => c.score >= 3 && !seen.has(c.text.toLowerCase()) && seen.add(c.text.toLowerCase()))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((c) => c.text);
}
