// Projector / stream output: shows whatever the operator sends live, with the
// service timer on top. Opened with ?role=stage it is a timer-only stage monitor.
import { renderSlide } from './slide.js';
import { renderTimer } from './timer-view.js';

const stage = document.getElementById('stage');
const timerLayer = document.getElementById('timerLayer');
const isStage = new URLSearchParams(location.search).get('role') === 'stage';
let settings = {};
let slide = { kind: 'blank' };
let timer = null;

if (isStage) document.title = 'SAM Jet Stage Timer';

function draw() {
  if (isStage) renderSlide(stage, { kind: 'blank' }, { ...settings, theme: 'lower-third' });
  else renderSlide(stage, slide, settings);
  drawTimer();
}

function drawTimer() {
  const look = settings.timerLook || {};
  const content = !isStage && slide.kind !== 'blank' && slide.kind !== 'black';
  timerLayer.classList.toggle('lower-third-live', content && settings.theme !== 'full');
  renderTimer(timerLayer, timer, look, {
    placement: content ? 'corner' : 'center',
    // Black means nothing on screen, so the timer goes too (except on the stage monitor).
    visible: isStage || (look.showOnMain !== false && slide.kind !== 'black'),
  });
}

window.samjet.on('output:settings', (s) => { settings = s; draw(); });
window.samjet.on('output:show', (s) => { slide = s; draw(); });
window.samjet.on('output:timer', (t) => { timer = t; drawTimer(); });
window.addEventListener('resize', draw);
setInterval(drawTimer, 250);
draw();
