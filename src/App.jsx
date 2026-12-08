import { useEffect, useState } from 'react';
import { Check, Copy, Link2, Plus, Trash2 } from 'lucide-react';
import { computeSplit, whatsappText } from './lib/split';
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
const num = (n) => Math.round(n).toLocaleString('id-ID');

// Warna avatar tiap orang.
const AVATAR = ['#e4572e', '#f3a712', '#4f8a4b', '#3d6fb6', '#9b5de5', '#c2185b', '#00897b', '#6d4c41'];
const initials = (name) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('') || '?';

function Avatar({ person, index, size = 'h-9 w-9 text-sm', dim = false }) {
  return (
    <span
      aria-hidden
      className={`grid shrink-0 place-items-center rounded-full border-2 border-ink font-bold text-white transition-opacity ${size} ${dim ? 'opacity-25' : ''}`}
      style={{ background: AVATAR[index % AVATAR.length] }}
    >
      {initials(person.name)}
    </span>
  );
}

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

/* ---------- Struk ---------- */

function Line({ left, right, bold, indent }) {
  return (
    <div className={`flex justify-between gap-3 ${bold ? 'font-bold' : ''} ${indent ? 'pl-4 text-[13px] text-neutral-500' : ''}`}>
      <span className="truncate">{left}</span>
      <span className="shrink-0">{right}</span>
    </div>
  );
}

function Receipt({ title, result, opts }) {
  const now = new Date();
  const stamp = `${now.toLocaleDateString('id-ID')} ${now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}`;
  return (
    <div className="receipt px-6 pt-7 text-[14px] leading-6" aria-label="Struk patungan">
      <p className="text-center text-lg font-bold tracking-[0.25em]">PATUNGAN</p>
      {title && <p className="text-center uppercase">{title}</p>}
      <p className="text-center text-[13px] text-neutral-500">{stamp}</p>

      <div className="dash my-3" />
      {result.rows.map((r) => (
        <div key={r.id} className="mb-2">
          <Line left={(r.name || 'Tanpa nama').toUpperCase()} right={num(r.pay)} bold />
          <Line left="pesanan" right={num(r.base)} indent />
          {Math.round(r.discount) > 0 && <Line left="diskon" right={`-${num(r.discount)}`} indent />}
          {Math.round(r.service) > 0 && <Line left="service" right={num(r.service)} indent />}
          {Math.round(r.tax) > 0 && <Line left="pajak" right={num(r.tax)} indent />}
          {Math.round(r.shipping) > 0 && <Line left="ongkir" right={num(r.shipping)} indent />}
        </div>
      ))}

      <div className="dash my-3" />
      <Line left="SUBTOTAL" right={num(result.subtotal)} />
      {result.discount > 0 && <Line left="DISKON" right={`-${num(result.discount)}`} />}
      {result.service > 0 && <Line left={`SERVICE ${opts.servicePct}%`} right={num(result.service)} />}
      {result.tax > 0 && <Line left={`PAJAK ${opts.taxPct}%`} right={num(result.tax)} />}
      {result.shipping > 0 && <Line left="ONGKIR" right={num(result.shipping)} />}
      <div className="my-2 border-t-2 border-double border-neutral-400" />
      <Line left="TOTAL" right={`Rp ${num(result.total)}`} bold />
      {result.surplus > 0 && <Line left="dibulatkan, lebih" right={num(result.surplus)} indent />}

      <div className="dash my-3" />
      <p className="text-center text-[13px] text-neutral-500">
        terima kasih,
        <br />
        jangan lupa transfer :)
      </p>
    </div>
  );
}

/* ---------- Aplikasi ---------- */

export default function App() {
  const [st, setSt] = useState(() => fromStored(decode(window.location.hash) ?? SAMPLE));
  const [newName, setNewName] = useState('');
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
    set({ people: [...people, { id: newId(), name }] });
    setNewName('');
  };

  const removePerson = (id) =>
    set({
      people: people.filter((p) => p.id !== id),
      items: items.map((it) => ({ ...it, eaters: it.eaters.filter((e) => e !== id) })),
    });

  const toggleEater = (it, pid) =>
    setItem(it.id, { eaters: it.eaters.includes(pid) ? it.eaters.filter((x) => x !== pid) : [...it.eaters, pid] });

  const percent = (key, label) => (
    <label className="block text-sm">
      <span className="font-medium">{label}</span>
      <span className="input mt-1 flex items-center gap-1 focus-within:border-ink">
        <input
          className="w-full min-w-0 bg-transparent outline-none"
          inputMode="decimal"
          value={opts[key]}
          onChange={(e) => setOpt({ [key]: e.target.value.replace(/[^\d.]/g, '') })}
        />
        <span className="text-soft">%</span>
      </span>
    </label>
  );

  return (
    <div className="min-h-screen">
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 md:py-12">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm font-medium uppercase tracking-widest text-tomato">Patungan</p>
            <h1 className="mt-1 text-4xl font-bold tracking-tight sm:text-5xl">Siapa bayar berapa?</h1>
            <p className="mt-2 max-w-xl text-soft">
              Tulis pesanan, tandai siapa yang ikut makan. Diskon, service, dan pajak dibagi sesuai porsi masing-masing.
            </p>
          </div>
          <input
            className="input max-w-xs border-ink text-lg font-medium"
            value={title}
            onChange={(e) => set({ title: e.target.value })}
            placeholder="Acaranya apa?"
            aria-label="Judul patungan"
          />
        </header>

        <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_23rem]">
          <div className="min-w-0 space-y-6">
            {/* ---------- Orang ---------- */}
            <section className="box p-5 sm:p-6" aria-labelledby="who">
              <h2 id="who" className="text-lg font-bold">
                Yang ikut <span className="text-soft">({people.length})</span>
              </h2>
              <ul className="mt-4 flex flex-wrap gap-3">
                {people.map((p, i) => (
                  <li key={p.id} className="flex items-center gap-2 rounded-full border-2 border-ink bg-white py-1 pl-1 pr-2">
                    <Avatar person={p} index={i} size="h-8 w-8 text-xs" />
                    <span className="font-medium">{p.name}</span>
                    <button onClick={() => removePerson(p.id)} aria-label={`Hapus ${p.name}`} className="px-1 text-soft hover:text-tomato">
                      ×
                    </button>
                  </li>
                ))}
                <li>
                  <form onSubmit={addPerson} className="flex items-center gap-2">
                    <input
                      className="input w-36 rounded-full py-1.5"
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="Tambah nama"
                      aria-label="Nama orang baru"
                    />
                    <button className="grid h-9 w-9 place-items-center rounded-full border-2 border-ink bg-mustard" aria-label="Tambah orang">
                      <Plus className="h-4 w-4" />
                    </button>
                  </form>
                </li>
              </ul>
            </section>

            {/* ---------- Pesanan ---------- */}
            <section className="box p-5 sm:p-6" aria-labelledby="menu">
              <h2 id="menu" className="text-lg font-bold">
                Pesanan
              </h2>
              <ul className="mt-4 space-y-4">
                {items.map((it) => (
                  <li key={it.id} className="rounded-2xl border-2 border-line bg-white p-3">
                    <div className="grid grid-cols-[1fr_4rem_2rem] items-center gap-2 sm:grid-cols-[1fr_8rem_4rem_2rem]">
                      <input
                        className="input col-span-3 font-medium sm:col-span-1"
                        value={it.name}
                        onChange={(e) => setItem(it.id, { name: e.target.value })}
                        placeholder="Nama menu"
                        aria-label="Nama menu"
                      />
                      <span className="input flex items-center gap-1 focus-within:border-ink">
                        <span className="text-sm text-soft">Rp</span>
                        <input
                          className="w-full min-w-0 bg-transparent outline-none"
                          inputMode="numeric"
                          value={thousands(it.price)}
                          onChange={(e) => setItem(it.id, { price: digits(e.target.value) })}
                          aria-label={`Harga ${it.name}`}
                        />
                      </span>
                      <span className="input flex items-center gap-1 focus-within:border-ink">
                        <span className="text-sm text-soft">×</span>
                        <input
                          className="w-full min-w-0 bg-transparent outline-none"
                          inputMode="numeric"
                          value={it.qty}
                          onChange={(e) => setItem(it.id, { qty: digits(e.target.value) })}
                          aria-label={`Jumlah ${it.name}`}
                        />
                      </span>
                      <button
                        onClick={() => set({ items: items.filter((x) => x.id !== it.id) })}
                        aria-label={`Hapus ${it.name || 'menu'}`}
                        className="grid h-9 w-8 place-items-center text-soft hover:text-tomato"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                      <span className="mr-1 text-xs text-soft">dimakan</span>
                      {people.map((p, i) => {
                        const on = it.eaters.includes(p.id);
                        return (
                          <button
                            key={p.id}
                            onClick={() => toggleEater(it, p.id)}
                            aria-pressed={on}
                            aria-label={`${p.name} ${on ? 'ikut' : 'tidak ikut'} makan ${it.name}`}
                            title={p.name}
                          >
                            <Avatar person={p} index={i} size="h-8 w-8 text-xs" dim={!on} />
                          </button>
                        );
                      })}
                      <button
                        onClick={() => setItem(it.id, { eaters: people.map((p) => p.id) })}
                        className="ml-1 rounded-full border border-line px-2.5 py-0.5 text-xs text-soft hover:border-ink hover:text-ink"
                      >
                        semua
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              <button
                onClick={() => set({ items: [...items, { id: newId(), name: '', price: '', qty: '1', eaters: [] }] })}
                className="mt-4 inline-flex items-center gap-1.5 rounded-full border-2 border-ink bg-mustard px-4 py-2 text-sm font-medium"
              >
                <Plus className="h-4 w-4" /> Tambah menu
              </button>
              {result.unassigned?.length > 0 && (
                <p className="mt-3 text-sm text-tomato">
                  Belum ada yang ditandai untuk {result.unassigned.join(', ')}, jadi dibagi ke semua dulu.
                </p>
              )}
            </section>

            {/* ---------- Biaya tambahan ---------- */}
            <section className="box p-5 sm:p-6" aria-labelledby="extra">
              <h2 id="extra" className="text-lg font-bold">
                Biaya lain
              </h2>
              <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
                {percent('servicePct', 'Service')}
                {percent('taxPct', 'Pajak')}
                <label className="block text-sm">
                  <span className="font-medium">Ongkir</span>
                  <span className="input mt-1 flex items-center gap-1 focus-within:border-ink">
                    <span className="text-soft">Rp</span>
                    <input
                      className="w-full min-w-0 bg-transparent outline-none"
                      inputMode="numeric"
                      value={thousands(String(opts.shipping || ''))}
                      onChange={(e) => setOpt({ shipping: Number(digits(e.target.value)) || 0 })}
                    />
                  </span>
                </label>
                <label className="block text-sm">
                  <span className="font-medium">Diskon</span>
                  <span className="input mt-1 flex items-center gap-1 focus-within:border-ink">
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
                      className="bg-transparent text-soft outline-none"
                      aria-label="Jenis diskon"
                    >
                      <option value="idr">Rp</option>
                      <option value="pct">%</option>
                    </select>
                  </span>
                </label>
              </div>
              <div className="mt-5 flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium">Bulatkan:</span>
                {[
                  [1, 'pas'],
                  [100, '100'],
                  [500, '500'],
                  [1000, '1.000'],
                ].map(([v, l]) => (
                  <button
                    key={v}
                    onClick={() => setOpt({ rounding: v })}
                    aria-pressed={Number(opts.rounding) === v}
                    className={`rounded-full border-2 px-3 py-1 ${Number(opts.rounding) === v ? 'border-ink bg-ink text-card' : 'border-line hover:border-ink'}`}
                  >
                    {l}
                  </button>
                ))}
              </div>
            </section>
          </div>

          {/* ---------- Struk ---------- */}
          <aside className="space-y-5 lg:sticky lg:top-6 lg:self-start" aria-live="polite">
            {result.error ? (
              <p className="box p-5 text-tomato">{result.error}</p>
            ) : (
              <>
                <Receipt title={title} result={result} opts={opts} />
                <div className="flex gap-3">
                  <button
                    onClick={() => copy('wa', whatsappText(title, result, opts))}
                    className="flex flex-1 items-center justify-center gap-2 rounded-full border-2 border-ink bg-tomato px-4 py-3 font-medium text-white shadow-[3px_3px_0_var(--ink)] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none"
                  >
                    {copied === 'wa' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                    {copied === 'wa' ? 'Tersalin!' : 'Salin ke WhatsApp'}
                  </button>
                  <button
                    onClick={() => copy('link', window.location.href)}
                    className="flex items-center gap-2 rounded-full border-2 border-ink bg-card px-4 py-3 font-medium shadow-[3px_3px_0_var(--ink)] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none"
                    aria-label="Salin link"
                  >
                    {copied === 'link' ? <Check className="h-4 w-4" /> : <Link2 className="h-4 w-4" />}
                  </button>
                </div>
              </>
            )}
            <button
              onClick={() => setSt(fromStored({ title: '', people: [], items: [], opts: SAMPLE.opts }))}
              className="text-sm text-soft underline-offset-4 hover:text-ink hover:underline"
            >
              Mulai dari kosong
            </button>
          </aside>
        </div>
      </main>

      <footer className="mx-auto flex max-w-6xl flex-wrap justify-between gap-2 px-4 pb-8 text-sm text-soft sm:px-6">
        <span>Dibuat oleh Khadi Akbar Mulyadi</span>
        <span className="flex gap-4">
          <a href={REPO} target="_blank" rel="noreferrer" className="hover:text-ink">
            Kode sumber
          </a>
          <a href={AUTHOR} target="_blank" rel="noreferrer" className="hover:text-ink">
            Portofolio
          </a>
        </span>
      </footer>
    </div>
  );
}
