// SAM Jet main process: windows, displays, settings and Bible files.
import { app, BrowserWindow, ipcMain, screen, session, systemPreferences } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const BIBLE_DIR = path.join(ROOT, 'data/bibles');
const SETTINGS_FILE = () => path.join(app.getPath('userData'), 'settings.json');

const DEFAULT_SETTINGS = {
  translation: 'KJV',
  deepgramKey: '',
  autoMode: false,
  autoThreshold: 90,
  theme: 'full', // 'full' | 'lower-third' | 'green'
  fontScale: 1,
  outputDisplayId: null,
};

let operatorWin = null;
let outputWin = null;
let lastSlide = null;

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
  });
  outputWin.on('closed', () => {
    outputWin = null;
    operatorWin?.webContents.send('output:state', { open: false });
  });
  operatorWin?.webContents.send('output:state', { open: true });
}

ipcMain.handle('bibles:list', () => JSON.parse(fs.readFileSync(path.join(BIBLE_DIR, 'index.json'), 'utf8')));
ipcMain.handle('bibles:load', (_e, id) => {
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error('Bad translation id');
  return fs.readFileSync(path.join(BIBLE_DIR, `${id}.json`), 'utf8');
});
ipcMain.handle('settings:get', () => readSettings());
ipcMain.handle('settings:set', (_e, patch) => {
  const next = writeSettings(patch);
  outputWin?.webContents.send('output:settings', next);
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
