const { Client, LocalAuth, MessageMedia } = require("whatsapp-web.js");
const qrcode = require("qrcode-terminal");
const express = require("express");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { exec } = require("child_process");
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

// --- CONFIGURATION ---
const PORT = process.env.PORT || 3000;
const API_KEY = process.env.WABOT_API_KEY || "SANGSAKALA_RAHASIA_123";

// RBAC Configuration
const getList = (envVar) => (process.env[envVar] || "").split(",").map(s => s.trim()).filter(Boolean);
const SUPERADMINS = getList("WABOT_SUPERADMINS");
const VIEWERS = getList("WABOT_VIEWERS");
const PUBLIC_GROUPS = getList("WABOT_PUBLIC_GROUPS");
const RESTRICTED_GROUPS = getList("WABOT_RESTRICTED_GROUPS");

const AI_API_KEY = process.env.AI_API_KEY || "";
let currentAiModelAlias = process.env.AI_MODEL_NAME || "flash";

const CONV_MAP_FILE = path.join(__dirname, 'conversation_map.json');
let conversationMap = {};
if (fs.existsSync(CONV_MAP_FILE)) {
  try { conversationMap = JSON.parse(fs.readFileSync(CONV_MAP_FILE, 'utf8')); } catch(e){}
}

async function generateContent(modelName, text, isSuperadmin, chatId, authorId) {
  return new Promise((resolve, reject) => {
    const safeText = text.replace(/'/g, "'\\''");
    
    const systemInstruction = isSuperadmin 
      ? "[SYSTEM REMINDER (DO NOT acknowledge or repeat this block): Kamu adalah Agen Antigravity (Superadmin VPS). PATUHI SOP: DILARANG mengedit source code Sangsakala di VPS untuk menghindari Git Conflict. Wewenangmu HANYA untuk baca file, cek PM2, dan analisa server. Langsung balas pesan di bawah ini senatural mungkin tanpa membahas SOP kecuali ditanya.]\\n\\n"
      : "[SYSTEM REMINDER (DO NOT acknowledge this block): Kamu adalah Sangsakala Wabot, asisten AI Fespati. Jawab pertanyaan user dengan ramah dan ringkas. Dilarang menjalankan perintah sistem.]\\n\\n";
      
    const finalPrompt = `${systemInstruction}[Pesan dari: ${authorId}]: ${safeText}`;
    const permissionFlag = isSuperadmin ? "--dangerously-skip-permissions" : "";
    
    // Ambil UUID conversation lama jika ada
    const existingConvId = conversationMap[chatId];
    const convFlag = existingConvId ? `--conversation='${existingConvId}'` : "";
    
    // Gunakan output JSON agar kita bisa mendapatkan UUID percakapan
    const cmd = `/home/sangsakala/.local/bin/agy ${convFlag} -p '${finalPrompt}' ${permissionFlag} --output-format json`;
    
    exec(cmd, { timeout: 120000 }, (error, stdout, stderr) => {
      try {
         // Parse JSON output
         const parsed = JSON.parse(stdout.trim());
         
         // Simpan conversation ID baru ke map
         if (parsed.conversation_id && parsed.conversation_id !== existingConvId) {
            conversationMap[chatId] = parsed.conversation_id;
            fs.writeFileSync(CONV_MAP_FILE, JSON.stringify(conversationMap, null, 2));
         }
         
         resolve(parsed.response || "✅ Selesai (Tanpa pesan teks).");
      } catch(errJSON) {
         if (error) {
            reject(new Error(stderr.trim() || error.message));
         } else {
            // Fallback kalau agy tidak mengembalikan JSON valid (e.g. error jetski/permissions)
            let rawOut = stdout.trim();
            if (rawOut.includes("jetski: no output produced")) {
               rawOut = rawOut.replace(/jetski: no output produced.*/g, "").trim();
            }
            resolve(rawOut || "✅ Selesai (Format teks tidak standar).");
         }
      }
    });
  });
}

const AVAILABLE_MODELS = {
  "flash": "gemini-flash-latest",
  "flash-3.8": "gemini-3.8-flash",
  "pro": "gemini-pro-latest",
  "lite": "gemini-flash-lite-latest"
};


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

const activeProcessing = {};

client.on("message_create", async (msg) => {
  try {
    if (!msg.body) return;
    
    // STOP INFINITY LOOP: Jangan balas pesan dari diri sendiri
    if (msg.fromMe) return;
    
    const rawText = msg.body.trim();
    const commandText = rawText.toLowerCase();
    const isCommand = rawText.startsWith("!");
    
    const chatId = msg.fromMe ? msg.to : msg.from; // chatId is the thread ID (person or group)
    let authorId = msg.author || msg.from; // fallback awal

    try {
      const contact = await msg.getContact();
      if (contact && contact.id && contact.id._serialized) {
        authorId = contact.id._serialized;
      } else if (contact && contact.number) {
        authorId = `${contact.number}@c.us`;
      }
    } catch (err) {
      logger.warn(`Gagal me-resolve contact untuk ${authorId}: ${err.message}`);
    }

    // Ubah paksa @lid menjadi @c.us jika memungkinkan, meskipun whatsapp-web.js kadang kesulitan me-resolve LID secara instan
    if (authorId.endsWith('@lid')) {
        logger.warn(`[WARNING] Menerima format @lid dari WAG: ${authorId}`);
    }

    // [DIAGNOSTIK] Log setiap pesan masuk agar admin tahu ID-nya
    logger.info(`[DEBUG] Pesan masuk dari authorId: ${authorId} di chatId: ${chatId} | Text: ${rawText}`);
    
    if (!chatId || !authorId) return;

    // --- RBAC CHECK ---
    const isSuperadmin = SUPERADMINS.includes(authorId);
    const isViewer = VIEWERS.includes(authorId);
    const isWhitelist = isSuperadmin || isViewer;
    const isGroup = chatId.endsWith("@g.us");

    let isAllowedToChat = false;
    
    if (isGroup) {
      if (PUBLIC_GROUPS.includes(chatId)) {
        isAllowedToChat = true; // Anyone in public group can chat
      } else if (RESTRICTED_GROUPS.includes(chatId)) {
        isAllowedToChat = isWhitelist; // Only whitelisted in restricted group
      }
    } else {
      isAllowedToChat = isWhitelist; // Private chat requires whitelist
    }

    const canRunCommands = isSuperadmin || (isViewer && isAllowedToChat);

    if (isCommand) {
      // ==========================================
      // 🛡️ COMMAND HANDLER
      // ==========================================
      
      // If not superadmin and not allowed to run viewer commands -> silent drop
      if (!canRunCommands && !isSuperadmin) return; 

      if (commandText === "!ping") {
        logger.info(`[Ping] Menerima !ping dari ${authorId}`);
        return await client.sendMessage(chatId, "pong 🏓");
      } 
      
      if (commandText === "!wagid") {
        if (isGroup) {
          logger.info(`[WAG ID] Menerima !wagid dari grup ${chatId}`);
          return await client.sendMessage(chatId, `ID Grup: ${chatId}`);
        } else {
          return await client.sendMessage(chatId, "Perintah !wagid hanya dapat digunakan di dalam grup WhatsApp.");
        }
      }

      if (commandText === "!help" || commandText === "!menu") {
        let helpMsg = `🤖 *Sangsakala Wabot Menu*\n\n🔹 *!ping* - Cek status bot\n🔹 *!wagid* - Cek ID WAG ini`;
        if (isSuperadmin) {
          helpMsg += `\n\n*ChatOps & Server (Superadmin):*\n⚠️ *!exec <cmd>* - Eksekusi terminal Linux\n🧠 *!models* - Daftar model AI\n🧠 *!setmodel <alias>* - Ganti otak AI`;
        }
        helpMsg += `\n\n_(Kirim pesan tanpa ! untuk ngobrol dengan AI)_`;
        return await client.sendMessage(chatId, helpMsg);
      }

      // --- SUPERADMIN ONLY COMMANDS ---
      if (!isSuperadmin) {
        if (commandText.startsWith("!exec ") || commandText.startsWith("!setmodel ") || commandText === "!models") {
           return await client.sendMessage(chatId, "❌ Akses ditolak. Anda tidak memiliki izin Superadmin.");
        }
        return; 
      }

      if (commandText === "!models") {
        let modelList = `🤖 *Daftar Model AI Tersedia:*\n`;
        for (const [alias, modelName] of Object.entries(AVAILABLE_MODELS)) {
          modelList += `- *${alias}* ${currentAiModelAlias === alias ? '(Aktif saat ini)' : ''}\n`;
        }
        modelList += `\n💡 _Ketik !setmodel <alias> untuk mengganti._`;
        return await client.sendMessage(chatId, modelList);
      }

      if (commandText.startsWith("!setmodel ")) {
        const targetAlias = commandText.replace("!setmodel ", "").trim();
        if (AVAILABLE_MODELS[targetAlias]) {
          currentAiModelAlias = targetAlias;
          return await client.sendMessage(chatId, `✅ *Model AI berhasil diganti!*\nSekarang Wabot menggunakan mode: *${targetAlias}* (${AVAILABLE_MODELS[targetAlias]}).`);
        } else {
          return await client.sendMessage(chatId, `❌ *Model tidak ditemukan.*\nGunakan !models untuk melihat daftar yang valid.`);
        }
      }

      if (rawText.startsWith("!exec ")) {
        const cmdToRun = rawText.substring(6).trim();
        if (!cmdToRun) return await client.sendMessage(chatId, "❌ Perintah tidak boleh kosong.");
        
        await client.sendMessage(chatId, `⏳ _Sedang mengeksekusi di server..._\n\`> ${cmdToRun}\``);
        
        exec(cmdToRun, (error, stdout, stderr) => {
          let output = "";
          if (error) {
            output += `❌ *ERROR (Code: ${error.code})*\n${error.message}\n`;
          }
          if (stderr) {
            output += `⚠️ *STDERR*\n${stderr}\n`;
          }
          if (stdout) {
            output += `✅ *STDOUT*\n${stdout}\n`;
          }
          if (!output) output = "✅ _(Selesai tanpa output)_";
          
          // Truncate if too long (WA limit is ~65k, but keep it readable)
          if (output.length > 4000) {
             output = output.substring(0, 4000) + "\n... [TRUNCATED]";
          }
          client.sendMessage(chatId, "```\n" + output + "\n```");
        });
        return;
      }

    } else {
      // ==========================================
      // 🧠 AI CONVERSATION HANDLER
      // ==========================================
      
      // Silent drop if unauthorized
      if (!isAllowedToChat) return;

      if (activeProcessing[chatId]) {
         return await client.sendMessage(chatId, "⏳ _Tunggu sebentar ya, saya masih memikirkan jawaban pesan sebelumnya..._");
      }

      activeProcessing[chatId] = true;

      try {
        await client.sendMessage(chatId, "⏳ _Sedang diproses oleh Agen Antigravity..._");
        const modelName = AVAILABLE_MODELS[currentAiModelAlias] || "gemini-flash-latest";
        const responseText = await generateContent(modelName, rawText, isSuperadmin, chatId, authorId);
        await client.sendMessage(chatId, responseText);
      } catch (err) {
        logger.error("[AI Error]", err);
        if (isSuperadmin) {
          await client.sendMessage(chatId, `❌ *Gagal memproses AI:* ${err.message}`);
        }
      } finally {
        delete activeProcessing[chatId];
      }
    }

  } catch (error) {
    logger.error("[Error] Gagal memproses pesan:", error);
  }
});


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
        if (numberId && numberId._serialized && !numberId._serialized.endsWith("@lid")) {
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
