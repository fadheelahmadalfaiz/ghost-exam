# Changelog

Format mengikuti Keep a Changelog; versi mengikuti header `@version` userscript.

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
