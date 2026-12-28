/*
 * Menghitung patungan.
 *
 * Urutan perhitungan, mengikuti struk restoran di Indonesia:
 * 1. Harga tiap menu dibagi ke orang yang ikut memakannya: rata, atau menurut porsi
 *    kalau ditandai (misalnya 5 nasi goreng: Andi 2 porsi, Budi 3 porsi).
 * 2. Diskon dibagi proporsional terhadap porsi masing-masing.
 * 3. Service dihitung dari harga setelah diskon.
 * 4. Pajak (PB1) dihitung dari harga setelah diskon + service. Sebagian tempat
 *    menghitungnya dari harga saja; itu dipilih lewat opts.taxBase = 'subtotal'.
 * 5. Ongkir atau biaya tetap lain dibagi rata ke semua orang.
 * 6. Pembulatan: ke rupiah terdekat dengan total yang tetap sama dengan struk,
 *    atau dibulatkan ke atas ke Rp100/500/1.000 dengan sisa ditampilkan.
 *    Restoran membulatkan service dan pajak per baris (4.889,65 dicetak 4.890), jadi
 *    hitungan dari persen bisa selisih 1-2 rupiah dari TOTAL di struk. Kalau
 *    opts.receiptTotal diisi dan selisihnya sekecil itu, TOTAL struk yang dipakai.
 */

export function computeSplit(people, items, opts = {}) {
  const { servicePct = 0, taxPct = 0, taxBase = 'service', discount = { type: 'idr', value: 0 }, shipping = 0, rounding = 1 } = opts;
  if (!people.length) return { error: 'Tambahkan minimal satu orang.' };

  const ids = people.map((p) => p.id);
  const base = Object.fromEntries(ids.map((id) => [id, 0]));
  const lines = Object.fromEntries(ids.map((id) => [id, []])); // rincian menu tiap orang
  const unassigned = [];
  const portions = []; // menu yang jumlah porsi ditandainya tidak sama dengan jumlah pesanan

  for (const it of items) {
    const line = Math.max(0, Number(it.price) || 0) * Math.max(0, Number(it.qty) || 0);
    if (!line) continue;
    let eaters = (it.eaters ?? []).filter((id) => ids.includes(id));
    if (!eaters.length) {
      // Menu tanpa pemakan dianggap dimakan bersama.
      unassigned.push(it.name || 'Tanpa nama');
      eaters = ids;
    }
    // Bobot tiap orang = porsi yang ditandai (bawaan 1). Dibagi menurut perbandingan,
    // jadi totalnya tetap sama dengan harga baris walau porsinya belum lengkap ditandai.
    let weights = eaters.map((id) => Math.max(0, Number(it.counts?.[id] ?? 1) || 0));
    if (weights.every((w) => w === 0)) weights = eaters.map(() => 1);
    const sum = weights.reduce((s, w) => s + w, 0);
    const qty = Math.max(0, Number(it.qty) || 0);
    if (qty > 1 && sum !== qty && (it.eaters ?? []).length) portions.push({ name: it.name || 'Tanpa nama', marked: sum, qty });
    for (const [k, id] of eaters.entries()) {
      const part = (line * weights[k]) / sum;
      base[id] += part;
      lines[id].push({ name: it.name || 'Tanpa nama', portions: it.counts?.[id] ?? null, sharedBy: eaters.length, amount: part });
    }
  }

  const subtotal = ids.reduce((s, id) => s + base[id], 0);
  const rawDiscount =
    discount.type === 'pct' ? (subtotal * (Number(discount.value) || 0)) / 100 : Number(discount.value) || 0;
  const discountTotal = Math.min(Math.max(rawDiscount, 0), subtotal);
  const shipEach = (Math.max(0, Number(shipping) || 0)) / ids.length;

  const rows = people.map((p) => {
    const share = subtotal ? base[p.id] / subtotal : 0;
    const disc = discountTotal * share;
    const afterDisc = base[p.id] - disc;
    const service = (afterDisc * (Number(servicePct) || 0)) / 100;
    const tax = ((afterDisc + (taxBase === 'subtotal' ? 0 : service)) * (Number(taxPct) || 0)) / 100;
    const exact = afterDisc + service + tax + shipEach;
    return { id: p.id, name: p.name, base: base[p.id], lines: lines[p.id], discount: disc, service, tax, shipping: shipEach, exact };
  });

  const exactTotal = rows.reduce((s, r) => s + r.exact, 0);
  const printed = Number(opts.receiptTotal) || 0;
  const total = printed && Math.abs(printed - exactTotal) <= 2 ? printed : Math.round(exactTotal);
  const unit = [1, 100, 500, 1000].includes(Number(rounding)) ? Number(rounding) : 1;

  if (unit === 1) {
    // Metode sisa terbesar: bulatkan ke bawah, lalu bagikan sisa rupiah ke pecahan terbesar,
    // supaya jumlah semua orang sama persis dengan total struk.
    // Kalau TOTAL struk sedikit di bawah hitungan, rupiahnya dikurangi dari pecahan terkecil.
    const floors = rows.map((r) => Math.floor(r.exact));
    let left = total - floors.reduce((s, v) => s + v, 0);
    const order = rows
      .map((r, i) => ({ i, frac: r.exact - Math.floor(r.exact) }))
      .sort((a, b) => b.frac - a.frac || a.i - b.i);
    for (let k = 0; left > 0; k = (k + 1) % order.length, left--) floors[order[k].i] += 1;
    for (let k = order.length - 1; left < 0; k = (k - 1 + order.length) % order.length, left++) floors[order[k].i] -= 1;
    rows.forEach((r, i) => (r.pay = floors[i]));
  } else {
    rows.forEach((r) => (r.pay = Math.ceil(r.exact / unit - 1e-9) * unit));
  }

  const paid = rows.reduce((s, r) => s + r.pay, 0);
  return {
    rows,
    subtotal: Math.round(subtotal),
    discount: Math.round(discountTotal),
    service: Math.round(rows.reduce((s, r) => s + r.service, 0)),
    tax: Math.round(rows.reduce((s, r) => s + r.tax, 0)),
    shipping: Math.round(Math.max(0, Number(shipping) || 0)),
    total,
    paid,
    surplus: paid - total,
    unassigned,
    portions,
  };
}

export const rupiah = (n) =>
  new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(Math.round(n));

export function whatsappText(title, result, opts) {
  const lines = [`*Patungan${title ? `: ${title}` : ''}*`, `Total struk: ${rupiah(result.total)}`, ''];
  for (const r of result.rows) lines.push(`- ${r.name || 'Tanpa nama'}: ${rupiah(r.pay)}`);
  const notes = [];
  if (result.discount) notes.push(`diskon ${rupiah(result.discount)}`);
  if (Number(opts.servicePct)) notes.push(`service ${opts.servicePct}%`);
  if (Number(opts.taxPct)) notes.push(`pajak ${opts.taxPct}%`);
  if (result.shipping) notes.push(`ongkir ${rupiah(result.shipping)}`);
  if (notes.length) lines.push('', `Sudah termasuk ${notes.join(', ')}.`);
  if (result.surplus > 0) lines.push(`Dibulatkan, lebih ${rupiah(result.surplus)} dari total struk.`);
  return lines.join('\n');
}
