# Patungan

Alat web untuk membagi tagihan makan sesuai yang dipesan tiap orang, bukan dibagi
rata. Diskon, service, dan pajak dibagi secara proporsional, ongkir dibagi rata,
dan jumlah yang dibayar semua orang selalu sama dengan total struk.

**Coba langsung:** https://khadiam.github.io/patungan/

![Tampilan Patungan](docs/screenshot.png)

## Fitur

- Daftar orang dan pesanan. Setiap menu bisa dimakan satu orang atau dibagi
  beberapa orang.
- Service, pajak (PB1), ongkir, dan diskon dalam rupiah atau persen.
- Rincian per orang: pesanan, diskon, service, pajak, dan ongkir.
- Pembulatan "pas" sampai rupiah, atau dibulatkan ke atas ke Rp100, Rp500, atau
  Rp1.000 dengan kelebihannya ditampilkan.
- Teks ringkasan yang siap ditempel ke WhatsApp, dan link yang bisa dibagikan
  (seluruh isi tersimpan di bagian `#` pada URL).

## Cara menghitung

Kodenya ada di [`src/lib/split.js`](src/lib/split.js). Urutannya mengikuti struk
restoran di Indonesia:

1. Harga tiap menu dibagi rata ke orang yang ikut memakannya.
2. Diskon dibagi sesuai porsi masing-masing. Orang yang pesanannya 75% dari
   subtotal menanggung 75% diskon.
3. Service dihitung dari harga setelah diskon.
4. Pajak dihitung dari harga setelah diskon ditambah service.
5. Ongkir dibagi rata ke semua orang.

Contoh: Andi memesan Rp70.000, service 5%, pajak 10%.
70.000 + 3.500 = 73.500, lalu 73.500 + 7.350 = **Rp80.850**.

### Pembulatan

Hasil pembagian sering berupa pecahan rupiah. Kalau setiap orang dibulatkan
sendiri-sendiri, jumlahnya bisa selisih satu atau dua rupiah dari struk. Karena
itu dipakai **metode sisa terbesar**: semua dibulatkan ke bawah dulu, lalu sisa
rupiahnya diberikan satu per satu ke orang dengan pecahan terbesar. Hasilnya,
jumlah semua orang selalu sama persis dengan total struk.

## Menjalankan

```bash
npm install
npm run dev     # http://localhost:5173/patungan/
npm test        # unit test perhitungan, termasuk 200 kasus pembulatan
npm run build
```

Setiap push ke `main` menjalankan test, build, lalu menerbitkan hasilnya ke
GitHub Pages lewat [`.github/workflows/pages.yml`](.github/workflows/pages.yml).

## Teknologi

React 19, Vite, Tailwind CSS, Vitest. Tampilannya meniru nota kontan rangkap
yang biasa dibeli di toko alat tulis: tiap orang mendapat satu lembar dengan
warna kertas rangkapnya sendiri. Font: Zilla Slab untuk cetakan nota dan Courier
Prime untuk isian.
