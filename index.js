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
  const repoName = body.repository?.name || body.repository?.full_name || "Repository";
  const repoFullName = body.repository?.full_name || repoName;
  const repoUrl = body.repository?.html_url || "";
  const sender = body.sender?.login || body.pusher?.name || "GitHub";

  // 1. PING EVENT
  if (event === "ping") {
    let lines = [];
    lines.push(`*_[${repoFullName}]_* \`Github Ping!\``);
    lines.push(`> *Status:* \`Webhook connected\``);
    if (body.zen) {
      lines.push(`> _"${body.zen}"_`);
    }
    return lines.join("\n");
  }

  // 2. PUSH EVENT
  if (event === "push") {
    const ref = body.ref || "";
    const isTag = ref.startsWith("refs/tags/");
    const isBranch = ref.startsWith("refs/heads/");
    const targetName = isTag 
      ? ref.replace("refs/tags/", "") 
      : isBranch 
        ? ref.replace("refs/heads/", "") 
        : ref;

    // Branch atau tag dihapus
    if (body.deleted) {
      const typeLabel = isTag ? "Tag" : "Branch";
      return (
        `*GITHUB: ${typeLabel.toUpperCase()} DELETED*\n` +
        `> *Repository:* ${repoName}\n` +
        `> *${typeLabel}:* ${targetName}\n` +
        `> *User:* ${sender}`
      );
    }

    // Tag baru dibuat
    if (isTag && body.created) {
      const tagMsg = body.head_commit?.message ? `\n> *Message:* ${body.head_commit.message.split("\n")[0]}` : "";
      return (
        `*GITHUB: NEW TAG*\n` +
        `> *Repository:* ${repoName}\n` +
        `> *Tag:* ${targetName}\n` +
        `> *User:* ${sender}${tagMsg}`
      );
    }

    // Branch baru atau Push commit biasa
    const isNewBranch = isBranch && body.created;
    const forceText = body.forced ? " `(FORCE PUSH)`" : "";
    const commits = body.commits || [];
    const countText = isNewBranch 
      ? `new branch created` 
      : `${commits.length} new commit${commits.length > 1 ? "s" : ""}`;

    let lines = [];
    lines.push(`*_[${repoName}:${targetName}]_* \`${countText}\`${forceText}`);
    lines.push(`> *Pusher:* ${sender}`);

    if (commits.length > 0) {
      lines.push(``);
      lines.push(`*Commits:*`);
      const maxCommits = 7;
      const displayCommits = commits.slice(0, maxCommits);
      displayCommits.forEach((c) => {
        const shortHash = c.id ? c.id.substring(0, 7) : "";
        const commitMsg = (c.message || "").split("\n")[0];
        lines.push(`*[\`${shortHash}\`]* \`${commitMsg}\``);
        if (c.url) {
          lines.push(`> _Commit:_ ${c.url}`);
        }
      });
      if (commits.length > maxCommits) {
        lines.push(`_...dan ${commits.length - maxCommits} commit lainnya._`);
      }
    }

    if (body.compare) {
      lines.push(``);
      lines.push(`*Diff Perubahan:*`);
      lines.push(`> _Compare:_ ${body.compare}`);
    }

    return lines.join("\n");
  }

  // 3. PULL REQUEST EVENT
  if (event === "pull_request") {
    const action = (body.action || "").toUpperCase();
    const pr = body.pull_request || {};
    const prTitle = pr.title || "";
    const prNum = pr.number || body.number || "";
    const prUrl = pr.html_url || "";
    const mergedStatus = pr.merged ? " (MERGED)" : "";

    let lines = [];
    lines.push(`*GITHUB: PULL REQUEST ${action}${mergedStatus}*`);
    lines.push(`> *Repository:* ${repoName}`);
    lines.push(`> *PR #${prNum}:* ${prTitle}`);
    lines.push(`> *User:* ${sender}`);
    if (pr.head?.ref && pr.base?.ref) {
      lines.push(`> *Branch:* ${pr.head.ref} -> ${pr.base.ref}`);
    }
    if (prUrl) {
      lines.push(`> *URL:* ${prUrl}`);
    }
    return lines.join("\n");
  }

  // 4. RELEASE EVENT
  if (event === "release") {
    const action = (body.action || "").toUpperCase();
    const release = body.release || {};
    const tagName = release.tag_name || "";
    const relName = release.name || tagName;

    let lines = [];
    lines.push(`*GITHUB: RELEASE ${action}*`);
    lines.push(`> *Repository:* ${repoName}`);
    lines.push(`> *Tag:* ${tagName}`);
    lines.push(`> *Release:* ${relName}`);
    lines.push(`> *User:* ${sender}`);
    if (release.html_url) {
      lines.push(`> *URL:* ${release.html_url}`);
    }
    return lines.join("\n");
  }

  // 5. ISSUES EVENT
  if (event === "issues") {
    const action = (body.action || "").toUpperCase();
    const issue = body.issue || {};

    let lines = [];
    lines.push(`*GITHUB: ISSUE ${action}*`);
    lines.push(`> *Repository:* ${repoName}`);
    lines.push(`> *Issue #${issue.number}:* ${issue.title || ""}`);
    lines.push(`> *User:* ${sender}`);
    if (issue.html_url) {
      lines.push(`> *URL:* ${issue.html_url}`);
    }
    return lines.join("\n");
  }

  // 6. ISSUE COMMENT & PR COMMENT
  if (event === "issue_comment") {
    const action = (body.action || "").toUpperCase();
    const issue = body.issue || {};
    const comment = body.comment || {};
    const isPR = !!issue.pull_request;
    const typeLabel = isPR ? "PR COMMENT" : "ISSUE COMMENT";
    const commentSnippet = (comment.body || "").split("\n")[0];

    let lines = [];
    lines.push(`*GITHUB: ${typeLabel} ${action}*`);
    lines.push(`> *Repository:* ${repoName}`);
    lines.push(`> *#${issue.number}:* ${issue.title || ""}`);
    lines.push(`> *User:* ${sender}`);
    if (commentSnippet) {
      lines.push(`> *Comment:* ${commentSnippet}`);
    }
    if (comment.html_url || issue.html_url) {
      lines.push(`> *URL:* ${comment.html_url || issue.html_url}`);
    }
    return lines.join("\n");
  }

  // 7. COMMIT COMMENT
  if (event === "commit_comment") {
    const action = (body.action || "").toUpperCase();
    const comment = body.comment || {};
    const shortCommit = comment.commit_id ? comment.commit_id.substring(0, 7) : "";
    const commentSnippet = (comment.body || "").split("\n")[0];

    let lines = [];
    lines.push(`*GITHUB: COMMIT COMMENT ${action}*`);
    lines.push(`> *Repository:* ${repoName}`);
    if (shortCommit) {
      lines.push(`> *Commit:* \`${shortCommit}\``);
    }
    lines.push(`> *User:* ${sender}`);
    if (commentSnippet) {
      lines.push(`> *Comment:* ${commentSnippet}`);
    }
    if (comment.html_url) {
      lines.push(`> *URL:* ${comment.html_url}`);
    }
    return lines.join("\n");
  }

  // 8. PULL REQUEST REVIEW
  if (event === "pull_request_review") {
    const action = (body.action || "").toUpperCase();
    const pr = body.pull_request || {};
    const review = body.review || {};
    const state = (review.state || "").toUpperCase();

    let lines = [];
    lines.push(`*GITHUB: PR REVIEW ${action} (${state})*`);
    lines.push(`> *Repository:* ${repoName}`);
    lines.push(`> *PR #${pr.number}:* ${pr.title || ""}`);
    lines.push(`> *Reviewer:* ${sender}`);
    if (review.html_url || pr.html_url) {
      lines.push(`> *URL:* ${review.html_url || pr.html_url}`);
    }
    return lines.join("\n");
  }

  // 9. CREATE EVENT (Branch / Tag via API or UI)
  if (event === "create") {
    const refType = (body.ref_type || "").toUpperCase();
    const refName = body.ref || "";

    let lines = [];
    lines.push(`*GITHUB: CREATED ${refType}*`);
    lines.push(`> *Repository:* ${repoName}`);
    lines.push(`> *${body.ref_type || "Ref"}:* ${refName}`);
    lines.push(`> *User:* ${sender}`);
    return lines.join("\n");
  }

  // 10. DELETE EVENT (Branch / Tag via API or UI)
  if (event === "delete") {
    const refType = (body.ref_type || "").toUpperCase();
    const refName = body.ref || "";

    let lines = [];
    lines.push(`*GITHUB: DELETED ${refType}*`);
    lines.push(`> *Repository:* ${repoName}`);
    lines.push(`> *${body.ref_type || "Ref"}:* ${refName}`);
    lines.push(`> *User:* ${sender}`);
    return lines.join("\n");
  }

  // 11. STAR / WATCH EVENT
  if (event === "watch") {
    const action = (body.action || "").toUpperCase();
    return (
      `*GITHUB: STARRED (${action})*\n` +
      `> *Repository:* ${repoFullName}\n` +
      `> *User:* ${sender}`
    );
  }

  // 12. FORK EVENT
  if (event === "fork") {
    const forkee = body.forkee || {};
    return (
      `*GITHUB: FORKED*\n` +
      `> *Repository:* ${repoFullName}\n` +
      `> *Fork:* ${forkee.full_name || "Fork"}\n` +
      `> *User:* ${sender}`
    );
  }

  // 13. WORKFLOW RUN (CI/CD)
  if (event === "workflow_run") {
    const run = body.workflow_run || {};
    const conclusion = run.conclusion ? run.conclusion.toUpperCase() : (run.status || "").toUpperCase();

    let lines = [];
    lines.push(`*GITHUB: WORKFLOW ${conclusion}*`);
    lines.push(`> *Repository:* ${repoName}`);
    lines.push(`> *Workflow:* ${run.name || "Action"}`);
    lines.push(`> *Branch:* ${run.head_branch || "-"}`);
    lines.push(`> *Triggered by:* ${sender}`);
    if (run.html_url) {
      lines.push(`> *URL:* ${run.html_url}`);
    }
    return lines.join("\n");
  }

  // 14. GENERIC FALLBACK (Menangani segala event tak terduga lainnya)
  let lines = [];
  lines.push(`*GITHUB: ${event.toUpperCase()}*`);
  lines.push(`> *Repository:* ${repoFullName}`);
  lines.push(`> *User:* ${sender}`);
  if (body.action) {
    lines.push(`> *Action:* ${body.action}`);
  }
  if (repoUrl) {
    lines.push(`> *URL:* ${repoUrl}`);
  }
  return lines.join("\n");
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

  const formatted = formatGitHubMessage(event, req.body);
  const messageText = `${formatted}\n_Sangsakala Wabot_`;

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