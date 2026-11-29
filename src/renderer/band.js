// Band page: the song on screen with its chords, and the part coming next, for
// musicians' phones and tablets on the church network. Read-only.
import { chordHtml, CHORD_CSS } from '../shared/chord-html.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
document.head.append(Object.assign(document.createElement('style'), { textContent: CHORD_CSS }));

let slide = null;
let next = null;
let size = 30;
try { size = +localStorage.getItem('band-size') || 30; } catch { /* private window */ }

function setSize(n) {
  size = Math.min(64, Math.max(16, n));
  document.documentElement.style.setProperty('--size', `${size}px`);
  try { localStorage.setItem('band-size', String(size)); } catch { /* private window */ }
}
$('smaller').onclick = () => setSize(size - 3);
$('bigger').onclick = () => setSize(size + 3);
setSize(size);

function draw() {
  if (slide?.kind !== 'lyrics') {
    $('title').textContent = 'Band';
    $('key').textContent = '';
    const what = !slide || slide.kind === 'blank' ? 'Nothing on screen' : slide.kind === 'black' ? 'Screen is black' : slide.reference || slide.title || slide.label || 'Not a song';
    $('main').innerHTML = `<p class="quiet">${esc(what)}<br><small>The words and chords appear here when a song is on screen.</small></p>`;
    return;
  }
  $('title').textContent = slide.title || 'Song';
  $('key').textContent = slide.key ? `Key ${slide.key}` : '';
  const nextHtml = next?.lines ? `<div class="next"><p class="part">Next · ${esc(next.label || '')}</p>${chordHtml(next.lines, next.chords)}</div>` : '';
  $('main').innerHTML = `<p class="part">${esc(slide.label)}${slide.part ? ` · ${esc(slide.part)}` : ''}</p><div class="now">${chordHtml(slide.lines, slide.chords)}</div>${nextHtml}`;
}

const events = new EventSource('/events');
events.addEventListener('show', (e) => { slide = JSON.parse(e.data); draw(); });
events.addEventListener('next', (e) => { next = JSON.parse(e.data); draw(); });
events.onopen = () => $('dot').classList.add('on');
events.onerror = () => $('dot').classList.remove('on');
