# ModeSL by Reka

Browser Android ringan berbasis WebView dengan tampilan gelap ala Safari. Paket: `com.reka.modesl` · minSdk 26 · targetSdk 35.

## Fitur
- **Tab dan sesi**: banyak tab, bilah alamat di bawah, cari di halaman, markah, riwayat.
- **Pemblokir iklan dan pelacak**: daftar domain bawaan, deteksi pola URL iklan, penyembunyian elemen iklan, serta pengecualian untuk sumber daya CAPTCHA umum.
- **Pemutar mini video** dengan kontrol jeda, volume, dan ukuran.
- **Unduhan**: daftar dan progres unduhan, termasuk unduhan yang mengikuti proxy aktif.
- **Autofill sistem** Android untuk formulir login.
- **Mode Super User (dikunci PIN)**: profil terisolasi (cookie, penyimpanan, riwayat, markah terpisah), proxy per profil, pemeriksaan IP keluar, pilihan User-Agent (bawaan, desktop Windows, iPhone).
- **Pembaruan dari dalam aplikasi**: Pengaturan → Periksa pembaruan.

## Batasan yang perlu diketahui
- Aplikasi tidak melewati CAPTCHA dan tidak memalsukan lokasi IP. Lokasi keluar ditentukan proxy yang Anda pakai. User-Agent hanya mengubah header, bukan identitas perangkat yang sebenarnya.
- Profil terisolasi memerlukan Android System WebView yang mendukung profil ganda.
- Android selalu meminta konfirmasi sebelum memasang pembaruan. Aplikasi biasa tidak dapat memasang secara senyap.

## Membangun dan merilis
Build berjalan di GitHub Actions (`.github/workflows/build.yml`).

| Pemicu | Hasil |
|---|---|
| Push ke `main` atau jalankan manual | Artefak `ModeSL-debug-apk` (dan `ModeSL-release-apk` bila secret lengkap) |
| Push tag `vX.Y.Z` | Release GitHub dengan aset `ModeSL.apk` bertanda tangan |

Untuk merilis versi baru:

```bash
git tag v2.4.0
git push origin v2.4.0
```

Nama versi diambil dari tag, dan nomor versi internal (`versionCode`) dari nomor run Actions, sehingga selalu naik.

### Secret yang diperlukan (Settings → Secrets and variables → Actions)
`MODE_SL_KEYSTORE_BASE64`, `MODE_SL_KEYSTORE_PASSWORD`, `MODE_SL_KEY_ALIAS`, `MODE_SL_KEY_PASSWORD`.

Semua rilis **harus** memakai keystore yang sama. Jika keystore berganti atau hilang, Android akan menolak pembaruan ("penguraian paket gagal") dan pengguna harus mencopot aplikasi lebih dulu. Simpan cadangan keystore di luar repo ini.

## Cara kerja pembaruan dalam aplikasi
Aplikasi membaca rilis terbaru dari GitHub, mengunduh `ModeSL.apk`, lalu memeriksa nama paket, nomor versi yang lebih baru, sertifikat penandatangan yang sama, dan checksum SHA-256 sebelum membuka installer Android.
