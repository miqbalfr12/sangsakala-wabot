const {Client, LocalAuth, MessageMedia} = require("whatsapp-web.js");
const qrcode = require("qrcode-terminal");
const express = require("express");

const PORT = process.env.PORT || 3000;
const app = express();

app.use(express.json({ limit: '50mb' })); 
app.use(express.urlencoded({ extended: true, limit: '50mb' }));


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
  ],
 },
});

client.on("qr", (qr) => {
 console.log("=== SCAN QR CODE DI BAWAH INI ===");
 qrcode.generate(qr, {small: true});
});

client.on("ready", () => {
 console.log("WhatsApp Client sudah SIAP dan TERHUBUNG!");
});

client.on("message_create", async (msg) => {
  try {
    if (!msg.body) return;
    const text = msg.body.trim().toLowerCase();
    const chatId = msg.fromMe ? msg.to : msg.from;

    if (!chatId) return;

    if (text === "!ping") {
      console.log(`[Ping] Menerima !ping dari ${chatId}`);
      await client.sendMessage(chatId, "pong 🏓");
    } else if (text === "!wagid") {
      if (chatId.endsWith("@g.us")) {
        console.log(`[WAG ID] Menerima !wagid dari grup ${chatId}`);
        await client.sendMessage(chatId, chatId);
      } else {
        await client.sendMessage(chatId, "Perintah !wagid hanya dapat digunakan di dalam grup WhatsApp.");
      }
    }
  } catch (error) {
    console.error("[Error] Gagal memproses pesan:", error);
  }
});

const API_KEY = process.env.WABOT_API_KEY || "SANGSAKALA_RAHASIA_123";

app.post("/webhook-kirim", async (req, res) => {
  const apiKey = req.headers["x-api-key"];
  
  if (apiKey !== API_KEY) {
    console.warn(`[Security] Unauthorized access attempt with IP: ${req.ip}`);
    return res.status(401).json({ success: false, error: "Unauthorized: Invalid API Key" });
  }

  const {nomor, pesan, file} = req.body;

  if (!nomor || !pesan) {
   return res.status(400).json({success: false, error: "Nomor dan pesan wajib diisi!"});
  }

  try {
   let chatId = "";
   let inputNomor = nomor.toString().trim();

   // Cek apakah ini ID Grup (berakhiran @g.us)
   if (inputNomor.endsWith("@g.us")) {
     chatId = inputNomor;
     // Catatan: isRegisteredUser biasanya gagal untuk grup, jadi kita skip pengecekan
   } else {
     let cleanNumber = inputNomor.replace(/\D/g, "");
     if (cleanNumber.startsWith("0")) {
      cleanNumber = "62" + cleanNumber.slice(1);
     }
     chatId = cleanNumber + "@c.us";

     const isRegistered = await client.isRegisteredUser(chatId);
     if (!isRegistered) {
       console.log("[Peringatan] Nomor " + cleanNumber + " tidak terdaftar di WhatsApp.");
       return res.status(404).json({ success: false, error: "Nomor tidak terdaftar di WhatsApp." });
     }
   }

   if (file && file.data) {
     const media = new MessageMedia(file.mimetype, file.data, file.filename || "document.pdf");
     await client.sendMessage(chatId, media, { caption: pesan });
     console.log("[Berhasil] Pesan dan File terkirim ke " + chatId);
   } else {
     await client.sendMessage(chatId, pesan);
     console.log("[Berhasil] Pesan terkirim ke " + chatId);
   }

   return res.status(200).json({success: true, message: "Pesan berhasil dikirim!"});
 } catch (error) {
  console.error("[Error] Gagal mengirim pesan:", error.message);
  return res.status(500).json({success: false, error: error.message});
 }
});

client.initialize();
app.listen(PORT, () => {
 console.log("Server API berjalan lokal di http://localhost:" + PORT);
});