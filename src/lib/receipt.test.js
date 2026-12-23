import { describe, expect, it } from 'vitest';
import { parseReceipt, scoreParse } from './receipt';
import { computeSplit } from './split';

// Teks di bawah ditulis meniru keluaran OCR dari struk thermal: spasi tidak rapi,
// pemisah ribuan campur titik dan koma, dan beberapa huruf terbaca sebagai angka.

const BASIC = `
WARUNG SEDAP
Jl. Kaliurang Km 5 Yogyakarta
Telp 0274 123456
Meja 12   Kasir: Rina
23/12/2026 19:45
--------------------------------
2 Nasi Goreng            64.000
1 Ayam Bakar             45,000
Pizza Besar             120.000
Es Teh Manis x4          32.000
--------------------------------
Subtotal                261.000
Service 5%               13.050
PB1 10%                  27.405
TOTAL                   301.455
Tunai                   350.000
Kembali                  48.545
`;

describe('parseReceipt', () => {
  it('membaca menu, service, pajak, dan cocok dengan TOTAL', () => {
    const r = parseReceipt(BASIC);
    expect(r.items).toEqual([
      { name: 'Nasi Goreng', qty: 2, price: 32000 },
      { name: 'Ayam Bakar', qty: 1, price: 45000 },
      { name: 'Pizza Besar', qty: 1, price: 120000 },
      { name: 'Es Teh Manis', qty: 4, price: 8000 },
    ]);
    expect(r).toMatchObject({ subtotal: 261000, servicePct: 5, taxPct: 10, taxBase: 'service', total: 301455, matches: true });
    expect(r.warnings).toEqual([]);
  });

  it('hasilnya dipakai computeSplit menghasilkan total yang sama dengan struk', () => {
    const r = parseReceipt(BASIC);
    const split = computeSplit(
      [{ id: 'a', name: 'A' }],
      r.items.map((it) => ({ ...it, eaters: ['a'] })),
      { servicePct: r.servicePct, taxPct: r.taxPct, taxBase: r.taxBase },
    );
    expect(split.total).toBe(r.total);
  });

  it('mengenali pajak yang dihitung dari harga saja', () => {
    const r = parseReceipt(`
      Kopi Susu        2 @25.000    50.000
      Roti Bakar                    30.000
      Sub Total                     80.000
      Service Charge 5%              4.000
      Pajak Resto 10%                8.000
      Grand Total                   92.000
    `);
    expect(r.items).toEqual([
      { name: 'Kopi Susu', qty: 2, price: 25000 },
      { name: 'Roti Bakar', qty: 1, price: 30000 },
    ]);
    expect(r).toMatchObject({ servicePct: 5, taxPct: 10, taxBase: 'subtotal', matches: true });
  });

  it('membaca diskon, pembulatan, dan harga satuan di baris kedua', () => {
    const r = parseReceipt(`
      Mie Ayam Bakso
        3 x 18.000                54.000
      Jus Alpukat                 22.000
      SUBTOTAL                    76.000
      Diskon Member              -10.000
      PB1                          6.600
      Pembulatan                    -100
      TOTAL                       72.500
    `);
    expect(r.items).toEqual([
      { name: 'Mie Ayam Bakso', qty: 3, price: 18000 },
      { name: 'Jus Alpukat', qty: 1, price: 22000 },
    ]);
    expect(r).toMatchObject({ discount: 10000, servicePct: 0, taxPct: 10, rounding: -100, matches: true });
  });

  it('memperbaiki huruf yang terbaca sebagai angka', () => {
    const r = parseReceipt(`
      Soto Ayam      25.OOO
      Teh Tawar       5.0O0
      TOTAL          3O.000
    `);
    expect(r.items.map((it) => it.price)).toEqual([25000, 5000]);
    expect(r.total).toBe(30000);
    expect(r.matches).toBe(true);
  });

  it('menebak baris pajak yang labelnya rusak dari selisih ke TOTAL', () => {
    // Keluaran OCR asli dari foto struk yang buram: "PB1 10%" terbaca "PSI 108".
    const r = parseReceipt(BASIC.replace('PB1 10%', 'PSI 108'));
    expect(r).toMatchObject({ taxPct: 10, matches: true });
    expect(r.guesses[0]).toMatch(/PSI 108.*pajak/);
  });

  it('membetulkan digit service yang salah baca kalau hasilnya cocok dengan TOTAL', () => {
    // Keluaran OCR asli dari foto yang lebih buram: dua salah baca sekaligus.
    const r = parseReceipt(`
      2 Nasi Goreng         64.000
      1 Ayam Bakar          45.000
      1 Pizza Besar         120.000
      4 £s Teh manis         32.000
      subtotal             261.000
      Service 53           13.059
      PSI 105            27.405
      TOTAL               301.455
      Tunai               150.000
      Kembali              a8.545
    `);
    expect(r).toMatchObject({ service: 13050, tax: 27405, servicePct: 5, taxPct: 10, matches: true });
    expect(r.guesses).toHaveLength(2);
  });

  it('memakai jumlah menu kalau subtotal yang salah baca', () => {
    // Keluaran OCR asli: "Subtotal 261.000" terbaca "261.008".
    const r = parseReceipt(BASIC.replace('261.000', '261.008'));
    expect(r).toMatchObject({ subtotal: 261000, servicePct: 5, taxPct: 10, matches: true });
    expect(r.guesses[0]).toMatch(/Subtotal terbaca 261\.008/);
  });

  it('tidak memaksa perbaikan kalau tetap tidak cocok', () => {
    const r = parseReceipt(BASIC.replace('27.405', '21.405'));
    expect(r.matches).toBe(false);
    expect(r.guesses).toEqual([]);
  });

  it('melaporkan kalau hasil baca tidak cocok dengan TOTAL', () => {
    const r = parseReceipt(`
      Nasi Uduk      15.000
      Es Jeruk        8.000
      Subtotal       28.000
      TOTAL          28.000
    `);
    expect(r.matches).toBe(false);
    expect(r.warnings[0]).toMatch(/23\.000.*28\.000/);
  });

  it('melaporkan kalau tidak ada yang terbaca', () => {
    const r = parseReceipt('foto buram\n???');
    expect(r.items).toEqual([]);
    expect(r.matches).toBe(false);
    expect(r.warnings.length).toBeGreaterThan(0);
  });
});

// Keluaran OCR asli dari foto struk minimarket (difoto di atas karpet, dipotong ke kertasnya).
// Demi privasi, alamat toko, tanggal, dan nama kasir diganti; baris kartu debit dan nomor
// transaksi di bawahnya tidak disertakan. Baris menu dan nominalnya apa adanya dari OCR.
const MINIMARKET = `
VAUoRA Aa cimacaro Bius
   Sae PT EA Bl ndomarei
TOKO CONTOH
JL CONTOH 1 BLOK A1, KEL CONTOH
KEC CONTOH, KAB CONTOH, 40000
01.01.24-12:00/3.0.16/ABCD 1000000/KASIR/01
PIATTOS SAPI PNG 68G 2 11200 — 22,400
— MR.BREAD TAWAR KUPAS 1 16500 16,500
INDOMI AYAM BNNG 69G 6 3100 — 18,600
GERY MLKS SLT COK100 1 8800 8,800
VC GARUDAFOOD PU : (1,900)
SLAI O'LAI STRW 1286 1 8200 8.200
IDM KTG PLSTK 1W. SDGs Lanus EU Ga.  200
VC PIATTOS SAPI PNG 68G/PT UR : (8,200)
VC INDOMIE KUAH/INDOFOOD CBP :  (1,600)
HARGA JUAL : 63,000   -
      ANDA HEMAT    A00
`;

describe('struk minimarket', () => {
  it('membaca kolom qty dan harga satuan, lalu memotong voucher dari menunya', () => {
    const r = parseReceipt(MINIMARKET);
    expect(r.items).toEqual([
      { name: 'PIATTOS SAPI PNG 68G', qty: 2, price: 7100 }, // 22.400 - voucher 8.200
      { name: 'MR.BREAD TAWAR KUPAS', qty: 1, price: 16500 },
      { name: 'INDOMI AYAM BNNG 69G (6x)', qty: 1, price: 17000 }, // 18.600 - 1.600, tidak habis dibagi 6
      { name: 'GERY MLKS SLT COK100', qty: 1, price: 6900 }, // 8.800 - voucher Garudafood 1.900
      { name: "SLAI O'LAI STRW 1286", qty: 1, price: 8200 },
      { name: 'IDM KTG PLSTK 1W. SDGs Lanus EU Ga', qty: 1, price: 200 },
    ]);
    expect(r).toMatchObject({ subtotal: 63000, total: 63000, taxPct: 0, servicePct: 0, matches: true });
  });

  it('tidak menambahkan PPN yang sudah termasuk harga', () => {
    const r = parseReceipt(`
      ROTI TAWAR 1 16500 16,500
      HARGA JUAL : 16,500
      TOTAL : 16,500
      PPN : DPP= 14,865 PPN= 1,635
    `);
    expect(r).toMatchObject({ taxPct: 0, total: 16500, matches: true });
  });

  it('membaca "(8,200)" yang terbaca "18,200)" sebagai voucher', () => {
    const r = parseReceipt(`
      PIATTOS SAPI PNG 68G 2 11200 22,400
      VC PIATTOS SAPI PNG 68G/PT URC : 18,200)
      HARGA JUAL : 14,200
    `);
    expect(r.items).toEqual([{ name: 'PIATTOS SAPI PNG 68G', qty: 2, price: 7100 }]);
    expect(r.matches).toBe(true);
  });
});

describe('salah baca angka di kolom', () => {
  it('membaca "1120C" sebagai 11200', () => {
    const r = parseReceipt(`
      PIATTOS SAPI PNG 68G 2 1120C    22,400
      MR.BREAD TAWAR KUPAS 1 1650C    16,500
      HARGA JUAL : 38,900
    `);
    expect(r.items.map((it) => [it.name, it.qty, it.price])).toEqual([
      ['PIATTOS SAPI PNG 68G', 2, 11200],
      ['MR.BREAD TAWAR KUPAS', 1, 16500],
    ]);
    expect(r.matches).toBe(true);
  });
});

describe('scoreParse', () => {
  it('hasil yang cocok dengan TOTAL selalu dipilih', () => {
    const cocok = parseReceipt(BASIC);
    const kurang = parseReceipt(BASIC.replace('TOTAL                   301.455', ''));
    expect(scoreParse(cocok)).toBeGreaterThan(scoreParse(kurang));
  });
});
