const {Client, LocalAuth, MessageMedia} = require("whatsapp-web.js");
const qrcode = require("qrcode-terminal");
const express = require("express");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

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
  console.log(`[${time}][POST /webhook-kirim] Jenis: ${jenisPost} | Ke: ${nomor}`);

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
      console.log(`[${time}][Berhasil][${jenisPost}] Terkirim ke ${chatId}`);
    } else {
      await client.sendMessage(chatId, pesan);
      console.log(`[${time}][Berhasil][${jenisPost}] Terkirim ke ${chatId}`);
    }

    return res.status(200).json({success: true, message: "Pesan berhasil dikirim!"});
  } catch (error) {
    console.error(`[${time}][Error][${jenisPost}] Gagal mengirim pesan ke ${nomor}:`, error.message);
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
    console.error(`[${time}][Error] Gagal mengecek nomor ${nomor}:`, error.message);
    return res.status(500).json({ success: false, valid: false, error: error.message });
  }
});

// ==========================================
// 🐙 GITHUB WEBHOOK HANDLER
// ==========================================
const GITHUB_DEFAULT_TARGET = process.env.GITHUB_NOTIF_TARGET || "120363432450781594@g.us";
const GITHUB_WEBHOOK_SECRET = process.env.GITHUB_WEBHOOK_SECRET || "";

function verifyGitHubSignature(req) {
  if (!GITHUB_WEBHOOK_SECRET) return true; // Jika secret tidak diset di env, lewati verifikasi
  const signature = req.headers["x-hub-signature-256"];
  if (!signature) return false;

  try {
    const hmac = crypto.createHmac("sha256", GITHUB_WEBHOOK_SECRET);
    const raw = req.rawBody || Buffer.from(JSON.stringify(req.body || {}));
    const digest = Buffer.from("sha256=" + hmac.update(raw).digest("hex"), "utf8");
    const checksum = Buffer.from(signature, "utf8");
    if (checksum.length !== digest.length) return false;
    return crypto.timingSafeEqual(digest, checksum);
  } catch (err) {
    console.error("[GitHub Webhook] Signature verification error:", err.message);
    return false;
  }
}

function formatGitHubMessage(event, body) {
  const repoName = body.repository?.full_name || body.repository?.name || "Unknown Repo";
  const repoUrl = body.repository?.html_url || "";
  const sender = body.sender?.login || body.pusher?.name || "GitHub User";

  // 1. PING EVENT (Saat webhook pertama kali dipasang atau ditekan Ping)
  if (event === "ping") {
    const zen = body.zen ? `\n💬 _"${body.zen}"_` : "";
    return (
      `🏓 *[GITHUB WEBHOOK PING]*\n` +
      `📦 *Repository:* ${repoName}\n` +
      `👤 *Sender:* ${sender}\n` +
      `✅ _Webhook berhasil terhubung ke Sangsakala Bot!_${zen}`
    );
  }

  // 2. PUSH EVENT
  if (event === "push") {
    const ref = body.ref || "";
    const isTag = ref.startsWith("refs/tags/");
    const isBranch = ref.startsWith("refs/heads/");
    const targetRef = isTag 
      ? `🏷️ Tag: ${ref.replace("refs/tags/", "")}` 
      : isBranch 
        ? `🌿 Branch: ${ref.replace("refs/heads/", "")}` 
        : `Ref: ${ref}`;

    // Tag atau branch dihapus
    if (body.deleted) {
      return (
        `🗑️ *[GITHUB PUSH - DELETED]*\n` +
        `📦 *Repo:* ${repoName}\n` +
        `🔖 *Target:* ${targetRef}\n` +
        `👤 *By:* ${sender}`
      );
    }

    // Tag baru dibuat
    if (isTag && body.created) {
      const tagCommit = body.head_commit?.message || "New tag created";
      return (
        `🏷️ *[GITHUB NEW TAG]*\n` +
        `📦 *Repo:* ${repoName}\n` +
        `🔖 *Tag:* ${ref.replace("refs/tags/", "")}\n` +
        `👤 *By:* ${sender}\n` +
        `📝 *Note:* ${tagCommit}`
      );
    }

    // Branch baru dibuat
    const isNewBranch = isBranch && body.created;
    const forced = body.forced ? " ⚠️ _(FORCE PUSH)_" : "";
    const titleTag = isNewBranch ? `🌱 *[GITHUB NEW BRANCH]*${forced}` : `🚀 *[GITHUB NEW PUSH]*${forced}`;

    const commits = body.commits || [];
    let msg = `${titleTag}\n`;
    msg += `📦 *Repo:* ${repoName}\n`;
    msg += `🔖 *${targetRef}*\n`;
    msg += `👤 *Pusher:* ${sender}\n`;
    msg += `🔢 *Total Commits:* ${commits.length}\n`;

    if (commits.length > 0) {
      msg += `\n📝 *Daftar Commit:*\n`;
      // Tampilkan maksimal 7 commit agar tidak banjir spam di WAG
      const maxCommits = 7;
      const displayCommits = commits.slice(0, maxCommits);
      displayCommits.forEach((c) => {
        const shortHash = c.id ? c.id.substring(0, 7) : "";
        const commitMsg = (c.message || "").split("\n")[0]; // Ambil baris pertama
        const author = c.author?.name || sender;
        const commitUrl = c.url ? `\n   🔗 ${c.url}` : "";
        msg += `• [\`${shortHash}\`] ${commitMsg} _(${author})_${commitUrl}\n`;
      });
      if (commits.length > maxCommits) {
        msg += `_...dan ${commits.length - maxCommits} commit lainnya._\n`;
      }
    }

    if (body.compare) {
      msg += `\n🔍 *Compare:* ${body.compare}`;
    }

    return msg;
  }

  // 3. PULL REQUEST EVENT
  if (event === "pull_request") {
    const action = (body.action || "").toUpperCase();
    const pr = body.pull_request || {};
    const prTitle = pr.title || "";
    const prNum = pr.number || body.number || "";
    const prUrl = pr.html_url || "";
    const merged = pr.merged ? " *(MERGED)*" : "";

    return (
      `🔀 *[GITHUB PULL REQUEST: ${action}${merged}]*\n` +
      `📦 *Repo:* ${repoName}\n` +
      `📌 *PR #${prNum}:* ${prTitle}\n` +
      `👤 *User:* ${sender}\n` +
      `🌿 *Branch:* ${pr.head?.ref || "?"} ➔ ${pr.base?.ref || "?"}\n` +
      `🔗 *URL:* ${prUrl}`
    );
  }

  // 4. RELEASE EVENT
  if (event === "release") {
    const action = (body.action || "").toUpperCase();
    const release = body.release || {};
    const tagName = release.tag_name || "";
    const relName = release.name || tagName;
    const isPrerelease = release.prerelease ? " _(Pre-release)_" : "";

    return (
      `🎉 *[GITHUB RELEASE: ${action}]*${isPrerelease}\n` +
      `📦 *Repo:* ${repoName}\n` +
      `🏷️ *Tag:* ${tagName}\n` +
      `📢 *Name:* ${relName}\n` +
      `👤 *By:* ${sender}\n` +
      `🔗 *URL:* ${release.html_url || repoUrl}`
    );
  }

  // 5. ISSUES EVENT
  if (event === "issues") {
    const action = (body.action || "").toUpperCase();
    const issue = body.issue || {};

    return (
      `🐞 *[GITHUB ISSUE: ${action}]*\n` +
      `📦 *Repo:* ${repoName}\n` +
      `📌 *Issue #${issue.number}:* ${issue.title || ""}\n` +
      `👤 *By:* ${sender}\n` +
      `🔗 *URL:* ${issue.html_url || ""}`
    );
  }

  // 6. WORKFLOW RUN (CI/CD)
  if (event === "workflow_run") {
    const run = body.workflow_run || {};
    const conclusion = run.conclusion ? run.conclusion.toUpperCase() : (run.status || "").toUpperCase();
    const icon = conclusion === "SUCCESS" ? "✅" : conclusion === "FAILURE" ? "❌" : "⚙️";

    return (
      `${icon} *[GITHUB ACTIONS: ${conclusion}]*\n` +
      `📦 *Repo:* ${repoName}\n` +
      `⚡ *Workflow:* ${run.name || "Action"}\n` +
      `🌿 *Branch:* ${run.head_branch || ""}\n` +
      `👤 *Triggered by:* ${sender}\n` +
      `🔗 *Run URL:* ${run.html_url || ""}`
    );
  }

  // 7. GENERIC FALLBACK UNTUK EVENT LAINNYA
  return (
    `🔔 *[GITHUB EVENT: ${event.toUpperCase()}]*\n` +
    `📦 *Repo:* ${repoName}\n` +
    `👤 *Sender:* ${sender}\n` +
    `ℹ️ Action: ${body.action || "triggered"}\n` +
    `🔗 *URL:* ${repoUrl}`
  );
}

// Endpoint fleksibel: POST /webhook/github atau POST /webhook/github/:to
// Jika :to tidak diisi, default menggunakan GITHUB_DEFAULT_TARGET (grup [LOG] Update Project Github)
app.post(["/webhook/github", "/webhook/github/:to"], async (req, res) => {
  const time = getLogTime();
  const event = req.headers["x-github-event"] || "push";
  const customTo = req.params.to ? decodeURIComponent(req.params.to).trim() : null;
  const targetRecipient = customTo || GITHUB_DEFAULT_TARGET;

  console.log(`[${time}][POST /webhook/github] Event: ${event} | Target: ${targetRecipient}`);

  // Verifikasi Secret (opsional, jika diset di env)
  if (!verifyGitHubSignature(req)) {
    console.warn(`[${time}][GitHub Webhook] Invalid signature from IP: ${req.ip}`);
    return res.status(401).json({ success: false, error: "Invalid HMAC signature" });
  }

  // Cek payload kosong
  if (!req.body || Object.keys(req.body).length === 0) {
    return res.status(400).json({ success: false, error: "Empty webhook payload" });
  }

  const messageText = formatGitHubMessage(event, req.body);

  // Normalisasi recipient ID (grup @g.us atau nomor pribadi @c.us)
  let targetChatId = targetRecipient;
  if (!targetChatId.endsWith("@g.us") && !targetChatId.endsWith("@c.us")) {
    let clean = targetChatId.replace(/\D/g, "");
    if (clean.startsWith("0")) clean = "62" + clean.slice(1);
    targetChatId = clean + "@c.us";
  }

  // Kirim respon 200 secepatnya ke GitHub (GitHub timeout 10 detik)
  res.status(200).json({ success: true, event, target: targetChatId });

  // Kirim WhatsApp secara asinkron
  try {
    await client.sendMessage(targetChatId, messageText);
    console.log(`[${time}][GitHub Webhook] Notifikasi '${event}' terkirim ke ${targetChatId}`);
  } catch (sendErr) {
    console.error(`[${time}][GitHub Webhook] Gagal mengirim pesan ke ${targetChatId}:`, sendErr.message);
  }
});

client.initialize();
app.listen(PORT, () => {
 console.log("Server API berjalan lokal di http://localhost:" + PORT);
});