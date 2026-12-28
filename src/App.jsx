import { useEffect, useRef, useState } from 'react';
import { computeSplit, whatsappText } from './lib/split';
import { SAMPLE, decode, encode } from './lib/share';
import { parseReceipt, scoreParse } from './lib/receipt';

const REPO = 'https://github.com/KhadiAM/patungan';
const AUTHOR = 'https://khadiam.netlify.app';

let nextId = 1;
const newId = () => `x${nextId++}`;

// Bentuk penyimpanan (indeks orang) <-> bentuk kerja (id orang).
function fromStored(s) {
  const people = s.people.map((name) => ({ id: newId(), name }));
  const items = s.items.map((it) => ({
    id: newId(),
    name: it.name,
    price: String(it.price || ''),
    qty: String(it.qty || ''),
    eaters: it.eaters.map((i) => people[i]?.id).filter(Boolean),
    counts: Object.fromEntries((it.counts ?? []).map((n, k) => [people[it.eaters[k]]?.id, n]).filter(([id, n]) => id && n > 0)),
  }));
  return { title: s.title, people, items, opts: s.opts };
}

function toStored(st) {
  const index = Object.fromEntries(st.people.map((p, i) => [p.id, i]));
  return {
    title: st.title,
    people: st.people.map((p) => p.name),
    items: st.items.map((it) => ({
      name: it.name,
      price: Number(it.price) || 0,
      qty: Number(it.qty) || 0,
      eaters: it.eaters.map((id) => index[id]).filter((i) => i !== undefined),
      ...(Object.keys(it.counts ?? {}).length
        ? { counts: it.eaters.filter((id) => index[id] !== undefined).map((id) => it.counts[id] ?? 1) }
        : {}),
    })),
    opts: st.opts,
  };
}

const digits = (v) => v.replace(/[^\d]/g, '');
const thousands = (v) => (v === '' ? '' : Number(v).toLocaleString('id-ID'));
const num = (n) => Math.round(n).toLocaleString('id-ID');

// Warna kertas rangkap nota: putih, merah muda, kuning, biru, hijau.
const SHEETS = ['#ffffff', '#f8d5dc', '#fbf0a6', '#cfe2f6', '#d3efc6'];
const sheetOf = (i) => SHEETS[i % SHEETS.length];

function useCopied() {
  const [key, setKey] = useState(null);
  const copy = async (k, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setKey(k);
      setTimeout(() => setKey((c) => (c === k ? null : c)), 1600);
    } catch {
      /* clipboard diblokir */
    }
  };
  return [key, copy];
}

// Kolom "Jumlah" hanya muat di layar lebar; dirender sesuai lebar agar colSpan tetap pas.
function useWide(query = '(min-width: 640px)') {
  const [wide, setWide] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return wide;
}

/* ---------- Lembar rangkap tiap orang ---------- */

function Row({ label, value }) {
  return (
    <div className="flex justify-between gap-3 text-sm">
      <span className="text-soft">{label}</span>
      <span className="pen">{value}</span>
    </div>
  );
}

function CopySheet({ row, index, title }) {
  return (
    <li className="copy px-4 pb-4" style={{ background: sheetOf(index) }}>
      <p className="flex items-baseline justify-between text-xs font-semibold uppercase tracking-wider text-print">
        <span>Lembar {index + 1}</span>
        <span className="truncate pl-3 normal-case tracking-normal">{title}</span>
      </p>
      <p className="mt-1 text-xl font-bold">{row.name || 'Tanpa nama'}</p>
      {row.lines.length > 0 && (
        <ul className="mt-2 space-y-0.5 border-t border-dashed border-black/20 pt-2 text-xs text-soft">
          {row.lines.map((l, k) => (
            <li key={k} className="flex justify-between gap-3">
              <span className="min-w-0 truncate">
                {l.name}
                {l.portions ? ` ×${l.portions}` : l.sharedBy > 1 ? ` (bagi ${l.sharedBy})` : ''}
              </span>
              <span className="pen shrink-0">{num(l.amount)}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-2 space-y-0.5 border-t border-dashed border-black/20 pt-2">
        <Row label="Pesanan" value={num(row.base)} />
        {Math.round(row.discount) > 0 && <Row label="Diskon" value={`-${num(row.discount)}`} />}
        {Math.round(row.service) > 0 && <Row label="Service" value={num(row.service)} />}
        {Math.round(row.tax) > 0 && <Row label="Pajak" value={num(row.tax)} />}
        {Math.round(row.shipping) > 0 && <Row label="Ongkir" value={num(row.shipping)} />}
      </div>
      <p className="mt-2 flex items-baseline justify-between border-t border-black/30 pt-2">
        <span className="font-semibold">Bayar</span>
        <span className="pen text-xl font-bold">Rp {num(row.pay)}</span>
      </p>
    </li>
  );
}

/* ---------- Isi dari foto atau PDF struk ---------- */

function ScanReceipt({ onApply, onUndo }) {
  const [state, setState] = useState(null); // null | {busy} | {parsed, text, applied} | {error}
  const fileRef = useRef(null);

  const run = async (file) => {
    setState({ busy: true, label: 'Menyiapkan foto', progress: 0 });
    try {
      const { readReceipt } = await import('./lib/ocr'); // Tesseract.js baru dimuat saat dipakai
      const { text, source, attempts } = await readReceipt(
        file,
        (label, progress) => setState({ busy: true, label, progress }),
        (t) => scoreParse(parseReceipt(t)),
      );
      const parsed = parseReceipt(text);
      const applied = parsed.items.length > 0;
      if (applied) onApply(parsed);
      setState({ parsed, text, source, attempts, applied });
    } catch (e) {
      const heic = /heic|heif/i.test(file.type) || /\.hei[cf]$/i.test(file.name);
      setState({
        error: heic
          ? 'Foto HEIC (format bawaan iPhone) belum bisa dibaca browser. Kirim sebagai JPG, atau screenshot fotonya lalu pilih screenshot itu.'
          : 'Struk tidak bisa dibaca. Kalau foto, coba foto ulang dengan cahaya yang cukup dan latar polos.',
        detail: `${file.type || 'tanpa tipe'}, ${Math.round(file.size / 1024)} KB: ${e?.message || e}`,
      });
    }
  };

  const pick = (
    <>
      <button
        onClick={() => fileRef.current?.click()}
        disabled={state?.busy}
        className="border border-pen bg-paper px-3 py-1 font-semibold text-pen hover:bg-pen hover:text-white disabled:opacity-50"
      >
        {state ? 'Struk lain' : 'Isi dari struk (foto/PDF)'}
      </button>
      <input
        ref={fileRef}
        type="file"
        accept="image/*,application/pdf,.pdf"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.[0]) run(e.target.files[0]);
          e.target.value = '';
        }}
      />
    </>
  );

  const p = state?.parsed;
  return (
    <section className="mt-6 border border-dashed border-rule px-3 py-3 text-sm" aria-live="polite">
      {!state && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {pick}
          <span className="text-soft">Menu, service, dan pajak terisi otomatis. Struk dibaca di browser ini, tidak diunggah.</span>
        </div>
      )}

      {state?.busy && (
        <div>
          <p className="text-soft">
            {state.label}… {Math.round((state.progress || 0) * 100)}%
          </p>
          <div className="mt-1 h-1 bg-rule/40">
            <div className="h-full bg-pen" style={{ width: `${Math.round((state.progress || 0) * 100)}%` }} />
          </div>
        </div>
      )}

      {state?.error && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-print">{state.error}</p>
          {pick}
          <p className="w-full text-xs text-soft">Detail: {state.detail}</p>
        </div>
      )}

      {p && (
        <div className="space-y-2">
          {state.applied ? (
            <p>
              Terbaca <b>{p.items.length} menu</b>
              {p.servicePct > 0 && `, service ${p.servicePct}%`}
              {p.taxPct > 0 && `, pajak ${p.taxPct}%${p.taxBase === 'subtotal' ? ' dari harga saja' : ''}`}
              {p.discount > 0 && `, diskon Rp${num(p.discount)}`}.{' '}
              {p.matches ? (
                <span className="text-pen">Cocok dengan TOTAL di struk, Rp{num(p.total)}.</span>
              ) : (
                <span className="text-print">Belum cocok dengan struk, periksa dulu barisnya.</span>
              )}
            </p>
          ) : (
            <p className="text-print">Tidak ada menu yang terbaca dari struk ini.</p>
          )}
          {!p.matches && p.warnings.length > 0 && (
            <ul className="list-inside list-disc text-print">
              {p.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          )}
          {p.guesses.length > 0 && (
            <div className="text-soft">
              <p>Catatan pembacaan, cocokkan sekilas dengan struk:</p>
              <ul className="list-inside list-disc">
                {p.guesses.map((g) => (
                  <li key={g}>{g}</li>
                ))}
              </ul>
            </div>
          )}
          {p.rounding !== 0 && <p className="text-soft">Struk mencantumkan pembulatan Rp{num(p.rounding)}, yang tidak ikut dibagi.</p>}
          {state.source === 'pdf' && <p className="text-soft">Teks diambil langsung dari PDF, tanpa OCR.</p>}
          {state.source === 'pdf-ocr' && <p className="text-soft">PDF ini hasil scan tanpa teks, jadi dibaca dengan OCR.</p>}
          {state.attempts > 1 && <p className="text-soft">Struk dibaca {state.attempts} kali dengan pengaturan berbeda; yang ditampilkan hasil terbaik.</p>}
          {state.applied && <p className="text-soft">Sekarang tandai siapa makan apa di baris &ldquo;dimakan&rdquo;.</p>}
          <details className="text-soft">
            <summary className="cursor-pointer">{state.source === 'pdf' ? 'Teks dari PDF' : 'Teks hasil OCR'}</summary>
            <pre className="pen mt-1 max-h-60 overflow-auto whitespace-pre-wrap bg-white/60 p-2 text-xs">{state.text.replace(/⟦[^⟧]*⟧/g, '')}</pre>
          </details>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            {pick}
            {state.applied && (
              <button
                onClick={() => {
                  onUndo();
                  setState(null);
                }}
                className="text-print underline-offset-2 hover:underline"
              >
                Batalkan isi dari struk
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

/* ---------- Aplikasi ---------- */

export default function App() {
  const [st, setSt] = useState(() => fromStored(decode(window.location.hash) ?? SAMPLE));
  const [newName, setNewName] = useState('');
  const [copied, copy] = useCopied();
  const wide = useWide();
  const { title, people, items, opts } = st;

  const set = (patch) => setSt((s) => ({ ...s, ...patch }));
  const setOpt = (patch) => set({ opts: { ...opts, ...patch } });
  const setItem = (id, patch) => set({ items: items.map((it) => (it.id === id ? { ...it, ...patch } : it)) });

  useEffect(() => {
    window.history.replaceState(null, '', `#${encode(toStored(st))}`);
  }, [st]);

  const result = computeSplit(
    people,
    items.map((it) => ({ ...it, price: Number(it.price) || 0, qty: Number(it.qty) || 0 })),
    opts,
  );

  const addPerson = (e) => {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    set({ people: [...people, { id: newId(), name }] });
    setNewName('');
  };

  const removePerson = (id) =>
    set({
      people: people.filter((p) => p.id !== id),
      items: items.map((it) => {
        const counts = { ...it.counts };
        delete counts[id];
        return { ...it, eaters: it.eaters.filter((e) => e !== id), counts };
      }),
    });

  const before = useRef(null); // isi nota sebelum diisi dari foto, untuk dibatalkan
  const applyReceipt = (r) =>
    setSt((s) => {
      before.current = s;
      return {
        ...s,
        items: r.items.map((it) => ({ id: newId(), name: it.name, price: String(it.price), qty: String(it.qty), eaters: [], counts: {} })),
        opts: {
          ...s.opts,
          servicePct: r.servicePct,
          taxPct: r.taxPct,
          taxBase: r.taxBase,
          discount: { type: 'idr', value: r.discount },
          // Dipakai hanya kalau hitungan dari persen selisih 1-2 rupiah dari TOTAL struk.
          receiptTotal: r.matches ? r.total - r.rounding : 0,
        },
      };
    });
  const undoReceipt = () => before.current && setSt(before.current);

  const toggleEater = (it, pid) => {
    const counts = { ...it.counts };
    delete counts[pid];
    setItem(it.id, { eaters: it.eaters.includes(pid) ? it.eaters.filter((x) => x !== pid) : [...it.eaters, pid], counts });
  };
  // Menu lebih dari 1 porsi: tiap ketukan menambah 1 porsi untuk orang itu.
  const addPortion = (it, pid) => {
    const qty = Math.max(Number(it.qty) || 0, 1);
    if (!it.eaters.includes(pid)) return setItem(it.id, { eaters: [...it.eaters, pid], counts: { ...it.counts, [pid]: 1 } });
    setItem(it.id, { counts: { ...it.counts, [pid]: Math.min((it.counts?.[pid] ?? 1) + 1, qty) } });
  };
  const removePortion = (it, pid) => {
    const n = (it.counts?.[pid] ?? 1) - 1;
    const counts = { ...it.counts };
    if (n > 0) return setItem(it.id, { counts: { ...counts, [pid]: n } });
    delete counts[pid];
    setItem(it.id, { eaters: it.eaters.filter((x) => x !== pid), counts });
  };

  const today = new Date().toLocaleDateString('id-ID');

  const percent = (key, label) => (
    <label className="flex items-baseline gap-2">
      <span className="shrink-0 whitespace-nowrap text-print">{label}</span>
      <input
        className="blank w-14 text-right"
        inputMode="decimal"
        value={opts[key]}
        onChange={(e) => setOpt({ [key]: e.target.value.replace(/[^\d.]/g, '') })}
      />
      <span className="text-print">%</span>
    </label>
  );

  return (
    <div className="min-h-screen px-3 py-6 sm:px-6 md:py-10">
      <div className="mx-auto grid max-w-6xl gap-8 lg:grid-cols-[minmax(0,1fr)_21rem]">
        {/* ---------- Nota ---------- */}
        <main className="nota min-w-0 lg:self-start px-4 py-6 sm:px-8 sm:py-8">
          <header className="text-print">
            <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
              <h1 className="text-4xl font-bold uppercase tracking-[0.3em]">Nota</h1>
              <p className="text-sm">
                Tgl. <span className="pen">{today}</span>
              </p>
            </div>
            <p className="mt-1 text-sm">Patungan: bagi tagihan sesuai pesanan tiap orang.</p>
            <label className="mt-4 flex items-baseline gap-2">
              <span className="shrink-0">Acara:</span>
              <input className="blank text-lg" value={title} onChange={(e) => set({ title: e.target.value })} placeholder="Makan malam" />
            </label>
            <div className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-2">
              <span className="shrink-0">Yang ikut:</span>
              {people.map((p, i) => (
                <span key={p.id} className="inline-flex items-center gap-1 border border-rule py-0.5 pl-1.5 pr-1">
                  <span aria-hidden className="h-3 w-3 border border-black/25" style={{ background: sheetOf(i) }} />
                  <span className="pen">{p.name}</span>
                  <button onClick={() => removePerson(p.id)} aria-label={`Hapus ${p.name}`} className="px-0.5 text-soft hover:text-print">
                    ×
                  </button>
                </span>
              ))}
              <form onSubmit={addPerson} className="flex items-baseline gap-1">
                <input className="blank w-28" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="nama" aria-label="Nama orang baru" />
                <button className="border border-print px-2 text-sm text-print hover:bg-print hover:text-white">Tambah</button>
              </form>
            </div>
          </header>

          <ScanReceipt onApply={applyReceipt} onUndo={undoReceipt} />

          {/* Tabel pesanan */}
          <table className="ledger mt-4 w-full table-fixed">
            <thead>
              <tr>
                <th className="w-12 sm:w-14">Bnyk</th>
                <th className="text-left">Nama barang</th>
                <th className="w-24 text-right sm:w-28">Harga</th>
                {wide && <th className="w-28 text-right">Jumlah</th>}
                <th className="w-8" aria-label="Hapus" />
              </tr>
            </thead>
            {items.map((it) => (
              <tbody key={it.id}>
                <tr className="!border-b-0">
                  <td>
                    <input
                      className="cell text-center"
                      inputMode="numeric"
                      value={it.qty}
                      onChange={(e) => setItem(it.id, { qty: digits(e.target.value) })}
                      aria-label={`Jumlah ${it.name}`}
                    />
                  </td>
                  <td>
                    <input className="cell" value={it.name} onChange={(e) => setItem(it.id, { name: e.target.value })} placeholder="nama menu" aria-label="Nama menu" />
                  </td>
                  <td>
                    <input
                      className="cell text-right"
                      inputMode="numeric"
                      value={thousands(it.price)}
                      onChange={(e) => setItem(it.id, { price: digits(e.target.value) })}
                      aria-label={`Harga ${it.name}`}
                    />
                  </td>
                  {wide && <td className="pen px-2 text-right">{num((Number(it.price) || 0) * (Number(it.qty) || 0))}</td>}
                  <td className="text-center">
                    <button
                      onClick={() => set({ items: items.filter((x) => x.id !== it.id) })}
                      aria-label={`Hapus ${it.name || 'menu'}`}
                      className="text-soft hover:text-print"
                    >
                      ×
                    </button>
                  </td>
                </tr>
                <tr>
                  <td />
                  <td colSpan={wide ? 4 : 3} className="!border-l-0 px-2 pb-2">
                    <div className="flex flex-wrap items-center gap-1.5 text-sm">
                      <span className="text-print">dimakan:</span>
                      {people.map((p, i) => {
                        const on = it.eaters.includes(p.id);
                        const many = (Number(it.qty) || 0) > 1;
                        if (many)
                          return (
                            <span
                              key={p.id}
                              className={`pen inline-flex items-stretch border ${on ? 'border-black/30' : 'border-dashed border-black/20'}`}
                              style={{ background: on ? sheetOf(i) : 'transparent' }}
                            >
                              <button
                                onClick={() => addPortion(it, p.id)}
                                aria-label={`Tambah porsi ${it.name} untuk ${p.name}`}
                                className={`px-1.5 ${on ? '' : '!text-soft line-through decoration-black/30'}`}
                              >
                                {p.name}
                                {on && ` ×${it.counts?.[p.id] ?? 1}`}
                              </button>
                              {on && (
                                <button onClick={() => removePortion(it, p.id)} aria-label={`Kurangi porsi ${it.name} untuk ${p.name}`} className="border-l border-black/20 px-1 text-soft hover:text-print">
                                  −
                                </button>
                              )}
                            </span>
                          );
                        return (
                          <button
                            key={p.id}
                            onClick={() => toggleEater(it, p.id)}
                            aria-pressed={on}
                            aria-label={`${p.name} ${on ? 'ikut' : 'tidak ikut'} makan ${it.name}`}
                            className={`pen border px-1.5 ${on ? 'border-black/30' : 'border-dashed border-black/20 !text-soft line-through decoration-black/30'}`}
                            style={{ background: on ? sheetOf(i) : 'transparent' }}
                          >
                            {p.name}
                          </button>
                        );
                      })}
                      <button onClick={() => setItem(it.id, { eaters: people.map((p) => p.id), counts: {} })} className="text-soft underline-offset-2 hover:text-print hover:underline">
                        semua
                      </button>
                    </div>
                    {(() => {
                      const q = Number(it.qty) || 0;
                      if (q <= 1 || !it.eaters.length) return null;
                      const marked = it.eaters.reduce((s, id) => s + (it.counts?.[id] ?? 1), 0);
                      if (marked === q) return null;
                      return (
                        <p className="mt-1 text-xs text-soft">
                          {marked < q ? `${marked} dari ${q} porsi ditandai.` : `Ditandai ${marked} porsi, padahal pesanannya ${q}.`} Ketuk nama untuk menambah porsi, − untuk mengurangi.
                          Sementara harganya dibagi menurut perbandingan porsi yang ditandai.
                        </p>
                      );
                    })()}
                  </td>
                </tr>
              </tbody>
            ))}
            <tfoot>
              <tr className="border-t-[1.5px] border-print">
                <td colSpan={2} className="px-2 py-1.5">
                  <button
                    onClick={() => set({ items: [...items, { id: newId(), name: '', price: '', qty: '1', eaters: [] }] })}
                    className="border border-print px-2 text-sm text-print hover:bg-print hover:text-white"
                  >
                    Tambah baris
                  </button>
                </td>
                <td className="px-2 py-1 text-right">
                  <span className="block text-xs font-semibold uppercase text-print sm:text-sm">Jumlah Rp</span>
                  {!wide && <span className="pen font-bold">{result.error ? '-' : num(result.subtotal)}</span>}
                </td>
                {wide && <td className="pen px-2 text-right font-bold">{result.error ? '-' : num(result.subtotal)}</td>}
                <td />
              </tr>
            </tfoot>
          </table>

          {result.unassigned?.length > 0 && (
            <p className="mt-3 text-sm text-print">Belum ada yang ditandai untuk {result.unassigned.join(', ')}, jadi dibagi ke semua dulu.</p>
          )}

          {/* Biaya lain */}
          <div className="mt-6 grid gap-x-8 gap-y-3 sm:grid-cols-2">
            {percent('servicePct', 'Service')}
            <div>
              {percent('taxPct', 'Pajak (PB1)')}
              {Number(opts.servicePct) > 0 && Number(opts.taxPct) > 0 && (
                <label className="mt-1 flex items-baseline gap-2 text-sm text-soft">
                  dihitung dari
                  <select value={opts.taxBase ?? 'service'} onChange={(e) => setOpt({ taxBase: e.target.value })} className="bg-transparent text-pen outline-none">
                    <option value="service">harga + service</option>
                    <option value="subtotal">harga saja</option>
                  </select>
                </label>
              )}
            </div>
            <label className="flex items-baseline gap-2">
              <span className="shrink-0 whitespace-nowrap text-print">Ongkir Rp</span>
              <input
                className="blank text-right"
                inputMode="numeric"
                value={thousands(String(opts.shipping || ''))}
                onChange={(e) => setOpt({ shipping: Number(digits(e.target.value)) || 0 })}
              />
            </label>
            <label className="flex items-baseline gap-2">
              <span className="shrink-0 text-print">Diskon</span>
              <input
                className="blank text-right"
                inputMode="numeric"
                value={opts.discount.type === 'idr' ? thousands(String(opts.discount.value || '')) : opts.discount.value}
                onChange={(e) => setOpt({ discount: { ...opts.discount, value: Number(digits(e.target.value)) || 0 } })}
                aria-label="Nilai diskon"
              />
              <select
                value={opts.discount.type}
                onChange={(e) => setOpt({ discount: { type: e.target.value, value: 0 } })}
                className="bg-transparent text-print outline-none"
                aria-label="Jenis diskon"
              >
                <option value="idr">Rp</option>
                <option value="pct">%</option>
              </select>
            </label>
          </div>

          <div className="mt-4 flex flex-wrap items-baseline gap-x-3 gap-y-2">
            <span className="text-print">Bulatkan ke:</span>
            {[
              [1, 'rupiah pas'],
              [100, 'Rp100'],
              [500, 'Rp500'],
              [1000, 'Rp1.000'],
            ].map(([v, l]) => {
              const on = Number(opts.rounding) === v;
              return (
                <button key={v} onClick={() => setOpt({ rounding: v })} aria-pressed={on} className={`pen px-1 ${on ? 'rounded-full ring-[1.5px] ring-pen' : 'text-soft hover:text-pen'}`}>
                  {l}
                </button>
              );
            })}
          </div>

          <footer className="mt-10 flex flex-wrap items-end justify-between gap-6 border-t border-rule pt-4 text-sm text-soft">
            <span>
              Dibuat oleh{' '}
              <a href={AUTHOR} target="_blank" rel="noreferrer" className="underline-offset-2 hover:text-ink hover:underline">
                Khadi Akbar Mulyadi
              </a>
              {' · '}
              <a href={REPO} target="_blank" rel="noreferrer" className="underline-offset-2 hover:text-ink hover:underline">
                kode sumber
              </a>
            </span>
            <button
              onClick={() => setSt(fromStored({ title: '', people: [], items: [], opts: SAMPLE.opts }))}
              className="text-print underline-offset-2 hover:underline"
            >
              Nota baru
            </button>
          </footer>
        </main>

        {/* ---------- Lembar per orang ---------- */}
        <aside className="space-y-4 lg:sticky lg:top-6 lg:self-start" aria-live="polite">
          {result.error ? (
            <p className="nota p-5 text-print">{result.error}</p>
          ) : (
            <>
              <div className="flex items-baseline justify-between px-1">
                <h2 className="text-lg font-bold">Lembar tiap orang</h2>
                <span className="text-sm text-soft">{result.rows.length} lembar</span>
              </div>
              <ol className="space-y-3">
                {result.rows.map((r, i) => (
                  <CopySheet key={r.id} row={r} index={i} title={title} />
                ))}
              </ol>
              <div className="nota px-4 py-3">
                <p className="flex items-baseline justify-between">
                  <span className="font-semibold">Total nota</span>
                  <span className="pen text-lg font-bold">Rp {num(result.total)}</span>
                </p>
                {result.surplus > 0 && <p className="mt-1 text-sm text-soft">Dibulatkan, lebih Rp {num(result.surplus)} dari total.</p>}
              </div>
              <div className="flex gap-2">
                <button onClick={() => copy('wa', whatsappText(title, result, opts))} className="flex-1 bg-pen px-4 py-3 font-semibold text-white hover:bg-[#162b70]">
                  {copied === 'wa' ? 'Tersalin' : 'Salin untuk WhatsApp'}
                </button>
                <button onClick={() => copy('link', window.location.href)} className="border border-pen bg-paper px-4 py-3 font-semibold text-pen">
                  {copied === 'link' ? 'Tersalin' : 'Salin link'}
                </button>
              </div>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
