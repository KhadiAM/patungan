# Patungan

Alat web untuk membagi tagihan makan sesuai yang dipesan tiap orang, bukan dibagi
rata. Diskon, service, dan pajak dibagi secara proporsional, ongkir dibagi rata,
dan jumlah yang dibayar semua orang selalu sama dengan total struk.

**Coba langsung:** https://khadiam.github.io/patungan/

![Tampilan Patungan](docs/screenshot.png)

## Fitur

- Daftar orang dan pesanan. Setiap menu bisa dimakan satu orang atau dibagi
  beberapa orang.
- Isi dari struk, berupa foto atau PDF: menu, harga, voucher, service, pajak, dan
  diskon terisi otomatis. Struk dibaca di browser dan tidak diunggah ke mana pun.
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

## Membaca struk dari foto atau PDF

Semua dibaca di browser; foto dan PDF tidak diunggah ke server mana pun.

**PDF** (struk digital, e-receipt): teksnya diambil langsung dengan
[pdf.js](https://github.com/mozilla/pdf.js), tanpa OCR, jadi tidak ada salah baca.
Kalau PDF-nya hasil scan tanpa teks, halamannya digambar lalu dibaca seperti foto.

**Foto**: dibaca dengan [Tesseract.js](https://github.com/naptha/tesseract.js)
(model bahasa Indonesia). Sebelum OCR, fotonya diolah dulu
([`src/lib/ocr.js`](src/lib/ocr.js)):

1. Dipotong ke kertasnya ([`paper.js`](src/lib/paper.js)). Foto dibagi jadi blok
   kecil; blok kertas itu terang, rata, dan nyaris tak berwarna, sedangkan latar
   berbintik (karpet) atau kekuningan (meja kayu terang). Tanpa langkah ini,
   tekstur latar terbaca sebagai teks sampah di tepi baris.
2. Diperbesar, lalu dijadikan hitam-putih dengan ambang adaptif
   ([`binarize.js`](src/lib/binarize.js), metode Bradley-Roth): tiap piksel
   dibandingkan dengan sekitarnya, jadi bagian struk yang kena bayangan tetap
   terbaca.
3. Kalau hasilnya belum cocok dengan TOTAL, foto dibaca ulang dengan pengaturan
   lain (sampai 4 kali) dan yang dipakai hasil terbaik. Tiap percobaan OCR bisa
   kehilangan baris yang berbeda.
4. Kalau masih belum cocok tanpa perbaikan, setiap angka dipotong dan dibaca ulang
   dengan OCR khusus digit (`0-9 . ,`) di dua ukuran. Bacaan kedua itu tidak
   langsung menggantikan yang pertama (saat diuji, bacaan ulang kadang lebih
   buruk, misalnya `49,995` jadi `493,995`), tapi jadi pilihan untuk langkah
   pencocokan di bawah.
5. Nama menu tidak bisa dicek silang seperti angka, jadi tiap nama dipotong dan
   dibaca ulang di tiga ukuran; baris yang bacaannya masih berbeda dibaca lagi
   dengan olahan lain, sampai 6 kali. Per kata dipakai bacaan yang paling sering muncul:
   `GAD Z1 DF` (sekali) kalah dari `GAO Z1 DF` (dua kali). Sisa salah baca yang
   polanya jelas dibetulkan di `receipt.js`: satu digit di kata kapital pendek
   (`Z1` jadi `ZI`), dan `£` di awal kata (`£s Teh` jadi `Es Teh`).

Teks hasilnya dipilah oleh [`src/lib/receipt.js`](src/lib/receipt.js):

1. Baris yang diakhiri nominal dianggap menu sampai bertemu Subtotal/Harga Jual.
   Jumlah porsi dibaca dari bentuk `2 Nasi goreng`, `Es teh x4`, `2 @32.000`,
   `3 x 18.000` di baris bawahnya, kolom minimarket
   `PIATTOS SAPI PNG 68G  2  11200  22,400`, atau baris `5 @ 9,999` di atas nama
   menu (seperti guest check restoran). Baris `5 @` itu bukan menu sendiri: yang
   dipakai nominal di ujung baris menu di bawahnya, `GAO ZI DF  49,995`.
2. Nominal dalam kurung di antara menu, misalnya `VC PIATTOS ... (8,200)`, adalah
   voucher. Voucher dipotong dari menu yang namanya paling mirip, supaya
   potongannya dinikmati orang yang memakan menu itu.
3. Service, pajak (PB1/PPN), diskon, dan pembulatan dikenali dari kata kuncinya.
   Baris `PPN : DPP= ... PPN= ...` di struk minimarket hanya keterangan bahwa
   pajak sudah termasuk harga, jadi tidak ditambahkan. Kepala struk (alamat,
   telepon, NPWP, kasir) dan baris pembayaran (tunai, debit, kembali) diabaikan.
4. Persen service dan pajak dihitung dari **nominalnya**, bukan dari tulisan
   "10%". Saat diuji, OCR membaca `PB1 10%` sebagai `PB1 18x`.
5. Hasilnya dicocokkan ke TOTAL yang tercetak. Kalau belum cocok, dicoba
   perbaikan untuk salah baca yang umum: label pajak yang rusak (`PSI 105`),
   digit yang meleset (`13.059` untuk service 5% dari 261.000), subtotal yang
   salah baca, atau baris menu murah yang rusak tapi nominalnya pas menutup
   selisih. Perbaikan hanya dipakai kalau hasilnya persis sama dengan TOTAL, dan
   selalu ditampilkan ke pengguna.
6. Kalau service dan pajak terbaca sebagai persen yang bulat, subtotal bisa
   dihitung mundur dari TOTAL (yang biasanya tercetak paling jelas). Kalau setelah
   itu jumlah menu masih selisih, aplikasi menunjuk menu yang cukup diubah satu
   digit untuk menutup selisihnya, misalnya `MINERAL WATER (9.500 → 9.900?)`.
   Menunya tidak diubah otomatis; pengguna yang memastikan.
7. Kalau ada bacaan kedua, dipilih gabungan bacaan yang membuat semuanya
   konsisten (jumlah menu = subtotal, subtotal + service + pajak = TOTAL) dengan
   perubahan paling sedikit. Selain bacaan kedua, tiap menu boleh dibulatkan ke
   ratusan terdekat kalau selisihnya di bawah Rp10 (`9,901` jadi 9.900), karena
   harga menu hampir selalu bulat. Semua perubahan ditulis di panel hasil.

Restoran membulatkan service dan pajak per baris (5% dari 97.793 = 4.889,65,
dicetak 4.890), jadi hitungan dari persen bisa selisih 1 sampai 2 rupiah dari
TOTAL. Karena itu TOTAL dari struk ikut disimpan, dan selama selisihnya sekecil
itu, pembagian memakai TOTAL struk.

Siapa makan apa tetap ditandai sendiri, karena itu tidak tertulis di struk.

Bahan uji: [`docs/contoh-struk.jpg`](docs/contoh-struk.jpg) adalah foto struk
buatan yang sengaja dibuat buram dan miring. Unit test juga memakai teks OCR dari
foto struk minimarket asli (alamat, tanggal, dan nama kasir sudah diganti).

## Menjalankan

```bash
npm install
npm run dev     # http://localhost:5173/patungan/
npm test        # unit test perhitungan (termasuk 200 kasus pembulatan) dan pembaca struk
npm run build
```

Setiap push ke `main` menjalankan test, build, lalu menerbitkan hasilnya ke
GitHub Pages lewat [`.github/workflows/pages.yml`](.github/workflows/pages.yml).

## Teknologi

React 19, Vite, Tailwind CSS, Vitest, Tesseract.js, pdf.js. Tampilannya meniru nota kontan rangkap
yang biasa dibeli di toko alat tulis: tiap orang mendapat satu lembar dengan
warna kertas rangkapnya sendiri. Font: Zilla Slab untuk cetakan nota dan Courier
Prime untuk isian.
