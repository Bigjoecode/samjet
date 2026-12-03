// Backups: everything a church builds up in SAM Jet (songs, setlists, decks,
// themes, transcripts, sermon notes, settings) in one file. Background videos
// in the media folder are not included; they are usually large and can be
// chosen again.
import fs from 'node:fs';
import path from 'node:path';

const FILES = ['settings.json', 'songs.json', 'decks.json', 'studio.json'];
const SECRET_KEYS = ['deepgramKey', 'anthropicKey', 'apiBibleKey'];

export function makeBackup(userData, { includeKeys = false } = {}) {
  const data = {};
  for (const f of FILES) {
    try {
      data[f] = JSON.parse(fs.readFileSync(path.join(userData, f), 'utf8'));
    } catch {
      /* not created yet */
    }
  }
  if (!includeKeys && data['settings.json']) for (const k of SECRET_KEYS) delete data['settings.json'][k];
  return { samjetBackup: 1, createdAt: new Date().toISOString(), files: data };
}

// A church setup file: the keys and online Bibles only, to send privately to the media team so a
// new install is ready at once. The keys are never in the public download.
const SETUP_KEYS = [...SECRET_KEYS, 'onlineBibles', 'onlineTranslation'];

export function makeSetup(settings) {
  const s = {};
  for (const k of SETUP_KEYS) if (settings[k] != null && settings[k] !== '' && !(Array.isArray(settings[k]) && !settings[k].length)) s[k] = settings[k];
  return { samjetSetup: 1, createdAt: new Date().toISOString(), settings: s };
}

/** The settings to merge from a church setup file (only the known ones, only filled in). */
export function readSetup(file) {
  if (!file || file.samjetSetup !== 1 || typeof file.settings !== 'object' || !file.settings) throw new Error('This is not a SAM Jet church setup file.');
  const patch = {};
  for (const k of SECRET_KEYS) if (typeof file.settings[k] === 'string' && file.settings[k].trim()) patch[k] = file.settings[k].trim();
  if (Array.isArray(file.settings.onlineBibles)) {
    patch.onlineBibles = file.settings.onlineBibles.filter((b) => b && typeof b.id === 'string').map((b) => ({ id: b.id, abbr: String(b.abbr || ''), name: String(b.name || '') }));
    if (typeof file.settings.onlineTranslation === 'string') patch.onlineTranslation = file.settings.onlineTranslation;
  }
  if (!Object.keys(patch).length) throw new Error('This setup file has no keys in it.');
  return patch;
}

/** Checks a backup file before anything is overwritten. Returns a short summary. */
export function checkBackup(backup) {
  if (!backup || backup.samjetBackup !== 1 || typeof backup.files !== 'object') throw new Error('This is not a SAM Jet backup file.');
  const f = backup.files;
  return {
    createdAt: backup.createdAt,
    songs: f['songs.json']?.songs?.length || 0,
    decks: f['decks.json']?.decks?.length || 0,
    themes: f['settings.json']?.themes?.length || 0,
    transcripts: f['studio.json']?.transcripts?.length || 0,
    contents: f['studio.json']?.contents?.length || 0,
  };
}

/** Writes a backup over the current data. API keys already on this computer are kept if the backup has none. */
export function restoreBackup(userData, backup) {
  checkBackup(backup);
  const current = (() => {
    try { return JSON.parse(fs.readFileSync(path.join(userData, 'settings.json'), 'utf8')); } catch { return {}; }
  })();
  // Keep a copy of what is being replaced, just in case.
  writeAuto(userData, 'before-restore');
  for (const f of FILES) {
    let content = backup.files[f];
    if (content === undefined) continue;
    if (f === 'settings.json') for (const k of SECRET_KEYS) if (!content[k] && current[k]) content = { ...content, [k]: current[k] };
    fs.writeFileSync(path.join(userData, `${f}.tmp`), JSON.stringify(content, null, f === 'settings.json' ? 2 : 0));
    fs.renameSync(path.join(userData, `${f}.tmp`), path.join(userData, f));
  }
}

/** One automatic backup per day in userData/backups, keeping the newest 14. Keys are left out. */
export function writeAuto(userData, label = new Date().toISOString().slice(0, 10)) {
  const dir = path.join(userData, 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `samjet-${label}.json`);
  if (label !== 'before-restore' && fs.existsSync(file)) return null;
  fs.writeFileSync(file, JSON.stringify(makeBackup(userData)));
  const old = fs.readdirSync(dir).filter((f) => /^samjet-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().reverse().slice(14);
  for (const f of old) fs.unlinkSync(path.join(dir, f));
  return file;
}
