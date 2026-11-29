// Pulls the text out of an order-of-service PDF, one line per printed line.
import * as pdfjs from '../../node_modules/pdfjs-dist/build/pdf.min.mjs';

pdfjs.GlobalWorkerOptions.workerSrc = new URL('../../node_modules/pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).href;

export async function pdfToText(data) {
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
  const lines = [];
  for (let n = 1; n <= Math.min(doc.numPages, 10); n++) {
    const page = await doc.getPage(n);
    const { items } = await page.getTextContent();
    // Group pieces of text that sit on the same printed line, top to bottom.
    const rows = new Map();
    for (const it of items) {
      if (!it.str?.trim()) continue;
      const y = Math.round(it.transform[5] / 3);
      if (!rows.has(y)) rows.set(y, []);
      rows.get(y).push(it);
    }
    [...rows.entries()]
      .sort((a, b) => b[0] - a[0])
      .forEach(([, row]) => lines.push(row.sort((a, b) => a.transform[4] - b.transform[4]).map((i) => i.str.trim()).join(' ')));
  }
  await doc.destroy();
  if (!lines.length) throw new Error('That PDF has no readable text. It may be a scan: try a photo of it instead.');
  return lines.join('\n');
}

/** Each PDF page as a picture (JPEG data: URL), for importing a PDF as slides. */
export async function pdfToImages(data, { width = 1920, onPage = () => {} } = {}) {
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
  const out = [];
  try {
    for (let n = 1; n <= Math.min(doc.numPages, 200); n++) {
      onPage(n, doc.numPages);
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: width / base.width });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
      out.push(canvas.toDataURL('image/jpeg', 0.85));
    }
  } finally {
    await doc.destroy();
  }
  return out;
}
