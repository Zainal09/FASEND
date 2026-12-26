# FASEND v0.5

By Zennskyy | Claude

## Setup Supabase
Jalankan di SQL Editor, berurutan: `supabase/1-database.sql`, `2-storage.sql`, `3-blokir.sql`, `4-dibaca.sql`, `5-profil-balas.sql`.
Proyek yang sudah berjalan cukup menjalankan file yang belum pernah dijalankan.

Untuk lupa kata sandi: pasang SMTP sendiri (Authentication → SMTP), lalu isi template "Reset Password" dengan `{{ .Token }}`.

## Build
GitHub Actions membuat `FASEND.apk` setiap push ke `main` (lihat tab Actions).
