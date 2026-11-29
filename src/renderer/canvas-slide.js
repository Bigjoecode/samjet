// Draws a slide with a canvas theme: each element (the words, the reference,
// text, shapes, pictures, QR codes) placed on a 1920 x 1080 canvas that scales
// to any screen. Used for scripture, lyrics and excerpts on every output, the
// operator's monitors and the Theme Designer.
import { CANVAS, fontFamily, themeElements } from '../shared/themes.js';

const pct = (v, of) => `${(v / of) * 100}cq${of === CANVAS.w ? 'w' : 'h'}`;
const rgba = (hex, a) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};

/** What an element says for this slide, or null to leave it out. */
export function elementContent(el, slide) {
  if (el.type === 'text') return { text: el.text };
  if (el.type === 'shape' || el.type === 'image' || el.type === 'qr') return {};
  if (el.type === 'scripture') {
    if (slide.kind === 'verse') return { verses: slide.verses, second: slide.second?.text };
    if (slide.kind === 'lyrics') return { lines: slide.lines, second: slide.lines2?.length ? slide.lines2 : null };
    if (slide.kind === 'text') return { text: `“${slide.text}”` };
    if (slide.kind === 'sample') return { text: slide.text };
    return null;
  }
  if (el.type === 'reference') {
    if (slide.kind === 'verse') return { text: `${slide.reference} ${slide.translation}${slide.second ? ` · ${slide.second.translation}` : ''}` };
    if (slide.kind === 'text') return slide.credit ? { text: slide.credit } : null;
    if (slide.kind === 'lyrics') return slide.index === 0 && slide.notice ? { text: slide.notice, small: true } : null;
    if (slide.kind === 'sample') return { text: slide.reference };
    return null;
  }
  return null;
}

/** Builds one element. `designing` keeps empty elements visible in the designer. */
export function buildElement(el, slide, { designing = false } = {}) {
  let content = elementContent(el, slide);
  if (!content) {
    if (!designing) return null;
    content = { text: el.type === 'reference' ? 'Reference' : 'Words', placeholder: true };
  }
  const s = el.style;
  const box = document.createElement('div');
  box.className = `cv-el cv-${el.type}`;
  box.dataset.id = el.id;
  Object.assign(box.style, {
    left: pct(el.x, CANVAS.w),
    top: pct(el.y, CANVAS.h),
    width: pct(el.w, CANVAS.w),
    height: pct(el.h, CANVAS.h),
    borderRadius: pct(s.radius, CANVAS.h),
    padding: pct(s.padding, CANVAS.h),
    background: s.fill.on ? rgba(s.fill.color, s.fill.opacity) : 'transparent',
  });
  if (el.type === 'shape') {
    if (s.shadow.on) box.style.boxShadow = `${pct(s.shadow.x, CANVAS.h)} ${pct(s.shadow.y, CANVAS.h)} ${pct(s.shadow.blur, CANVAS.h)} ${rgba(s.shadow.color, s.shadow.opacity)}`;
    if (s.outline.on) box.style.outline = `${pct(s.outline.width, CANVAS.h)} solid ${s.outline.color}`;
    return box;
  }
  if (el.type === 'image' || el.type === 'qr') {
    if (el.image) {
      const img = document.createElement('img');
      img.src = el.image;
      img.alt = '';
      img.draggable = false;
      box.append(img);
    } else if (designing) box.textContent = el.type === 'qr' ? 'QR code' : 'Picture';
    return box;
  }

  const text = document.createElement('div');
  text.className = 'cv-text';
  Object.assign(text.style, {
    fontFamily: fontFamily(s.font),
    fontWeight: s.weight,
    lineHeight: s.lineHeight,
    letterSpacing: pct(s.letterSpacing, CANVAS.h),
    color: rgba(s.color, s.opacity),
    textAlign: s.align,
    justifyContent: { top: 'flex-start', middle: 'center', bottom: 'flex-end' }[s.valign],
    textDecoration: s.decoration,
    textTransform: { none: 'none', upper: 'uppercase', capitalize: 'capitalize', lower: 'lowercase' }[s.textCase],
    textShadow: s.shadow.on ? `${pct(s.shadow.x, CANVAS.h)} ${pct(s.shadow.y, CANVAS.h)} ${pct(s.shadow.blur, CANVAS.h)} ${rgba(s.shadow.color, s.shadow.opacity)}` : 'none',
  });
  if (s.outline.on && s.outline.width > 0) {
    text.style.webkitTextStroke = `${pct(s.outline.width, CANVAS.h)} ${s.outline.color}`;
    text.style.paintOrder = 'stroke fill';
  }
  const inner = document.createElement('div');
  inner.className = 'cv-inner';
  if (content.verses) {
    const many = content.verses.length > 1;
    for (const v of content.verses) {
      if (many) inner.append(Object.assign(document.createElement('sup'), { textContent: v.n }));
      inner.append(document.createTextNode(`${v.text} `));
    }
  } else if (content.lines) {
    content.lines.forEach((line, i) => {
      if (i) inner.append(document.createElement('br'));
      inner.append(document.createTextNode(line));
    });
  } else {
    inner.textContent = content.text;
  }
  // Two languages: the second sits under the first, a little smaller.
  if (content.second) {
    const second = document.createElement('div');
    second.className = 'cv-second';
    if (Array.isArray(content.second)) content.second.forEach((line, i) => { if (i) second.append(document.createElement('br')); second.append(document.createTextNode(line)); });
    else second.textContent = content.second;
    inner.append(second);
  }
  if (content.placeholder) text.classList.add('cv-placeholder');
  text.append(inner);
  box.append(text);
  box.dataset.size = content.small ? 'small' : s.size;
  return box;
}

/** Sizes each element's text: a fixed size, or the largest that fits ("Auto"). */
export function sizeText(container, scale = 1) {
  const h = container.clientHeight || 540;
  for (const box of container.querySelectorAll('.cv-el')) {
    const text = box.querySelector('.cv-text');
    if (!text) continue;
    const size = box.dataset.size;
    if (size === 'small') { text.style.fontSize = `${(22 / CANVAS.h) * h}px`; continue; }
    if (size !== 'auto') { text.style.fontSize = `${(+size / CANVAS.h) * h * scale}px`; continue; }
    const fits = () => text.scrollHeight <= text.clientHeight + 1 && text.scrollWidth <= text.clientWidth + 1;
    let lo = h * 0.012;
    let hi = Math.min(box.clientHeight * 0.9, h * 0.13) * scale;
    text.style.fontSize = `${hi}px`;
    if (fits()) continue;
    for (let i = 0; i < 14; i++) {
      const mid = (lo + hi) / 2;
      text.style.fontSize = `${mid}px`;
      if (fits()) lo = mid; else hi = mid;
    }
    text.style.fontSize = `${lo}px`;
  }
}

/** Draws the whole slide: every element of the theme, in order (later ones on top). */
export function renderCanvas(container, slide, look, { scale = 1, designing = false } = {}) {
  const layer = document.createElement('div');
  layer.className = 'cv-layer';
  for (const el of themeElements(look)) {
    const node = buildElement(el, slide, { designing });
    if (node) layer.append(node);
  }
  container.append(layer);
  sizeText(container, scale);
  return layer;
}
