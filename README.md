# ModeSL by Reka

Versi web React + TypeScript + Vite dari browser ModeSL by Reka (ditulis ulang dari proyek Android asli).

## Fitur yang dipindahkan
- **Tampilan gelap ala Safari**: bilah alamat pil di bawah, tombol `aA`, ikon kunci, tombol muat ulang/hentikan, bilah navigasi bawah, dan halaman awal **Favorit** dengan **Laporan privasi**.
- **Manajemen tab & sesi**: grid tab per profil dengan penanda tab aktif, tambah/tutup tab, dan penyimpanan sesi di `localStorage`.
- **Pemblokir iklan & pelacak**: daftar domain awal ModeSL, deteksi pola URL iklan, daftar pengecualian CAPTCHA umum, penyembunyian elemen iklan, dan pembaruan daftar melalui server.
- **Aturan akses otomatis**: aturan per situs (`Otomatis`, `Proxy`, `Langsung`) dengan deteksi kode HTTP blokir (403/406/451) dan halaman blokir ISP.
- **Ekstensi skrip pengguna**: 4 skrip bawaan, editor skrip kustom, serta pencarian dan pemasangan skrip dari Greasy Fork dengan peringatan kompatibilitas `GM_*`.
- **Aksesibilitas & utilitas**: ukuran teks 50–300%, zoom paksa, kontras tinggi, jarak teks lega, tampilan pembaca (Reader Mode), bacakan halaman (Web Speech API), dan cari di halaman.
- **Perpustakaan**: Markah, Riwayat, dan daftar Unduhan per profil.
- **Mode Super User (dikunci PIN)**: hash PIN SHA-256 lokal, beberapa profil penyimpanan terpisah, pilihan User-Agent, preset proxy, pemeriksaan IP keluar (`ipapi.co`), catatan permintaan memori, dan pemeriksaan rilis GitHub terbaru.

## Menjalankan secara lokal
```bash
npm install
npm run dev
```

Aplikasi berjalan di port `3000` (`http://0.0.0.0:3000`).

## Keterbatasan di lingkungan web
- Browser web tidak dapat membuat terowongan SOCKS5/ORBOT lokal langsung, mengelola installer APK Android, atau membaca/mengubah file APK bertanda tangan; penerbitan `.apk` Android tetap dilakukan lewat GitHub Actions di repositori Android asli dengan empat secret keystore (`MODE_SL_KEYSTORE_BASE64`, `MODE_SL_KEYSTORE_PASSWORD`, `MODE_SL_KEY_ALIAS`, `MODE_SL_KEY_PASSWORD`).
- Pratinjau halaman web dimuat melalui endpoint server `/api/page` di dalam `iframe` terisolasi (tanpa `allow-same-origin`).
- Fitur tidak melewati CAPTCHA secara otomatis maupun memalsukan lokasi IP/perangkat secara mutlak.
