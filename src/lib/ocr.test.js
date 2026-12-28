import { describe, expect, it } from 'vitest';
import { binarize } from './binarize';
import { findPaper } from './paper';
import { linesFromParts } from './pdfText';

describe('findPaper', () => {
  it('menemukan kertas terang di atas latar berbintik', () => {
    const W = 320;
    const H = 480;
    const gray = new Uint8Array(W * H);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const inPaper = x >= 64 && x < 256 && y >= 96 && y < 416;
        // latar: bintik terang-gelap seperti karpet; kertas: putih dengan sedikit teks
        gray[y * W + x] = inPaper ? (y % 24 === 0 && x % 3 === 0 ? 60 : 235) : (x * 7 + y * 13) % 5 < 2 ? 220 : 70;
      }
    expect(findPaper(gray, W, H)).toEqual({ x: 64, y: 96, w: 192, h: 320 });
  });

  it('memisahkan kertas dari meja kayu yang sama terangnya lewat warna', () => {
    const W = 320;
    const H = 480;
    const gray = new Uint8Array(W * H);
    const tint = new Uint8Array(W * H);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const inPaper = x >= 64 && x < 256 && y >= 96 && y < 416;
        gray[y * W + x] = inPaper ? (y % 24 === 0 && x % 3 === 0 ? 60 : 225) : 205; // kayu terang dan rata
        tint[y * W + x] = inPaper ? 3 : 60; // kertas abu-abu, kayu oranye
      }
    expect(findPaper(gray, W, H)).toEqual({ x: 0, y: 0, w: 320, h: 480 }); // tanpa warna: seluruh foto
    expect(findPaper(gray, W, H, 16, tint)).toEqual({ x: 64, y: 96, w: 192, h: 320 });
  });

  it('tidak memotong kalau tidak ada kertas yang jelas', () => {
    const W = 160;
    const H = 160;
    const gray = new Uint8Array(W * H).map((_, i) => (i * 7919) % 255);
    expect(findPaper(gray, W, H)).toBeNull();
  });
});

describe('linesFromParts', () => {
  it('menggabungkan potongan teks PDF per baris, dari atas ke bawah', () => {
    const text = linesFromParts([
      { str: 'TOTAL', x: 10, y: 100, w: 30 },
      { str: '45.000', x: 150, y: 100.5, w: 36 },
      { str: 'Ayam Bakar', x: 10, y: 130, w: 60 },
      { str: '45.000', x: 150, y: 130, w: 36 },
      { str: '1', x: 0, y: 130, w: 5 },
    ]);
    expect(text).toBe('1 Ayam Bakar  45.000\nTOTAL  45.000');
  });
});

describe('binarize', () => {
  it('tulisan di bagian yang terkena bayangan tetap terbaca sebagai tinta', () => {
    const W = 200;
    const H = 200;
    const gray = new Uint8Array(W * H);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const paper = 240 - y * 0.8; // makin ke bawah makin gelap: 240 di atas, 80 di bawah
        const ink = x % 20 < 3 && y % 20 < 10; // garis-garis pendek seperti huruf
        gray[y * W + x] = ink ? paper * 0.4 : paper;
      }
    const bw = binarize(gray, W, H);
    // Kertas di bawah (abu-abu gelap, 80) tetap putih; tinta di bawah tetap hitam.
    expect(bw[190 * W + 10]).toBe(255);
    expect(bw[185 * W + 1]).toBe(0);
    // Ambang global di 128 akan salah: kertas bawah (80) dianggap tinta.
    expect(gray[190 * W + 10]).toBeLessThan(128);
  });
});
