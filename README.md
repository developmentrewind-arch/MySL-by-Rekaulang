# ModeSL by Reka

Browser web ringan berbasis React + Express dengan tampilan gelap ala Safari.

## Fitur
- **Tab dan sesi**: banyak tab, pratinjau grid tab, bilah alamat di bawah, cari di halaman, markah, riwayat.
- **Pemblokir iklan dan pelacak**: daftar domain bawaan (`public/blocklist.txt`), deteksi pola URL iklan, penyembunyian elemen iklan, pembaruan daftar blokir, serta pengecualian untuk sumber daya CAPTCHA umum.
- **Pemutar mini video** dengan kontrol jeda, volume, dan ukuran.
- **Unduhan**: daftar dan progres unduhan melalui pengelola unduhan ModeSL.
- **Tampilan pembaca & Bacakan halaman**: ekstraksi artikel untuk mode baca dan Text-to-Speech via Web Speech API.
- **Ekstensi skrip pengguna**: 4 ekstensi bawaan, editor skrip kustom, serta pencarian & pemasangan skrip dari Greasy Fork.
- **Akses otomatis & Mode Super User (dikunci PIN)**: aturan akses per situs (`Otomatis`, `Proxy`, `Langsung`), profil terisolasi (markah, riwayat, unduhan terpisah), pemeriksaan konektivitas proxy dan IP keluar, serta pilihan User-Agent.
- **Proxy otomatis** (bawaan, tanpa konfigurasi): mencoba proxy lokal yang sedang berjalan (Orbot, Cloudflare WARP mode proxy, Clash/V2Ray) lebih dulu; bila tidak ada, mencari dan menguji proxy gratis publik, dan hanya memakainya untuk situs HTTPS. Bisa diganti ke alamat manual di Pengaturan → Alamat proxy.
- **Proxy di APK Android**: permintaan halaman dan resource WebView mengikuti proxy SOCKS atau HTTP yang dipilih. Mode wajib proxy tidak beralih diam-diam ke koneksi langsung.

## Pengembangan & Build

```bash
npm install
npm run dev
```

Untuk build produksi:

```bash
npm run build
npm start
```

## Batasan
- APK meneruskan trafik halaman ke proxy SOCKS/HTTP tanpa autentikasi yang berjalan di perangkat. Proxy HTTPS dan proxy dengan kredensial belum didukung oleh bridge Android.
- Build web belum meneruskan trafik melalui proxy; bridge proxy ini aktif pada APK Android.
- Penjelajahan memakai `iframe` terisolasi (`sandbox`); situs yang mewajibkan autentikasi lintas-domain penuh atau skrip kompleks mungkin memiliki keterbatasan.
