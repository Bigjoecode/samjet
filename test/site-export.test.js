import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSite, slug } from '../src/shared/site-export.js';

test('a members website: an index, one page per note, newest first, text escaped', () => {
  const files = buildSite({
    church: 'Salvation Gospel Mission International',
    kinds: { 'sermon-note': 'Sermon note' },
    notes: [
      { title: 'Grace for the waiting', kind: 'sermon-note', body: '# Grace\n## Key points\n- God never wastes waiting\n> Grace is a gift', at: Date.UTC(2026, 10, 22) },
      { title: 'Faith <script>', kind: 'sermon-note', body: 'Plain <b>text</b>', at: Date.UTC(2026, 10, 29) },
    ],
  });
  assert.deepEqual(Object.keys(files).sort(), ['faith-script.html', 'grace-for-the-waiting.html', 'index.html', 'style.css']);
  assert.ok(files['index.html'].indexOf('faith-script.html') < files['index.html'].indexOf('grace-for-the-waiting.html'));
  assert.match(files['grace-for-the-waiting.html'], /<h2>Key points<\/h2><ul><li>God never wastes waiting<\/li><\/ul><blockquote>Grace is a gift<\/blockquote>/);
  assert.doesNotMatch(files['faith-script.html'], /<script>|<b>/);
  assert.match(files['faith-script.html'], /Faith &lt;script&gt;/);
});

test('page names are unique and readable', () => {
  const used = new Set();
  assert.equal(slug('Ọlọ́run ni ifẹ́', used), 'olorun-ni-ife');
  assert.equal(slug('Olorun ni ife', used), 'olorun-ni-ife-2');
});
