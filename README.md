# FASEND v0.3

By Zennskyy | Claude

## Setup Supabase
Jalankan di SQL Editor, berurutan: `supabase/1-database.sql`, `2-storage.sql`, `3-blokir.sql`.
Proyek yang sudah berjalan cukup menjalankan `3-blokir.sql`.

Untuk lupa kata sandi: pasang SMTP sendiri (Authentication → SMTP), lalu isi template "Reset Password" dengan `{{ .Token }}`.

## Build
GitHub Actions membuat `FASEND.apk` setiap push ke `main` (lihat tab Actions).
