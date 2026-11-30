// Spoken instructions the operator would otherwise do by hand:
//   "next verse", "let's go back a verse"        -> { type: 'step', delta: ±1 }
//   "read that in the Basic English", "in BBE"   -> { type: 'translation', id: 'BBE' }
//   "let us sing hymn number 123", "hymn 45"     -> { type: 'hymn', number: '123' }
// Only phrases that are clearly instructions count, so a sermon sentence such as
// "the next verse tells us" still moves on (that is what it means), but "verse"
// on its own does not.

const STEP_NEXT = /\b(?:next verse|(?:go|move|read) (?:on )?to the next verse|(?:and )?the verse after that)\b/i;
const STEP_PREV = /\b(?:previous verse|(?:go|going) back (?:a|one) verse|the verse before(?: that)?)\b/i;

// Names people say for each bundled translation, and for common ones that are not bundled.
export const TRANSLATION_NAMES = {
  KJV: ['kjv', 'king james', 'king james version', 'authorized version', 'authorised version'],
  YOR: ['yoruba', 'yoruba bible', 'bibeli mimo'],
  IBO: ['igbo', 'igbo bible', 'baibulu nso'],
  HAU: ['hausa', 'hausa bible', 'littafi mai tsarki'],
  BSB: ['bsb', 'berean', 'berean standard', 'berean study bible'],
  ASV: ['asv', 'american standard', 'american standard version'],
  BBE: ['bbe', 'basic english', 'bible in basic english'],
  YLT: ['ylt', "young's literal", 'youngs literal', 'young literal'],
  Darby: ['darby'],
  Webster: ['webster', "webster's", 'websters'],
  NKJV: ['nkjv', 'new king james'],
  NIV: ['niv', 'new international version'],
  ESV: ['esv', 'english standard version'],
  NLT: ['nlt', 'new living translation', 'new living'],
  AMP: ['amp', 'amplified', 'amplified bible', 'amplified version'],
  MSG: ['message', 'the message bible'],
  NASB: ['nasb', 'new american standard'],
  GNT: ['good news', 'good news bible', 'gnt'],
};

// Names that are everyday words too: only with "version" or "translation" after them.
const AMBIGUOUS = new Set(['MSG', 'GNT', 'Webster', 'Darby', 'KJV']);

const spelled = (s) => s.replace(/\b([a-z])\s(?=[a-z]\b)/gi, '$1'); // "n l t" -> "nlt"

export function findTranslation(phrase) {
  const p = spelled(phrase.toLowerCase().replace(/[.,!?]/g, ' ').replace(/\s+/g, ' ').trim());
  // Longest names first, so "new king james" wins over "king james".
  const names = Object.entries(TRANSLATION_NAMES)
    .flatMap(([id, list]) => list.map((n) => [id, n]))
    .sort((a, b) => b[1].length - a[1].length);
  for (const [id, name] of names) {
    if (new RegExp(`^(?:the )?${name.replace(/'/g, "'?")}(?: version| translation| bible)?\\b`).test(p)) return id;
  }
  return null;
}

export function voiceCommands(text) {
  const out = [];
  const hymn = text.match(/\bhymn\s+(?:number\s+|no\.?\s*|#\s*)?(\d{1,4})\b/i) || text.match(/\b(?:song|chorus)\s+(?:number|no\.?|#)\s*(\d{1,4})\b/i);
  if (hymn) out.push({ type: 'hymn', number: String(+hymn[1]) });
  if (STEP_NEXT.test(text)) out.push({ type: 'step', delta: 1 });
  else if (STEP_PREV.test(text)) out.push({ type: 'step', delta: -1 });

  // "read that in the NLT", "let's read it from the amplified", "in the message bible it says"
  const re = /\b(?:read|reading|see|look at|says?|put|show)\b[^.?!]{0,25}?\b(?:in|from)\s+(?:the\s+)?([a-z' ]{2,30}?)(?=\s*(?:version|translation|bible)?\s*(?:[.,!?]|$|\s(?:it|which|where|and|says?|reads?|puts?)\b))/gi;
  const alt = /\b(?:in|from|with)\s+the\s+([a-z' ]{2,30}?)\s+(?:version|translation)\b/gi;
  const says = /\b(?:in|from)\s+the\s+([a-z' ]{2,30}?)\s+(?:it\s+)?(?:says|reads|puts it)\b/gi;
  for (const rx of [re, alt, says]) {
    for (const m of text.matchAll(rx)) {
      const id = findTranslation(m[1]);
      if (id && !out.some((c) => c.type === 'translation')) out.push({ type: 'translation', id });
    }
  }
  // Right after the reference: "1 Corinthians 10:13 amplified", "John 3:16 in the NKJV."
  // ("John 3:16 the message is clear" is not a request: those names need "version" there.)
  if (!out.some((c) => c.type === 'translation')) {
    const after = text.match(/\d\s*,?\s+(?:in\s+|from\s+)?(?:the\s+)?([a-z][a-z' ]{1,30}?)\s*(version|translation|bible)?\s*(?:[.,!?]|$)/i);
    const id = after && findTranslation(after[1]);
    if (id && (after[2] || !AMBIGUOUS.has(id))) out.push({ type: 'translation', id });
  }
  // A translation named on its own, as a request to the media team: "Amplified version.",
  // "Can you help us with New Living Translation?"
  if (!out.some((c) => c.type === 'translation')) {
    const alone = text.trim().match(/^(?:okay,?\s*)?(?:(?:can|could) you (?:help us |give us |show us |put )?(?:with |in |up )?)?(?:the\s+)?([a-z' ]{2,30}?)\s*(?:version|translation|bible)?\s*[.?!]*$/i);
    const id = alone && findTranslation(alone[1]);
    if (id && (alone[1].trim().split(/\s+/).length > 1 || /version|translation|bible/i.test(text))) out.push({ type: 'translation', id });
  }
  return out;
}
