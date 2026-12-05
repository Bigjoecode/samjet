// SAM Jet main process: windows, displays, settings and Bible files.
import { app, BrowserWindow, clipboard, dialog, ipcMain, net, powerSaveBlocker, protocol, screen, session, shell, systemPreferences } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { Readable } from 'node:stream';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createHub, publicSettings } from './hub.js';
import { checkBackup, makeBackup, makeSetup, readSetup, restoreBackup, writeAuto } from './backup.js';
import { buildSite } from '../shared/site-export.js';
import { generate as studioGenerate, cancel as studioCancel, findVerses, translateLive, findAllusions } from './studio.js';
import { createApiBible } from './api-bible.js';
import { deckToPptx, easyWorshipSongs, findEasyWorship, pptxPages, readBibleFile, songFilesIn, songFromFile } from './importers.js';
import { layoutBible, suggestId } from '../shared/bible-import.js';
import { findReferences } from '../shared/reference-parser.js';
import { isNewer } from '../shared/version.js';
import updater from 'electron-updater';
import { dayKey, normalizeAttendance } from '../shared/service-report.js';
import { findTheme, outputsFrom } from '../shared/themes.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const BIBLE_DIR = path.join(ROOT, 'data/bibles');
const SETTINGS_FILE = () => path.join(app.getPath('userData'), 'settings.json');
const SONGS_FILE = () => path.join(app.getPath('userData'), 'songs.json');
const DECKS_FILE = () => path.join(app.getPath('userData'), 'decks.json');
const MEDIA_FILE = () => path.join(app.getPath('userData'), 'media.json');

const DEFAULT_SETTINGS = {
  translation: 'KJV',
  deepgramKey: '',
  autoMode: false,
  autoThreshold: 90,
  theme: 'full', // the main output's theme id, used by the operator's monitors
  themes: [], // saved themes, see src/shared/themes.js
  outputs: null, // [{ id, name, displayId, themeId, shows }]; null = one projector output
  server: { port: 4316, network: false, osc: false, oscPort: 8000 },
  fontScale: 1,
  outputDisplayId: null,
  timerLook: {}, // see DEFAULT_LOOK in src/shared/timer.js
  runOrder: [], // [{ name, seconds }]
};

let operatorWin = null;

function readSettings() {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(fs.readFileSync(SETTINGS_FILE(), 'utf8')) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}
function writeSettings(patch) {
  const next = { ...readSettings(), ...patch };
  fs.mkdirSync(path.dirname(SETTINGS_FILE()), { recursive: true });
  fs.writeFileSync(SETTINGS_FILE(), JSON.stringify(next, null, 2));
  return next;
}

const preload = path.join(ROOT, 'src/main/preload.cjs');

// Output windows, the stage monitor, the web outputs for OBS and remote control.
// Videos (and other big media) for theme backgrounds live in userData/media.
// Windows load them as samjet-media://media/<name>; the web server serves /media/<name>.
const MEDIA_DIR = () => path.join(app.getPath('userData'), 'media');
protocol.registerSchemesAsPrivileged([{ scheme: 'samjet-media', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } }]);

const hub = createHub({
  mediaDir: MEDIA_DIR,
  ROOT,
  preload,
  readSettings,
  onCommand: (cmd, data) => operatorWin?.webContents.send('remote:command', { cmd, ...data }),
  // Sermon notes published from the Content Studio, for the members' page.
  onRequest: (r) => {
    const list = readRequests();
    list.unshift({ id: crypto.randomUUID(), ...r, done: false });
    saveJson(REQUESTS_FILE(), list.slice(0, 2000));
    operatorWin?.webContents.send('requests:new', r);
    hub.send('requests', { changed: Date.now() }); // only a nudge: the words need the PIN
  },
  // The prayer team's phones: the newest requests, and marking them prayed for.
  getRequests: () => readRequests().slice(0, 300).map(({ id, kind, name, text, at, done }) => ({ id, kind, name, text, at, done: !!done })),
  onRequestUpdate: ({ id, done }) => {
    const list = readRequests();
    const r = list.find((x) => x.id === id);
    if (!r) return { ok: false };
    r.done = done;
    saveJson(REQUESTS_FILE(), list);
    operatorWin?.webContents.send('requests:changed');
    hub.send('requests', { changed: Date.now() });
    return { ok: true };
  },
  // Ushers' figures go into the day's service log (latest wins).
  getAttendance: () => readDay(dayKey()).filter((e) => e.kind === 'attendance').at(-1) || null,
  onAttendance: (d) => {
    const entry = { kind: 'attendance', at: Date.now(), ...normalizeAttendance(d) };
    appendLog(dayKey(), entry);
    operatorWin?.webContents.send('ushers:update', entry);
    return entry;
  },
  getPublished: () => {
    try {
      return JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'studio.json'), 'utf8')).contents.filter((c) => c.published).map((c) => ({ title: c.title, kind: c.kind, body: c.body, at: c.publishedAt || c.createdAt }));
    } catch {
      return [];
    }
  },
  onState: (st) => {
    operatorWin?.webContents.send('output:state', st);
    rememberScreens(st);
  },
});

// ---------- service-day reliability ----------
// The screens that are open are remembered, so after a restart (or a crash) they
// come back by themselves. While a screen is open the computer and projector don't sleep.
const SESSION_FILE = () => path.join(app.getPath('userData'), 'session.json');
let closing = false; // SAM Jet is closing: keep the list from before
let restored = false; // nothing is saved until the screens from last time are back
let awake = null;
function rememberScreens(st) {
  const any = st.open.length > 0 || st.stage;
  if (any && awake == null) awake = powerSaveBlocker.start('prevent-display-sleep');
  if (!any && awake != null) { powerSaveBlocker.stop(awake); awake = null; }
  if (closing || !restored) return;
  try { saveJson(SESSION_FILE(), { open: st.open, stage: st.stage, at: Date.now() }); } catch { /* not important */ }
}
function reopenScreens() {
  if (restored) return;
  restored = true;
  let last = null;
  try { last = JSON.parse(fs.readFileSync(SESSION_FILE(), 'utf8')); } catch { /* first start */ }
  if (last && readSettings().reopenScreens !== false) {
    const outputs = outputsFrom(readSettings());
    for (const id of last.open || []) if (outputs.some((o) => o.id === id)) hub.openOutput(id);
  }
  rememberScreens(hub.status());
}

function createOperator() {
  operatorWin = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    title: 'SAM Jet',
    backgroundColor: '#0a0d14',
    icon: path.join(ROOT, 'assets/icon.png'),
    webPreferences: { preload, contextIsolation: true, sandbox: true },
  });
  operatorWin.removeMenu();
  operatorWin.loadFile(path.join(ROOT, 'src/renderer/operator.html'));
  operatorWin.on('closed', () => {
    operatorWin = null;
    closing = true; // the screens closing now is SAM Jet closing, not the team closing them
    hub.closeAll();
  });
  // Open the screens again once the operator window is ready to drive them.
  operatorWin.webContents.once('did-finish-load', () => setTimeout(reopenScreens, 1500));
}

// ---------- songs ----------

// The song library, setlist and CCLI usage log live in one file on this computer.
ipcMain.handle('songs:load', () => {
  try {
    return JSON.parse(fs.readFileSync(SONGS_FILE(), 'utf8'));
  } catch {
    return { songs: [], setlist: [], usage: [] };
  }
});
ipcMain.handle('songs:save', (_e, data) => {
  const file = SONGS_FILE();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Write a copy first so a crash mid-write can't lose the library.
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(data));
  fs.renameSync(`${file}.tmp`, file);
  return true;
});

const readSongFile = (name, buf) => {
  try {
    return { name, song: songFromFile(name, buf) };
  } catch (err) {
    return { name, error: err.message };
  }
};
// Files chosen or dropped in the operator window. PDFs are read there instead.
ipcMain.handle('songs:importFiles', (_e, files) =>
  files.map(({ name, data }) => readSongFile(name, Buffer.from(data)))
);
ipcMain.handle('songs:pickFolder', async () => {
  const res = await dialog.showOpenDialog(operatorWin, { title: 'Choose a folder of songs', properties: ['openDirectory'] });
  if (res.canceled || !res.filePaths[0]) return null;
  return songFilesIn(res.filePaths[0]).map((file) => {
    if (/\.pdf$/i.test(file)) return { name: path.basename(file), pdf: fs.readFileSync(file) };
    return readSongFile(file, fs.readFileSync(file));
  });
});
ipcMain.handle('songs:findEasyWorship', () => findEasyWorship());
ipcMain.handle('songs:importEasyWorship', async (_e, dir) => {
  const pick = (want) => fs.readdirSync(dir).find((f) => f.toLowerCase() === want);
  return easyWorshipSongs(fs.readFileSync(path.join(dir, pick('songs.db'))), fs.readFileSync(path.join(dir, pick('songwords.db'))));
});
ipcMain.handle('songs:pickEasyWorship', async () => {
  const res = await dialog.showOpenDialog(operatorWin, {
    title: 'Choose the EasyWorship folder that holds Songs.db and SongWords.db',
    properties: ['openDirectory'],
  });
  if (res.canceled || !res.filePaths[0]) return null;
  const dir = res.filePaths[0];
  const names = fs.readdirSync(dir).map((f) => f.toLowerCase());
  if (!names.includes('songs.db') || !names.includes('songwords.db')) {
    const inner = findEasyWorshipBelow(dir);
    if (!inner) throw new Error('That folder has no Songs.db and SongWords.db. In EasyWorship 6 or 7 they are in the Databases > Data folder.');
    return inner;
  }
  return dir;
});
function findEasyWorshipBelow(dir, depth = 4) {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return null; }
  if (entries.some((e) => e.name.toLowerCase() === 'songs.db') && entries.some((e) => e.name.toLowerCase() === 'songwords.db')) return dir;
  if (!depth) return null;
  for (const e of entries) if (e.isDirectory()) { const f = findEasyWorshipBelow(path.join(dir, e.name), depth - 1); if (f) return f; }
  return null;
}
ipcMain.handle('songs:exportUsage', async (_e, csv) => {
  const res = await dialog.showSaveDialog(operatorWin, { title: 'Save the song usage log', defaultPath: 'SAM Jet song usage.csv', filters: [{ name: 'CSV', extensions: ['csv'] }] });
  if (res.canceled || !res.filePath) return false;
  fs.writeFileSync(res.filePath, csv);
  return true;
});

// ---------- slide decks ----------

function saveJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(data));
  fs.renameSync(`${file}.tmp`, file);
}
ipcMain.handle('decks:load', () => {
  try {
    return JSON.parse(fs.readFileSync(DECKS_FILE(), 'utf8'));
  } catch {
    return { decks: [] };
  }
});
ipcMain.handle('decks:save', (_e, data) => (saveJson(DECKS_FILE(), data), true));
ipcMain.handle('decks:importPptx', (_e, data) => pptxPages(Buffer.from(data)));
const safeName = (s) => String(s || 'Deck').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'Deck';
ipcMain.handle('decks:exportPptx', async (_e, deck) => {
  const res = await dialog.showSaveDialog(operatorWin, { title: 'Export to PowerPoint', defaultPath: `${safeName(deck.title)}.pptx`, filters: [{ name: 'PowerPoint', extensions: ['pptx'] }] });
  if (res.canceled || !res.filePath) return false;
  fs.writeFileSync(res.filePath, await deckToPptx(deck));
  return true;
});
// PDF: lay every page out in a hidden window, then print it to a file.
ipcMain.handle('decks:exportPdf', async (_e, deck) => {
  const res = await dialog.showSaveDialog(operatorWin, { title: 'Export to PDF', defaultPath: `${safeName(deck.title)}.pdf`, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  if (res.canceled || !res.filePath) return false;
  const win = new BrowserWindow({ show: false, width: 1280, height: 720, webPreferences: { preload, contextIsolation: true, sandbox: true } });
  try {
    await win.loadFile(path.join(ROOT, 'src/renderer/print.html'));
    const ready = new Promise((resolve) => ipcMain.once('print:ready', resolve));
    win.webContents.send('print:deck', { deck, settings: { ...readSettings(), theme: 'full' } });
    await ready;
    const pdf = await win.webContents.printToPDF({ pageSize: { width: 13.333, height: 7.5 }, printBackground: true, margins: { marginType: 'none' } });
    fs.writeFileSync(res.filePath, pdf);
    return true;
  } finally {
    win.destroy();
  }
});

// ---------- Theme Designer ----------

ipcMain.handle('qr:make', async (_e, text) => {
  const QRCode = createRequire(import.meta.url)('qrcode');
  return QRCode.toDataURL(String(text).slice(0, 1000), { margin: 1, width: 800, errorCorrectionLevel: 'M' });
});
ipcMain.handle('themes:export', async (_e, theme) => {
  const res = await dialog.showSaveDialog(operatorWin, { title: 'Export theme', defaultPath: `${safeName(theme.name)}.samjet-theme.json`, filters: [{ name: 'SAM Jet theme', extensions: ['json'] }] });
  if (res.canceled || !res.filePath) return false;
  fs.writeFileSync(res.filePath, JSON.stringify({ samjetTheme: 1, theme }, null, 2));
  return true;
});

// ---------- Content Studio ----------

const STUDIO_FILE = () => path.join(app.getPath('userData'), 'studio.json');
ipcMain.handle('studio:load', () => {
  try {
    return JSON.parse(fs.readFileSync(STUDIO_FILE(), 'utf8'));
  } catch {
    return { transcripts: [], contents: [] };
  }
});
ipcMain.handle('studio:save', (_e, data) => (saveJson(STUDIO_FILE(), data), true));
ipcMain.handle('studio:generate', async (_e, { jobId, request }) => {
  const apiKey = readSettings().anthropicKey;
  if (!apiKey) throw new Error('Add an Anthropic API key in Settings to write with AI.');
  return studioGenerate({ jobId, apiKey, request, onText: (text) => operatorWin?.webContents.send('studio:chunk', { jobId, text }) });
});
ipcMain.handle('studio:cancel', (_e, jobId) => studioCancel(jobId));

// ---------- online Bibles (API.Bible, with the church's own free key) ----------
let apiBible = null;
const onlineBibles = () => (apiBible ||= createApiBible(app.getPath('userData')));
ipcMain.handle('apibible:list', (_e, key) => onlineBibles().list(String(key || readSettings().apiBibleKey || '').trim()));
ipcMain.handle('apibible:passage', (_e, { bibleId, ref }) => {
  const r = { bookIndex: +ref?.bookIndex, chapter: +ref?.chapter, verseStart: +ref?.verseStart, verseEnd: +(ref?.verseEnd ?? ref?.verseStart) };
  return onlineBibles().passage(readSettings().apiBibleKey, String(bibleId), r);
});
ipcMain.handle('apibible:viewed', (_e, token) => onlineBibles().viewed(String(token || '')));
ipcMain.handle('apibible:open', () => shell.openExternal('https://api.bible'));
ipcMain.handle('studio:translateLive', async (_e, { text, language }) => {
  const apiKey = readSettings().anthropicKey;
  if (!apiKey) throw new Error('Add an Anthropic API key in Settings to translate the live words.');
  return translateLive({ apiKey, text, language: String(language).slice(0, 40) });
});
ipcMain.on('output:words', (_e, w) => hub.words(w));
ipcMain.handle('studio:findAllusions', async (_e, { text, recent, context }) => {
  const apiKey = readSettings().anthropicKey;
  if (!apiKey) throw new Error('Add the Anthropic API key in Settings first.');
  return findAllusions({ apiKey, text, recent: Array.isArray(recent) ? recent.map(String) : [], context: String(context || '') });
});
ipcMain.handle('studio:findVerses', async (_e, topic) => {
  const apiKey = readSettings().anthropicKey;
  if (!apiKey) throw new Error('Add an Anthropic API key in Settings to find verses with AI.');
  return findVerses({ apiKey, topic });
});
ipcMain.handle('studio:exportText', async (_e, { title, text }) => {
  const res = await dialog.showSaveDialog(operatorWin, { title: 'Save as text', defaultPath: `${safeName(title)}.txt`, filters: [{ name: 'Text', extensions: ['txt', 'md'] }] });
  if (res.canceled || !res.filePath) return false;
  fs.writeFileSync(res.filePath, text);
  return true;
});
ipcMain.handle('studio:exportPdf', async (_e, { title, html }) => {
  const res = await dialog.showSaveDialog(operatorWin, { title: 'Save as PDF', defaultPath: `${safeName(title)}.pdf`, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  if (res.canceled || !res.filePath) return false;
  const win = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true } });
  try {
    await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    fs.writeFileSync(res.filePath, await win.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { marginType: 'default' } }));
    return true;
  } finally {
    win.destroy();
  }
});

ipcMain.handle('interlinear:load', (_e, book) => {
  if (!Number.isInteger(book) || book < 0 || book > 65) throw new Error('Bad book');
  return JSON.parse(fs.readFileSync(path.join(ROOT, 'data/interlinear', `${book}.json`), 'utf8'));
});
// ---------- prayer requests and questions from phones ----------

const REQUESTS_FILE = () => path.join(app.getPath('userData'), 'requests.json');
function readRequests() {
  try { return JSON.parse(fs.readFileSync(REQUESTS_FILE(), 'utf8')); } catch { return []; }
}
ipcMain.handle('requests:load', () => readRequests());
ipcMain.handle('requests:save', (_e, list) => {
  saveJson(REQUESTS_FILE(), list);
  hub.send('requests', { changed: Date.now() });
  return true;
});

// ---------- sermon recordings ----------

// Audio arrives in pieces every few seconds and is written straight to disk,
// so a crash mid-sermon loses at most the last few seconds.
const RECORDINGS_DIR = () => path.join(app.getPath('documents'), 'SAM Jet recordings');
const recordings = new Map(); // id -> { stream, file }
ipcMain.handle('rec:start', () => {
  fs.mkdirSync(RECORDINGS_DIR(), { recursive: true });
  const d = new Date();
  const two = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}`; // local time
  const file = path.join(RECORDINGS_DIR(), `Sermon ${stamp}.webm`);
  const id = crypto.randomUUID();
  recordings.set(id, { stream: fs.createWriteStream(file), file });
  return { id, file };
});
ipcMain.handle('rec:chunk', (_e, id, data) => {
  const r = recordings.get(id);
  if (r) r.stream.write(Buffer.from(data));
});
ipcMain.handle('rec:stop', (_e, id) => new Promise((resolve) => {
  const r = recordings.get(id);
  if (!r) return resolve(null);
  recordings.delete(id);
  r.stream.end(() => resolve({ file: r.file, bytes: fs.statSync(r.file).size }));
}));
// The sermon library: recordings on disk and the service logs (who preached, verses shown).
const isRecording = (name) => /^Sermon \d{4}-\d{2}-\d{2} \d{2}\.\d{2}\.webm$/.test(String(name));
ipcMain.handle('library:load', () => {
  let recordings = [];
  try { recordings = fs.readdirSync(RECORDINGS_DIR()).filter(isRecording).map((name) => ({ name, size: fs.statSync(path.join(RECORDINGS_DIR(), name)).size })); } catch { /* none yet */ }
  const logs = {};
  try { for (const f of fs.readdirSync(SERVICES_DIR())) if (/^\d{4}-\d{2}-\d{2}\.json$/.test(f)) logs[f.slice(0, 10)] = readDay(f.slice(0, 10)).filter((e) => e.kind === 'caption' || e.kind === 'verse'); } catch { /* none yet */ }
  return { recordings, logs };
});
ipcMain.handle('library:recording', (_e, { name, show }) => {
  if (!isRecording(name)) return false;
  const file = path.join(RECORDINGS_DIR(), name);
  if (!fs.existsSync(file)) return false;
  if (show) shell.showItemInFolder(file);
  else shell.openPath(file);
  return true;
});
ipcMain.handle('rec:folder', () => {
  fs.mkdirSync(RECORDINGS_DIR(), { recursive: true });
  return shell.openPath(RECORDINGS_DIR());
});
app.on('before-quit', () => { closing = true; for (const r of recordings.values()) r.stream.end(); });

// ---------- calendar (announcements) and members' website ----------

// Only when the operator asks: fetch the church calendar's iCal address.
ipcMain.handle('calendar:fetch', async (_e, address) => {
  let url;
  try {
    url = new URL(String(address).trim().replace(/^webcal:/i, 'https:'));
  } catch {
    throw new Error('That is not a web address. In Google Calendar: Settings → your calendar → "Secret address in iCal format".');
  }
  if (!/^https?:$/.test(url.protocol)) throw new Error('The calendar address must start with https://');
  const res = await net.fetch(url.toString(), { headers: { Accept: 'text/calendar' } });
  if (!res.ok) throw new Error(`The calendar could not be fetched (${res.status}). Check the address.`);
  const text = await res.text();
  if (text.length > 5_000_000) throw new Error('That calendar is too large.');
  if (!text.includes('BEGIN:VCALENDAR')) throw new Error('That address did not return a calendar (.ics).');
  return text;
});
ipcMain.handle('calendar:file', async () => {
  const res = await dialog.showOpenDialog(operatorWin, { title: 'Open a calendar file', properties: ['openFile'], filters: [{ name: 'Calendar', extensions: ['ics', 'ical'] }] });
  if (res.canceled || !res.filePaths[0]) return null;
  return fs.readFileSync(res.filePaths[0], 'utf8').slice(0, 5_000_000);
});
// Writes the members' website into a new folder; uploading it is up to the church.
ipcMain.handle('site:export', async (_e, kinds) => {
  const res = await dialog.showOpenDialog(operatorWin, { title: 'Choose where to save the members’ website', properties: ['openDirectory', 'createDirectory'] });
  if (res.canceled || !res.filePaths[0]) return null;
  const dir = path.join(res.filePaths[0], 'SAM Jet members site');
  fs.mkdirSync(dir, { recursive: true });
  let notes = [];
  try {
    notes = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'studio.json'), 'utf8')).contents.filter((c) => c.published).map((c) => ({ title: c.title, kind: c.kind, body: c.body, at: c.publishedAt || c.createdAt }));
  } catch { /* nothing published yet */ }
  const files = buildSite({ church: readSettings().churchName || 'Our church', notes, kinds });
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), content);
  shell.openPath(dir);
  return { dir, pages: notes.length };
});

// ---------- backups ----------

ipcMain.handle('backup:save', async (_e, { includeKeys }) => {
  const res = await dialog.showSaveDialog(operatorWin, { title: 'Back up SAM Jet', defaultPath: `SAM Jet backup ${new Date().toISOString().slice(0, 10)}.json`, filters: [{ name: 'SAM Jet backup', extensions: ['json'] }] });
  if (res.canceled || !res.filePath) return null;
  const backup = makeBackup(app.getPath('userData'), { includeKeys: !!includeKeys });
  fs.writeFileSync(res.filePath, JSON.stringify(backup));
  return checkBackup(backup);
});
ipcMain.handle('backup:pick', async () => {
  const res = await dialog.showOpenDialog(operatorWin, { title: 'Restore SAM Jet from a backup', properties: ['openFile'], filters: [{ name: 'SAM Jet backup', extensions: ['json'] }] });
  if (res.canceled || !res.filePaths[0]) return null;
  const backup = JSON.parse(fs.readFileSync(res.filePaths[0], 'utf8'));
  pendingRestore = backup;
  return { file: path.basename(res.filePaths[0]), ...checkBackup(backup) };
});
// Restoring is a second step, after the operator has seen what the file holds.
let pendingRestore = null;
ipcMain.handle('backup:restore', () => {
  if (!pendingRestore) throw new Error('Choose a backup file first.');
  restoreBackup(app.getPath('userData'), pendingRestore);
  pendingRestore = null;
  app.relaunch();
  app.exit(0);
});
// Why the live connection to Deepgram fails: the same key checked over plain HTTPS.
ipcMain.handle('deepgram:check', async (_e, key) => {
  const k = String(key || readSettings().deepgramKey || '').trim();
  if (!k) return { status: 401 };
  try {
    const res = await net.fetch('https://api.deepgram.com/v1/projects', { headers: { Authorization: `Token ${k}` }, signal: AbortSignal.timeout(10000) });
    return { status: res.status };
  } catch (err) {
    return { error: err.message };
  }
});
// Church setup file: the keys (and online Bibles) for a new install, sent privately to the team.
ipcMain.handle('setup:save', async () => {
  const setup = makeSetup(readSettings());
  if (!setup.settings.deepgramKey) throw new Error('Add the Deepgram key first: there is nothing to share yet.');
  const res = await dialog.showSaveDialog(operatorWin, { title: 'Save the church setup file', defaultPath: 'SAM Jet church setup.json', filters: [{ name: 'SAM Jet church setup', extensions: ['json'] }] });
  if (res.canceled || !res.filePath) return null;
  fs.writeFileSync(res.filePath, JSON.stringify(setup, null, 2));
  return { file: path.basename(res.filePath), keys: Object.keys(setup.settings) };
});
ipcMain.handle('setup:import', async () => {
  const res = await dialog.showOpenDialog(operatorWin, { title: 'Open the church setup file', properties: ['openFile'], filters: [{ name: 'SAM Jet church setup', extensions: ['json'] }] });
  if (res.canceled || !res.filePaths[0]) return null;
  let file;
  try { file = JSON.parse(fs.readFileSync(res.filePaths[0], 'utf8')); } catch { throw new Error('This is not a SAM Jet church setup file.'); }
  const patch = readSetup(file);
  writeSettings(patch);
  hub.settingsChanged();
  return { keys: Object.keys(patch) };
});
ipcMain.handle('backup:folder',() => path.join(app.getPath('userData'), 'backups'));
ipcMain.handle('backup:pickFolder', async () => {
  const res = await dialog.showOpenDialog(operatorWin, { title: 'Where should the daily backup also go?', properties: ['openDirectory', 'createDirectory'] });
  if (res.canceled || !res.filePaths[0]) return null;
  const dir = res.filePaths[0];
  // Put today's backup there straight away, so the church can see it works.
  const today = path.join(app.getPath('userData'), 'backups', `samjet-${new Date().toISOString().slice(0, 10)}.json`);
  try {
    if (!fs.existsSync(today)) writeAuto(app.getPath('userData'));
    fs.copyFileSync(today, path.join(dir, path.basename(today)));
  } catch (err) {
    throw new Error(`SAM Jet can't write to that folder: ${err.message}`);
  }
  writeSettings({ backupFolder: dir });
  return dir;
});

ipcMain.handle('help:load', () => { try { return fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8'); } catch { return ''; } });
ipcMain.handle('lexicon:load', () => JSON.parse(fs.readFileSync(path.join(ROOT, 'data/lexicon/strongs.json'), 'utf8')));
// Bibles that come with SAM Jet are in data/bibles; ones the church imports are
// in userData/bibles, with their own index.json.
const MY_BIBLES = () => path.join(app.getPath('userData'), 'bibles');
const builtInBibles = () => JSON.parse(fs.readFileSync(path.join(BIBLE_DIR, 'index.json'), 'utf8'));
const importedBibles = () => {
  try { return JSON.parse(fs.readFileSync(path.join(MY_BIBLES(), 'index.json'), 'utf8')); } catch { return []; }
};
ipcMain.handle('bibles:list', () => [...builtInBibles(), ...importedBibles().map((b) => ({ ...b, imported: true }))]);
ipcMain.handle('bibles:load', (_e, id) => {
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error('Bad translation id');
  const mine = importedBibles().some((b) => b.id === id);
  return fs.readFileSync(path.join(mine ? MY_BIBLES() : BIBLE_DIR, `${id}.json`), 'utf8');
});

// Importing: read and check the file first, then save it under the name the user confirms.
const pendingBibles = new Map();
ipcMain.handle('bibles:import', async (_e, given) => {
  const res = typeof given === 'string' && given ? { filePaths: [given] } : await dialog.showOpenDialog(operatorWin, {
    title: 'Import a Bible',
    properties: ['openFile'],
    filters: [{ name: 'Bible files', extensions: ['xml', 'osis', 'usfm', 'sfm', 'zip', 'txt', 'bblx', 'bbli', 'mybible', 'sqlite3', 'SQLite3', 'db'] }, { name: 'All files', extensions: ['*'] }],
  });
  if (res.canceled || !res.filePaths[0]) return null;
  const file = res.filePaths[0];
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return { error: 'That file could not be found.' };
  if (fs.statSync(file).size > 200 * 1024 * 1024) return { error: 'That file is too big to be a Bible.' };
  try {
    const bookIndex = (name) => findReferences(`${name} 1:1`, { mode: 'search' })[0]?.bookIndex ?? -1;
    const { format, verses, details } = await readBibleFile(fs.readFileSync(file), bookIndex);
    const kjv = JSON.parse(fs.readFileSync(path.join(BIBLE_DIR, 'KJV.json'), 'utf8'));
    const laid = layoutBible(verses, kjv.books);
    if (laid.filled < 50) return { error: `SAM Jet couldn't find Bible verses in ${path.basename(file)} (read as ${format}).` };
    const taken = [...builtInBibles(), ...importedBibles()].map((b) => b.id);
    const name = (details.name || path.basename(file).replace(/\.[^.]+$/, '')).slice(0, 80);
    let id = String(details.abbreviation || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 10) || suggestId(name, taken);
    if (taken.includes(id)) id = suggestId(id, taken);
    const token = crypto.randomUUID();
    pendingBibles.clear();
    pendingBibles.set(token, laid.books);
    const sample = laid.books[42]?.[2]?.[15] || laid.books[0]?.[0]?.[0] || '';
    return { token, file: path.basename(file), format, name, id, filled: laid.filled, total: laid.total, booksFound: laid.booksFound, joined: laid.joined, sample };
  } catch (err) {
    return { error: `${path.basename(file)} could not be read: ${err.message}` };
  }
});
ipcMain.handle('bibles:saveImport', (_e, { token, id, name }) => {
  const books = pendingBibles.get(token);
  if (!books) throw new Error('Import the file again');
  id = String(id || '').trim();
  if (!/^[A-Za-z0-9_-]{2,10}$/.test(id)) throw new Error('The short name must be 2 to 10 letters or numbers, e.g. NKJV');
  if (builtInBibles().some((b) => b.id.toLowerCase() === id.toLowerCase())) throw new Error(`${id} is already one of SAM Jet's Bibles. Choose another short name.`);
  name = String(name || id).trim().slice(0, 80);
  saveJson(path.join(MY_BIBLES(), `${id}.json`), { id, name, books });
  const index = importedBibles().filter((b) => b.id !== id);
  index.push({ id, name, year: null, license: "Imported by your church: use it as your church's licence allows" });
  saveJson(path.join(MY_BIBLES(), 'index.json'), index);
  pendingBibles.delete(token);
  return { id, name };
});
ipcMain.handle('bibles:remove', (_e, id) => {
  if (!importedBibles().some((b) => b.id === id)) return false;
  saveJson(path.join(MY_BIBLES(), 'index.json'), importedBibles().filter((b) => b.id !== id));
  fs.rmSync(path.join(MY_BIBLES(), `${id}.json`), { force: true });
  return true;
});
ipcMain.handle('settings:get', () => readSettings());
ipcMain.handle('settings:set', (_e, patch) => {
  const next = writeSettings(patch);
  hub.settingsChanged();
  return next;
});
ipcMain.handle('displays:list', () => {
  const primary = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d, i) => ({
    id: d.id,
    label: `${d.label || `Display ${i + 1}`} (${d.size.width}×${d.size.height})${d.id === primary ? ' · this screen' : ''}`,
    primary: d.id === primary,
  }));
});
ipcMain.handle('output:open', (_e, id) => hub.openOutput(id));
ipcMain.handle('output:close', (_e, id) => hub.closeOutput(id));
ipcMain.handle('output:status', () => hub.status());
ipcMain.handle('stage:open', (_e, displayId) => hub.openStage(displayId));
ipcMain.handle('stage:close', () => hub.closeStage());
ipcMain.handle('server:restart', () => hub.startServers());
ipcMain.on('output:timer', (_e, timer) => hub.timer(timer));
ipcMain.on('output:show', (_e, slide) => hub.show(slide));
ipcMain.on('output:alert', (_e, alert) => hub.alert(alert));
ipcMain.on('output:next', (_e, next) => hub.next(next));
ipcMain.on('output:stagemsg', (_e, msg) => hub.stageMessage(msg));

// Pictures and videos for the Media tab. Each file is copied into userData/media,
// named by its contents, and listed in media.json.
const MEDIA_MIME = { mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', flac: 'audio/flac' };
const MEDIA_TYPES = { video: ['mp4', 'webm', 'mov', 'm4v'], image: ['jpg', 'jpeg', 'png', 'gif', 'webp'], audio: ['mp3', 'm4a', 'aac', 'wav', 'ogg', 'flac'] };
async function storeMedia(src) {
  const hash = crypto.createHash('sha1');
  await new Promise((resolve, reject) => fs.createReadStream(src).on('data', (d) => hash.update(d)).on('end', resolve).on('error', reject));
  const name = `${hash.digest('hex').slice(0, 16)}${path.extname(src).toLowerCase()}`;
  fs.mkdirSync(MEDIA_DIR(), { recursive: true });
  const dest = path.join(MEDIA_DIR(), name);
  if (!fs.existsSync(dest)) await fs.promises.copyFile(src, dest);
  return { name, label: path.basename(src), size: fs.statSync(dest).size };
}
ipcMain.handle('media:load', () => {
  try { return JSON.parse(fs.readFileSync(MEDIA_FILE(), 'utf8')); } catch { return { items: [] }; }
});
ipcMain.handle('media:save', (_e, data) => (saveJson(MEDIA_FILE(), data), true));
ipcMain.handle('media:import', async (_e, given) => {
  let files = Array.isArray(given) ? given.filter((f) => typeof f === 'string') : null;
  if (!files?.length) {
    const res = await dialog.showOpenDialog(operatorWin, {
      title: 'Add pictures, videos and music',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Pictures, videos and music', extensions: [...MEDIA_TYPES.video, ...MEDIA_TYPES.image, ...MEDIA_TYPES.audio] }],
    });
    if (res.canceled) return [];
    files = res.filePaths;
  }
  const out = [];
  for (const f of files) {
    const ext = path.extname(f).slice(1).toLowerCase();
    const type = Object.keys(MEDIA_TYPES).find((k) => MEDIA_TYPES[k].includes(ext)) || null;
    if (!type || !fs.existsSync(f) || !fs.statSync(f).isFile()) continue;
    try { out.push({ ...(await storeMedia(f)), type }); } catch (err) { console.warn('Could not add', f, err.message); }
  }
  return out;
});
// A file is removed only when no media item and no theme background uses it any more.
ipcMain.handle('media:forget', (_e, name) => {
  if (!/^[a-f0-9]{16}\.[a-z0-9]{3,4}$/.test(String(name))) return false;
  const usedByTheme = (readSettings().themes || []).some((t) => t.background?.video === name);
  let items = [];
  try { items = JSON.parse(fs.readFileSync(MEDIA_FILE(), 'utf8')).items || []; } catch { /* none */ }
  if (usedByTheme || items.some((i) => i.name === name)) return false;
  fs.rmSync(path.join(MEDIA_DIR(), name), { force: true });
  return true;
});
ipcMain.on('output:media', (_e, ctl) => hub.media(ctl));
ipcMain.on('output:plan', (_e, p) => hub.plan(p));
ipcMain.on('output:quick', (_e, q) => hub.quick(Array.isArray(q) ? q.slice(0, 40) : null));

// ---------- updates ----------
// Asks GitHub for the newest published release. Nothing about the church is sent.
const RELEASES = 'https://github.com/Bigjoecode/samjet/releases';
ipcMain.handle('update:check', async () => {
  const current = app.getVersion();
  // The release's own file first: GitHub's API allows only 60 checks an hour per internet
  // connection, and many churches share one with other people ("GitHub answered 403").
  try {
    const res = await net.fetch(`${RELEASES}/latest/download/latest.yml`, { signal: AbortSignal.timeout(15000) });
    const latest = res.ok ? (await res.text()).match(/^version:\s*['"]?([\d.]+)/m)?.[1] : null;
    if (latest) return { current, latest, newer: isNewer(latest, current), url: `${RELEASES}/tag/v${latest}`, notes: '' };
  } catch { /* try the API below */ }
  try {
    const res = await net.fetch('https://api.github.com/repos/Bigjoecode/samjet/releases/latest', { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'SAM-Jet-update-check' } });
    if (res.status === 404) return { current, latest: null, newer: false };
    if (res.status === 403 || res.status === 429) return { current, error: 'GitHub is busy for this internet connection. Try again in an hour.' };
    if (!res.ok) return { current, error: `GitHub answered ${res.status}` };
    const r = await res.json();
    const latest = String(r.tag_name || '').replace(/^v/, '');
    return { current, latest, newer: isNewer(latest, current), url: String(r.html_url || RELEASES), notes: String(r.body || '').slice(0, 2000) };
  } catch (err) {
    return { current, error: 'No internet connection' };
  }
});
// On Windows the installed app can download and install an update itself.
// On a Mac, unsigned apps can't replace themselves, so the release page opens instead.
const canInstall = () => process.platform === 'win32' && app.isPackaged;
let updateReady = false;
ipcMain.handle('update:mode', () => (canInstall() ? 'install' : 'page'));
ipcMain.handle('update:install', async () => {
  if (!canInstall()) return { manual: true };
  const { autoUpdater } = updater;
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true; // if the team just closes SAM Jet, the update is installed then
  autoUpdater.removeAllListeners('download-progress');
  autoUpdater.on('download-progress', (p) => operatorWin?.webContents.send('update:progress', Math.round(p.percent || 0)));
  try {
    autoUpdater.allowDowngrade = false;
    const found = await autoUpdater.checkForUpdates();
    if (!found?.isUpdateAvailable && !found?.updateInfo) return { manual: true };
    await autoUpdater.downloadUpdate();
    updateReady = true;
    return { ready: true, version: found.updateInfo?.version };
  } catch (err) {
    console.warn('Update download failed:', err.message);
    return { manual: true, error: err.message };
  }
});
ipcMain.handle('update:restart', () => {
  if (!updateReady) return false;
  closing = true;
  updater.autoUpdater.quitAndInstall(true, true); // quietly, then start SAM Jet again
  return true;
});
ipcMain.handle('update:open', (_e, url) => {
  // Only ever the SAM Jet releases page.
  const safe = typeof url === 'string' && url.startsWith(`${RELEASES}/`) ? url : RELEASES;
  shell.openExternal(safe);
});

// ---------- practice sessions (tuning with the pastor's recordings) ----------
const PRACTICE_DIR = () => path.join(app.getPath('userData'), 'practice');
const PRACTICE_ID = /^pr[a-z0-9]{4,20}$/;
ipcMain.handle('practice:save', (_e, s) => {
  if (!s || !PRACTICE_ID.test(String(s.id))) return false;
  saveJson(path.join(PRACTICE_DIR(), `${s.id}.json`), { ...s, lines: (s.lines || []).slice(0, 20000) });
  return true;
});
ipcMain.handle('practice:list', () => {
  try {
    return fs.readdirSync(PRACTICE_DIR()).filter((f) => f.endsWith('.json')).map((f) => {
      try { const s = JSON.parse(fs.readFileSync(path.join(PRACTICE_DIR(), f), 'utf8')); return { id: s.id, name: s.name, startedAt: s.startedAt }; } catch { return null; }
    }).filter(Boolean).sort((a, b) => b.startedAt - a.startedAt);
  } catch { return []; }
});
ipcMain.handle('practice:load', (_e, id) => {
  if (!PRACTICE_ID.test(String(id))) return null;
  try { return JSON.parse(fs.readFileSync(path.join(PRACTICE_DIR(), `${id}.json`), 'utf8')); } catch { return null; }
});
ipcMain.handle('practice:delete', (_e, id) => {
  if (!PRACTICE_ID.test(String(id))) return false;
  fs.rmSync(path.join(PRACTICE_DIR(), `${id}.json`), { force: true });
  return true;
});
ipcMain.handle('practice:exportReport', async (_e, { name, text }) => {
  const res = await dialog.showSaveDialog(operatorWin, { title: 'Save the tuning report', defaultPath: `SAM Jet tuning - ${safeName(name || 'practice')}.txt`, filters: [{ name: 'Text', extensions: ['txt'] }] });
  if (res.canceled || !res.filePath) return false;
  fs.writeFileSync(res.filePath, String(text));
  return true;
});
ipcMain.handle('app:version', () => app.getVersion());

// ---------- service log (for the service report) ----------
// One file a day in userData/services: what went on screen, and when.
const SERVICES_DIR = () => path.join(app.getPath('userData'), 'services');
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const readDay = (day) => {
  try { return JSON.parse(fs.readFileSync(path.join(SERVICES_DIR(), `${day}.json`), 'utf8')); } catch { return []; }
};
function appendLog(day, entry) {
  const list = readDay(day);
  if (list.length >= 5000) return false;
  list.push(entry);
  saveJson(path.join(SERVICES_DIR(), `${day}.json`), list);
  return true;
}
ipcMain.handle('report:log', (_e, { day, entry }) => {
  if (!DAY.test(String(day)) || !entry || typeof entry.kind !== 'string') return false;
  return appendLog(day, entry);
});
// Copying text works even when the window doesn't have focus.
ipcMain.handle('clipboard:text', (_e, text) => { clipboard.writeText(String(text).slice(0, 200000)); return true; });
ipcMain.handle('ushers:save', (_e, d) => {
  const entry = { kind: 'attendance', at: Date.now(), ...normalizeAttendance(d) };
  appendLog(dayKey(), entry);
  return entry;
});

// ---------- the screen as a picture (for WhatsApp, Instagram, flyers) ----------
// Draws the slide with the first output's look in a hidden 1920 x 1080 window.
ipcMain.handle('capture:slide', async (_e, { slide, save }) => {
  const settings = publicSettings(readSettings());
  const main = outputsFrom(readSettings())[0];
  // A see-through livestream theme would come out empty: use the full-screen look instead.
  const theme = findTheme(settings.themes, slide?.kind === 'lyrics' && main.lyricsThemeId ? main.lyricsThemeId : main.themeId);
  if (theme.background.type === 'transparent') settings.outputs = settings.outputs.map((o, i) => (i ? o : { ...o, themeId: 'full', lyricsThemeId: '' }));
  settings.outputs = settings.outputs.map((o, i) => (i ? o : { ...o, shows: 'all' }));
  const win = new BrowserWindow({ show: false, frame: false, width: 1920, height: 1080, useContentSize: true, webPreferences: { offscreen: true, zoomFactor: 1, preload, contextIsolation: true, sandbox: true } });
  try {
    win.setContentSize(1920, 1080);
    await win.loadFile(path.join(ROOT, 'src/renderer/output.html'), { query: { output: main.id } });
    win.webContents.send('output:settings', settings);
    win.webContents.send('output:show', slide || { kind: 'blank' });
    await new Promise((r) => setTimeout(r, 900)); // fonts, pictures and fitting the words
    // Exactly 1920 x 1080, whatever this computer's display scaling is.
    let image = await win.webContents.capturePage();
    const size = image.getSize();
    if (size.width !== 1920 || size.height !== 1080) image = image.resize({ width: 1920, height: 1080, quality: 'best' });
    if (!save) {
      clipboard.writeImage(image);
      return { copied: true };
    }
    const name = String(slide?.reference || slide?.title || 'SAM Jet').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 60) || 'SAM Jet';
    const res = await dialog.showSaveDialog(operatorWin, { title: 'Save the picture', defaultPath: path.join(app.getPath('pictures'), `${name}.png`), filters: [{ name: 'PNG picture', extensions: ['png'] }] });
    if (res.canceled || !res.filePath) return null;
    fs.writeFileSync(res.filePath, image.toPNG());
    return { saved: res.filePath };
  } finally {
    win.destroy();
  }
});
ipcMain.handle('report:days', () => {
  try { return fs.readdirSync(SERVICES_DIR()).map((f) => f.replace(/\.json$/, '')).filter((d) => DAY.test(d)).sort().reverse(); } catch { return []; }
});
ipcMain.handle('report:load', (_e, day) => (DAY.test(String(day)) ? readDay(day) : []));
ipcMain.handle('report:delete', (_e, day) => {
  if (!DAY.test(String(day))) return false;
  fs.rmSync(path.join(SERVICES_DIR(), `${day}.json`), { force: true });
  return true;
});

ipcMain.handle('media:pick', async () => {
  const res = await dialog.showOpenDialog(operatorWin, { title: 'Choose a background video', properties: ['openFile'], filters: [{ name: 'Video', extensions: ['mp4', 'webm', 'mov', 'm4v'] }] });
  if (res.canceled || !res.filePaths[0]) return null;
  const src = res.filePaths[0];
  // Name the copy by its contents, so the same video is only stored once.
  const hash = crypto.createHash('sha1');
  await new Promise((resolve, reject) => fs.createReadStream(src).on('data', (d) => hash.update(d)).on('end', resolve).on('error', reject));
  const name = `${hash.digest('hex').slice(0, 16)}${path.extname(src).toLowerCase()}`;
  fs.mkdirSync(MEDIA_DIR(), { recursive: true });
  const dest = path.join(MEDIA_DIR(), name);
  if (!fs.existsSync(dest)) await fs.promises.copyFile(src, dest);
  return { name, label: path.basename(src), size: fs.statSync(dest).size };
});

app.whenReady().then(async () => {
  protocol.handle('samjet-media', (req) => {
    const name = decodeURIComponent(new URL(req.url).pathname.replace(/^\//, ''));
    if (!/^[a-f0-9]{16}\.(mp4|webm|mov|m4v|jpg|jpeg|png|gif|webp|mp3|m4a|aac|wav|ogg|flac)$/.test(name)) return new Response('Not found', { status: 404 });
    const file = path.join(MEDIA_DIR(), name);
    if (!fs.existsSync(file)) return new Response('Not found', { status: 404 });
    // With its size and byte ranges, so players know the length and can seek.
    const size = fs.statSync(file).size;
    const type = MEDIA_MIME[name.split('.').pop()];
    const range = req.headers.get('range')?.match(/bytes=(\d*)-(\d*)/);
    if (range && size) {
      const start = range[1] ? +range[1] : Math.max(0, size - +range[2]);
      const end = range[1] && range[2] ? Math.min(+range[2], size - 1) : size - 1;
      if (start >= size || start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
      return new Response(Readable.toWeb(fs.createReadStream(file, { start, end })), { status: 206, headers: { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Accept-Ranges': 'bytes', 'Content-Length': String(end - start + 1) } });
    }
    return new Response(Readable.toWeb(fs.createReadStream(file)), { status: 200, headers: { 'Content-Type': type, 'Content-Length': String(size), 'Accept-Ranges': 'bytes' } });
  });
  if (process.platform === 'darwin') await systemPreferences.askForMediaAccess('microphone').catch(() => {});
  // Allow the microphone for live transcription; nothing else.
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'));
  createOperator();
  // A PIN protects remote control from other devices on the church network.
  if (!/^\d{4,8}$/.test(String(readSettings().server?.pin || ''))) {
    writeSettings({ server: { ...DEFAULT_SETTINGS.server, ...(readSettings().server || {}), pin: String(crypto.randomInt(1000, 10000)) } });
  }
  // One automatic backup a day; the newest 14 are kept.
  try {
    const file = writeAuto(app.getPath('userData'));
    // A copy in a folder the church chooses (a USB stick, OneDrive or Google Drive folder).
    const extra = readSettings().backupFolder;
    if (file && extra && fs.existsSync(extra)) fs.copyFileSync(file, path.join(extra, path.basename(file)));
  } catch (err) { console.warn('Automatic backup failed:', err.message); }
  hub.startServers().then((r) => r.errors.length && console.warn(r.errors.join('; ')));
  screen.on('display-added', () => operatorWin?.webContents.send('displays:changed'));
  screen.on('display-removed', () => operatorWin?.webContents.send('displays:changed'));
});

app.on('window-all-closed', () => app.quit());
