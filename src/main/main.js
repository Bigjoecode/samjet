// SAM Jet main process: windows, displays, settings and Bible files.
import { app, BrowserWindow, dialog, ipcMain, screen, session, systemPreferences } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deckToPptx, easyWorshipSongs, findEasyWorship, pptxPages, songFilesIn, songFromFile } from './importers.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const BIBLE_DIR = path.join(ROOT, 'data/bibles');
const SETTINGS_FILE = () => path.join(app.getPath('userData'), 'settings.json');
const SONGS_FILE = () => path.join(app.getPath('userData'), 'songs.json');
const DECKS_FILE = () => path.join(app.getPath('userData'), 'decks.json');

const DEFAULT_SETTINGS = {
  translation: 'KJV',
  deepgramKey: '',
  autoMode: false,
  autoThreshold: 90,
  theme: 'full', // 'full' | 'lower-third' | 'green'
  fontScale: 1,
  outputDisplayId: null,
  timerLook: {}, // see DEFAULT_LOOK in src/shared/timer.js
  runOrder: [], // [{ name, seconds }]
};

let operatorWin = null;
let outputWin = null;
let stageWin = null; // timer-only stage monitor
let lastSlide = null;
let lastTimer = null;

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
    if (outputWin) outputWin.close();
    if (stageWin) stageWin.close();
  });
}

function pickDisplay(id) {
  const displays = screen.getAllDisplays();
  return (
    displays.find((d) => d.id === id) ||
    displays.find((d) => d.id !== screen.getPrimaryDisplay().id) ||
    screen.getPrimaryDisplay()
  );
}

function openOutput(displayId) {
  const display = pickDisplay(displayId);
  const external = display.id !== screen.getPrimaryDisplay().id;
  if (outputWin) {
    outputWin.setBounds(display.bounds);
    outputWin.setFullScreen(external);
    outputWin.show();
    return;
  }
  outputWin = new BrowserWindow({
    ...(external ? display.bounds : { width: 960, height: 540, x: display.bounds.x + 60, y: display.bounds.y + 60 }),
    fullscreen: external,
    frame: !external,
    title: 'SAM Jet Output',
    backgroundColor: '#000000',
    webPreferences: { preload, contextIsolation: true, sandbox: true },
  });
  outputWin.removeMenu();
  outputWin.loadFile(path.join(ROOT, 'src/renderer/output.html'));
  outputWin.webContents.on('did-finish-load', () => {
    outputWin.webContents.send('output:settings', readSettings());
    if (lastSlide) outputWin.webContents.send('output:show', lastSlide);
    if (lastTimer) outputWin.webContents.send('output:timer', lastTimer);
  });
  outputWin.on('closed', () => {
    outputWin = null;
    operatorWin?.webContents.send('output:state', { open: false });
  });
  operatorWin?.webContents.send('output:state', { open: true });
}

// A second screen that shows only the timer, for a stage monitor facing the preacher.
function openStage(displayId) {
  const display = pickDisplay(displayId);
  const external = display.id !== screen.getPrimaryDisplay().id;
  if (stageWin) {
    stageWin.setFullScreen(false);
    stageWin.setBounds(external ? display.bounds : { width: 640, height: 360, x: display.bounds.x + 100, y: display.bounds.y + 100 });
    stageWin.setFullScreen(external);
    stageWin.show();
    return;
  }
  stageWin = new BrowserWindow({
    ...(external ? display.bounds : { width: 640, height: 360, x: display.bounds.x + 100, y: display.bounds.y + 100 }),
    fullscreen: external,
    frame: !external,
    title: 'SAM Jet Stage Timer',
    backgroundColor: '#000000',
    webPreferences: { preload, contextIsolation: true, sandbox: true },
  });
  stageWin.removeMenu();
  stageWin.loadFile(path.join(ROOT, 'src/renderer/output.html'), { query: { role: 'stage' } });
  stageWin.webContents.on('did-finish-load', () => {
    stageWin.webContents.send('output:settings', readSettings());
    if (lastTimer) stageWin.webContents.send('output:timer', lastTimer);
  });
  stageWin.on('closed', () => {
    stageWin = null;
    operatorWin?.webContents.send('stage:state', { open: false });
  });
  operatorWin?.webContents.send('stage:state', { open: true });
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

ipcMain.handle('bibles:list', () => JSON.parse(fs.readFileSync(path.join(BIBLE_DIR, 'index.json'), 'utf8')));
ipcMain.handle('bibles:load', (_e, id) => {
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error('Bad translation id');
  return fs.readFileSync(path.join(BIBLE_DIR, `${id}.json`), 'utf8');
});
ipcMain.handle('settings:get', () => readSettings());
ipcMain.handle('settings:set', (_e, patch) => {
  const next = writeSettings(patch);
  outputWin?.webContents.send('output:settings', next);
  stageWin?.webContents.send('output:settings', next);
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
ipcMain.handle('output:open', (_e, displayId) => openOutput(displayId));
ipcMain.handle('output:close', () => outputWin?.close());
ipcMain.handle('stage:open', (_e, displayId) => openStage(displayId));
ipcMain.handle('stage:close', () => stageWin?.close());
ipcMain.on('output:timer', (_e, timer) => {
  lastTimer = timer;
  outputWin?.webContents.send('output:timer', timer);
  stageWin?.webContents.send('output:timer', timer);
});
ipcMain.on('output:show', (_e, slide) => {
  lastSlide = slide;
  outputWin?.webContents.send('output:show', slide);
});

app.whenReady().then(async () => {
  if (process.platform === 'darwin') await systemPreferences.askForMediaAccess('microphone').catch(() => {});
  // Allow the microphone for live transcription; nothing else.
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'));
  createOperator();
  screen.on('display-added', () => operatorWin?.webContents.send('displays:changed'));
  screen.on('display-removed', () => operatorWin?.webContents.send('displays:changed'));
});

app.on('window-all-closed', () => app.quit());
