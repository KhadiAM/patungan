// Mencari letak kertas struk di foto, supaya latar (meja, karpet) tidak ikut dibaca OCR.
// Foto dibagi jadi blok kecil. Blok kertas itu terang dan rata; latar bertekstur
// seperti karpet berbintik-bintik. Kertas = kumpulan blok kertas terhubung yang terbesar.
// Meja kayu yang terang dan rata bisa lolos ukuran itu, jadi kalau ada data warna,
// blok juga harus nyaris tak berwarna: kertas struk abu-abu putih, kayu kuning-oranye.

/**
 * @param {Uint8ClampedArray|Uint8Array} gray nilai abu-abu 0-255, satu per piksel
 * @param {Uint8ClampedArray|Uint8Array} [chroma] selisih kanal warna terbesar-terkecil per piksel (opsional)
 * @returns {{x:number,y:number,w:number,h:number}|null} kotak kertas, atau null kalau tidak yakin
 */
export function findPaper(gray, W, H, B = 16, chroma = null) {
  const cols = Math.floor(W / B);
  const rows = Math.floor(H / B);
  if (cols < 4 || rows < 4) return null;
  const mean = new Float32Array(cols * rows);
  const sd = new Float32Array(cols * rows);
  const tint = new Float32Array(cols * rows);
  for (let by = 0; by < rows; by++)
    for (let bx = 0; bx < cols; bx++) {
      let s = 0;
      let s2 = 0;
      let n = 0;
      for (let y = by * B; y < by * B + B; y += 2)
        for (let x = bx * B; x < bx * B + B; x += 2) {
          const v = gray[y * W + x];
          if (chroma) tint[by * cols + bx] += chroma[y * W + x];
          s += v;
          s2 += v * v;
          n++;
        }
      const m = s / n;
      mean[by * cols + bx] = m;
      sd[by * cols + bx] = Math.sqrt(Math.max(s2 / n - m * m, 0));
      tint[by * cols + bx] /= n;
    }

  const bright = [...mean].sort((a, b) => a - b)[Math.floor(mean.length * 0.9)];
  const plain = Array.from(mean, (m, i) => m > bright * 0.8 && sd[i] < 40);
  if (chroma) {
    // Batas warna diambil dari blok paling netral, supaya foto dengan lampu kekuningan tetap terbaca.
    const tints = tint.filter((_, i) => plain[i]).sort((a, b) => a - b);
    const limit = Math.min(tints[Math.floor(tints.length * 0.25)] * 3 + 4, 30);
    const box = largest(plain.map((p, i) => p && tint[i] < limit), cols, rows, B);
    if (box) return box;
  }
  return largest(plain, cols, rows, B);
}

/** Kotak dari kumpulan blok kertas terhubung yang terbesar. */
function largest(paper, cols, rows, B) {
  const seen = new Uint8Array(paper.length);
  let best = null;
  for (let i = 0; i < paper.length; i++) {
    if (!paper[i] || seen[i]) continue;
    const stack = [i];
    seen[i] = 1;
    const box = { n: 0, x0: cols, y0: rows, x1: -1, y1: -1 };
    while (stack.length) {
      const j = stack.pop();
      const x = j % cols;
      const y = (j / cols) | 0;
      box.n++;
      box.x0 = Math.min(box.x0, x);
      box.x1 = Math.max(box.x1, x);
      box.y0 = Math.min(box.y0, y);
      box.y1 = Math.max(box.y1, y);
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        const k = ny * cols + nx;
        if (paper[k] && !seen[k]) {
          seen[k] = 1;
          stack.push(k);
        }
      }
    }
    if (!best || box.n > best.n) best = box;
  }
  // Terlalu kecil berarti tidak yakin; lebih aman memakai foto utuh.
  if (!best || best.n < paper.length * 0.08) return null;
  return { x: best.x0 * B, y: best.y0 * B, w: (best.x1 - best.x0 + 1) * B, h: (best.y1 - best.y0 + 1) * B };
}
