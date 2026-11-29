// Draws one slide into a container. Used by the projector output and by the
// operator's preview and live monitors, so they always look the same.
import { CANVAS, FONTS, findTheme, fontFamily, themeElements, themeLayout } from '../shared/themes.js';
import { buildElement, renderCanvas, sizeText } from './canvas-slide.js';

/** Where a stored video is loaded from: the media scheme in windows, /media/ on the web server. */
export const mediaUrl = (name) => (location.protocol.startsWith('http') ? `/media/${name}` : `samjet-media://media/${name}`);

/** Applies a theme's colours, font, background and layout to a slide container. */
export function applyTheme(container, look) {
  container.classList.remove('theme-full', 'theme-lower-third', 'theme-green', 'at-top', 'no-box', 'no-shadow', 'align-left', 'see-through', 'bg-motion', 'motion-flow', 'motion-aurora', 'motion-waves');
  const layout = themeLayout(look);
  container.classList.add('slide', layout === 'full' ? 'theme-full' : 'theme-lower-third');
  if (layout === 'top') container.classList.add('at-top');
  if (!look.box) container.classList.add('no-box');
  if (!look.shadow) container.classList.add('no-shadow');
  if (look.align === 'left') container.classList.add('align-left');
  const bg = look.background;
  let background;
  if (bg.type === 'transparent') { background = 'transparent'; container.classList.add('see-through'); }
  else if (bg.type === 'color') background = bg.color;
  else if (bg.type === 'image' && bg.image) background = `linear-gradient(rgba(0,0,0,${bg.dim}), rgba(0,0,0,${bg.dim})), url("${bg.image}") center / cover no-repeat, ${bg.color}`;
  else if (bg.type === 'video') background = bg.color;
  else if (bg.type === 'motion') {
    // Moving colour, drawn by the browser engine so it stays light on church PCs (see slide.css).
    container.classList.add('bg-motion', `motion-${bg.motion}`);
    container.style.setProperty('--m1', bg.color);
    container.style.setProperty('--m2', bg.color2);
    container.style.setProperty('--m3', bg.color3);
    background = bg.motion === 'flow' ? `linear-gradient(125deg, ${bg.color}, ${bg.color3}, ${bg.color2}, ${bg.color3}, ${bg.color})` : bg.color;
  }
  else background = `radial-gradient(120% 90% at 50% 0%, color-mix(in srgb, ${bg.color}, #3f6fff 45%), transparent 60%), linear-gradient(180deg, ${bg.color}, ${bg.color2} 85%)`;
  container.style.background = background;
  container.style.color = look.textColor;
  container.style.setProperty('--gold', look.accentColor);
  container.style.setProperty('--t-font', FONTS[look.font]);
}

export function renderSlide(container, slide, settings = {}) {
  // An output passes its own theme as settings.look; everything else uses the main theme.
  const look = settings.look || findTheme(settings.themes, (slide?.kind === 'lyrics' && settings.lyricsTheme) || settings.theme || 'full');
  settings = { ...settings, fontScale: (settings.fontScale || 1) * look.textScale };
  applyTheme(container, look);
  // A background video keeps playing from slide to slide instead of restarting.
  const video = container.querySelector(':scope > video.bg-video');
  // A video from the Media tab keeps playing while the slide is drawn again.
  const media = container.querySelector(':scope > .media-layer');
  container.innerHTML = '';
  if (look.background.type === 'video' && look.background.video && slide?.kind !== 'black' && !settings.noVideo) {
    const src = mediaUrl(look.background.video);
    const v = video && video.dataset.src === src ? video : Object.assign(document.createElement('video'), { className: 'bg-video', muted: true, loop: true, autoplay: true, playsInline: true });
    if (v !== video) { v.dataset.src = src; v.src = src; }
    v.style.filter = `brightness(${1 - look.background.dim})`;
    container.prepend(v);
    v.play?.().catch(() => {});
  }
  container.classList.toggle('slide-black', slide?.kind === 'black');
  if (!slide || slide.kind === 'blank' || slide.kind === 'black') return;
  if (slide.kind === 'logo') {
    container.innerHTML = '<div class="slide-logo"><span class="mark">SAM</span><span class="jet">JET</span><small>Salvation Gospel Mission International</small></div>';
    return;
  }

  if (slide.kind === 'page') {
    renderPage(container, slide, settings, look);
    return;
  }

  if (slide.kind === 'media') {
    container.append(mediaLayer(slide, settings, media));
    return;
  }

  if (slide.kind === 'caption') {
    // A speaker's name and role, as a lower third.
    const box = el('div', 'caption-box');
    box.append(el('div', 'caption-name', slide.name || ''));
    if (slide.role) box.append(el('div', 'caption-role', slide.role));
    container.append(box);
    return;
  }

  // Scripture, lyrics and excerpts are laid out by the theme's canvas elements.
  if (slide.kind === 'verse' || slide.kind === 'lyrics' || slide.kind === 'text' || slide.kind === 'sample') {
    renderCanvas(container, slide, look, { scale: settings.fontScale || 1, designing: settings.designing });
    return;
  }

  if (slide.kind === 'lyrics') {
    // A song slide: the lines, centred. The first slide carries the song details
    // and CCLI notice when a licence number is set.
    const box = el('div', 'slide-box slide-lyrics');
    const body = el('div', 'slide-text');
    for (const line of slide.lines) body.append(el('div', 'lyric-line', line));
    box.append(body);
    if (slide.index === 0 && slide.notice) box.append(el('div', 'slide-notice', slide.notice));
    container.append(box);
    fit(container, body, settings.fontScale || 1);
    return;
  }

  if (slide.kind === 'text') {
    // A line from the sermon (an excerpt), shown as a quote.
    const box = el('div', 'slide-box slide-quote');
    const body = el('div', 'slide-text', `“${slide.text}”`);
    box.append(body);
    if (slide.credit) {
      const ref = el('div', 'slide-ref');
      ref.append(el('span', 'ref-name', slide.credit));
      box.append(ref);
    }
    container.append(box);
    fit(container, body, settings.fontScale || 1);
    return;
  }

  const box = el('div', 'slide-box');
  const body = el('div', 'slide-text');
  const many = slide.verses.length > 1;
  for (const v of slide.verses) {
    const p = el('span', 'verse');
    if (many) p.append(el('sup', null, String(v.n)));
    p.append(document.createTextNode(v.text + ' '));
    body.append(p);
  }
  const ref = el('div', 'slide-ref');
  ref.append(el('span', 'ref-name', slide.reference), el('span', 'ref-tr', slide.translation));
  box.append(body, ref);
  container.append(box);
  fit(container, body, settings.fontScale || 1);
}

// ---------- pictures and videos (Media tab) ----------

function mediaLayer(slide, settings, existing) {
  const id = `${slide.playId || 0}:${slide.file}`;
  let layer = existing?.dataset.play === id ? existing : null;
  if (!layer) {
    layer = el('div', 'media-layer');
    layer.dataset.play = id;
    if (slide.mediaType === 'video') {
      // A paused preview shows a frame from the start; on screen it plays straight away.
      const v = Object.assign(document.createElement('video'), { playsInline: true, preload: settings.mediaPaused ? 'metadata' : 'auto' });
      v.src = mediaUrl(slide.file) + (settings.mediaPaused ? '#t=0.5' : '');
      if (!settings.mediaPaused) v.autoplay = true;
      layer.append(v);
    } else {
      layer.append(Object.assign(document.createElement('img'), { src: mediaUrl(slide.file), alt: '' }));
    }
  }
  layer.classList.toggle('cover', slide.fit === 'cover');
  const v = layer.querySelector('video');
  if (v) {
    v.loop = !!slide.loop;
    v.muted = !settings.mediaSound;
  }
  return layer;
}

/**
 * Plays, pauses or moves a video to where the operator has it:
 * ctl = { playId, file, playing, time, at } (time in seconds at the moment `at`).
 */
export function applyMedia(container, ctl, { sound = false } = {}) {
  const layer = container.querySelector(':scope > .media-layer');
  const v = layer?.querySelector('video');
  if (!v || !ctl || layer.dataset.play !== `${ctl.playId || 0}:${ctl.file}`) return;
  v.muted = !sound;
  const sync = () => {
    const dur = v.duration;
    let t = ctl.playing ? ctl.time + Math.max(0, Date.now() - ctl.at) / 1000 : ctl.time;
    const ended = Number.isFinite(dur) && !v.loop && t >= dur - 0.05;
    if (Number.isFinite(dur) && dur > 0) t = v.loop ? t % dur : Math.min(t, dur);
    if (Math.abs(v.currentTime - t) > 0.6) v.currentTime = t;
    if (ctl.playing && !ended) v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });
    else v.pause();
  };
  if (v.readyState >= 1) sync();
  else v.addEventListener('loadedmetadata', sync, { once: true });
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

// Largest font size (in container-relative units) that keeps the verse inside its box.
function fit(container, body, scale, size) {
  const h = container.clientHeight || 540;
  const lower = /lower-third|green/.test(container.className);
  const maxPx = (size || (lower ? 0.075 : 0.11)) * h * scale;
  const minPx = 0.025 * h;
  let lo = minPx, hi = maxPx;
  body.style.fontSize = `${hi}px`;
  if (!overflows(body)) return;
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) / 2;
    body.style.fontSize = `${mid}px`;
    if (overflows(body)) hi = mid; else lo = mid;
  }
  body.style.fontSize = `${lo}px`;
}
const overflows = (e) => e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1;

// A page from a slide deck. Layouts: title, points, text (announcement),
// scripture, quote and image (a picture, optionally with a caption).
function renderPage(container, page, settings, look) {
  const layout = page.layout || 'text';
  const lines = page.lines || [];
  const box = el('div', `slide-box page page-${layout}`);
  if (look && layout !== 'image') placePage(container, box, look);
  container.append(box);
  if (layout === 'image') {
    container.classList.add('page-picture');
    if (page.image) {
      const img = el('img', 'page-image');
      img.src = page.image;
      img.alt = '';
      box.append(img);
    }
    if (page.title) box.append(el('div', 'page-caption', page.title));
    return;
  }
  container.classList.remove('page-picture');
  // A heading with nothing under it is shown big, like a title.
  if (layout === 'title' || ((layout === 'points' || layout === 'text') && !lines.length)) {
    box.className = 'slide-box page page-title';
    box.append(el('div', 'page-title', page.title || ''));
    if (lines.length) box.append(el('div', 'page-sub', lines.join(' · ')));
    fit(container, box.firstChild, settings.fontScale || 1, 0.16);
    return;
  }
  if (layout === 'quote' || layout === 'scripture') {
    const body = el('div', 'slide-text', layout === 'quote' ? `“${lines.join(' ')}”` : lines.join(' '));
    box.append(body);
    if (page.title) {
      const ref = el('div', 'slide-ref');
      ref.append(el('span', 'ref-name', page.title));
      box.append(ref);
    }
    fit(container, body, settings.fontScale || 1);
    return;
  }
  if (page.title) box.append(el('div', 'page-heading', page.title));
  const body = el(layout === 'points' ? 'ul' : 'div', 'page-body');
  for (const line of lines) body.append(el(layout === 'points' ? 'li' : 'p', null, line));
  box.append(body);
  fit(container, body, settings.fontScale || 1, 0.09);
}

// Slide pages follow the theme: its font, colours and alignment always, and when
// the theme's words area is large enough, its position plus the theme's other
// items (a logo, the church name, a box behind the words).
function placePage(container, box, look) {
  const els = themeElements(look);
  const words = els.find((e) => e.type === 'scripture');
  const ref = els.find((e) => e.type === 'reference');
  if (!words) return;
  const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`; };
  box.style.fontFamily = fontFamily(words.style.font);
  box.style.color = rgba(words.style.color, words.style.opacity);
  box.style.textAlign = words.style.align === 'justify' ? 'left' : words.style.align;
  if (ref) container.style.setProperty('--gold', ref.style.color);
  if (words.h < CANVAS.h * 0.4) return; // lower thirds: pages keep the full screen
  const pad = words.style.padding;
  const cq = (v, of) => `${(v / of) * 100}cq${of === CANVAS.w ? 'w' : 'h'}`;
  box.style.setProperty('inset', `${cq(words.y + pad, CANVAS.h)} auto auto ${cq(words.x + pad, CANVAS.w)}`, 'important');
  box.style.width = cq(words.w - pad * 2, CANVAS.w);
  box.style.height = cq(words.h - pad * 2, CANVAS.h);
  const layer = el('div', 'cv-layer');
  for (const item of els) {
    if (item.type === 'scripture' || item.type === 'reference') {
      // Keep the box behind the words, if the theme has one.
      if (item.type === 'scripture' && item.style.fill.on) layer.append(buildElement({ ...item, type: 'shape' }, { kind: 'none' }));
      continue;
    }
    const node = buildElement(item, { kind: 'none' });
    if (node) layer.append(node);
  }
  container.append(layer);
  sizeText(container);
}
