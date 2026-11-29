// Draws one slide into a container. Used by the projector output and by the
// operator's preview and live monitors, so they always look the same.

export function renderSlide(container, slide, settings = {}) {
  const theme = settings.theme || 'full';
  container.classList.remove('theme-full', 'theme-lower-third', 'theme-green');
  container.classList.add('slide', `theme-${theme}`);
  container.innerHTML = '';
  if (!slide || slide.kind === 'blank') return;
  if (slide.kind === 'logo') {
    container.innerHTML = '<div class="slide-logo"><span class="mark">SAM</span><span class="jet">JET</span><small>Salvation Gospel Mission International</small></div>';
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
