// Draws one slide into a container. Used by the projector output and by the
// operator's preview and live monitors, so they always look the same.

export function renderSlide(container, slide, settings = {}) {
  const theme = settings.theme || 'full';
  container.classList.remove('theme-full', 'theme-lower-third', 'theme-green');
  container.classList.add('slide', `theme-${theme}`);
  container.innerHTML = '';
  container.classList.toggle('slide-black', slide?.kind === 'black');
  if (!slide || slide.kind === 'blank' || slide.kind === 'black') return;
  if (slide.kind === 'logo') {
    container.innerHTML = '<div class="slide-logo"><span class="mark">SAM</span><span class="jet">JET</span><small>Salvation Gospel Mission International</small></div>';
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
    if (slide.credit) box.append(el('div', 'slide-ref', null)).lastChild.append(el('span', 'ref-name', slide.credit));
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

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

// Largest font size (in container-relative units) that keeps the verse inside its box.
function fit(container, body, scale) {
  const h = container.clientHeight || 540;
  const lower = /lower-third|green/.test(container.className);
  const maxPx = (lower ? 0.075 : 0.11) * h * scale;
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
