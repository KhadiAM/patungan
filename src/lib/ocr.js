// Membaca struk di browser. Foto dan PDF tidak dikirim ke mana pun.
// - Foto: dipotong ke kertasnya, diperbesar, lalu dibaca OCR (Tesseract.js).
// - PDF: teksnya diambil langsung (tanpa OCR). Kalau PDF berupa hasil scan tanpa
//   teks, halamannya digambar lalu dibaca OCR seperti foto.
//
// Hasil OCR berubah-ubah tergantung ukuran dan olahan gambar: tiap percobaan bisa
// kehilangan baris yang berbeda. Jadi kalau hasil pertama belum cocok dengan TOTAL,
// foto dibaca lagi dengan pengaturan lain dan hasil terbaik yang dipakai.
// Kalau tetap belum cocok tanpa perbaikan, semua angka dibaca ulang satu per satu
// dengan OCR khusus digit. Bacaan kedua itu ditulis di samping angkanya ("3,500⟦9,900⟧"),
// dan receipt.js memilih bacaan yang membuat struknya konsisten.
// Nama menu tidak bisa dicek silang seperti angka, jadi tiap nama dibaca ulang beberapa
// kali dan dipakai suara terbanyak per kata ("GAD" sekali, "GAO" dua kali -> GAO).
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
      const read = [];
      for (let n = 0; n < pages.length; n++) {
        label = attempt ? `Belum cocok, membaca ulang dengan pengaturan lain (${attempt + 1}/${ATTEMPTS.length})` : 'Membaca struk';
        if (pages.length > 1) label += `, halaman ${n + 1}/${pages.length}`;
        const canvas = render(pages[n].source, crops[n], ATTEMPTS[attempt]);
        const { data } = await worker.recognize(canvas, {}, { text: true, blocks: true });
        texts.push(data.text);
        read.push({ width: canvas.width, lines: (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines)) });
      }
      const text = texts.join('\n');
      const score = judge(text);
      tries = attempt + 1;
      if (!best || score > best.score) best = { text, score, read };
      if (score >= GOOD) break;
    }
    const { read } = best;
    const names = await rereadNames(worker, pages, crops, read, (i) => {
      label = `Membaca ulang nama menu (${i})`;
    });
    if (names.size) {
      const text = compose(read, names);
      const score = judge(text);
      if (score >= best.score) best = { ...best, text, score };
    }
    if (best.score < GOOD) {
      const alts = await rereadNumbers(worker, pages, crops, read, (i, n) => {
        label = `Membaca ulang angka (${i}/${n})`;
      });
      const text = compose(read, names, alts);
      const score = judge(text);
      // Teks dengan bacaan kedua berisi semua isi teks lama ditambah pilihan angka, jadi kalau
      // hasilnya juga cocok dengan TOTAL, teks ini yang dipakai walaupun catatannya lebih banyak.
      if (score > best.score || score >= GOOD - 100) best = { ...best, text, score };
    }
    return { text: best.text, score: best.score, attempts: tries };
  } finally {
    await worker.terminate();
  }
}

// Angka di struk: 9,999 / 112,952 / 4,29) / 97193
const NUMBER = /^\(?\d{1,3}(?:[.,]\d{2,3})+\)?$|^\d{4,7}$/;
const CLEAN_NUMBER = /^\d{1,3}(?:[.,]\d{3})+$|^\d{4,7}$/;

/** Potongan kecil di sekitar satu kata, dengan tepi putih supaya OCR tidak terpotong. */
function cut(canvas, box, k) {
  const pad = 6;
  const x = Math.max(Math.floor(box.x0 * k) - pad, 0);
  const y = Math.max(Math.floor(box.y0 * k) - pad, 0);
  const w = Math.min(Math.ceil((box.x1 - box.x0) * k) + 2 * pad, canvas.width - x);
  const h = Math.min(Math.ceil((box.y1 - box.y0) * k) + 2 * pad, canvas.height - y);
  const out = document.createElement('canvas');
  out.width = w + 20;
  out.height = h + 20;
  const ctx = out.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(canvas, x, y, w, h, 10, 10, w, h);
  return out;
}

/** Teks lengkap dari hasil OCR per kata, dengan kata yang diganti (nama) dan bacaan kedua (angka). */
function compose(read, names = new Map(), alts = new Map()) {
  return read
    .map((page) =>
      page.lines
        .map((l) => {
          let t = l.text.replace(/\n$/, '');
          let from = 0;
          for (const w of l.words) {
            const at = t.indexOf(w.text, from);
            if (at < 0) continue;
            let end = at + w.text.length;
            if (names.has(w)) {
              t = t.slice(0, at) + names.get(w) + t.slice(end);
              end = at + names.get(w).length;
            }
            const a = alts.get(w);
            if (a?.size) {
              const mark = `⟦${[...a].join('|')}⟧`;
              t = t.slice(0, end) + mark + t.slice(end);
              end += mark.length;
            }
            from = end;
          }
          return t;
        })
        .join('\n'),
    )
    .join('\n');
}

/**
 * Membaca ulang setiap angka dengan OCR khusus digit (0-9 . ,), di dua ukuran gambar
 * tanpa ambang hitam-putih. Hasilnya bacaan kedua per kata, ditulis compose() sebagai "3,500⟦9,900⟧".
 */
async function rereadNumbers(worker, pages, crops, read, onStep) {
  const numbersOf = (r) => r.lines.flatMap((l) => l.words.filter((w) => NUMBER.test(w.text.trim())));
  const total = read.reduce((s, r) => s + numbersOf(r).length, 0) * 2;
  const alts = new Map();
  let done = 0;
  await worker.setParameters({ tessedit_pageseg_mode: '7', tessedit_char_whitelist: '0123456789.,' });
  try {
    for (let n = 0; n < pages.length; n++) {
      const nums = numbersOf(read[n]);
      for (const w of nums) alts.set(w, new Set());
      for (const width of [1250, 1700]) {
        const gray = render(pages[n].source, crops[n], { width, adaptive: false });
        const k = gray.width / read[n].width;
        for (const w of nums) {
          onStep(++done, total);
          const t = (await worker.recognize(cut(gray, w.bbox, k))).data.text.trim();
          if (CLEAN_NUMBER.test(t) && t !== w.text) alts.get(w).add(t);
        }
      }
    }
    return alts;
  } finally {
    await worker.setParameters({ tessedit_pageseg_mode: '6', tessedit_char_whitelist: '' });
  }
}

// Baris yang bukan menu walaupun berakhir dengan angka.
const NOT_MENU = /total|serv|pajak|\bpb|tax|ppn|tunai|bayar|kembali|amount|cash|change|diskon|disc|telp|npwp/i;

/** Kata-kata nama menu di satu baris: dari kata berhuruf pertama sampai sebelum nominal di ujung. */
function nameWords(line) {
  if (NOT_MENU.test(line.text)) return null;
  const ws = line.words;
  let last = ws.length - 1;
  while (last >= 0 && !NUMBER.test(ws[last].text.trim())) last--;
  if (last < 1) return null;
  const lettered = (w) => /\p{L}{2,}/u.test(w.text);
  const first = ws.findIndex(lettered);
  if (first < 0 || first >= last) return null;
  const words = ws.slice(first, last);
  while (words.length && !/\p{L}/u.test(words.at(-1).text)) words.pop();
  return words.length ? words : null;
}

/**
 * Membaca ulang nama tiap menu, lalu memilih per kata bacaan yang muncul paling sering.
 * Tiga bacaan pertama di tiga ukuran gambar. Baris yang bacaannya masih berbeda-beda
 * dibaca lagi dengan olahan hitam-putih (sampai 6 bacaan); baris yang sudah sepakat tidak.
 * Bacaan pertama hanya diganti kalau ada bacaan lain yang lebih sering, minimal dua kali.
 * Hasil: Map kata -> teks pengganti.
 */
async function rereadNames(worker, pages, crops, read, onStep) {
  const ROUNDS = [
    { width: 1250, adaptive: false },
    { width: 1700, adaptive: false },
    { width: 2200, adaptive: false },
    { width: 1700, adaptive: true },
    { width: 2200, adaptive: true },
    { width: 1450, adaptive: false },
  ];
  const FIRST = 3;
  const rows = read.map((r) => r.lines.map(nameWords).filter(Boolean));
  const votes = new Map(rows.flat().map((words) => [words, []])); // baris -> bacaan (array kata)
  // Sepakat: setiap bacaan yang utuh sama dengan bacaan pertama.
  const settled = (words) => votes.get(words).every((r) => r.every((t, i) => t === words[i].text));
  let done = 0;
  await worker.setParameters({ tessedit_pageseg_mode: '7' });
  try {
    for (const [round, setting] of ROUNDS.entries()) {
      for (let n = 0; n < pages.length; n++) {
        const todo = round < FIRST ? rows[n] : rows[n].filter((words) => !settled(words));
        if (!todo.length) continue;
        const img = render(pages[n].source, crops[n], setting);
        const k = img.width / read[n].width;
        for (const words of todo) {
          onStep(++done);
          const box = {
            x0: Math.min(...words.map((w) => w.bbox.x0)),
            y0: Math.min(...words.map((w) => w.bbox.y0)),
            x1: Math.max(...words.map((w) => w.bbox.x1)),
            y1: Math.max(...words.map((w) => w.bbox.y1)),
          };
          const tokens = (await worker.recognize(cut(img, box, k))).data.text.trim().split(/\s+/);
          if (tokens.length === words.length) votes.get(words).push(tokens);
        }
      }
    }
  } finally {
    await worker.setParameters({ tessedit_pageseg_mode: '6' });
  }
  const out = new Map();
  for (const [words, readings] of votes)
    words.forEach((w, i) => {
      const count = new Map([[w.text, 1]]);
      for (const r of readings) count.set(r[i], (count.get(r[i]) ?? 0) + 1);
      const [top, n] = [...count].sort((a, b) => b[1] - a[1])[0];
      if (top !== w.text && n >= 2 && n > count.get(w.text)) out.set(w, top);
    });
  return out;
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
