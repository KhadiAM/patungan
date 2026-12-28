/*
 * Membaca teks hasil OCR struk menjadi daftar menu dan biaya tambahan.
 * Dipakai untuk struk restoran (service, PB1) maupun minimarket (voucher, PPN termasuk harga).
 *
 * OCR hanya menghasilkan teks mentah. Di sini teks itu dipilah per baris:
 * - baris dengan nominal di ujung kanan dianggap menu, sampai bertemu Subtotal/Total;
 * - baris "5 @ 9,999" tanpa nama adalah jumlah dan harga satuan untuk menu di bawahnya,
 *   yang nominalnya (49,995) jadi harga baris menu itu;
 * - baris Service, Pajak/PB1, Diskon, dan Pembulatan dikenali dari kata kuncinya;
 * - nominal negatif di antara menu ("VC PIATTOS ... (8,200)") adalah voucher untuk menu tertentu;
 * - persen service dan pajak dihitung dari nominalnya, bukan dari tulisan "10%",
 *   karena tulisan persen sering tidak dicetak atau salah terbaca.
 * Hasilnya dicocokkan ke TOTAL yang tercetak supaya salah baca ketahuan.
 *
 * Angka boleh membawa bacaan kedua dari OCR, ditulis "3,500⟦9,900⟧". Kalau bacaan pertama
 * tidak cocok, dipilih gabungan bacaan yang membuat menu = subtotal dan subtotal + service
 * + pajak = TOTAL, dengan perubahan paling sedikit.
 */

// Label service dan pajak yang rusak, hanya dipakai setelah subtotal: "SU 5E(RD)", "P1 10OX(Rp)".
const FUZZY = {
  service: /^s\S?\s+\d{1,2}\s*[%xX8E]/i,
  tax: /^p\S{0,2}\s+\d{1,2}\s*[%xX8EO0]/i,
};

const KEYS = {
  subtotal: /\bsub\s*-?\s*tota[l1]\b|\bharga\s*jual\b/i,
  total: /\b(grand\s*)?tota[l1]\b|\bjumlah\s*(bayar|tagihan)\b/i,
  service: /\bserv[i1l]ce?\b|\bservis\b|\bsvc\b|\bs\.?\s?c\b|\blayanan\b/i,
  tax: /\bpb\s*[1il]\b|\bp[bh]?[1l]\b|\bpbi\b|\bpajak\b|\btax\b|\bppn\b/i,
  // "PPN : DPP= 67,297 PPN= 7,403" hanya keterangan: pajaknya sudah termasuk harga.
  taxIncluded: /\bdpp\b/i,
  discount: /\bdis[ck]\w*|\bdiskon\b|\bpotongan\b|\bpromo\b|\bvoucher\b/i,
  rounding: /\bpembulatan\b|\brounding\b/i,
  // Baris pembayaran di bawah total, bukan bagian dari tagihan.
  payment: /\btunai\b|\bcash\b|\bkembali(an)?\b|\bchange\b|\bdebit\b|\bkredit\b|\bqris\b|\bkartu\b|\bcard\b|\bovo\b|\bgopay\b|\bdana\b|\bshopee\s*pay\b|\bbayar\b|\bhemat\b/i,
  // Kepala struk yang kebetulan berakhir dengan angka (telepon, NPWP, alamat, kode pos).
  header: /\bnpwp\b|\btelp?\b|\bhp\b|\bwa\b|\bmeja\b|\btable\b|\bkasir\b|\bcashier\b|\bwaiter\b|\border\b|\bno\b|\binvoice\b|\btrx\w*|\btgl\b|\btanggal\b|\bdate\b|\bjam\b|\bpax\b|\btamu\b|\bjl\b|\bjalan\b|\bkel\b|\bkec\b|\bkab\b|\bkota\b|\bblok\b|\brt\b|\brw\b|\bcover\b|\bguest\b|\bcheck\b|\b[pf]rint\w*|\bopen\b|\btime\b|\bstruk\b/i,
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
    .replace(/([.,]\d{3}\)?)\s{3,}\S{1,2}$/, '$1') // satu-dua karakter nyasar jauh di kanan nominal: "9,999      3"
    .replace(/(\d|\))\s{2,}[^\d()]{1,14}$/, '$1'); // coretan di tepi kanan, setelah nominal
  if (!line.includes('(')) {
    // "(8,200)" sering terbaca "18,200)": kurung buka dibaca sebagai angka 1.
    line = line.replace(/(^|\s)1(\d{1,3}(?:[.,]\d{3})+)\)\s*$/, '$1($2)');
  }
  // Angka 0 terakhir terbaca kurung tutup: "SC 5%(Rp): 4,89)" -> "4,890".
  line = line.replace(/(^|[^(\d.,])(\d{1,3}[.,]\d{2})\)\s*$/, '$1$20');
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
  // Nominal harus berdiri sendiri: "021-29864814" atau "24/7/24" bukan harga.
  const start = m.index + m[0].lastIndexOf(m[2]);
  const before = line.slice(Math.max(start - 2, 0), start);
  if (/\d$|[/:]$|\d-$/.test(before)) return null;
  // Kurung tutup tanpa kurung buka pada angka tanpa pemisah ("25(1)" terbaca "2501)") bukan harga.
  if (/\)\s*$/.test(m[0]) && !m[1] && !/[.,]/.test(m[2])) return null;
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

/**
 * Angka nyasar di tengah kata kapital pada nama menu: "GAO Z1 DF" -> "GAO ZI DF".
 * Hanya kata pendek (maks. 4 huruf) dengan satu digit 0/1/5/8 yang bukan di depan,
 * supaya ukuran seperti "68G" dan kode seperti "COK100" tidak ikut berubah.
 * Simbol £/€ di awal kata hampir selalu huruf E yang salah baca.
 */
function tidyName(name) {
  return name
    .replace(/(?<=^|\s)[£€](?=\p{L})/gu, 'E') // "£s Teh" -> "Es Teh"
    .replace(/(?<=^|\s)[A-Z]+[0158][A-Z]*(?=\s|$)/g, (t) =>
      t.length <= 4 ? t.replace(/[0158]/, (d) => ({ 0: 'O', 1: 'I', 5: 'S', 8: 'B' })[d]) : t,
    );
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

/** "3,500⟦9,900|9,500⟧" -> teks baris tanpa tanda, plus bacaan kedua untuk nominalnya. */
function withAlts(raw) {
  const marks = [...raw.matchAll(/⟦([^⟧]*)⟧/g)];
  const text = clean(raw.replace(/⟦[^⟧]*⟧/g, ''));
  const last = marks.at(-1);
  const alts = last ? [...new Set(last[1].split('|').map((x) => toNum(x.trim())).filter((v) => v >= MIN_PRICE))] : [];
  return { text, alts };
}

/**
 * Memilih bacaan kedua yang membuat struk konsisten: jumlah menu = subtotal, dan
 * subtotal + service + pajak = TOTAL. Subtotal juga boleh dihitung mundur dari TOTAL.
 * Dipilih yang mengubah paling sedikit angka; setiap perubahan ditulis ke notes.
 */
function pickReadings(items, altsOf, found, notes) {
  if (found.total == null || found.subtotal == null) return;
  const sumOf = (list) => list.reduce((s, it) => s + it.qty * it.price, 0);
  const itemsSum = sumOf(items);
  const fits = (sub, s, t, T) => Math.abs(Math.max(sub - found.discount, 0) + s + t + found.rounding - T) <= 1;
  if (itemsSum === found.subtotal && fits(found.subtotal, found.service, found.tax, found.total)) return;

  // Tanpa bacaan kedua sama sekali (teks PDF, atau teks yang diketik), perbaikan biasa di parseReceipt yang dipakai.
  if (![...altsOf.values()].some((x) => x.alts.length) && !Object.values(found.alts).some((x) => x.length)) return;

  // Pilihan untuk tiap menu: bacaan kedua OCR, dan harga bulat terdekat kalau selisihnya di bawah
  // Rp10 ("9,901" -> 9.900), karena harga menu hampir selalu bulat ratusan.
  const choices = new Map();
  for (const it of items) {
    const line = it.qty * it.price;
    const own = altsOf.get(it);
    if (own && own.line !== line) continue; // sudah kena voucher
    const list = (own?.alts ?? []).map((v) => ({ v, why: 'ocr' }));
    const round = Math.round(line / 100) * 100;
    if (round !== line && Math.abs(round - line) < 10 && !list.some((c) => c.v === round)) list.push({ v: round, why: 'round' });
    if (list.length) choices.set(it, list);
  }
  const swappable = [...choices.keys()].slice(0, 12);
  /** Perubahan menu paling sedikit supaya jumlahnya = target, atau null. */
  const swapsFor = (target) => {
    let reach = new Map([[itemsSum, []]]);
    for (const it of swappable) {
      const next = new Map(reach);
      for (const [sum, picks] of reach)
        for (const c of choices.get(it)) {
          const k = sum - it.qty * it.price + c.v;
          if (!next.has(k) || next.get(k).length > picks.length + 1) next.set(k, [...picks, [it, c]]);
        }
      reach = next;
      if (reach.size > 5000) return null;
    }
    return reach.get(target) ?? null;
  };

  const opts = (v, alts) => [{ v, c: 0 }, ...alts.filter((x) => x !== v).map((x) => ({ v: x, c: 1, read: true }))];
  let best = null;
  for (const T of opts(found.total, found.alts.total))
    for (const sv of opts(found.service, found.alts.service))
      for (const tx of opts(found.tax, found.alts.tax)) {
        const subs = opts(found.subtotal, found.alts.subtotal);
        // Subtotal dari TOTAL, memakai tiap bacaan subtotal sebagai patokan persen.
        for (const ref of [...subs]) {
          const d = fromTotal({ ...found, total: T.v, service: sv.v, tax: tx.v }, Math.max(ref.v - found.discount, 0));
          if (d) subs.push({ v: d.b + found.discount, c: 1, derived: d });
        }
        for (const sub of subs) {
          const s = sub.derived ? sub.derived.s : sv.v;
          const t = sub.derived ? sub.derived.t : tx.v;
          if (!fits(sub.v, s, t, T.v)) continue;
          const swaps = swapsFor(sub.v);
          if (!swaps) continue;
          const cost = T.c + sv.c + tx.c + sub.c + swaps.length + (s !== sv.v) + (t !== tx.v);
          if (!best || cost < best.cost) best = { cost, T, sub, s, t, swaps };
        }
      }
  if (!best) return;

  const { T, sub, s, t, swaps } = best;
  for (const [it, { v, why }] of swaps) {
    const was = it.qty * it.price;
    notes.push(
      why === 'ocr'
        ? `${it.name}: terbaca ${fmt(was)}, dibaca ulang ${fmt(v)}.`
        : `${it.name}: terbaca ${fmt(was)}, dipakai ${fmt(v)} karena hanya itu yang membuat jumlah menu sama dengan subtotal.`,
    );
    if (v % it.qty === 0) it.price = v / it.qty;
    else [it.qty, it.price] = [1, v];
  }
  if (sub.v !== found.subtotal)
    notes.push(
      sub.derived
        ? `Subtotal terbaca ${fmt(found.subtotal)}, dihitung dari TOTAL jadi ${fmt(sub.v)} (service ${sub.derived.ps}%, pajak ${sub.derived.pt}%).`
        : `Subtotal terbaca ${fmt(found.subtotal)}, dibaca ulang ${fmt(sub.v)}.`,
    );
  if (s !== found.service) notes.push(`Service terbaca ${fmt(found.service)}, jadi ${fmt(s)}.`);
  if (t !== found.tax) notes.push(`Pajak terbaca ${fmt(found.tax)}, jadi ${fmt(t)}.`);
  if (T.v !== found.total) notes.push(`TOTAL terbaca ${fmt(found.total)}, dibaca ulang ${fmt(T.v)}.`);
  Object.assign(found, { subtotal: sub.v, service: s, tax: t, total: T.v });
}

/**
 * Nilai mutu hasil baca, untuk memilih percobaan OCR terbaik. Cocok dengan TOTAL tanpa
 * perbaikan paling tinggi (1000); cocok dengan perbaikan sedikit di bawahnya.
 */
export function scoreParse(r) {
  if (r.matches) return 1000 - Math.min(r.fixes ?? r.guesses.length, 9) * 10;
  return r.items.length * 10 + (r.total != null ? 30 : 0) + (r.subtotal ? 10 : 0) - r.warnings.length * 5;
}

/**
 * Subtotal dihitung mundur dari TOTAL kalau service dan pajak terbaca sebagai persen yang bulat.
 * TOTAL biasanya tercetak paling besar dan paling jelas, jadi paling bisa dipercaya.
 * Diterima hanya kalau service dan pajaknya konsisten dengan persen itu (selisih pembulatan 1 rupiah).
 */
function fromTotal(found, base) {
  if (!base || (!found.service && !found.tax)) return null;
  const T = found.total - found.rounding;
  // Subtotal yang salah baca ikut menggeser persennya, jadi toleransinya 2% dari persen itu.
  // Hasil akhirnya tetap harus pas dengan TOTAL.
  const snap = (x) => {
    const half = Math.round(x * 2) / 2;
    return half > 0 && Math.abs(x - half) <= Math.max(0.05, half * 0.02) ? half : null;
  };
  const ps = found.service ? snap((found.service / base) * 100) : 0;
  for (const onService of [true, false]) {
    const pt = found.tax ? snap((found.tax / (base + (onService ? found.service : 0))) * 100) : 0;
    if (ps == null || pt == null) continue;
    const factor = onService ? (1 + ps / 100) * (1 + pt / 100) : 1 + ps / 100 + pt / 100;
    const guess = Math.round(T / factor);
    // Pembulatan restoran membuat beberapa subtotal sama-sama pas. Dipilih yang angkanya
    // paling sedikit berbeda dari yang tercetak, karena OCR biasanya hanya salah di satu-dua digit.
    let best = null;
    for (let b = guess - 2; b <= guess + 2; b++) {
      const s = Math.round((b * ps) / 100);
      const t = T - b - s;
      const want = ((b + (onService ? s : 0)) * pt) / 100;
      if (Math.abs(t - want) > 1 || Math.abs(b - base) > base * 0.1) continue;
      const cost = digitDiff(b, base) + digitDiff(s, found.service) + digitDiff(t, found.tax);
      if (!best || cost < best.cost) best = { b, s, t, ps, pt, cost };
    }
    if (best) return best;
  }
  return null;
}

/** Jumlah digit yang berbeda antara dua angka dengan panjang sama; panjang beda dianggap jauh. */
function digitDiff(a, b) {
  const x = String(a);
  const y = String(b);
  if (x.length !== y.length) return 9;
  return [...x].filter((c, i) => c !== y[i]).length;
}

/** Menu yang kemungkinan salah baca satu angka, kalau tepat satu digit yang berubah bisa menutup selisih. */
function suspects(items, gap) {
  if (!gap) return '';
  const hits = items.filter((it) => {
    const want = it.qty * it.price + gap;
    return want > 0 && digitDiff(it.qty * it.price, want) === 1;
  });
  if (!hits.length || hits.length > 3) return '';
  const list = hits.map((it) => `${it.name} (${fmt(it.qty * it.price)} → ${fmt(it.qty * it.price + gap)}?)`).join(', ');
  return `Selisih ${fmt(Math.abs(gap))}. Kemungkinan satu angka salah baca di: ${list}.`;
}

export function parseReceipt(text) {
  const lines = String(text)
    .split(/\r?\n/)
    .map(withAlts)
    .filter((l) => l.text);

  const items = [];
  const vouchers = [];
  const notes = []; // perbaikan salah baca
  const info = []; // keterangan yang bukan perbaikan (voucher, PPN termasuk harga)
  const found = { subtotal: null, service: 0, tax: 0, discount: 0, rounding: 0, total: null };
  found.alts = { subtotal: [], service: [], tax: [], total: [] };
  const altsOf = new Map(); // menu -> bacaan kedua untuk nominal barisnya
  const addItem = (it, a) => {
    it.name = tidyName(it.name);
    items.push(it);
    if (a?.alts.length) altsOf.set(it, { line: a.value, alts: a.alts });
  };
  let inItems = true;
  let pendingName = ''; // nama menu yang harganya ada di baris berikutnya
  const unknown = []; // baris bernominal setelah daftar menu yang labelnya tidak dikenali
  const leftovers = []; // baris menu yang gagal dibaca tapi berakhir dengan angka kecil
  let unitLine = null; // "5 @ 9,999": menunggu baris menu di bawahnya

  // Baris tanpa nama yang ternyata bukan harga satuan: dipakai sebagai harga menu di atasnya.
  const flush = () => {
    if (unitLine?.name) addItem({ name: splitQty(unitLine.name).name, qty: 1, price: unitLine.value }, unitLine.a);
    unitLine = null;
  };

  for (const { text: line, alts } of lines) {
    if (KEYS.rounding.test(line)) {
      const r = splitAmount(line) ?? splitAmount(line, SMALL);
      if (r) found.rounding += r.negative ? -r.value : r.value;
      continue;
    }
    if (KEYS.taxIncluded.test(line)) {
      info.push('Struk mencantumkan DPP dan PPN: pajaknya sudah termasuk harga, jadi tidak ditambahkan.');
      continue;
    }
    const a = splitAmount(line) ?? (inItems ? smallItem(line) : null);
    if (a) a.alts = alts.filter((v) => v !== a.value);
    if (!a) {
      if (inItems && hasWord(line) && !KEYS.header.test(line)) {
        pendingName = line;
        const small = splitAmount(line, SMALL);
        if (small && hasWord(small.label) && small.value >= MIN_PRICE) leftovers.push(small);
      }
      continue;
    }
    const label = a.label;
    const isItem = inItems && !a.negative && !KEYS.header.test(label) && a.value >= MIN_PRICE && !Object.entries(KEYS).some(([k, re]) => k !== 'header' && re.test(label));
    if (!isItem) flush();

    if (KEYS.subtotal.test(label)) {
      found.subtotal = a.value;
      found.alts.subtotal = a.alts;
      inItems = false;
    } else if (KEYS.service.test(label)) {
      found.service += a.value;
      found.alts.service.push(...a.alts);
      inItems = false;
    } else if (KEYS.tax.test(label)) {
      found.tax += a.value;
      found.alts.tax.push(...a.alts);
      inItems = false;
    } else if (KEYS.discount.test(label)) {
      found.discount += a.value;
    } else if (KEYS.total.test(label)) {
      found.total = a.value; // total pertama; baris setelahnya pembayaran
      found.alts.total = a.alts;
      break;
    } else if (KEYS.payment.test(label)) {
      break;
    } else if (!inItems && FUZZY.service.test(label)) {
      // "SC 5%(Rp)" yang terbaca "SU 5E(RD)": setelah subtotal, huruf S lalu angka persen.
      found.service += a.value;
      found.alts.service.push(...a.alts);
    } else if (!inItems && FUZZY.tax.test(label)) {
      found.tax += a.value;
      found.alts.tax.push(...a.alts);
    } else if (!inItems) {
      unknown.push({ label, value: a.value });
    } else if (a.negative) {
      vouchers.push({ label, value: a.value, after: items.length - 1 });
    } else if (!KEYS.header.test(label) && a.value >= MIN_PRICE) {
      let { qty, name, unit } = splitQty(label);
      if (!hasWord(name) && !unit) {
        // Baris tanpa nama dan tanpa harga satuan: bisa "5 @ 9,999" untuk menu di bawahnya,
        // bisa juga harga untuk nama menu di atasnya. Ditentukan oleh baris berikutnya.
        flush();
        unitLine = { value: a.value, name: pendingName, a };
        pendingName = '';
        continue;
      }
      if (!hasWord(name)) {
        // "2 x 32.000  64.000" di bawah nama menu.
        if (!pendingName) continue;
        name = splitQty(pendingName).name;
      }
      if (unitLine) {
        // Nominal baris menu = jumlah x harga satuan di baris atasnya. Harga satuan boleh
        // meleset 1% karena salah baca ("9,993"), nominal baris menu yang dipakai.
        const n = Math.round(a.value / unitLine.value);
        if (n >= 1 && n <= 99 && Math.abs(n * unitLine.value - a.value) <= a.value * 0.01) {
          unitLine = null;
          const exact = a.value % n === 0;
          addItem({ name, qty: exact ? n : 1, price: exact ? a.value / n : a.value }, a);
          pendingName = '';
          continue;
        }
        flush();
      }
      // Nominal di ujung baris lebih bisa dipercaya daripada harga satuan yang mungkin salah baca.
      if (unit && unit * qty !== a.value) unit = null;
      // "2 Nasi Goreng 64.000" kadang terbaca "32 Nasi Goreng": coretan di depan ikut jadi digit.
      // 32 porsi seharga Rp2.000 tidak wajar, jadi dipakai digit terakhirnya, dan ditampilkan sebagai tebakan.
      if (!unit && qty >= 10 && a.value % qty === 0 && a.value / qty < 5000) {
        const q = qty % 10;
        if (q >= 1 && a.value % q === 0) {
          notes.push(`Jumlah ${qty} pada ${name} tidak wajar (${fmt(a.value / qty)} per porsi), dibaca ${q}.`);
          qty = q;
        }
      }
      const exact = a.value % qty === 0;
      addItem({ name, qty: unit || exact ? qty : 1, price: unit ?? (exact ? a.value / qty : a.value) }, a);
    }
    pendingName = '';
  }

  flush();
  applyVouchers(items, vouchers, info);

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

  pickReadings(items, altsOf, found, notes);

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
    } else {
      const derived = fromTotal(found, base);
      if (derived) {
        const sub = derived.b + found.discount;
        guesses.push(
          `Subtotal terbaca ${fmt(subtotal)}, dihitung ulang dari TOTAL jadi ${fmt(sub)} (service ${derived.ps}%, pajak ${derived.pt}%).`,
        );
        if (derived.s !== found.service) guesses.push(`Service terbaca ${fmt(found.service)}, dibetulkan jadi ${fmt(derived.s)}.`);
        if (derived.t !== found.tax) guesses.push(`Pajak terbaca ${fmt(found.tax)}, dibetulkan jadi ${fmt(derived.t)}.`);
        subtotal = sub;
        base = derived.b;
        found.service = derived.s;
        found.tax = derived.t;
      }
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
  if (subtotalOff) {
    warnings.push(`Jumlah menu yang terbaca ${fmt(itemsSum)}, subtotal di struk ${fmt(subtotal)}.`);
    const hint = suspects(items, subtotal - itemsSum);
    if (hint) warnings.push(hint);
  }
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
    guesses: [...info.filter((x, i) => info.indexOf(x) === i), ...guesses],
    fixes: guesses.length,
  };
}
