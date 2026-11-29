// One output: a projector, livestream or stage screen. It runs in an output
// window, or in a browser (OBS Browser Source) when opened from SAM Jet's web
// server (?web=1). The URL says which output it is: ?output=<id>, or ?role=stage
// for the timer-only stage monitor.
import { renderSlide } from './slide.js';
import { renderTimer } from './timer-view.js';
import { renderAlert } from './alert-view.js';
import { findTheme, outputsFrom, slideForOutput } from '../shared/themes.js';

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

const look = () => findTheme(settings.themes, isStage ? 'full' : output.themeId);
const timerOnly = () => isStage || output.shows === 'timer';

function draw() {
  const theme = look();
  const shown = timerOnly() ? { kind: 'blank' } : slideForOutput(output, slide);
  renderSlide(stage, shown, { ...settings, look: isStage ? { ...theme, background: { ...theme.background, type: 'color', color: '#000000' } } : theme });
  // A transparent theme lets OBS see through to the video behind.
  document.documentElement.classList.toggle('see-through', theme.background.type === 'transparent' && !isStage);
  drawOverlays();
}

function drawOverlays() {
  const theme = look();
  const shown = timerOnly() ? { kind: 'blank' } : slideForOutput(output, slide);
  const content = !['blank', 'black'].includes(shown.kind);
  timerLayer.classList.toggle('lower-third-live', content && theme.layout !== 'full');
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
bridge.on('output:timer', (t) => { timer = t; drawOverlays(); });
bridge.on('output:alert', (a) => { alert = a; drawOverlays(); });
window.addEventListener('resize', draw);
setInterval(drawOverlays, 250);
draw();
