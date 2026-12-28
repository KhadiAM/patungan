// Ambang adaptif (metode Bradley-Roth): tiap piksel dibandingkan dengan rata-rata
// terang di sekitarnya, bukan dengan seluruh gambar. Bayangan di foto struk
// (bagian bawah lebih gelap, misalnya) jadi tidak menghapus tulisan.

/**
 * @param {Uint8ClampedArray|Uint8Array} gray nilai abu-abu 0-255
 * @param {number} t berapa persen lebih gelap dari sekitarnya supaya dianggap tinta
 * @returns {Uint8ClampedArray} 0 (tinta) atau 255 (kertas)
 */
export function binarize(gray, W, H, t = 0.15) {
  const r = Math.max(8, Math.round(W / 16)) >> 1; // setengah lebar jendela
  // Integral image. Uint32 cukup sampai ~16 juta piksel (255 x 16 juta < 2^32) dan hemat memori.
  const sum = new Uint32Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) {
    let row = 0;
    for (let x = 0; x < W; x++) {
      row += gray[y * W + x];
      sum[(y + 1) * (W + 1) + x + 1] = sum[y * (W + 1) + x + 1] + row;
    }
  }
  const out = new Uint8ClampedArray(W * H);
  for (let y = 0; y < H; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(H, y + r + 1);
    for (let x = 0; x < W; x++) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(W, x + r + 1);
      const area = (x1 - x0) * (y1 - y0);
      const s = sum[y1 * (W + 1) + x1] - sum[y0 * (W + 1) + x1] - sum[y1 * (W + 1) + x0] + sum[y0 * (W + 1) + x0];
      out[y * W + x] = gray[y * W + x] * area < s * (1 - t) ? 0 : 255;
    }
  }
  return out;
}
