# ModeSL by Reka 2.1

Browser Android bergaya Safari: tab, bilah alamat di bawah, halaman awal Favorit, akses situs terblokir otomatis, ekstensi skrip, dan fitur aksesibilitas.

## Build
**Android Studio:** buka folder ini, tunggu Gradle sync, Build > Build APK(s).
**Tanpa komputer:** unggah ke GitHub, tab Actions > "Build ModeSL APK" > unduh artifact `ModeSL-debug-apk`.

## Akses situs otomatis
ModeSL memuat situs langsung. Jika gagal seperti diblokir (DNS gagal, koneksi direset, sertifikat palsu, atau halaman blokir ISP), ModeSL mencoba ulang lewat proxy lalu mengingat situs itu. Kunjungan berikutnya langsung lewat proxy, tanpa campur tangan Anda.

Syarat: ada proxy yang berjalan. Atur sekali di Pengaturan > Akses otomatis > Alamat proxy.
- Orbot: `socks5://127.0.0.1:9050` (bawaan)
- Cloudflare WARP mode proxy: `socks5://127.0.0.1:40000`
- V2Ray/Clash lokal: `socks5://127.0.0.1:10808`

Per situs bisa diatur manual lewat tombol aA > Aturan akses situs: Otomatis, Selalu proxy, Selalu langsung. Bila proxy mati, halaman tidak dimuat (tidak jatuh ke IP asli). WebRTC dimatikan saat rute proxy aktif, dan unduhan lewat proxy dikerjakan sendiri agar IP tidak bocor.

## Tampilan ala Safari
Bilah alamat berbentuk pil di bawah dengan tombol aA, ikon kunci, dan muat ulang. Toolbar: kembali, maju, bagikan, markah/riwayat, tab. Pindah tab dengan grid kartu bergambar mini. Halaman awal berisi Favorit dan Laporan Privasi. Tarik ke bawah untuk muat ulang. Tahan tombol tab untuk tab baru. Tahan tautan atau gambar untuk menu. Tema terang/gelap mengikuti sistem.

## Ekstensi
Ekstensi berupa skrip pengguna (JavaScript) per situs, mirip Tampermonkey. Bawaan: sembunyikan kotak iklan, aktifkan salin teks, mode gelap paksa, sembunyikan banner mengambang. Tambah milik sendiri di aA > Ekstensi. Ekstensi Chrome/Firefox (.crx/.xpi) tidak bisa dipasang karena Android WebView tidak mendukungnya.

## Aksesibilitas
Ukuran teks 50-300%, zoom paksa di semua situs, kontras tinggi, jarak teks lega, mode gelap halaman, tampilan pembaca, bacakan halaman (text-to-speech), cari di halaman, semua tombol punya deskripsi untuk TalkBack dan area sentuh minimal 48dp.

## Mode Super User
Setelah PIN benar, ModeSL membuka pemilih profil browser. Setiap profil memiliki cookie, penyimpanan situs, riwayat, dan markah terpisah. Profil-profil tetap berada dalam browser yang sama; tautan web tidak dialihkan ke aplikasi lain. Tautan `tel:`, `mailto:`, dan `sms:` tidak dibuka dari mode ini. Pengaturan aksesibilitas browser tetap tersedia.

Profil terisolasi memerlukan Android System WebView yang mendukung profil multipel. Saat profil dibuka, ModeSL memakai proxy yang dikonfigurasi untuk semua situs dan memeriksa IP keluarnya melalui `ipapi.co`; layanan tersebut menerima permintaan IP/lokasi melalui proxy. Lokasi IP hanyalah perkiraan dan tidak mengubah GPS. Situs tetap tunduk pada dukungan WebView, koneksi, dan kebijakan situs.

## Video mini
Saat video HTML mulai diputar, ModeSL mengecilkannya menjadi pemutar mengambang di dalam halaman dengan kontrol jeda, volume, ubah ukuran, dan tutup/kembalikan ukuran. Kontrol berjalan di halaman yang sama tanpa polling berkala. Pengalihan yang terdeteksi sebagai iklan diblokir agar tidak mengganti halaman video; CAPTCHA tetap dapat dimuat dan harus diselesaikan secara normal.

## Unduhan dan autofill
Daftar unduhan tersedia di Perpustakaan > Unduhan; unduhan langsung memakai pengelola Android untuk progres, notifikasi, pembukaan file, dan pemulihan otomatis setelah jeda jaringan. Unduhan lewat proxy dicatat per profil dan dapat dilanjutkan dari file sementara jika server mendukung HTTP Range.

ModeSL dapat mengizinkan autofill sandi dari penyedia Android yang dipilih pengguna. ModeSL tidak menyimpan atau membaca sandi; cakupan antarprofil mengikuti penyedia autofill sistem.

## Pembaruan aplikasi
Pilih Pengaturan > Periksa pembaruan aplikasi. ModeSL memeriksa GitHub Releases dan memverifikasi package ID, versi, serta sertifikat penandatangan sebelum membuka penginstal Android. Android tetap meminta konfirmasi instalasi; instalasi diam-diam tidak diizinkan aplikasi biasa.

Untuk menerbitkan pembaruan, buka Settings repo > Secrets and variables > Actions dan tambahkan secrets `MODE_SL_KEYSTORE_BASE64` (file keystore dalam Base64), `MODE_SL_KEYSTORE_PASSWORD`, `MODE_SL_KEY_ALIAS`, dan `MODE_SL_KEY_PASSWORD` menggunakan keystore yang sama dengan versi terpasang. Lalu dorong tag versi seperti `v2.2.0`; workflow membuat rilis dengan aset `ModeSL.apk` dan menaikkan version code otomatis. Jangan bagikan atau commit file keystore maupun kata sandinya. Tanpa sertifikat yang sama, Android mengharuskan aplikasi lama dicopot sebelum memasang APK baru.

## Privasi
Iklan dan pelacak diblokir otomatis lewat daftar domain, deteksi pola URL iklan, serta penyembunyian elemen iklan yang muncul dinamis. Daftar domain bisa diperbarui dari Pengaturan. HTTPS-only, Do Not Track + Global Privacy Control, cookie pihak ketiga ditolak, lokasi/kamera/mikrofon selalu ditolak, pop-up tanpa interaksi diblokir.

## Belum ada
Tab privat terpisah (WebView tidak mengisolasi cookie per tab), sinkronisasi, brankas sandi bawaan, API GM_* untuk skrip.

## Deteksi blokir otomatis (v2.1)
Selain DNS gagal / koneksi direset / sertifikat palsu, kini juga dikenali:
- Kode HTTP 403, 406, 451 pada halaman utama.
- Loop pengalihan (redirect loop) dan galat autentikasi proxy.
- Halaman blokir ISP/pemerintah (nama host dan teks halaman pendek, mis. "Internet Positif", "Komdigi").
- Koneksi menggantung tanpa kemajuan selama 15 detik (pemblokiran diam-diam).
- Bila lewat proxy hasilnya tetap halaman blokir/403, situs tidak diingat sebagai "butuh proxy".

## Perubahan v2.1.0
- Tampilan selalu gelap (mode terang dihapus); halaman web digelapkan otomatis.
- Cari ekstensi gratis dari Greasy Fork (kata kunci atau khusus situs yang sedang dibuka), dengan peringatan kompatibilitas sebelum dipasang.
- Pengaturan → Pengembang: Mode Pengembang dikunci PIN lokal (User-Agent, preset proxy, cache, debug USB, catatan permintaan).
- Ikon baru: kompas orisinal dengan tulisan "Reka".
- Keamanan dan hemat RAM: Penelusuran Aman Google mati bawaan, hapus data saat keluar (opsional), jeda halaman di latar belakang, bersihkan cache saat memori menipis, tanpa autoplay media.

## Perubahan v2.2.1
- Tab di latar belakang tidak dijeda lagi; berpindah tab atau meminimalkan aplikasi tidak memutus koneksi.
- Rute proxy tidak diubah saat berpindah tab.
- Mode gelap permanen: tanpa pilihan terang, halaman web selalu digelapkan.
