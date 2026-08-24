const {Client, LocalAuth, MessageMedia} = require("whatsapp-web.js");
const qrcode = require("qrcode-terminal");
const express = require("express");

const app = express();
app.use(express.json({ limit: '50mb' })); 
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

const PORT = 3000;

const client = new Client({
 authStrategy: new LocalAuth(),
 puppeteer: {
  handleSIGINT: false,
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

app.post("/webhook-kirim", async (req, res) => {
 const {nomor, pesan, file} = req.body;

 if (!nomor || !pesan) {
  return res.status(400).json({success: false, error: "Nomor dan pesan wajib diisi!"});
 }

 try {
  let cleanNumber = nomor.toString().replace(/\D/g, "");
  if (cleanNumber.startsWith("0")) {
   cleanNumber = "62" + cleanNumber.slice(1);
  }

  const chatId = cleanNumber + "@c.us";

  const isRegistered = await client.isRegisteredUser(chatId);
  if (!isRegistered) {
    console.log("[Peringatan] Nomor " + cleanNumber + " tidak terdaftar di WhatsApp.");
    return res.status(404).json({ success: false, error: "Nomor tidak terdaftar di WhatsApp." });
  }

  if (file && file.data) {
    const media = new MessageMedia(file.mimetype, file.data, file.filename || "document.pdf");
    await client.sendMessage(chatId, media, { caption: pesan });
    console.log("[Berhasil] Pesan dan File terkirim ke " + cleanNumber);
  } else {
    await client.sendMessage(chatId, pesan);
    console.log("[Berhasil] Pesan terkirim ke " + cleanNumber);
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