import { useEffect, useState } from 'react';
import { Check, Copy, Link2, Plus, Trash2, UserPlus, X } from 'lucide-react';
import { computeSplit, rupiah, whatsappText } from './lib/split';
import { SAMPLE, decode, encode } from './lib/share';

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
    })),
    opts: st.opts,
  };
}

const digits = (v) => v.replace(/[^\d]/g, '');
const thousands = (v) => (v === '' ? '' : Number(v).toLocaleString('id-ID'));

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

function NumberField({ label, value, onChange, suffix, prefix }) {
  return (
    <label className="block text-sm">
      <span className="font-medium">{label}</span>
      <span className="field mt-1.5 flex items-center gap-1.5 focus-within:border-signal">
        {prefix && <span className="text-muted">{prefix}</span>}
        <input
          className="w-full min-w-0 bg-transparent outline-none"
          inputMode="numeric"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        {suffix && <span className="text-muted">{suffix}</span>}
      </span>
    </label>
  );
}

export default function App() {
  const [st, setSt] = useState(() => fromStored(decode(window.location.hash) ?? SAMPLE));
  const [newName, setNewName] = useState('');
  const [open, setOpen] = useState(null);
  const [copied, copy] = useCopied();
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
    const p = { id: newId(), name };
    set({ people: [...people, p] });
    setNewName('');
  };

  const removePerson = (id) =>
    set({
      people: people.filter((p) => p.id !== id),
      items: items.map((it) => ({ ...it, eaters: it.eaters.filter((e) => e !== id) })),
    });

  const toggleEater = (it, pid) =>
    setItem(it.id, { eaters: it.eaters.includes(pid) ? it.eaters.filter((x) => x !== pid) : [...it.eaters, pid] });

  return (
    <div className="min-h-screen">
      <header className="border-b border-rule">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
          <p className="flex items-center gap-2 font-medium">
            <span aria-hidden className="block h-2 w-2 rotate-45 bg-signal" />
            Patungan
          </p>
          <nav className="flex items-center gap-4 text-sm text-muted">
            <a href={REPO} target="_blank" rel="noreferrer" className="hover:text-ink">
              Kode sumber
            </a>
            <a href={AUTHOR} target="_blank" rel="noreferrer" className="hover:text-ink">
              Pembuat
            </a>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6 md:py-14">
        <h1 className="max-w-2xl text-3xl font-medium tracking-tight sm:text-4xl">
          Bagi tagihan sesuai yang dimakan, bukan dibagi rata.
        </h1>
        <p className="mt-3 max-w-2xl text-muted">
          Diskon, service, dan pajak dibagi proporsional. Ongkir dibagi rata. Totalnya selalu sama dengan struk.
        </p>

        <div className="mt-10 grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="min-w-0 space-y-6">
            {/* ---------- Orang ---------- */}
            <section className="card p-5 sm:p-6" aria-labelledby="people-title">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <h2 id="people-title" className="font-mono text-xs text-muted">
                  Siapa saja ({people.length})
                </h2>
                <input
                  className="field max-w-xs font-sans"
                  value={title}
                  onChange={(e) => set({ title: e.target.value })}
                  placeholder="Judul, misalnya Makan malam"
                  aria-label="Judul patungan"
                />
              </div>
              <ul className="mt-4 flex flex-wrap gap-2">
                {people.map((p) => (
                  <li key={p.id} className="flex items-center gap-1 rounded-full border border-rule bg-paper py-1 pl-3 pr-1 text-sm">
                    {p.name}
                    <button
                      onClick={() => removePerson(p.id)}
                      aria-label={`Hapus ${p.name}`}
                      className="grid h-6 w-6 place-items-center rounded-full text-muted hover:bg-raised hover:text-signal"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
              <form onSubmit={addPerson} className="mt-3 flex gap-2">
                <input
                  className="field max-w-xs font-sans"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Nama"
                  aria-label="Nama orang baru"
                />
                <button className="inline-flex items-center gap-1.5 rounded-xl border border-rule px-3 text-sm hover:border-ink/40">
                  <UserPlus className="h-4 w-4" /> Tambah
                </button>
              </form>
            </section>

            {/* ---------- Pesanan ---------- */}
            <section className="card p-5 sm:p-6" aria-labelledby="items-title">
              <h2 id="items-title" className="font-mono text-xs text-muted">
                Pesanan
              </h2>
              <ul className="mt-4 divide-y divide-rule">
                {items.map((it) => (
                  <li key={it.id} className="py-4 first:pt-0">
                    <div className="grid grid-cols-[1fr_4.5rem_2rem] items-center gap-2 sm:grid-cols-[1fr_7.5rem_4rem_2rem]">
                      <input
                        className="field col-span-3 font-sans sm:col-span-1"
                        value={it.name}
                        onChange={(e) => setItem(it.id, { name: e.target.value })}
                        placeholder="Nama menu"
                        aria-label="Nama menu"
                      />
                      <input
                        className="field"
                        inputMode="numeric"
                        value={thousands(it.price)}
                        onChange={(e) => setItem(it.id, { price: digits(e.target.value) })}
                        placeholder="Harga"
                        aria-label={`Harga ${it.name}`}
                      />
                      <input
                        className="field"
                        inputMode="numeric"
                        value={it.qty}
                        onChange={(e) => setItem(it.id, { qty: digits(e.target.value) })}
                        placeholder="Qty"
                        aria-label={`Jumlah ${it.name}`}
                      />
                      <button
                        onClick={() => set({ items: items.filter((x) => x.id !== it.id) })}
                        aria-label={`Hapus ${it.name || 'menu'}`}
                        className="grid h-9 w-8 place-items-center rounded-lg text-muted hover:bg-raised hover:text-signal"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <span className="mr-1 text-xs text-muted">Dimakan:</span>
                      {people.map((p) => {
                        const on = it.eaters.includes(p.id);
                        return (
                          <button
                            key={p.id}
                            onClick={() => toggleEater(it, p.id)}
                            aria-pressed={on}
                            className={`rounded-full border px-2.5 py-0.5 text-xs ${
                              on ? 'border-ink bg-ink text-paper' : 'border-rule text-muted hover:border-ink/40'
                            }`}
                          >
                            {p.name}
                          </button>
                        );
                      })}
                      <button
                        onClick={() => setItem(it.id, { eaters: people.map((p) => p.id) })}
                        className="ml-1 text-xs text-muted underline-offset-2 hover:text-ink hover:underline"
                      >
                        semua
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              <button
                onClick={() => set({ items: [...items, { id: newId(), name: '', price: '', qty: '1', eaters: [] }] })}
                className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-dashed border-rule px-3 py-2 text-sm text-muted hover:border-ink/40 hover:text-ink"
              >
                <Plus className="h-4 w-4" /> Tambah menu
              </button>
              {result.unassigned?.length > 0 && (
                <p className="mt-3 text-xs text-signal">
                  Belum ada yang dipilih untuk: {result.unassigned.join(', ')}. Sementara dibagi ke semua orang.
                </p>
              )}
            </section>

            {/* ---------- Biaya tambahan ---------- */}
            <section className="card p-5 sm:p-6" aria-labelledby="extra-title">
              <h2 id="extra-title" className="font-mono text-xs text-muted">
                Biaya tambahan
              </h2>
              <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
                <NumberField label="Service" suffix="%" value={opts.servicePct} onChange={(v) => setOpt({ servicePct: v.replace(/[^\d.]/g, '') })} />
                <NumberField label="Pajak" suffix="%" value={opts.taxPct} onChange={(v) => setOpt({ taxPct: v.replace(/[^\d.]/g, '') })} />
                <NumberField
                  label="Ongkir"
                  prefix="Rp"
                  value={thousands(String(opts.shipping || ''))}
                  onChange={(v) => setOpt({ shipping: Number(digits(v)) || 0 })}
                />
                <label className="block text-sm">
                  <span className="font-medium">Diskon</span>
                  <span className="field mt-1.5 flex items-center gap-1.5 focus-within:border-signal">
                    <input
                      className="w-full min-w-0 bg-transparent outline-none"
                      inputMode="numeric"
                      value={opts.discount.type === 'idr' ? thousands(String(opts.discount.value || '')) : opts.discount.value}
                      onChange={(e) => setOpt({ discount: { ...opts.discount, value: Number(digits(e.target.value)) || 0 } })}
                      aria-label="Nilai diskon"
                    />
                    <select
                      value={opts.discount.type}
                      onChange={(e) => setOpt({ discount: { type: e.target.value, value: 0 } })}
                      className="bg-transparent text-muted outline-none"
                      aria-label="Jenis diskon"
                    >
                      <option value="idr">Rp</option>
                      <option value="pct">%</option>
                    </select>
                  </span>
                </label>
              </div>
              <fieldset className="mt-5">
                <legend className="text-sm font-medium">Pembulatan</legend>
                <div className="mt-2 flex flex-wrap gap-1 rounded-xl border border-rule p-1 sm:w-fit">
                  {[
                    [1, 'Pas'],
                    [100, 'Rp100'],
                    [500, 'Rp500'],
                    [1000, 'Rp1.000'],
                  ].map(([v, l]) => (
                    <button
                      key={v}
                      onClick={() => setOpt({ rounding: v })}
                      aria-pressed={Number(opts.rounding) === v}
                      className={`rounded-lg px-3 py-1.5 text-sm ${Number(opts.rounding) === v ? 'bg-ink text-paper' : 'text-muted hover:text-ink'}`}
                    >
                      {l}
                    </button>
                  ))}
                </div>
                <p className="mt-2 text-xs text-muted">
                  "Pas" membagi sampai rupiah dan totalnya sama dengan struk. Pilihan lain membulatkan ke atas.
                </p>
              </fieldset>
            </section>
          </div>

          {/* ---------- Hasil ---------- */}
          <aside className="space-y-4 lg:sticky lg:top-6 lg:self-start" aria-live="polite">
            <div className="card p-5 sm:p-6">
              <h2 className="font-mono text-xs text-muted">Yang harus dibayar</h2>
              {result.error ? (
                <p className="mt-3 text-signal">{result.error}</p>
              ) : (
                <>
                  <ul className="mt-3 divide-y divide-rule">
                    {result.rows.map((r) => (
                      <li key={r.id}>
                        <button
                          onClick={() => setOpen(open === r.id ? null : r.id)}
                          aria-expanded={open === r.id}
                          className="flex w-full items-baseline justify-between gap-3 py-3 text-left"
                        >
                          <span className="font-medium">{r.name}</span>
                          <span className="font-mono">{rupiah(r.pay)}</span>
                        </button>
                        {open === r.id && (
                          <dl className="grid grid-cols-2 gap-y-1 pb-3 font-mono text-xs text-muted">
                            {[
                              ['Pesanan', r.base],
                              ['Diskon', -r.discount],
                              ['Service', r.service],
                              ['Pajak', r.tax],
                              ['Ongkir', r.shipping],
                            ]
                              .filter(([, v]) => Math.round(v) !== 0)
                              .map(([k, v]) => (
                                <div key={k} className="contents">
                                  <dt>{k}</dt>
                                  <dd className="text-right">{rupiah(v)}</dd>
                                </div>
                              ))}
                          </dl>
                        )}
                      </li>
                    ))}
                  </ul>
                  <dl className="mt-2 space-y-1 border-t border-rule pt-3 text-sm">
                    {[
                      ['Subtotal', result.subtotal],
                      ['Diskon', -result.discount],
                      ['Service', result.service],
                      ['Pajak', result.tax],
                      ['Ongkir', result.shipping],
                    ]
                      .filter(([, v]) => v !== 0)
                      .map(([k, v]) => (
                        <div key={k} className="flex justify-between text-muted">
                          <dt>{k}</dt>
                          <dd className="font-mono">{rupiah(v)}</dd>
                        </div>
                      ))}
                    <div className="flex justify-between pt-1 text-base font-medium">
                      <dt>Total struk</dt>
                      <dd className="font-mono">{rupiah(result.total)}</dd>
                    </div>
                    {result.surplus > 0 && (
                      <p className="text-xs text-muted">Karena dibulatkan, terkumpul {rupiah(result.surplus)} lebih dari struk.</p>
                    )}
                  </dl>
                </>
              )}
            </div>

            {!result.error && (
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => copy('wa', whatsappText(title, result, opts))}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-ink px-4 py-3 text-sm font-medium text-paper hover:bg-signal"
                >
                  {copied === 'wa' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  {copied === 'wa' ? 'Teks disalin' : 'Salin untuk WhatsApp'}
                </button>
                <button
                  onClick={() => copy('link', window.location.href)}
                  className="card inline-flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm"
                >
                  {copied === 'link' ? <Check className="h-4 w-4 text-signal" /> : <Link2 className="h-4 w-4" />}
                  {copied === 'link' ? 'Disalin' : 'Link'}
                </button>
              </div>
            )}
            <button
              onClick={() => setSt(fromStored({ title: '', people: [], items: [], opts: SAMPLE.opts }))}
              className="text-xs text-muted underline-offset-2 hover:text-ink hover:underline"
            >
              Mulai dari kosong
            </button>
          </aside>
        </div>
      </main>

      <footer className="border-t border-rule">
        <div className="mx-auto flex max-w-6xl flex-wrap justify-between gap-2 px-4 py-5 font-mono text-xs text-muted sm:px-6">
          <span>Patungan · Khadi Akbar Mulyadi</span>
          <span>Semua dihitung di browser, tidak ada data yang dikirim.</span>
        </div>
      </footer>
    </div>
  );
}
