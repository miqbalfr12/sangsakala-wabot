const crypto = require("crypto");

/**
 * Format message helper: Memastikan format WhatsApp bersih dan sesuai template
 */
function cleanText(str) {
  if (!str) return "";
  return str.toString().replace(/\r?\n/g, " ").trim();
}

function formatGitHubMessage(event, body) {
  const repoName = body.repository?.full_name || body.repository?.name || "Repository";
  const sender = body.sender?.login || body.pusher?.name || "GitHub User";
  const action = body.action ? cleanText(body.action) : "";

  // 1. PING EVENT
  if (event === "ping") {
    let lines = [];
    lines.push(`*_[${repoName}]_* \`Github Ping!\``);
    lines.push(`*Status:*`);
    lines.push(`> \`Webhook connected\``);
    if (body.zen) {
      lines.push(`> _"${cleanText(body.zen)}"_`);
    }
    return lines.join("\n");
  }

  // 2. PUSH EVENT
  if (event === "push") {
    const rawRef = body.ref || "";
    const cleanRef = rawRef.replace(/^refs\/(heads|tags)\//, "");
    const commits = body.commits || [];
    const count = commits.length;
    const countText = `${count} new commit${count !== 1 ? "s" : ""}`;

    let lines = [];
    lines.push(`*_[${repoName}:${cleanRef}]_* \`${countText}\``);
    lines.push(`*Pusher:*`);
    lines.push(`> ${sender}`);

    if (commits.length > 0) {
      lines.push(``);
      lines.push(`*Commits:*`);
      const maxCommits = 7;
      const displayCommits = commits.slice(0, maxCommits);
      displayCommits.forEach((c) => {
        const shortHash = c.id ? c.id.substring(0, 7) : "";
        const commitMsg = cleanText((c.message || "").split("\n")[0]);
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

  // 3. ISSUES & ISSUE COMMENTS
  if (event === "issues" || event === "issue_comment") {
    const issue = body.issue || {};
    const isComment = event === "issue_comment";
    const titleAction = isComment ? `Issue Comment ${action}` : `Issue ${action}`;
    const commentBody = body.comment?.body ? cleanText(body.comment.body) : "";

    let lines = [];
    lines.push(`*_[${repoName}]_* \`${titleAction}\``);
    lines.push(`*Issue:*`);
    lines.push(`> #${issue.number || "?"} - ${cleanText(issue.title || "")}`);
    lines.push(`*User:*`);
    lines.push(`> ${sender}`);
    if (commentBody) {
      lines.push(`*Comment:*`);
      lines.push(`> _${commentBody}_`);
    }
    return lines.join("\n");
  }

  // 4. PULL REQUESTS & PR REVIEWS & PR COMMENTS
  if (
    event === "pull_request" ||
    event === "pull_request_review" ||
    event === "pull_request_review_comment" ||
    event === "pull_request_review_thread"
  ) {
    const pr = body.pull_request || {};
    let subType = "Pull Request";
    if (event === "pull_request_review") subType = "PR Review";
    if (event === "pull_request_review_comment") subType = "PR Review Comment";
    if (event === "pull_request_review_thread") subType = "PR Review Thread";

    const titleAction = action ? `${subType} ${action}` : subType;
    const headRef = pr.head?.ref || "?";
    const baseRef = pr.base?.ref || "?";

    let lines = [];
    lines.push(`*_[${repoName}]_* \`${titleAction}\``);
    lines.push(`*PR:*`);
    lines.push(`> #${pr.number || body.number || "?"} - ${cleanText(pr.title || "")}`);
    lines.push(`*User:*`);
    lines.push(`> ${sender}`);
    lines.push(`*Branch:*`);
    lines.push(`> ${headRef} -> ${baseRef}`);
    if (body.comment?.body) {
      lines.push(`*Comment:*`);
      lines.push(`> _${cleanText(body.comment.body)}_`);
    }
    return lines.join("\n");
  }

  // 5. BRANCH OR TAG CREATION / DELETION (create & delete events)
  if (event === "create" || event === "delete") {
    const actionLabel = event === "create" ? "created" : "deleted";
    const refType = body.ref_type || "branch/tag";
    const refName = body.ref || "";

    let lines = [];
    lines.push(`*_[${repoName}]_* \`Branch/Tag ${actionLabel}\``);
    lines.push(`*Type:*`);
    lines.push(`> \`${refType}\``);
    lines.push(`*Name:*`);
    lines.push(`> \`${refName}\``);
    lines.push(`*User:*`);
    lines.push(`> ${sender}`);
    return lines.join("\n");
  }

  // 6. RELEASES
  if (event === "release") {
    const release = body.release || {};
    const titleAction = action ? `Release ${action}` : "Release";

    let lines = [];
    lines.push(`*_[${repoName}]_* \`${titleAction}\``);
    lines.push(`*Tag:*`);
    lines.push(`> \`${release.tag_name || ""}\``);
    lines.push(`*Name:*`);
    lines.push(`> ${cleanText(release.name || release.tag_name || "")}`);
    lines.push(`*User:*`);
    lines.push(`> ${sender}`);
    return lines.join("\n");
  }

  // 7. STARS & WATCHES
  if (event === "watch" || event === "star") {
    const starCount = body.repository?.stargazers_count ?? 0;
    const titleAction = action === "deleted" ? "Repository Unstarred" : "Repository Starred";

    let lines = [];
    lines.push(`*_[${repoName}]_* \`${titleAction}\``);
    lines.push(`*User:*`);
    lines.push(`> ${sender}`);
    lines.push(`*Total Stars:*`);
    lines.push(`> \`${starCount}\``);
    return lines.join("\n");
  }

  // 8. FORKS
  if (event === "fork") {
    const forkee = body.forkee || {};
    let lines = [];
    lines.push(`*_[${repoName}]_* \`Repository Forked\``);
    lines.push(`*Forked by:*`);
    lines.push(`> ${sender}`);
    lines.push(`*New Repo:*`);
    lines.push(`> ${forkee.full_name || "Fork"}`);
    return lines.join("\n");
  }

  // 9. WORKFLOW RUN & WORKFLOW JOB
  if (event === "workflow_run" || event === "workflow_job") {
    const wf = body.workflow_run || body.workflow_job || {};
    const titleAction = action ? `Workflow ${action}` : "Workflow";
    const status = wf.status || "completed";
    const conclusion = wf.conclusion ? ` (${wf.conclusion})` : "";

    let lines = [];
    lines.push(`*_[${repoName}]_* \`${titleAction}\``);
    lines.push(`*Name:*`);
    lines.push(`> ${cleanText(wf.name || "Action")}`);
    lines.push(`*Status:*`);
    lines.push(`> \`${status}${conclusion}\``);
    lines.push(`*Triggered by:*`);
    lines.push(`> ${sender}`);
    return lines.join("\n");
  }

  // 10. SECURITY & ALERTS (Dependabot, Code Scanning, Secret Scanning)
  if (
    event === "dependabot_alert" ||
    event === "code_scanning_alert" ||
    event === "secret_scanning_alert" ||
    event === "secret_scanning_alert_location" ||
    event === "secret_scanning_scan" ||
    event === "repository_vulnerability_alert"
  ) {
    const alert = body.alert || {};
    const titleAction = action ? `Security Alert ${action}` : "Security Alert";
    const toolName = alert.tool?.name || (event.includes("secret") ? "Secret Scanning" : "Dependabot");
    const severity = alert.rule?.security_severity_level || alert.security_advisory?.severity || "High";
    const desc = alert.rule?.description || alert.security_advisory?.summary || alert.secret_type || "Security notice";

    let lines = [];
    lines.push(`*_[${repoName}]_* \`${titleAction}\``);
    lines.push(`*Type:*`);
    lines.push(`> \`${toolName}\``);
    lines.push(`*Severity:*`);
    lines.push(`> \`${severity}\``);
    lines.push(`*Description:*`);
    lines.push(`> ${cleanText(desc)}`);
    return lines.join("\n");
  }

  // 11. COMMIT COMMENTS
  if (event === "commit_comment") {
    const comment = body.comment || {};
    const shortCommit = comment.commit_id ? comment.commit_id.substring(0, 7) : "";
    const titleAction = action ? `Commit Comment ${action}` : "Commit Comment";

    let lines = [];
    lines.push(`*_[${repoName}]_* \`${titleAction}\``);
    if (shortCommit) {
      lines.push(`*Commit:*`);
      lines.push(`> \`${shortCommit}\``);
    }
    lines.push(`*User:*`);
    lines.push(`> ${sender}`);
    if (comment.body) {
      lines.push(`*Comment:*`);
      lines.push(`> _${cleanText(comment.body)}_`);
    }
    return lines.join("\n");
  }

  // 12. DISCUSSIONS & DISCUSSION COMMENTS
  if (event === "discussion" || event === "discussion_comment") {
    const disc = body.discussion || {};
    const titleAction = event === "discussion_comment" ? `Discussion Comment ${action}` : `Discussion ${action}`;

    let lines = [];
    lines.push(`*_[${repoName}]_* \`${titleAction}\``);
    lines.push(`*Discussion:*`);
    lines.push(`> #${disc.number || "?"} - ${cleanText(disc.title || "")}`);
    lines.push(`*User:*`);
    lines.push(`> ${sender}`);
    if (body.comment?.body) {
      lines.push(`*Comment:*`);
      lines.push(`> _${cleanText(body.comment.body)}_`);
    }
    return lines.join("\n");
  }

  // 13. CHECK RUN & CHECK SUITE
  if (event === "check_run" || event === "check_suite") {
    const check = body.check_run || body.check_suite || {};
    const titleAction = action ? `Check ${action}` : "Check";
    const status = check.status || "completed";
    const conclusion = check.conclusion ? ` (${check.conclusion})` : "";

    let lines = [];
    lines.push(`*_[${repoName}]_* \`${titleAction}\``);
    lines.push(`*Name:*`);
    lines.push(`> ${cleanText(check.name || check.app?.name || "Check Suite")}`);
    lines.push(`*Status:*`);
    lines.push(`> \`${status}${conclusion}\``);
    lines.push(`*User:*`);
    lines.push(`> ${sender}`);
    return lines.join("\n");
  }

  // 14. EVENT LAINNYA / DEFAULT (Wiki, Milestones, Labels, Deployments, Repositories, dll.)
  const eventFormatted = event
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");

  let lines = [];
  lines.push(`*_[${repoName}]_* \`Event: ${eventFormatted}\``);
  lines.push(`*Action:*`);
  lines.push(`> \`${action || "triggered"}\``);
  lines.push(`*Triggered by:*`);
  lines.push(`> ${sender}`);
  return lines.join("\n");
}

/**
 * Verifikasi signature GitHub menggunakan HMAC SHA-256
 */
function verifyGitHubSignature(req, secret) {
  if (!secret) return true;
  const signature = req.headers["x-hub-signature-256"];
  if (!signature) return false;

  try {
    const hmac = crypto.createHmac("sha256", secret);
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

/**
 * Handler utama Webhook GitHub
 */
function createGitHubWebhookHandler(client, options = {}) {
  const defaultTarget = options.defaultTarget || process.env.GITHUB_NOTIF_TARGET || "120363432450781594@g.us";
  const webhookSecret = options.webhookSecret || process.env.GITHUB_WEBHOOK_SECRET || "";

  return async (req, res) => {
    const event = req.headers["x-github-event"] || "push";
    const customTo = req.params?.to ? decodeURIComponent(req.params.to).trim() : null;
    const targetRecipient = customTo || defaultTarget;

    // 1. Verifikasi Secret (jika dikonfigurasi)
    if (!verifyGitHubSignature(req, webhookSecret)) {
      console.warn(`[GitHub Webhook] Invalid signature from IP: ${req.ip}`);
      return res.status(401).json({ success: false, error: "Invalid HMAC signature" });
    }

    // 2. Cek Payload kosong
    if (!req.body || Object.keys(req.body).length === 0) {
      return res.status(400).json({ success: false, error: "Empty webhook payload" });
    }

    // 3. Susun teks pesan dengan 3 bagian wajib:
    // [1] Judul Utama & [2] Detail Data
    const formattedContent = formatGitHubMessage(event, req.body);
    // [3] Footer Wajib
    const messageText = `${formattedContent}\n\n_Sangsakala Wabot_`;

    // 4. Normalisasi Recipient ID WhatsApp
    let targetChatId = targetRecipient;
    if (!targetChatId.endsWith("@g.us") && !targetChatId.endsWith("@c.us")) {
      let clean = targetChatId.replace(/\D/g, "");
      if (clean.startsWith("0")) clean = "62" + clean.slice(1);
      targetChatId = clean + "@c.us";
    }

    // 5. Kembalikan response 200 langsung ke GitHub agar tidak timeout
    res.status(200).json({ success: true, event, target: targetChatId });

    // 6. Kirim WhatsApp secara asinkron
    try {
      await client.sendMessage(targetChatId, messageText);
      console.log(`[GitHub Webhook] Event '${event}' terkirim ke ${targetChatId}`);
    } catch (sendErr) {
      console.error(`[GitHub Webhook] Gagal mengirim pesan ke ${targetChatId}:`, sendErr.message);
    }
  };
}

module.exports = {
  formatGitHubMessage,
  verifyGitHubSignature,
  createGitHubWebhookHandler,
};
