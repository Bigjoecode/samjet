import { search, storySearch, getPassage, stepPassage, splitPassage, verseCounts, chapterPassage, BOOKS } from '../shared/bible.js';
import { findReferences, pendingContext, settledReferences } from '../shared/reference-parser.js';
import { tokens as quoteTokens } from '../shared/scripture-matcher.js';
import { voiceCommands, findTranslation } from '../shared/voice-commands.js';
import { namesMatch, shortName } from '../shared/api-bible.js';
import { suggestExcerpts } from '../shared/excerpts.js';
import { renderSlide } from './slide.js';
import { Transcriber } from './transcriber.js';
import { initSongs } from './songs-view.js';
import { initSlides } from './slides-view.js';
import { initMedia } from './media-view.js';
import { initReport } from './report-view.js';
import { initLibrary } from './library-view.js';
import { initPractice } from './practice-view.js';
import { makeResizable } from './resize.js';
import { guideHtml, guideSections, searchGuide } from '../shared/guide.js';
import { dayKey, isRepeat } from '../shared/service-report.js';
import { DEFAULT_QUICK, quickSlide } from '../shared/announce.js';
import { createChunker, LIVE_LANGUAGES } from '../shared/live-words.js';
import { initOutputs } from './outputs-view.js';
import { initDesigner } from './theme-designer.js';
import { initWordStudy } from './word-study.js';
import { initStudio } from './studio-view.js';
import { initPlan } from './plan-view.js';
import { BUILT_IN, findTheme, outputsFrom } from '../shared/themes.js';
import { renderTimer } from './timer-view.js';
import { DEFAULT_LOOK, adjust, newTimer, nextPart, parseRunOrder, pause, resume, startPart, stop, timerView } from '../shared/timer.js';

const api = window.samjet;
const $ = (id) => document.getElementById(id);

const state = {
  settings: await api.getSettings(),
  translations: [],
  bibles: new Map(),
  bible: null,
  counts: null,
  mode: 'ref', // search by reference or by words
  results: [],
  selected: -1,
  chapter: null, // the chapter shown in the passage list
  sel: null, // { start, end } verses selected in it
  anchor: null, // first verse of a shift-click range
  enterArmed: null, // reference previewed by the first Enter; a second Enter sends it live
  preview: null,
  live: { kind: 'blank' },
  beforeBlack: null,
  liveLink: false, // when on, anything previewed goes straight to the screen
  history: [],
  queue: [],
  detections: [],
  excerpts: [],
  transcriptLines: [],
  lastRef: null,
  online: null, // the online Bible (API.Bible) the words on screen come from, or null
  transcriber: null,
  outputOpen: false,
  stageOpen: false,
  alert: null,
  prevFinal: '',
  matchSeq: 0,
};
state.look = { ...DEFAULT_LOOK, ...state.settings.timerLook };
state.timer = newTimer(state.settings.runOrder || []);

let songs = null; // the Songs tab, set up once the page has loaded
let slides = null; // the Slides tab
let words = null; // the Word study tab
let studio = null; // Content Studio
let plan = null; // Service plan
let media = null; // the Media tab

// ---------- tabs ----------

function showTab(name) {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.view === name));
  document.querySelectorAll('.view').forEach((v) => (v.hidden = v.id !== `view-${name}`));
  // Pictures of slides drawn while a tab was hidden had no size: draw them again now it shows.
  requestAnimationFrame(() => {
    if (name === 'slides') slides?.refresh();
    if (name === 'songs') songs?.refresh();
  });
}
document.querySelectorAll('.tab').forEach((tab) => tab.addEventListener('click', () => showTab(tab.dataset.view)));
const onScriptures = () => !$('view-scriptures').hidden;
const onSongs = () => !$('view-songs').hidden;
const onSlides = () => !$('view-slides').hidden;
const onMedia = () => !$('view-media').hidden;

// ---------- Bible ----------

async function loadBible(id) {
  if (!state.bibles.has(id)) state.bibles.set(id, await api.loadBible(id));
  return state.bibles.get(id);
}

async function useTranslation(id) {
  state.bible = await loadBible(id);
  state.counts = verseCounts(state.bible);
  // Build the story-search index while nothing is happening, so the first story search is instant.
  const bible = state.bible;
  (window.requestIdleCallback || setTimeout)(() => storySearch(bible, 'grace'), { timeout: 5000 });
  $('translation').value = id;
  await api.setSettings({ translation: id });
  indexForMatching(id).then(() => indexForMatching('KJV'));
  // Re-render anything showing scripture in the new translation.
  const swap = (p) => (p && p.kind === 'verse' ? getPassage(state.bible, p) : p);
  setPreview(swap(state.preview), { fromSwap: true });
  if (state.live.kind === 'verse') goLive(swap(state.live), { quiet: true });
  state.queue = state.queue.map(swap);
  renderQueue();
  if (state.chapter) showChapter(state.chapter.bookIndex, state.chapter.chapter);
  if (state.mode === 'words') runSearch();
}

// Quoted-scripture matching runs in a worker. It searches the chosen translation
// and the KJV, which many preachers quote from memory.
const matcher = new Worker(new URL('./matcher-worker.js', import.meta.url), { type: 'module' });
const indexed = new Set();
async function indexForMatching(id) {
  if (indexed.has(id)) return;
  indexed.add(id);
  matcher.postMessage({ type: 'index', bible: await loadBible(id) });
}
const liveSeqs = new Set(); // matches asked for while the words were still coming in
matcher.onmessage = ({ data }) => {
  if (data.type !== 'matches') return;
  const interim = liveSeqs.delete(data.seq);
  for (const m of data.matches) onDetected(interim ? { ...m, interim: true } : m);
};

async function fillTranslations() {
  state.translations = await api.listBibles();
  const online = state.settings.onlineBibles || [];
  $('translation').innerHTML = state.translations.map((t) => `<option value="${t.id}" title="${esc(t.name)}">${t.id}</option>`).join('') +
    (online.length ? `<optgroup label="Online (API.Bible)">${online.map((b) => `<option value="online:${esc(b.id)}" title="${esc(b.name)}">${esc(b.abbr)}</option>`).join('')}</optgroup>` : '');
  if (state.online && !online.some((b) => b.id === state.online.id)) state.online = null;
  if (state.bible) $('translation').value = state.online ? `online:${state.online.id}` : state.bible.id;
  showOnlineCredit();
  $('secondTranslation').innerHTML = '<option value="">None</option>' + state.translations.map((t) => `<option value="${t.id}">${t.id} · ${esc(t.name)}</option>`).join('');
  $('secondTranslation').value = state.settings.secondTranslation || '';
  renderMyBibles();
}
async function initBibles() {
  await fillTranslations();
  const id = state.translations.some((t) => t.id === state.settings.translation) ? state.settings.translation : 'KJV';
  state.online = (state.settings.onlineBibles || []).find((b) => b.id === state.settings.onlineTranslation) || null;
  await useTranslation(id);
  if (state.online) $('translation').value = `online:${state.online.id}`;
  showOnlineCredit();
  if (!state.chapter) showChapter(42, 3); // John 3 to start with
}
$('translation').onchange = (e) => {
  const v = e.target.value;
  if (v.startsWith('online:')) useOnline(v.slice(7));
  else { useOnline(null); useTranslation(v); }
};

// ---------- online Bibles (API.Bible) ----------
// The words on screen come from the online Bible; search, listening and the chapter list
// keep using the Bible on this computer. A verse not yet kept on this computer is fetched
// (well under a second on a normal connection); if the internet is slow, the local
// translation goes up first and the online words replace it when they arrive.
function useOnline(id) {
  const b = id ? (state.settings.onlineBibles || []).find((x) => x.id === id) : null;
  if ((state.online?.id || null) === (b?.id || null)) return;
  state.online = b;
  api.setSettings({ onlineTranslation: b?.id || '' }).then((s) => { state.settings = s; });
  $('translation').value = b ? `online:${b.id}` : state.bible.id;
  showOnlineCredit();
  if (state.live.kind === 'verse') {
    const local = getPassage(state.bible, state.live);
    if (local) goLive({ ...local, part: state.live.part }, { quiet: true });
  }
}
function showOnlineCredit(copyright = '') {
  const el = $('apiBibleCredit');
  el.hidden = !state.online;
  el.title = copyright || 'Bible text from API.Bible (American Bible Society). Click to open api.bible.';
}
$('apiBibleCredit').onclick = (e) => { e.preventDefault(); api.apiBible.open(); };
let onlineSeq = 0;
let onlineFails = 0;
function goLiveOnline(slide, opts) {
  const part = splitForScreen(slide);
  const seq = ++onlineSeq;
  const b = state.online;
  let shown = false;
  const local = () => { if (!shown && seq === onlineSeq) { shown = true; goLive({ ...part, localOnly: true }, { ...opts, keepOnline: true }); } };
  const slow = setTimeout(local, 1500);
  api.apiBible.passage(b.id, part).then((r) => {
    clearTimeout(slow);
    if (seq !== onlineSeq) return;
    if (!r) return local();
    onlineFails = 0;
    goLive({ ...part, verses: r.verses, translation: b.abbr, online: true, copyright: r.copyright, fumsToken: r.fumsToken, localOnly: undefined }, opts);
    showOnlineCredit(r.copyright);
  }).catch((err) => {
    clearTimeout(slow);
    local();
    onlineFails++;
    if (onlineFails === 1 || onlineFails % 10 === 0) toast(`${b.abbr} from API.Bible: ${cleanErr(err)}. Showing ${state.bible.id} instead.`);
  });
}

// ---------- the passage (chapter list) ----------

function showChapter(bookIndex, chapter, select = null) {
  const passage = chapterPassage(state.bible, bookIndex, chapter);
  if (!passage) return;
  const changed = !state.chapter || state.chapter.bookIndex !== bookIndex || state.chapter.chapter !== chapter;
  state.chapter = passage;
  if (changed) { state.sel = null; state.anchor = null; }
  if (select) state.sel = select;
  $('chapterHead').textContent = `${BOOKS[bookIndex].name} ${chapter} · ${state.bible.id}`;
  $('chapter').innerHTML = passage.verses.map((v) => `<li data-v="${v.n}"><span class="vn">${v.n}</span><span>${esc(v.text)}</span></li>`).join('');
  markChapter();
  if (select) $('chapter').querySelector(`[data-v="${select.start}"]`)?.scrollIntoView({ block: 'center' });
  else if (changed) $('chapter').scrollTop = 0;
}

function markChapter() {
  if (!state.chapter) return;
  const { bookIndex, chapter } = state.chapter;
  const live = state.live.kind === 'verse' && state.live.bookIndex === bookIndex && state.live.chapter === chapter ? state.live : null;
  for (const li of $('chapter').children) {
    const n = +li.dataset.v;
    li.classList.toggle('selected', !!state.sel && n >= state.sel.start && n <= state.sel.end);
    li.classList.toggle('on-screen', !!live && n >= live.verseStart && n <= live.verseEnd);
  }
}

function chapterSelection(start, end = start) {
  const { bookIndex, chapter } = state.chapter;
  return getPassage(state.bible, { bookIndex, chapter, verseStart: Math.min(start, end), verseEnd: Math.max(start, end) });
}

$('chapter').addEventListener('click', (e) => {
  const li = e.target.closest('li[data-v]');
  if (!li) return;
  const n = +li.dataset.v;
  if (e.shiftKey && state.anchor) {
    state.sel = { start: Math.min(state.anchor, n), end: Math.max(state.anchor, n) };
  } else {
    state.anchor = n;
    state.sel = { start: n, end: n };
  }
  markChapter();
  setPreview(chapterSelection(state.sel.start, state.sel.end));
});
$('chapter').addEventListener('dblclick', (e) => {
  const li = e.target.closest('li[data-v]');
  if (!li) return;
  const p = state.sel && +li.dataset.v >= state.sel.start && +li.dataset.v <= state.sel.end ? chapterSelection(state.sel.start, state.sel.end) : chapterSelection(+li.dataset.v);
  goLive(p);
});
$('chPrev').onclick = () => browseChapter(-1);
$('chNext').onclick = () => browseChapter(1);
function browseChapter(delta) {
  if (!state.chapter) return;
  const p = chapterPassage(state.bible, state.chapter.bookIndex, state.chapter.chapter, delta);
  if (p) showChapter(p.bookIndex, p.chapter);
}

// ---------- search ----------

function setMode(mode) {
  state.mode = mode;
  $('modeRef').classList.toggle('active', mode === 'ref');
  $('modeWords').classList.toggle('active', mode === 'words');
  $('search').placeholder = mode === 'ref' ? 'John 3:16, ps 23, 1 cor 13:4-7' : 'Words or a story, e.g. “love is patient” or “Jesus at the well in Samaria”';
  $('chapter').hidden = $('chapterHead').hidden = mode === 'words';
  $('results').hidden = mode === 'ref';
  state.enterArmed = null;
  runSearch();
}
$('modeRef').onclick = () => setMode('ref');
$('modeWords').onclick = () => setMode('words');

// Reference mode opens the chapter and selects the verse as you type.
// Words mode lists matching verses.
// Switch to a translation by the name or short name said or typed ("AMP", "amplified",
// "NKJV"): one on this computer, else an online one. Returns its name, 'same', or null.
function switchTranslation(name) {
  const id = findTranslation(name) || String(name).trim().toUpperCase();
  const local = state.translations.find((t) => t.id.toUpperCase() === id.toUpperCase());
  const online = (state.settings.onlineBibles || []).find((b) => namesMatch(id, b.abbr));
  if (local) {
    if (local.id === state.bible.id && !state.online) return 'same';
    useOnline(null);
    if (local.id !== state.bible.id) useTranslation(local.id);
    return local.id;
  }
  if (online) {
    if (state.online?.id === online.id) return 'same';
    useOnline(online.id);
    return `${online.abbr} (online)`;
  }
  return null;
}

// Words: well-known stories by name first ("prodigal son", "woman at the well"), then the verses
// with every word, then places where the important words come together in a few verses.
function wordResults(q) {
  const exact = search(state.bible, q);
  if (exact.length && exact[0].verseStart != null && findReferences(q, { mode: 'search', counts: state.counts }).length) return exact;
  const stories = storySearch(state.bible, q, 15);
  const seen = new Set();
  return [...stories.filter((p) => p.story), ...exact, ...stories.filter((p) => !p.story)]
    .filter((p) => !seen.has(p.reference) && seen.add(p.reference)).slice(0, 60);
}
function runSearch() {
  let q = $('search').value.trim();
  if (state.mode === 'ref') {
    // "1 Corinthians 10:13 AMP" or "John 3:16 in the amplified": that verse, in that translation.
    const tr = q.match(/^(.*\d)\s*,?\s*(?:in\s+(?:the\s+)?)?([a-z][a-z0-9' ]{1,30}?)\s*$/i);
    if (tr && switchTranslation(tr[2])) q = tr[1];
    if (!q) return;
    const ref = findReferences(q, { mode: 'search', counts: state.counts })[0];
    // Not a reference but a story or some words ("Jesus at the well in Samaria"): search for it.
    if (!ref && !/\d/.test(q) && q.split(/\s+/).length >= 2) return setMode('words');
    if (!ref) return;
    const select = ref.verseStart ? { start: ref.verseStart, end: ref.verseEnd ?? ref.verseStart } : null;
    showChapter(ref.bookIndex, ref.chapter, select);
    if (select) setPreview(chapterSelection(select.start, select.end), { fromSearch: true });
    return;
  }
  if (state.aiTopic && state.aiTopic === q) return renderResults(); // keep the AI's passages
  state.aiTopic = null;
  state.results = q ? wordResults(q) : [];
  state.selected = state.results.length ? 0 : -1;
  renderResults();
}
let searchTimer;
$('search').addEventListener('input', () => {
  state.enterArmed = null;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(runSearch, 120);
});
$('search').addEventListener('keydown', (e) => {
  e.stopPropagation(); // keys typed here are not screen shortcuts
  if (e.key === 'Tab') {
    e.preventDefault();
    setMode(state.mode === 'ref' ? 'words' : 'ref');
  } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && state.mode === 'words') {
    e.preventDefault();
    if (!state.results.length) return;
    state.selected = (state.selected + (e.key === 'ArrowDown' ? 1 : -1) + state.results.length) % state.results.length;
    renderResults();
    setPreview(state.results[state.selected]);
    state.enterArmed = null;
  } else if (e.key === 'Enter') {
    e.preventDefault();
    clearTimeout(searchTimer);
    // First Enter previews, a second Enter on the same verse sends it live.
    if (state.enterArmed && state.preview?.reference === state.enterArmed) {
      goLive(state.preview);
      state.enterArmed = null;
      return;
    }
    runSearch();
    if (state.mode === 'words' && state.results[state.selected]) setPreview(state.results[state.selected]);
    if (e.ctrlKey || e.metaKey) return goLive(state.preview);
    state.enterArmed = state.preview?.reference || null;
  } else if (e.key === 'Escape') {
    $('search').blur();
  }
});

function itemHtml(s, extra = '') {
  if (s.wordStudy) {
    return `<div class="item-row"><span class="item-ref">${esc(s.title)}</span>${extra}</div><div class="item-text">${esc(s.lines[0] || '')}</div>`;
  }
  if (s.kind === 'text') {
    return `<div class="item-row"><span class="item-ref">Excerpt</span>${extra}</div><div class="item-text">${esc(s.text)}</div>`;
  }
  const text = s.verses.map((v) => v.text).join(' ');
  return `<div class="item-row"><span class="item-ref">${esc(s.reference)}</span>${extra}</div>${s.why ? `<div class="item-why">${esc(s.why)}</div>` : ''}<div class="item-text">${esc(text)}</div>`;
}

function renderResults() {
  const ol = $('results');
  const q = $('search').value.trim();
  if (!q) { ol.innerHTML = '<li class="empty">Type words to find a verse, or a topic such as <i>faith in hard times</i>. Press <kbd>Tab</kbd> to go back to references.</li>'; return; }
  // Verses on a topic, found with AI (needs the Anthropic key from Settings).
  const ask = state.aiTopic === q
    ? `<li class="ai-row">${state.aiBusy ? 'Finding passages on this topic…' : `Passages on “${esc(q)}” suggested by AI, shown from your Bible. <button type="button" class="btn ghost small" data-ai="words">Back to word matches</button>`}</li>`
    : `<li class="ai-row"><button type="button" class="btn ghost small" data-ai="ask" ${state.settings.anthropicKey ? '' : 'title="Add an Anthropic API key in Settings first"'}>&#10024; Find passages on this topic with AI</button></li>`;
  if (!state.results.length) { ol.innerHTML = `${ask}<li class="empty">${state.aiTopic === q ? (state.aiBusy ? '' : 'No passages found.') : 'No verse has these words in this translation.'}</li>`; return; }
  ol.innerHTML = ask + state.results.map((p, i) => `<li data-i="${i}" class="${i === state.selected ? 'selected' : ''}">${itemHtml(p)}</li>`).join('');
  ol.querySelector('.selected')?.scrollIntoView({ block: 'nearest' });
}
async function findOnTopic(topic) {
  if (!state.settings.anthropicKey) return toast('Add an Anthropic API key in Settings to find passages with AI');
  state.aiTopic = topic;
  state.aiBusy = true;
  state.results = [];
  renderResults();
  try {
    const found = await api.studio.findVerses(topic);
    if ($('search').value.trim() !== topic) return; // the operator typed something else meanwhile
    // Only passages that exist in this Bible are shown, with its own words.
    const seen = new Set();
    state.results = found.map((f) => {
      const ref = findReferences(f.reference, { mode: 'search', counts: state.counts })[0];
      const p = ref && getPassage(state.bible, ref.verseStart ? ref : { ...ref, verseStart: 1, verseEnd: 1 });
      if (!p || !p.verses.some((v) => v.text) || seen.has(p.reference)) return null;
      seen.add(p.reference);
      return { ...p, why: f.why };
    }).filter(Boolean);
    state.selected = state.results.length ? 0 : -1;
  } catch (err) {
    state.aiTopic = null;
    toast(String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
  } finally {
    state.aiBusy = false;
    renderResults();
  }
}
$('results').addEventListener('click', (e) => {
  const ai = e.target.closest('[data-ai]')?.dataset.ai;
  if (ai === 'ask') return findOnTopic($('search').value.trim());
  if (ai === 'words') { state.aiTopic = null; return runSearch(); }
  const li = e.target.closest('li[data-i]');
  if (!li) return;
  state.selected = +li.dataset.i;
  renderResults();
  setPreview(state.results[state.selected]);
});
$('results').addEventListener('dblclick', (e) => {
  const li = e.target.closest('li[data-i]');
  if (li) goLive(state.results[+li.dataset.i]);
});

// ---------- preview / live ----------

function setPreview(p, { fromSwap = false } = {}) {
  state.preview = p ? withSecond(p) : null;
  renderSlide($('preview'), state.preview || { kind: 'blank' }, state.settings);
  $('goLiveBtn').disabled = !state.preview;
  $('queueBtn').disabled = !state.preview;
  if (state.liveLink && state.preview && !fromSwap) goLive(state.preview);
}

const sameSlide = (a, b) => a && b && a.kind === b.kind && (a.kind === 'text' ? a.text === b.text : a.reference === b.reference && a.translation === b.translation);

let autoClearTimer;
// A second translation shown under each verse (Settings → Second Bible).
function withSecond(slide) {
  const id = state.settings.secondTranslation;
  if (!slide || slide.kind !== 'verse' || !id || id === slide.translation) return slide.second && !id ? { ...slide, second: undefined } : slide;
  const b = state.bibles.get(id);
  if (!b) { loadBible(id).then(() => state.live === slide && goLive(slide, { quiet: true })); return slide; }
  const p = getPassage(b, slide);
  return p ? { ...slide, second: { translation: id, text: p.verses.map((v) => v.text).join(' ') } } : slide;
}

// A long passage goes on screen in parts (Settings → split long passages).
function splitForScreen(slide) {
  if (slide.kind !== 'verse') return slide; // black or clear keeps the parts for coming back
  if (slide.part && state.parts) return slide;
  const parts = splitPassage(slide, state.settings.splitWords ?? 80);
  state.parts = parts.length > 1 ? parts : null;
  return parts[0];
}

function goLive(slide, { quiet = false, keepOnline = false } = {}) {
  if (!slide) return;
  if (slide.kind === 'verse' && state.online && !slide.online && !slide.localOnly) return goLiveOnline(slide, { quiet });
  if (!keepOnline) onlineSeq++; // a newer slide: an online verse still on its way is not shown
  slide = withSecond(splitForScreen(slide));
  if (slide.online && slide.fumsToken && !quiet) api.apiBible.viewed(slide.fumsToken);
  if (slide.kind !== 'black') state.beforeBlack = null;
  const prev = state.live;
  state.live = slide;
  if (slide.kind === 'verse') {
    // The same verse shown again (in another translation: "Isaiah 53 … reading from the message
    // translation" while Isaiah 49:16 is up) doesn't take him back from the chapter he just named.
    const again = prev?.kind === 'verse' && prev.bookIndex === slide.bookIndex && prev.chapter === slide.chapter && prev.verseStart === slide.verseStart && prev.verseEnd === slide.verseEnd;
    if (!again && !(state.lastRef?.fromQuote && state.lastRef.reference === slide.reference)) state.lastRef = slide;
    if (!state.chapter || state.chapter.bookIndex !== slide.bookIndex || state.chapter.chapter !== slide.chapter) {
      if (document.activeElement !== $('search')) showChapter(slide.bookIndex, slide.chapter);
    }
  }
  if ((slide.kind === 'verse' || slide.kind === 'text') && !quiet && !sameSlide(state.history[0]?.slide, slide)) {
    state.history.unshift({ slide, at: Date.now() });
    state.history = state.history.slice(0, 60);
  }
  renderSlide($('live'), slide, state.settings);
  api.show(slide);
  drawTimer();
  markChapter();
  renderHistory();
  const verse = slide.kind === 'verse';
  const steps = slide.part ? 'Part' : { lyrics: 'Slide', page: 'Page', media: 'Item' }[slide.kind];
  $('prevBtn').disabled = $('nextBtn').disabled = !(verse || steps);
  $('prevChapterBtn').disabled = $('nextChapterBtn').disabled = !verse;
  $('prevBtn').textContent = `‹ ${steps || 'Verse'}`;
  $('nextBtn').textContent = `${steps || 'Verse'} ›`;
  logShown(slide);
  if (typeof markQuick === 'function') markQuick();
  songs?.onLive(slide);
  slides?.onLive(slide);
  media?.onLive(slide);
  sendNext(slide);
  if (!$('wordPane').hidden) words?.refresh();
  $('blackBtn').classList.toggle('on', slide.kind === 'black');
  // Clear scripture automatically after the time set in Settings.
  clearTimeout(autoClearTimer);
  const after = +state.settings.autoClear || 0;
  if (after > 0 && (verse || slide.kind === 'text')) autoClearTimer = setTimeout(() => sameSlide(state.live, slide) && goLive({ kind: 'blank' }), after * 1000);
}

// ---------- service log (for the service report) ----------

const serviceLog = { day: dayKey(), entries: await api.report.load(dayKey()) };
function logEntry(entry) {
  entry = { at: Date.now(), ...entry };
  const day = dayKey(entry.at);
  if (serviceLog.day !== day) { serviceLog.day = day; serviceLog.entries = []; }
  if (isRepeat(serviceLog.entries, entry)) return;
  serviceLog.entries.push(entry);
  api.report.log(day, entry);
}
function logShown(s) {
  if (s.kind === 'verse') logEntry({ kind: 'verse', label: s.reference, bookIndex: s.bookIndex, chapter: s.chapter, verseStart: s.verseStart, verseEnd: s.verseEnd ?? s.verseStart, translation: s.translation });
  else if (s.kind === 'lyrics') { const song = songs?.list().find((x) => x.id === s.songId); logEntry({ kind: 'song', label: s.title, songId: s.songId, ccli: song?.ccli || '', author: song?.author || '' }); }
  else if (s.kind === 'page') logEntry({ kind: 'deck', label: String(s.reference || '').replace(/ · page \d+$/, ''), deckId: s.deckId });
  else if (s.kind === 'media') logEntry({ kind: 'media', label: s.label, mediaType: s.mediaType, playId: s.playId });
  else if (s.kind === 'text') logEntry({ kind: 'quote', label: s.text });
  else if (s.kind === 'caption') logEntry({ kind: 'caption', label: s.name, role: s.role || '' });
}

function clearScreen() { goLive({ kind: 'blank' }); }
function toggleBlack() {
  if (state.live.kind === 'black') {
    const back = state.beforeBlack || { kind: 'blank' };
    state.beforeBlack = null;
    goLive(back, { quiet: true });
  } else {
    const before = state.live;
    goLive({ kind: 'black' });
    state.beforeBlack = before;
  }
}
function setLiveLink(on) {
  state.liveLink = on;
  $('liveLinkBtn').classList.toggle('on', on);
  toast(on ? 'Live is on: anything you preview goes straight to the screen' : 'Live is off: preview first, then press Go live');
}

$('goLiveBtn').onclick = () => goLive(state.preview);
$('clearBtn').onclick = clearScreen;
$('blackBtn').onclick = toggleBlack;
$('liveLinkBtn').onclick = () => setLiveLink(!state.liveLink);
$('logoBtn').onclick = () => goLive({ kind: 'logo' });
$('prevBtn').onclick = () => step(-1);
$('nextBtn').onclick = () => step(1);
$('prevChapterBtn').onclick = () => stepChapter(-1);
$('nextChapterBtn').onclick = () => stepChapter(1);

function step(delta) {
  if (state.live.kind === 'lyrics') return songs?.step(delta);
  if (state.live.kind === 'page') return slides?.step(delta);
  if (state.live.kind === 'media') return media?.step(delta);
  if (state.live.kind !== 'verse') return;
  // Through the parts of a long passage first.
  const part = state.live.part && state.parts?.[state.live.part.index + delta];
  if (part) return goLive(part);
  const next = stepPassage(state.bible, state.live, delta);
  if (next) goLive(next);
}
// With a verse on screen, < and > show verse 1 of the previous or next chapter.
// Otherwise they just move the passage list.
function stepChapter(delta) {
  if (state.live.kind !== 'verse') return browseChapter(delta);
  const ch = chapterPassage(state.bible, state.live.bookIndex, state.live.chapter, delta);
  if (ch) goLive(getPassage(state.bible, { bookIndex: ch.bookIndex, chapter: ch.chapter, verseStart: 1, verseEnd: 1 }));
}

// ---------- live display (history) ----------

function renderHistory() {
  const ol = $('history');
  if (!state.history.length) {
    ol.innerHTML = '<li class="empty">Verses and excerpts appear here once they have been on screen. Double-click one to show it again.</li>';
    return;
  }
  ol.innerHTML = state.history
    .map((h, i) => {
      const time = new Date(h.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      return `<li data-i="${i}" class="${sameSlide(h.slide, state.live) ? 'current' : ''}">${itemHtml(h.slide, `<span class="badge">${time}</span>`)}</li>`;
    })
    .join('');
}
$('history').addEventListener('click', (e) => {
  const li = e.target.closest('li[data-i]');
  if (li) setPreview(state.history[+li.dataset.i].slide);
});
$('history').addEventListener('dblclick', (e) => {
  const li = e.target.closest('li[data-i]');
  if (li) goLive(state.history[+li.dataset.i].slide);
});

// ---------- queue ----------

function renderQueue() {
  const ol = $('queue');
  if (!state.queue.length) {
    ol.innerHTML = '<li class="empty">Line up verses and excerpts for the service, then present them in order. Press <kbd>Q</kbd> to add what is in Preview.</li>';
    return;
  }
  ol.innerHTML = state.queue
    .map((p, i) => `<li data-i="${i}" class="${sameSlide(p, state.live) ? 'selected' : ''}">${itemHtml(p, `<button class="icon-btn" data-play="${i}" title="Present">&#9654;</button><button class="icon-btn" data-remove="${i}" title="Remove">&times;</button>`)}</li>`)
    .join('');
}
function addToQueue(p) {
  if (!p || (p.kind !== 'verse' && p.kind !== 'text' && !p.wordStudy)) return;
  if (state.queue.some((q) => sameSlide(q, p))) return toast('That is already in the queue');
  state.queue.push(p);
  renderQueue();
  toast(`Queued ${p.kind === 'text' ? 'excerpt' : p.reference}`);
}
$('queueBtn').onclick = () => addToQueue(state.preview);
document.querySelectorAll('.qtab').forEach((b) =>
  b.addEventListener('click', () => {
    document.querySelectorAll('.qtab').forEach((t) => t.classList.toggle('active', t === b));
    $('queue').hidden = b.dataset.q !== 'queue';
    $('setlist').hidden = b.dataset.q !== 'setlist';
    $('copySetlist').hidden = b.dataset.q !== 'setlist';
  })
);
$('copySetlist').onclick = () => songs?.copySetlist();
$('clearQueue').onclick = () => {
  if (!$('setlist').hidden) return songs?.clearSetlist();
  state.queue = [];
  renderQueue();
};
$('queue').addEventListener('click', (e) => {
  const rm = e.target.closest('[data-remove]');
  if (rm) { state.queue.splice(+rm.dataset.remove, 1); renderQueue(); return; }
  const play = e.target.closest('[data-play]');
  if (play) { goLive(state.queue[+play.dataset.play]); renderQueue(); return; }
  const li = e.target.closest('li[data-i]');
  if (li) setPreview(state.queue[+li.dataset.i]);
});
$('queue').addEventListener('dblclick', (e) => {
  const li = e.target.closest('li[data-i]');
  if (li) { goLive(state.queue[+li.dataset.i]); renderQueue(); }
});

// ---------- transcript, detection and spoken commands ----------

const transcriptEl = $('transcript');
let interimEl = null;

function handleSpeech({ text, isFinal }) {
  transcriptEl.querySelector('.empty')?.remove();
  // A book (and chapter) said just before a pause carries on into the next line: "James 1." ... "verse 5".
  const pending = state.pending && Date.now() - state.pending.at < 25000 ? state.pending : null;
  // Just after a spoken verse, a number on its own is the verse he moves to ("…verse 15," "14, the bible says").
  const recent = state.lastRef && Date.now() - (state.lastSpokenAt || 0) < 10000 ? { ...state.lastRef, bareVerse: true } : state.lastRef;
  const refs = isFinal ? findReferences(text, { mode: 'transcript', counts: state.counts, lastRef: pending || recent, bareChapters: true }) : [];
  if (isFinal) {
    const next = pendingContext(text, { counts: state.counts });
    // "Galatians chapter four, reading from Galatians chapter three," — two chapters: "verse four" next is a guess.
    const named = new Set(refs.filter((r) => r.verseStart == null).map((r) => `${r.bookIndex}:${r.chapter}`));
    // A chapter mentioned in passing at the end of a line ("…not in Genesis one.") while he is
    // reading verse by verse elsewhere is not where "verse seven" on the next line is from.
    const keep = next && !(next.bare && readingVerses());
    state.pending = keep ? { ...next, at: Date.now(), ambiguous: named.size > 1 } : refs.length ? null : pending;
  }
  // While the preacher is still speaking: finished references go up at once, and
  // quoted verses are looked for in the words so far (the final line is checked again).
  if (!isFinal && text.trim()) {
    noteChapter(findReferences(text, { mode: 'transcript', counts: state.counts, lastRef: pending || recent, bareChapters: true }));
    for (const r of settledReferences(text, { counts: state.counts, lastRef: pending || recent })) if (r.verseStart != null) onDetected({ ...r, interim: true });
    findQuotesLive(text);
  }
  const html = refs.length ? highlight(text, refs) : esc(text);
  if (!interimEl) {
    interimEl = document.createElement('p');
    transcriptEl.append(interimEl);
  }
  interimEl.innerHTML = html;
  interimEl.className = isFinal ? '' : 'interim';
  if (isFinal) {
    interimEl.dataset.line = state.transcriptLines.length;
    interimEl.insertAdjacentHTML('beforeend', '<button class="ex-btn" title="Make this line an excerpt">+ Excerpt</button>');
    // Practice: this line is kept for tuning, with a place to add a verse SAM Jet missed.
    const tline = practice?.onLine(text);
    if (tline != null) { interimEl.dataset.tline = tline; interimEl.insertAdjacentHTML('beforeend', '<button class="ex-btn miss-btn" title="SAM Jet missed a verse here">+ Missed verse</button>'); }
    state.transcriptLines.push(text);
    if (state.transcriptLines.length > 2000) state.transcriptLines.shift();
    interimEl = null;
    while (transcriptEl.children.length > 200) transcriptEl.firstChild.remove();
    noteChapter(refs);
    // A chapter on its own isn't shown: the verse he then reads from it is (see noteChapter).
    refs.filter((r) => r.verseStart != null).forEach(onDetected);
    findQuotes(text);
    findStories(text);
    runVoiceCommands(text);
    songs?.onSpeech(text);
    slides?.onSpeech(text);
    words?.onSpeech(text);
    // Practice runs stay out of the sermon library and the live words.
    if (!practice?.active()) { studio?.recordLine(text); shareWords(text); }
  }
  transcriptEl.scrollTop = transcriptEl.scrollHeight;
}

transcriptEl.addEventListener('click', (e) => {
  const btn = e.target.closest('.ex-btn');
  if (!btn) return;
  const line = state.transcriptLines[+btn.closest('p').dataset.line];
  if (line) addExcerpt(line);
});

function runVoiceCommands(text) {
  for (const cmd of voiceCommands(text)) {
    if (cmd.type === 'hymn') {
      // Ready in the Songs tab, not on screen: the media team presses Space when the hymn starts.
      const s = songs?.readyNumber(cmd.number);
      if (s) toast(`Hymn ${cmd.number}: ${s.title} is ready. Press Space in Songs to show it.`);
      else toast(`The preacher asked for hymn ${cmd.number}, which no song in the library has as its number`);
    } else if (cmd.type === 'step' && state.live.kind === 'verse') {
      step(cmd.delta);
    } else if (cmd.type === 'translation') {
      const done = switchTranslation(cmd.id);
      if (done === 'same') continue;
      if (done) toast(`Switched to ${done}, as the preacher asked`);
      else {
        toast(`The preacher asked for ${cmd.id}. It isn't in SAM Jet (it's copyrighted, so it can't come with it): add it free from API.Bible in Settings → Online Bibles, or import the church's copy in Settings → Your own Bibles.`);
      }
    }
  }
}

// Look for scripture quoted without a reference. The previous sentence is included
// because Deepgram often splits a verse across two pieces of text.
// The chapter the preacher has just named ("Luke chapter four"): the verse he reads
// from it is looked for there first, from only a few words.
const readingVerses = () => state.lastRef?.verseStart != null && !state.lastRef.fromQuote && Date.now() - (state.lastSpokenAt || 0) < 120000;
function noteChapter(refs) {
  const r = refs.filter((x) => x.bookIndex != null && x.chapter).at(-1);
  if (!r) return;
  // "Now these are not stories in Genesis one" while reading Job 38 verse by verse: a chapter
  // mentioned without "chapter" doesn't take him away from the verses he is reading.
  if (r.confidence <= 50 && r.verseStart == null && readingVerses()) return;
  state.focus = { bookIndex: r.bookIndex, chapter: r.chapter, verse: r.verseStart ?? null, at: Date.now() };
  // "Romans chapter eight … verse six": the verse follows on from the chapter just named.
  // Two chapters at once ("Galatians chapter four, reading from Galatians chapter three"): which one "verse four" is from isn't sure.
  const chapters = new Set(refs.filter((x) => x.verseStart == null && x.bookIndex != null).map((x) => `${x.bookIndex}:${x.chapter}`));
  if (r.verseStart == null) state.lastRef = { bookIndex: r.bookIndex, chapter: r.chapter, verseStart: null, verseEnd: null, ambiguous: chapters.size > 1 };
}
function currentFocus() {
  const f = state.focus;
  const age = f ? Date.now() - f.at : Infinity;
  if (age > 5 * 60000) return null;
  // Just named without a verse: he is about to read from it, and any verse of it may come.
  return { bookIndex: f.bookIndex, chapter: f.chapter, anyVerse: f.verse == null && age < 60000 };
}

// Quotes in the words still coming in, at most every 400 ms.
let liveQuoteAt = 0;
let liveQuoteTimer = null;
function findQuotesLive(text) {
  const run = () => {
    liveQuoteAt = Date.now();
    if (state.live.kind === 'lyrics') return;
    const window = `${state.prevFinal} ${text}`.split(/\s+/).slice(-60).join(' ');
    state.quoteWindow = window;
    liveSeqs.add(++state.matchSeq);
    if (liveSeqs.size > 50) liveSeqs.delete(liveSeqs.values().next().value);
    matcher.postMessage({ type: 'match', seq: state.matchSeq, text: window, translations: [...new Set([state.bible.id, 'KJV'])], focus: currentFocus() });
  };
  clearTimeout(liveQuoteTimer);
  const wait = 400 - (Date.now() - liveQuoteAt);
  if (wait <= 0) run(); else liveQuoteTimer = setTimeout(run, wait);
}
function findQuotes(text) {
  clearTimeout(liveQuoteTimer);
  const window = `${state.prevFinal} ${text}`.split(/\s+/).slice(-60).join(' ');
  state.quoteWindow = window;
  state.prevFinal = text;
  // While a song is on screen the words are lyrics, which often echo scripture.
  if (state.live.kind === 'lyrics') return;
  const translations = [...new Set([state.bible.id, 'KJV'])];
  matcher.postMessage({ type: 'match', seq: ++state.matchSeq, text: window, translations, focus: currentFocus() });
}

// Highlight the words that produced each reference. Matches are found in the
// number-converted text, so look for the reference's book name in the original.
const NUMW = '(?:\\d+|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred)';
const SEP = '(?:\\s*[:.]\\s*(?=\\d)|[\\s,\\-]+)';
function highlight(text, refs) {
  let out = esc(text);
  for (const r of refs) {
    const stem = r.book.replace(/^\d /, '').split(' ')[0].slice(0, 4);
    const start = r.kind === 'follow-on' ? 'verses?' : `(?:(?:first|second|third|[123](?:st|nd|rd)?|i{1,3})\\s+)?${stem}\\w*`;
    const re = new RegExp(`\\b${start}(?:${SEP}(?:chapter|verses?|and|to|through|${NUMW}))*${SEP}${NUMW}\\b`, 'i');
    let done = false;
    out = out
      .split(/(<mark>.*?<\/mark>)/)
      .map((part) => {
        if (done || part.startsWith('<mark>')) return part;
        return part.replace(re, (m) => { done = true; return `<mark>${m}</mark>`; });
      })
      .join('');
  }
  return out;
}

// Bible stories and allusions, found with AI (Anthropic key; Settings can turn it off).
// A sentence or two at a time (short ones count: "David faced Goliath."), with the
// words just before it for context.
const storyChunker = createChunker({ min: 6, max: 50 });
let storyContext = '';
let storyTimer = null;
let storyBusy = false;
let storyWaiting = '';
let storyFails = 0;
function findStories(text) {
  if (state.settings.aiStories === false || !state.settings.anthropicKey) return;
  if (state.live.kind === 'lyrics') return; // song words echo scripture all the time
  clearTimeout(storyTimer);
  const ready = storyChunker.add(text);
  if (ready) askStories(ready);
  else storyTimer = setTimeout(() => { const rest = storyChunker.flush(); if (rest && rest.split(/\s+/).length >= 3) askStories(rest); }, 4000);
}
function storyStatus(text, error = false) {
  $('aiStatus').hidden = false;
  $('aiStatus').textContent = text;
  $('aiStatus').classList.toggle('error', error);
}
async function askStories(text) {
  // One request at a time; words that arrive meanwhile go with the next one.
  if (storyBusy) { storyWaiting = `${storyWaiting} ${text}`.trim(); return; }
  storyBusy = true;
  try {
    const recent = state.detections.slice(0, 12).map((d) => d.passage.reference);
    storyStatus('Bible stories (AI): checking…');
    const found = await api.studio.findAllusions(text, recent, storyContext);
    storyContext = `${storyContext} ${text}`.split(/\s+/).slice(-80).join(' ');
    storyFails = 0;
    let shown = 0;
    // The best one only: two passages for one sentence ("went to Jordan to be baptized") is one too many.
    for (const f of [...found].sort((a, b) => b.confidence - a.confidence).slice(0, 1)) {
      if (f.confidence < 75) continue; // a guess, not a story the preacher is clearly telling
      const ref = findReferences(f.reference, { mode: 'search', counts: state.counts, fuzzy: false })[0];
      if (!ref) continue;
      onDetected({ ...(ref.verseStart ? ref : { ...ref, verseStart: 1, verseEnd: 1 }), kind: 'story', confidence: Math.min(90, f.confidence), why: f.why });
      shown++;
    }
    storyStatus(`Bible stories (AI): on · last checked ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}${shown ? ` · found ${found.map((f) => f.reference).join(', ')}` : ''}`);
  } catch (err) {
    storyFails++;
    storyStatus(`Bible stories (AI): ${cleanErr(err)}`, true);
    if (storyFails === 1 || storyFails % 10 === 0) toast(`Finding Bible stories: ${cleanErr(err)}`);
  } finally {
    storyBusy = false;
    if (storyWaiting) { const next = storyWaiting; storyWaiting = ''; askStories(next); }
  }
}

function onDetected(ref) {
  const passage = getPassage(state.bible, ref);
  if (!passage) return;
  const now = Date.now();
  const dup = state.detections.find((d) => d.passage.reference === passage.reference && now - d.at < 60000);
  if (dup) return;
  const quote = ref.kind === 'quote' || ref.kind === 'story';
  // A weak quote from a few words waits for more of them (unless it is from the chapter just named).
  if (ref.kind === 'quote' && !ref.focus && ref.confidence < (ref.interim ? 57 : 54)) return;
  // Reading a chapter verse by verse (Revelation 5:7, 5:8 …): a quote from far ahead or behind in
  // that chapter ("24 elders" is in 5:8 and 5:14) needs to be strong; the next few verses don't.
  if (ref.kind === 'quote' && state.lastRef?.verseStart != null && !state.lastRef.fromQuote) {
    const l = state.lastRef;
    const near = passage.verseStart >= l.verseStart - 1 && passage.verseStart <= (l.verseEnd ?? l.verseStart) + 3;
    if (l.bookIndex === passage.bookIndex && l.chapter === passage.chapter && !near && ref.confidence < 76) return;
  }
  // The preacher just gave the reference and is reading it: other verses with the
  // same words (Matthew 4:4 read aloud also matches Luke 4:4 and Deuteronomy 8:3) are left out.
  if (ref.kind === 'quote') {
    const spoken = state.detections.find((d) => !d.quote && now - d.at < 45000);
    if (spoken && spoken.passage.reference !== passage.reference) {
      const verse = new Set(quoteTokens(spoken.passage.verses.map((v) => v.text).join(' ')));
      const said = quoteTokens(state.quoteWindow || '');
      const shared = said.filter((w) => verse.has(w)).length;
      if (shared >= 4) return;
      // Another verse of the same chapter, sharing words with the one he named, is
      // the named verse being read ("John 8:44 … your father … murderer" is not 8:38 or 8:49).
      // The next few verses can follow on, as he reads on.
      const p = spoken.passage;
      const sameChapter = p.bookIndex === passage.bookIndex && p.chapter === passage.chapter;
      const readingOn = passage.verseStart > p.verseEnd && passage.verseStart <= p.verseEnd + 3;
      if (sameChapter && !readingOn && shared >= 2) return;
    }
  }
  // A weak quote match should not redirect "verse 4" follow-ons.
  if (!quote || ref.confidence >= 60) state.lastRef = quote ? { ...passage, fromQuote: true } : passage;
  if (!quote && passage.verseStart != null) state.lastSpokenAt = now;
  if (!quote || ref.confidence >= 75) studio?.noteReference(passage);
  state.detections.unshift({ passage, confidence: ref.confidence, quote, story: ref.kind === 'story', why: ref.why, at: now, tune: practice?.onDetection(passage.reference, ref) || null });
  state.detections = state.detections.slice(0, 50);
  renderDetections();
  const threshold = ref.kind === 'quote' ? (state.settings.autoQuoteThreshold ?? 60) : state.settings.autoThreshold;
  if (state.settings.autoMode && ref.confidence >= threshold) goLive(passage);
  // Spoken references go to Preview. Quotes wait in the list for the operator.
  else if (!quote) setPreview(passage);
}

function renderDetections() {
  const ol = $('detections');
  if (!state.detections.length) {
    ol.innerHTML = '<li class="empty">Verses the preacher names, quotes or paraphrases collect here. Present one, or add it to the queue for later.</li>';
    return;
  }
  ol.innerHTML = state.detections
    .map((d, i) => {
      const cls = d.confidence >= 80 ? 'high' : d.confidence >= 60 ? 'mid' : 'low';
      const time = new Date(d.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const tags = `${d.story ? '<span class="badge story" title="A Bible story or passage the preacher is talking about, found with AI">Story</span>' : d.quote ? '<span class="badge quote" title="Quoted or paraphrased without a reference">Quoted</span>' : ''}<span class="badge ${cls}">${d.confidence}%</span><span class="badge">${time}</span>`;
      const marks = d.tune ? `<button class="btn ghost tune-mark ${d.mark === 'right' ? 'on-right' : ''}" data-act="right" title="Right">✓</button><button class="btn ghost tune-mark ${d.mark === 'wrong' ? 'on-wrong' : ''}" data-act="wrong" title="Wrong">✗</button>` : '';
      const actions = `<div class="item-actions"><button class="btn ghost" data-act="queue">+ Queue</button><button class="btn ghost" data-act="live">&#9654; Present</button>${marks}</div>`;
      return `<li data-i="${i}">${itemHtml(d.why ? { ...d.passage, why: d.why } : d.passage, tags)}${actions}</li>`;
    })
    .join('');
}
$('detections').addEventListener('click', (e) => {
  const li = e.target.closest('li[data-i]');
  if (!li) return;
  const passage = state.detections[+li.dataset.i].passage;
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'queue') addToQueue(passage);
  else if (act === 'live') goLive(passage);
  else setPreview(passage);
});
$('detections').addEventListener('dblclick', (e) => {
  const li = e.target.closest('li[data-i]');
  if (li && !e.target.closest('[data-act]')) goLive(state.detections[+li.dataset.i].passage);
});

// ---------- excerpts ----------

// Detections, Excerpts and Word study share one panel.
function showPane(name) {
  document.querySelectorAll('.subtab[data-sub]').forEach((t) => t.classList.toggle('active', t.dataset.sub === name));
  $('detections').hidden = name !== 'detections';
  $('excerptsPane').hidden = name !== 'excerpts';
  $('wordPane').hidden = name !== 'words';
  if (name === 'words') words?.refresh();
}
document.querySelectorAll('.subtab[data-sub]').forEach((b) => b.addEventListener('click', () => showPane(b.dataset.sub)));
$('clearDetections').onclick = () => {
  if (!$('detections').hidden) { state.detections = []; renderDetections(); }
  else if (!$('excerptsPane').hidden) { state.excerpts = []; renderExcerpts(); }
};

const excerptSlide = (text) => ({ kind: 'text', text, reference: text.slice(0, 40) });
function addExcerpt(text, { quiet = false } = {}) {
  text = text.trim().replace(/\s+/g, ' ');
  if (!text) return;
  if (state.excerpts.some((x) => x.text === text)) return quiet || toast('That line is already an excerpt');
  state.excerpts.unshift(excerptSlide(text));
  renderExcerpts();
  if (!quiet) toast('Added to Excerpts');
}
function renderExcerpts() {
  const ol = $('excerpts');
  if (!state.excerpts.length) {
    ol.innerHTML = '<li class="empty">No excerpts yet.</li>';
    return;
  }
  ol.innerHTML = state.excerpts
    .map((x, i) => `<li data-i="${i}">${itemHtml(x, `<button class="icon-btn" data-x-remove="${i}" title="Remove">&times;</button>`)}<div class="item-actions"><button class="btn ghost" data-x="queue">+ Queue</button><button class="btn ghost" data-x="live">&#9654; Present</button></div></li>`)
    .join('');
}
$('excerpts').addEventListener('click', (e) => {
  const li = e.target.closest('li[data-i]');
  if (!li) return;
  const i = +li.dataset.i;
  if (e.target.closest('[data-x-remove]')) { state.excerpts.splice(i, 1); renderExcerpts(); return; }
  const act = e.target.closest('[data-x]')?.dataset.x;
  if (act === 'queue') addToQueue(state.excerpts[i]);
  else if (act === 'live') goLive(state.excerpts[i]);
  else setPreview(state.excerpts[i]);
});
$('findExcerpts').onclick = () => {
  const picks = suggestExcerpts(state.transcriptLines.slice(-400), { exclude: state.excerpts.map((x) => x.text) });
  picks.reverse().forEach((t) => addExcerpt(t, { quiet: true }));
  toast(picks.length ? `Found ${picks.length} strong line${picks.length === 1 ? '' : 's'}` : 'No strong lines yet. Try again as the sermon goes on.');
};
$('addExcerpt').onclick = () => { $('excerptForm').hidden = false; $('excerptText').focus(); };
$('excerptCancel').onclick = () => { $('excerptForm').hidden = true; $('excerptText').value = ''; };
$('excerptForm').addEventListener('submit', (e) => {
  e.preventDefault();
  addExcerpt($('excerptText').value);
  $('excerptText').value = '';
  $('excerptForm').hidden = true;
});

$('testForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $('testInput').value.trim();
  if (!text) return;
  handleSpeech({ text, isFinal: true });
  $('testInput').value = '';
});

let listenLogged = false;
function setListenStatus(status, detail) {
  if (status === 'listening' && !listenLogged) { listenLogged = true; logEntry({ kind: 'listen', on: true, label: 'Listening' }); }
  if ((status === 'stopped' || status === 'error') && listenLogged) { listenLogged = false; logEntry({ kind: 'listen', on: false, label: 'Stopped listening' }); }
  if (status === 'listening') studio?.startSession();
  if (status === 'stopped') { studio?.endSession(); stopRecording(); }
  const el = $('listenStatus');
  el.className = `status ${status}`;
  el.textContent = detail || { connecting: 'Connecting…', listening: 'Listening', stopped: 'Not listening', error: 'Error' }[status];
  const on = status === 'listening' || status === 'connecting';
  for (const id of ['listenBtn', 'listenBtn2']) {
    $(id).textContent = on ? 'Stop listening' : 'Start listening';
    $(id).className = `btn listen ${on ? 'danger' : 'gold'}`;
  }
  $('listenStatus2').className = el.className;
  $('listenStatus2').textContent = el.textContent;
}

$('listenBtn').onclick = async () => {
  if (state.transcriber && !state.transcriber.stopped) {
    state.transcriber.stop();
    return;
  }
  if (!state.settings.deepgramKey) {
    toast('Add the Deepgram key in Settings (or open the church setup file) to start listening.');
    openSettings();
    return;
  }
  state.transcriber = new Transcriber({
    apiKey: state.settings.deepgramKey,
    deviceId: state.settings.micDeviceId,
    keyterms: state.settings.listenWords || [],
    onText: handleSpeech,
    onStatus: setListenStatus,
    check: api.deepgramCheck,
  });
  try {
    await state.transcriber.start();
    if (state.settings.recordSermon) startRecording(state.transcriber.stream);
  } catch (err) {
    setListenStatus('error', err.message);
  }
};

// Sermon audio, recorded from the same microphone or mixer feed SAM Jet listens to.
let recorder = null;
async function startRecording(stream) {
  if (!stream || recorder) return;
  try {
    const { id, file } = await api.recording.start();
    const r = new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 64000 });
    recorder = { r, id, file };
    r.ondataavailable = async (e) => { if (e.data.size) await api.recording.chunk(id, await e.data.arrayBuffer()); };
    r.onstop = async () => {
      // Give the last piece of audio time to arrive before closing the file.
      setTimeout(async () => {
        const done = await api.recording.stop(id);
        if (done) toast(`Sermon recording saved (${Math.round(done.bytes / 1048576)} MB)`);
      }, 500);
    };
    r.start(5000);
    toast('Recording the sermon audio');
    $('listenStatus').title = `Recording to ${file}`;
  } catch (err) {
    toast(`Could not record: ${err.message}`);
    recorder = null;
  }
}
function stopRecording() {
  if (!recorder) return;
  if (recorder.r.state !== 'inactive') recorder.r.stop();
  recorder = null;
}

$('listenBtn2').onclick = () => $('listenBtn').onclick();

// ---------- inbox: prayer requests and questions from phones ----------

let inbox = await api.requests.load();
const KIND = { prayer: 'Prayer request', question: 'Question', testimony: 'Testimony' };
function renderInbox() {
  const open = inbox.filter((r) => !r.done).length;
  $('inboxCount').hidden = !open;
  $('inboxCount').textContent = open > 99 ? '99+' : open;
  if (!$('inbox').open) return;
  const f = $('inboxFilter').value;
  const list = inbox.filter((r) => (f === 'open' ? !r.done : f === 'all' ? true : r.kind === f));
  $('inboxList').innerHTML = list.length
    ? list.map((r) => `<li data-id="${r.id}" class="${r.done ? 'done' : ''}"><div class="item-row"><span class="badge ${r.kind}">${KIND[r.kind]}</span><span class="item-ref">${esc(r.name || 'No name given')}</span><span class="badge">${new Date(r.at).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</span></div>
        <p class="msg">${esc(r.text)}</p><div class="item-actions"><button type="button" class="btn gold" data-r="show" title="Show it on screen, e.g. a question in a Q&amp;A">Show on screen</button><button type="button" class="btn ghost" data-r="done">${r.done ? 'Not done' : 'Done'}</button><button type="button" class="btn ghost danger-text" data-r="delete">Delete</button></div></li>`).join('')
    : '<li class="empty">Nothing here.</li>';
}
// The prayer team marked something on a phone.
api.on('requests:changed', async () => { inbox = await api.requests.load(); renderInbox(); });
api.on('requests:new', async (r) => {
  inbox = await api.requests.load();
  renderInbox();
  toast(`New ${KIND[r.kind].toLowerCase()}${r.name ? ` from ${r.name}` : ''}`);
});
$('inboxBtn').onclick = () => { $('inbox').showModal(); renderInbox(); };
$('inboxFilter').onchange = renderInbox;
$('inboxList').addEventListener('click', (e) => {
  const act = e.target.closest('[data-r]')?.dataset.r;
  const r = inbox.find((x) => x.id === e.target.closest('li[data-id]')?.dataset.id);
  if (!act || !r) return;
  if (act === 'show') {
    goLive({ kind: 'text', text: r.text, credit: r.name ? `${r.name}${r.kind === 'prayer' ? '' : ` · ${KIND[r.kind]}`}` : KIND[r.kind], reference: r.text.slice(0, 40) });
    $('inbox').close();
    toast('On screen. Press Clear to take it off.');
    return;
  }
  if (act === 'done') r.done = !r.done;
  if (act === 'delete') {
    if (e.target.textContent !== 'Click again to delete') { e.target.textContent = 'Click again to delete'; return; }
    inbox = inbox.filter((x) => x !== r);
  }
  api.requests.save(inbox);
  renderInbox();
});
$('inboxCopy').onclick = async () => {
  const f = $('inboxFilter').value;
  const list = inbox.filter((r) => (f === 'open' ? !r.done : f === 'all' ? true : r.kind === f));
  await navigator.clipboard.writeText(list.map((r) => `${KIND[r.kind]}${r.name ? ` from ${r.name}` : ''} (${new Date(r.at).toLocaleString()}):\n${r.text}`).join('\n\n'));
  toast(`Copied ${list.length}`);
};
renderInbox();

// ---------- stage display: what comes next, messages, captions ----------

function sendNext(slide) {
  let next = null;
  if (slide.kind === 'verse') {
    const p = (slide.part && state.parts?.[slide.part.index + 1]) || stepPassage(state.bible, slide, 1);
    if (p) next = { label: p.reference, text: p.verses.map((v) => v.text).join(' ') };
  } else if (slide.kind === 'lyrics' || slide.kind === 'page') {
    next = (slide.kind === 'lyrics' ? songs?.peekNext() : slides?.peekNext()) || null;
  }
  const planNext = !$('planNextBtn').hidden && !$('planNextBtn').disabled ? $('planNextBtn').textContent.replace(/^Next: | ›$/g, '') : '';
  api.sendNext(next || planNext ? { ...(next || { label: '', text: '' }), plan: planNext } : null);
}
$('stageMsgSend').onclick = () => {
  const text = $('stageMsg').value.trim();
  if (!text) return;
  api.sendStageMessage({ text, at: Date.now() });
  toast('Message sent to the stage display');
};
$('stageMsg').addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') $('stageMsgSend').click(); });
$('stageMsgClear').onclick = () => { api.sendStageMessage(null); $('stageMsg').value = ''; };

let captions = state.settings.captions || [];
function renderCaptions() {
  $('captionList').innerHTML = captions.length
    ? captions.map((c, i) => `<li data-i="${i}"><div class="item-row"><span class="item-ref">${esc(c.name)}</span><span class="hint-inline">${esc(c.role || '')}</span><button type="button" class="btn gold small" data-c="show">Show</button><button type="button" class="icon-btn" data-c="remove" title="Remove">&times;</button></div></li>`).join('')
    : '<li class="empty">Add the people who speak, e.g. the pastor, guest ministers and the worship leader.</li>';
}
$('captionBtn').onclick = () => { $('captionPanel').hidden = !$('captionPanel').hidden; renderCaptions(); };
$('captionForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = $('capName').value.trim();
  if (!name) return;
  captions.push({ name, role: $('capRole').value.trim() });
  applySettings({ captions });
  $('capName').value = $('capRole').value = '';
  renderCaptions();
});
for (const id of ['capName', 'capRole']) $(id).addEventListener('keydown', (e) => e.stopPropagation());
$('captionList').addEventListener('click', (e) => {
  const act = e.target.closest('[data-c]')?.dataset.c;
  const i = +e.target.closest('li[data-i]')?.dataset.i;
  if (!act || Number.isNaN(i)) return;
  if (act === 'show') goLive({ kind: 'caption', name: captions[i].name, role: captions[i].role, reference: captions[i].name });
  if (act === 'remove') { captions.splice(i, 1); applySettings({ captions }); renderCaptions(); }
});

// ---------- practice with a recording, and tuning ----------

const practice = initPractice({ api, $, esc, toast, state, onText: handleSpeech, onStatus: setListenStatus, version: await api.appVersion() });
// ✓ / ✗ on a detection while practising.
$('detections').addEventListener('click', (e) => {
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act !== 'right' && act !== 'wrong') return;
  e.stopImmediatePropagation();
  const d = state.detections[+e.target.closest('li[data-i]')?.dataset.i];
  if (!d?.tune) return;
  d.mark = d.mark === act ? null : act;
  practice.mark(d.tune, act);
  renderDetections();
}, true);
// "+ Missed verse" on a transcript line while practising.
$('transcript').addEventListener('click', (e) => {
  const b = e.target.closest('.miss-btn');
  if (!b) return;
  e.stopImmediatePropagation();
  const p = b.closest('p[data-tline]');
  const input = Object.assign(document.createElement('input'), { className: 'miss-input', placeholder: 'Which verse? e.g. Psalm 119:8' });
  b.replaceWith(input);
  input.focus();
  input.addEventListener('keydown', (ev) => {
    ev.stopPropagation();
    if (ev.key === 'Escape') input.remove();
    if (ev.key !== 'Enter') return;
    const label = practice.addMissed(+p.dataset.tline, input.value.trim());
    if (label) { input.replaceWith(Object.assign(document.createElement('span'), { className: 'miss-tag', textContent: `missed: ${label}` })); toast(`Noted: SAM Jet should have caught ${label} here`); }
  });
}, true);

// Settings → test the AI with a short story, so the church sees at once that the key works.
$('aiTest').onclick = async () => {
  $('aiTestResult').textContent = 'Asking Claude…';
  try {
    await api.setSettings({ anthropicKey: $('anthropicKey').value.trim() || state.settings.anthropicKey || '' });
    const found = await api.studio.findAllusions('Remember when young David ran to face Goliath the giant with only a sling and a stone.', []);
    $('aiTestResult').textContent = found.length
      ? `It works: ${found.map((f) => `${f.reference} (${f.why})`).join('; ')}`
      : 'Claude answered, but named no passage. Try again, or tell the SAM Jet team.';
  } catch (err) {
    $('aiTestResult').textContent = `It didn't work: ${cleanErr(err)}`;
  }
};

// ---------- live words: captions for phones and subtitles, and translation ----------

let wordSeq = 0;
const chunker = createChunker();
let chunkTimer = null;
let translateFails = 0;
const cleanErr = (err) => String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
function shareWords(text) {
  if (!state.settings.liveWords) return;
  api.sendWords({ id: `o${++wordSeq}`, text });
  const lang = (state.settings.liveLanguage || '').trim();
  if (!lang || !state.settings.anthropicKey) return;
  clearTimeout(chunkTimer);
  const ready = chunker.add(text);
  if (ready) translatePassage(ready, lang);
  // After a pause, translate what is waiting.
  else chunkTimer = setTimeout(() => { const rest = chunker.flush(); if (rest) translatePassage(rest, lang); }, 5000);
}
async function translatePassage(text, lang) {
  const id = `t${++wordSeq}`;
  try {
    const translated = await api.studio.translateLive(text, lang);
    if (translated) api.sendWords({ id, translated, lang });
    translateFails = 0;
  } catch (err) {
    translateFails++;
    if (translateFails === 1 || translateFails % 10 === 0) toast(`Live translation: ${cleanErr(err)}`);
  }
}

$('liveLanguages').innerHTML = LIVE_LANGUAGES.map((l) => `<option value="${l}"></option>`).join('');
for (const id of ['liveLanguage']) $(id).addEventListener('keydown', (e) => e.stopPropagation());

// ---------- quick slides: one-click messages ----------

let quick = state.settings.quickSlides || DEFAULT_QUICK;
function renderQuick() {
  $('quickList').innerHTML = quick.map((q, i) => `<button type="button" class="btn ghost small quick-item${state.live.quick === q.id ? ' on' : ''}" data-q="${i}" title="${esc(q.text || q.title)}">${esc(q.title)}</button>`).join('');
  api.sendQuick?.(quick.map((q) => ({ id: q.id, title: q.title })));
}
// The highlighted message follows what is on screen, also when a phone put it up.
function markQuick() {
  for (const b of $('quickList').children) b.classList.toggle('on', quick[+b.dataset.q]?.id === state.live.quick);
}
$('quickBtn').onclick = () => { $('quickPanel').hidden = !$('quickPanel').hidden; renderQuick(); };
$('quickList').addEventListener('click', (e) => {
  const b = e.target.closest('[data-q]');
  if (b) goLive(quickSlide(quick[+b.dataset.q]));
});
$('quickList').addEventListener('contextmenu', (e) => {
  const b = e.target.closest('[data-q]');
  if (!b) return;
  e.preventDefault();
  const q = quick[+b.dataset.q];
  quick = quick.filter((x) => x !== q);
  applySettings({ quickSlides: quick });
  renderQuick();
  toast(`Removed “${q.title}”`);
});
$('quickForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const title = $('quickTitle').value.trim();
  if (!title) return;
  quick = [...quick, { id: `q${Date.now().toString(36)}`, title, text: $('quickText').value.trim() }];
  applySettings({ quickSlides: quick });
  $('quickTitle').value = $('quickText').value = '';
  renderQuick();
});
for (const id of ['quickTitle', 'quickText']) $(id).addEventListener('keydown', (e) => e.stopPropagation());
function showQuick(id) {
  const q = quick.find((x) => x.id === id);
  if (q) goLive(quickSlide(q));
}

// ---------- remote control (Stream Deck, Companion, OSC) ----------

api.on('remote:command', (msg) => {
  const cmd = typeof msg === 'string' ? msg : msg.cmd;
  if (cmd === 'show') {
    // "John 3:16" typed on the phone remote: show it straight away.
    const ref = findReferences(msg.ref || '', { mode: 'search', counts: state.counts })[0];
    const p = ref && getPassage(state.bible, ref.verseStart ? ref : { ...ref, verseStart: 1, verseEnd: 1 });
    if (p) goLive(p);
    else toast(`The phone remote asked for "${msg.ref}", which isn't a reference SAM Jet recognises`);
    return;
  }
  if (cmd === 'next') step(1);
  else if (cmd === 'prev') step(-1);
  else if (cmd === 'clear') clearScreen();
  else if (cmd === 'black') toggleBlack();
  else if (cmd === 'logo') goLive({ kind: 'logo' });
  else if (cmd === 'live') setLiveLink(!state.liveLink);
  else if (cmd === 'play' || cmd === 'pause') media?.remote(cmd);
  else if (cmd === 'fade') media?.fadeMusic();
  else if (cmd === 'quick') showQuick(msg.ref);
  else if (cmd === 'say' && msg.text) goLive({ kind: 'page', layout: 'text', title: msg.text, lines: [], reference: msg.text.slice(0, 40) });
  else if (cmd === 'plan') plan?.next();
  else if (cmd === 'planitem' && Number.isInteger(msg.i)) plan?.start(msg.i);
});

// ---------- ushers: attendance and first timers ----------

function welcomeFirstTimers(list) {
  if (!list?.length) return toast('No first timers yet. Ushers add them on their phones (Outputs → Phones).');
  const church = state.settings.churchName || 'Salvation Gospel Mission International';
  goLive({ kind: 'page', layout: 'text', title: list.length === 1 ? 'Welcome to our first timer' : 'Welcome to our first timers', lines: list.map((f) => f.name + (f.from ? ` (${f.from})` : '')), reference: 'Welcome first timers', notes: `We are glad you are here at ${church}.` });
  toast('The welcome is on screen');
}
api.on('ushers:update', (a) => toast(`Ushers: ${a.total} in church${a.firstTimers.length ? `, ${a.firstTimers.length} first timer${a.firstTimers.length === 1 ? '' : 's'}` : ''}`));

// ---------- the screen as a picture ----------

$('pictureBtn').onclick = () => { $('picturePanel').hidden = !$('picturePanel').hidden; };
async function capture(save) {
  if (['blank', 'black'].includes(state.live.kind)) return toast('Put something on screen first');
  $('picturePanel').hidden = true;
  const r = await api.captureSlide(state.live, save);
  if (r?.copied) toast('Copied the picture. Paste it into WhatsApp, an email or a flyer.');
  if (r?.saved) toast(`Saved ${r.saved}`);
}
$('pictureCopy').onclick = () => capture(false);
$('pictureSave').onclick = () => capture(true);

// ---------- backup folder ----------

function drawBackupFolder() {
  const dir = state.settings.backupFolder;
  $('backupFolderNote').textContent = dir ? `Each day's backup is also copied to ${dir}` : 'For example a USB stick, or a OneDrive or Google Drive folder, so the backups are safe if this computer fails.';
  $('backupFolderOff').hidden = !dir;
}
$('backupFolderBtn').onclick = async () => {
  try {
    const dir = await api.backup.pickFolder();
    if (!dir) return;
    state.settings = await api.getSettings();
    drawBackupFolder();
    toast(`Today's backup is in ${dir}`);
  } catch (err) {
    toast(String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
  }
};
$('backupFolderOff').onclick = async () => { await applySettings({ backupFolder: '' }); drawBackupFolder(); };

// ---------- the look on the main screen, one click away ----------

function fillLookPick() {
  const themes = [...BUILT_IN, ...(state.settings.themes || [])];
  const main = outputsFrom(state.settings)[0];
  $('lookPick').innerHTML = themes.map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('');
  $('lookPick').value = themes.some((t) => t.id === main.themeId) ? main.themeId : 'full';
}
$('lookPick').addEventListener('focus', fillLookPick);
$('lookPick').addEventListener('keydown', (e) => e.stopPropagation());
$('lookPick').onchange = async (e) => {
  const list = outputsFrom(state.settings);
  list[0] = { ...list[0], themeId: e.target.value };
  await applySettings({ outputs: list, theme: e.target.value });
  toast(`${list[0].name} now uses ${e.target.selectedOptions[0].textContent}`);
};

// ---------- getting started (for new media volunteers) ----------

let outputStatus = { open: [], stage: false };
api.on('output:state', (st) => { outputStatus = st; if ($('startDialog').open) renderStart(); });
const STEPS = [
  { id: 'screen', title: 'Connect the projector and open it', how: 'Outputs → choose the screen → Open. SAM Jet opens it again by itself next time.', done: () => outputStatus.open.length > 0, go: () => $('outputsBtn').click() },
  { id: 'look', title: 'Choose how the words look', how: 'Themes: pick or design a theme, then use it on the projector.', done: () => !!state.settings.outputs?.length || !!(state.settings.themes || []).length, go: () => $('themesBtn').click() },
  { id: 'listen', title: 'Add the Deepgram key for live listening', how: 'Settings → Open church setup file (from your media lead), or paste the Deepgram API key. Then press Start listening during the sermon.', done: () => !!state.settings.deepgramKey, go: () => $('settingsBtn').click() },
  { id: 'songs', title: 'Bring your songs in', how: 'Songs → + Add songs: EasyWorship, SongSelect, ProPresenter, OpenSong, Word, PowerPoint…', done: () => (songs?.list() || []).some((s) => !s.draft), go: () => showTab('songs') },
  { id: 'plan', title: 'Build Sunday’s plan', how: 'Plan → add songs, scriptures, slides and parts; save it as “Sunday service”.', done: () => !!(state.settings.plan || []).length, go: () => $('planBtn').click() },
  { id: 'phones', title: 'Let phones connect', how: 'Outputs → Allow other computers on the church network → Apply. Then members, ushers, the band and the prayer team scan their QR codes.', done: () => !!state.settings.server?.network, go: () => $('outputsBtn').click() },
  { id: 'backup', title: 'Keep a backup somewhere safe', how: 'Settings → Backup → Also keep the daily backup in a folder (USB stick, OneDrive, Google Drive).', done: () => !!state.settings.backupFolder, go: () => $('settingsBtn').click() },
  { id: 'ai', title: 'Add the Anthropic key (optional)', how: 'Settings → Anthropic API key: Content Studio and finding passages on a topic.', done: () => !!state.settings.anthropicKey, go: () => $('settingsBtn').click() },
];
function renderStart() {
  const done = STEPS.filter((s) => s.done()).length;
  $('startProgress').textContent = `${done} of ${STEPS.length} done`;
  $('startList').innerHTML = STEPS.map((s, i) => `<li class="${s.done() ? 'done' : ''}"><span class="tick">${s.done() ? '&#10003;' : i + 1}</span><div><b>${esc(s.title)}</b><p class="hint">${esc(s.how)}</p></div><button type="button" class="btn ghost small" data-step="${i}">Show me</button></li>`).join('');
}
function openStart() { renderStart(); $('startDialog').showModal(); }
$('startList').addEventListener('click', (e) => {
  const b = e.target.closest('[data-step]');
  if (!b) return;
  $('startDialog').close();
  STEPS[+b.dataset.step].go();
});
$('startOpen').onclick = () => { $('settings').close(); openStart(); };
$('keysStart').onclick = () => { $('keysDialog').close(); openStart(); };

// ---------- Help guide (F1) ----------

let guide = null;
let helpTopic = null;
async function openHelp(topic) {
  guide ||= guideSections(await api.loadHelp());
  $('helpSearch').value = '';
  renderHelp(topic || helpTopic || guide[0]?.id);
  if (!$('helpDialog').open) $('helpDialog').showModal();
  $('helpSearch').focus();
}
function renderHelp(topicId) {
  const q = $('helpSearch').value.trim();
  const list = searchGuide(guide, q);
  helpTopic = list.some((s) => s.id === topicId) ? topicId : list[0]?.id;
  $('helpList').innerHTML = list.length
    ? list.map((s) => `<li data-id="${s.id}" class="${s.id === helpTopic ? 'selected' : ''}"><b>${esc(s.title)}</b></li>`).join('')
    : '<li class="empty">Nothing in the guide matches. Try fewer words.</li>';
  const s = guide.find((x) => x.id === helpTopic);
  $('helpBody').innerHTML = s ? `<h3>${esc(s.title)}</h3>${guideHtml(s.text)}` : '';
  if (s && q) for (const w of q.toLowerCase().split(/\s+/).filter((x) => x.length > 1)) {
    // Highlight the words searched for (text only, not inside tags).
    $('helpBody').innerHTML = $('helpBody').innerHTML.replace(new RegExp(`(>[^<]*?)(${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'), '$1<mark>$2</mark>');
  }
  $('helpBody').scrollTop = 0;
}
$('helpList').addEventListener('click', (e) => { const li = e.target.closest('li[data-id]'); if (li) renderHelp(li.dataset.id); });
$('helpSearch').addEventListener('input', () => renderHelp(helpTopic));
$('helpSearch').addEventListener('keydown', (e) => e.stopPropagation());
$('helpOpen').onclick = () => { $('settings').close(); openHelp(); };
$('keysHelp').onclick = () => { $('keysDialog').close(); openHelp(); };
document.addEventListener('keydown', (e) => { if (e.key === 'F1') { e.preventDefault(); openHelp(); } });

// ---------- updates ----------

let update = null;
let updateStage = 'none'; // none -> available -> downloading -> ready
// Checks GitHub for a newer version. On Windows the update downloads straight away
// in the background; on a Mac the Update button opens the download page.
async function checkForUpdate({ quiet = true } = {}) {
  if (updateStage === 'downloading' || updateStage === 'ready') return;
  const r = await api.checkUpdate();
  $('updateStatus').textContent = r.error ? `${r.error}. This is SAM Jet ${r.current}.`
    : r.newer ? `SAM Jet ${r.latest} is out (this is ${r.current}).`
    : `This is SAM Jet ${r.current}, the newest version.`;
  update = r.newer ? r : null;
  $('updateBtn').hidden = !update;
  if (!update) return;
  updateStage = 'available';
  $('updateBtn').title = `SAM Jet ${update.latest} is out (this is ${update.current})`;
  if ((await api.updateMode()) === 'install') return downloadUpdate();
  if (!quiet) api.openUpdate(update.url);
  else toast(`SAM Jet ${update.latest} is out. Press Update to download it.`);
}
async function downloadUpdate() {
  updateStage = 'downloading';
  $('updateBtn').lastChild.textContent = '0%';
  $('updateBtn').title = `Downloading SAM Jet ${update.latest} in the background`;
  const r = await api.installUpdate();
  if (r?.ready) {
    updateStage = 'ready';
    $('updateBtn').lastChild.textContent = 'Restart';
    $('updateBtn').title = `SAM Jet ${update.latest} is ready. Press to restart into it now; it also installs when SAM Jet is closed and opened again.`;
    toast(`SAM Jet ${update.latest} is ready: press Restart (top right), or close and reopen SAM Jet.`);
  } else {
    // Nothing installable on GitHub (or no internet): Update opens the download page instead.
    updateStage = 'available';
    $('updateBtn').lastChild.textContent = 'Update';
    $('updateBtn').title = `SAM Jet ${update.latest} is out. Press to open the download page.`;
  }
}
api.on('update:progress', (pct) => { if (updateStage === 'downloading') $('updateBtn').lastChild.textContent = `${pct}%`; });
$('updateBtn').onclick = async () => {
  if (!update || updateStage === 'downloading') return;
  if (updateStage === 'ready') return api.restartToUpdate();
  if ((await api.updateMode()) === 'install') return downloadUpdate();
  api.openUpdate(update.url);
};
$('checkNow').onclick = () => checkForUpdate({ quiet: false });
function maybeCheckForUpdate() {
  if (state.settings.checkUpdates === false) return;
  // Every time SAM Jet opens, and every two hours while it runs.
  setTimeout(() => checkForUpdate().catch(() => {}), 3000);
  setInterval(() => checkForUpdate().catch(() => {}), 2 * 3600 * 1000);
}

// ---------- your own Bibles (Settings) ----------

let pendingBible = null;
// Settings → Online Bibles: the Bibles the church's API.Bible key can use, to tick.
let apiBibleAll = null;
let apiBibleChosen = new Map();
function drawApiBibles() {
  const f = $('apiBibleFilter').value.trim().toLowerCase();
  const list = apiBibleAll || [...apiBibleChosen.values()].map((b) => ({ ...b, chosen: true }));
  $('apiBibleFilter').hidden = !apiBibleAll;
  const shown = list.filter((b) => !f || `${b.abbr} ${b.name} ${b.language || ''}`.toLowerCase().includes(f)).slice(0, 200);
  $('apiBibleList').innerHTML = shown.length
    ? shown.map((b) => `<li><label class="toggle"><input type="checkbox" data-api="${esc(b.id)}" ${apiBibleChosen.has(b.id) ? 'checked' : ''} /> <span><b>${esc(b.abbr)}</b> ${esc(b.name)} <small>${esc(b.language || '')}</small></span></label></li>`).join('')
    : `<li class="empty">${apiBibleAll ? 'No Bible matches.' : 'None yet: add your key and press “Show the Bibles this key can use”.'}</li>`;
}
$('apiBibleList').addEventListener('change', (e) => {
  const id = e.target.dataset.api;
  if (!id) return;
  const b = (apiBibleAll || []).find((x) => x.id === id) || apiBibleChosen.get(id);
  if (e.target.checked && b) apiBibleChosen.set(id, { id: b.id, abbr: b.abbr, name: b.name });
  else apiBibleChosen.delete(id);
});
$('apiBibleFilter').addEventListener('input', drawApiBibles);
$('apiBibleFilter').addEventListener('keydown', (e) => e.stopPropagation());
$('apiBibleLink').onclick = (e) => { e.preventDefault(); api.apiBible.open(); };
$('apiBibleLoad').onclick = async () => {
  $('apiBibleStatus').textContent = 'Asking API.Bible…';
  try {
    const all = await api.apiBible.list($('apiBibleKey').value.trim());
    apiBibleAll = all.map((b) => ({ id: b.id, abbr: shortName(b), name: b.name, language: b.language }))
      .sort((a, b) => (a.language === 'English' ? 0 : 1) - (b.language === 'English' ? 0 : 1) || a.abbr.localeCompare(b.abbr));
    $('apiBibleStatus').textContent = `It works: ${all.length} Bibles. Tick the ones to use (they appear in the translation list), then Save.`;
    drawApiBibles();
  } catch (err) {
    $('apiBibleStatus').textContent = cleanErr(err);
  }
};

function renderMyBibles() {
  const mine = state.translations.filter((t) => t.imported);
  $('myBibles').innerHTML = mine.length
    ? mine.map((t) => `<li data-id="${esc(t.id)}"><div class="item-row"><span class="item-ref">${esc(t.id)}</span><span class="hint-inline">${esc(t.name)}</span><button type="button" class="btn ghost small danger-text" data-b="remove">Remove</button></div></li>`).join('')
    : '<li class="empty">No imported Bibles yet.</li>';
}
$('bibleImport').onclick = async () => {
  $('bibleImport').disabled = true;
  $('bibleImport').textContent = 'Reading the Bible…';
  try {
    const r = await api.importBible();
    if (!r) return;
    if (r.error) return toast(r.error);
    pendingBible = r;
    const missing = r.total - r.filled;
    $('bibleFound').innerHTML = `<b>${esc(r.file)}</b> (${esc(r.format)}): ${r.filled.toLocaleString()} verses in ${r.booksFound} books.${r.booksFound < 66 ? ` ${66 - r.booksFound} books are missing, so only part of the Bible will be there.` : missing > 50 ? ` ${missing.toLocaleString()} verses are empty (some translations join or leave out verses).` : ''}`;
    $('bibleSample').textContent = r.sample ? `John 3:16  ${r.sample}` : '';
    $('bibleName').value = r.name;
    $('bibleId').value = r.id;
    $('bibleConfirm').hidden = false;
  } finally {
    $('bibleImport').disabled = false;
    $('bibleImport').innerHTML = 'Import a Bible&hellip;';
  }
};
$('bibleCancel').onclick = () => { pendingBible = null; $('bibleConfirm').hidden = true; };
$('bibleSave').onclick = async () => {
  if (!pendingBible) return;
  try {
    const saved = await api.saveImportedBible({ token: pendingBible.token, id: $('bibleId').value.trim(), name: $('bibleName').value.trim() });
    pendingBible = null;
    $('bibleConfirm').hidden = true;
    state.bibles.delete(saved.id);
    await fillTranslations();
    toast(`${saved.name} added. Choose ${saved.id} beside the search box to use it.`);
  } catch (err) {
    toast(String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
  }
};
for (const id of ['bibleName', 'bibleId']) $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });
$('myBibles').addEventListener('click', async (e) => {
  const li = e.target.closest('li[data-id]');
  if (!li || e.target.dataset.b !== 'remove') return;
  if (e.target.textContent !== 'Click again to remove') { e.target.textContent = 'Click again to remove'; return; }
  const id = li.dataset.id;
  if (state.bible?.id === id) await useTranslation('KJV');
  if (state.settings.secondTranslation === id) await applySettings({ secondTranslation: '' });
  await api.removeBible(id);
  state.bibles.delete(id);
  await fillTranslations();
  toast(`Removed ${id}`);
});

// ---------- settings ----------

async function applySettings(patch) {
  state.settings = await api.setSettings(patch);
  renderSlide($('preview'), state.preview || { kind: 'blank' }, state.settings);
  renderSlide($('live'), state.live, state.settings);
}
$('auto').onchange = (e) => {
  applySettings({ autoMode: e.target.checked });
  toast(e.target.checked ? `Auto on: verses at ${state.settings.autoThreshold}%+ go straight to the screen` : 'Auto off: detected verses wait in Preview');
};

async function openSettings() {
  $('dgKey').value = state.settings.deepgramKey || '';
  $('threshold').value = state.settings.autoThreshold;
  $('quoteThreshold').value = state.settings.autoQuoteThreshold ?? 60;
  $('autoClear').value = state.settings.autoClear || 0;
  $('splitWords').value = state.settings.splitWords ?? 80;
  $('checkUpdates').checked = state.settings.checkUpdates !== false;
  $('reopenScreens').checked = state.settings.reopenScreens !== false;
  $('liveWords').checked = !!state.settings.liveWords;
  $('listenWords').value = (state.settings.listenWords || []).join('\n');
  $('aiStories').checked = state.settings.aiStories !== false;
  $('liveLanguage').value = state.settings.liveLanguage || '';
  drawBackupFolder();
  await fillTranslations();
  $('bibleConfirm').hidden = true;
  $('anthropicKey').value = state.settings.anthropicKey || '';
  $('apiBibleKey').value = state.settings.apiBibleKey || '';
  apiBibleChosen = new Map((state.settings.onlineBibles || []).map((b) => [b.id, b]));
  apiBibleAll = null;
  drawApiBibles();
  $('recordSermon').checked = !!state.settings.recordSermon;
  $('ccliLicence').value = state.settings.ccliLicence || '';
  $('lyricLines').value = state.settings.lyricLines || 4;
  $('settings').showModal();
  const inputs = await Transcriber.listInputs().catch(() => []);
  $('micInput').innerHTML = '<option value="">Default input</option>' + inputs.map((d) => `<option value="${esc(d.id)}">${esc(d.label)}</option>`).join('');
  $('micInput').value = state.settings.micDeviceId || '';
}
$('settingsBtn').onclick = openSettings;
$('exportUsage').onclick = () => songs?.exportUsage();
$('openRecordings').onclick = () => api.recording.folder();

// Backups. Restoring asks for a second click after showing what the file holds, then restarts SAM Jet.
const describe = (b) => `${b.songs} songs, ${b.decks} decks, ${b.themes} themes, ${b.transcripts} transcripts and ${b.contents} studio pieces`;
$('backupSave').onclick = async () => {
  const b = await api.backup.save($('backupKeys').checked);
  if (b) $('backupStatus').textContent = `Saved a backup with ${describe(b)}.`;
};
// Church setup file: the keys for a new install, without touching songs or anything else.
const setupErr = (err) => String(err.message || err).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
$('setupSave').onclick = async () => {
  try {
    const r = await api.setup.save();
    if (r) $('setupStatus').textContent = `Saved ${r.file}. Send it privately (e.g. WhatsApp to your media team), never post it: it holds the church's keys.`;
  } catch (err) { $('setupStatus').textContent = setupErr(err); }
};
$('setupImport').onclick = async () => {
  try {
    const r = await api.setup.import();
    if (!r) return;
    state.settings = await api.getSettings();
    $('dgKey').value = state.settings.deepgramKey || '';
    $('anthropicKey').value = state.settings.anthropicKey || '';
    $('apiBibleKey').value = state.settings.apiBibleKey || '';
    apiBibleChosen = new Map((state.settings.onlineBibles || []).map((b) => [b.id, b]));
    apiBibleAll = null;
    drawApiBibles();
    await fillTranslations();
    // The online Bible the church uses is ready at once, without restarting SAM Jet.
    if (state.settings.onlineTranslation) useOnline(state.settings.onlineTranslation);
    const names = { deepgramKey: 'Deepgram key', anthropicKey: 'Anthropic key', apiBibleKey: 'API.Bible key', onlineBibles: 'online Bibles' };
    $('setupStatus').textContent = `Added: ${r.keys.filter((k) => names[k]).map((k) => names[k]).join(', ')}. You're ready to listen.`;
  } catch (err) { $('setupStatus').textContent = setupErr(err); }
};
$('backupPick').onclick = async () => {
  try {
    const b = await api.backup.pick();
    if (!b) return;
    $('backupStatus').innerHTML = `${esc(b.file)} (${esc(new Date(b.createdAt).toLocaleString())}) holds ${esc(describe(b))}. Restoring replaces what is in SAM Jet now (a copy of it is kept). <button type="button" class="btn danger small" id="backupRestore">Restore and restart</button>`;
    $('backupRestore').onclick = () => api.backup.restore();
  } catch (err) {
    $('backupStatus').textContent = String(err.message || err).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
  }
};
$('settings').addEventListener('close', () => {
  if ($('settings').returnValue !== 'save') return;
  applySettings({
    deepgramKey: $('dgKey').value.trim(),
    anthropicKey: $('anthropicKey').value.trim(),
    apiBibleKey: $('apiBibleKey').value.trim(),
    onlineBibles: [...apiBibleChosen.values()],
    secondTranslation: $('secondTranslation').value,
    recordSermon: $('recordSermon').checked,
    micDeviceId: $('micInput').value,
    autoThreshold: Math.max(50, Math.min(100, +$('threshold').value || 90)),
    autoQuoteThreshold: Math.max(35, Math.min(101, +$('quoteThreshold').value || 60)),
    autoClear: Math.max(0, Math.min(600, Math.round(+$('autoClear').value || 0))),
    splitWords: Math.max(0, Math.min(500, Math.round(+$('splitWords').value || 0))),
    checkUpdates: $('checkUpdates').checked,
    reopenScreens: $('reopenScreens').checked,
    liveWords: $('liveWords').checked,
    listenWords: $('listenWords').value.split('\n').map((w) => w.trim()).filter(Boolean).slice(0, 50),
    aiStories: $('aiStories').checked,
    liveLanguage: $('liveLanguage').value.trim().slice(0, 40),
    ccliLicence: $('ccliLicence').value.trim(),
    lyricLines: Math.max(1, Math.min(8, Math.round(+$('lyricLines').value || 4))),
  }).then(() => {
    fillTranslations();
    songs?.refresh();
    if (state.live.kind === 'verse') goLive({ ...state.live, second: undefined }, { quiet: true });
    if (state.preview?.kind === 'verse') setPreview({ ...state.preview, second: undefined }, { fromSwap: true });
    toast('Settings saved');
  });
});

// ---------- timer ----------

function setTimer(t) {
  state.timer = t;
  api.sendTimer(t);
  drawTimer();
  renderRunOrder();
}

// Keep the run order saved so it can be prepared before the service.
let saveRunTimer;
function saveRunOrder() {
  clearTimeout(saveRunTimer);
  saveRunTimer = setTimeout(() => api.setSettings({ runOrder: state.timer.parts }).then((s) => (state.settings = s)), 400);
}
function setParts(parts) {
  let t = { ...state.timer, parts };
  if (t.index >= parts.length) t = stop(t);
  setTimer(t);
  saveRunOrder();
}

function drawTimer() {
  const now = Date.now();
  const view = timerView(state.timer, state.look, now);
  const content = state.live.kind !== 'blank' && state.live.kind !== 'black';
  $('liveTimer').classList.toggle('lower-third-live', content && findTheme(state.settings.themes, state.settings.theme).layout !== 'full');
  renderTimer($('liveTimer'), state.timer, state.look, { placement: content ? 'corner' : 'center', visible: state.look.showOnMain !== false && state.live.kind !== 'black', now });
  if ($('timerDialog').open) {
    const sample = view.active ? state.timer : startPart(newTimer([{ name: 'Sermon', seconds: 2700 }]), 0, now);
    renderTimer($('timerSampleLayer'), sample, state.look, { placement: 'center', now });
  }
  $('timerBar').hidden = !view.active;
  if (!view.active) return;
  $('tbName').textContent = view.name;
  $('tbClock').textContent = view.text;
  $('tbClock').className = `tb-clock ${view.phase}`;
  $('tbNext').textContent = view.next ? `Next: ${view.next}` : 'Last part';
  $('tbPause').textContent = view.running ? 'Pause' : 'Resume';
  $('tbNextBtn').textContent = view.next ? 'Next part ›' : 'Finish';
}
setInterval(drawTimer, 250);

$('tbPause').onclick = () => setTimer(state.timer.running ? pause(state.timer, Date.now()) : resume(state.timer, Date.now()));
$('tbPlus').onclick = () => setTimer(adjust(state.timer, 60));
$('tbMinus').onclick = () => setTimer(adjust(state.timer, -60));
$('tbNextBtn').onclick = () => setTimer(nextPart(state.timer, Date.now()));
$('tbStop').onclick = () => setTimer(stop(state.timer));

function renderRunOrder() {
  const ol = $('runOrder');
  const parts = state.timer.parts;
  if (!parts.length) {
    ol.innerHTML = '<li class="empty">No parts yet. Add one, or paste your order of service below.</li>';
    return;
  }
  // Don't redraw a row while someone is typing in it.
  if (ol.contains(document.activeElement) && ol.children.length === parts.length) {
    [...ol.children].forEach((li, i) => li.classList.toggle('current', i === state.timer.index));
    return;
  }
  ol.innerHTML = parts
    .map((p, i) => `<li data-i="${i}" class="${i === state.timer.index ? 'current' : ''}">
      <button type="button" class="icon-btn play" data-run="start" title="Start this part">&#9654;</button>
      <input class="rn-name" data-field="name" value="${esc(p.name)}" maxlength="60" />
      <input class="rn-min" data-field="minutes" type="number" min="0" max="600" step="1" value="${Math.round(p.seconds / 6) / 10}" />
      <span class="rn-unit">min</span>
      <button type="button" class="icon-btn" data-run="up" title="Move up">&uarr;</button>
      <button type="button" class="icon-btn" data-run="down" title="Move down">&darr;</button>
      <button type="button" class="icon-btn" data-run="remove" title="Remove">&times;</button>
    </li>`)
    .join('');
}

$('runOrder').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-run]');
  if (!btn) return;
  const i = +btn.closest('li').dataset.i;
  const parts = [...state.timer.parts];
  const action = btn.dataset.run;
  if (action === 'start') {
    setTimer(startPart(state.timer, i, Date.now()));
    toast(`Timer started: ${parts[i].name}`);
  } else if (action === 'remove') {
    parts.splice(i, 1);
    const t = state.timer;
    // Keep the running part running if a different row is removed.
    const index = i === t.index ? -1 : i < t.index ? t.index - 1 : t.index;
    state.timer = index < 0 ? stop(t) : { ...t, index };
    setParts(parts);
  } else {
    const j = action === 'up' ? i - 1 : i + 1;
    if (j < 0 || j >= parts.length) return;
    [parts[i], parts[j]] = [parts[j], parts[i]];
    const t = state.timer;
    state.timer = { ...t, index: t.index === i ? j : t.index === j ? i : t.index };
    $('runOrder').innerHTML = '';
    setParts(parts);
  }
});
$('runOrder').addEventListener('input', (e) => {
  const input = e.target.closest('[data-field]');
  if (!input) return;
  const i = +input.closest('li').dataset.i;
  const parts = [...state.timer.parts];
  if (input.dataset.field === 'name') parts[i] = { ...parts[i], name: input.value.slice(0, 60) };
  else parts[i] = { ...parts[i], seconds: Math.max(0, Math.round((+input.value || 0) * 60)) };
  setParts(parts);
});
$('addPart').onclick = () => {
  $('runOrder').innerHTML = '';
  setParts([...state.timer.parts, { name: 'New part', seconds: 300 }]);
  const inputs = $('runOrder').querySelectorAll('.rn-name');
  inputs[inputs.length - 1]?.select();
};
$('clearParts').onclick = () => {
  state.timer = stop(state.timer);
  setParts([]);
};

function importRunOrder(text) {
  const parts = parseRunOrder(text);
  if (!parts.length) {
    toast('No service parts found in that text.');
    return;
  }
  $('runOrder').innerHTML = '';
  if ($('runReplace').checked) state.timer = stop(state.timer);
  setParts($('runReplace').checked ? parts : [...state.timer.parts, ...parts]);
  toast(`Added ${parts.length} part${parts.length === 1 ? '' : 's'} to the run order`);
}
$('runImport').onclick = () => {
  importRunOrder($('runPaste').value);
  $('runPaste').value = '';
};
$('runFile').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  const status = $('runFileStatus');
  try {
    status.textContent = `Reading ${file.name}…`;
    const text = await readOrderOfService(file);
    $('runPaste').value = text.trim();
    status.textContent = `Read ${file.name}. Check the text above, then press “Add to run order”.`;
  } catch (err) {
    status.textContent = err.message;
  }
};

async function readOrderOfService(file) {
  if (/\.txt$/i.test(file.name) || file.type.startsWith('text/')) return file.text();
  if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
    const { pdfToText } = await import('./pdf-text.js');
    return pdfToText(await file.arrayBuffer());
  }
  if (file.type.startsWith('image/')) {
    const { imageToText } = await import('./image-text.js');
    return imageToText(file, (msg) => ($('runFileStatus').textContent = msg));
  }
  throw new Error('Choose a text file, a PDF or a photo.');
}

// Look settings
const LOOK_FIELDS = {
  tShowMain: ['showOnMain', 'checked'],
  tWarn: ['warnSeconds', 'minutes'],
  tAtZero: ['atZero', 'value'],
  tFont: ['font', 'value'],
  tColor: ['color', 'value'],
  tWarnColor: ['warnColor', 'value'],
  tOverColor: ['overColor', 'value'],
  tCorner: ['corner', 'value'],
  tBackground: ['background', 'value'],
};
for (const [id, [key, kind]] of Object.entries(LOOK_FIELDS)) {
  $(id).addEventListener('input', () => {
    const el = $(id);
    const value = kind === 'checked' ? el.checked : kind === 'minutes' ? Math.max(0, +el.value || 0) * 60 : el.value;
    state.look = { ...state.look, [key]: value };
    api.setSettings({ timerLook: state.look }).then((s) => (state.settings = s));
    drawTimer();
  });
}

async function openTimer() {
  for (const [id, [key, kind]] of Object.entries(LOOK_FIELDS)) {
    const v = state.look[key];
    if (kind === 'checked') $(id).checked = v !== false;
    else if (kind === 'minutes') $(id).value = Math.round(v / 60);
    else $(id).value = v;
  }
  const displays = await api.listDisplays();
  $('tStageDisplay').innerHTML = displays.map((d) => `<option value="${d.id}">${esc(d.label)}</option>`).join('');
  const saved = displays.find((d) => d.id === state.look.stageDisplayId);
  $('tStageDisplay').value = String((saved || displays.find((d) => !d.primary) || displays[0]).id);
  $('runOrder').innerHTML = '';
  renderRunOrder();
  $('timerDialog').showModal();
  renderSlide($('timerSample'), { kind: 'blank' }, { ...state.settings, theme: state.look.background === 'transparent' ? 'green' : 'full' });
  drawTimer();
}
$('timerBtn').onclick = openTimer;
$('tBackground').addEventListener('input', () =>
  renderSlide($('timerSample'), { kind: 'blank' }, { ...state.settings, theme: state.look.background === 'transparent' ? 'green' : 'full' })
);

$('tStageDisplay').onchange = (e) => {
  state.look = { ...state.look, stageDisplayId: +e.target.value };
  api.setSettings({ timerLook: state.look });
  if (state.stageOpen) api.openStage(+e.target.value);
};
$('stageBtn').onclick = () => (state.stageOpen ? api.closeStage() : api.openStage(+$('tStageDisplay').value));
function onStageState(open) {
  if (state.stageOpen === open) return;
  state.stageOpen = open;
  $('stageBtn').textContent = open ? 'Close' : 'Open';
  if (open) api.sendTimer(state.timer);
}

// ---------- keyboard ----------

// Number keys go to that verse of the chapter on screen (or shown). Typing
// "1" then "6" quickly goes to verse 16.
let digits = '';
let digitTimer;
function typeVerseNumber(d) {
  digits += d;
  clearTimeout(digitTimer);
  digitTimer = setTimeout(() => {
    const n = +digits;
    digits = '';
    const base = state.live.kind === 'verse' ? state.live : state.chapter;
    if (!base || !n) return;
    const p = getPassage(state.bible, { bookIndex: base.bookIndex, chapter: base.chapter, verseStart: n, verseEnd: n });
    if (p && p.verses[0]?.text) goLive(p);
    else toast(`${BOOKS[base.bookIndex].name} ${base.chapter} has no verse ${n}`);
  }, 650);
}

document.addEventListener('keydown', (e) => {
  const typing = /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName) || document.querySelector('dialog[open]');
  if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (e.key === '?') return $('keysDialog').showModal();
  if (k === 't') return openTimer();
  if (k === 'c' || k === 'escape') return clearScreen();
  if (k === 'b') return toggleBlack();
  if (k === 'n' && !$('planNextBtn').hidden && !$('planNextBtn').disabled) return plan?.next();
  if (onSongs()) return songs?.handleKey(k, e);
  if (onSlides()) return slides?.handleKey(k, e);
  if (onMedia()) return media?.handleKey(k, e);
  if (!onScriptures()) return;
  if (k === '/') { e.preventDefault(); $('search').focus(); $('search').select(); }
  else if (k === ' ' || k === 'enter') { e.preventDefault(); goLive(state.preview); }
  else if (k === 'l') setLiveLink(!state.liveLink);
  else if (k === 'q') addToQueue(state.preview);
  else if (k === 'arrowright') step(1);
  else if (k === 'arrowleft') step(-1);
  else if (k === '<' || k === ',') stepChapter(-1);
  else if (k === '>' || k === '.') stepChapter(1);
  else if (/^[0-9]$/.test(k)) typeVerseNumber(k);
});

// ---------- helpers ----------

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
let toastTimer;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

// ---------- start ----------

$('auto').checked = state.settings.autoMode;
renderDetections();
renderExcerpts();
renderHistory();
renderQueue();
setPreview(null);
goLive({ kind: 'blank' });
await initBibles();
setMode('ref');
songs = await initSongs({ api, $, esc, toast, state, goLive, showTab });
// A countdown on the Timer (used by the pre-service loop). The run order comes back afterwards.
let countdownEnd = null;
function startCountdown(seconds, name, onEnd) {
  clearTimeout(countdownEnd);
  setTimer(startPart(newTimer([{ name, seconds }]), 0, Date.now()));
  countdownEnd = setTimeout(() => { stopCountdown(); onEnd?.(); }, seconds * 1000);
}
function stopCountdown() {
  if (!countdownEnd) return;
  clearTimeout(countdownEnd);
  countdownEnd = null;
  setTimer(newTimer(state.settings.runOrder || []));
}
slides = await initSlides({ api, $, esc, toast, state, goLive, showTab, startCountdown, stopCountdown, applySettings });
media = await initMedia({ api, $, esc, toast, state, goLive, logEntry, applySettings });
initReport({ api, $, esc, toast, state, inbox: () => inbox, welcome: welcomeFirstTimers });
initLibrary({ api, $, esc, toast, studio: () => studio, openReference: (r) => { showTab('scriptures'); setMode('ref'); $('search').value = r; runSearch(); } });
await initOutputs({ api, $, esc, toast, state, applySettings, onStageState, goLive });
initDesigner({ api, $, esc, toast, state, applySettings });
words = initWordStudy({ api, $, esc, toast, state, goLive, addToQueue, showPane });
plan = initPlan({ api, $, esc, toast, state, applySettings, goLive, logEntry, showTab, setTimer, songs: () => songs?.list(), decks: () => slides?.list(), media: () => media?.list(), presentMedia: (id) => media?.presentMedia(id), presentSong: (id) => songs?.presentSong(id), presentDeck: (id) => slides?.presentDeck(id) });
studio = await initStudio({ api, $, esc, toast, state, applySettings, openSettings, makeSlides: (title, notes) => { showTab('slides'); slides?.buildFromNotes(title, notes); } });
api.sendTimer(state.timer);
renderQuick();
fillLookPick();
// Drag the edges between columns to make them wider or narrower.
for (const [id, key] of [['view-scriptures', 'scriptures'], ['view-slides', 'slides'], ['view-songs', 'songs'], ['view-media', 'media']]) makeResizable($(id), key);
makeResizable(document.querySelector('.workspace'), 'workspace');
// The first time SAM Jet opens, show the checklist.
if (!state.settings.welcomed) { applySettings({ welcomed: true }); setTimeout(openStart, 800); }
maybeCheckForUpdate();
window.addEventListener('resize', () => {
  // Slide pictures fit their new size (after the window or a column changes width).
  clearTimeout(window.refitTimer);
  window.refitTimer = setTimeout(() => { if (onSlides()) slides?.refresh(); if (onSongs()) songs?.refresh(); }, 150);
  renderSlide($('preview'), state.preview || { kind: 'blank' }, state.settings);
  renderSlide($('live'), state.live, state.settings);
});
