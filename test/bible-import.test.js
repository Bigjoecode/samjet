import test from 'node:test';
import assert from 'node:assert/strict';
import { bibleDetails, cleanVerse, detectFormat, layoutBible, readOsis, readRows, readUsfm, readVpl, readZefania, suggestId, MYBIBLE } from '../src/shared/bible-import.js';

const pick = (vs) => vs.map((v) => [v.book, v.chapter, v.verse, v.text]);

test('plain text Bibles, by code or book name', () => {
  const names = (n) => ({ genesis: 0, 'song of solomon': 21 })[n.toLowerCase()] ?? -1;
  const vs = readVpl('GEN 1:1 In the beginning.\nJOH 3:16 For God so loved\nSong of Solomon 2:1 I am the rose\n1JN 4:8 God is love.\nnot a verse', names);
  assert.deepEqual(pick(vs), [[0, 1, 1, 'In the beginning.'], [42, 3, 16, 'For God so loved'], [21, 2, 1, 'I am the rose'], [61, 4, 8, 'God is love.']]);
});

test('Zefania XML', () => {
  const xml = `<?xml version="1.0"?><XMLBIBLE biblename="Test"><INFORMATION><title>New Test Version</title><identifier>NTV</identifier></INFORMATION>
    <BIBLEBOOK bnumber="43" bname="John"><CHAPTER cnumber="3"><VERS vnumber="16">For God so <STYLE css="x">loved</STYLE> the world<NOTE>a note</NOTE>.</VERS><VERS vnumber="17">For God sent&#160;not</VERS></CHAPTER></BIBLEBOOK></XMLBIBLE>`;
  assert.deepEqual(pick(readZefania(xml)), [[42, 3, 16, 'For God so loved the world.'], [42, 3, 17, 'For God sent not']]);
  assert.deepEqual(bibleDetails('zefania', xml), { name: 'New Test Version', abbreviation: 'NTV' });
  assert.equal(detectFormat(xml.slice(0, 200)), 'zefania');
});

test('OSIS XML, with verse containers or milestones', () => {
  const contained = '<osis><osisText osisIDWork="TV"><div type="book" osisID="Gen"><title>Genesis</title><verse osisID="Gen.1.1">In the beginning<note>n</note> God</verse><verse osisID="Gen.1.2">And the earth</verse></div></osisText></osis>';
  assert.deepEqual(pick(readOsis(contained)), [[0, 1, 1, 'In the beginning God'], [0, 1, 2, 'And the earth']]);
  const milestones = '<osis><chapter osisID="Rev.22"/><verse sID="Rev.22.20" osisID="Rev.22.20"/>Surely I come quickly.<verse eID="Rev.22.20"/><verse sID="Rev.22.21" osisID="Rev.22.21"/>The grace<verse eID="Rev.22.21"/></osis>';
  assert.deepEqual(pick(readOsis(milestones)), [[65, 22, 20, 'Surely I come quickly.'], [65, 22, 21, 'The grace']]);
  assert.equal(detectFormat('<?xml version="1.0"?><osis xmlns="x">'), 'osis');
});

test('USFM files', () => {
  const usfm = '\\id JHN Test Bible\n\\h John\n\\mt1 John\n\\c 3\n\\s1 God loves the world\n\\p\n\\v 16 For God so \\wj loved\\wj* the world\\f + \\fr 3:16 \\ft note\\f*,\n\\v 17 For God \\w sent|strong="G649"\\w* not\n\\c 4\n\\v 1 When therefore';
  assert.deepEqual(pick(readUsfm(usfm)), [[42, 3, 16, 'For God so loved the world,'], [42, 3, 17, 'For God sent not'], [42, 4, 1, 'When therefore']]);
  assert.equal(detectFormat(usfm), 'usfm');
});

test('e-Sword, MySword and MyBible rows', () => {
  assert.deepEqual(pick(readRows([{ book: 1, chapter: 1, verse: 1, text: '{\\cf2 In} the beginning\\par ' }, { book: 99, chapter: 1, verse: 1, text: 'x' }])), [[0, 1, 1, 'In the beginning']]);
  assert.deepEqual(pick(readRows([{ book: 500, chapter: 11, verse: 35, text: 'Jesus<S>2424</S> wept<f>note</f>.' }], { mybible: true })), [[42, 11, 35, 'Jesus wept.']]);
  assert.equal(MYBIBLE.length, 66);
  assert.equal(cleanVerse('<TS>Title<Ts>God<WG2316> is love<RF>note<Rf>'), 'God is love');
  assert.equal(detectFormat('SQLite format 3\0...'), 'sqlite');
});

test('verses fit the KJV layout', () => {
  const layout = [[['', ''], ['']], [['']]];
  const r = layoutBible([{ book: 0, chapter: 1, verse: 1, text: 'a' }, { book: 0, chapter: 1, verse: 3, text: 'c' }, { book: 0, chapter: 2, verse: 1, text: 'd' }, { book: 1, chapter: 5, verse: 1, text: 'lost' }], layout);
  assert.deepEqual(r.books, [[['a', 'c'], ['d']], [['']]]);
  assert.equal(r.joined, 1);
  assert.equal(r.filled, 3);
  assert.equal(r.total, 4);
  assert.equal(r.booksFound, 1);
});

test('a short ID for the translation', () => {
  assert.equal(suggestId('New King James Version'), 'NKJV');
  assert.equal(suggestId('Amplified Bible', ['AB']), 'AB2');
  assert.equal(suggestId('Mine'), 'MINE');
});
