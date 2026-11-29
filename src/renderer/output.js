// Projector / stream output: shows whatever the operator sends live.
import { renderSlide } from './slide.js';
const stage = document.getElementById('stage');
let settings = {};
let slide = { kind: 'blank' };
const draw = () => renderSlide(stage, slide, settings);
window.samjet.on('output:settings', (s) => { settings = s; draw(); });
window.samjet.on('output:show', (s) => { slide = s; draw(); });
window.addEventListener('resize', draw);
draw();
