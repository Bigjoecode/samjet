import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { guideHtml, guideSections, searchGuide } from '../src/shared/guide.js';

test('the Help guide comes from the README, without the developer parts', () => {
  const sections = guideSections(fs.readFileSync(new URL('../README.md', import.meta.url), 'utf8'));
  const titles = sections.map((s) => s.title);
  assert.ok(titles.includes('Keyboard'));
  assert.ok(titles.includes('Sermon library'));
  assert.ok(!titles.some((t) => /developing|roadmap/i.test(t)));
  assert.ok(sections.every((s) => s.text.length > 0));
});

test('Markdown becomes safe HTML', () => {
  const html = guideHtml('Press **Start** and `Space`.\n\n- one *two*\n- [link](http://x)\n\n| Key | Action |\n| --- | --- |\n| `B` | Black <out> |\n\n### More\n1. first');
  assert.equal(html, '<p>Press <b>Start</b> and <code>Space</code>.</p><ul><li>one <i>two</i></li><li>link</li></ul><table><tr><th>Key</th><th>Action</th></tr><tr><td><code>B</code></td><td>Black &lt;out&gt;</td></tr></table><h4>More</h4><ol><li>first</li></ol>');
  assert.ok(!guideHtml('<script>alert(1)</script>').includes('<script>'));
});

test('searching the guide', () => {
  const sections = [{ title: 'Songs', text: 'Import songs from EasyWorship.' }, { title: 'Phones', text: 'The band sees chords and songs.' }];
  assert.deepEqual(searchGuide(sections, 'songs').map((s) => s.title), ['Songs', 'Phones']);
  assert.deepEqual(searchGuide(sections, 'chords band').map((s) => s.title), ['Phones']);
  assert.equal(searchGuide(sections, '').length, 2);
});
