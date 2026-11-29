// Lays out every page of a deck for PDF export (see decks:exportPdf in main.js).
import { renderSlide } from './slide.js';

window.samjet.on('print:deck', async ({ deck, settings }) => {
  const root = document.getElementById('pages');
  for (const page of deck.pages) {
    const div = document.createElement('div');
    div.className = 'print-page';
    root.append(div);
    renderSlide(div, { kind: 'page', ...page }, settings);
  }
  // Wait for pictures to load before printing.
  await Promise.all([...document.images].map((img) => (img.complete ? null : new Promise((r) => { img.onload = img.onerror = r; }))));
  await document.fonts.ready;
  window.samjet.printReady();
});
