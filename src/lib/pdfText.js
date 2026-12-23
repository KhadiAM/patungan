// Menyusun ulang teks dari PDF menjadi baris seperti yang terlihat di struk.
// pdf.js memberi potongan teks beserta posisinya; potongan dengan posisi tegak
// yang sama digabung jadi satu baris, diurutkan dari kiri ke kanan.

/** @param {{str:string, x:number, y:number, w:number}[]} parts y membesar ke atas (koordinat PDF) */
export function linesFromParts(parts, tolerance = 3) {
  const rows = [];
  for (const p of parts) {
    if (!p.str.trim()) continue;
    const row = rows.find((r) => Math.abs(r.y - p.y) <= tolerance);
    if (row) row.parts.push(p);
    else rows.push({ y: p.y, parts: [p] });
  }
  return rows
    .sort((a, b) => b.y - a.y)
    .map((r) => {
      const sorted = r.parts.sort((a, b) => a.x - b.x);
      let line = '';
      let end = null;
      for (const p of sorted) {
        // Jarak lebar antar potongan berarti kolom berbeda: diberi dua spasi.
        if (end !== null) line += p.x - end > 6 ? '  ' : p.x - end > 0.5 ? ' ' : '';
        line += p.str;
        end = p.x + p.w;
      }
      return line.trim();
    })
    .join('\n');
}
