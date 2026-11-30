// API.Bible requests, made from the main process so the church's key never reaches a web page.
// Passages are kept on this computer for up to 30 days (API.Bible's rule for cached text),
// so a verse shown twice costs one request. Each time a passage is shown, its FUMS token is
// reported to API.Bible (their fair-use counting, which the publishers' licences rely on).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { passageId, splitVerses } from '../shared/api-bible.js';

const BASE = 'https://rest.api.bible/v1';
const KEEP_MS = 30 * 24 * 3600 * 1000;
const MAX_ENTRIES = 5000;
const sessionId = crypto.randomUUID();

export function createApiBible(userData) {
  const file = path.join(userData, 'api-bible-cache.json');
  let cache = null;
  const load = () => {
    if (cache) return cache;
    try { cache = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { cache = {}; }
    cache.deviceId ||= crypto.randomUUID();
    cache.passages ||= {};
    const now = Date.now();
    for (const [k, v] of Object.entries(cache.passages)) if (!(now - v.at < KEEP_MS)) delete cache.passages[k];
    return cache;
  };
  let saveTimer = null;
  const save = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      const entries = Object.entries(cache.passages).sort((a, b) => b[1].at - a[1].at).slice(0, MAX_ENTRIES);
      cache.passages = Object.fromEntries(entries);
      try { fs.writeFileSync(file, JSON.stringify(cache)); } catch { /* the cache is only a saving */ }
    }, 1000);
  };

  async function get(key, url) {
    if (!key) throw new Error('Add your API.Bible key in Settings → Online Bibles first');
    const res = await fetch(`${BASE}${url}`, { headers: { 'api-key': key }, signal: AbortSignal.timeout(8000) });
    if (res.status === 401 || res.status === 403) throw new Error('API.Bible did not accept the key, or this Bible is not on your plan');
    if (res.status === 429) throw new Error('API.Bible: this month’s free requests are used up');
    if (!res.ok) throw new Error(`API.Bible answered ${res.status}`);
    return res.json();
  }

  return {
    /** The Bibles this key can use: [{ id, abbreviation, abbreviationLocal, name, language }]. */
    async list(key) {
      const out = await get(key, '/bibles');
      return (out.data || []).map((b) => ({
        id: b.id,
        abbreviation: b.abbreviation,
        abbreviationLocal: b.abbreviationLocal,
        name: b.nameLocal || b.name,
        language: b.language?.name || '',
      }));
    },
    /** A passage: { verses: [{ n, text }], copyright, fumsToken }. */
    async passage(key, bibleId, ref) {
      const pid = passageId(ref);
      if (!pid || !/^[\w-]+$/.test(String(bibleId))) return null;
      const c = load();
      const k = `${bibleId}:${pid}`;
      if (c.passages[k]) return c.passages[k];
      const q = 'content-type=text&include-notes=false&include-titles=false&include-chapter-numbers=false&include-verse-numbers=true&include-verse-spans=false';
      const out = await get(key, `/bibles/${encodeURIComponent(bibleId)}/passages/${encodeURIComponent(pid)}?${q}`);
      const verses = splitVerses(out.data?.content, ref.verseStart, ref.verseEnd ?? ref.verseStart);
      if (!verses.length) return null;
      const entry = { verses, copyright: String(out.data?.copyright || '').trim(), fumsToken: out.meta?.fumsToken || '', at: Date.now() };
      c.passages[k] = entry;
      save();
      return entry;
    },
    /** Tell API.Bible a passage was shown (FUMS). Failures don't matter to the service. */
    viewed(token) {
      if (!token) return;
      const c = load();
      const url = `https://fums.api.bible/f3?t=${encodeURIComponent(token)}&dId=${encodeURIComponent(c.deviceId)}&sId=${encodeURIComponent(sessionId)}`;
      fetch(url, { signal: AbortSignal.timeout(8000) }).catch(() => {});
    },
  };
}
