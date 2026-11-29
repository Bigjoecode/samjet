import { search, getPassage, stepPassage, verseCounts } from '../shared/bible.js';
import { findReferences } from '../shared/reference-parser.js';
import { renderSlide } from './slide.js';
import { Transcriber } from './transcriber.js';

const api = window.samjet;
const $ = (id) => document.getElementById(id);

const state = {
  settings: await api.getSettings(),
  bibles: new Map(),
  bible: null,
  counts: null,
  results: [],
  selected: -1,
  preview: null,
  live: { kind: 'blank' },
  queue: [],
  detections: [],
  lastRef: null,
  transcriber: null,
  outputOpen: false,
};

// ---------- Bible ----------

async function useTranslation(id) {
  if (!state.bibles.has(id)) state.bibles.set(id, await api.loadBible(id));
  state.bible = state.bibles.get(id);
  state.counts = verseCounts(state.bible);
  await api.setSettings({ translation: id });
  // Re-render anything on screen in the new translation.
  const swap = (p) => (p && p.kind === 'verse' ? getPassage(state.bible, p) : p);
  setPreview(swap(state.preview));
  if (state.live.kind === 'verse') goLive(swap(state.live));
  state.queue = state.queue.map(swap);
  renderQueue();
  runSearch();
}

async function initBibles() {
  const list = await api.listBibles();
  $('translation').innerHTML = list.map((t) => `<option value="${t.id}" title="${t.name}">${t.id} · ${t.name}</option>`).join('');
  const id = list.some((t) => t.id === state.settings.translation) ? state.settings.translation : 'KJV';
  $('translation').value = id;
  await useTranslation(id);
}
$('translation').onchange = (e) => useTranslation(e.target.value);

// ---------- search ----------

function runSearch() {
  const q = $('search').value;
  state.results = q.trim() ? search(state.bible, q) : [];
  state.selected = state.results.length ? 0 : -1;
  renderResults();
}
let searchTimer;
$('search').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(runSearch, 120);
});
$('search').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    if (!state.results.length) return;
    state.selected = (state.selected + (e.key === 'ArrowDown' ? 1 : -1) + state.results.length) % state.results.length;
    renderResults();
    setPreview(state.results[state.selected]);
  } else if (e.key === 'Enter') {
    e.preventDefault();
    runSearch();
    if (state.results[state.selected]) setPreview(state.results[state.selected]);
    if (e.ctrlKey || e.metaKey) goLive(state.preview);
  } else if (e.key === 'Escape') {
    $('search').blur();
  }
});

function passageItem(p, extra = '') {
  const text = p.verses.map((v) => v.text).join(' ');
  return `<div class="item-row"><span class="item-ref">${esc(p.reference)}</span>${extra}</div><div class="item-text">${esc(text)}</div>`;
}

function renderResults() {
  const ol = $('results');
  if (!$('search').value.trim()) { ol.innerHTML = ''; return; }
  if (!state.results.length) { ol.innerHTML = '<li class="empty">Nothing found in this translation.</li>'; return; }
  ol.innerHTML = state.results.map((p, i) => `<li data-i="${i}" class="${i === state.selected ? 'selected' : ''}">${passageItem(p)}</li>`).join('');
  ol.querySelector('.selected')?.scrollIntoView({ block: 'nearest' });
}
$('results').addEventListener('click', (e) => {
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

function setPreview(p) {
  state.preview = p || null;
  renderSlide($('preview'), state.preview || { kind: 'blank' }, state.settings);
  $('goLiveBtn').disabled = !state.preview;
  $('queueBtn').disabled = !state.preview || state.preview.kind !== 'verse';
}

function goLive(slide) {
  if (!slide) return;
  state.live = slide;
  if (slide.kind === 'verse') state.lastRef = slide;
  renderSlide($('live'), slide, state.settings);
  api.show(slide);
  $('prevBtn').disabled = $('nextBtn').disabled = slide.kind !== 'verse';
}

$('goLiveBtn').onclick = () => goLive(state.preview);
$('blankBtn').onclick = () => goLive({ kind: 'blank' });
$('logoBtn').onclick = () => goLive({ kind: 'logo' });
$('prevBtn').onclick = () => step(-1);
$('nextBtn').onclick = () => step(1);
function step(delta) {
  if (state.live.kind !== 'verse') return;
  const next = stepPassage(state.bible, state.live, delta);
  if (next) goLive(next);
}

// ---------- queue ----------

function renderQueue() {
  const ol = $('queue');
  if (!state.queue.length) {
    ol.innerHTML = '<li class="empty">Queue verses before the service, or while the preacher is speaking.</li>';
    return;
  }
  ol.innerHTML = state.queue
    .map((p, i) => `<li data-i="${i}">${passageItem(p, `<button class="icon-btn" data-remove="${i}" title="Remove">×</button>`)}</li>`)
    .join('');
}
function addToQueue(p) {
  if (!p || p.kind !== 'verse') return;
  if (state.queue.some((q) => q.reference === p.reference)) return toast(`${p.reference} is already queued`);
  state.queue.push(p);
  renderQueue();
  toast(`Queued ${p.reference}`);
}
$('queueBtn').onclick = () => addToQueue(state.preview);
$('queue').addEventListener('click', (e) => {
  const rm = e.target.closest('[data-remove]');
  if (rm) { state.queue.splice(+rm.dataset.remove, 1); renderQueue(); return; }
  const li = e.target.closest('li[data-i]');
  if (li) setPreview(state.queue[+li.dataset.i]);
});
$('queue').addEventListener('dblclick', (e) => {
  const li = e.target.closest('li[data-i]');
  if (li) goLive(state.queue[+li.dataset.i]);
});

// ---------- transcript & detection ----------

const transcriptEl = $('transcript');
let interimEl = null;

function handleSpeech({ text, isFinal }) {
  transcriptEl.querySelector('.empty')?.remove();
  const refs = isFinal ? findReferences(text, { mode: 'transcript', counts: state.counts, lastRef: state.lastRef }) : [];
  const html = refs.length ? highlight(text, refs) : esc(text);
  if (!interimEl) {
    interimEl = document.createElement('p');
    transcriptEl.append(interimEl);
  }
  interimEl.innerHTML = html;
  interimEl.className = isFinal ? '' : 'interim';
  if (isFinal) {
    interimEl = null;
    while (transcriptEl.children.length > 200) transcriptEl.firstChild.remove();
    refs.forEach(onDetected);
  }
  transcriptEl.scrollTop = transcriptEl.scrollHeight;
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

function onDetected(ref) {
  const passage = getPassage(state.bible, ref);
  if (!passage) return;
  const now = Date.now();
  const dup = state.detections.find((d) => d.passage.reference === passage.reference && now - d.at < 60000);
  if (dup) return;
  state.lastRef = passage;
  state.detections.unshift({ passage, confidence: ref.confidence, at: now });
  state.detections = state.detections.slice(0, 50);
  renderDetections();
  if (state.settings.autoMode && ref.confidence >= state.settings.autoThreshold) goLive(passage);
  else setPreview(passage);
}

function renderDetections() {
  const ol = $('detections');
  if (!state.detections.length) {
    ol.innerHTML = '<li class="empty">Verses the preacher mentions will collect here.</li>';
    return;
  }
  ol.innerHTML = state.detections
    .map((d, i) => {
      const cls = d.confidence >= 90 ? 'high' : d.confidence >= 75 ? 'mid' : '';
      const time = new Date(d.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      return `<li data-i="${i}">${passageItem(d.passage, `<span class="badge ${cls}">${d.confidence}%</span><span class="badge">${time}</span>`)}</li>`;
    })
    .join('');
}
$('detections').addEventListener('click', (e) => {
  const li = e.target.closest('li[data-i]');
  if (li) setPreview(state.detections[+li.dataset.i].passage);
});
$('detections').addEventListener('dblclick', (e) => {
  const li = e.target.closest('li[data-i]');
  if (li) goLive(state.detections[+li.dataset.i].passage);
});

$('testForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $('testInput').value.trim();
  if (!text) return;
  handleSpeech({ text, isFinal: true });
  $('testInput').value = '';
});

function setListenStatus(status, detail) {
  const el = $('listenStatus');
  el.className = `status ${status}`;
  el.textContent = detail || { connecting: 'Connecting…', listening: 'Listening', stopped: 'Not listening', error: 'Error' }[status];
  const on = status === 'listening' || status === 'connecting';
  $('listenBtn').textContent = on ? 'Stop listening' : 'Start listening';
  $('listenBtn').className = `btn ${on ? 'danger' : 'gold'}`;
}

$('listenBtn').onclick = async () => {
  if (state.transcriber && !state.transcriber.stopped) {
    state.transcriber.stop();
    return;
  }
  if (!state.settings.deepgramKey) {
    toast('Add your Deepgram API key in Settings to start listening.');
    openSettings();
    return;
  }
  state.transcriber = new Transcriber({
    apiKey: state.settings.deepgramKey,
    deviceId: state.settings.micDeviceId,
    onText: handleSpeech,
    onStatus: setListenStatus,
  });
  try {
    await state.transcriber.start();
  } catch (err) {
    setListenStatus('error', err.message);
  }
};

// ---------- output window & displays ----------

async function refreshDisplays() {
  const displays = await api.listDisplays();
  const sel = $('display');
  sel.innerHTML = displays.map((d) => `<option value="${d.id}">${esc(d.label)}</option>`).join('');
  const saved = displays.find((d) => d.id === state.settings.outputDisplayId);
  const external = displays.find((d) => !d.primary);
  sel.value = String((saved || external || displays[0]).id);
}
api.on('displays:changed', refreshDisplays);
$('display').onchange = async (e) => {
  state.settings = await api.setSettings({ outputDisplayId: +e.target.value });
  if (state.outputOpen) api.openOutput(+e.target.value);
};
$('outputBtn').onclick = () => (state.outputOpen ? api.closeOutput() : api.openOutput(+$('display').value));
api.on('output:state', ({ open }) => {
  state.outputOpen = open;
  $('outputBtn').textContent = open ? 'Close output' : 'Open output';
  $('outputBtn').classList.toggle('gold', !open);
});

// ---------- theme, auto, settings ----------

async function applySettings(patch) {
  state.settings = await api.setSettings(patch);
  renderSlide($('preview'), state.preview || { kind: 'blank' }, state.settings);
  renderSlide($('live'), state.live, state.settings);
}
$('theme').onchange = (e) => applySettings({ theme: e.target.value });
$('auto').onchange = (e) => {
  applySettings({ autoMode: e.target.checked });
  toast(e.target.checked ? `Auto on: verses at ${state.settings.autoThreshold}%+ go straight to the screen` : 'Auto off: detected verses wait in Preview');
};

async function openSettings() {
  $('dgKey').value = state.settings.deepgramKey || '';
  $('threshold').value = state.settings.autoThreshold;
  $('fontScale').value = state.settings.fontScale;
  $('settings').showModal();
  const inputs = await Transcriber.listInputs().catch(() => []);
  $('micInput').innerHTML = '<option value="">Default input</option>' + inputs.map((d) => `<option value="${esc(d.id)}">${esc(d.label)}</option>`).join('');
  $('micInput').value = state.settings.micDeviceId || '';
}
$('settingsBtn').onclick = openSettings;
$('settings').addEventListener('close', () => {
  if ($('settings').returnValue !== 'save') return;
  applySettings({
    deepgramKey: $('dgKey').value.trim(),
    micDeviceId: $('micInput').value,
    autoThreshold: Math.max(50, Math.min(100, +$('threshold').value || 90)),
    fontScale: +$('fontScale').value,
  }).then(() => toast('Settings saved'));
});

// ---------- keyboard ----------

document.addEventListener('keydown', (e) => {
  const typing = /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName) || $('settings').open;
  if (typing) return;
  const k = e.key.toLowerCase();
  if (k === '/') { e.preventDefault(); $('search').focus(); $('search').select(); }
  else if (k === ' ' || k === 'enter') { e.preventDefault(); goLive(state.preview); }
  else if (k === 'b' || k === 'escape') goLive({ kind: 'blank' });
  else if (k === 'l') goLive({ kind: 'logo' });
  else if (k === 'q') addToQueue(state.preview);
  else if (k === 'arrowright') step(1);
  else if (k === 'arrowleft') step(-1);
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

$('theme').value = state.settings.theme;
$('auto').checked = state.settings.autoMode;
renderDetections();
setPreview(null);
goLive({ kind: 'blank' });
await Promise.all([initBibles(), refreshDisplays()]);
window.addEventListener('resize', () => {
  renderSlide($('preview'), state.preview || { kind: 'blank' }, state.settings);
  renderSlide($('live'), state.live, state.settings);
});
