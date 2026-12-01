# SISKU Exam Ghost

Userscript (Violentmonkey / Tampermonkey) yang menahan status **"keluar layar"** pada ujian di `https://sisku.up.railway.app/`.

Situs menandai siswa "keluar layar" lewat tiga sinyal: `visibilitychange`, `blur` (+ tenggang 2 detik + `document.hasFocus()`), dan `pagehide`; lalu melaporkannya ke server via `POST /api/v1/exams/{id}/presence`. Pengawas membacanya di tab **Pantau sesi**.

Script ini memotong ketiga sinyal itu dan mengirim heartbeat sendiri, sehingga tab yang berpindah/pindah aplikasi tidak menambah `leaveCount`.

## Pasang

1. Pasang Violentmonkey atau Tampermonkey.
2. Buka [sisku-exam-ghost.user.js](https://github.com/fadheelahmadalfaiz/ghost-exam/releases/latest/download/sisku-exam-ghost.user.js) — manajer userscript akan menawarkan instalasi.
3. Buka SISKU, login, mulai ujian dengan cara normal.
4. Badge **GHOST ON** muncul di kiri bawah; klik untuk pause/resume.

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

1. Worker heartbeat dibuat dari `blob:`; CSP situs `default-src 'self'` tanpa `worker-src` kemungkinan menolaknya, lalu jatuh ke `setInterval` yang di-throttle di tab latar.
2. Urutan injeksi tak dijamin; bila `app.js` mendaftarkan listener lebih dulu, gate kalah urutan.
3. Belum ada backoff terhadap `429`; heartbeat 20 dtk sendirian ≈ 45 req/15 mnt melawan kuota 40.
4. Rewrite fetch hanya menangani `init.method` string; pemanggilan berbentuk `Request` lolos.
5. `answered` hanya menyalin body terakhir, bukan dihitung dari DOM → progres di pengawas bisa basi.
6. Cache menyimpan semua tipe respons termasuk 4xx/5xx, tanpa `Vary`; body streaming ikut dikonsumsi `clone()`.
7. `realHidden` bernilai awal `false` bila halaman dibuka saat tab sudah tersembunyi.
8. Toggle OFF tidak memulihkan getter asli; mode "normal" tidak benar-benar normal.
9. `window.onblur = null` memblokir assignment `window.onblur = fn` berikutnya.
10. `addEventListener` dibungkus fungsi baru, sehingga `removeEventListener` dengan referensi asli gagal.
11. `pageshow` (pemulihan bfcache) tidak ditangani.

## Struktur

```
sisku-exam-ghost.user.js       # sumber kanonik, selalu versi terbaru
CHANGELOG.md
README.md
scripts/release.ps1            # bump @version + commit + tag + push
.github/workflows/release.yml  # tag -> Release + asset
```

Versi lama tidak disimpan sebagai folder; ambil dari tag (`v1.0`, `v1.1`) atau tab Releases. Berkas soal terpisah untuk menyalin naskah: `sisku-exam-capture.user.js` (belum di repo ini).
