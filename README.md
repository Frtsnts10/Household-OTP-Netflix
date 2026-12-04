# Household OTP Center
# Household OTP (Firebase Edition)

Aplikasi pintar untuk menangkap OTP Netflix dari Email (IMAP) secara otomatis dan menampilkannya di Dashboard Web.
Versi ini telah di-upgrade ke Arsitektur **Full Serverless** menggunakan Next.js App Router dan Firebase.

## 🚀 Fitur Utama
1. **Cron Job Otomatis:** Menarik email dari Netflix setiap 1 menit via IMAP (Cloud Scheduler).
2. **Dashboard Real-time:** Menampilkan OTP langsung dari Firestore.
3. **Multi-User (Role-Based):** Dukungan admin dan user biasa (Household Only).
4. **Keamanan Ekstra:** Login menggunakan 2FA (Google Authenticator).
5. **Zero Maintenance Server:** Menggunakan Firebase dan Vercel (Gratis).

---

## 🛠️ Persiapan & Instalasi

### 1. Kloning & Install
```bash
git clone https://github.com/Frtsnts10/Household-OTP-Netflix.git
cd Household-OTP-Netflix
npm run install:all
```

### 2. Setup Firebase (Wajib)
Aplikasi ini membutuhkan proyek Firebase pada **Paket Blaze** (Pay as you go).
1. Buat proyek di [Firebase Console](https://console.firebase.google.com).
2. Aktifkan **Firestore Database**.
3. *Upgrade* ke paket Blaze (Gratis hingga batas wajar).

#### Konfigurasi Frontend (Web)
Buat file `app/.env` dan masukkan data rahasia berikut:
```env
# Wajib acak dan rahasia. Buat dengan: openssl rand -base64 32
# Siapa pun yang tahu nilai ini bisa memalsukan sesi login user mana pun.
NEXTAUTH_SECRET="..."
NEXTAUTH_URL=http://localhost:3001

# Kunci enkripsi password IMAP (32 byte, base64). Buat dengan: openssl rand -base64 32
# Nilainya harus sama dengan secret IMAP_ENCRYPTION_KEY di Cloud Functions (lihat di bawah).
# Untuk mengganti kunci, jangan langsung ditimpa: ikuti "Rotasi Kunci Enkripsi" di bawah.
IMAP_ENCRYPTION_KEY="..."

# Firebase Admin (server). Dari Project Settings -> Service accounts -> Generate new private key.
# Untuk lokal, cukup simpan file itu sebagai app/serviceAccountKey.json (jangan di-commit).
FIREBASE_CLIENT_EMAIL="..."
FIREBASE_PRIVATE_KEY="..."

# Firebase Client Configuration (Didapat dari Project Settings -> Web App)
NEXT_PUBLIC_FIREBASE_API_KEY="..."
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN="..."
NEXT_PUBLIC_FIREBASE_PROJECT_ID="..."
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET="..."
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID="..."
NEXT_PUBLIC_FIREBASE_APP_ID="..."
```

#### Setup Firebase CLI & Deploy Backend
Untuk menjalankan Cron Job penarik OTP, Anda harus men-*deploy* foldernya ke Cloud Functions:
```bash
firebase login
firebase use --add # (pilih proyek Anda)
firebase functions:secrets:set IMAP_ENCRYPTION_KEY # isi dengan nilai yang sama seperti di app/.env
firebase deploy --only functions,firestore:rules,firestore:indexes
```
`firestore:rules` mengunci database dari akses langsung browser; semua akses lewat server.

Aktifkan TTL (sekali saja) agar dokumen kedaluwarsa dihapus otomatis oleh Firestore:
```bash
gcloud firestore fields ttls update expiresAt --collection-group=auth_rate_limits --enable-ttl
gcloud firestore fields ttls update expiresAt --collection-group=netflix_otps --enable-ttl
```
OTP disimpan dengan `expiresAt` = 24 jam setelah diterima, dan disembunyikan dari dashboard setelah itu.

#### Migrasi Data Lama (sekali saja, sebelum deploy functions)
Function tidak lagi membaca koleksi lama `email_accounts`. Pindahkan isinya dulu, dan beri `expiresAt` pada OTP lama:
```bash
cd functions
export GOOGLE_APPLICATION_CREDENTIALS=../app/serviceAccountKey.json
export IMAP_ENCRYPTION_KEY="..."   # sama dengan di app
node scripts/migrate-legacy-data.js                           # laporan saja, tidak mengubah apa pun
node scripts/migrate-legacy-data.js --apply                   # jalankan perubahan
node scripts/migrate-legacy-data.js --apply --delete-legacy   # hapus email_accounts setelah dicek
```

#### Status Sinkronisasi Inbox
Setiap kali Cloud Function mengecek sebuah inbox, hasilnya disimpan di dokumen `householdotp_emails`: `lastSyncAt`, `lastSyncStatus` (`ok` / `auth_error` / `connection_error`), `lastErrorMessage` (tanpa password) dan `consecutiveFailures`.
- Profil menampilkan status tiap email. Jika login gagal, ada tombol **Perbarui App Password**. Sandi baru dicek dengan login IMAP dulu sebelum disimpan.
- Dashboard menampilkan peringatan untuk email yang login-nya gagal atau gagal terhubung 3x berturut-turut.
- Setelah 5x login gagal berturut-turut, inbox **dijeda**: hanya dicoba 1x per jam, supaya akun tidak diblokir provider email. Memperbarui App Password langsung membuka jeda.

#### Cek Sekarang (Sinkronisasi Manual)
Tombol **Cek Sekarang** di dashboard menulis `householdotp_sync_requests/{userId}`. Cloud Function `syncNow` (trigger Firestore) langsung mengecek inbox user itu, tanpa menunggu jadwal tiap menit, lalu menandai permintaan `done`. Anggota rumah tangga memicu pengecekan inbox pemilik. Batasnya 1x per menit per pemilik inbox. `syncNow` ikut ter-deploy dengan `firebase deploy --only functions`.

#### Notifikasi Telegram
Di **Profil → Notifikasi Telegram**, pemilik inbox bisa mengisi token bot (dari `@BotFather`), Chat ID (chat pribadi atau grup keluarga) dan kategori yang dikirim. Saat disimpan, satu pesan uji dikirim. Kalau gagal, pengaturan tidak disimpan. Token dienkripsi dengan `IMAP_ENCRYPTION_KEY` dan tidak pernah dikirim balik ke browser. Cloud Function mengirim setiap OTP baru ke semua user yang mengaktifkan kategorinya. Gagal kirim hanya dicatat di log dan tidak menghalangi penyimpanan OTP.

#### Polling Dashboard
Dashboard mengecek OTP tiap 10 detik, tapi hanya meminta OTP yang lebih baru dari yang terakhir (`/api/otps?since=`), dan memuat ulang penuh tiap menit. Saat tab browser tidak aktif, polling berhenti. Query `since` butuh index komposit di `firestore.indexes.json`:
```bash
firebase deploy --only firestore:indexes
```
Sebelum index ter-deploy, API otomatis kembali membaca semua OTP (tetap berfungsi, hanya lebih boros).

#### Anggota Rumah Tangga
Pemilik akun bisa mengundang anggota keluarga dari halaman **Profil → Rumah Tangga**:
1. Klik **Buat kode**. Kode hanya bisa dipakai sekali dan berlaku 7 hari. Bagikan kodenya, atau link `/register?invite=KODE` dari tombol salin.
2. Anggota mendaftar dengan kode itu, atau memasukkannya di Profil jika sudah punya akun (email IMAP miliknya harus dihapus dulu).
3. Anggota melihat OTP dari email pemilik dengan akunnya sendiri, **hanya baca**, dan hanya kategori yang dipilih pemilik (bawaan: Household).

Anggota tidak bisa menambah email, membuat undangan, atau mengubah pengaturan pemilik. Pemilik bisa mengeluarkan anggota kapan saja, dan aksesnya langsung berhenti. Salah memasukkan kode dibatasi 5x per 15 menit.

TTL untuk undangan yang kedaluwarsa (sekali saja):
```bash
gcloud firestore fields ttls update expiresAt --collection-group=householdotp_invites --enable-ttl
```

#### Riwayat Akses OTP
Saat seseorang menyalin kode atau membuka link verifikasi di dashboard, aksesnya dicatat di `householdotp_audit`: siapa, aksi, kategori, dan email penerima. Catatan hanya dibuat jika user memang berhak melihat OTP itu. Pemilik inbox melihat 50 akses terakhir (termasuk anggota rumah tangga) di **Profil → Riwayat Akses OTP**. Anggota tidak bisa melihatnya. Catatan disimpan 90 hari:
```bash
gcloud firestore fields ttls update expiresAt --collection-group=householdotp_audit --enable-ttl
```

#### Rotasi Kunci Enkripsi
Password IMAP dan token bot Telegram disimpan sebagai `enc:v2:<id kunci>:...`. `IMAP_ENCRYPTION_KEY` boleh berisi beberapa kunci dipisah koma: kunci **pertama** dipakai untuk mengenkripsi, dan **semuanya** bisa mendekripsi. Langkah mengganti kunci:
1. Buat kunci baru: `openssl rand -base64 32`.
2. Set `IMAP_ENCRYPTION_KEY="BARU,LAMA"` di Vercel **dan** di Firebase (`firebase functions:secrets:set IMAP_ENCRYPTION_KEY`), lalu deploy ulang keduanya.
3. Enkripsi ulang semua data:
   ```bash
   cd functions
   export GOOGLE_APPLICATION_CREDENTIALS=../app/serviceAccountKey.json
   IMAP_ENCRYPTION_KEY="BARU,LAMA" node scripts/rotate-key.js           # laporan saja
   IMAP_ENCRYPTION_KEY="BARU,LAMA" node scripts/rotate-key.js --apply   # enkripsi ulang
   ```
   Cloud Function juga mengenkripsi ulang password IMAP setiap kali membacanya.
4. Jika laporan menunjukkan semuanya "already current", set `IMAP_ENCRYPTION_KEY="BARU"` di kedua tempat dan deploy ulang.

#### Batas Percobaan (Rate Limit)
| Aksi | Batas | Dihitung per |
|---|---|---|
| Login gagal | 5x / 15 menit | IP + username |
| Verifikasi 2FA gagal | 5x / 15 menit | user |
| Registrasi | 3x / jam | IP |
| Kode undangan rumah tangga salah | 5x / 15 menit | user |

Penghitung disimpan di koleksi `auth_rate_limits` (IP dan username disimpan dalam bentuk hash).

---

## 💻 Menjalankan Secara Lokal (Development)

Untuk mengembangkan aplikasi di komputer Anda:
```bash
npm run dev
```
Buka browser di `http://localhost:3001`. Anda bisa mendaftar (Register) langsung dari web.

---

## 🧪 Testing

Butuh Java 21 (untuk Firestore emulator). Semua test juga dijalankan otomatis oleh GitHub Actions di setiap PR (`.github/workflows/ci.yml`).

```bash
# App (Next.js)
cd app
npm run lint && npm run typecheck
npm test                 # unit test (enkripsi, preferensi)
npm run build
npx playwright install chromium   # sekali saja
npm run test:e2e         # API, rate limit, dan browser test di atas Firestore emulator

# Cloud Functions
cd functions
npm test                 # unit test parser email Netflix dan enkripsi
npm run test:e2e         # function + skrip migrasi di atas Firestore emulator
```

**Catatan versi tooling (`app/package.json`):**
- `overrides.eslint` memaksa ESLint 10 untuk plugin bawaan `eslint-config-next` (`eslint-plugin-react`, `jsx-a11y`, `import`) yang belum mencantumkan ESLint 10 di peer dependency-nya. Sudah diuji: semua aturan tetap jalan. Hapus override ini setelah plugin tersebut mendukung ESLint 10.
- TypeScript dikunci di 6.0 (`~6.0.3`): `typescript-eslint` baru mendukung `< 6.1`, dan TypeScript 7 (compiler native) membuat lint gagal total. Naikkan ke 7 setelah `typescript-eslint` mendukungnya.

Parser email ada di `functions/parsers/`. Untuk menambah layanan lain, buat modul dengan bentuk yang sama seperti `parsers/netflix.js` dan daftarkan di `parsers/index.js`.

---

## 🌍 Cara Deploy ke Vercel (Produksi)

Bagian antarmuka pengguna (Frontend) 100% kompatibel dengan Vercel.
1. Hubungkan repository GitHub ini ke Vercel.
2. Atur **Root Directory** ke `app`.
3. Salin semua Environment Variables dari `app/.env` ke dalam pengaturan Vercel.
4. Deploy! Aplikasi Anda sudah *online* 24 jam tanpa perlu memikirkan VPS.
