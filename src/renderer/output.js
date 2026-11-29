// One output: a projector, livestream or stage screen. It runs in an output
// window, or in a browser (OBS Browser Source) when opened from SAM Jet's web
// server (?web=1). The URL says which output it is: ?output=<id>, or ?role=stage
// for the timer-only stage monitor.
import { renderSlide } from './slide.js';
import { renderTimer } from './timer-view.js';
import { DEFAULT_LOOK, timerView } from '../shared/timer.js';
import { renderAlert } from './alert-view.js';
import { findTheme, outputsFrom, slideForOutput } from '../shared/themes.js';
import { chordHtml, CHORD_CSS } from '../shared/chord-html.js';
import { applyMedia } from './slide.js';

document.head.append(Object.assign(document.createElement('style'), { textContent: CHORD_CSS }));

const params = new URLSearchParams(location.search);
const isStage = params.get('role') === 'stage';
const outputId = params.get('output') || 'main';
const stage = document.getElementById('stage');
const timerLayer = document.getElementById('timerLayer');
const alertLayer = document.getElementById('alertLayer');

// In a browser there is no Electron bridge: updates arrive from the web server.
const bridge = window.samjet || {
  on(channel, fn) {
    bridge.events ||= new EventSource('/events');
    bridge.events.addEventListener(channel.replace('output:', ''), (e) => fn(JSON.parse(e.data)));
  },
};
if (!window.samjet) document.documentElement.classList.add('web');

let settings = {};
let output = { id: outputId, shows: isStage ? 'timer' : 'all', themeId: 'full', name: '' };
let slide = { kind: 'blank' };
let timer = null;
let alert = null;
let next = null; // what comes next, from the operator
let stageMsg = null; // a message from the media desk

// Songs can have a look of their own on this output.
const look = () => findTheme(settings.themes, isStage ? 'full' : slide.kind === 'lyrics' && output.lyricsThemeId ? output.lyricsThemeId : output.themeId);
const timerOnly = () => isStage || output.shows === 'timer';

// Stage display: what the preacher or worship leader needs, large and plain.
const plainText = (s) => {
  if (!s) return '';
  if (s.kind === 'verse') return s.verses.map((v) => v.text).join(' ');
  if (s.kind === 'lyrics') return s.lines.join('\n');
  if (s.kind === 'text') return `“${s.text}”`;
  if (s.kind === 'page') return [s.title, ...(s.lines || [])].filter(Boolean).join('\n');
  if (s.kind === 'caption') return `${s.name}${s.role ? ` · ${s.role}` : ''}`;
  if (s.kind === 'media') return `${s.mediaType === 'video' ? 'Video' : 'Picture'}: ${s.label || ''}`;
  return '';
};
const plainLabel = (s) => (s ? s.reference || s.title || '' : '');
function drawStage() {
  stage.className = 'stage-display';
  stage.removeAttribute('style');
  const now = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const esc = (t) => String(t).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  const nowText = slide.kind === 'black' ? 'Screen is black' : slide.kind === 'blank' ? '' : plainText(slide);
  // Musicians: chords over the words, when this screen is set to show them.
  const withChords = (s) => output.chords && s?.chords && s.lines;
  const nowHtml = withChords(slide) ? chordHtml(slide.lines, slide.chords) : esc(nowText);
  const nextHtml = withChords(next) ? chordHtml(next.lines, next.chords) : esc(next?.text || '');
  stage.innerHTML = `<div class="sd-top"><span class="sd-clock">${now}</span><span class="sd-timer" id="sdTimer"></span></div>
    ${stageMsg?.text ? `<div class="sd-msg">${esc(stageMsg.text)}</div>` : ''}
    <div class="sd-now"><div class="sd-label">Now ${esc(plainLabel(slide))}</div><div class="sd-text${withChords(slide) ? ' chords' : ''}">${nowHtml || '<span class="sd-quiet">Nothing on screen</span>'}</div>${slide.kind === 'page' && slide.notes?.trim() ? `<div class="sd-notes"><b>Notes</b> ${esc(slide.notes.trim())}</div>` : ''}</div>
    <div class="sd-next"><div class="sd-label">Next ${esc(next?.label || '')}</div><div class="sd-text${withChords(next) ? ' chords' : ''}">${nextHtml}</div>${next?.plan ? `<div class="sd-plan">Then in the plan: ${esc(next.plan)}</div>` : ''}</div>`;
  fitStage();
}
function fitStage() {
  for (const el of stage.querySelectorAll('.sd-text')) {
    let size = el.closest('.sd-now') ? 9 : 5;
    el.style.fontSize = `${size}vh`;
    while ((el.scrollHeight > el.clientHeight + 2 || el.scrollWidth > el.clientWidth + 2) && size > 2) { size -= 0.4; el.style.fontSize = `${size}vh`; }
  }
}
const isStageDisplay = () => !isStage && output.shows === 'stage';

function draw() {
  if (isStageDisplay()) { drawStage(); drawOverlays(); return; }
  const theme = look();
  const shown = timerOnly() ? { kind: 'blank' } : slideForOutput(output, slide);
  renderSlide(stage, shown, { ...settings, mediaSound: soundOn(), look: isStage ? { ...theme, background: { ...theme.background, type: 'color', color: '#000000' } } : theme });
  if (shown.kind === 'media') applyMedia(stage, mediaCtl, { sound: soundOn() });
  // A transparent theme lets OBS see through to the video behind.
  document.documentElement.classList.toggle('see-through', theme.background.type === 'transparent' && !isStage);
  drawOverlays();
}

function drawOverlays() {
  if (isStageDisplay()) {
    // The timer sits in the top bar; alerts still show.
    const t = document.getElementById('sdTimer');
    if (t) {
      renderTimer(timerLayer, null, {}, { visible: false });
      const view = timerView(timer, { ...DEFAULT_LOOK, ...(settings.timerLook || {}) });
      t.textContent = view.active ? `${view.name} ${view.text}` : '';
      t.className = `sd-timer ${view.active ? view.phase : ''}`;
    }
    const clock = stage.querySelector('.sd-clock');
    if (clock) clock.textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    renderAlert(alertLayer, alert);
    return;
  }
  const theme = look();
  const shown = timerOnly() ? { kind: 'blank' } : slideForOutput(output, slide);
  const content = !['blank', 'black'].includes(shown.kind);
  timerLayer.classList.toggle('lower-third-live', content && theme.layout !== 'full');
  // Words in a lower third already use the bottom of the screen.
  document.body.classList.toggle('subs-hidden', content && theme.layout !== 'full');
  renderTimer(timerLayer, timer, settings.timerLook || {}, {
    placement: content ? 'corner' : 'center',
    // Black means nothing on screen, so the timer goes too (except on a timer-only screen).
    visible: timerOnly() || (settings.timerLook?.showOnMain !== false && shown.kind !== 'black'),
  });
  renderAlert(alertLayer, shown.kind === 'black' ? null : alert);
}

bridge.on('output:settings', (s) => {
  settings = s;
  output = isStage ? output : outputsFrom(s).find((o) => o.id === outputId) || output;
  document.title = isStage ? 'SAM Jet Stage Timer' : `SAM Jet Output – ${output.name || outputId}`;
  draw();
});
bridge.on('output:show', (s) => { slide = s || { kind: 'blank' }; draw(); });
// Subtitles: the preacher's latest words along the bottom, while nothing else is down there.
const subs = Object.assign(document.createElement('div'), { className: 'subtitles' });
document.body.append(subs);
let subsTimer;
bridge.on('output:words', (w) => {
  const mode = output.subtitles;
  const line = mode === 'original' ? w?.text : mode === 'translated' ? w?.translated : null;
  if (!line || isStage) return;
  subs.textContent = line;
  subs.classList.add('on');
  clearTimeout(subsTimer);
  subsTimer = setTimeout(() => subs.classList.remove('on'), 9000);
});
// Videos: play, pause and seek with the operator.
let mediaCtl = null;
const soundOn = () => !isStage && output.shows !== 'stage' && output.shows !== 'timer' && output.sound;
bridge.on('output:media', (m) => { mediaCtl = m; applyMedia(stage, m, { sound: soundOn() }); });
bridge.on('output:timer', (t) => { timer = t; drawOverlays(); });
bridge.on('output:alert', (a) => { alert = a; drawOverlays(); });
bridge.on('output:next', (n) => { next = n; if (isStageDisplay()) draw(); });
bridge.on('output:stagemsg', (m) => { stageMsg = m; if (isStageDisplay()) draw(); });
window.addEventListener('resize', draw);
setInterval(drawOverlays, 250);
draw();
