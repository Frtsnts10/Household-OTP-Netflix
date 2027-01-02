# Household OTP Netflix — Ringkasan

_Diperbarui 4 Desember 2026, setelah roadmap Fase 1–4 selesai._

## Apa ini
Pusat kode OTP dan link verifikasi Netflix. Pemilik akun Netflix mendaftarkan (bind) email yang dipakai Netflix. Sistem membaca inbox email itu otomatis, mengambil kode atau link dari email Netflix, lalu menampilkannya di dashboard per kategori. Anggota rumah tangga bisa melihat kode itu dengan akun mereka sendiri, tanpa tahu password siapa pun.

## Arsitektur

```
Browser ──▶ Next.js (Vercel): halaman + API routes ──▶ Firestore (Admin SDK)
                                                             ▲      │
Cloud Functions (Firebase):                                  │      │ trigger
  checkEmails  tiap 1 menit: baca semua inbox via IMAP ──────┤      ▼
  syncNow      "Cek Sekarang": baca inbox 1 user ────────────┘  householdotp_sync_requests
       └──▶ Telegram Bot API (notifikasi OTP baru, opsional)
```

| Bagian | Teknologi |
|---|---|
| Web | Next.js 16.5, React 19.3, Velune UI (komponen), Tailwind CSS 4 (layout), framer-motion |
| Login | next-auth (username + password, sesi JWT), 2FA TOTP opsional |
| Database | Firestore, hanya diakses dari server lewat Admin SDK (`firestore.rules` menolak akses browser) |
| Pembaca email | Cloud Functions (Node 22, firebase-functions 7, firebase-admin 14), imapflow + mailparser, parser per layanan di `functions/parsers/` |
| Tooling | ESLint 10, TypeScript 6.0, `node:test`, Playwright, Firestore emulator, GitHub Actions |

## Fitur
- **Akun:** registrasi, login, 2FA lewat aplikasi authenticator, ubah username/password.
- **Email (IMAP):** bind email dengan app password (dicek dengan login IMAP sungguhan). Ada status sinkronisasi per email, dan **Perbarui App Password** jika login gagal.
- **Dashboard:**
  - OTP per kategori (Household, Login, Verifikasi, Ubah Email, Reset Password)
  - tombol salin
  - **Cek Sekarang** (sinkronisasi manual, 1x per menit)
  - peringatan jika ada inbox bermasalah
- **Rumah tangga:**
  - pemilik membuat kode undangan (sekali pakai, 7 hari) atau link `/register?invite=KODE`
  - anggota melihat OTP pemilik, hanya baca, dan hanya kategori yang dibagikan pemilik
  - pemilik bisa mengeluarkan anggota kapan saja
- **Notifikasi Telegram:** OTP baru dikirim ke chat atau grup keluarga lewat bot milik user sendiri.
- **Riwayat akses:** pemilik melihat siapa yang menyalin kode atau membuka link (disimpan 90 hari).

## Alur data
1. User bind email → `householdotp_emails` (password IMAP terenkripsi, plus status sinkronisasi).
2. `checkEmails` (tiap menit) atau `syncNow` (dipicu tombol) membuka email yang belum dibaca. Untuk email dari Netflix:
   - kategori ditentukan dari subjeknya
   - kode 4–6 digit atau link disimpan ke `netflix_otps`, berlaku 24 jam
   - duplikat dalam 2 jam dilewati
   - email ditandai sudah dibaca
   - OTP dikirim ke Telegram user yang mengaktifkan kategorinya
3. Dashboard memanggil `/api/otps` tiap 10 detik. Di antara reload penuh tiap menit, hanya OTP baru yang diminta (`?since=`). Polling berhenti saat tab browser tidak aktif.

## Koleksi Firestore

| Koleksi | Isi | TTL (`expiresAt`) |
|---|---|---|
| `householdotp_users` | akun, hash password, 2FA, preferensi, `household_owner_id`, `member_categories`, `telegram` | – |
| `householdotp_emails` | email + password IMAP terenkripsi + status sinkronisasi | – |
| `netflix_otps` | OTP yang tertangkap | 24 jam |
| `householdotp_invites` | kode undangan rumah tangga | 7 hari |
| `householdotp_sync_requests` | permintaan "Cek Sekarang" per pemilik inbox | – |
| `householdotp_audit` | riwayat salin kode / buka link | 90 hari |
| `auth_rate_limits` | penghitung batas percobaan (IP/username di-hash) | sesuai jendela |

## Desain keamanan
- **Sesi sebagai sumber identitas:** semua API mengambil identitas dari sesi login, tidak pernah dari `userId` yang dikirim browser. Akses ke data user lain ditolak (403/404, sama untuk "tidak ada" dan "bukan milikmu").
- **Penyimpanan rahasia:**
  - password login: **bcrypt**
  - password IMAP dan token bot Telegram: **AES-256-GCM** (`enc:v2:<id kunci>:...`), mendukung **rotasi kunci**, dan tidak pernah dikirim ke browser
- **Batas percobaan:**
  - login: 5x gagal / 15 menit per IP+username
  - verifikasi 2FA: 5x / 15 menit
  - registrasi: 3x / jam per IP
  - kode undangan salah: 5x / 15 menit
- **Inbox dijeda** setelah 5x login IMAP gagal berturut-turut (dicoba lagi 1x per jam), supaya akun tidak diblokir provider email.
- **Anggota rumah tangga** tidak bisa menambah email, membuat undangan, mengubah pengaturan pemilik, atau melihat riwayat akses.

## Konfigurasi (environment variables)

| Variabel | Di mana | Keterangan |
|---|---|---|
| `NEXTAUTH_SECRET` | Vercel | acak, dari `openssl rand -base64 32`. **Jangan** pakai contoh lama di README |
| `NEXTAUTH_URL` | Vercel | URL aplikasi |
| `IMAP_ENCRYPTION_KEY` | Vercel **dan** secret Firebase Functions | nilai sama di keduanya; boleh `BARU,LAMA` saat rotasi kunci |
| `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` | Vercel | service account Firebase Admin |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | Vercel | project ID Firebase (SDK client Firebase sudah dihapus; `NEXT_PUBLIC_FIREBASE_*` lain boleh dihapus) |
| `TELEGRAM_API_BASE` | hanya untuk test | menimpa alamat API Telegram (dipakai test e2e) |

`BACKEND_API_KEY` tidak dipakai lagi.

## Deploy
```bash
# Web: Vercel, Root Directory = app, deploy otomatis dari main.

# Backend (sekali setelah perubahan functions/rules/index):
firebase functions:secrets:set IMAP_ENCRYPTION_KEY
firebase deploy --only functions,firestore:rules,firestore:indexes

# TTL (sekali saja):
for c in auth_rate_limits netflix_otps householdotp_invites householdotp_audit; do
  gcloud firestore fields ttls update expiresAt --collection-group=$c --enable-ttl
done

# Data lama (sekali saja, lihat README):
cd functions && node scripts/migrate-legacy-data.js            # laporan dulu
```

## Testing dan CI
GitHub Actions (`.github/workflows/ci.yml`) menjalankan semua ini di setiap PR:

| Bagian | Pengecekan |
|---|---|
| app | lint, typecheck, unit test, build, 47 test e2e (API, rate limit, rumah tangga, Telegram, browser Playwright) di atas Firestore emulator |
| functions | 20 unit test (parser, enkripsi, health, notifikasi) dan 13 test emulator (function, `syncNow`, skrip migrasi dan rotasi kunci) |

## Yang belum dikerjakan
- **TypeScript 7:** diblokir oleh `typescript-eslint`, yang baru mendukung `< 6.1`. Lihat README.
- **ESLint 10:** dipasang lewat `overrides`, karena plugin bawaan `eslint-config-next` belum mencantumkan ESLint 10. Hapus override itu setelah mereka mendukungnya.
