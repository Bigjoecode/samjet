import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLyrics, songSlides, slideForKey, songToText, searchSongs, sectionLabel } from '../src/shared/songs.js';
import { buildSongIndex, recogniseSong, followSlide } from '../src/shared/song-follow.js';

// Made-up songs, so the tests carry no real lyrics.
const RIVER = `[Verse 1]
Morning breaks across the quiet river
Every hill is waking into gold
Lantern light along the winding water
Calling every wanderer back home

[Chorus]
Lift your voice and sing it louder
Mercy falls like summer rain
Every heart that hears it rises
Nothing ever stays the same

[Verse 2]
Strangers gather where the bridges cross over
Bread is broken, every table full

Chorus x2

Bridge:
Higher, higher, carry me higher
Over the mountains and over the sea`;

const song = (id, title, text, extra = {}) => ({ id, title, ...parseLyrics(text), ...extra });

test('section labels in their many spellings', () => {
  assert.equal(sectionLabel('V1'), 'Verse 1');
  assert.equal(sectionLabel('[Chorus]'), 'Chorus');
  assert.equal(sectionLabel('Verse 2:'), 'Verse 2');
  assert.equal(sectionLabel('BRIDGE'), 'Bridge');
  assert.equal(sectionLabel('Pre-Chorus'), 'Pre-Chorus');
  assert.equal(sectionLabel('Every heart that hears it rises'), null);
});

test('labelled lyrics with a repeat marker', () => {
  const { sections, order } = parseLyrics(RIVER);
  assert.deepEqual(sections.map((s) => s.label), ['Verse 1', 'Chorus', 'Verse 2', 'Bridge']);
  assert.deepEqual(order, [0, 1, 2, 1, 1, 3]);
  assert.equal(sections[1].lines.length, 4);
});

test('unlabelled stanzas: a repeated stanza becomes the chorus, chords are dropped', () => {
  const { sections, order } = parseLyrics(`G        D        Em
Stone by stone the [G]walls are rising
Hands together, [D/F#]side by side

Here we stand and here we stay
Light will lead us all the way

Seasons turn but we remember
Every promise kept in time

Here we stand and here we stay
Light will lead us all the way`);
  assert.deepEqual(sections.map((s) => s.label), ['Verse 1', 'Chorus', 'Verse 2']);
  assert.deepEqual(order, [0, 1, 2, 1]);
  assert.equal(sections[0].lines[0], 'Stone by stone the walls are rising');
});

test('ChordPro chorus blocks', () => {
  const { sections } = parseLyrics(`{title: Stone Song}
Stone by stone the walls are rising
{start_of_chorus}
Here we stand and here we stay
{end_of_chorus}`);
  assert.deepEqual(sections.map((s) => s.label), ['Verse 1', 'Chorus']);
});

test('slides follow the sung order and split long sections', () => {
  const s = song('r', 'River', RIVER);
  const slides = songSlides(s, { maxLines: 2 });
  assert.equal(slides[0].label, 'Verse 1');
  assert.deepEqual(slides.slice(0, 3).map((x) => x.part), ['1/2', '2/2', '1/2']);
  assert.equal(slides.length, 2 + 2 + 1 + 2 + 2 + 1);
  assert.equal(slides.at(-1).label, 'Bridge');
  assert.equal(slides.at(-1).total, slides.length);
});

test('keys jump to sections: numbers for verses, P chorus, O bridge', () => {
  const slides = songSlides(song('r', 'River', RIVER));
  assert.equal(slides[slideForKey(slides, '2')].label, 'Verse 2');
  assert.equal(slideForKey(slides, 'p'), 1);
  assert.equal(slideForKey(slides, 'p', 1), 3); // the next chorus
  assert.equal(slides[slideForKey(slides, 'o')].label, 'Bridge');
  assert.equal(slideForKey(slides, '7'), -1);
});

test('a song survives a trip to text and back', () => {
  const s = song('r', 'River', RIVER);
  const again = parseLyrics(songToText(s));
  assert.deepEqual(again.sections, s.sections);
  assert.deepEqual(again.order, s.order);
});

test('searching by title, line and CCLI number', () => {
  const library = [song('r', 'River Song', RIVER, { ccli: '1234567' }), song('s', 'Stone Song', 'Stone by stone the walls are rising')];
  assert.equal(searchSongs(library, 'stone')[0].id, 's');
  assert.equal(searchSongs(library, 'mercy falls')[0].id, 'r');
  assert.equal(searchSongs(library, '1234567')[0].id, 'r');
  assert.deepEqual(searchSongs(library, 'mercy', { lyrics: false }), []);
});

test('recognises the song being sung and follows the singers', () => {
  const river = song('r', 'River', RIVER);
  const stone = song('s', 'Stone', `Stone by stone the walls are rising
Hands together side by side
Here we stand and here we stay`);
  const index = buildSongIndex([river, stone]);
  const heard = recogniseSong(index, 'lift your voice and sing it louder mercy falls like summer rain');
  assert.equal(heard[0].songId, 'r');
  assert.deepEqual(recogniseSong(index, 'good morning church please be seated'), []);

  const slides = songSlides(river);
  assert.equal(followSlide(slides, 'strangers gather where the bridges cross over bread is broken', 0), 2);
  // The chorus comes round again: move to the next chorus, not back to the first.
  assert.equal(followSlide(slides, 'lift your voice and sing it louder mercy falls like summer rain', 2), 3);
  assert.equal(followSlide(slides, 'lift your voice and sing it louder mercy falls like summer rain', 3), -1);
  assert.equal(followSlide(slides, 'thank you church you may be seated', 3), -1);
});

test('songs in two languages: each slide carries the matching lines', async () => {
  const { songSlides } = await import('../src/shared/songs.js');
  const s = { id: 'b', title: 'Both', ...parseLyrics('[Verse 1]\nLine one\nLine two\nLine three\nLine four\n\n[Chorus]\nSing out\nSing loud'),
    second: { lang: 'Yoruba', text: '[Chorus]\nKọrin sókè\nKọrin gaan\n\n[Verse 1]\nÌlà kìíní\nÌlà kejì\nÌlà kẹta\nÌlà kẹrin' } };
  const slides = songSlides(s, { maxLines: 4 });
  // Four English lines no longer fit with the second language: two per slide.
  assert.deepEqual(slides.map((x) => [x.lines.length, x.lines2?.length]), [[2, 2], [2, 2], [2, 2]]);
  assert.deepEqual(slides[0].lines2, ['Ìlà kìíní', 'Ìlà kejì']);
  assert.deepEqual(slides[2].lines2, ['Kọrin sókè', 'Kọrin gaan']); // matched by name, not position
  assert.equal(songSlides({ ...s, showSecond: false })[0].lines2, null);
});

import { lineWithChords, transposeChord, songKey, withInlineChords } from '../src/shared/songs.js';

test('chords are kept with the words, inline or written above', () => {
  assert.deepEqual(lineWithChords('[G]Amazing [D/F#]grace'), { text: 'Amazing grace', chords: [[0, 'G'], [8, 'D/F#']] });
  assert.deepEqual(lineWithChords('  That saved   a wretch', '  D         G'), { text: 'That saved a wretch', chords: [[0, 'D'], [11, 'G']] });
  const { sections } = parseLyrics('[Verse 1]\nG        C\nAmazing grace\nNo chords here\n\n[Chorus]\nJust words');
  assert.deepEqual(sections[0].chords, [[[0, 'G'], [9, 'C']], []]);
  assert.equal(sections[1].chords, undefined);
  assert.equal(withInlineChords('Amazing grace', [[0, 'G'], [8, 'C']]), '[G]Amazing [C]grace');
});

test('editing a song keeps its chords', () => {
  const song = { title: 'T', ...parseLyrics('{key: G}\n[Verse 1]\n[G]Amazing [C]grace how [G]sweet\n\n{soc}\n[D]Chorus [G]line\n{eoc}') };
  const again = parseLyrics(songToText(song));
  assert.deepEqual(again.sections, song.sections);
});

test('transposing chords for the band', () => {
  assert.equal(transposeChord('D/F#', 2), 'E/G#');
  assert.equal(transposeChord('Bbm7', -1, true), 'Am7');
  assert.equal(transposeChord('Cadd9', 5, true), 'Fadd9');
  assert.equal(transposeChord('G', 12), 'G');
  const song = { id: 's', title: 'T', ...parseLyrics('[Verse 1]\n[G]Amazing [D]grace'), transpose: 3 };
  assert.equal(songKey(song), 'G');
  assert.equal(songKey(song, 3), 'Bb');
  const [slide] = songSlides(song);
  assert.equal(slide.key, 'Bb');
  assert.deepEqual(slide.chords, [[[0, 'Bb'], [8, 'F']]]);
  assert.equal(songSlides({ ...song, transpose: 0 })[0].chords[0][1][1], 'D');
  assert.equal(songKey({ sections: [{ lines: ['x'] }] }), null);
});
