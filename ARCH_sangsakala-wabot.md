# 📲 ARCH: `sangsakala-wabot` — Dokumen Arsitektur Internal

> **Status**: Aktif (Living Document)
> **Versi SemVer**: `v2.9.21`
> **Tanggal Dibuat**: 25 September 2026
> **Terakhir Diperbarui**: 21 Oktober 2026 (Gen-2 SSOT: Exception Handling Puppeteer Poster Gating, Asynchronous Webhook Dispatch)
> **Penulis Analisis**: Senior Developer (AI Agent)
> **Scope**: HANYA `sangsakala-wabot`. Sub-project lain diabaikan penuh.
> **Referensi Kode**: Seluruh analisis merujuk kode aktual yang dibaca dari filesystem.

---

## 📌 1. Gambaran Umum Service

`sangsakala-wabot` adalah **WhatsApp Notification Gateway** ekosistem Sangsakala. Service ini bertindak sebagai jembatan antara `sangsakala-api` (backend) dan jaringan WhatsApp — mengirimkan notifikasi otomatis kepada peserta lomba (konfirmasi pembayaran, broadcast pengumuman, distribusi tiket/sertifikat).

Arsitekturnya sangat minimalis: **satu file tunggal `index.js` (136 baris)** yang menggabungkan Express.js HTTP server dengan `whatsapp-web.js` (wrapper otomasi WhatsApp Web berbasis Puppeteer/Chromium).

### Stack Teknologi

| Komponen | Teknologi | Versi |
|:---|:---|:---|
| **Runtime** | Node.js | (lihat VPS: NVM) |
| **HTTP Framework** | Express.js | ^5.2.1 |
| **WA Automation** | `whatsapp-web.js` | ^1.34.7 |
| **Browser Headless** | Puppeteer (bundled di dalam `whatsapp-web.js`) | — |
| **QR Display** | `qrcode-terminal` | ^0.12.0 |
| **Dev Reload** | `nodemon` | ^3.1.14 (devDep) |

### Nama Proses PM2 di VPS

Berdasarkan `AGENTS.md` dan dokumentasi sistem: proses ini berjalan dengan nama PM2 **`wabot-backend`**.

### Environment Variables

| Variable | Nilai Default | Fungsi |
|:---|:---|:---|
| `PORT` | `3000` (baris 5) | Port HTTP Express |
| `WABOT_API_KEY` | `"SANGSAKALA_RAHASIA_123"` | API Key untuk otorisasi inbound request dari `sangsakala-api` |
| `GITHUB_NOTIF_TARGET` | `"120363432450781594@g.us"` | Target default WAG log project GitHub |
| `GITHUB_WEBHOOK_SECRET` | `""` (opsional) | Secret key HMAC SHA-256 untuk verifikasi request GitHub Webhook |


## 🗂️ 2. Struktur Folder & Tanggung Jawab File

```
sangsakala-wabot/
├── index.js               # Express server, WhatsApp Web client lifecycle, & route registration
├── github-webhook.js      # Modul handler Webhook GitHub (semua event & format WhatsApp)
├── package.json           # Dependensi: express, whatsapp-web.js, qrcode-terminal
├── .gitignore             # Mengabaikan: node_modules, .wwebjs_auth/, .wwebjs_cache/, .env, dll.
│
├── .wwebjs_auth/          # [RUNTIME — TIDAK DI-GIT] Penyimpanan sesi auth Puppeteer/Chromium
│   └── session/           # Profil Chromium lengkap: LocalStorage WA, cookies, key material
│       ├── Default/       # Direktori profil utama Chromium (IndexedDB, sqlite, dll.)
│       ├── Local State    # State global Chromium (8.9 KB)
│       ├── Last Version   # Versi Chromium terakhir
│       └── ...            # ~30+ sub-direktori komponen Chromium internal
│
└── .wwebjs_cache/         # [RUNTIME — TIDAK DI-GIT] Cache build WhatsApp Web app
    └── 2.3000.1045849355.html  # WhatsApp Web SPA binary cache (590 KB — versi WA Web)
```


> [!IMPORTANT]
> **Monofile Architecture**: Sama seperti `sangsakala-socket`, seluruh logika `sangsakala-wabot` terkonsentrasi dalam **satu file** (136 baris). Ini adalah pola yang tepat untuk service dengan satu tanggung jawab tunggal: menerima webhook → kirim pesan WA.

### Peran Setiap Entitas

| File/Folder | Peran | Dikelola Oleh |
|:---|:---|:---|
| `index.js` | Logika bisnis, HTTP server, WA client init | Developer |
| `.wwebjs_auth/session/` | Sesi Puppeteer Chromium + autentikasi WA | `LocalAuth` strategy (otomatis) |
| `.wwebjs_cache/` | Cache bundle WhatsApp Web SPA | `whatsapp-web.js` (otomatis download) |
| `node_modules/` | Dependencies: termasuk Puppeteer binary | `npm install` |

---

## 🔄 3. Alur Proses & Keterkaitan Fungsi (Function Tracing)

### 3.1 Lifecycle Startup — Dari `node index.js` Hingga Siap Terima Request

```mermaid
sequenceDiagram
    autonumber
    participant PM2 as PM2 Process Manager
    participant Node as Node.js Runtime
    participant Express as Express HTTP Server
    participant WWJS as whatsapp-web.js Client
    participant Puppeteer as Puppeteer (Chromium Headless)
    participant WA as WhatsApp Web Network

    PM2->>Node: `node index.js` (pm2 start dengan nama wabot-backend)
    Node->>Express: app.listen(PORT=3000) — HTTP server aktif
    Note over Express: Server sudah menerima request tapi WA client belum siap!

    Node->>WWJS: client.initialize()
    WWJS->>Puppeteer: Launch Chromium headless
    Note over Puppeteer: Args: --no-sandbox, --disable-dev-shm-usage, --disable-gpu, --max-old-space-size=256

    Puppeteer->>Puppeteer: Cek .wwebjs_auth/session/Default/
    alt Sesi sebelumnya ADA (file auth ditemukan)
        Puppeteer->>WA: Restore session via LocalStorage/IndexedDB
        WA-->>Puppeteer: Sesi valid → langsung masuk tanpa scan QR
        WWJS-->>Node: emit('ready')
        Note over Node: "WhatsApp Client sudah SIAP dan TERHUBUNG!"
    else Sesi TIDAK ADA atau expired
        Puppeteer->>WA: Buka WhatsApp Web (wa.me) — minta QR
        WA-->>WWJS: QR Code string
        WWJS-->>Node: emit('qr', qrString)
        Node->>Node: qrcode.generate(qrString, {small: true}) → print ke terminal/stdout PM2
        Note over PM2: Admin buka `pm2 logs wabot-backend` dan scan QR dari terminal
        WA-->>WWJS: Scan berhasil → sesi dibuat
        WWJS->>Puppeteer: Simpan sesi ke .wwebjs_auth/session/
        WWJS-->>Node: emit('ready')
    end
```

> [!NOTE]
> **Urutan Startup Kritis**: Express HTTP server (`app.listen`) dan `client.initialize()` dipanggil **nyaris bersamaan** (baris 133–136). Artinya server HTTP sudah aktif menerima request dari `sangsakala-api` **SEBELUM** WA client selesai initialize. Jika `POST /webhook-kirim` masuk saat Puppeteer belum ready, `client.sendMessage()` akan melempar error dan dikembalikan sebagai HTTP 500.

---

### 3.2 Alur Pengiriman Pesan — `POST /webhook-kirim` Call Stack

```mermaid
sequenceDiagram
    autonumber
    participant API as sangsakala-api (lib/wabot.ts)
    participant Express as POST /webhook-kirim (Express)
    participant AuthCheck as API Key Validation
    participant NumResolver as Number Resolver
    participant WWJS as whatsapp-web.js Client
    participant WA as WhatsApp Network

    API->>Express: POST https://wabot.sangsakala.com/webhook-kirim
    Note over API: Headers: Content-Type: application/json, x-api-key: SANGSAKALA_RAHASIA_123
    Note over API: Body: { nomor: "081234567890", pesan: "Selamat! Pembayaran Anda..." }

    Express->>AuthCheck: Cek req.headers["x-api-key"] === API_KEY
    alt API Key TIDAK cocok
        AuthCheck-->>API: 401 { success: false, error: "Unauthorized: Invalid API Key" }
        Note over AuthCheck: Log: "[Security] Unauthorized access attempt with IP: ..."
    else API Key COCOK
        AuthCheck->>Express: Lanjut
    end

    Express->>Express: Validasi body: nomor && pesan wajib ada
    alt Payload tidak lengkap
        Express-->>API: 400 { success: false, error: "Nomor dan pesan wajib diisi!" }
    end

    Express->>NumResolver: Resolve chatId dari nomor

    alt nomor berakhiran "@g.us" (ID Grup WA)
        NumResolver->>NumResolver: chatId = nomor (langsung pakai)
        Note over NumResolver: "120363123456789@g.us" → chatId sama persis
    else Nomor HP biasa
        NumResolver->>NumResolver: Strip non-digit: replace(/\D/g, "")
        NumResolver->>NumResolver: Jika awalan "0" → ganti dengan "62"
        NumResolver->>NumResolver: chatId sementara = cleanNumber + "@c.us"

        NumResolver->>WWJS: client.getNumberId(cleanNumber) [try-catch aman]
        WWJS->>WA: Lookup nomor di server WA (verifikasi registrasi)
        alt getNumberId BERHASIL
            WA-->>WWJS: numberId._serialized (misal: "6281234567890@c.us")
            WWJS-->>NumResolver: numberId._serialized
            NumResolver->>NumResolver: chatId = numberId._serialized (override)
        else getNumberId GAGAL (nomor tidak terdaftar / WA internal error)
            NumResolver->>NumResolver: Log warning, pakai chatId fallback "@c.us"
            Note over NumResolver: Tidak throw error — silent fallback
        end
    end

    alt Body punya field `file` dengan `file.data` (Base64)
        Express->>WWJS: new MessageMedia(file.mimetype, file.data, file.filename)
        WWJS->>WA: client.sendMessage(chatId, media, { caption: pesan, sendMediaAsDocument: true })
        Note over WA: Kirim sebagai DOKUMEN (PDF, gambar tiket, dll.) dengan caption
    else Tidak ada file (pesan teks biasa)
        Express->>WWJS: client.sendMessage(chatId, pesan)
        Note over WA: Kirim pesan teks murni
    end

    WA-->>WWJS: Konfirmasi terkirim
    WWJS-->>Express: Promise resolved
    Express-->>API: 200 { success: true, message: "Pesan berhasil dikirim!" }
```

### 3.3 Alur Verifikasi Nomor — `POST /cek-nomor` Call Stack

Endpoint ini digunakan secara eksklusif oleh *Server Action* frontend (`sangsakala-web/verifyWaNumber.ts`) untuk memvalidasi nomor sebelum pendaftaran diizinkan.

```mermaid
sequenceDiagram
    participant Web as sangsakala-web (verifyWaNumber.ts)
    participant Express as POST /cek-nomor (Express)
    participant WWJS as whatsapp-web.js Client
    participant WA as WhatsApp Network

    Web->>Express: POST /cek-nomor { nomor: "0812..." }
    Express->>Express: Bersihkan format nomor ke format "628..."
    Express->>WWJS: client.getNumberId(cleanNumber)
    WWJS->>WA: Lookup nomor di server WA
    alt Nomor Terdaftar
        WA-->>WWJS: numberId._serialized
        Express-->>Web: 200 { success: true, valid: true, number: "..." }
    else Nomor Tidak Terdaftar
        WA-->>WWJS: null / undefined
        Express-->>Web: 200 { success: true, valid: false, message: "Tidak terdaftar" }
    end
```

### 3.4 Alur GitHub Webhook Receiver — `POST /webhook/github` & `POST /webhook/github/:to`

Endpoint ini menangani notifikasi otomatis aktivitas repositori GitHub langsung ke WhatsApp Group atau nomor pribadi:

```mermaid
sequenceDiagram
    participant GH as GitHub Server (Webhooks)
    participant Express as POST /webhook/github (Express)
    participant Sec as verifyGitHubSignature (HMAC SHA-256)
    participant Fmt as formatGitHubMessage
    participant WWJS as whatsapp-web.js Client
    participant WAG as WhatsApp Group [LOG] Update Project

    GH->>Express: POST /webhook/github (Header: x-github-event, x-hub-signature-256)
    Express->>Sec: Verifikasi HMAC SHA-256 (jika GITHUB_WEBHOOK_SECRET ada)
    alt Signature Tidak Cocok
        Sec-->>Express: Gagal
        Express-->>GH: 401 Unauthorized
    else Signature Valid / No Secret
        Express-->>GH: 200 OK (Cepat, cegah GitHub 10s timeout)
        Express->>Fmt: formatGitHubMessage(event, body)
        Note over Fmt: Parse push, ping, PR, release, issues, workflow_run, dll.
        Express->>WWJS: client.sendMessage(targetChatId, formattedText)
        WWJS->>WAG: Broadcast pesan notifikasi ke WAG 120363432450781594@g.us
    end
```

---

### 3.5 Format Pesan yang Didukung


| Format | Kondisi Trigger | Cara Kerja | Use Case di Sangsakala |
|:---|:---|:---|:---|
| **Teks Biasa** | `file` tidak ada di body, atau `file.data` kosong | `client.sendMessage(chatId, pesan)` | Notifikasi pembayaran lunas, pengumuman darurat broadcast |
| **Dokumen/File** | `file.data` berisi Base64 string | `new MessageMedia(mimetype, data, filename)` → `sendMessage(chatId, media, { sendMediaAsDocument: true })` | Tiket QR PDF, sertifikat, kartu peserta |

**Struktur body request untuk file:**
```json
{
  "nomor": "081234567890",
  "pesan": "Berikut adalah tiket Anda.",
  "file": {
    "mimetype": "application/pdf",
    "data": "JVBERi0xLjQ...",
    "filename": "tiket-peserta-P-BAEELZ.pdf"
  }
}
```

> [!NOTE]
> Parameter `sendMediaAsDocument: true` memaksa WhatsApp menampilkan file sebagai **dokumen yang bisa diunduh** (bukan preview inline). Ini penting untuk PDF tiket agar tidak dikompres atau dikonversi menjadi gambar oleh WhatsApp.

---

### 3.4 Listener `message_create` — Inbound Ingestion Guard, Debug Commands, & AI Handler

Service ini mendengarkan event `message_create` yang menangkap seluruh pesan masuk, pesan keluar, dan broadcast WhatsApp. Untuk menjaga integritas sistem dan mencegah pemborosan komputasi AI, diterapkan pipeline defensive gating:

```mermaid
flowchart TD
    A["Event message_create"] --> B{"msg.fromMe?"}
    B -- Ya --> B1["Abaikan (Drop infinity loop)"]
    B -- Tidak --> C{"isStatus / broadcast / newsletter / status@broadcast?"}
    C -- Ya --> C1["Abaikan (Drop WhatsApp Story / Channel)"]
    C -- Tidak --> D{"Teks kosong & tanpa media?"}
    D -- Ya --> D1["Abaikan (Drop)"]
    D -- Tidak --> E["Resolve authorId & chatId"]
    E --> F{"Tipe Chat Valid?<br>(@g.us atau @c.us / @lid)"}
    F -- Tidak --> F1["Abaikan (Drop non-standard chat)"]
    F -- Ya --> G{"Perintah Diawali '!'?"}
    G -- Ya --> H["Command Handler (!ping, !wagid, !help, !exec, !setmodel)"]
    G -- Tidak --> I{"RBAC Authorized?<br>(Public WAG / Whitelist WAG / Superadmin / Viewer)"}
    I -- Ya --> J["Debounce Buffer & Dispatch AI (agy)"]
    I -- Tidak --> K["Silent Drop"]
```

**Guard Kritis yang Diterapkan:**
1. **Loop Prevention**: Mengabaikan pesan dari bot sendiri (`msg.fromMe`).
2. **Status/Story & Broadcast Drop**: Mengabaikan `msg.isStatus`, `msg.broadcast`, `status@broadcast`, serta JID `@broadcast` dan `@newsletter` agar bot tidak merespons update status kontak atau feed saluran.
3. **Chat Scope Gating**: Hanya memproses direct message personal (`@c.us`, `@lid`) atau group chat (`@g.us`).
4. **Utility Commands**:
   - `!ping` → Health check: verifikasi bot masih responsif.
   - `!wagid` → Utility: mendapatkan JID grup WhatsApp (`@g.us`).
   - `!models` & `!setmodel` → Model switching untuk Superadmin.
   - `!exec` → Eksekusi remote terminal Linux untuk Superadmin.

---

## 💾 4. State Management & Manajemen Sesi Puppeteer

### 4.1 Strategi Autentikasi: `LocalAuth`

```javascript
const client = new Client({
  authStrategy: new LocalAuth(),   // ← Simpan sesi ke disk lokal
  puppeteer: { ... }
});
```

`LocalAuth` adalah strategi bawaan `whatsapp-web.js` yang menyimpan seluruh profil Chromium (termasuk session token WhatsApp) ke direktori lokal `.wwebjs_auth/`.

**Diagram manajemen sesi:**

```
Pertama kali (tanpa sesi) / Sesi Expired:
┌──────────────────────────────────────┐
│ 1. Chromium launch                   │
│ 2. Buka https://web.whatsapp.com     │
│ 3. Emit event 'qr' → print ke stdout │
│ 4. Admin scan QR dari terminal PM2   │
│ 5. WA server validasi                │
│ 6. LocalAuth simpan sesi ke:         │
│    .wwebjs_auth/session/Default/     │
│    (IndexedDB, LocalStorage, dll.)   │
│ 7. Emit event 'ready'                │
└──────────────────────────────────────┘

Restart berikutnya (sesi masih valid):
┌──────────────────────────────────────┐
│ 1. Chromium launch                   │
│ 2. LocalAuth restore dari            │
│    .wwebjs_auth/session/Default/     │
│ 3. WA Web auto-login tanpa QR        │
│ 4. Emit event 'ready'                │
│ (Tanpa intervensi manual admin)      │
└──────────────────────────────────────┘
```

### 4.2 Struktur `.wwebjs_auth/session/` — Isi Nyata

Hasil inspeksi direktori menunjukkan ini adalah profil Chromium lengkap dengan 30+ subdirektori:

```
.wwebjs_auth/session/
├── Default/            ← Profil pengguna Chromium (IndexedDB WA session di sini)
├── Local State         ← State global Chromium (8.9 KB — enkripsi key material)
├── Last Version        ← Versi Chromium (13 bytes: "132.0.6834.x")
├── Last Browser        ← Info browser terakhir (164 bytes)
├── DevToolsActivePort  ← Port DevTools (60 bytes — aktif saat proses berjalan)
├── Crashpad/           ← Crash reporting Chromium
├── Safe Browsing/      ← Data Safe Browsing lokal Chromium
├── GPUPersistentCache/ ← Cache GPU shader
└── ...                 ← ~25 direktori komponen Chromium internal lainnya
```

> [!CAUTION]
> **Direktori `.wwebjs_auth/` adalah aset kritis dan tidak di-git** (terdaftar di `.gitignore`). Jika direktori ini dihapus, bot harus login ulang dengan scan QR baru. Di VPS produksi, direktori ini harus diperhatikan saat operasi file/folder.

### 4.3 `.wwebjs_cache/` — Cache Bundle WA Web

```
.wwebjs_cache/
└── 2.3000.1045849355.html   ← WhatsApp Web SPA (590 KB)
```

Ini adalah file HTML + JS bundle WhatsApp Web yang di-cache secara lokal oleh `whatsapp-web.js`. Tujuannya agar startup lebih cepat dan tidak perlu mengunduh bundle WA Web setiap kali Puppeteer diluncurkan. Nomor `2.3000.1045849355` adalah versi WA Web yang di-cache.

### 4.4 Konfigurasi Puppeteer — Analisis Flag

```javascript
puppeteer: {
  handleSIGINT: false,        // ← Biarkan PM2 yang tangani sinyal SIGINT (Ctrl+C / pm2 stop)
  protocolTimeout: 180000,    // ← Timeout CDP (Chrome DevTools Protocol) = 3 menit
  args: [
    "--no-sandbox",                   // Wajib di VPS Linux (root process tidak bisa sandbox)
    "--disable-setuid-sandbox",       // Wajib di VPS Linux (tanpa setuid bit)
    "--disable-dev-shm-usage",        // Cegah /dev/shm kehabisan space (container/VPS umum)
    "--disable-accelerated-2d-canvas",// Matikan GPU canvas acceleration
    "--no-first-run",                 // Skip dialog first-run Chromium
    "--no-zygote",                    // Matikan zygote process (child process manager Chromium)
    "--disable-gpu",                  // Matikan GPU rendering (headless tidak butuh GPU)
    "--js-flags=--max-old-space-size=256", // Batasi heap JS Chromium ke 256MB
  ],
}
```

> [!IMPORTANT]
> Flag `--js-flags=--max-old-space-size=256` membatasi heap JavaScript Chromium ke 256 MB. Ini adalah trade-off yang disengaja untuk VPS dengan RAM terbatas. Jika bot sering OOM (Out Of Memory), naikkan nilai ini. Chromium biasanya membutuhkan 150–400 MB RAM untuk menjalankan WhatsApp Web.

### 4.5 Error Handling & Penanganan Edge Case

| Skenario | Handling | Dampak |
|:---|:---|:---|
| **API Key salah** | HTTP 401 + log IP | Request ditolak, tidak ada pesan terkirim |
| **Body tidak lengkap (nomor/pesan kosong)** | HTTP 400 + pesan error | Request ditolak |
| **`getNumberId()` gagal** (WA internal error) | `try-catch` silent — fallback ke `cleanNumber + "@c.us"` | Pesan tetap dikirim ke chatId fallback; bisa gagal jika nomor tidak terdaftar WA |
| **`client.sendMessage()` gagal** | Catch → HTTP 500 + log error detail | Caller (`sangsakala-api`) menerima error dan bisa retry |
| **WA Client belum `ready` saat request masuk** | `sendMessage()` throw → HTTP 500 | Race condition saat startup; tidak ada guard eksplisit |
| **Bot disconnect dari WA** (session expired/kicked) | `whatsapp-web.js` internal reconnect attempt | Perlu monitor PM2 logs dan scan QR ulang jika diperlukan |
| **Chromium crash** | PM2 auto-restart process | Sesi tetap ada di `.wwebjs_auth/`, auto login setelah restart |
| **Pesan masuk ke bot (`message_create`)** | Handler `!ping`/`!wagid` — lainnya diabaikan | Tidak ada side effect untuk pesan tidak dikenali |

---

## 🔐 5. Proteksi & Keamanan

### 5.1 Validasi `x-api-key`

```javascript
const API_KEY = process.env.WABOT_API_KEY || "SANGSAKALA_RAHASIA_123";

app.post("/webhook-kirim", async (req, res) => {
  const apiKey = req.headers["x-api-key"];
  
  if (apiKey !== API_KEY) {
    console.warn(`[${time}][Security] Unauthorized access attempt with IP: ${req.ip}`);
    return res.status(401).json({ success: false, error: "Unauthorized: Invalid API Key" });
  }
  // ...
});
```

**Cara `sangsakala-api` memanggil endpoint ini** (dari [`lib/wabot.ts`](file:///d:/Baelz/Unduhan/Fespati%20Stuff/Sangsakala/sangsakala-api/src/lib/wabot.ts)):

```typescript
const res = await fetch(wabotUrl, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "x-api-key": wabotApiKey,    // ← Cocok dengan process.env.WABOT_API_KEY
  },
  body: JSON.stringify({ nomor: cleanNumber, pesan }),
});
```

### 5.2 Normalisasi Nomor — SSRF/Injection Prevention

```javascript
// Strip semua karakter non-angka (cegah injection ke chatId format WA)
let cleanNumber = inputNomor.replace(/\D/g, "");

// Normalisasi prefix Indonesia
if (cleanNumber.startsWith("0")) {
  cleanNumber = "62" + cleanNumber.slice(1);
}

chatId = cleanNumber + "@c.us";
```

Tidak ada SSRF vulnerability karena `nomor` hanya digunakan untuk resolusi internal WA — tidak digunakan sebagai URL atau path.

---

## 📡 6. Peta Interaksi Antar Layer

```mermaid
flowchart LR
    subgraph Inbound["📥 Inbound"]
        A1["sangsakala-api\nlib/wabot.ts\nPOST /webhook-kirim\n(x-api-key header)"]
        A2["WhatsApp Message\n(!ping / !wagid)\nvia whatsapp-web.js listener"]
    end

    subgraph WaBot["📲 sangsakala-wabot (Port 3000)"]
        B1["Express HTTP Server\nPOST /webhook-kirim"]
        B2["API Key Validator"]
        B3["Number Resolver\n(getNumberId + fallback)"]
        B4["whatsapp-web.js Client"]
        B5["Puppeteer / Chromium Headless"]
        B6["message_create Handler\n(!ping, !wagid)"]
        B7["LocalAuth Session\n.wwebjs_auth/session/"]
    end

    subgraph Outbound["📤 Outbound"]
        C1["WhatsApp Network\n(wa.me)"]
    end

    A1 --> B1
    B1 --> B2
    B2 --> B3
    B3 --> B4
    B4 --> B5
    B5 <--> C1
    C1 --> A2
    A2 --> B6
    B6 --> B4
    B5 <-.->|restore/save session| B7
```

---

## 🔍 7. Temuan Analisis & Catatan Teknis

### 7.1 Gap: Tidak Ada Guard "Client Ready"

Tidak ada pengecekan `isReady` atau mekanisme queue sebelum `client.sendMessage()`. Jika request masuk saat Puppeteer masih booting (biasanya 15–60 detik pertama), akan langsung error 500.

**Solusi minimal yang bisa ditambahkan:**
```javascript
let isClientReady = false;
client.on("ready", () => { isClientReady = true; });

// Di dalam /webhook-kirim handler:
if (!isClientReady) {
  return res.status(503).json({ success: false, error: "WhatsApp client belum siap. Coba lagi dalam beberapa detik." });
}
```

### 7.2 Gap: Tidak Ada Retry / Queue untuk Pengiriman Gagal

Jika `client.sendMessage()` gagal (WA down, rate limit, dll.), error langsung dikembalikan ke `sangsakala-api`. `sangsakala-api` sisi pengirim (`lib/wabot.ts`) sudah menangani kegagalan ini dengan `console.warn` tapi tidak ada retry. Notifikasi yang gagal tidak terkirim ulang.

### 7.3 `handleSIGINT: false` — Interaksi dengan PM2

```javascript
puppeteer: { handleSIGINT: false, ... }
```

Flag ini berarti `whatsapp-web.js` **tidak** akan menangkap sinyal SIGINT untuk cleanup Puppeteer. PM2 menangani SIGINT/SIGTERM saat `pm2 stop wabot-backend`. Saat PM2 menstop proses:
1. Node.js process menerima SIGTERM → proses mati
2. Puppeteer child process (Chromium) ikut mati bersama parent
3. Sesi tetap tersimpan di `.wwebjs_auth/` untuk restart berikutnya

### 7.4 Memory Footprint Realitas

- Chromium headless tanpa GPU: **~150–300 MB RAM**
- Node.js Express server: **~30–50 MB RAM**
- **Total estimasi**: **~200–350 MB RAM** saat berjalan

Flag `--max-old-space-size=256` membatasi heap V8 Chromium ke 256 MB. Jika WA Web semakin berat atau ada memory leak, OOM Killer Linux bisa mematikan proses ini. PM2 akan auto-restart, dan karena `.wwebjs_auth/` masih ada, bot akan auto-login tanpa perlu scan QR.

---

*Dokumen ini dihasilkan dari analisis kode sumber aktual `sangsakala-wabot/index.js` (136 baris) pada 25 September 2026.*
