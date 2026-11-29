// Themes: how words look on a screen. Each output uses one theme.
//
// A theme is {
//   id, name,
//   layout: 'full' | 'lower-third' | 'top',          where the words sit
//   background: { type: 'gradient' | 'color' | 'image' | 'transparent', color, color2, image },
//   font: 'serif' | 'sans' | 'condensed' | 'rounded',
//   textColor, accentColor,                          words, and the reference / headings
//   textScale,                                       0.6 - 1.6
//   align: 'center' | 'left',
//   shadow: true | false,
//   box: true | false,                               dark box behind lower-third words
// }

export const FONTS = {
  serif: "Georgia, 'Times New Roman', serif",
  sans: "'Segoe UI', system-ui, -apple-system, sans-serif",
  condensed: "'Bahnschrift Condensed', 'Arial Narrow', 'Roboto Condensed', sans-serif",
  rounded: "'Nunito', 'Segoe UI Rounded', 'Arial Rounded MT Bold', 'Segoe UI', sans-serif",
};

const BASE = {
  layout: 'full',
  background: { type: 'gradient', color: '#0a1a3f', color2: '#05070c', color3: '#1f4fd1', motion: 'flow', image: '', video: '' },
  font: 'serif',
  textColor: '#ffffff',
  accentColor: '#e2b64a',
  textScale: 1,
  align: 'center',
  shadow: true,
  box: true,
};

// Built-in themes. They can't be deleted, but they can be copied and changed.
export const BUILT_IN = [
  { ...BASE, id: 'full', name: 'SAM Jet (full screen)', builtIn: true },
  { ...BASE, id: 'lower-third', name: 'Lower third', builtIn: true, layout: 'lower-third', background: { ...BASE.background, type: 'color', color: '#000000' } },
  { ...BASE, id: 'green', name: 'Lower third on green (chroma key)', builtIn: true, layout: 'lower-third', background: { ...BASE.background, type: 'color', color: '#00b140' } },
  { ...BASE, id: 'stream', name: 'Livestream (transparent)', builtIn: true, layout: 'lower-third', background: { ...BASE.background, type: 'transparent' } },
  { ...BASE, id: 'motion-dawn', name: 'Motion: Dawn', builtIn: true, font: 'sans', accentColor: '#ffd29a', background: { ...BASE.background, type: 'motion', motion: 'flow', color: '#3a0d02', color2: '#c2410c', color3: '#7c2d12' } },
  { ...BASE, id: 'motion-deep', name: 'Motion: Deep blue', builtIn: true, background: { ...BASE.background, type: 'motion', motion: 'aurora', color: '#050b24', color2: '#1f4fd1', color3: '#0e7490' } },
  { ...BASE, id: 'clean', name: 'Clean white', builtIn: true, font: 'sans', textColor: '#111111', accentColor: '#1f4fd1', shadow: false, background: { ...BASE.background, type: 'color', color: '#ffffff' } },
];

const clamp = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : d);
const colour = (v, d) => (/^#[0-9a-f]{6}$/i.test(v || '') ? v : d);

/** Fills in anything missing so older or hand-edited themes still work. */
export function normalizeTheme(t = {}) {
  const bg = { ...BASE.background, ...(t.background || {}) };
  return {
    ...BASE,
    ...t,
    layout: ['full', 'lower-third', 'top'].includes(t.layout) ? t.layout : BASE.layout,
    background: {
      type: ['gradient', 'color', 'motion', 'image', 'video', 'transparent'].includes(bg.type) ? bg.type : 'gradient',
      color3: colour(bg.color3, BASE.background.color3),
      motion: ['flow', 'aurora', 'waves'].includes(bg.motion) ? bg.motion : 'flow',
      color: colour(bg.color, BASE.background.color),
      color2: colour(bg.color2, BASE.background.color2),
      image: typeof bg.image === 'string' ? bg.image : '',
      video: /^[a-f0-9]{16}\.(mp4|webm|mov|m4v)$/.test(bg.video || '') ? bg.video : '',
      dim: Number.isFinite(+bg.dim) ? Math.min(0.9, Math.max(0, +bg.dim)) : 0.35,
    },
    font: FONTS[t.font] ? t.font : BASE.font,
    textColor: colour(t.textColor, BASE.textColor),
    accentColor: colour(t.accentColor, BASE.accentColor),
    textScale: clamp(t.textScale, 0.6, 1.6, 1),
    align: t.align === 'left' ? 'left' : 'center',
    shadow: t.shadow !== false,
    box: t.box !== false,
  };
}

/** The theme with this id from the built-in and saved themes, or the default. */
export function findTheme(themes, id) {
  return normalizeTheme([...BUILT_IN, ...(themes || [])].find((t) => t.id === id) || BUILT_IN[0]);
}

// ---------- outputs ----------

// What an output shows. 'all' shows everything that goes live.
export const SHOWS = {
  all: 'Everything',
  scripture: 'Scripture only',
  lyrics: 'Song lyrics only',
  slides: 'Slides only',
  timer: 'Timer only (stage monitor)',
  stage: 'Stage display (now, next, clock, messages)',
};

const KIND_FOR = { verse: 'scripture', text: 'scripture', caption: 'scripture', lyrics: 'lyrics', page: 'slides', media: 'slides' };

/** What this output should display for the live slide (blank when it doesn't show that kind). */
export function slideForOutput(output, slide) {
  if (!slide || ['blank', 'black', 'logo'].includes(slide.kind)) return output.shows === 'timer' ? { kind: 'blank' } : slide || { kind: 'blank' };
  if (output.shows === 'all' || output.shows === 'stage') return slide;
  if (output.shows === 'timer') return { kind: 'blank' };
  return KIND_FOR[slide.kind] === output.shows ? slide : { kind: 'blank' };
}

export const DEFAULT_OUTPUTS = [{ id: 'main', name: 'Projector', displayId: null, themeId: 'full', shows: 'all' }];

/** Outputs from settings, including the single output older versions had. */
export function outputsFrom(settings) {
  if (Array.isArray(settings.outputs) && settings.outputs.length) {
    return settings.outputs.map((o, i) => ({
      id: /^[a-z0-9-]{1,24}$/.test(o.id) ? o.id : `out${i + 1}`,
      name: String(o.name || `Output ${i + 1}`).slice(0, 40),
      displayId: o.displayId ?? null,
      themeId: o.themeId || 'full',
      lyricsThemeId: o.lyricsThemeId || '', // songs can have their own look; '' = the same theme
      shows: SHOWS[o.shows] ? o.shows : 'all',
      // Video sound plays from the first screen and from OBS outputs, unless changed.
      sound: typeof o.sound === 'boolean' ? o.sound : i === 0 || o.displayId === 'none',
      chords: !!o.chords, // stage display: chords over the lyrics, for musicians
      subtitles: ['original', 'translated'].includes(o.subtitles) ? o.subtitles : 'off', // live words along the bottom
    }));
  }
  return [{ ...DEFAULT_OUTPUTS[0], displayId: settings.outputDisplayId ?? null, themeId: settings.theme || 'full', lyricsThemeId: '', sound: true, chords: false, subtitles: 'off' }];
}

// ---------- canvas themes (Theme Designer) ----------
//
// A theme can place items freely on a 1920 x 1080 canvas:
//   elements: [{ id, type, x, y, w, h, style, text, image }]
// type 'scripture' holds the words (verse, lyrics or excerpt), 'reference' the
// reference (or a song's CCLI notice), 'text' fixed words such as the church
// name, 'shape' a coloured box, 'image' a picture and 'qr' a QR code picture.
// Themes made with the simple settings above are turned into elements here.

export const CANVAS = { w: 1920, h: 1080 };
export const ELEMENT_TYPES = { scripture: 'Scripture / lyrics', reference: 'Reference', text: 'Text', shape: 'Shape', image: 'Picture', qr: 'QR code' };
export const FONT_CHOICES = ['serif', 'sans', 'condensed', 'rounded', 'Arial', 'Arial Black', 'Bahnschrift', 'Calibri', 'Cambria', 'Georgia', 'Impact', 'Segoe UI', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana'];
export const fontFamily = (f) => FONTS[f] || `'${String(f).replace(/'/g, '')}', 'Segoe UI', sans-serif`;

export const DEFAULT_STYLE = {
  font: 'serif',
  weight: 400,
  size: 'auto', // 'auto' fits the box, or a size in canvas pixels
  lineHeight: 1.3,
  letterSpacing: 0,
  color: '#ffffff',
  opacity: 1,
  align: 'center', // left | center | right | justify
  valign: 'middle', // top | middle | bottom
  decoration: 'none', // none | underline | line-through
  textCase: 'none', // none | upper | capitalize | lower
  shadow: { on: true, x: 0, y: 3, blur: 12, color: '#000000', opacity: 0.6 },
  outline: { on: false, width: 2, color: '#000000' },
  fill: { on: false, color: '#000000', opacity: 0.8 },
  radius: 0,
  padding: 0,
};

const num = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : d);

export function normalizeStyle(s = {}) {
  return {
    font: typeof s.font === 'string' && s.font ? s.font.slice(0, 60) : DEFAULT_STYLE.font,
    weight: [300, 400, 500, 600, 700, 800, 900].includes(+s.weight) ? +s.weight : DEFAULT_STYLE.weight,
    size: s.size === 'auto' || s.size == null ? 'auto' : num(s.size, 8, 400, 60),
    lineHeight: num(s.lineHeight, 0.8, 3, DEFAULT_STYLE.lineHeight),
    letterSpacing: num(s.letterSpacing, -10, 40, 0),
    color: colour(s.color, DEFAULT_STYLE.color),
    opacity: num(s.opacity, 0, 1, 1),
    align: ['left', 'center', 'right', 'justify'].includes(s.align) ? s.align : DEFAULT_STYLE.align,
    valign: ['top', 'middle', 'bottom'].includes(s.valign) ? s.valign : DEFAULT_STYLE.valign,
    decoration: ['none', 'underline', 'line-through'].includes(s.decoration) ? s.decoration : 'none',
    textCase: ['none', 'upper', 'capitalize', 'lower'].includes(s.textCase) ? s.textCase : 'none',
    shadow: { ...DEFAULT_STYLE.shadow, ...(s.shadow || {}), color: colour(s.shadow?.color, '#000000'), blur: num(s.shadow?.blur, 0, 80, 12), x: num(s.shadow?.x, -60, 60, 0), y: num(s.shadow?.y, -60, 60, 3), opacity: num(s.shadow?.opacity, 0, 1, 0.6), on: s.shadow ? s.shadow.on !== false : DEFAULT_STYLE.shadow.on },
    outline: { ...DEFAULT_STYLE.outline, ...(s.outline || {}), color: colour(s.outline?.color, '#000000'), width: num(s.outline?.width, 0, 20, 2), on: !!s.outline?.on },
    fill: { ...DEFAULT_STYLE.fill, ...(s.fill || {}), color: colour(s.fill?.color, '#000000'), opacity: num(s.fill?.opacity, 0, 1, 0.8), on: !!s.fill?.on },
    radius: num(s.radius, 0, 540, 0),
    padding: num(s.padding, 0, 200, 0),
  };
}

export function normalizeElement(e, i = 0) {
  return {
    id: typeof e.id === 'string' && e.id ? e.id : `e${i + 1}`,
    type: ELEMENT_TYPES[e.type] ? e.type : 'text',
    x: num(e.x, -CANVAS.w, CANVAS.w * 2, 0),
    y: num(e.y, -CANVAS.h, CANVAS.h * 2, 0),
    w: num(e.w, 4, CANVAS.w * 2, 400),
    h: num(e.h, 4, CANVAS.h * 2, 120),
    text: typeof e.text === 'string' ? e.text.slice(0, 500) : '',
    image: typeof e.image === 'string' ? e.image : '',
    lockAspect: !!e.lockAspect,
    style: normalizeStyle(e.style),
  };
}

/** Elements matching a theme made with the simple settings (layout, colours...). */
export function elementsFromLayout(t) {
  const shadow = { on: t.shadow, x: 0, y: 3, blur: 12, color: '#000000', opacity: 0.6 };
  const words = { font: t.font, weight: 400, color: t.textColor, align: t.align, shadow };
  const ref = { font: 'sans', weight: 700, color: t.accentColor, letterSpacing: 5, textCase: 'upper', align: t.align, shadow: { ...shadow, on: false } };
  if (t.layout === 'full') {
    return [
      { id: 'words', type: 'scripture', x: 134, y: 76, w: 1652, h: 770, style: { ...words, size: 'auto' } },
      { id: 'ref', type: 'reference', x: 134, y: 880, w: 1652, h: 70, style: { ...ref, size: 44 } },
    ].map(normalizeElement);
  }
  const top = t.layout === 'top';
  const y = top ? 43 : 713;
  const align = t.align === 'center' ? 'center' : 'left';
  const out = [];
  if (t.box) {
    out.push({ id: 'box', type: 'shape', x: 77, y, w: 1766, h: 324, style: { fill: { on: true, color: '#0a1a3f', opacity: 0.95 }, radius: 13, shadow: { on: false } } });
    out.push({ id: 'bar', type: 'shape', x: 77, y, w: 15, h: 324, style: { fill: { on: true, color: t.accentColor, opacity: 1 }, radius: 4, shadow: { on: false } } });
  }
  out.push({ id: 'words', type: 'scripture', x: 135, y: y + 27, w: 1650, h: 215, style: { ...words, align, size: 'auto', lineHeight: 1.25 } });
  out.push({ id: 'ref', type: 'reference', x: 135, y: y + 252, w: 1650, h: 50, style: { ...ref, align, size: 36 } });
  return out.map(normalizeElement);
}

/** The theme's elements: its own, or ones made from its simple settings. */
export function themeElements(t) {
  return Array.isArray(t.elements) && t.elements.length ? t.elements.map(normalizeElement) : elementsFromLayout(t);
}

/** Where the words mostly sit, so the timer can keep out of their way. */
export function themeLayout(t) {
  const words = themeElements(t).find((e) => e.type === 'scripture');
  if (!words) return 'full';
  const mid = words.y + words.h / 2;
  return words.h > CANVAS.h * 0.45 ? 'full' : mid > CANVAS.h * 0.55 ? 'lower-third' : mid < CANVAS.h * 0.45 ? 'top' : 'full';
}
