import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkBackup, makeBackup, makeSetup, readSetup, restoreBackup, writeAuto } from '../src/main/backup.js';

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'samjet-backup-'));
}

test('a backup holds the library but not the API keys, unless asked', () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ deepgramKey: 'dg-secret', anthropicKey: 'sk-secret', themes: [{ id: 't1' }] }));
  fs.writeFileSync(path.join(dir, 'songs.json'), JSON.stringify({ songs: [{ id: 's1' }, { id: 's2' }] }));
  const b = makeBackup(dir);
  assert.equal(b.files['settings.json'].deepgramKey, undefined);
  assert.equal(b.files['settings.json'].anthropicKey, undefined);
  assert.deepEqual(checkBackup(b), { createdAt: b.createdAt, songs: 2, decks: 0, themes: 1, transcripts: 0, contents: 0 });
  assert.equal(makeBackup(dir, { includeKeys: true }).files['settings.json'].deepgramKey, 'dg-secret');
  assert.throws(() => checkBackup({ hello: 1 }), /not a SAM Jet backup/);
});

test('restoring replaces the library, keeps this computer’s keys, and saves what it replaced', () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ deepgramKey: 'dg-here', themes: [] }));
  fs.writeFileSync(path.join(dir, 'songs.json'), JSON.stringify({ songs: [] }));
  const backup = { samjetBackup: 1, createdAt: '2026-11-01T00:00:00Z', files: { 'settings.json': { themes: [{ id: 'old' }] }, 'songs.json': { songs: [{ id: 'restored' }] } } };
  restoreBackup(dir, backup);
  const settings = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8'));
  assert.equal(settings.deepgramKey, 'dg-here');
  assert.equal(settings.themes[0].id, 'old');
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'songs.json'), 'utf8')).songs[0].id, 'restored');
  assert.ok(fs.existsSync(path.join(dir, 'backups', 'samjet-before-restore.json')));
});

test('automatic backups: one a day, newest 14 kept', () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, 'songs.json'), JSON.stringify({ songs: [] }));
  for (let d = 1; d <= 16; d++) writeAuto(dir, `2026-11-${String(d).padStart(2, '0')}`);
  assert.equal(writeAuto(dir, '2026-11-16'), null); // already done today
  const files = fs.readdirSync(path.join(dir, 'backups')).sort();
  assert.equal(files.length, 14);
  assert.equal(files[0], 'samjet-2026-11-03.json');
});

test('church setup file carries only the keys and online Bibles', () => {
  const file = JSON.parse(JSON.stringify(makeSetup({
    deepgramKey: 'dg', anthropicKey: '', apiBibleKey: 'ab',
    onlineBibles: [{ id: 'x', abbr: 'AMP', name: 'Amplified' }], onlineTranslation: 'x', theme: 't', autoMode: true,
  })));
  assert.deepEqual(Object.keys(file.settings), ['deepgramKey', 'apiBibleKey', 'onlineBibles', 'onlineTranslation']);
  assert.deepEqual(readSetup(file), { deepgramKey: 'dg', apiBibleKey: 'ab', onlineBibles: [{ id: 'x', abbr: 'AMP', name: 'Amplified' }], onlineTranslation: 'x' });
});

test('church setup file: other files and empty ones are refused', () => {
  assert.throws(() => readSetup({ samjetBackup: 1, files: {} }), /not a SAM Jet church setup/);
  assert.throws(() => readSetup({ samjetSetup: 1, settings: { theme: 'x', deepgramKey: '  ' } }), /no keys/);
});
