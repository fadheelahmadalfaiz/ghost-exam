# SISKU Exam Ghost

Userscript (Violentmonkey / Tampermonkey) yang menahan status **"keluar layar"** pada ujian di `https://sisku.up.railway.app/`.

Situs menandai siswa "keluar layar" lewat tiga sinyal: `visibilitychange`, `blur` (+ tenggang 2 detik + `document.hasFocus()`), dan `pagehide`; lalu melaporkannya ke server via `POST /api/v1/exams/{id}/presence`. Pengawas membacanya di tab **Pantau sesi**.

Script ini memotong ketiga sinyal itu dan mengirim heartbeat sendiri, sehingga tab yang berpindah/pindah aplikasi tidak menambah `leaveCount`.

## Pasang

1. Pasang Violentmonkey atau Tampermonkey.
2. Buka [sisku-exam-ghost.user.js](https://github.com/fadheelahmadalfaiz/ghost-exam/releases/latest/download/sisku-exam-ghost.user.js) — manajer userscript akan menawarkan instalasi.
3. Buka SISKU, login, mulai ujian dengan cara normal.
4. Tidak ada badge di layar. Kendali:

   **Desktop**
   - `Ctrl+Shift+G` — aktif/nonaktif (muncul toast singkat)
   - `Ctrl+Shift+H` — tampilkan status sebentar
   - `Ctrl+Shift+B` — tampilkan/sembunyikan badge kecil
   - Console — `__siskuGhost.setEnabled(false)`, `__siskuGhost.status()`

   **HP (tanpa keyboard)**
   - Tekan lama **sudut kiri-bawah** 0,7 detik — aktif/nonaktif
   - Ketuk 3x cepat di titik yang sama — status
   - URL: `#ghost=off`, `#ghost=on`, `#ghost=status`

Pasang sekali saja. Pembaruan berikutnya otomatis lewat `@updateURL` (Tampermonkey memeriksa sekali sehari secara default, Violentmonkey lebih sering).

Urutan wajib: halaman ujian harus sudah di-start normal lebih dulu, supaya `sessionId` presence terekam.

## Peringatan

- Ini mitigasi, bukan jaminan. Server tetap punya fase `TERPUTUS` (kuning) yang terpicu heartbeat basi, dan pengumpulan jawaban tetap berjalan sesuai `durasi`/`closesAt`.
- Semua deteksi asli bergantung pada JavaScript di perangkat siswa.

## Versi

| Versi | Isi |
| --- | --- |
| v1.0 | Spoof `hidden`/`visibilityState`/`hasFocus`, blok listener pemicu, rewrite fetch presence, heartbeat 20 dtk, badge toggle |
| v1.1 | Tambah pelacakan kondisi tab asli (`realHidden`) + cache GET 12 dtk saat tab tersembunyi; pindahkan lapor "kembali" ke dalam gate |
| v1.2 | Backoff rate limit, `answered` dari DOM, dukungan `Request`, penjaga throttle `AudioContext`, `pageshow`, pemulihan spoof saat OFF, perkakas rilis |
| v1.3 | Spoof `hasFocus` dibatasi ke runner ujian, `blur`/`focusout` hanya diblokir saat ujian, gerbang ganda di `window`, resume audio saat interaksi, pemulihan koneksi `online`, cache 8 dtk + hormati `no-store` |
| v1.4 | Indikator tidak lagi menempel di layar; kendali lewat pintasan `Ctrl+Shift+G/H/B` dan console; badge kecil hanya jika diminta |
| v1.5 | Kendali sentuh untuk HP: tekan lama sudut kiri-bawah (ON/OFF), ketuk 3x (status), plus perintah URL `#ghost=off/on/status` |

File rilis ada di root (`sisku-exam-ghost.user.js`) dan itulah yang dipakai `@updateURL`; folder `v*/` menyimpan arsip per versi.

Lihat `CHANGELOG.md` untuk detail per versi, dan tab [Releases](https://github.com/fadheelahmadalfaiz/ghost-exam/releases) untuk berkas tiap versi.

## Rilis

Rilis = tag Git. Workflow `release.yml` memvalidasi tag terhadap `@version`, mengambil catatan dari `CHANGELOG.md`, lalu menerbitkan Release dengan `.user.js` terlampir.

```powershell
# 1. tambahkan bagian '## [1.2]' di CHANGELOG.md
# 2. jalankan
.\scripts\release.ps1 1.2
```

Script menaikkan `@version`, commit, tag `v1.2`, lalu push commit + tag. Tag yang terkirim memicu workflow.

URL yang dipakai manajer userscript:

| Keperluan | URL |
| --- | --- |
| Install & auto-update | `releases/latest/download/sisku-exam-ghost.user.js` |
| Versi terkunci (debug) | `releases/download/v1.1/sisku-exam-ghost.user.js` |
| Commit terbaru di `main` | `raw.githubusercontent.com/.../main/sisku-exam-ghost.user.js` |

`latest` hanya bergerak saat Release terbit, jadi commit rusak di `main` tidak pernah sampai ke pemasangan otomatis. Jangan mengarahkan `@updateURL` ke `main` — itu menjadikan setiap commit sebagai rilis.

## Celah yang diketahui (belum ditangani)

1. Urutan injeksi masih bisa kalah bila ada skrip lain yang mendaftarkan listener di `window` fase capture lebih dulu; gate tidak bisa mencabut listener yang sudah ada.
2. Penjaga throttle memakai `AudioContext`, yang di Chromium baru berjalan setelah satu interaksi pengguna (klik/ketikan). Tanpa interaksi, timer bisa tetap dilambatkan di tab latar.
3. Kalau jaringan putus atau perangkat tidur, server tetap menandai `TERPUTUS`; laporan baru terkirim setelah koneksi/perangkat bangun.
4. Saat tab tersembunyi, GET bertipe json/text masih bisa basi sampai 8 detik (respons 4xx/5xx dan `no-store` dikecualikan).
5. `document.visibilityState` yang selalu `visible` bisa membuat polling internal aplikasi berjalan lebih rajin dari seharusnya; rem GET meredam, bukan menghilangkan.

## Struktur

```
sisku-exam-ghost.user.js       # sumber kanonik, selalu versi terbaru
CHANGELOG.md
README.md
scripts/release.ps1            # bump @version + commit + tag + push
.github/workflows/release.yml  # tag -> Release + asset
v1.0/ v1.2/                    # arsip per versi (tidak dirilis, hanya rujukan)
```

Versi lama diambil dari tag (`v1.0`, `v1.1`) atau tab Releases. Folder `v*/` hanya arsip lokal untuk membandingkan perubahan dan tidak perlu di-commit. Berkas soal terpisah untuk menyalin naskah: `sisku-exam-capture.user.js` (belum di repo ini).
