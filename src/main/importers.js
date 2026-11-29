// Reads songs from other programs' files. Runs in the main process (plain Node),
// so it can open files and databases on this computer. Nothing is uploaded.
//
// Each importer returns [{ title, author, ccli, copyright, text, source }], where
// `text` is lyrics in the format parseLyrics() reads ("[Verse 1]\n...").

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

// ---------- one file ----------

const SUPPORTED = /\.(txt|text|cho|chopro|chordpro|crd|docx|pptx|pro4|pro5|pro6|xml)$/i;
export const isSongFile = (name) => SUPPORTED.test(name) || /\.(pdf|pro)$/i.test(name);

/** Reads one song file. PDFs are read in the operator window instead. */
export function songFromFile(name, buf) {
  const base = path.basename(name).replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim();
  const ext = path.extname(name).toLowerCase();
  if (ext === '.pro') throw new Error(`ProPresenter 7 files can't be read yet. In ProPresenter, export the song as text or as a ProPresenter 6 file.`);
  if (ext === '.docx') return { title: base, text: docxText(buf), source: 'Word' };
  if (ext === '.pptx') return { title: base, text: pptxText(buf), source: 'PowerPoint' };
  if (/^\.pro[456]$/.test(ext)) return { ...proPresenterSong(buf.toString('utf8'), base), source: 'ProPresenter' };
  const text = buf.toString('utf8').replace(/^\uFEFF/, '');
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
