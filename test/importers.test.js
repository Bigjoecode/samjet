import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { unzip, docxText, pptxText, rtfToText, proPresenterSong, songFromFile, easyWorshipSongs } from '../src/main/importers.js';
import { parseLyrics } from '../src/shared/songs.js';

// A tiny zip writer, so the tests can build Word and PowerPoint files.
function zip(files) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = zlib.deflateRawSync(Buffer.from(content));
    const n = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(data.length, 18); local.writeUInt16LE(n.length, 26);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(8, 10); cen.writeUInt32LE(data.length, 20); cen.writeUInt16LE(n.length, 28); cen.writeUInt32LE(offset, 42);
    locals.push(local, n, data);
    central.push(cen, n);
    offset += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

test('Word documents: one line per paragraph', () => {
  const xml = '<w:document><w:body><w:p><w:r><w:t>Verse 1</w:t></w:r></w:p><w:p><w:r><w:t xml:space="preserve">Morning breaks </w:t></w:r><w:r><w:t>across the river</w:t></w:r></w:p><w:p><w:r><w:t>Light &amp; gold</w:t></w:r></w:p></w:body></w:document>';
  assert.equal(docxText(zip({ 'word/document.xml': xml })), 'Verse 1\nMorning breaks across the river\nLight & gold');
});

test('PowerPoint: each slide becomes a stanza', () => {
  const slide = (lines) => `<p:sld>${lines.map((l) => `<a:p><a:r><a:t>${l}</a:t></a:r></a:p>`).join('')}</p:sld>`;
  const buf = zip({ 'ppt/slides/slide2.xml': slide(['Lift your voice', 'Mercy falls']), 'ppt/slides/slide1.xml': slide(['Morning breaks', 'Every hill']), 'ppt/presentation.xml': '<x/>' });
  assert.equal(pptxText(buf), 'Morning breaks\nEvery hill\n\nLift your voice\nMercy falls');
  assert.equal(unzip(buf).size, 3);
});

test('RTF lyrics as EasyWorship stores them', () => {
  const rtf = '{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Tahoma;}}{\\colortbl ;\\red0\\green0\\blue0;}\\pard Verse 1\\par Morning breaks\\par Caf\\\'e9 light\\line done\\par\\par Chorus\\par Lift \\u8217?s up\\par}';
  assert.equal(rtfToText(rtf), 'Verse 1\nMorning breaks\nCafé light\ndone\n\nChorus\nLift ’s up');
});

test('ProPresenter 6 songs keep their groups and CCLI details', () => {
  const b64 = (s) => Buffer.from(s).toString('base64');
  const xml = `<RVPresentationDocument CCLISongTitle="River Song" CCLIAuthor="A. Writer" CCLISongNumber="1234567">
    <RVSlideGrouping name="Verse 1"><array><RVDisplaySlide><RVTextElement><NSString rvXMLIvarName="PlainText">${b64('Morning breaks\nEvery hill')}</NSString></RVTextElement></RVDisplaySlide></array></RVSlideGrouping>
    <RVSlideGrouping name="Chorus"><array><RVDisplaySlide><RVTextElement><NSString rvXMLIvarName="RTFData">${b64('{\\rtf1 Lift your voice\\par Mercy falls}')}</NSString></RVTextElement></RVDisplaySlide></array></RVSlideGrouping>
  </RVPresentationDocument>`;
  const s = proPresenterSong(xml, 'file');
  assert.equal(s.title, 'River Song');
  assert.equal(s.ccli, '1234567');
  assert.deepEqual(parseLyrics(s.text).sections.map((x) => x.label), ['Verse 1', 'Chorus']);
});

test('text, ChordPro and OpenLyrics files', () => {
  assert.equal(songFromFile('My_Song.txt', Buffer.from('Morning breaks')).title, 'My Song');
  assert.equal(songFromFile('x.cho', Buffer.from('{title: Stone Song}\n[G]Stone by stone')).title, 'Stone Song');
  const ol = songFromFile('x.xml', Buffer.from('<song xmlns="http://openlyrics.info/namespace/2009/song"><properties><titles><title>River</title></titles><authors><author>A. Writer</author></authors><ccliNo>99</ccliNo></properties><lyrics><verse name="v1"><lines>Morning breaks<br/>Every hill</lines></verse><verse name="c"><lines>Lift your voice</lines></verse></lyrics></song>'));
  assert.equal(ol.title, 'River');
  assert.deepEqual(parseLyrics(ol.text).sections.map((x) => x.label), ['Verse 1', 'Chorus']);
  assert.throws(() => songFromFile('x.pro', Buffer.from('')), /ProPresenter 7/);
});

test('EasyWorship 6/7 databases', async () => {
  const initSqlJs = createRequire(import.meta.url)('sql.js');
  const SQL = await initSqlJs();
  const songs = new SQL.Database();
  songs.run('CREATE TABLE song (rowid INTEGER PRIMARY KEY, title TEXT, author TEXT, copyright TEXT, reference_number TEXT)');
  songs.run("INSERT INTO song VALUES (1, 'River Song', 'A. Writer', '© 2020', '1234567'), (2, 'Empty', '', '', '')");
  const words = new SQL.Database();
  words.run('CREATE TABLE word (rowid INTEGER PRIMARY KEY, song_id INTEGER, words TEXT)');
  words.run("INSERT INTO word VALUES (1, 1, '{\\rtf1\\ansi{\\fonttbl{\\f0 Tahoma;}}\\pard Verse 1\\par Morning breaks\\par\\par Chorus\\par Lift your voice\\par}')");
  const out = await easyWorshipSongs(songs.export(), words.export());
  assert.equal(out.length, 1);
  assert.equal(out[0].title, 'River Song');
  assert.equal(out[0].ccli, '1234567');
  assert.deepEqual(parseLyrics(out[0].text).sections.map((x) => x.label), ['Verse 1', 'Chorus']);
});

test('decks go out to PowerPoint and come back in', async () => {
  const { deckToPptx, pptxPages } = await import('../src/main/importers.js');
  const dot = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const deck = {
    title: 'Captain',
    pages: [
      { layout: 'title', title: 'The Captain of Our Salvation', lines: ['Week 3'] },
      { layout: 'points', title: 'He leads the way', lines: ['He goes before us', 'He knows the road'], notes: 'Tell the story' },
      { layout: 'image', title: 'Welcome', lines: [], image: dot },
    ],
  };
  const buf = await deckToPptx(deck);
  assert.ok(buf.length > 1000);
  const pages = pptxPages(buf);
  assert.equal(pages.length, 3);
  assert.equal(pages[0].title, 'The Captain of Our Salvation');
  assert.equal(pages[1].title, 'He leads the way');
  assert.deepEqual(pages[1].lines, ['He goes before us', 'He knows the road']);
  assert.equal(pages[2].layout, 'image');
  assert.match(pages[2].image, /^data:image\/png;base64,/);
});

// A tiny protobuf writer, laid out like ProPresenter 7: a presentation with a
// name, cue groups that list cue IDs, and cues whose slides hold RTF text in
// text boxes that have IDs of their own.
function pb(fields) {
  const varint = (n) => { const out = []; while (n > 127) { out.push((n & 127) | 128); n = Math.floor(n / 128); } out.push(n); return Buffer.from(out); };
  return Buffer.concat(fields.map(([field, value]) => {
    const bytes = Buffer.isBuffer(value) ? value : Buffer.from(value);
    return Buffer.concat([varint(field * 8 + 2), varint(bytes.length), bytes]);
  }));
}
const id = (s) => pb([[1, s]]);
const ID = (n) => `0000000${n}-AAAA-BBBB-CCCC-DDDDDDDDDDDD`;
const cue = (n, rtf) => pb([[1, id(ID(n))], [3, pb([[2, pb([[1, pb([[1, id(ID(n + 50))], [3, pb([[3, rtf]])]])]])]])]]);
const group = (name, n, cues) => pb([[1, pb([[1, id(ID(n))], [2, name]])], ...cues.map((c) => [2, id(ID(c))])]);

test('ProPresenter 7 songs: groups, slides and the title', async () => {
  const { proPresenter7Song } = await import('../src/main/importers.js');
  const file = pb([
    [3, 'River Song'],
    [12, group('Verse 1', 8, [1, 2])],
    [12, group('Chorus', 9, [3])],
    [13, cue(1, String.raw`{\rtf1\ansi Morning breaks across the river\par Every hill is gold}`)],
    [13, cue(2, String.raw`{\rtf1\ansi Lantern light along the water}`)],
    [13, cue(3, String.raw`{\rtf1\ansi Lift your voice and sing it louder}`)],
  ]);
  const s = proPresenter7Song(file, 'river');
  assert.equal(s.title, 'River Song');
  const { sections } = parseLyrics(s.text);
  assert.deepEqual(sections.map((x) => x.label), ['Verse 1', 'Chorus']);
  assert.deepEqual(sections[0].lines, ['Morning breaks across the river', 'Every hill is gold', 'Lantern light along the water']);
  assert.throws(() => proPresenter7Song(Buffer.from('not a pro file at all'), 'x'), /could not be read|No lyrics/);
});

import { songSelectUsr, songSelectText, openSongSong } from '../src/main/importers.js';

test('CCLI SongSelect .usr files', () => {
  const usr = '[File]\nType=SongSelect Import File\nVersion=3.0\n[S A22025]\nTitle=Amazing Grace (My Chains Are Gone)\nAuthor=Chris Tomlin | Louie Giglio\nCopyright=2006 worshiptogether.com songs\nKeys=G\nFields=Verse 1/tChorus\nWords=Amazing grace how sweet the sound/nThat saved a wretch like me/tMy chains are gone/nI\'ve been set free/t';
  const s = songSelectUsr(usr, 'x');
  assert.equal(s.title, 'Amazing Grace (My Chains Are Gone)');
  assert.equal(s.author, 'Chris Tomlin, Louie Giglio');
  assert.equal(s.ccli, '22025');
  assert.equal(s.key, 'G');
  assert.equal(s.text, '[Verse 1]\nAmazing grace how sweet the sound\nThat saved a wretch like me\n\n[Chorus]\nMy chains are gone\nI\'ve been set free');
  const f = songFromFile('song.usr', Buffer.from(usr));
  assert.equal(f.source, 'SongSelect');
});

test("SongSelect's text download keeps the details out of the lyrics", () => {
  const txt = 'Way Maker\n\nVerse 1\nYou are here moving in our midst\nI worship You\n\nChorus\nWay maker miracle worker\n\nCCLI Song # 7115744\nOsinachi Kalu Okoro Egbu\n© 2016 Integrity Music Europe\nFor use solely with the SongSelect® Terms of Use. All rights reserved. www.ccli.com\nCCLI License # 1234567';
  const s = songFromFile('Way Maker.txt', Buffer.from(txt));
  assert.equal(s.source, 'SongSelect');
  assert.equal(s.title, 'Way Maker');
  assert.equal(s.ccli, '7115744');
  assert.equal(s.author, 'Osinachi Kalu Okoro Egbu');
  assert.equal(s.copyright, '2016 Integrity Music Europe');
  assert.ok(!/CCLI|Terms of Use/.test(s.text));
  assert.match(s.text, /^Verse 1\nYou are here/);
  // An ordinary text file is unchanged.
  assert.equal(songFromFile('Hymn.txt', Buffer.from('Line one\nLine two')).source, 'Text');
});

test('OpenSong songs, with chords and no file extension', () => {
  const xml = '<?xml version="1.0" encoding="UTF-8"?><song><title>Great Is Thy Faithfulness</title><author>Thomas Chisholm</author><ccli>18723</ccli><key>D</key><lyrics>[V1]\n.D       G\n Great is Thy faithfulness\n;a comment\n O God my|Father\n[C]\n Great is Thy faithfulness</lyrics></song>';
  const s = songFromFile('Great Is Thy Faithfulness', Buffer.from(xml));
  assert.equal(s.source, 'OpenSong');
  assert.equal(s.key, 'D');
  assert.equal(s.ccli, '18723');
  assert.equal(s.text, '[Verse 1]\nD       G\nGreat is Thy faithfulness\nO God my Father\n\n[Chorus]\nGreat is Thy faithfulness');
  const parsed = parseLyrics(s.text);
  assert.deepEqual(parsed.sections[0].chords[0], [[0, 'D'], [9, 'G']]);
  assert.throws(() => songFromFile('README', Buffer.from('just some notes')));
});
