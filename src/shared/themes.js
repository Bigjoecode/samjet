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
  background: { type: 'gradient', color: '#0a1a3f', color2: '#05070c', image: '' },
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
      type: ['gradient', 'color', 'image', 'transparent'].includes(bg.type) ? bg.type : 'gradient',
      color: colour(bg.color, BASE.background.color),
      color2: colour(bg.color2, BASE.background.color2),
      image: typeof bg.image === 'string' ? bg.image : '',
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
};

const KIND_FOR = { verse: 'scripture', text: 'scripture', lyrics: 'lyrics', page: 'slides' };

/** What this output should display for the live slide (blank when it doesn't show that kind). */
export function slideForOutput(output, slide) {
  if (!slide || ['blank', 'black', 'logo'].includes(slide.kind)) return output.shows === 'timer' ? { kind: 'blank' } : slide || { kind: 'blank' };
  if (output.shows === 'all') return slide;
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
      shows: SHOWS[o.shows] ? o.shows : 'all',
    }));
  }
  return [{ ...DEFAULT_OUTPUTS[0], displayId: settings.outputDisplayId ?? null, themeId: settings.theme || 'full' }];
}
