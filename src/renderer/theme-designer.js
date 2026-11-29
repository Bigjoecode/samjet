// Theme Designer: themes as a canvas of elements you can click, drag, resize and
// style. Opened from Themes in the top bar.
import { BUILT_IN, CANVAS, DEFAULT_STYLE, ELEMENT_TYPES, FONT_CHOICES, findTheme, normalizeElement, normalizeTheme, outputsFrom, themeElements, themeLayout } from '../shared/themes.js';
import { getPassage } from '../shared/bible.js';
import { renderSlide } from './slide.js';
import { buildElement, sizeText } from './canvas-slide.js';

export function initDesigner(ctx) {
  const { api, $, esc, toast, state } = ctx;
  const D = { themeId: null, draft: null, dirty: false, sel: null, undo: [], redo: [], sample: 'verse', menuFor: null, discardArmed: false };

  const saved = () => state.settings.themes || [];
  const all = () => [...BUILT_IN, ...saved()];
  const isBuiltIn = (id) => BUILT_IN.some((b) => b.id === id);
  const newId = (p) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  const clone = (o) => JSON.parse(JSON.stringify(o));

  // A theme ready to edit: its elements written out in full.
  const editable = (t) => ({ ...clone(normalizeTheme(t)), elements: themeElements(t).map(clone) });

  // ---------- samples ----------

  function sampleSlide() {
    const b = state.bible;
    if (D.sample === 'lyrics') return { kind: 'lyrics', index: 1, lines: ['Lift your voice and sing it louder', 'Mercy falls like summer rain', 'Every heart that hears it rises', 'Nothing ever stays the same'] };
    if (D.sample === 'excerpt') return { kind: 'text', text: 'Your past does not disqualify you from the future God has prepared for you.' };
    if (D.sample === 'long' && b) return getPassage(b, { bookIndex: 45, chapter: 13, verseStart: 4, verseEnd: 7 });
    return b ? getPassage(b, { bookIndex: 42, chapter: 3, verseStart: 16, verseEnd: 16 }) : { kind: 'sample', text: 'For God so loved the world', reference: 'John 3:16 KJV' };
  }

  // ---------- theme list ----------

  function renderList() {
    const q = $('dzSearch').value.trim().toLowerCase();
    const list = all().filter((t) => !q || t.name.toLowerCase().includes(q));
    $('dzCount').textContent = `All themes (${all().length})`;
    const used = (id) => outputsFrom(state.settings).filter((o) => o.themeId === id).map((o) => o.name);
    $('dzThemes').innerHTML = list
      .map((t) => `<li data-id="${esc(t.id)}" class="${t.id === D.themeId ? 'selected' : ''}"><div class="thumb"></div>
        <div class="dz-name"><span>${esc(t.name)}</span>${isBuiltIn(t.id) ? '<span class="lock" title="Built-in">&#128274;</span>' : ''}<button type="button" class="icon-btn" data-more title="More">&#8943;</button></div>
        ${used(t.id).length ? `<div class="dz-used">On: ${esc(used(t.id).join(', '))}</div>` : ''}</li>`)
      .join('');
    $('dzThemes').querySelectorAll('li').forEach((li) => {
      const t = li.dataset.id === D.themeId && D.draft ? D.draft : all().find((x) => x.id === li.dataset.id);
      renderSlide(li.querySelector('.thumb'), sampleSlide(), { ...state.settings, look: normalizeTheme(t), noVideo: true });
    });
  }

  function select(id) {
    if (D.dirty && id !== D.themeId) {
      toast('Save or discard your changes first');
      return;
    }
    D.themeId = id;
    D.draft = editable(findTheme(saved(), id));
    D.sel = null;
    D.undo = [];
    D.redo = [];
    setDirty(false);
    renderAll();
  }

  // ---------- canvas ----------

  function renderCanvas() {
    const canvas = $('dzCanvas');
    renderSlide(canvas, sampleSlide(), { ...state.settings, look: D.draft, designing: true });
    // Elements that show nothing for this sample (e.g. a reference on lyrics) still need a handle.
    const layer = canvas.querySelector('.cv-layer');
    if (layer) {
      for (const el of D.draft.elements) {
        if (!layer.querySelector(`[data-id="${el.id}"]`)) {
          const node = buildElement(el, { kind: 'none' }, { designing: true });
          if (node) layer.insertBefore(node, layer.children[D.draft.elements.indexOf(el)] || null);
        }
      }
      sizeText(canvas);
    }
    renderOverlay();
  }

  function renderOverlay() {
    const ov = $('dzOverlay');
    ov.innerHTML = '';
    const el = D.draft?.elements.find((e) => e.id === D.sel);
    if (!el) return;
    const box = document.createElement('div');
    box.className = 'dz-sel';
    Object.assign(box.style, { left: `${(el.x / CANVAS.w) * 100}%`, top: `${(el.y / CANVAS.h) * 100}%`, width: `${(el.w / CANVAS.w) * 100}%`, height: `${(el.h / CANVAS.h) * 100}%` });
    box.innerHTML = `<span class="dz-tag">${esc(ELEMENT_TYPES[el.type])}</span>` + ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map((h) => `<span class="dz-h dz-h-${h}" data-h="${h}"></span>`).join('');
    ov.append(box);
  }

  // Dragging: move the element, or resize from a handle.
  let drag = null;
  $('dzFrame').addEventListener('pointerdown', (e) => {
    if (!D.draft || isBuiltIn(D.themeId)) return;
    const handle = e.target.closest('.dz-h')?.dataset.h;
    const node = e.target.closest('.cv-el');
    const id = handle ? D.sel : node?.dataset.id;
    if (!id) { D.sel = null; renderOverlay(); renderProps(); return; }
    if (id !== D.sel) { D.sel = id; renderOverlay(); renderProps(); }
    const el = D.draft.elements.find((x) => x.id === id);
    const rect = $('dzFrame').getBoundingClientRect();
    drag = { el, handle, start: { ...el }, x: e.clientX, y: e.clientY, k: CANVAS.w / rect.width, moved: false };
    try { $('dzFrame').setPointerCapture(e.pointerId); } catch { /* keep dragging without capture */ }
    e.preventDefault();
  });
  $('dzFrame').addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = Math.round((e.clientX - drag.x) * drag.k);
    const dy = Math.round((e.clientY - drag.y) * drag.k);
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 3) return;
    if (!drag.moved) { snapshot(); drag.moved = true; }
    const { el, start, handle } = drag;
    if (!handle) {
      el.x = snap(start.x + dx, start.w, CANVAS.w);
      el.y = snap(start.y + dy, start.h, CANVAS.h);
    } else {
      let { x, y, w, h } = start;
      if (handle.includes('e')) w = Math.max(20, start.w + dx);
      if (handle.includes('s')) h = Math.max(20, start.h + dy);
      if (handle.includes('w')) { w = Math.max(20, start.w - dx); x = start.x + start.w - w; }
      if (handle.includes('n')) { h = Math.max(20, start.h - dy); y = start.y + start.h - h; }
      if ((e.shiftKey || el.lockAspect) && handle.length === 2) {
        const ratio = start.w / start.h;
        if (w / h > ratio) w = Math.round(h * ratio); else h = Math.round(w / ratio);
        if (handle.includes('w')) x = start.x + start.w - w;
        if (handle.includes('n')) y = start.y + start.h - h;
      }
      Object.assign(el, { x, y, w, h });
    }
    renderCanvas();
    renderPositionFields();
  });
  $('dzFrame').addEventListener('pointerup', () => {
    if (drag?.moved) { setDirty(true); renderList(); }
    drag = null;
  });
  // Snap to the canvas edges and centre when close.
  function snap(v, size, total) {
    for (const target of [0, (total - size) / 2, total - size]) if (Math.abs(v - target) < 12) return Math.round(target);
    return v;
  }

  // Double-click a text element to edit its words right on the canvas.
  $('dzFrame').addEventListener('dblclick', (e) => {
    const node = e.target.closest('.cv-el');
    const el = node && D.draft.elements.find((x) => x.id === node.dataset.id);
    if (!el || el.type !== 'text' || isBuiltIn(D.themeId)) return;
    const inner = node.querySelector('.cv-inner');
    inner.contentEditable = 'true';
    inner.focus();
    document.getSelection().selectAllChildren(inner);
    inner.addEventListener('blur', () => {
      const text = inner.innerText.trim();
      if (text !== el.text) { snapshot(); el.text = text; setDirty(true); }
      renderCanvas();
      renderProps();
    }, { once: true });
  });

  // ---------- adding and arranging ----------

  async function addElement(type) {
    if (!D.draft || isBuiltIn(D.themeId)) return;
    const base = { id: newId('e'), type, x: 660, y: 420, w: 600, h: 160, style: { ...DEFAULT_STYLE } };
    if (type === 'text') Object.assign(base, { text: 'Your text', style: { ...DEFAULT_STYLE, font: 'sans', weight: 700, size: 64 } });
    if (type === 'scripture') Object.assign(base, { x: 160, y: 200, w: 1600, h: 600 });
    if (type === 'reference') Object.assign(base, { x: 160, y: 860, w: 1600, h: 70, style: { ...DEFAULT_STYLE, font: 'sans', weight: 700, size: 44, color: '#e2b64a', textCase: 'upper', letterSpacing: 5, shadow: { ...DEFAULT_STYLE.shadow, on: false } } });
    if (type === 'shape') Object.assign(base, { style: { ...DEFAULT_STYLE, fill: { on: true, color: '#e2b64a', opacity: 1 }, radius: 16, shadow: { ...DEFAULT_STYLE.shadow, on: false } } });
    if (type === 'image') {
      const url = await pickImage();
      if (!url) return;
      const img = await loadImage(url);
      const w = 600;
      Object.assign(base, { image: url, w, h: Math.round((w * img.naturalHeight) / img.naturalWidth), lockAspect: true, style: { ...DEFAULT_STYLE, shadow: { ...DEFAULT_STYLE.shadow, on: false } } });
    }
    if (type === 'qr') {
      const text = 'https://';
      Object.assign(base, { text, image: await api.makeQr(text), x: 1500, y: 660, w: 340, h: 340, lockAspect: true, style: { ...DEFAULT_STYLE, fill: { on: true, color: '#ffffff', opacity: 1 }, padding: 12, radius: 12, shadow: { ...DEFAULT_STYLE.shadow, on: false } } });
    }
    snapshot();
    D.draft.elements.push(normalizeElement(base));
    D.sel = base.id;
    setDirty(true);
    renderAll();
  }
  document.querySelectorAll('[data-add]').forEach((b) => (b.onclick = () => addElement(b.dataset.add)));

  function pickImage() {
    return new Promise((resolve) => {
      const input = $('dzImageFile');
      input.onchange = async () => {
        const file = input.files[0];
        input.value = '';
        resolve(file ? await shrink(file) : null);
      };
      input.click();
    });
  }
  const loadImage = (url) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
  async function shrink(file, max = 1920) {
    const url = URL.createObjectURL(file);
    const img = await loadImage(url);
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    // Keep transparency for PNG logos.
    return file.type === 'image/png' ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.88);
  }

  const selected = () => D.draft?.elements.find((e) => e.id === D.sel);
  function arrange(fn) {
    const el = selected();
    if (!el || isBuiltIn(D.themeId)) return;
    snapshot();
    fn(el, D.draft.elements.indexOf(el));
    setDirty(true);
    renderAll();
  }
  $('dzForward').onclick = () => arrange((el, i) => { const a = D.draft.elements; if (i < a.length - 1) [a[i], a[i + 1]] = [a[i + 1], a[i]]; });
  $('dzBackward').onclick = () => arrange((el, i) => { const a = D.draft.elements; if (i > 0) [a[i], a[i - 1]] = [a[i - 1], a[i]]; });
  $('dzDuplicate').onclick = () => arrange((el) => { const copy = { ...clone(el), id: newId('e'), x: el.x + 30, y: el.y + 30 }; D.draft.elements.push(copy); D.sel = copy.id; });
  $('dzDelete').onclick = () => arrange((el, i) => { D.draft.elements.splice(i, 1); D.sel = null; });

  // ---------- undo ----------

  function snapshot() {
    D.undo.push(JSON.stringify(D.draft));
    if (D.undo.length > 80) D.undo.shift();
    D.redo = [];
    renderUndo();
  }
  function undo() { if (!D.undo.length) return; D.redo.push(JSON.stringify(D.draft)); D.draft = JSON.parse(D.undo.pop()); afterHistory(); }
  function redo() { if (!D.redo.length) return; D.undo.push(JSON.stringify(D.draft)); D.draft = JSON.parse(D.redo.pop()); afterHistory(); }
  function afterHistory() { if (!selected()) D.sel = null; setDirty(true); renderAll(); }
  function renderUndo() { $('dzUndo').disabled = !D.undo.length; $('dzRedo').disabled = !D.redo.length; }
  $('dzUndo').onclick = undo;
  $('dzRedo').onclick = redo;

  // ---------- properties panel ----------

  function field(label, html, cls = '') { return `<label class="dz-field ${cls}"><span>${label}</span>${html}</label>`; }
  const numIn = (k, v, step = 1, extra = '') => `<input type="number" data-k="${k}" value="${v}" step="${step}" ${extra} />`;
  const colourIn = (k, v, ok, opacity) => `<div class="dz-colour"><input type="color" data-k="${k}" value="${v}" />${ok ? `<input type="number" data-k="${opacity}" value="${Math.round(ok * 100)}" min="0" max="100" step="5" /><span>%</span>` : ''}</div>`;
  const seg = (k, v, opts) => `<div class="dz-seg" data-k="${k}">${opts.map(([val, label, title]) => `<button type="button" data-v="${val}" class="${String(v) === String(val) ? 'on' : ''}" title="${title || label}">${label}</button>`).join('')}</div>`;
  const check = (k, v, label) => `<label class="toggle"><input type="checkbox" data-k="${k}" ${v ? 'checked' : ''}/> <span>${label}</span></label>`;

  function renderProps() {
    const p = $('dzProps');
    if (!D.draft) { p.innerHTML = ''; return; }
    const locked = isBuiltIn(D.themeId);
    const el = selected();
    let html = '';
    if (!el) {
      const bg = D.draft.background;
      html += `<h3>Theme</h3>${field('Name', `<input data-k="theme.name" value="${esc(D.draft.name)}" maxlength="40" />`)}
        <h3>Background</h3>${seg('theme.background.type', bg.type, [['gradient', 'Gradient'], ['color', 'Colour'], ['motion', 'Motion', 'Moving colour'], ['image', 'Picture'], ['video', 'Video'], ['transparent', 'None', 'Transparent, for OBS']])}`;
      if (bg.type === 'motion') html += field('Movement', seg('theme.background.motion', bg.motion, [['flow', 'Flow'], ['aurora', 'Aurora'], ['waves', 'Waves']]));
      if (bg.type !== 'transparent') html += `<div class="dz-row">${field('Colour', colourIn('theme.background.color', bg.color))}${bg.type === 'gradient' || bg.type === 'motion' ? field(bg.type === 'motion' ? 'Colour 2' : 'Fades to', colourIn('theme.background.color2', bg.color2)) : ''}${bg.type === 'motion' ? field('Colour 3', colourIn('theme.background.color3', bg.color3)) : ''}</div>`;
      if (bg.type === 'image') html += `<button type="button" class="btn ghost small" data-act="bgImage">Choose picture&hellip;</button>`;
      if (bg.type === 'video') html += `<button type="button" class="btn ghost small" data-act="bgVideo">${bg.video ? 'Change video' : 'Choose video'}&hellip;</button><p class="hint">MP4 or WebM, played muted on a loop. Keep it calm so the words stay easy to read.</p>`;
      if (bg.type === 'image' || bg.type === 'video') html += field(`Darken ${Math.round(bg.dim * 100)}%`, `<input type="range" data-k="theme.background.dimPct" min="0" max="90" step="5" value="${Math.round(bg.dim * 100)}" />`);
      html += `<h3>On this theme</h3><ol class="dz-layers">${[...D.draft.elements].reverse().map((e) => `<li data-sel="${e.id}">${esc(ELEMENT_TYPES[e.type])}${e.type === 'text' ? `: ${esc(e.text.slice(0, 24))}` : ''}</li>`).join('')}</ol>
        <p class="hint">Click an item on the canvas or in this list to style it.</p>`;
    } else {
      const s = el.style;
      const textual = ['scripture', 'reference', 'text'].includes(el.type);
      html += `<h3>${esc(ELEMENT_TYPES[el.type])}</h3>`;
      if (el.type === 'text') html += field('Words', `<textarea data-k="text" rows="2">${esc(el.text)}</textarea>`);
      if (el.type === 'qr') html += field('QR code opens', `<input data-k="qr" value="${esc(el.text)}" placeholder="https://your-church.org/give" />`);
      if (el.type === 'image') html += `<button type="button" class="btn ghost small" data-act="replaceImage">Replace picture&hellip;</button>`;
      html += `<h3>Layout</h3>${seg('align-canvas', '', [['left', '&#8676;', 'Line up with the left edge'], ['hcenter', '&#8596;', 'Centre across'], ['right', '&#8677;', 'Line up with the right edge'], ['top', '&#8673;', 'Top'], ['vcenter', '&#8597;', 'Centre up and down'], ['bottom', '&#8675;', 'Bottom']])}
        <div class="dz-row">${field('X', numIn('x', el.x))}${field('Y', numIn('y', el.y))}</div>
        <div class="dz-row">${field('W', numIn('w', el.w))}${field('H', numIn('h', el.h))}</div>
        ${check('lockAspect', el.lockAspect, 'Lock aspect ratio')}`;
      if (textual) {
        html += `<h3>Text</h3>${field('Font', `<select data-k="style.font">${FONT_CHOICES.map((f) => `<option value="${esc(f)}" ${f === s.font ? 'selected' : ''}>${esc({ serif: 'Serif (Georgia)', sans: 'Clean (Segoe UI)', condensed: 'Condensed', rounded: 'Rounded' }[f] || f)}</option>`).join('')}</select>`)}
          <div class="dz-row">${field('Weight', `<select data-k="style.weight">${[[300, 'Light'], [400, 'Regular'], [500, 'Medium'], [600, 'Semi-bold'], [700, 'Bold'], [800, 'Extra bold'], [900, 'Black']].map(([v, l]) => `<option value="${v}" ${v === s.weight ? 'selected' : ''}>${l}</option>`).join('')}</select>`)}
            ${field('Size', `<div class="dz-size"><select data-k="sizeMode"><option value="auto" ${s.size === 'auto' ? 'selected' : ''}>Auto</option><option value="fixed" ${s.size !== 'auto' ? 'selected' : ''}>Fixed</option></select>${s.size !== 'auto' ? numIn('style.size', s.size, 1, 'min="8" max="400"') : ''}</div>`)}</div>
          <div class="dz-row">${field('Line height', numIn('style.lineHeight', s.lineHeight, 0.05, 'min="0.8" max="3"'))}${field('Letter spacing', numIn('style.letterSpacing', s.letterSpacing, 1))}</div>
          ${field('Colour', colourIn('style.color', s.color, s.opacity, 'style.opacityPct'))}
          ${field('Alignment', `<div class="dz-row tight">${seg('style.align', s.align, [['left', '&#8676;'], ['center', '&#8596;'], ['right', '&#8677;'], ['justify', '&#9776;']])}${seg('style.valign', s.valign, [['top', '&#8673;'], ['middle', '&#8597;'], ['bottom', '&#8675;']])}</div>`)}
          <div class="dz-row">${field('Decoration', seg('style.decoration', s.decoration, [['none', '&ndash;'], ['underline', '<u>U</u>'], ['line-through', '<s>S</s>']]))}
            ${field('Case', seg('style.textCase', s.textCase, [['none', '&ndash;'], ['upper', 'AB'], ['capitalize', 'Ab'], ['lower', 'ab']]))}</div>`;
      }
      html += `<h3>${textual ? 'Box behind' : 'Fill'}</h3>${check('style.fill.on', s.fill.on, textual ? 'Show a box behind the words' : 'Fill colour')}
        ${s.fill.on ? field('Colour', colourIn('style.fill.color', s.fill.color, s.fill.opacity, 'style.fill.opacityPct')) : ''}
        <div class="dz-row">${field('Corner radius', numIn('style.radius', s.radius, 1, 'min="0"'))}${field('Padding', numIn('style.padding', s.padding, 1, 'min="0"'))}</div>
        <h3>Effects</h3>${check('style.shadow.on', s.shadow.on, 'Drop shadow')}`;
      if (s.shadow.on) html += `<div class="dz-row">${field('X', numIn('style.shadow.x', s.shadow.x))}${field('Y', numIn('style.shadow.y', s.shadow.y))}</div>${field(`Blur ${s.shadow.blur}`, `<input type="range" data-k="style.shadow.blur" min="0" max="80" value="${s.shadow.blur}" />`)}${field('Colour', colourIn('style.shadow.color', s.shadow.color, s.shadow.opacity, 'style.shadow.opacityPct'))}`;
      html += check('style.outline.on', s.outline.on, 'Outline');
      if (s.outline.on) html += `<div class="dz-row">${field('Width', numIn('style.outline.width', s.outline.width, 1, 'min="0" max="20"'))}${field('Colour', colourIn('style.outline.color', s.outline.color))}</div>`;
    }
    p.innerHTML = html;
    p.classList.toggle('locked', locked);
  }

  function renderPositionFields() {
    const el = selected();
    if (!el) return;
    for (const k of ['x', 'y', 'w', 'h']) { const input = $('dzProps').querySelector(`[data-k="${k}"]`); if (input && document.activeElement !== input) input.value = el[k]; }
  }

  function setPath(obj, path, value) {
    const keys = path.split('.');
    let o = obj;
    for (const k of keys.slice(0, -1)) o = o[k];
    o[keys.at(-1)] = value;
  }

  // Every change in the panel goes through here.
  async function change(k, raw, input, { merge = false } = {}) {
    if (!D.draft || isBuiltIn(D.themeId)) return;
    const el = selected();
    if (!merge) snapshot();
    let rerenderProps = false;
    if (k === 'theme.background.dimPct') {
      D.draft.background.dim = +raw / 100;
      const lbl = input?.closest('label')?.querySelector('span');
      if (lbl) lbl.textContent = `Darken ${raw}%`;
    } else if (k.startsWith('theme.')) {
      setPath(D.draft, k.slice(6), raw);
      rerenderProps = k === 'theme.background.type' || k === 'theme.background.motion';
      if (k === 'theme.background.type' && raw === 'image' && !D.draft.background.image) { await chooseBackground(); return; }
      if (k === 'theme.background.type' && raw === 'video' && !D.draft.background.video) { await chooseVideo(); return; }
    } else if (el) {
      if (k === 'sizeMode') { el.style.size = raw === 'auto' ? 'auto' : 72; rerenderProps = true; }
      else if (k === 'qr') { el.text = raw; el.image = await api.makeQr(raw || ' '); }
      else if (k === 'text') el.text = raw;
      else if (k === 'lockAspect') el.lockAspect = raw;
      else if (['x', 'y', 'w', 'h'].includes(k)) {
        const v = Math.round(+raw || 0);
        if (el.lockAspect && (k === 'w' || k === 'h')) {
          const ratio = el.w / el.h;
          if (k === 'w') { el.w = Math.max(4, v); el.h = Math.round(el.w / ratio); } else { el.h = Math.max(4, v); el.w = Math.round(el.h * ratio); }
          renderPositionFields();
        } else el[k] = k === 'w' || k === 'h' ? Math.max(4, v) : v;
      } else if (k.endsWith('opacityPct')) setPath(el, k.replace('Pct', '').replace('opacityPct', 'opacity'), Math.max(0, Math.min(100, +raw)) / 100);
      else if (k.startsWith('style.')) {
        const numeric = /\.(weight|size|lineHeight|letterSpacing|radius|padding|x|y|blur|width)$/.test(k);
        setPath(el, k, typeof raw === 'boolean' ? raw : numeric ? +raw : raw);
        rerenderProps = typeof raw === 'boolean' || k === 'style.shadow.blur';
      }
      Object.assign(el, normalizeElement(el));
    }
    setDirty(true);
    renderCanvas();
    if (rerenderProps) renderProps();
    if (k === 'style.shadow.blur') { const lbl = input?.closest('label')?.querySelector('span'); if (lbl) lbl.textContent = `Blur ${raw}`; }
    clearTimeout(change.t);
    change.t = setTimeout(renderList, 400);
  }
  // Typing or dragging a slider in one field is one undo step, not one per keystroke.
  let lastInput = { k: null, at: 0 };
  $('dzProps').addEventListener('input', (e) => {
    const k = e.target.dataset.k;
    if (!k || e.target.type === 'checkbox' || e.target.tagName === 'SELECT') return;
    const merge = lastInput.k === k && Date.now() - lastInput.at < 1500;
    lastInput = { k, at: Date.now() };
    change(k, e.target.value, e.target, { merge });
  });
  $('dzProps').addEventListener('change', (e) => {
    const k = e.target.dataset.k;
    if (!k) return;
    if (e.target.type === 'checkbox') change(k, e.target.checked);
    else if (e.target.tagName === 'SELECT') change(k, e.target.value);
  });
  $('dzProps').addEventListener('click', async (e) => {
    const segBtn = e.target.closest('.dz-seg button');
    if (segBtn) {
      const k = segBtn.parentElement.dataset.k;
      if (k === 'align-canvas') return alignToCanvas(segBtn.dataset.v);
      segBtn.parentElement.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === segBtn));
      return change(k, segBtn.dataset.v);
    }
    const layer = e.target.closest('[data-sel]');
    if (layer) { D.sel = layer.dataset.sel; renderOverlay(); renderProps(); return; }
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'bgImage') chooseBackground();
    if (act === 'bgVideo') chooseVideo();
    if (act === 'replaceImage') {
      const url = await pickImage();
      if (url) { snapshot(); selected().image = url; setDirty(true); renderCanvas(); }
    }
  });
  $('dzProps').addEventListener('keydown', (e) => e.stopPropagation());

  async function chooseBackground() {
    const url = await pickImage();
    if (!url) { renderProps(); return; }
    snapshot();
    D.draft.background.type = 'image';
    D.draft.background.image = url;
    setDirty(true);
    renderAll();
  }
  async function chooseVideo() {
    const media = await api.pickMedia();
    if (!media) { renderProps(); return; }
    snapshot();
    D.draft.background.type = 'video';
    D.draft.background.video = media.name;
    setDirty(true);
    renderAll();
    toast(`Using ${media.label} (${Math.round(media.size / 1048576)} MB)`);
  }

  function alignToCanvas(where) {
    arrange((el) => {
      if (where === 'left') el.x = 0;
      if (where === 'hcenter') el.x = Math.round((CANVAS.w - el.w) / 2);
      if (where === 'right') el.x = CANVAS.w - el.w;
      if (where === 'top') el.y = 0;
      if (where === 'vcenter') el.y = Math.round((CANVAS.h - el.h) / 2);
      if (where === 'bottom') el.y = CANVAS.h - el.h;
    });
  }

  // ---------- saving ----------

  function setDirty(v) {
    D.dirty = v;
    D.discardArmed = false;
    $('dzSave').disabled = !v;
    $('dzClose').innerHTML = '&times; Close';
    $('dzState').textContent = v ? 'Unsaved changes' : '';
    renderUndo();
  }

  async function save() {
    if (!D.dirty || isBuiltIn(D.themeId)) return;
    const theme = { ...D.draft, layout: themeLayout(D.draft) };
    delete theme.builtIn;
    const list = saved().map((t) => (t.id === theme.id ? theme : t));
    if (!list.some((t) => t.id === theme.id)) list.push(theme);
    await ctx.applySettings({ themes: list });
    setDirty(false);
    renderList();
    toast(`Saved ${theme.name}. Screens using it have been updated.`);
  }
  $('dzSave').onclick = save;

  async function addTheme(theme, { select: sel = true } = {}) {
    await ctx.applySettings({ themes: [...saved(), theme] });
    if (sel) { D.dirty = false; select(theme.id); }
  }
  async function duplicate(id) {
    const src = editable(findTheme(saved(), id));
    const copy = { ...src, id: newId('t'), name: `${src.name.replace(/ \(.*\)$/, '')} copy` };
    delete copy.builtIn;
    await addTheme(copy);
    toast(`Made ${copy.name}`);
  }
  $('dzNew').onclick = async () => {
    if (D.dirty) return toast('Save or discard your changes first');
    const base = editable(findTheme([], 'full'));
    await addTheme({ ...base, id: newId('t'), name: 'New theme', builtIn: undefined });
  };
  $('dzCopyLocked').onclick = () => duplicate(D.themeId);
  $('dzExport').onclick = () => exportTheme(D.themeId);
  async function exportTheme(id) {
    const t = id === D.themeId && D.draft ? D.draft : editable(findTheme(saved(), id));
    if (await api.exportTheme({ ...t, builtIn: undefined })) toast(`Exported ${t.name}`);
  }
  $('dzImport').onclick = () => $('dzImportFile').click();
  $('dzImportFile').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const t = data.samjetTheme ? data.theme : data;
      if (!t || typeof t !== 'object' || (!t.elements && !t.layout)) throw new Error('not a SAM Jet theme');
      await addTheme({ ...editable(t), id: newId('t'), name: String(t.name || 'Imported theme').slice(0, 40) });
      toast(`Imported ${t.name || 'theme'}`);
    } catch (err) {
      toast(`Couldn't import that file: ${err.message}`);
    }
  };

  // ---------- theme menu (right-click or ⋯) ----------

  function openMenu(id, x, y) {
    D.menuFor = id;
    const outs = outputsFrom(state.settings);
    $('themeMenu').innerHTML = outs.map((o) => `<button data-tm="set" data-out="${esc(o.id)}">Use on ${esc(o.name)}${o.themeId === id ? ' ✓' : ''}</button>`).join('') +
      `<button data-tm="duplicate">Duplicate</button><button data-tm="export">Export</button>${isBuiltIn(id) ? '' : '<button data-tm="delete" class="danger-text">Delete</button>'}`;
    const m = $('themeMenu');
    m.hidden = false;
    m.style.left = `${Math.min(x, innerWidth - 220)}px`;
    m.style.top = `${Math.min(y, innerHeight - 40 - 34 * (outs.length + 3))}px`;
    m.dataset.armed = '';
  }
  $('dzThemes').addEventListener('click', (e) => {
    const li = e.target.closest('li[data-id]');
    if (!li) return;
    if (e.target.closest('[data-more]')) { const r = e.target.getBoundingClientRect(); openMenu(li.dataset.id, r.left, r.bottom); e.stopPropagation(); return; }
    select(li.dataset.id);
  });
  $('dzThemes').addEventListener('contextmenu', (e) => {
    const li = e.target.closest('li[data-id]');
    if (!li) return;
    e.preventDefault();
    openMenu(li.dataset.id, e.clientX, e.clientY);
  });
  document.addEventListener('click', (e) => { if (!e.target.closest('#themeMenu')) $('themeMenu').hidden = true; });
  $('themeMenu').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-tm]');
    const id = D.menuFor;
    if (!b || !id) return;
    if (b.dataset.tm === 'set') {
      const list = outputsFrom(state.settings).map((o) => (o.id === b.dataset.out ? { ...o, themeId: id } : o));
      await ctx.applySettings({ outputs: list, theme: list[0].themeId });
      toast(`${all().find((t) => t.id === id)?.name} is now on ${list.find((o) => o.id === b.dataset.out).name}`);
      renderList();
    } else if (b.dataset.tm === 'duplicate') duplicate(id);
    else if (b.dataset.tm === 'export') exportTheme(id);
    else if (b.dataset.tm === 'delete') {
      if ($('themeMenu').dataset.armed !== id) { $('themeMenu').dataset.armed = id; b.textContent = 'Click again to delete'; return; }
      const outs = outputsFrom(state.settings).map((o) => (o.themeId === id ? { ...o, themeId: 'full' } : o));
      await ctx.applySettings({ themes: saved().filter((t) => t.id !== id), outputs: outs, theme: outs[0].themeId });
      if (D.themeId === id) { D.dirty = false; select('full'); } else renderList();
      toast('Theme deleted');
    }
    $('themeMenu').hidden = true;
  });

  // ---------- keys, opening and closing ----------

  $('designer').addEventListener('keydown', (e) => {
    if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.target.isContentEditable) return;
    const k = e.key;
    if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
    if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 's') { e.preventDefault(); save(); return; }
    if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'd') { e.preventDefault(); $('dzDuplicate').click(); return; }
    if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); $('dzDelete').click(); return; }
    const step = e.shiftKey ? 10 : 1;
    const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (moves[k] && selected()) { e.preventDefault(); arrange((el) => { el.x += moves[k][0]; el.y += moves[k][1]; }); }
  });
  // Escape and Close ask before throwing away unsaved changes.
  $('designer').addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  function close() {
    if (D.dirty && !D.discardArmed) {
      D.discardArmed = true;
      $('dzClose').textContent = 'Discard changes?';
      $('dzState').textContent = 'Unsaved changes. Save them, or press Close again to discard.';
      return;
    }
    D.dirty = false;
    $('designer').close();
  }
  $('dzClose').onclick = close;
  $('dzSearch').addEventListener('input', renderList);
  $('dzSearch').addEventListener('keydown', (e) => e.stopPropagation());
  $('dzSample').onchange = (e) => { D.sample = e.target.value; renderCanvas(); renderList(); };
  new ResizeObserver(() => D.draft && renderCanvas()).observe($('dzFrame'));

  // Zoom: the canvas can be shown larger or smaller; the stage scrolls when it doesn't fit.
  let zoom = 1;
  function setZoom(z) {
    zoom = Math.min(3, Math.max(0.25, Math.round(z * 20) / 20));
    $('dzFrame').style.setProperty('--zoom', zoom);
    $('dzZoomLabel').textContent = `${Math.round(zoom * 100)}%`;
  }
  $('dzZoomIn').onclick = () => setZoom(zoom + 0.1);
  $('dzZoomOut').onclick = () => setZoom(zoom - 0.1);
  $('dzZoomFit').onclick = () => setZoom(1);
  document.querySelector('.dz-stage').addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    setZoom(zoom * (e.deltaY < 0 ? 1.1 : 0.9));
  }, { passive: false });

  function renderAll() {
    $('dzLocked').hidden = !isBuiltIn(D.themeId);
    $('dzFrame').classList.toggle('locked', isBuiltIn(D.themeId));
    renderList();
    renderCanvas();
    renderProps();
    renderUndo();
  }

  function open(id) {
    $('designer').showModal();
    D.dirty = false;
    select(id || outputsFrom(state.settings)[0]?.themeId || 'full');
  }
  $('themesBtn').onclick = () => open();
  return { open };
}
