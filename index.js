const {Client, LocalAuth, MessageMedia} = require("whatsapp-web.js");
const qrcode = require("qrcode-terminal");
const express = require("express");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const pkg = require('./package.json');
const logger = require('./logger');

// Load .env file natively if present (tanpa external dependency dotenv)
const envPath = path.join(__dirname, ".env");
if (fs.existsSync(envPath)) {
  const envContent = fs.readFileSync(envPath, "utf-8");
  envContent.split("\n").forEach((line) => {
    const trimmed = line.trim();
    if (trimmed && !trimmed.startsWith("#")) {
      const idx = trimmed.indexOf("=");
      if (idx !== -1) {
        const key = trimmed.slice(0, idx).trim();
        const val = trimmed.slice(idx + 1).trim().replace(/^["']|["']$/g, "");
        if (key && !process.env[key]) {
          process.env[key] = val;
        }
      }
    }
  });
}

const PORT = process.env.PORT || 3000;
const app = express();

// Diagnostic & Health Check Endpoint
app.get(["/", "/health"], (req, res) => {
  res.json({
    status: "ok",
    service: "sangsakala-wabot",
    version: pkg.version,
    timestamp: new Date().toISOString()
  });
});



// Middleware dengan limit 15mb dan capture rawBody untuk verifikasi signature (GitHub Webhook)
app.use(express.json({ 
  limit: '15mb',
  verify: (req, res, buf) => {
    req.rawBody = buf;
  }
})); 
app.use(express.urlencoded({ extended: true, limit: '15mb' }));



const client = new Client({
 authStrategy: new LocalAuth(),
 puppeteer: {
  handleSIGINT: false,
  protocolTimeout: 180000,
  args: [
   "--no-sandbox",
   "--disable-setuid-sandbox",
   "--disable-dev-shm-usage",
   "--disable-accelerated-2d-canvas",
   "--no-first-run",
   "--no-zygote",
   "--disable-gpu",
   "--js-flags=--max-old-space-size=256",
  ],
 },
});

client.on("qr", (qr) => {
 logger.info("=== SCAN QR CODE DI BAWAH INI ===");
 qrcode.generate(qr, {small: true});
});

client.on("ready", () => {
 logger.info("WhatsApp Client sudah SIAP dan TERHUBUNG!");
});

client.on("message_create", async (msg) => {
  try {
    if (!msg.body) return;
    const text = msg.body.trim().toLowerCase();
    const chatId = msg.fromMe ? msg.to : msg.from;

    if (!chatId) return;

    if (text === "!ping") {
      logger.info(`[Ping] Menerima !ping dari ${chatId}`);
      await client.sendMessage(chatId, "pong 🏓");
    } else if (text === "!wagid") {
      if (chatId.endsWith("@g.us")) {
        logger.info(`[WAG ID] Menerima !wagid dari grup ${chatId}`);
        await client.sendMessage(chatId, chatId);
      } else {
        await client.sendMessage(chatId, "Perintah !wagid hanya dapat digunakan di dalam grup WhatsApp.");
      }
    }
  } catch (error) {
    logger.error("[Error] Gagal memproses pesan:", error);
  }
});

const API_KEY = process.env.WABOT_API_KEY || "SANGSAKALA_RAHASIA_123";

function getLogTime() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

app.post("/webhook-kirim", async (req, res) => {
  const time = getLogTime();
  const apiKey = req.headers["x-api-key"];
  
  if (apiKey !== API_KEY) {
    console.warn(`[${time}][Security] Unauthorized access attempt with IP: ${req.ip}`);
    return res.status(401).json({ success: false, error: "Unauthorized: Invalid API Key" });
  }

  const {nomor, pesan, file} = req.body;

  if (!nomor || !pesan) {
    return res.status(400).json({success: false, error: "Nomor dan pesan wajib diisi!"});
  }

  const jenisPost = file && file.data ? `FILE/DOKUMEN (${file.filename || "file.pdf"})` : "TEKS";
  logger.info(`[${time}][POST /webhook-kirim] Jenis: ${jenisPost} | Ke: ${nomor}`);

  try {
    let chatId = "";
    let inputNomor = nomor.toString().trim();

    // Cek apakah ini ID Grup (berakhiran @g.us)
    if (inputNomor.endsWith("@g.us")) {
      chatId = inputNomor;
    } else {
      let cleanNumber = inputNomor.replace(/\D/g, "");
      if (cleanNumber.startsWith("0")) {
        cleanNumber = "62" + cleanNumber.slice(1);
      }
      chatId = cleanNumber + "@c.us";

      // Coba verifikasi dengan getNumberId secara aman (bypass jika WhatsApp internal store memoize error)
      try {
        const numberId = await client.getNumberId(cleanNumber);
        if (numberId && numberId._serialized) {
          chatId = numberId._serialized;
        }
      } catch (checkErr) {
        console.warn(`[${time}][Peringatan] Cek getNumberId dilewati karena internal WA:`, checkErr.message);
      }
    }

    if (file && file.data) {
      const media = new MessageMedia(file.mimetype || "application/pdf", file.data, file.filename || "document.pdf");
      await client.sendMessage(chatId, media, { 
        caption: pesan,
        sendMediaAsDocument: true 
      });
      logger.info(`[${time}][Berhasil][${jenisPost}] Terkirim ke ${chatId}`);
    } else {
      await client.sendMessage(chatId, pesan);
      logger.info(`[${time}][Berhasil][${jenisPost}] Terkirim ke ${chatId}`);
    }

    return res.status(200).json({success: true, message: "Pesan berhasil dikirim!"});
  } catch (error) {
    logger.error(`[${time}][Error][${jenisPost}] Gagal mengirim pesan ke ${nomor}:`, error.message);
    return res.status(500).json({success: false, error: error.message});
  }
});

app.post("/cek-nomor", async (req, res) => {
  const time = getLogTime();
  const apiKey = req.headers["x-api-key"];
  
  if (apiKey !== API_KEY) {
    return res.status(401).json({ success: false, error: "Unauthorized" });
  }

  const { nomor } = req.body;
  if (!nomor) {
    return res.status(400).json({ success: false, error: "Nomor wajib diisi!" });
  }

  try {
    let inputNomor = nomor.toString().trim();
    let cleanNumber = inputNomor.replace(/\D/g, "");
    if (cleanNumber.startsWith("0")) {
      cleanNumber = "62" + cleanNumber.slice(1);
    }

    const numberId = await client.getNumberId(cleanNumber);
    if (numberId && numberId._serialized) {
      return res.status(200).json({ success: true, valid: true, number: numberId._serialized });
    } else {
      return res.status(200).json({ success: true, valid: false, message: "Nomor tidak terdaftar di WhatsApp." });
    }
  } catch (error) {
    logger.error(`[${time}][Error] Gagal mengecek nomor ${nomor}:`, error.message);
    return res.status(500).json({ success: false, valid: false, error: error.message });
  }
});

// ==========================================
// 🐙 GITHUB WEBHOOK HANDLER (Modular)
// ==========================================
const { createGitHubWebhookHandler } = require("./github-webhook");
app.post(["/webhook/github", "/webhook/github/:to"], createGitHubWebhookHandler(client));


client.initialize();
app.listen(PORT, () => {
 logger.info("Server API berjalan lokal di http://localhost:" + PORT);
});

