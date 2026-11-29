// Draws the service timer over a slide. Used by the projector output, the stage
// monitor and the operator's Live monitor so they all match.
//
// placement 'center': big in the middle (nothing else is live, or a timer-only screen).
// placement 'corner': small in the chosen corner, while scripture or a slide is live.
// Moving between the two is animated in slide.css, so the timer glides aside.

import { DEFAULT_LOOK, timerView } from '../shared/timer.js';

const FONTS = {
  system: "'Segoe UI', system-ui, -apple-system, sans-serif",
  serif: "Georgia, 'Times New Roman', serif",
  mono: "Consolas, 'SF Mono', Menlo, monospace",
  condensed: "'Bahnschrift Condensed', 'Arial Narrow', 'Roboto Condensed', sans-serif",
};

export function renderTimer(layer, timer, look = DEFAULT_LOOK, { placement = 'center', visible = true, now = Date.now() } = {}) {
  look = { ...DEFAULT_LOOK, ...look };
  const view = timerView(timer, look, now);
  let box = layer.querySelector('.timer');
  if (!view.active || !visible) {
    box?.classList.add('timer-hidden');
    return view;
  }
  if (!box) {
    box = document.createElement('div');
    box.className = 'timer timer-hidden';
    box.innerHTML = '<div class="timer-name"></div><div class="timer-clock"></div>';
    layer.append(box);
    box.getBoundingClientRect(); // let the first appearance animate in
  }
  box.className = [
    'timer',
    `timer-${placement === 'corner' ? `corner timer-${look.corner}` : 'center'}`,
    `timer-${view.phase}`,
    look.background === 'transparent' ? 'timer-clear' : 'timer-panel',
    view.running ? '' : 'timer-paused',
  ].join(' ');
  box.style.setProperty('--timer-color', look.color);
  box.style.setProperty('--timer-warn', look.warnColor);
  box.style.setProperty('--timer-over', look.overColor);
  box.style.fontFamily = FONTS[look.font] || FONTS.system;
  box.querySelector('.timer-name').textContent = view.name;
  box.querySelector('.timer-clock').textContent = view.text;
  return view;
}
