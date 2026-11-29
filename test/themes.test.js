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
  assert.deepEqual(outputsFrom({ outputDisplayId: 7, theme: 'lower-third' }), [{ id: 'main', name: 'Projector', displayId: 7, themeId: 'lower-third', shows: 'all' }]);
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
