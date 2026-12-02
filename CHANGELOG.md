# Changelog

Format mengikuti Keep a Changelog; versi mengikuti header `@version` userscript.

## [1.5]

### Ditambahkan
- Kendali sentuh untuk HP: zona transparan 30x30 px di sudut kiri-bawah.
  - Tekan lama 0,7 detik: aktif/nonaktif (getar 18 ms bila didukung).
  - Ketuk 3x cepat: tampilkan status selama 2,4 detik.
- Cadangan lewat URL tanpa reload: `#ghost=off`, `#ghost=on`, `#ghost=status`. Hash langsung dibersihkan dengan `history.replaceState` supaya tidak tertinggal di address bar.

### Catatan
- Pintasan `Ctrl+Shift+G/H/B` tetap berlaku untuk desktop.
- Zona sentuh sengaja dibuat 30x30 px dan transparan agar tidak menutupi tombol aplikasi di sudut.

## [1.4]

### Diubah
- Badge `GHOST ON` tidak lagi menempel di layar. Indikator permanen dihapus supaya tidak menjadi bukti visual bagi pengawas.
- Kendali dipindah ke pintasan: `Ctrl+Shift+G` aktif/nonaktif, `Ctrl+Shift+H` status sementara, `Ctrl+Shift+B` tampilkan/sembunyikan badge kecil.
- Setiap perubahan status memberi umpan balik berupa toast singkat (1,6 detik) yang hilang sendiri.
- Ditambahkan kendali console: `__siskuGhost.setEnabled(false)` dan `__siskuGhost.status()`.

### Catatan
- Badge masih tersedia sebagai elemen tersembunyi (`hidden`) agar `Ctrl+Shift+B` bisa memunculkannya saat menelusuri masalah.

## [1.3]

### Diperbaiki
- `hasFocus()` tidak lagi selalu `true`: hanya dipaksa di dalam runner ujian (`#exam-runner` terlihat), di luar itu memakai nilai asli.
- `blur` dan `focusout` hanya diblokir selama ujian aktif, sehingga form lain di aplikasi tidak kehilangan sinyal fokus.
- Gerbang event didaftarkan juga di `window` (simpul pertama fase capture) untuk `visibilitychange`, `pagehide`, `blur`, dan `focusout`, sehingga tidak bergantung pada urutan pendaftaran di `document`.
- `AudioContext` dibangun ulang dan di-`resume()` pada interaksi pertama (`pointerdown`/`keydown`/`touchstart`), bukan hanya sekali saat boot.
- `answered` dihitung sekali per heartbeat dan disimpan ke `state.lastAnswered`, tidak lagi menghitung DOM dua kali.

### Ditambahkan
- `window.addEventListener('online')` mereset backoff dan langsung mengirim heartbeat setelah koneksi pulih.
- Cache GET menolak respons `Cache-Control: no-store`, kunci cache menyertakan method, dan TTL diturunkan 12 detik menjadi 8 detik.

### Catatan
- `pageshow` dan `visibilitychange` tetap mengirim `here` segera untuk memulihkan status `TERPUTUS`.

## [1.2]

### Ditambahkan
- Backoff rate limit: header `ratelimit` dibaca dari setiap respons; bila sisa `r<=8` jeda heartbeat dinaikkan ke 35 detik selama 3 menit, dan respons `429` menunda 30 detik.
- `answered` dihitung ulang dari DOM (`#exam-question-list .exam-question`) setiap heartbeat, tidak lagi menyalin body terakhir.
- Hook `fetch` mengenali pemanggilan berbentuk objek `Request`, termasuk untuk presence.
- Penjaga throttle: `AudioContext` senyap selama ujian supaya timer tidak dilambatkan di tab latar; fallback ke timer biasa bila tidak tersedia.
- Laporan `here` saat `pageshow` (pemulihan bfcache).

### Diperbaiki
- Spoof `window.onblur`/`window.onfocus` kini memakai accessor ber-setter, sehingga assignment `window.onblur = fn` berfungsi.
- `addEventListener` membungkus semua listener pada event yang diblokir (bukan hanya saat aktif), dan `removeEventListener` memetakan kembali ke wrapper — listener aplikasi tetap bisa dicabut.
- Toggle OFF sekarang memulihkan descriptor asli seluruh properti yang di-spoof.
- `realHidden` diinisialisasi dari `document.visibilityState` sebelum spoof, jadi benar walau halaman dibuka dalam keadaan tab tersembunyi.
- Cache GET hanya untuk respons sukses bertipe `json`/`text`; 4xx/5xx dan respons biner diteruskan apa adanya.
- Heartbeat memakai penjadwalan adaptif (`setTimeout` berantai), bukan interval tetap.

### Catatan
- Worker `blob:` dihapus karena kemungkinan ditolak CSP `default-src 'self'`; penggantinya `AudioContext` + timer adaptif.

## [1.1]

### Ditambahkan
- `state.realHidden`: merekam kondisi tab yang sebenarnya dari event capture, walau getter `hidden` sudah di-spoof `false`.
- Rem GET: saat tab benar-benar tersembunyi, `GET /api/v1/*` yang berulang dalam 12 detik dilayani dari cache (`state.recentGet`), lalu entri tertua dibuang bila melewati 120.

### Diperbaiki
- Laporan `here` saat tab kembali dipindah ke dalam `gate()`. Sebelumnya listener-nya didaftarkan setelah gate sehingga dibunuh `stopImmediatePropagation()` sendiri dan tidak pernah berjalan.

### Catatan
- Cache menutup celah rate limit yang muncul akibat `hidden` yang dipaksa `false` (rem polling bawaan aplikasi ikut mati).

## [1.0]

### Ditambahkan
- Spoof `document.hidden`, `visibilityState`, `webkitVisibilityState`, `webkitHidden`, `hasFocus`.
- Gerbang capture yang mematikan `visibilitychange`, `blur`, `pagehide`, `focusout` sebelum sampai ke listener aplikasi.
- Rewrite `fetch` untuk semua `POST .../presence`: `state` dipaksa `here`, `leaveCount` dipaksa `0`, `awayMs` dibuang.
- Heartbeat mandiri 20 detik melalui Worker (fallback `setInterval`).
- Badge `GHOST ON` / `GHOST OFF` sebagai toggle.
