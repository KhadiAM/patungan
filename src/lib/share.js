// Menyimpan isi patungan di bagian # pada URL, supaya bisa dibagikan sebagai link.

export const SAMPLE = {
  title: 'Makan malam',
  people: ['Andi', 'Budi', 'Citra', 'Dewi'],
  items: [
    { name: 'Nasi goreng', price: 32000, qty: 2, eaters: [0, 1] },
    { name: 'Ayam bakar', price: 45000, qty: 1, eaters: [2] },
    { name: 'Pizza besar', price: 120000, qty: 1, eaters: [0, 1, 2, 3] },
    { name: 'Es teh', price: 8000, qty: 4, eaters: [0, 1, 2, 3] },
  ],
  opts: { servicePct: 5, taxPct: 10, taxBase: 'service', discount: { type: 'idr', value: 0 }, shipping: 0, rounding: 1 },
};

export function encode(state) {
  const json = JSON.stringify(state);
  return btoa(unescape(encodeURIComponent(json))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decode(hash) {
  try {
    const raw = hash.replace(/^#/, '');
    if (!raw) return null;
    const d = JSON.parse(decodeURIComponent(escape(atob(raw.replace(/-/g, '+').replace(/_/g, '/')))));
    if (!Array.isArray(d.people) || !Array.isArray(d.items) || typeof d.opts !== 'object') return null;
    return {
      title: String(d.title ?? ''),
      people: d.people.slice(0, 30).map(String),
      items: d.items.slice(0, 100).map((it) => ({
        name: String(it.name ?? ''),
        price: Number(it.price) || 0,
        qty: Number(it.qty) || 0,
        eaters: (it.eaters ?? []).filter((i) => Number.isInteger(i)),
        // Porsi per orang, sejajar dengan eaters. Tidak ada berarti dibagi rata.
        ...(Array.isArray(it.counts) ? { counts: it.counts.map((n) => Math.max(0, Math.min(99, Number(n) || 0))) } : {}),
      })),
      opts: { ...SAMPLE.opts, ...d.opts },
    };
  } catch {
    return null;
  }
}
