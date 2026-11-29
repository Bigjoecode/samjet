// Reads the text in a photo of the order of service. Everything runs on this
// computer (Tesseract OCR), so it works without the internet.
import Tesseract from '../../node_modules/tesseract.js/dist/tesseract.esm.min.js';

const base = new URL('../../node_modules/', import.meta.url).href;

export async function imageToText(file, onStatus = () => {}) {
  onStatus('Getting ready to read the photo…');
  const worker = await Tesseract.createWorker('eng', 1, {
    workerPath: `${base}tesseract.js/dist/worker.min.js`,
    corePath: `${base}tesseract.js-core`,
    langPath: `${base}@tesseract.js-data/eng/4.0.0`,
    workerBlobURL: false,
    cacheMethod: 'none',
    logger: (m) => {
      if (m.status === 'recognizing text') onStatus(`Reading the photo… ${Math.round(m.progress * 100)}%`);
    },
  });
  try {
    const { data } = await worker.recognize(file);
    if (!data.text.trim()) throw new Error('No text found in that photo. Try a sharper, straight-on picture.');
    return data.text;
  } finally {
    await worker.terminate();
  }
}
