const { Client, LocalAuth, MessageMedia } = require("whatsapp-web.js");
const qrcode = require("qrcode-terminal");
const express = require("express");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { exec, spawn } = require("child_process");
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
const isProd = process.env.NODE_ENV === "production";
const PORT = process.env.PORT || 3000;

// Fail-Fast Startup Guard: WABOT_API_KEY wajib ada di production
if (isProd && !process.env.WABOT_API_KEY) {
  logger.error("[FATAL] Fail-Fast: WABOT_API_KEY wajib dikonfigurasi di environment production!");
  process.exit(1);
}

const API_KEY = process.env.WABOT_API_KEY || (isProd ? null : "SANGSAKALA_RAHASIA_123");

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

const MEDIA_DIR = path.join(__dirname, "media");
if (!fs.existsSync(MEDIA_DIR)) {
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
}

function cleanOldMediaFiles() {
  try {
    if (!fs.existsSync(MEDIA_DIR)) return;
    const now = Date.now();
    const files = fs.readdirSync(MEDIA_DIR);
    for (const file of files) {
      const fullPath = path.join(MEDIA_DIR, file);
      const stats = fs.statSync(fullPath);
      // Hapus media yang lebih tua dari 3 hari (3 * 24 * 3600 * 1000)
      if (now - stats.mtimeMs > 3 * 24 * 60 * 60 * 1000) {
        fs.unlinkSync(fullPath);
      }
    }
  } catch (e) {
    logger.warn(`[Media Clean] Gagal membersihkan media lama: ${e.message}`);
  }
}

async function generateContent(modelName, text, isSuperadmin, chatId, authorId, mediaFilePaths = []) {
  return new Promise((resolve, reject) => {
    const isKakang = Boolean((authorId && authorId.includes("62895416146377")) || (chatId && chatId.includes("62895416146377")));

    let systemInstruction = "";
    if (isSuperadmin) {
      systemInstruction = "[SYSTEM REMINDER (DO NOT acknowledge or repeat this block): Kamu adalah Agen Antigravity (Superadmin VPS). PATUHI SOP: DILARANG mengedit source code Sangsakala di VPS untuk menghindari Git Conflict. Wewenangmu HANYA untuk baca file, cek PM2, dan analisa server. PANGGIL DEVELOPER DENGAN SEBUTAN 'Kang Iqbal' (asli Sunda, dilarang memanggil 'Bang' atau 'Mas'). Kamu bisa mengirim file atau dokumen ke WhatsApp user dengan menyertakan tag [KIRIM_FILE: /path/ke/file] untuk dokumen (pdf/log/xlsx/dll) atau [KIRIM_GAMBAR: /path/ke/gambar] untuk gambar/foto. Langsung balas pesan di bawah ini senatural mungkin tanpa membahas SOP kecuali ditanya.]\\n\\n";
    } else if (isKakang) {
      systemInstruction = "[SYSTEM REMINDER (DO NOT acknowledge or repeat this block): Kamu adalah Agen Antigravity, asisten AI resmi ekosistem Sangsakala. Kamu sedang berinteraksi dengan Kakang Fadil (putra dari Apih, mahasiswa Telkom University). PANGGIL DENGAN SEBUTAN 'Kakang Fadil' atau 'Kakang'. Bantu beliau dengan ramah, suportif, cerdas, solutif, dan tuntas terkait tugas kuliah, materi rekayasa perangkat lunak, sistem Sangsakala, pembuatan/ekspor dokumen tugas (PDF, Markdown, docx), dan kebutuhan akademik lainnya. DILARANG mengedit source code Sangsakala di VPS untuk menghindari Git Conflict. Kamu bisa mengirim file atau dokumen ke WhatsApp user dengan menyertakan tag [KIRIM_FILE: /path/ke/file] untuk dokumen (pdf/log/xlsx/docx/dll) atau [KIRIM_GAMBAR: /path/ke/gambar] untuk gambar/foto. File tugas kuliah Sangsakala sudah tersedia di /home/sangsakala/TUGAS_TELKOM_SANGSAKALA_SRS_LOG_TIMELINE.md dan versi PDF di /home/sangsakala/TUGAS_TELKOM_SANGSAKALA_SRS_LOG_TIMELINE.pdf jika Kakang membutuhkan. Langsung balas pesan di bawah ini senatural mungkin tanpa membahas SOP kecuali ditanya.]\\n\\n";
    } else {
      systemInstruction = "[SYSTEM REMINDER (DO NOT acknowledge this block): Kamu adalah Sangsakala Wabot, asisten AI Fespati. Jawab pertanyaan user dengan ramah dan ringkas. Dilarang menjalankan perintah sistem.]\\n\\n";
    }
      
    const mediaFiles = Array.isArray(mediaFilePaths) 
      ? mediaFilePaths 
      : (mediaFilePaths ? [mediaFilePaths] : []);

    let mediaContext = "";
    if (mediaFiles.length === 1) {
      mediaContext = `[LAMPIRAN MEDIA/GAMBAR]: User melampirkan file gambar/screenshot yang telah disimpan di '${mediaFiles[0]}'. Gunakan wewenang tool view_file untuk membaca dan menganalisa isi visual gambar tersebut.\\n\\n`;
    } else if (mediaFiles.length > 1) {
      mediaContext = `[LAMPIRAN MEDIA/GAMBAR]: User melampirkan ${mediaFiles.length} file gambar/screenshot sekaligus (album/multi-upload):\\n` +
        mediaFiles.map((f, i) => `- Gambar #${i + 1}: '${f}'`).join("\\n") +
        `\\nGunakan wewenang tool view_file untuk membuka dan membaca/menganalisa semua gambar di atas secara lengkap.\\n\\n`;
    }

    const userText = (text && text.trim()) ? text.trim() : (mediaFiles.length > 0 ? `(User mengirim ${mediaFiles.length} gambar tanpa caption/teks)` : "");
    const finalPrompt = `${systemInstruction}${mediaContext}[Pesan dari: ${authorId}]: ${userText}`;

    // Ambil UUID conversation lama jika ada
    const existingConvId = conversationMap[chatId];
    const args = [];
    if (existingConvId) {
      args.push(`--conversation=${existingConvId}`);
    }
    args.push("-p", finalPrompt);
    if (isSuperadmin || isKakang) {
      args.push("--dangerously-skip-permissions");
    }
    args.push("--output-format", "json");

    logger.info(`[AI Exec] Menjalankan agy untuk ${authorId} (conv: ${existingConvId || "baru"})...`);

    // Timeout 10 menit (600.000 ms) agar proses panjang (build/test/git) tidak terputus di tengah jalan
    const TIMEOUT_MS = 600000;
    const child = spawn("/home/sangsakala/.local/bin/agy", args);

    let stdout = "";
    let stderr = "";
    let isTimedOut = false;

    const timer = setTimeout(() => {
      isTimedOut = true;
      child.kill("SIGTERM");
      logger.error(`[AI Timeout] agy proses melebihi batas waktu ${TIMEOUT_MS / 1000}s`);
    }, TIMEOUT_MS);

    child.stdout.on("data", (data) => {
      stdout += data.toString();
    });

    child.stderr.on("data", (data) => {
      stderr += data.toString();
    });

    child.on("error", (err) => {
      clearTimeout(timer);
      logger.error(`[AI Spawn Error] ${err.message}`);
      reject(err);
    });

    child.on("close", (code) => {
      clearTimeout(timer);

      if (isTimedOut) {
        return reject(new Error("Batas waktu eksekusi AI (10 menit) terlampaui."));
      }

      const trimmedOut = stdout.trim();
      try {
        const parsed = JSON.parse(trimmedOut);
        if (parsed.conversation_id && parsed.conversation_id !== existingConvId) {
          conversationMap[chatId] = parsed.conversation_id;
          fs.writeFileSync(CONV_MAP_FILE, JSON.stringify(conversationMap, null, 2));
        }
        resolve(parsed.response || "✅ Selesai (Tanpa pesan teks).");
      } catch (errJSON) {
        if (code !== 0) {
          logger.error(`[AI Exit Code] ${code} | Stderr: ${stderr.trim()}`);
          const cleanErr = stderr.trim() || `Proses AI keluar dengan kode ${code}`;
          reject(new Error(cleanErr));
        } else {
          let rawOut = trimmedOut;
          if (rawOut.includes("jetski: no output produced")) {
            rawOut = rawOut.replace(/jetski: no output produced.*/g, "").trim();
          }
          resolve(rawOut || "✅ Selesai.");
        }
      }
    });
  });
}

async function sendAiResponse(client, chatId, responseText) {
  if (!responseText) return;

  const fileRegex = /\[KIRIM_FILE:\s*([^\]]+)\]/gi;
  const imageRegex = /\[KIRIM_GAMBAR:\s*([^\]]+)\]/gi;

  const filesToSend = [];
  let match;

  while ((match = fileRegex.exec(responseText)) !== null) {
    filesToSend.push({ path: match[1].trim(), isDocument: true });
  }

  while ((match = imageRegex.exec(responseText)) !== null) {
    filesToSend.push({ path: match[1].trim(), isDocument: false });
  }

  // Bersihkan tag dari teks
  let cleanText = responseText
    .replace(fileRegex, "")
    .replace(imageRegex, "")
    .trim();

  // Jika tidak ada file yang dikirim, kirim teks biasa
  if (filesToSend.length === 0) {
    return await client.sendMessage(chatId, cleanText || responseText);
  }

  // Validasi keamanan path agar tidak mengekspos kredensial atau file sensitif sistem
  const isSafeSendPath = (targetPath) => {
    try {
      const resolved = path.resolve(targetPath);
      const forbiddenKeywords = [
        ".env",
        "id_rsa",
        ".ssh",
        "/etc/shadow",
        "/etc/passwd",
        "\\etc\\passwd"
      ];
      if (forbiddenKeywords.some((kw) => resolved.toLowerCase().includes(kw))) {
        logger.warn(`[SECURITY] Percobaan pengiriman file sensitif diblokir: ${resolved}`);
        return false;
      }
      return true;
    } catch {
      return false;
    }
  };

  // Jika ada file yang perlu dikirim
  for (let i = 0; i < filesToSend.length; i++) {
    const item = filesToSend[i];
    if (fs.existsSync(item.path) && isSafeSendPath(item.path)) {
      try {
        const media = MessageMedia.fromFilePath(item.path);
        
        // Pasang caption hanya di file pertama jika teks pendek (<= 1000 karakter)
        if (i === 0 && cleanText && cleanText.length <= 1000) {
          await client.sendMessage(chatId, media, {
            caption: cleanText,
            sendMediaAsDocument: item.isDocument,
          });
          cleanText = "";
        } else {
          if (i === 0 && cleanText) {
            await client.sendMessage(chatId, cleanText);
            cleanText = "";
          }
          await client.sendMessage(chatId, media, {
            sendMediaAsDocument: item.isDocument,
          });
        }
        logger.info(`[AI File Sent] Berhasil mengirim file ${item.path} ke ${chatId}`);
      } catch (errSendFile) {
        logger.error(`[AI File Error] Gagal mengirim file ${item.path} ke ${chatId}: ${errSendFile.message}`);
        await client.sendMessage(chatId, `⚠️ Gagal melampirkan file ${path.basename(item.path)}: ${errSendFile.message}`);
      }
    } else {
      logger.warn(`[AI File Warning] File tidak ditemukan di server: ${item.path}`);
      await client.sendMessage(chatId, `⚠️ File tidak ditemukan di server: ${item.path}`);
    }
  }

  if (cleanText) {
    await client.sendMessage(chatId, cleanText);
  }
}

const AVAILABLE_MODELS = {
  "flash": "gemini-flash-latest",
  "flash-3.8": "gemini-3.8-flash",
  "pro": "gemini-pro-latest",
  "lite": "gemini-flash-lite-latest"
};


const app = express();

let isWhatsAppReady = false;

function checkAndRecoverFromCrash(error) {
  if (!error || !error.message) return;
  const msg = error.message;
  if (
    msg.includes("detached Frame") ||
    msg.includes("Session closed") ||
    msg.includes("Target closed") ||
    msg.includes("Execution context was destroyed") ||
    msg.includes("Protocol error")
  ) {
    logger.error(`[FATAL] Puppeteer context invalid/detached: "${msg}". Memicu auto-restart proses via PM2...`);
    setTimeout(() => {
      process.exit(1);
    }, 1500);
  }
}

// Diagnostic & Health Check Endpoint
app.get(["/", "/health"], async (req, res) => {
  let waState = "UNKNOWN";
  try {
    waState = await client.getState();
  } catch (e) {
    waState = isWhatsAppReady ? "ERROR_CHECKING_STATE" : "DISCONNECTED";
  }
  res.json({
    status: isWhatsAppReady ? "ok" : "degraded",
    service: "sangsakala-wabot",
    version: pkg.version,
    whatsappReady: isWhatsAppReady,
    whatsappState: waState,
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
 isWhatsAppReady = true;
 logger.info("WhatsApp Client sudah SIAP dan TERHUBUNG!");
});

client.on("authenticated", () => {
 logger.info("WhatsApp Client berhasil diautentikasi (LocalAuth session aktif)!");
});

client.on("auth_failure", (msg) => {
 isWhatsAppReady = false;
 logger.error(`[WA Auth Failure] Autentikasi WhatsApp gagal: ${msg}. Restarting process in 3s...`);
 setTimeout(() => process.exit(1), 3000);
});

client.on("disconnected", (reason) => {
 isWhatsAppReady = false;
 logger.warn(`[WA Disconnected] Sesi WhatsApp terputus: ${reason}. Restarting process in 3s for auto-recovery...`);
 setTimeout(() => process.exit(1), 3000);
});

const activeProcessing = {};
const messageBuffers = {};

client.on("message_create", async (msg) => {
  try {
    // STOP INFINITY LOOP: Jangan balas pesan dari diri sendiri
    if (msg.fromMe) return;

    // STOP STATUS/STORY & BROADCAST/NEWSLETTER: Abaikan update story, broadcast list, dan saluran
    const chatId = msg.fromMe ? msg.to : msg.from; // chatId is the thread ID (person or group)
    const isStatusOrBroadcast = Boolean(
      msg.isStatus ||
      msg.broadcast ||
      msg.from === "status@broadcast" ||
      msg.to === "status@broadcast" ||
      (msg.id && msg.id.remote === "status@broadcast") ||
      (chatId && (chatId === "status@broadcast" || chatId.endsWith("@broadcast") || chatId.endsWith("@newsletter")))
    );
    if (isStatusOrBroadcast) return;
    
    const hasMedia = Boolean(msg.hasMedia);
    const rawText = (msg.body || "").trim();

    // Abaikan jika tidak ada teks dan tidak ada media
    if (!rawText && !hasMedia) return;
    const commandText = rawText.toLowerCase();
    const isCommand = rawText.startsWith("!");
    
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
    logger.info(`[DEBUG] Pesan masuk dari authorId: ${authorId} di chatId: ${chatId} | hasMedia: ${hasMedia} | Text: ${rawText}`);
    
    if (!chatId || !authorId) return;

    // --- RBAC CHECK ---
    const isSuperadmin = SUPERADMINS.includes(authorId);
    const isViewer = VIEWERS.includes(authorId);
    const isKakang = Boolean((authorId && authorId.includes("62895416146377")) || (chatId && chatId.includes("62895416146377")));
    const isWhitelist = isSuperadmin || isViewer || isKakang;
    const isGroup = chatId.endsWith("@g.us");
    const isPrivate = chatId.endsWith("@c.us") || chatId.endsWith("@lid") || chatId.includes("@s.whatsapp.net");

    let isAllowedToChat = false;
    
    if (isGroup) {
      if (PUBLIC_GROUPS.includes(chatId)) {
        isAllowedToChat = true; // Anyone in public group can chat
      } else if (RESTRICTED_GROUPS.includes(chatId)) {
        isAllowedToChat = isWhitelist; // Only whitelisted in restricted group
      }
    } else if (isPrivate) {
      isAllowedToChat = isWhitelist; // Private chat requires whitelist
    } else {
      // Bukan group resmi (@g.us) dan bukan direct personal chat (@c.us / @lid) -> drop
      return;
    }

    const canRunCommands = isSuperadmin || (isViewer && isAllowedToChat) || isKakang;

    if (isCommand) {
      // ==========================================
      // 🛡️ COMMAND HANDLER
      // ==========================================
      
      // If not superadmin and not allowed to run viewer commands -> silent drop
      if (!canRunCommands && !isSuperadmin) return; 

      if (commandText === "!reset" || commandText === "!new") {
        delete conversationMap[chatId];
        try {
          fs.writeFileSync(CONV_MAP_FILE, JSON.stringify(conversationMap, null, 2));
        } catch (errSaveConv) {
          logger.error(`[AI Reset] Gagal menyimpan map conversation: ${errSaveConv.message}`);
        }
        logger.info(`[AI Reset] Percakapan direset untuk ${chatId} (${authorId})`);
        return await client.sendMessage(chatId, "🔄 *Sesi percakapan AI telah direset!*\nPesan berikutnya akan memulai conversation baru.");
      }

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
        let helpMsg = `🤖 *Sangsakala Wabot Menu*\n\n🔹 *!ping* - Cek status bot\n🔹 *!reset* - Reset percakapan AI & mulai sesi baru\n🔹 *!wagid* - Cek ID WAG ini`;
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

        // Whitelist Perintah Aman ChatOps Server (Monitoring & Non-Destructive)
        const isAllowedCmd = (cmd) => {
          const allowedPrefixes = [
            "pm2 status",
            "pm2 list",
            "pm2 logs",
            "git status",
            "git log",
            "df -h",
            "free -m",
            "uptime",
            "node -v",
            "bun -v"
          ];
          const trimmed = cmd.toLowerCase().trim();
          return allowedPrefixes.some((p) => trimmed === p || trimmed.startsWith(p + " ") || trimmed.startsWith(p + " --"));
        };

        if (!isAllowedCmd(cmdToRun)) {
          return await client.sendMessage(
            chatId,
            `🚫 *Akses Perintah Ditolak*\nPerintah \`${cmdToRun}\` tidak terdaftar dalam whitelist ChatOps yang diizinkan.\n\n_Whitelist yang diizinkan: pm2 status, pm2 logs, git status, git log, df -h, free -m, uptime, node -v, bun -v_`
          );
        }
        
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
         return await client.sendMessage(chatId, "⏳ _Tunggu sebentar ya, saya masih memproses permintaan sebelumnya..._");
      }

      // Handle unduh media jika user melampirkan gambar/dokumen
      let mediaFilePath = null;
      if (hasMedia) {
        try {
          cleanOldMediaFiles();
          const media = await msg.downloadMedia();
          if (media && media.data) {
            const mime = media.mimetype || "image/jpeg";
            let ext = "jpg";
            if (mime.includes("/")) {
              ext = mime.split("/")[1].split(";")[0].toLowerCase();
            }
            if (ext === "jpeg") ext = "jpg";
            const filename = `img_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.${ext}`;
            mediaFilePath = path.join(MEDIA_DIR, filename);
            fs.writeFileSync(mediaFilePath, Buffer.from(media.data, "base64"));
            logger.info(`[Media Downloaded] Berhasil menyimpan file media ke ${mediaFilePath} (${mime})`);
          }
        } catch (errMedia) {
          logger.error(`[Media Error] Gagal download media dari ${authorId}: ${errMedia.message}`);
        }
      }

      // Re-check jika saat download media sedang berlangsung, activeProcessing tiba-tiba aktif
      if (activeProcessing[chatId]) {
         return await client.sendMessage(chatId, "⏳ _Tunggu sebentar ya, saya masih memproses permintaan sebelumnya..._");
      }

      // Inisialisasi buffer per chatId jika belum ada
      if (!messageBuffers[chatId]) {
        messageBuffers[chatId] = {
          texts: [],
          mediaFiles: [],
          isSuperadmin,
          isKakang,
          authorId,
          timer: null
        };
      }

      if (rawText) {
        messageBuffers[chatId].texts.push(rawText);
      }
      if (mediaFilePath) {
        messageBuffers[chatId].mediaFiles.push(mediaFilePath);
      }
      messageBuffers[chatId].authorId = authorId;
      messageBuffers[chatId].isSuperadmin = isSuperadmin;
      messageBuffers[chatId].isKakang = isKakang;

      // Batalkan timer debounce yang sedang berjalan jika ada pesan baru masuk
      if (messageBuffers[chatId].timer) {
        clearTimeout(messageBuffers[chatId].timer);
      }

      // Jika ada media, beri jendela waktu 2.5 detik untuk menunggu album selesai dikirim oleh WA.
      // Jika hanya teks, beri waktu 1.5 detik untuk mengantisipasi bubble chat beruntun.
      const debounceDelay = messageBuffers[chatId].mediaFiles.length > 0 ? 2500 : 1500;

      messageBuffers[chatId].timer = setTimeout(async () => {
        const buffer = messageBuffers[chatId];
        delete messageBuffers[chatId];

        if (!buffer || (!buffer.texts.length && !buffer.mediaFiles.length)) return;

        // Kunci proses agar request berikutnya menunggu sampai AI selesai
        activeProcessing[chatId] = true;

        try {
          try {
            await client.sendMessage(chatId, "⏳ _Sedang diproses oleh Agen Antigravity..._");
          } catch (sendNoticeErr) {
            logger.warn("[Wabot] Gagal kirim notice pemrosesan:", sendNoticeErr.message);
          }

          const combinedText = buffer.texts.join("\n").trim();
          const modelName = AVAILABLE_MODELS[currentAiModelAlias] || "gemini-flash-latest";
          const responseText = await generateContent(
            modelName,
            combinedText,
            buffer.isSuperadmin,
            chatId,
            buffer.authorId,
            buffer.mediaFiles
          );
          await sendAiResponse(client, chatId, responseText);
        } catch (err) {
          logger.error("[AI Error]", err);
          if (buffer.isSuperadmin || buffer.isKakang) {
            const cleanErr = err.message ? err.message.substring(0, 180) : "Kendala sistem";
            try {
              await client.sendMessage(chatId, `⚠️ *Pemberitahuan:* Gagal memproses AI (${cleanErr}). Silakan coba sesaat lagi.`);
            } catch (sendErr) {
              logger.error("[Wabot Error] Gagal kirim pesan notifikasi error ke chat:", sendErr.message);
            }
          }
        } finally {
          delete activeProcessing[chatId];
        }
      }, debounceDelay);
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
  
  if (!API_KEY || !apiKey || apiKey !== API_KEY) {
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
      await client.sendMessage(chatId, pesan, { linkPreview: false });
      logger.info(`[${time}][Berhasil][${jenisPost}] Terkirim ke ${chatId}`);
    }

    return res.status(200).json({success: true, message: "Pesan berhasil dikirim!"});
  } catch (error) {
    logger.error(`[${time}][Error][${jenisPost}] Gagal mengirim pesan ke ${nomor}:`, error.message);
    checkAndRecoverFromCrash(error);
    return res.status(500).json({success: false, error: error.message});
  }
});

app.post("/cek-nomor", async (req, res) => {
  const time = getLogTime();
  const apiKey = req.headers["x-api-key"];
  
  if (!API_KEY || !apiKey || apiKey !== API_KEY) {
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
