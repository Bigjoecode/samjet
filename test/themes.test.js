import test from 'node:test';
import assert from 'node:assert/strict';
import { BUILT_IN, findTheme, normalizeTheme, outputsFrom, slideForOutput } from '../src/shared/themes.js';

test('themes fill in missing or bad values', () => {
  const t = normalizeTheme({ id: 'x', textColor: 'red', textScale: 9, layout: 'sideways', background: { type: 'image', image: 'data:image/png;base64,xx' } });
  assert.equal(t.textColor, '#ffffff');
  assert.equal(t.textScale, 1.6);
  assert.equal(t.layout, 'full');
  assert.equal(t.background.type, 'image');
  assert.equal(t.background.color, '#0a1a3f');
});

test('finding themes: saved, built-in, or the default', () => {
  const saved = [{ id: 'mine', name: 'Mine', accentColor: '#ff0000' }];
  assert.equal(findTheme(saved, 'mine').accentColor, '#ff0000');
  assert.equal(findTheme(saved, 'green').background.color, '#00b140');
  assert.equal(findTheme(saved, 'gone').id, BUILT_IN[0].id);
});

test('older settings become one output', () => {
  assert.deepEqual(outputsFrom({ outputDisplayId: 7, theme: 'lower-third' }), [{ id: 'main', name: 'Projector', displayId: 7, themeId: 'lower-third', lyricsThemeId: '', shows: 'all', sound: true, chords: false, subtitles: 'off' }]);
  const outs = outputsFrom({ outputs: [{ id: 'main', name: 'Wall' }, { id: 'live stream!', shows: 'scripture' }] });
  assert.equal(outs[1].id, 'out2');
  assert.equal(outs[1].shows, 'scripture');
});

test('each output shows only what it is for', () => {
  const verse = { kind: 'verse', reference: 'John 3:16' };
  const lyrics = { kind: 'lyrics' };
  const page = { kind: 'page' };
  assert.equal(slideForOutput({ shows: 'all' }, lyrics), lyrics);
  assert.equal(slideForOutput({ shows: 'scripture' }, verse), verse);
  assert.equal(slideForOutput({ shows: 'scripture' }, { kind: 'text' }).kind, 'text'); // excerpts count as scripture/sermon
  assert.equal(slideForOutput({ shows: 'scripture' }, lyrics).kind, 'blank');
  assert.equal(slideForOutput({ shows: 'slides' }, page), page);
  assert.equal(slideForOutput({ shows: 'timer' }, verse).kind, 'blank');
  assert.equal(slideForOutput({ shows: 'lyrics' }, { kind: 'black' }).kind, 'black');
});

import { elementsFromLayout, themeElements, themeLayout, normalizeElement } from '../src/shared/themes.js';

test('simple themes become canvas elements', () => {
  const full = findTheme([], 'full');
  assert.deepEqual(themeElements(full).map((e) => e.type), ['scripture', 'reference']);
  const lower = findTheme([], 'lower-third');
  assert.deepEqual(themeElements(lower).map((e) => e.type), ['shape', 'shape', 'scripture', 'reference']);
  assert.equal(themeLayout(lower), 'lower-third');
  assert.equal(themeLayout(full), 'full');
  assert.ok(elementsFromLayout({ ...lower, layout: 'top' }).find((e) => e.type === 'scripture').y < 200);
});

test('canvas elements are cleaned up', () => {
  const e = normalizeElement({ type: 'nonsense', x: 'a', w: 99999, style: { weight: 650, size: 1000, color: 'blue', shadow: { on: false } } });
  assert.equal(e.type, 'text');
  assert.equal(e.x, 0);
  assert.equal(e.w, 3840);
  assert.equal(e.style.weight, 400);
  assert.equal(e.style.size, 400);
  assert.equal(e.style.color, '#ffffff');
  assert.equal(e.style.shadow.on, false);
  assert.equal(normalizeElement({ style: {} }).style.size, 'auto');
  // A custom theme keeps its own elements.
  const custom = { elements: [{ id: 'a', type: 'scripture', x: 0, y: 0, w: 1920, h: 300 }] };
  assert.equal(themeElements(custom).length, 1);
  assert.equal(themeLayout(custom), 'top');
});

test('the stage display sees everything, and captions go with scripture', () => {
  assert.equal(slideForOutput({ shows: 'stage' }, { kind: 'lyrics' }).kind, 'lyrics');
  assert.equal(slideForOutput({ shows: 'scripture' }, { kind: 'caption' }).kind, 'caption');
  assert.equal(slideForOutput({ shows: 'lyrics' }, { kind: 'caption' }).kind, 'blank');
});

test('video sound comes from the first screen and OBS outputs; pictures and videos count as slides', () => {
  const outs = outputsFrom({ outputs: [{ id: 'main' }, { id: 'side', displayId: 3 }, { id: 'livestream', displayId: 'none' }, { id: 'quiet', displayId: 'none', sound: false }] });
  assert.deepEqual(outs.map((o) => o.sound), [true, false, true, false]);
  assert.equal(slideForOutput({ shows: 'slides' }, { kind: 'media' }).kind, 'media');
  assert.equal(slideForOutput({ shows: 'scripture' }, { kind: 'media' }).kind, 'blank');
});
