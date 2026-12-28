import { describe, expect, it } from 'vitest';
import { computeSplit, rupiah, whatsappText } from './split';

const people = [
  { id: 'a', name: 'Andi' },
  { id: 'b', name: 'Budi' },
  { id: 'c', name: 'Citra' },
];

describe('computeSplit', () => {
  it('membagi menu ke orang yang memakannya', () => {
    const r = computeSplit(people, [
      { name: 'Nasi goreng', price: 30000, qty: 1, eaters: ['a'] },
      { name: 'Pizza', price: 90000, qty: 1, eaters: ['a', 'b', 'c'] },
    ]);
    expect(r.rows.map((x) => x.pay)).toEqual([60000, 30000, 30000]);
    expect(r.total).toBe(120000);
  });

  it('menghitung service lalu pajak dari harga + service', () => {
    const r = computeSplit(people.slice(0, 1), [{ name: 'Kopi', price: 100000, qty: 1, eaters: ['a'] }], {
      servicePct: 5,
      taxPct: 10,
    });
    // 100.000 + 5.000 service + 10% x 105.000 = 115.500
    expect(r.total).toBe(115500);
    expect(r.service).toBe(5000);
    expect(r.tax).toBe(10500);
  });

  it('membagi diskon secara proporsional', () => {
    const r = computeSplit(
      people.slice(0, 2),
      [
        { name: 'A', price: 75000, qty: 1, eaters: ['a'] },
        { name: 'B', price: 25000, qty: 1, eaters: ['b'] },
      ],
      { discount: { type: 'idr', value: 20000 } },
    );
    expect(r.rows.map((x) => x.pay)).toEqual([60000, 20000]);
  });

  it('jumlah semua orang selalu sama dengan total saat dibulatkan per rupiah', () => {
    for (let n = 1; n <= 200; n++) {
      const items = [
        { name: 'X', price: 10001 * n, qty: 1, eaters: ['a', 'b', 'c'] },
        { name: 'Y', price: 3333, qty: n % 4, eaters: ['b'] },
      ];
      const r = computeSplit(people, items, { servicePct: 5, taxPct: 11, discount: { type: 'pct', value: 7 } });
      expect(r.paid).toBe(r.total);
      expect(r.surplus).toBe(0);
    }
  });

  it('membulatkan ke atas ke Rp1.000 dan mencatat kelebihannya', () => {
    const r = computeSplit(people, [{ name: 'Bakso', price: 50000, qty: 1, eaters: [] }], { rounding: 1000 });
    expect(r.rows.every((x) => x.pay % 1000 === 0)).toBe(true);
    expect(r.rows[0].pay).toBe(17000);
    expect(r.surplus).toBe(3 * 17000 - 50000);
    expect(r.unassigned).toEqual(['Bakso']);
  });

  it('membagi ongkir rata', () => {
    const r = computeSplit(people, [{ name: 'Teh', price: 0, qty: 1, eaters: ['a'] }], { shipping: 15000 });
    expect(r.rows.map((x) => x.pay)).toEqual([5000, 5000, 5000]);
  });

  it('diskon tidak bisa melebihi subtotal', () => {
    const r = computeSplit(people.slice(0, 1), [{ name: 'Teh', price: 5000, qty: 1, eaters: ['a'] }], {
      discount: { type: 'idr', value: 999999 },
    });
    expect(r.total).toBe(0);
  });

  it('butuh minimal satu orang', () => {
    expect(computeSplit([], []).error).toBeTruthy();
  });
});

describe('teks', () => {
  it('memformat rupiah', () => {
    expect(rupiah(1250000).replace(/\s/g, ' ')).toMatch(/Rp\s?1\.250\.000/);
  });

  it('membuat ringkasan untuk WhatsApp', () => {
    const opts = { servicePct: 5, taxPct: 10 };
    const r = computeSplit(people.slice(0, 1), [{ name: 'Kopi', price: 100000, qty: 1, eaters: ['a'] }], opts);
    const text = whatsappText('Makan siang', r, opts);
    expect(text).toContain('*Patungan: Makan siang*');
    expect(text).toContain('- Andi:');
    expect(text).toContain('service 5%, pajak 10%');
  });
});

describe('dasar pajak', () => {
  it('bisa menghitung pajak dari harga saja, tanpa service', () => {
    const r = computeSplit(people.slice(0, 1), [{ name: 'Kopi', price: 100000, qty: 1, eaters: ['a'] }], {
      servicePct: 5,
      taxPct: 10,
      taxBase: 'subtotal',
    });
    // 100.000 + 5.000 service + 10% x 100.000 = 115.000
    expect(r.tax).toBe(10000);
    expect(r.total).toBe(115000);
  });
});

describe('porsi per orang', () => {
  const nasi = { name: 'Nasi goreng', price: 20000, qty: 5, eaters: ['a', 'b'] };

  it('tanpa porsi ditandai, dibagi rata ke yang ikut makan', () => {
    const r = computeSplit(people, [nasi]);
    expect(r.rows.map((x) => x.pay)).toEqual([50000, 50000, 0]);
  });

  it('dibagi menurut porsi: Andi 2, Budi 3', () => {
    const r = computeSplit(people, [{ ...nasi, counts: { a: 2, b: 3 } }]);
    expect(r.rows.map((x) => x.pay)).toEqual([40000, 60000, 0]);
    expect(r.rows[0].lines).toEqual([{ name: 'Nasi goreng', portions: 2, sharedBy: 2, amount: 40000 }]);
    expect(r.portions).toEqual([]);
  });

  it('porsi yang belum lengkap ditandai tetap dibagi menurut perbandingan dan dilaporkan', () => {
    const r = computeSplit(people, [{ ...nasi, counts: { a: 1, b: 3 } }]);
    // 4 dari 5 porsi ditandai: Andi 1/4, Budi 3/4 dari 100.000
    expect(r.rows.map((x) => x.pay)).toEqual([25000, 75000, 0]);
    expect(r.total).toBe(100000);
    expect(r.portions).toEqual([{ name: 'Nasi goreng', marked: 4, qty: 5 }]);
  });
});

describe('TOTAL struk', () => {
  const people = [
    { id: 'a', name: 'A' },
    { id: 'b', name: 'B' },
  ];
  const items = [{ name: 'Menu', price: '97793', qty: '1', eaters: [] }];
  const opts = { servicePct: 5, taxPct: 10, taxBase: 'service' };

  it('memakai TOTAL struk kalau hitungan dari persen hanya selisih pembulatan', () => {
    // 97.793 + 5% + 10% = 112.950,92, sedangkan struk mencetak 112.952 (service dan pajak dibulatkan ke atas).
    expect(computeSplit(people, items, opts).total).toBe(112951);
    const r = computeSplit(people, items, { ...opts, receiptTotal: 112952 });
    expect(r.total).toBe(112952);
    expect(r.rows.reduce((s, x) => s + x.pay, 0)).toBe(112952);
  });

  it('kembali menghitung sendiri kalau menunya sudah diubah', () => {
    const r = computeSplit(people, [{ ...items[0], price: '90000' }], { ...opts, receiptTotal: 112952 });
    expect(r.total).toBe(103950);
  });

  it('bisa juga sedikit di bawah hitungan', () => {
    const r = computeSplit(people, items, { ...opts, receiptTotal: 112950 });
    expect(r.rows.reduce((s, x) => s + x.pay, 0)).toBe(112950);
  });
});
