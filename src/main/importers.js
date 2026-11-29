// Reads songs from other programs' files. Runs in the main process (plain Node),
// so it can open files and databases on this computer. Nothing is uploaded.
//
// Each importer returns [{ title, author, ccli, copyright, text, source }], where
// `text` is lyrics in the format parseLyrics() reads ("[Verse 1]\n...").

import { bibleDetails, detectFormat, readOsis, readRows, readUsfm, readVpl, readZefania } from '../shared/bible-import.js';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

// ---------- zip (PowerPoint and Word files are zip archives) ----------

/** The files inside a zip archive, as a Map of name -> Buffer. */
export function unzip(buf) {
  const files = new Map();
  // The central directory lists every file; find its end record from the back.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('This file is not a valid Office document.');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    const dataStart = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(dataStart, dataStart + size);
    if (method === 0) files.set(name, raw);
    else if (method === 8) files.set(name, zlib.inflateRawSync(raw));
    p += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

const xmlText = (s) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&');

/** Word: one line per paragraph. */
export function docxText(buf) {
  const xml = unzip(buf).get('word/document.xml')?.toString('utf8');
  if (!xml) throw new Error('No text found in this Word file.');
  return xml
    .split(/<\/w:p>/)
    .map((p) => xmlText(p.replace(/<w:br[^>]*\/>/g, '\n').replace(/<w:tab[^>]*\/>/g, ' ').replace(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g, '\u0001$1\u0002').replace(/<[^>]+>/g, '').replace(/\u0001|\u0002/g, '')))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** PowerPoint: each slide's text, with a blank line between slides. */
export function pptxText(buf) {
  const files = unzip(buf);
  const slides = [...files.keys()]
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => +a.match(/\d+/)[0] - +b.match(/\d+/)[0]);
  if (!slides.length) throw new Error('No slides found in this PowerPoint file.');
  return slides
    .map((n) =>
      files
        .get(n)
        .toString('utf8')
        .split(/<\/a:p>/)
        .map((p) => xmlText([...p.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).join('')).trim())
        .filter(Boolean)
        .join('\n')
    )
    .filter(Boolean)
    .join('\n\n');
}

// ---------- RTF (EasyWorship and ProPresenter keep lyrics as RTF) ----------

export function rtfToText(rtf) {
  let out = '';
  let depth = 0;
  const skipAt = [];
  for (let i = 0; i < rtf.length; i++) {
    const c = rtf[i];
    if (c === '{') {
      depth++;
      // Groups holding fonts, colours or other settings, not text.
      if (/^\{\\(?:\*|fonttbl|colortbl|stylesheet|info|pict|header|footer)/.test(rtf.slice(i, i + 12))) skipAt.push(depth);
      continue;
    }
    if (c === '}') {
      if (skipAt.at(-1) === depth) skipAt.pop();
      depth--;
      continue;
    }
    const skipping = skipAt.length > 0;
    if (c === '\\') {
      const next = rtf[i + 1];
      if (next === '\\' || next === '{' || next === '}') { if (!skipping) out += next; i++; continue; }
      if (next === "'") { if (!skipping) out += String.fromCharCode(parseInt(rtf.slice(i + 2, i + 4), 16)); i += 3; continue; }
      const m = rtf.slice(i + 1).match(/^([a-z]+)(-?\d+)? ?/i);
      if (!m) { i++; continue; }
      i += m[0].length;
      if (skipping) continue;
      const word = m[1];
      if (word === 'par' || word === 'line') out += '\n';
      else if (word === 'tab') out += ' ';
      else if (word === 'u' && m[2]) { out += String.fromCharCode((+m[2] + 65536) % 65536); if (rtf[i + 1] === '?') i++; }
      continue;
    }
    if (c === '\r' || c === '\n') continue;
    if (!skipping) out += c;
  }
  return out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

// ---------- ProPresenter 4-6 (.pro4 / .pro5 / .pro6, XML) ----------

export function proPresenterSong(xml, fileName) {
  const attr = (name) => xmlText(xml.match(new RegExp(`${name}="([^"]*)"`))?.[1] || '');
  const decode = (b64) => Buffer.from(b64, 'base64').toString('utf8');
  const slideText = (block) => {
    const plain = block.match(/rvXMLIvarName="PlainText"[^>]*>([^<]+)</);
    if (plain) return decode(plain[1]).trim();
    const rtf = block.match(/rvXMLIvarName="RTFData"[^>]*>([^<]+)</) || block.match(/RTFData="([^"]+)"/);
    return rtf ? rtfToText(decode(rtf[1])) : '';
  };
  const groups = xml.split(/<RVSlideGrouping\b/).slice(1);
  const blocks = [];
  for (const g of groups) {
    const name = xmlText(g.match(/name="([^"]*)"/)?.[1] || '');
    const texts = g.split(/<RVDisplaySlide\b/).slice(1).map(slideText).filter(Boolean);
    if (texts.length) blocks.push(`${name ? `[${name}]\n` : ''}${texts.join('\n')}`);
  }
  if (!blocks.length) throw new Error('No lyrics found in this ProPresenter file.');
  return {
    title: attr('CCLISongTitle') || fileName,
    author: attr('CCLIAuthor') || attr('CCLIArtistCredits'),
    ccli: attr('CCLISongNumber'),
    copyright: attr('CCLICopyrightYear') && attr('CCLIPublisher') ? `© ${attr('CCLICopyrightYear')} ${attr('CCLIPublisher')}` : '',
    text: blocks.join('\n\n'),
  };
}

// ---------- ProPresenter 7 (.pro, Google protobuf) ----------
//
// ProPresenter 7 saves songs as protobuf with no published schema. This reads the
// wire format generically: every slide's text is RTF, kept inside a "cue" that has
// an ID; each group ("Verse 1", "Chorus") lists the IDs of its cues in order.

const UUID = /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/i;

/** Parses protobuf bytes into [{ field, type, value }] (nested messages parsed when they look valid). */
export function readProtobuf(buf, depth = 0) {
  const fields = [];
  let i = 0;
  const varint = () => {
    let result = 0;
    let shift = 0;
    for (;;) {
      if (i >= buf.length) throw new Error('truncated');
      const b = buf[i++];
      result += (b & 0x7f) * 2 ** shift;
      if (b < 0x80) return result;
      shift += 7;
      if (shift > 63) throw new Error('bad varint');
    }
  };
  while (i < buf.length) {
    const key = varint();
    const field = Math.floor(key / 8);
    const type = key % 8;
    if (field === 0) throw new Error('bad field');
    if (type === 0) fields.push({ field, type, value: varint() });
    else if (type === 1) { i += 8; fields.push({ field, type }); }
    else if (type === 5) { i += 4; fields.push({ field, type }); }
    else if (type === 2) {
      const len = varint();
      if (i + len > buf.length) throw new Error('truncated');
      const bytes = buf.subarray(i, i + len);
      i += len;
      const entry = { field, type, bytes };
      if (depth < 40 && len > 0) {
        try { entry.children = readProtobuf(bytes, depth + 1); } catch { /* a string or raw bytes */ }
      }
      fields.push(entry);
    } else throw new Error(`unsupported wire type ${type}`);
  }
  if (i !== buf.length) throw new Error('trailing bytes');
  return fields;
}

const asText = (bytes) => {
  const t = bytes.toString('utf8');
  return /^[\x09\x0a\x0d\x20-\x7e -￿]*$/.test(t) && !t.includes('�') ? t : null;
};

export function proPresenter7Song(buf, fileName = 'Song') {
  let root;
  try {
    root = readProtobuf(buf);
  } catch {
    throw new Error('This ProPresenter 7 file could not be read.');
  }
  const cues = new Map(); // cue id -> slide text
  const groups = []; // { name, ids }
  let title = '';

  // A message holding only a UUID string, as ProPresenter stores IDs.
  const uuidOf = (entry) => {
    if (!entry.children || entry.children.length !== 1) return null;
    const t = entry.children[0].bytes && asText(entry.children[0].bytes);
    return t && UUID.test(t) ? t.toUpperCase() : null;
  };
  // All RTF found below a message.
  const rtfBelow = (list, out = []) => {
    for (const e of list) {
      if (e.type !== 2) continue;
      if (e.bytes.subarray(0, 5).toString('latin1') === '{\\rtf') out.push(rtfToText(e.bytes.toString('latin1')));
      else if (e.children) rtfBelow(e.children, out);
    }
    return out;
  };
  // A short readable string directly in a message (a name): no control characters, not an ID or RTF.
  const nameIn = (list) => {
    for (const e of list) {
      if (e.type !== 2) continue;
      const t = asText(e.bytes);
      if (t && t.length <= 60 && /[a-z]/i.test(t) && !/[\x00-\x1f]/.test(t) && !UUID.test(t) && !t.startsWith('{\\rtf')) return t.trim();
    }
    return null;
  };

  // Cues: messages with an ID of their own and slide text somewhere inside.
  // Text boxes inside a slide have IDs too, so only the outermost one counts as a
  // slide on its own; groups point at the cue's ID either way.
  const findCues = (list, inside) => {
    for (const e of list) {
      if (!e.children) continue;
      const id = e.children.map(uuidOf).find(Boolean);
      const rtf = id ? rtfBelow(e.children).filter(Boolean) : [];
      if (id && rtf.length) {
        if (!cues.has(id)) cues.set(id, { text: rtf.join('\n'), top: !inside });
        findCues(e.children, true);
      } else findCues(e.children, inside);
    }
  };
  findCues(root, false);

  // Groups: a name and a list of cue IDs, with no slide text of their own.
  const findGroups = (list) => {
    for (const e of list) {
      if (!e.children) continue;
      const ids = e.children.map(uuidOf).filter((id) => id && cues.has(id));
      if (ids.length && !rtfBelow(e.children).length) {
        const name = nameIn(e.children) || e.children.map((c) => (c.children && !uuidOf(c) ? nameIn(c.children) : null)).find(Boolean);
        if (name) { groups.push({ name, ids }); continue; }
      }
      findGroups(e.children);
    }
  };
  findGroups(root);
  title = nameIn(root) || fileName;

  if (!cues.size) throw new Error('No lyrics found in this ProPresenter 7 file.');
  const used = new Set();
  const blocks = groups.map((g) => {
    g.ids.forEach((id) => used.add(id));
    return `[${g.name}]\n${g.ids.map((id) => cues.get(id).text).join('\n')}`;
  });
  // Slides not in any group keep their place at the end (only whole slides, not their text boxes).
  const loose = [...cues].filter(([id, c]) => c.top && !used.has(id)).map(([, c]) => c.text);
  if (loose.length) blocks.push(loose.join('\n\n'));
  return { title: title === 'Song' ? fileName : title, text: blocks.join('\n\n') };
}

// ---------- one file ----------

const SUPPORTED = /\.(txt|text|cho|chopro|chordpro|crd|docx|pptx|pro4|pro5|pro6|xml|usr)$/i;
// OpenSong keeps each song in a file with no extension.
export const isSongFile = (name) => SUPPORTED.test(name) || /\.(pdf|pro)$/i.test(name) || (!path.extname(name) && !path.basename(name).startsWith('.'));

// ---------- CCLI SongSelect and OpenSong ----------

/** A SongSelect .usr file: Fields and Words split by "/t", lines by "/n". */
export function songSelectUsr(text, base) {
  const get = (k) => text.match(new RegExp(`^${k}=(.*)$`, 'mi'))?.[1]?.trim() || '';
  const fields = get('Fields').split('/t');
  const words = get('Words').split('/t');
  if (!words.some(Boolean)) throw new Error('No words in this SongSelect file');
  const parts = words
    .map((w, i) => ({ label: (fields[i] || `Verse ${i + 1}`).trim(), lines: w.split('/n').map((l) => l.trim()).filter(Boolean) }))
    .filter((p) => p.lines.length)
    .map((p) => `[${p.label}]\n${p.lines.join('\n')}`);
  const ccli = text.match(/^\[S\s+A?(\d+)\]/mi)?.[1] || get('CCLI').replace(/\D/g, '');
  return { title: get('Title') || base, author: get('Author').replace(/\s*\|\s*/g, ', '), copyright: get('Copyright').replace(/\s*\|\s*/g, ', '), ccli, key: get('Keys').split(/[,;\s]/)[0] || '', text: parts.join('\n\n') };
}

/** SongSelect's plain-text download: the song, then "CCLI Song # ...", the writers, © and licence lines. */
export function songSelectText(text, base) {
  const lines = text.replace(/\r/g, '').split('\n');
  const at = lines.findIndex((l) => /^\s*CCLI Song\s*#\s*\d+/i.test(l));
  if (at < 0) return null;
  const ccli = lines[at].match(/\d+/)[0];
  const tail = lines.slice(at + 1).map((l) => l.trim()).filter(Boolean);
  const author = tail.find((l) => !/^©|^\(c\)|copyright|CCLI|SongSelect|terms of use|licen[cs]e/i.test(l)) || '';
  const copyright = tail.filter((l) => /^©|^\(c\)/i.test(l)).join(' ').replace(/^©\s*|^\(c\)\s*/i, '');
  const body = lines.slice(0, at);
  const first = body.findIndex((l) => l.trim());
  const title = body[first]?.trim() || base;
  return { title, author: author.replace(/\s*\|\s*/g, ', '), copyright, ccli, text: body.slice(first + 1).join('\n').trim() };
}

const OPENSONG_LABEL = { V: 'Verse', C: 'Chorus', B: 'Bridge', P: 'Pre-Chorus', T: 'Tag', I: 'Intro', E: 'Ending' };
/** An OpenSong song (XML): [V1] / [C] markers, lyric lines start with a space, chord lines with a dot. */
export function openSongSong(xml, base) {
  const tag = (t) => xmlText(xml.match(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`))?.[1] || '').trim();
  const lyrics = tag('lyrics');
  if (!lyrics) throw new Error('No lyrics in this OpenSong file');
  const out = [];
  for (const raw of lyrics.replace(/\r/g, '').split('\n')) {
    const marker = raw.match(/^\[\s*([A-Za-z])\s*(\d*)\s*\]/);
    if (marker) {
      const label = OPENSONG_LABEL[marker[1].toUpperCase()] || 'Verse';
      out.push('', `[${label}${marker[2] && (label === 'Verse' || marker[2] !== '1') ? ` ${marker[2]}` : ''}]`);
    } else if (raw.startsWith('.')) out.push(raw.slice(1)); // chords above the words
    else if (raw.startsWith(';')) continue; // a comment
    else out.push(raw.replace(/^[ \d]/, '').replace(/\|+/g, ' ').replace(/_/g, ''));
  }
  return { title: tag('title') || base, author: tag('author'), copyright: tag('copyright'), ccli: tag('ccli'), key: tag('key'), text: out.join('\n').trim() };
}

/** Reads one song file. PDFs are read in the operator window instead. */
export function songFromFile(name, buf) {
  const base = path.basename(name).replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim();
  const ext = path.extname(name).toLowerCase();
  if (ext === '.pro') return { ...proPresenter7Song(buf, base), source: 'ProPresenter 7' };
  if (ext === '.docx') return { title: base, text: docxText(buf), source: 'Word' };
  if (ext === '.pptx') return { title: base, text: pptxText(buf), source: 'PowerPoint' };
  if (/^\.pro[456]$/.test(ext)) return { ...proPresenterSong(buf.toString('utf8'), base), source: 'ProPresenter' };
  const text = buf.toString('utf8').replace(/^\uFEFF/, '');
  if (ext === '.usr') return { ...songSelectUsr(text, base), source: 'SongSelect' };
  if ((ext === '.xml' || !ext) && /<song\b/i.test(text) && /<lyrics>/i.test(text) && !/openlyrics/i.test(text)) return { ...openSongSong(text, base), source: 'OpenSong' };
  if (!ext) throw new Error('Not a song file SAM Jet understands.');
  if (ext === '.xml') {
    // OpenLyrics (used by OpenLP and others)
    if (!/<song\b[^>]*openlyrics/i.test(text)) throw new Error(`Not a song file SAM Jet understands.`);
    const title = xmlText(text.match(/<title[^>]*>([^<]*)<\/title>/)?.[1] || base);
    const author = xmlText(text.match(/<author[^>]*>([^<]*)<\/author>/)?.[1] || '');
    const ccli = text.match(/<ccliNo>([^<]*)<\/ccliNo>/)?.[1] || '';
    const verses = [...text.matchAll(/<verse\s+name="([^"]*)"[^>]*>([\s\S]*?)<\/verse>/g)].map(([, n, body]) => {
      const label = { v: 'Verse', c: 'Chorus', b: 'Bridge', p: 'Pre-Chorus', e: 'Ending', i: 'Intro' }[n[0].toLowerCase()] || 'Verse';
      const num = n.slice(1).replace(/\D.*/, '');
      const lines = xmlText(body.replace(/<br\s*\/>/g, '\n').replace(/<[^>]+>/g, '')).split('\n').map((l) => l.trim()).filter(Boolean);
      return `[${label}${num && label === 'Verse' ? ` ${num}` : num && num !== '1' ? ` ${num}` : ''}]\n${lines.join('\n')}`;
    });
    return { title, author, ccli, text: verses.join('\n\n'), source: 'OpenLyrics' };
  }
  const fromSongSelect = /\.(txt|text)$/.test(ext) && songSelectText(text, base);
  if (fromSongSelect) return { ...fromSongSelect, source: 'SongSelect' };
  const title = text.match(/\{(?:title|t)\s*:\s*([^}]+)\}/i)?.[1]?.trim();
  return { title: title || base, text, source: /\.(cho|chopro|chordpro|crd)$/.test(ext) ? 'ChordPro' : 'Text' };
}

/** Every song file in a folder (and the folders inside it, two levels deep). */
export function songFilesIn(dir, depth = 2, out = []) {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory() && depth > 0) songFilesIn(full, depth - 1, out);
    else if (e.isFile() && isSongFile(e.name) && out.length < 2000) out.push(full);
  }
  return out;
}

// ---------- EasyWorship 6 and 7 ----------

/** Folders where EasyWorship 6/7 keep their song databases on this computer. */
export function findEasyWorship() {
  const roots = [
    process.env.PUBLIC && path.join(process.env.PUBLIC, 'Documents', 'Softouch'),
    'C:\\Users\\Public\\Documents\\Softouch',
    process.env.ProgramData && path.join(process.env.ProgramData, 'Softouch'),
    process.env.USERPROFILE && path.join(process.env.USERPROFILE, 'Documents', 'Softouch'),
  ].filter(Boolean);
  const found = new Set();
  const walk = (dir, depth) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    const names = entries.map((e) => e.name.toLowerCase());
    if (names.includes('songs.db') && names.includes('songwords.db')) found.add(dir);
    if (depth > 0) for (const e of entries) if (e.isDirectory()) walk(path.join(dir, e.name), depth - 1);
  };
  for (const r of roots) walk(r, 6);
  return [...found];
}

let SQL;
async function sqlite() {
  if (!SQL) {
    const initSqlJs = require('sql.js');
    SQL = await initSqlJs({ locateFile: (f) => path.join(path.dirname(require.resolve('sql.js')), f) });
  }
  return SQL;
}

const rows = (db, sql) => {
  const res = db.exec(sql)[0];
  return res ? res.values.map((v) => Object.fromEntries(res.columns.map((c, i) => [c, v[i]]))) : [];
};

/** Songs from an EasyWorship Songs.db + SongWords.db pair. */
export async function easyWorshipSongs(songsDb, wordsDb) {
  const SQL = await sqlite();
  const songs = new SQL.Database(songsDb);
  const words = new SQL.Database(wordsDb);
  try {
    const cols = new Set(rows(songs, 'PRAGMA table_info(song)').map((c) => c.name));
    if (!cols.size) throw new Error('This does not look like an EasyWorship song database.');
    const pick = (...names) => names.find((n) => cols.has(n));
    const ccliCol = pick('reference_number', 'ccli_number', 'ccli_no');
    const list = rows(songs, `SELECT rowid AS id, title${cols.has('author') ? ', author' : ''}${cols.has('copyright') ? ', copyright' : ''}${ccliCol ? `, ${ccliCol} AS ccli` : ''} FROM song`);
    const lyrics = new Map(rows(words, 'SELECT song_id, words FROM word').map((r) => [r.song_id, r.words]));
    return list
      .map((s) => ({
        title: String(s.title || 'Untitled').trim(),
        author: s.author ? String(s.author).trim() : '',
        copyright: s.copyright ? String(s.copyright).trim() : '',
        ccli: s.ccli ? String(s.ccli).trim() : '',
        text: lyrics.has(s.id) ? rtfToText(String(lyrics.get(s.id))) : '',
        source: 'EasyWorship',
      }))
      .filter((s) => s.text);
  } finally {
    songs.close();
    words.close();
  }
}

// ---------- PowerPoint decks (Slides tab) ----------

const IMAGE_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp' };

/**
 * A PowerPoint file -> deck pages with their text and first picture.
 * Pictures come back as data: URLs; shapes, charts and animations are not kept.
 */
export function pptxPages(buf) {
  const files = unzip(buf);
  const slides = [...files.keys()]
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => +a.match(/\d+/)[0] - +b.match(/\d+/)[0]);
  if (!slides.length) throw new Error('No slides found in this PowerPoint file.');
  return slides.map((name) => {
    const xml = files.get(name).toString('utf8');
    const rels = files.get(name.replace('slides/', 'slides/_rels/') + '.rels')?.toString('utf8') || '';
    // Text: each shape's paragraphs; the title placeholder comes first.
    const shapes = xml.split(/<\/p:sp>/).map((sp) => ({
      title: /<p:ph[^>]*type="(?:title|ctrTitle)"/.test(sp),
      lines: sp
        .split(/<\/a:p>/)
        .map((p) => xmlText([...p.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).join('')).trim())
        .filter(Boolean),
    }));
    const titleShape = shapes.find((s) => s.title && s.lines.length);
    const lines = shapes.filter((s) => s !== titleShape).flatMap((s) => s.lines);
    let title = titleShape ? titleShape.lines.join(' ') : '';
    if (!title && lines.length > 1) title = lines.shift();
    // The first picture on the slide.
    let image = '';
    const embed = xml.match(/<p:pic>[\s\S]*?r:embed="([^"]+)"/)?.[1];
    if (embed) {
      const target = rels.match(new RegExp(`Id="${embed}"[^>]*Target="([^"]+)"`))?.[1] || rels.match(new RegExp(`Target="([^"]+)"[^>]*Id="${embed}"`))?.[1];
      const file = target && path.posix.normalize(path.posix.join('ppt/slides', target));
      const ext = file?.split('.').pop().toLowerCase();
      if (file && files.has(file) && IMAGE_TYPES[ext]) image = `data:${IMAGE_TYPES[ext]};base64,${files.get(file).toString('base64')}`;
    }
    const layout = image && lines.length <= 2 ? 'image' : !lines.length ? 'title' : 'points';
    return { layout, title, lines: lines.slice(0, 12), image, notes: '' };
  });
}

/** A deck -> PowerPoint file (Buffer). Text pages use the SAM Jet colours. */
export async function deckToPptx(deck) {
  const PptxGenJS = require('pptxgenjs');
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE'; // 13.33 x 7.5 in, 16:9
  pptx.title = deck.title;
  const GOLD = 'E2B64A';
  for (const p of deck.pages) {
    const slide = pptx.addSlide();
    slide.background = { color: '0A1A3F' };
    if (p.notes) slide.addNotes(p.notes);
    if (p.layout === 'image' && p.image) {
      slide.background = { color: '000000' };
      slide.addImage({ data: p.image, x: 0, y: 0, w: 13.33, h: 7.5, sizing: { type: 'contain', w: 13.33, h: 7.5 } });
      if (p.title) slide.addText(p.title, { x: 0.5, y: 6.5, w: 12.3, h: 0.7, fontSize: 24, color: 'FFFFFF', align: 'center' });
      continue;
    }
    if (p.layout === 'title') {
      slide.addText(p.title || '', { x: 0.8, y: 2.3, w: 11.7, h: 1.6, fontSize: 48, bold: true, color: 'FFFFFF', align: 'center', fontFace: 'Georgia' });
      if (p.lines?.length) slide.addText(p.lines.join('\n'), { x: 0.8, y: 4.0, w: 11.7, h: 1.2, fontSize: 24, color: GOLD, align: 'center' });
      continue;
    }
    if (p.layout === 'quote' || p.layout === 'scripture') {
      slide.addText((p.layout === 'quote' ? `“${p.lines.join(' ')}”` : p.lines.join(' ')) || '', { x: 1, y: 1, w: 11.3, h: 4.6, fontSize: 32, italic: p.layout === 'quote', color: 'FFFFFF', align: 'center', valign: 'middle', fontFace: 'Georgia' });
      if (p.title) slide.addText(p.title.toUpperCase(), { x: 1, y: 5.9, w: 11.3, h: 0.7, fontSize: 22, bold: true, color: GOLD, align: 'center', charSpacing: 4 });
      continue;
    }
    if (p.title) slide.addText(p.title, { x: 0.8, y: 0.5, w: 11.7, h: 1.1, fontSize: 36, bold: true, color: GOLD, fontFace: 'Georgia' });
    if (p.lines?.length) {
      slide.addText(
        p.lines.map((t) => ({ text: t, options: p.layout === 'points' ? { bullet: true } : {} })),
        { x: 0.9, y: 1.8, w: 11.6, h: 5.0, fontSize: 28, color: 'FFFFFF', valign: 'top', paraSpaceAfter: 10 }
      );
    }
  }
  return pptx.write({ outputType: 'nodebuffer' });
}

// ---------- Bibles the church already has ----------

/** Text from a file: UTF-8 (with or without a BOM), UTF-16, or Windows-1252 for older files. */
function fileText(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.toString('utf16le').slice(1);
  if (buf[0] === 0xfe && buf[1] === 0xff) return Buffer.from(buf).swap16().toString('utf16le').slice(1);
  const text = buf.toString('utf8').replace(/^\uFEFF/, '');
  return (text.match(/\uFFFD/g) || []).length > 20 ? new TextDecoder('windows-1252').decode(buf) : text;
}

/**
 * Reads a Bible file: VPL text, Zefania or OSIS XML, USFM (or a zip of USFM files),
 * e-Sword / MySword or MyBible modules. Returns { format, verses, details }.
 */
export async function readBibleFile(buf, bookIndex) {
  const format = detectFormat(buf.subarray(0, 4000).toString('latin1'));
  if (format === 'sqlite') {
    const SQL = await sqlite();
    const db = new SQL.Database(buf);
    try {
      const tables = rows(db, "SELECT name FROM sqlite_master WHERE type='table'").map((r) => r.name.toLowerCase());
      if (tables.includes('bible')) {
        const details = tables.includes('details') ? rows(db, 'SELECT * FROM Details')[0] || {} : {};
        const get = (k) => String(Object.entries(details).find(([key]) => key.toLowerCase() === k)?.[1] || '').trim();
        return { format: 'e-Sword / MySword', verses: readRows(rows(db, 'SELECT Book AS book, Chapter AS chapter, Verse AS verse, Scripture AS text FROM Bible')), details: { name: get('title') || get('description'), abbreviation: get('abbreviation') } };
      }
      if (tables.includes('verses')) {
        const info = tables.includes('info') ? Object.fromEntries(rows(db, 'SELECT name, value FROM info').map((r) => [r.name, r.value])) : {};
        return { format: 'MyBible', verses: readRows(rows(db, 'SELECT book_number AS book, chapter, verse, text FROM verses'), { mybible: true }), details: { name: String(info.description || '').trim(), abbreviation: '' } };
      }
      throw new Error('This database is not a Bible module SAM Jet knows (e-Sword, MySword or MyBible). Encrypted modules can\'t be read.');
    } finally {
      db.close();
    }
  }
  if (format === 'zip') {
    const files = [...unzip(buf).entries()];
    const usfm = files.filter(([n]) => /\.(usfm|sfm|ptx|txt)$/i.test(n)).map(([, d]) => fileText(d)).filter((t) => /\\id\s+[1-3A-Z]{3}/.test(t));
    if (usfm.length) return { format: 'USFM', verses: readUsfm(usfm), details: { name: '', abbreviation: '' } };
    const xml = files.find(([n]) => /\.(xml|osis)$/i.test(n));
    if (xml) return readBibleFile(xml[1], bookIndex);
    throw new Error('No Bible found in this zip file');
  }
  const text = fileText(buf);
  const verses = format === 'zefania' ? readZefania(text) : format === 'osis' ? readOsis(text) : format === 'usfm' ? readUsfm(text) : readVpl(text, bookIndex);
  return { format: { zefania: 'Zefania XML', osis: 'OSIS XML', usfm: 'USFM', vpl: 'Text' }[format], verses, details: bibleDetails(format, text.slice(0, 20000)) };
}
