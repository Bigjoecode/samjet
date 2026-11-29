// Songs: turning lyrics into sections and slides.
//
// A song is { id, title, author, ccli, copyright, sections: [{ label, lines, chords? }], order, draft, transpose? }.
// `chords`, when a song has them, holds for each line a list of [position, chord]:
// where in the line the chord is played. Musicians see them on the stage display.
// `order` lists section numbers in the order they are sung (a chorus can appear
// several times). Each section becomes one or more slides of a few lines.

const LABELS = [
  [/^(?:v(?:erse)?|stanza)\s*\.?\s*(\d+)$/i, (m) => `Verse ${m[1]}`],
  [/^(?:v(?:erse)?|stanza)$/i, () => 'Verse'],
  [/^(?:c(?:horus)?|refrain|chorus\s*(\d+))$/i, (m) => (m[1] ? `Chorus ${m[1]}` : 'Chorus')],
  [/^chorus\s*(\d+)$/i, (m) => `Chorus ${m[1]}`],
  [/^(?:pre[-\s]?chorus|pc|pre)$/i, () => 'Pre-Chorus'],
  [/^(?:b(?:ridge)?)\s*(\d*)$/i, (m) => (m[1] ? `Bridge ${m[1]}` : 'Bridge')],
  [/^(?:tag)$/i, () => 'Tag'],
  [/^(?:intro)$/i, () => 'Intro'],
  [/^(?:outro|ending|end)$/i, () => 'Ending'],
];

/** "V1", "[Chorus]", "Verse 2:", "BRIDGE" -> canonical label, or null. */
export function sectionLabel(line) {
  const t = line.trim().replace(/^[[({]|[\])}]$/g, '').replace(/:$/, '').trim();
  if (!t || t.length > 20) return null;
  for (const [re, fn] of LABELS) {
    const m = t.match(re);
    if (m) return fn(m);
  }
  return null;
}

// "Chorus x2", "(Repeat Chorus)", "Chorus (2x)" -> { label, times }. A bare
// "[Chorus]" is a heading, not a repeat; one with no lyrics under it is handled
// as a repeat when the section is flushed.
function repeatLine(line) {
  const m = line.trim().match(/^[[(]?\s*(repeat\s+)?(chorus|refrain|bridge|pre[-\s]?chorus|tag)\s*(?:[x×]\s*(\d)|\(?(\d)\s*[x×]\)?)?\s*[\])]?$/i);
  if (!m || (!m[1] && !m[3] && !m[4])) return null;
  return { label: sectionLabel(m[2]), times: +(m[3] || m[4] || 1) };
}

const CHORD_SRC = '[A-G](?:#|b)?(?:m|maj|min|dim|aug|sus|add)?\\d*(?:\\/[A-G](?:#|b)?)?';
const CHORD = new RegExp(`^${CHORD_SRC}$`);
const isChordLine = (line) => {
  const parts = line.trim().split(/\s+/);
  return parts.length > 0 && parts[0] !== '' && parts.every((p) => CHORD.test(p) || p === '|' || p === '-');
};

const clean = (line) =>
  line
    .replace(/\[[A-G](?:#|b)?(?:m|maj|min|dim|aug|sus|add)?\d*(?:\/[A-G](?:#|b)?)?\]/g, '') // inline chords like [G] or [D/F#]
    .replace(/\s+/g, ' ')
    .trim();

/**
 * A lyric line with its chords: inline ChordPro chords ("[G]Amazing [D]grace") and/or
 * a line of chords written above it. Returns the clean words and [position, chord] pairs.
 */
export function lineWithChords(raw, chordLine = '') {
  const found = [];
  let text = '';
  let last = 0;
  const re = new RegExp(`\\[(${CHORD_SRC})\\]`, 'g');
  for (let m; (m = re.exec(raw)); last = re.lastIndex) {
    text += raw.slice(last, m.index);
    found.push([text.length, m[1]]);
  }
  text += raw.slice(last);
  for (let r = /\S+/g, m; (m = r.exec(chordLine));) if (CHORD.test(m[0])) found.push([m.index, m[0]]);
  // Collapse spaces the way clean() does, moving the chords with the words.
  const map = [];
  let out = '';
  for (let i = 0; i < text.length; i++) {
    map[i] = out.length;
    if (/\s/.test(text[i])) { if (out && !out.endsWith(' ')) out += ' '; } else out += text[i];
  }
  out = out.replace(/ $/, '');
  const chords = found
    .map(([at, c]) => {
      // A chord written above a space belongs to the next word.
      while (at < text.length && /\s/.test(text[at]) && /\S/.test(text.slice(at))) at++;
      return [Math.min(at < text.length ? map[at] : out.length, out.length), c];
    })
    .sort((a, b) => a[0] - b[0]);
  return { text: out, chords };
}

const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const NOTE = { C: 0, 'B#': 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, Fb: 4, F: 5, 'E#': 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11, Cb: 11 };
const FLAT_KEYS = new Set([1, 3, 5, 6, 8, 10]); // Db Eb F Gb Ab Bb

/** A chord moved up or down by `steps` semitones ("D/F#" up 2 -> "E/G#"). */
export function transposeChord(chord, steps, flats = false) {
  const n = ((steps % 12) + 12) % 12;
  if (!n) return chord;
  return chord.replace(/[A-G](?:#|b)?/g, (note) => (note in NOTE ? (flats ? FLATS : SHARPS)[(NOTE[note] + n) % 12] : note));
}

/** The key a song starts in (its first chord), moved by `steps`; null when it has no chords. */
export function songKey(song, steps = 0) {
  for (const s of song.sections || []) for (const line of s.chords || []) for (const [, c] of line || []) {
    const i = (NOTE[c.match(/^[A-G](?:#|b)?/)[0]] + (((steps % 12) + 12) % 12)) % 12;
    const minor = /^[A-G](?:#|b)?m(?!aj)/.test(c);
    // Minor keys spell like their relative major (Dm like F, with flats).
    return (FLAT_KEYS.has(minor ? (i + 3) % 12 : i) ? FLATS : SHARPS)[i] + (minor ? 'm' : '');
  }
  return null;
}
/** Whether chords in this key are spelt with flats (Bb, Eb) rather than sharps. */
const usesFlats = (key) => !!key && /b/.test(key.slice(1, 2)) || ['F', 'Dm', 'Gm', 'Cm', 'Fm'].includes(key);

const stanzaKey = (lines) => lines.join(' ').toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();

/**
 * Pasted or imported lyrics -> { sections, order }. Understands labels ("Verse 1",
 * "[Chorus]", "C:"), blank lines between unlabelled stanzas, repeat markers
 * ("Chorus x2"), and drops chord lines. A stanza sung again word for word is
 * treated as the same section, so a repeated chorus is stored once.
 */
export function parseLyrics(text) {
  const sections = [];
  const order = [];
  const byKey = new Map();
  let current = null;
  let verseCount = 0;
  let chordLine = ''; // a line of chords, waiting for the words under it

  const flush = () => {
    if (current && !current.lines.length && current.label) {
      // A heading with nothing under it ("Chorus" again) means sing that section again.
      const i = sections.findIndex((s) => s.label === current.label);
      if (i >= 0) order.push(i);
    }
    if (!current || !current.lines.length) { current = null; return; }
    const key = stanzaKey(current.lines);
    if (byKey.has(key)) {
      const i = byKey.get(key);
      // An unlabelled stanza that repeats an earlier one is a chorus.
      if (/^Verse \d+$/.test(sections[i].label) && !current.labelled) {
        if (!sections.some((s) => s.label === 'Chorus')) sections[i].label = 'Chorus';
      }
      order.push(i);
    } else {
      let label = current.label;
      if (!label) label = `Verse ${++verseCount}`;
      else if (label === 'Verse') label = `Verse ${++verseCount}`;
      else if (/^Verse (\d+)$/.test(label)) verseCount = Math.max(verseCount, +label.split(' ')[1]);
      byKey.set(key, sections.length);
      order.push(sections.length);
      const section = { label, lines: current.lines, auto: !current.labelled };
      if (current.chords?.some((c) => c.length)) section.chords = current.chords;
      sections.push(section);
    }
    current = null;
  };

  for (const raw of String(text).replace(/\r/g, '').split('\n')) {
    if (/^\s*\{(?:title|t|artist|subtitle|st|key|tempo|time|capo|comment|c|ccli)\s*:.*\}\s*$/i.test(raw)) continue; // ChordPro meta
    if (/^\s*\{(?:start_of_chorus|soc)\}\s*$/i.test(raw)) { flush(); current = { label: 'Chorus', labelled: true, lines: [], chords: [] }; continue; }
    if (/^\s*\{(?:end_of_chorus|eoc|start_of_verse|sov|end_of_verse|eov)\}\s*$/i.test(raw)) { flush(); continue; }
    const line = clean(raw);
    if (!line) { chordLine = ''; flush(); continue; }
    if (isChordLine(raw)) { chordLine = raw; continue; }
    const above = chordLine;
    chordLine = '';
    const rep = repeatLine(line);
    if (rep) {
      flush();
      const i = sections.findIndex((s) => s.label === rep.label || s.label.startsWith(rep.label));
      if (i >= 0) for (let n = 0; n < rep.times; n++) order.push(i);
      continue;
    }
    const label = sectionLabel(line);
    if (label) { flush(); current = { label, labelled: true, lines: [], chords: [] }; continue; }
    // "Verse 1: Amazing grace..." on one line
    const inline = line.match(/^([A-Za-z-]+\s*\d*)\s*[:.]\s+(.+)$/);
    if (inline && sectionLabel(inline[1])) { flush(); current = { label: sectionLabel(inline[1]), labelled: true, lines: [inline[2]], chords: [[]] }; continue; }
    if (!current) current = { label: null, labelled: false, lines: [], chords: [] };
    const words = lineWithChords(raw, above);
    current.lines.push(line);
    current.chords.push(words.text === line ? words.chords : []);
  }
  flush();
  // Number unlabelled verses again, in case one of them turned out to be the chorus.
  let n = 0;
  for (const s of sections) {
    if (s.auto && /^Verse \d+$/.test(s.label)) s.label = `Verse ${++n}`;
    else if (/^Verse (\d+)$/.test(s.label)) n = +s.label.split(' ')[1];
    delete s.auto;
  }
  return { sections, order };
}

/** "Amazing grace" + [[0, 'G'], [8, 'D']] -> "[G]Amazing [D]grace" (ChordPro). */
export function withInlineChords(line, chords) {
  if (!chords?.length) return line;
  let out = '';
  let last = 0;
  for (const [at, c] of chords) { out += `${line.slice(last, at)}[${c}]`; last = at; }
  return out + line.slice(last);
}

/** A song back to editable text, the same format parseLyrics reads. */
export function songToText(song) {
  const used = new Set();
  const blocks = [];
  for (const i of song.order?.length ? song.order : song.sections.map((_, n) => n)) {
    const s = song.sections[i];
    if (!s) continue;
    if (used.has(i)) { blocks.push(`(${s.label})`); continue; }
    used.add(i);
    blocks.push(`[${s.label}]\n${s.lines.map((l, n) => withInlineChords(l, s.chords?.[n])).join('\n')}`);
  }
  return blocks.join('\n\n');
}

/** Splits lines into chunks of at most `max`, as evenly as possible (5 lines -> 3 + 2). */
function chunk(lines, max) {
  if (lines.length <= max) return [lines];
  const parts = Math.ceil(lines.length / max);
  const size = Math.ceil(lines.length / parts);
  const out = [];
  for (let i = 0; i < lines.length; i += size) out.push(lines.slice(i, i + size));
  return out;
}

/**
 * The second-language lines for each part of a song, matched by part name
 * ("Verse 1", "Chorus"), or by position when the names don't match.
 */
export function secondSections(song) {
  if (!song.second?.text) return null;
  const { sections } = parseLyrics(song.second.text);
  if (!sections.length) return null;
  return song.sections.map((s, i) => (sections.find((x) => x.label === s.label) || sections[i] || null)?.lines || null);
}

/** Every slide of a song in sung order. */
export function songSlides(song, { maxLines = 4 } = {}) {
  const second = song.showSecond === false ? null : secondSections(song);
  // Chords for the musicians, in the key the band plays it.
  const steps = +song.transpose || 0;
  const key = songKey(song, steps);
  const flats = usesFlats(key);
  const slides = [];
  const order = song.order?.length ? song.order : song.sections.map((_, i) => i);
  order.forEach((sectionIndex, orderPos) => {
    const section = song.sections[sectionIndex];
    if (!section) return;
    // With two languages each slide holds fewer lines, so both fit.
    const max = second?.[sectionIndex] ? Math.max(1, Math.ceil(maxLines / 2)) : maxLines;
    const parts = chunk(section.lines, max);
    let lineAt = 0;
    const parts2 = second?.[sectionIndex] ? chunk(second[sectionIndex], Math.ceil(second[sectionIndex].length / parts.length)) : [];
    parts.forEach((lines, part) => {
      const chords = section.chords?.slice(lineAt, lineAt + lines.length).map((l) => (l || []).map(([at, c]) => [at, transposeChord(c, steps, flats)]));
      lineAt += lines.length;
      slides.push({
        kind: 'lyrics',
        songId: song.id,
        title: song.title,
        label: section.label,
        part: parts.length > 1 ? `${part + 1}/${parts.length}` : '',
        lines,
        lines2: parts2[part] || null,
        chords: chords?.some((l) => l.length) ? chords : null,
        key,
        sectionIndex,
        orderPos,
        index: slides.length,
        reference: `${song.title} · ${section.label}${parts.length > 1 ? ` ${part + 1}` : ''}`,
      });
    });
  });
  slides.forEach((s) => (s.total = slides.length));
  return slides;
}

/**
 * The first slide for a section key: '1'-'9' for verses, 'p' chorus, 'o' bridge.
 * After the current slide if that section comes again, otherwise the first one.
 */
export function slideForKey(slides, key, current = -1) {
  const want = /^[1-9]$/.test(key) ? `Verse ${key}` : key === 'p' ? 'Chorus' : key === 'o' ? 'Bridge' : null;
  if (!want) return -1;
  const starts = slides.filter((s) => (s.label === want || s.label.startsWith(`${want} `) || (want === 'Verse 1' && s.label === 'Verse')) && !/^2\//.test(s.part) && !/^[3-9]\//.test(s.part));
  if (!starts.length) return -1;
  return (starts.find((s) => s.index > current) || starts[0]).index;
}

export const newSongId = () => `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

/** Text used to search a song by title, author, CCLI number or any line. */
export function songSearchText(song) {
  return `${song.title}\n${song.author || ''}\n${song.ccli || ''}\n${song.number || ''}\n${song.sections.map((s) => s.lines.join('\n')).join('\n')}`.toLowerCase();
}

export function searchSongs(songs, query, { lyrics = true } = {}) {
  const q = query.trim().toLowerCase();
  if (!q) return songs;
  const words = q.split(/\s+/);
  const scored = [];
  for (const song of songs) {
    const title = song.title.toLowerCase();
    let score = 0;
    if (title === q) score = 100;
    else if (title.startsWith(q)) score = 80;
    else if (title.includes(q)) score = 60;
    else if (String(song.ccli || '') === q || String(song.number || '') === q) score = 90;
    else if (lyrics) {
      const text = songSearchText(song);
      if (text.includes(q)) score = 40;
      else if (words.every((w) => text.includes(w))) score = 20;
    }
    if (score) scored.push({ song, score });
  }
  return scored.sort((a, b) => b.score - a.score || a.song.title.localeCompare(b.song.title)).map((s) => s.song);
}
