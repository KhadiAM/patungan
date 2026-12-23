/*
 * Membaca teks hasil OCR struk menjadi daftar menu dan biaya tambahan.
 * Dipakai untuk struk restoran (service, PB1) maupun minimarket (voucher, PPN termasuk harga).
 *
 * OCR hanya menghasilkan teks mentah. Di sini teks itu dipilah per baris:
 * - baris dengan nominal di ujung kanan dianggap menu, sampai bertemu Subtotal/Total;
 * - baris Service, Pajak/PB1, Diskon, dan Pembulatan dikenali dari kata kuncinya;
 * - nominal negatif di antara menu ("VC PIATTOS ... (8,200)") adalah voucher untuk menu tertentu;
 * - persen service dan pajak dihitung dari nominalnya, bukan dari tulisan "10%",
 *   karena tulisan persen sering tidak dicetak atau salah terbaca.
 * Hasilnya dicocokkan ke TOTAL yang tercetak supaya salah baca ketahuan.
 */

const KEYS = {
  subtotal: /\bsub\s*-?\s*tota[l1]\b|\bharga\s*jual\b/i,
  total: /\b(grand\s*)?tota[l1]\b|\bjumlah\s*(bayar|tagihan)\b/i,
  service: /\bserv[i1l]ce?\b|\bservis\b|\bsvc\b|\bs\.?\s?c\b|\blayanan\b/i,
  tax: /\bpb\s*[1il]\b|\bpbi\b|\bpajak\b|\btax\b|\bppn\b/i,
  // "PPN : DPP= 67,297 PPN= 7,403" hanya keterangan: pajaknya sudah termasuk harga.
  taxIncluded: /\bdpp\b/i,
  discount: /\bdis[ck]\w*|\bdiskon\b|\bpotongan\b|\bpromo\b|\bvoucher\b/i,
  rounding: /\bpembulatan\b|\brounding\b/i,
  // Baris pembayaran di bawah total, bukan bagian dari tagihan.
  payment: /\btunai\b|\bcash\b|\bkembali(an)?\b|\bchange\b|\bdebit\b|\bkredit\b|\bqris\b|\bkartu\b|\bcard\b|\bovo\b|\bgopay\b|\bdana\b|\bshopee\s*pay\b|\bbayar\b|\bhemat\b/i,
  // Kepala struk yang kebetulan berakhir dengan angka (telepon, NPWP, alamat, kode pos).
  header: /\bnpwp\b|\btelp?\b|\bhp\b|\bwa\b|\bmeja\b|\btable\b|\bkasir\b|\bcashier\b|\bwaiter\b|\border\b|\bno\b|\binvoice\b|\btrx\w*|\btgl\b|\btanggal\b|\bdate\b|\bjam\b|\bpax\b|\btamu\b|\bjl\b|\bjalan\b|\bkel\b|\bkec\b|\bkab\b|\bkota\b|\bblok\b|\brt\b|\brw\b/i,
};

// Nominal di ujung kanan baris: 64.000 / 64,000 / 64000 / Rp 64.000 / 64.000,00 / -5.000 / (5.000)
const AMOUNT = /(-|\()?\s*(?:rp\.?\s*)?(\d{1,3}(?:[.,]\s?\d{3})+|\d{4,7})(?:[.,]00)?\s*\)?\s*$/i;
const SMALL = /(-)?\s*(?:rp\.?\s*)?(\d{1,4})\s*$/i; // pembulatan atau kantong plastik bisa ratusan rupiah
const MIN_PRICE = 100;

/** Merapikan sisa-sisa OCR di satu baris sebelum dibaca. */
function clean(raw) {
  let line = raw
    // Angka yang hurufnya salah baca: "1120C" -> "11200", "COK10O0" dibiarkan (ada huruf lain).
    .replace(/(?<=^|\s)\d[\dOoCIl]*[OoCIl][\dOoCIl]*(?=\s|$)/g, (t) => t.replace(/[OoC]/g, '0').replace(/[Il]/g, '1'))
    .replace(/(^|\s)\|(?=\s)/g, '$1 1') // "|" yang berdiri sendiri biasanya angka 1
    .replace(/\s[—–]+(?=\s)/g, ' ') // garis pemisah kolom
    .replace(/^[^\p{L}\d(]+/u, '') // coretan di tepi kiri
    .replace(/^[a-z]\s+(?=\p{Lu})/u, '') // satu huruf kecil nyasar sebelum nama: "i Ayam Bakar"
    .replace(/(\d|\))\s{2,}[^\d()]{1,14}$/, '$1'); // coretan di tepi kanan, setelah nominal
  // "(8,200)" sering terbaca "18,200)": kurung buka dibaca sebagai angka 1.
  if (!line.includes('(')) line = line.replace(/(^|\s)1(\d{1,3}(?:[.,]\d{3})+)\)\s*$/, '$1($2)');
  return line.replace(/\s+/g, ' ').trim();
}

/** Memperbaiki salah baca OCR yang umum di dalam angka: O->0, l/I->1, S->5, B->8. */
function fixDigits(line) {
  return line.replace(/[\dOoIlSB.,]{4,}\s*\)?\s*$/, (tail) =>
    /\d/.test(tail) ? tail.replace(/[Oo]/g, '0').replace(/[Il]/g, '1').replace(/S/g, '5').replace(/B/g, '8') : tail,
  );
}

function splitAmount(raw, re = AMOUNT) {
  const line = fixDigits(raw);
  const m = line.match(re);
  if (!m) return null;
  const value = Number(m[2].replace(/[.,\s]/g, ''));
  if (!value) return null;
  return { label: line.slice(0, m.index).trim(), value, negative: Boolean(m[1]) };
}

const toNum = (s) => Number(String(s).replace(/[.,]/g, ''));

/**
 * Jumlah porsi dan harga satuan dari label:
 * "2 Nasi", "2x Nasi", "Nasi x2", "Nasi 2 @32.000", "2 x 32.000",
 * dan kolom minimarket "PIATTOS SAPI PNG 68G 2 11200".
 */
function splitQty(label) {
  let qty = 1;
  let unit = null;
  let name = label;
  const at = name.match(/\s*@\s*(?:rp\.?\s*)?([\d.,]+)\s*$/i);
  if (at) {
    unit = toNum(at[1]) || null;
    name = name.slice(0, at.index).trim();
  }
  const timesUnit = name.match(/^(\d{1,2})\s*[xX×]\s*(?:rp\.?\s*)?([\d.,]{4,})$/i); // "2 x 32.000"
  const columns = !unit && name.match(/^(.*[a-z].*?)\s+(\d{1,3})\s+(\d{1,3}(?:[.,]\d{3})+|\d{3,7})$/i); // nama qty satuan
  let m;
  if (timesUnit) {
    qty = timesUnit[1];
    unit = toNum(timesUnit[2]);
    name = '';
  } else if (columns) {
    [, name, qty] = columns;
    unit = toNum(columns[3]);
  } else if ((m = name.match(/^(\d{1,2})\s*[xX×]?\s+(.+)$/))) [, qty, name] = m;
  else if ((m = name.match(/^(.+?)\s+[xX×]\s?(\d{1,2})$/)) || (m = name.match(/^(.+?)\s+(\d{1,2})\s?[xX×]?$/))) [, name, qty] = m;
  name = name.replace(/[.\-_:=*]+$/, '').trim();
  return { qty: Math.max(Number(qty), 1), name, unit };
}

/** Baris minimarket dengan total di bawah Rp1.000, misalnya "KTG PLSTK 1 200 200". */
function smallItem(line) {
  const a = splitAmount(line, SMALL);
  if (!a || a.negative) return null;
  const { qty, unit } = splitQty(a.label);
  return unit && unit * qty === a.value ? a : null;
}

const hasWord = (s) => /[a-z]{2,}/i.test(s);
const words = (s) =>
  s
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter((w) => w.length >= 4 && /[A-Z]/.test(w) && !['VOUCHER', 'DISKON', 'PROMO'].includes(w));
// Kata yang mirip: sama persis, atau berawalan sama minimal 5 huruf (INDOMIE ~ INDOMI).
const alike = (a, b) => a === b || (a.length >= 5 && b.length >= 5 && a.slice(0, 5) === b.slice(0, 5));

/** Voucher dipotong dari menu yang namanya paling mirip; kalau tidak ada, dari menu tepat di atasnya. */
function applyVouchers(items, vouchers, notes) {
  for (const v of vouchers) {
    const vw = words(v.label);
    let best = null;
    let bestScore = 0;
    for (const it of items) {
      const iw = words(it.name);
      const score = vw.filter((w) => iw.some((x) => alike(w, x))).length;
      if (score > bestScore) [best, bestScore] = [it, score];
    }
    const target = best ?? items[v.after];
    if (!target) continue;
    target.voucher = (target.voucher ?? 0) + v.value;
    notes.push(`Voucher ${fmt(v.value)} (${v.label.replace(/[\s:]+$/, '')}) dipotong dari ${target.name}.`);
  }
  for (const it of items) {
    if (!it.voucher) continue;
    const line = Math.max(it.qty * it.price - it.voucher, 0);
    if (line % it.qty === 0) it.price = line / it.qty;
    else [it.name, it.qty, it.price] = [`${it.name} (${it.qty}x)`, 1, line];
    delete it.voucher;
  }
}

const round2 = (x) => Math.round(x * 100) / 100;
// Persen yang lazim (5, 10, 11, 7.5) dirapikan kalau hasil baginya nyaris tepat.
const tidyPct = (x) => {
  const half = Math.round(x * 2) / 2;
  return Math.abs(x - half) < 0.05 ? half : round2(x);
};
const roundness = (x) => Math.abs(x - Math.round(x * 2) / 2);
const fmt = (n) => n.toLocaleString('id-ID');

/** Nilai mutu hasil baca, untuk memilih percobaan OCR terbaik. Cocok dengan TOTAL selalu menang. */
export function scoreParse(r) {
  if (r.matches) return 1000;
  return r.items.length * 10 + (r.total != null ? 30 : 0) + (r.subtotal ? 10 : 0) - r.warnings.length * 5;
}

export function parseReceipt(text) {
  const lines = String(text)
    .split(/\r?\n/)
    .map(clean)
    .filter(Boolean);

  const items = [];
  const vouchers = [];
  const notes = [];
  const found = { subtotal: null, service: 0, tax: 0, discount: 0, rounding: 0, total: null };
  let inItems = true;
  let pendingName = ''; // nama menu yang harganya ada di baris berikutnya
  const unknown = []; // baris bernominal setelah daftar menu yang labelnya tidak dikenali
  const leftovers = []; // baris menu yang gagal dibaca tapi berakhir dengan angka kecil

  for (const line of lines) {
    if (KEYS.rounding.test(line)) {
      const r = splitAmount(line) ?? splitAmount(line, SMALL);
      if (r) found.rounding += r.negative ? -r.value : r.value;
      continue;
    }
    if (KEYS.taxIncluded.test(line)) {
      notes.push('Struk mencantumkan DPP dan PPN: pajaknya sudah termasuk harga, jadi tidak ditambahkan.');
      continue;
    }
    const a = splitAmount(line) ?? (inItems ? smallItem(line) : null);
    if (!a) {
      if (inItems && hasWord(line) && !KEYS.header.test(line)) {
        pendingName = line;
        const small = splitAmount(line, SMALL);
        if (small && hasWord(small.label) && small.value >= MIN_PRICE) leftovers.push(small);
      }
      continue;
    }
    const label = a.label;

    if (KEYS.subtotal.test(label)) {
      found.subtotal = a.value;
      inItems = false;
    } else if (KEYS.service.test(label)) {
      found.service += a.value;
      inItems = false;
    } else if (KEYS.tax.test(label)) {
      found.tax += a.value;
      inItems = false;
    } else if (KEYS.discount.test(label)) {
      found.discount += a.value;
    } else if (KEYS.total.test(label)) {
      found.total = a.value; // total pertama; baris setelahnya pembayaran
      break;
    } else if (KEYS.payment.test(label)) {
      break;
    } else if (!inItems) {
      unknown.push({ label, value: a.value });
    } else if (a.negative) {
      vouchers.push({ label, value: a.value, after: items.length - 1 });
    } else if (!KEYS.header.test(label) && a.value >= MIN_PRICE) {
      let { qty, name, unit } = splitQty(label);
      if (!hasWord(name)) {
        // "2 x 32.000  64.000" di bawah nama menu.
        if (!pendingName) continue;
        name = splitQty(pendingName).name;
      }
      // Nominal di ujung baris lebih bisa dipercaya daripada harga satuan yang mungkin salah baca.
      if (unit && unit * qty !== a.value) unit = null;
      const exact = a.value % qty === 0;
      items.push({ name, qty: unit || exact ? qty : 1, price: unit ?? (exact ? a.value / qty : a.value) });
    }
    pendingName = '';
  }

  applyVouchers(items, vouchers, notes);

  // Baris menu yang rusak tapi nominalnya pas menutup selisih ke subtotal, misalnya
  // "IDM KTG PLSTK 1W. SDGs Lanus EU Ga.  200" (kantong plastik Rp200).
  if (found.subtotal != null) {
    const gap = found.subtotal - items.reduce((s, it) => s + it.qty * it.price, 0);
    const hit = gap > 0 && leftovers.find((l) => l.value === gap);
    if (hit) {
      const name = splitQty(hit.label).name;
      items.push({ name, qty: 1, price: hit.value });
      notes.push(`Baris "${hit.label}" kurang jelas, tapi nominalnya ${fmt(hit.value)} pas menutup selisih ke subtotal, jadi dimasukkan sebagai menu.`);
    }
  }

  // Struk tanpa service/pajak (misalnya minimarket) bisa dicocokkan ke subtotalnya
  // ("HARGA JUAL") kalau baris TOTAL tidak terbaca.
  if (found.total == null && found.subtotal != null && !found.service && !found.tax && !found.discount && !found.rounding) {
    found.total = found.subtotal;
    notes.push('Baris TOTAL tidak terbaca, jadi dicocokkan ke subtotal (Harga Jual).');
  }

  const itemsSum = items.reduce((s, it) => s + it.qty * it.price, 0);
  let subtotal = found.subtotal ?? itemsSum;
  let base = Math.max(subtotal - found.discount, 0);

  // Kalau hasil baca belum cocok dengan TOTAL, coba perbaikan untuk salah baca OCR:
  // - subtotal rusak ("261.000" jadi "261.008"): pakai jumlah baris menu;
  // - label rusak ("PB1 10%" jadi "PSI 108"): baris tak dikenal dipakai sebagai pajak/service;
  // - digit rusak ("13.050" jadi "13.059"): nominal dirapikan ke persen yang bulat, karena
  //   restoran menghitung service dan pajak dari persen yang pasti.
  // Perbaikan hanya diterima kalau hasilnya persis cocok dengan TOTAL, dan selalu ditampilkan.
  const guesses = notes;
  const fits = (b, svc, tax) => Math.abs(b + svc + tax + found.rounding - found.total) <= 1;
  const snapTo = (amount, of) => {
    if (!amount || !of) return amount;
    const v = Math.round((of * tidyPct((amount / of) * 100)) / 100);
    return Math.abs(v - amount) <= amount * 0.01 ? v : amount;
  };
  const options = (amount, label, of) =>
    amount
      ? [{ v: amount }, { v: snapTo(amount, of[0]), fixed: label }, { v: snapTo(amount, of[1]), fixed: label }]
      : [{ v: 0 }, ...unknown.map((u) => ({ v: u.value, line: u.label, as: label }))];

  const bases = [subtotal, ...(itemsSum && itemsSum !== subtotal ? [itemsSum] : [])];
  // Semua kombinasi perbaikan, urut dari yang paling sedikit mengubah hasil baca.
  function* candidates() {
    for (const sub of bases) {
      const b = Math.max(sub - found.discount, 0);
      for (const s of options(found.service, 'service', [b, b]))
        for (const t of options(found.tax, 'pajak', [b + s.v, b])) if (!(s.line && s.line === t.line)) yield { sub, b, s, t };
    }
  }

  if (found.total != null && base && !fits(base, found.service, found.tax)) {
    const hit = [...candidates()].find(({ b, s, t }) => fits(b, s.v, t.v));
    if (hit) {
      const { sub, b, s, t } = hit;
      if (sub !== subtotal) guesses.push(`Subtotal terbaca ${fmt(subtotal)}, dipakai jumlah menu ${fmt(sub)} supaya cocok dengan TOTAL.`);
      for (const [o, was] of [
        [s, found.service],
        [t, found.tax],
      ]) {
        if (o.line) guesses.push(`Baris "${o.line}" tidak dikenali dan dianggap ${o.as}, karena nominalnya pas menutup selisih ke TOTAL.`);
        else if (o.fixed && o.v !== was) guesses.push(`${o.fixed === 'pajak' ? 'Pajak' : 'Service'} terbaca ${fmt(was)}, dibetulkan jadi ${fmt(o.v)} supaya cocok dengan TOTAL.`);
      }
      subtotal = sub;
      base = b;
      found.service = s.v;
      found.tax = t.v;
    }
  }

  const servicePct = base && found.service ? tidyPct((found.service / base) * 100) : 0;
  let taxPct = 0;
  let taxBase = 'service';
  if (base && found.tax) {
    const withService = (found.tax / (base + found.service)) * 100;
    const priceOnly = (found.tax / base) * 100;
    if (found.service && roundness(priceOnly) + 0.01 < roundness(withService)) {
      taxBase = 'subtotal';
      taxPct = tidyPct(priceOnly);
    } else taxPct = tidyPct(withService);
  }

  const computed = base + found.service + found.tax + found.rounding;
  const warnings = [];
  const subtotalOff = found.subtotal != null && items.length > 0 && Math.abs(itemsSum - subtotal) > 1;
  if (!items.length) warnings.push('Tidak ada baris menu yang terbaca.');
  if (subtotalOff) warnings.push(`Jumlah menu yang terbaca ${fmt(itemsSum)}, subtotal di struk ${fmt(subtotal)}.`);
  if (found.total == null) warnings.push('TOTAL di struk tidak terbaca, jadi hasilnya tidak bisa dicocokkan.');
  else if (Math.abs(computed - found.total) > 1) warnings.push(`Hitungan ${fmt(computed)}, TOTAL di struk ${fmt(found.total)}.`);

  return {
    items,
    subtotal,
    discount: found.discount,
    service: found.service,
    tax: found.tax,
    rounding: found.rounding,
    total: found.total,
    servicePct,
    taxPct,
    taxBase,
    matches: items.length > 0 && warnings.length === 0,
    warnings,
    guesses,
  };
}
