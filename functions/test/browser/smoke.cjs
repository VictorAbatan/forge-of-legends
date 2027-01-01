"use strict";
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const root = path.resolve(__dirname, "../../..");
const chrome = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const sdk = ["app", "auth", "firestore", "storage", "functions"];
const imports = Object.fromEntries(sdk.map(name => [
  "https://www.gstatic.com/firebasejs/10.12.2/firebase-" + name + ".js",
  "/functions/test/browser/firebase-stub.js",
]));
const probe = `
<script>
window.__smokeErrors = [];
window.addEventListener("error", e => { if (e.message) window.__smokeErrors.push(e.message); });
window.addEventListener("unhandledrejection", e => window.__smokeErrors.push(String(e.reason)));
</script>
<script type="importmap">${JSON.stringify({ imports })}</script>`;
const result = `<script>
setTimeout(async () => {
  const checks = {
    profile: typeof window._charData?.name === "string",
    inventory: typeof window._refreshInvDisplay === "function",
    equipment: typeof window.openEquipModal === "function",
    market: typeof window._loadPlayerListings === "function",
    quests: typeof window._loadQuestSubmissions === "function",
    consumables: typeof window.useItem === "function",
    partyUi: typeof window.renderPartyUI === "function",
    raidStart: typeof window.startBossRaid === "function",
    raidTurn: typeof window.doRaidTurn === "function",
    raidSkills: typeof window.openRaidSkillMenu === "function",
    raidReset: typeof window.resetBossRaid === "function",
    raidForceEnd: typeof window.forceEndRaid === "function"
  };
  try {
    window.renderInventory([{ name: "Iron", qty: 3 }]);
    checks.inventoryRender = document.getElementById("inventory-grid")?.textContent.includes("Iron") === true;
    window.openEquipModal("weapon");
    checks.equipmentDialog = document.getElementById("equip-modal")?.style.display === "block";
    window.closeEquipModal();
    await window._loadPlayerListings();
    checks.marketLoad = Array.isArray(window._allMarketListings);
    const duelCard = document.createElement("div");
    document.body.appendChild(duelCard);
    window.renderDuelCard({
      status: "active", round: 2, challengerId: "player", targetId: "npc_test",
      challengerName: "Player", targetName: "Guide", currentTurnUid: "npc_test",
      challengerHp: 80, challengerMaxHp: 100, targetHp: 60, targetMaxHp: 100,
      challengerMana: 20, challengerMaxMana: 50, targetMana: 30, targetMaxMana: 50
    }, "local-duel", duelCard, true);
    checks.duelSnapshot = duelCard.textContent.includes("Guide") && duelCard.textContent.includes("Round 2");
    checks.duelSnapshotReadOnly = !duelCard.querySelector(".duel-action-panel");
    duelCard.remove();

  } catch (e) { window.__smokeErrors.push(String(e)); }
  const out = document.createElement("pre");
  out.id = "local-smoke-result";
  const navigation = performance.getEntriesByType("navigation")[0];
  const metrics = {
    domContentLoadedMs: navigation ? Math.round(navigation.domContentLoadedEventEnd) : null,
    localResourceCount: performance.getEntriesByType("resource").filter(r => r.name.startsWith(location.origin)).length
  };
  out.textContent = JSON.stringify({ checks, metrics, errors: window.__smokeErrors });
  document.body.appendChild(out);
}, 1500);
</script>`;
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json" };
const server = http.createServer((req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  const file = path.resolve(root, "." + pathname);
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404).end(); return;
  }
  let data = fs.readFileSync(file);
  if (pathname === "/html/dashboard.html") {
    data = data.toString().replace("<head>", "<head>" + probe).replace("</body>", result + "</body>");
    res.setHeader("Content-Security-Policy", "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; connect-src 'self'");
  }
  res.writeHead(200, { "Content-Type": types[path.extname(file)] || "application/octet-stream" }).end(data);
});
server.listen(0, "127.0.0.1", async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "fol-browser-"));
  try {
    const { stdout } = await promisify(execFile)(chrome, [
      "--headless", "--disable-gpu", "--no-first-run", "--disable-background-networking",
      "--user-data-dir=" + profile, "--virtual-time-budget=5000", "--dump-dom",
      "http://127.0.0.1:" + server.address().port + "/html/dashboard.html",
    ], { timeout: 30000, maxBuffer: 16 * 1024 * 1024, windowsHide: true });
    const match = stdout.match(/<pre id="local-smoke-result">([^<]+)<\/pre>/);
    if (!match) throw new Error("Browser did not produce a smoke-test result.");
    const report = JSON.parse(match[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">"));
    console.log(JSON.stringify(report, null, 2));
    if (Object.values(report.checks).some(v => !v) || report.errors.length) process.exitCode = 1;
  } catch (err) {
    console.error(err.message); process.exitCode = 1;
  } finally {
    server.close();
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
  }
});
