// OCR struk di browser dengan Tesseract.js. Foto tidak dikirim ke mana pun;
// yang diunduh hanya model bahasa Indonesia (sekali, lalu disimpan browser).

/** Perbesar, ubah ke abu-abu, dan tarik kontras supaya cetakan thermal yang pudar lebih terbaca. */
async function prepare(file) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(2, 1800 / bmp.width) || 1;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  let lo = 255;
  let hi = 0;
  for (let i = 0; i < d.length; i += 4) {
    const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    d[i] = g;
    if (g < lo) lo = g;
    if (g > hi) hi = g;
  }
  const span = Math.max(hi - lo, 1);
  for (let i = 0; i < d.length; i += 4) {
    const v = ((d[i] - lo) / span) * 255;
    d[i] = d[i + 1] = d[i + 2] = v;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

export async function readReceipt(file, onProgress = () => {}) {
  const { createWorker } = await import('tesseract.js');
  onProgress('Menyiapkan foto', 0);
  const image = await prepare(file);
  const worker = await createWorker('ind', 1, {
    logger: (m) => {
      if (m.status === 'recognizing text') onProgress('Membaca struk', m.progress);
      else if (/load|download|initializ/i.test(m.status)) onProgress('Mengunduh model OCR (sekali saja)', m.progress ?? 0);
    },
  });
  try {
    await worker.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' });
    const { data } = await worker.recognize(image);
    return data.text;
  } finally {
    await worker.terminate();
  }
}
