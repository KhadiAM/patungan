// Membaca struk di browser. Foto dan PDF tidak dikirim ke mana pun.
// - Foto: dipotong ke kertasnya, diperbesar, lalu dibaca OCR (Tesseract.js).
// - PDF: teksnya diambil langsung (tanpa OCR). Kalau PDF berupa hasil scan tanpa
//   teks, halamannya digambar lalu dibaca OCR seperti foto.
//
// Hasil OCR berubah-ubah tergantung ukuran dan olahan gambar: tiap percobaan bisa
// kehilangan baris yang berbeda. Jadi kalau hasil pertama belum cocok dengan TOTAL,
// foto dibaca lagi dengan pengaturan lain dan hasil terbaik yang dipakai.
import { binarize } from './binarize';
import { findPaper } from './paper';
import { linesFromParts } from './pdfText';

// Tiap percobaan: lebar gambar, dan apakah memakai ambang adaptif (tahan bayangan)
// atau cukup tarik kontras biasa. Urutannya dari yang paling sering berhasil saat diuji.
const ATTEMPTS = [
  { width: 1700, adaptive: true },
  { width: 1250, adaptive: true },
  { width: 1700, adaptive: false },
  { width: 2200, adaptive: true },
];
const MAX_PIXELS = 6_000_000;
const GOOD = 1000; // skor dari judge() saat hasil sudah cocok dengan TOTAL

function grayOf(ctx, w, h) {
  const d = ctx.getImageData(0, 0, w, h).data;
  const g = new Uint8ClampedArray(w * h);
  for (let i = 0, j = 0; i < d.length; i += 4, j++) g[j] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  return g;
}

/** Letak kertas di gambar (dicari di versi kecil supaya cepat), atau seluruh gambar. */
function paperBox(source, sw, sh) {
  const k = Math.min(1, 480 / sw);
  const small = document.createElement('canvas');
  small.width = Math.round(sw * k);
  small.height = Math.round(sh * k);
  const ctx = small.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, small.width, small.height);
  const d = ctx.getImageData(0, 0, small.width, small.height).data;
  const tint = new Uint8ClampedArray(small.width * small.height);
  for (let i = 0, j = 0; i < d.length; i += 4, j++) tint[j] = Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]);
  const box = findPaper(grayOf(ctx, small.width, small.height), small.width, small.height, 12, tint);
  return box ? { x: box.x / k, y: box.y / k, w: box.w / k, h: box.h / k } : { x: 0, y: 0, w: sw, h: sh };
}

/** Potong ke kertas, ubah ke lebar tertentu, lalu jadikan hitam-putih. */
function render(source, crop, { width, adaptive }) {
  // Batasi jumlah piksel: struk panjang yang diperbesar bisa puluhan megapiksel dan
  // membuat browser HP kehabisan memori.
  const scale = Math.min(3, width / crop.w, Math.sqrt(MAX_PIXELS / (crop.w * crop.h)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(crop.w * scale);
  canvas.height = Math.round(crop.h * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, crop.x, crop.y, crop.w, crop.h, 0, 0, canvas.width, canvas.height);
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  if (adaptive) {
    const bw = binarize(grayOf(ctx, canvas.width, canvas.height), canvas.width, canvas.height);
    for (let i = 0, j = 0; i < d.length; i += 4, j++) d[i] = d[i + 1] = d[i + 2] = bw[j];
    ctx.putImageData(img, 0, 0);
    return canvas;
  }
  let lo = 255;
  let hi = 0;
  for (let i = 0; i < d.length; i += 4) {
    const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    d[i] = g;
    if (g < lo) lo = g;
    if (g > hi) hi = g;
  }
  const span = Math.max(hi - lo, 1);
  for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = ((d[i] - lo) / span) * 255;
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/**
 * OCR beberapa halaman (biasanya satu) dengan beberapa ukuran sampai judge() puas.
 * @param {{source: CanvasImageSource, w: number, h: number}[]} pages
 */
async function ocrBest(pages, onProgress, judge) {
  const { createWorker } = await import('tesseract.js');
  let label = 'Membaca struk';
  const worker = await createWorker('ind', 1, {
    logger: (m) => {
      if (m.status === 'recognizing text') onProgress(label, m.progress);
      else if (/load|download|initializ/i.test(m.status)) onProgress('Mengunduh model OCR (sekali saja)', m.progress ?? 0);
    },
  });
  try {
    await worker.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' });
    const crops = pages.map((p) => paperBox(p.source, p.w, p.h));
    let best = null;
    let tries = 0;
    for (let attempt = 0; attempt < ATTEMPTS.length; attempt++) {
      const texts = [];
      for (let n = 0; n < pages.length; n++) {
        label = attempt ? `Belum cocok, membaca ulang dengan pengaturan lain (${attempt + 1}/${ATTEMPTS.length})` : 'Membaca struk';
        if (pages.length > 1) label += `, halaman ${n + 1}/${pages.length}`;
        texts.push((await worker.recognize(render(pages[n].source, crops[n], ATTEMPTS[attempt]))).data.text);
      }
      const text = texts.join('\n');
      const score = judge(text);
      tries = attempt + 1;
      if (!best || score > best.score) best = { text, score };
      if (score >= GOOD) break;
    }
    return { ...best, attempts: tries };
  } finally {
    await worker.terminate();
  }
}

async function readPdf(file, onProgress, judge) {
  onProgress('Membuka PDF', 0);
  const pdfjs = await import('pdfjs-dist');
  const { default: workerUrl } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const count = Math.min(doc.numPages, 5); // struk jarang lebih dari beberapa halaman

  const texts = [];
  for (let n = 1; n <= count; n++) {
    const content = await (await doc.getPage(n)).getTextContent();
    texts.push(linesFromParts(content.items.map((it) => ({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width }))));
  }
  const text = texts.join('\n');
  if (text.replace(/\s/g, '').length >= 20) return { text, source: 'pdf' };

  // PDF hasil scan: tidak ada teks, jadi halamannya digambar lalu dibaca OCR.
  const pages = [];
  for (let n = 1; n <= count; n++) {
    const page = await doc.getPage(n);
    const viewport = page.getViewport({ scale: 2.5 });
    const c = document.createElement('canvas');
    c.width = viewport.width;
    c.height = viewport.height;
    await page.render({ canvas: c, viewport }).promise;
    pages.push({ source: c, w: c.width, h: c.height });
  }
  const best = await ocrBest(pages, onProgress, judge);
  return { text: best.text, source: 'pdf-ocr', attempts: best.attempts };
}

/**
 * @param {(text: string) => number} judge nilai mutu teks hasil baca; >= 1000 berarti sudah cocok
 * @returns {Promise<{text: string, source: 'foto'|'pdf'|'pdf-ocr', attempts?: number}>}
 */
export async function readReceipt(file, onProgress = () => {}, judge = () => GOOD) {
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) return readPdf(file, onProgress, judge);
  onProgress('Menyiapkan foto', 0);
  const bmp = await createImageBitmap(file);
  const best = await ocrBest([{ source: bmp, w: bmp.width, h: bmp.height }], onProgress, judge);
  return { text: best.text, source: 'foto', attempts: best.attempts };
}
