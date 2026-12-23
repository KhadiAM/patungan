# Patungan

Alat web untuk membagi tagihan makan sesuai yang dipesan tiap orang, bukan dibagi
rata. Diskon, service, dan pajak dibagi secara proporsional, ongkir dibagi rata,
dan jumlah yang dibayar semua orang selalu sama dengan total struk.

**Coba langsung:** https://khadiam.github.io/patungan/

![Tampilan Patungan](docs/screenshot.png)

## Fitur

- Daftar orang dan pesanan. Setiap menu bisa dimakan satu orang atau dibagi
  beberapa orang.
- Isi dari foto struk: menu, harga, service, pajak, dan diskon terisi otomatis
  lewat OCR di browser. Foto tidak diunggah ke server mana pun.
- Service, pajak (PB1), ongkir, dan diskon dalam rupiah atau persen. Pajak bisa
  dihitung dari harga + service atau dari harga saja, mengikuti struknya.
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

## Membaca foto struk

OCR-nya memakai [Tesseract.js](https://github.com/naptha/tesseract.js) dengan
model bahasa Indonesia, berjalan di browser dan baru dimuat saat tombolnya
dipakai. OCR hanya menghasilkan teks mentah. Teks itu dipilah oleh
[`src/lib/receipt.js`](src/lib/receipt.js):

1. Baris yang diakhiri nominal dianggap menu sampai bertemu Subtotal. Jumlah
   porsi dibaca dari bentuk `2 Nasi goreng`, `Es teh x4`, `2 @32.000`, atau
   `3 x 18.000` di baris bawahnya.
2. Service, pajak (PB1/PPN), diskon, dan pembulatan dikenali dari kata kuncinya.
   Baris kepala struk (telepon, NPWP, meja, kasir) dan baris pembayaran (tunai,
   kembali, QRIS) diabaikan.
3. Persen service dan pajak dihitung dari **nominalnya**, bukan dari tulisan
   "10%". Saat diuji, OCR membaca `PB1 10%` sebagai `PB1 18x`, jadi tulisan
   persennya tidak bisa dipercaya.
4. Hasilnya dicocokkan ke TOTAL yang tercetak. Kalau belum cocok, dicoba
   perbaikan untuk salah baca yang umum: label pajak yang rusak (`PSI 105`),
   digit yang meleset (`13.059` untuk service 5% dari 261.000), atau subtotal
   yang salah baca. Perbaikan hanya dipakai kalau hasilnya persis sama dengan
   TOTAL, dan selalu ditampilkan ke pengguna. Kalau tetap tidak cocok, muncul
   peringatan.

Siapa makan apa tetap ditandai sendiri, karena itu tidak tertulis di struk.

[`docs/contoh-struk.jpg`](docs/contoh-struk.jpg) adalah foto struk buatan (bukan
struk asli) yang sengaja dibuat buram dan miring, dipakai untuk menguji alur ini.
Contoh-contoh teks OCR di unit test diambil dari hasil baca foto tersebut.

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

React 19, Vite, Tailwind CSS, Vitest, Tesseract.js. Tampilannya meniru nota kontan rangkap
yang biasa dibeli di toko alat tulis: tiap orang mendapat satu lembar dengan
warna kertas rangkapnya sendiri. Font: Zilla Slab untuk cetakan nota dan Courier
Prime untuk isian.
