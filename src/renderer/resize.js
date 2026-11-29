// Drag the edge between two columns to make one wider (Songs, Slides, Scriptures,
// Media, and the On screen side). The widths are kept on this computer as
// proportions, so they still fit when the window changes size. Double-click a
// handle to go back to the usual layout.

const MIN = 170; // narrowest a column can be, in pixels

export function makeResizable(el, key) {
  const store = `samjet-layout-${key}`;
  el.classList.add('resizable');
  const layer = document.createElement('div');
  layer.className = 'col-handles';
  el.append(layer);

  const widths = () => getComputedStyle(el).gridTemplateColumns.split(' ').map(parseFloat).filter((n) => Number.isFinite(n));
  const gap = () => parseFloat(getComputedStyle(el).columnGap) || 0;
  const apply = (ws) => { el.style.gridTemplateColumns = ws.map((w) => `minmax(${MIN}px, ${Math.round(w)}fr)`).join(' '); };

  function place() {
    const ws = widths();
    if (ws.length < 2) { layer.innerHTML = ''; return; }
    if (layer.children.length !== ws.length - 1) {
      layer.innerHTML = ws.slice(1).map((_, i) => `<div class="col-handle" data-i="${i}" title="Drag to resize · double-click for the usual size"></div>`).join('');
    }
    let x = 0;
    ws.slice(0, -1).forEach((w, i) => {
      x += w + (i ? gap() : 0);
      layer.children[i].style.left = `${x + gap() / 2 - 4}px`;
    });
  }

  layer.addEventListener('pointerdown', (e) => {
    const h = e.target.closest('.col-handle');
    if (!h) return;
    e.preventDefault();
    const i = +h.dataset.i;
    const start = widths();
    const x0 = e.clientX;
    h.setPointerCapture(e.pointerId);
    h.classList.add('dragging');
    document.body.classList.add('col-resizing');
    const move = (ev) => {
      const ws = [...start];
      const pair = start[i] + start[i + 1];
      ws[i] = Math.max(MIN, Math.min(pair - MIN, start[i] + ev.clientX - x0));
      ws[i + 1] = pair - ws[i];
      apply(ws);
      place();
    };
    const up = () => {
      h.removeEventListener('pointermove', move);
      h.classList.remove('dragging');
      document.body.classList.remove('col-resizing');
      try { localStorage.setItem(store, JSON.stringify(widths())); } catch { /* private window */ }
      window.dispatchEvent(new Event('resize')); // monitors and previews fit their new size
    };
    h.addEventListener('pointermove', move);
    h.addEventListener('pointerup', up, { once: true });
  });
  layer.addEventListener('dblclick', (e) => {
    if (!e.target.closest('.col-handle')) return;
    el.style.gridTemplateColumns = '';
    try { localStorage.removeItem(store); } catch { /* ignore */ }
    place();
    window.dispatchEvent(new Event('resize'));
  });

  try {
    const saved = JSON.parse(localStorage.getItem(store) || 'null');
    if (Array.isArray(saved) && saved.length >= 2) apply(saved);
  } catch { /* nothing saved */ }
  new ResizeObserver(place).observe(el);
  place();
}
