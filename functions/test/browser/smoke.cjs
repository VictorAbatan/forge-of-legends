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
  const initialPanel = document.querySelector(".panel.active");
  const initialLayout = {
    headerBottom: document.querySelector(".mobile-header")?.getBoundingClientRect().bottom,
    panelTop: initialPanel?.getBoundingClientRect().top,
    contentTop: document.querySelector(".main-content")?.getBoundingClientRect().top,
    sidebarPosition: getComputedStyle(document.querySelector(".sidebar")).position
  };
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
    raidForceEnd: typeof window.forceEndRaid === "function",
    mobilePanelTopSpacing: innerWidth > 768 || Math.abs(initialLayout.panelTop - initialLayout.headerBottom) < 2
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
    window.switchPanel("character");
    checks.characterPanelSwitch = document.getElementById("panel-character")?.classList.contains("active") === true;
    Object.assign(window._charData, { travelingUntil: new Date(Date.now() + 60000), travelStartedAt: new Date(), travelDurationSeconds: 60, travelDest: "Solmere" });
    window.updatePubCharData(window._charData);
    window.switchPanel("pub");
    checks.pubTravelMonitorImmediate = document.getElementById("pub-travel-monitor")?.textContent.includes("Horseback journey") === true
      && document.getElementById("pub-travel-countdown")?.textContent !== "0s";
    Object.assign(window._charData, { travelingUntil: null, travelStartedAt: null, travelDurationSeconds: null, travelDest: null });
    window.updatePubCharData(window._charData);
    checks.pubTravelMonitorClears = !document.getElementById("pub-travel-monitor");
    checks.pubDestinationMapping = window.PUB_LOCATIONS?.northern?.travelId === "The Frosty Flagon — Frostspire"
      && window.PUB_LOCATIONS?.western?.travelId === "The Sunken Cask — Solmere"
      && typeof window._pubOpenTravelModal === "function";
    const originalOpenTravelModal = window.openTravelModal;
    let staleRouteModalOpened = false;
    window.openTravelModal = () => { staleRouteModalOpened = true; };
    window._charData = { ...window._charData, kingdom: "Frostspire", location: "Frostspire" };
    window.updatePubCharData(window._charData);
    await window._pubOpenTravelModal("The Frosty Flagon — Frostspire", "Northern Continent", 10, 10);
    checks.pubTravelRefreshesStaleLocation = !staleRouteModalOpened && window._charData?.kingdom === "Solmere";
    window.openTravelModal = originalOpenTravelModal;
    window.switchPanel("worlddev");
    const originalPanelHook = window._onPanelSwitch;
    window._onPanelSwitch = () => {};
    window._charData = { ...window._charData, kingdom: "Frostspire", location: "The Frosty Flagon — Frostspire" };
    window.updatePubCharData(window._charData);
    checks.pubArrivalOpensLobbyLive = document.getElementById("panel-pub")?.classList.contains("active") === true
      && document.getElementById("panel-pub")?.textContent.includes("Barkeep Rowan") === true;
    window.switchPanel("worlddev");
    window._charData = { ...window._charData, kingdom: "Frostspire", location: "The Sunken Cask — Solmere", continent: "Western Continent" };
    window.updatePubCharData(window._charData);
    checks.westernPubArrivalOpensLobbyLive = document.getElementById("panel-pub")?.classList.contains("active") === true
      && document.getElementById("panel-pub")?.textContent.includes("The Sunken Cask") === true
      && document.getElementById("panel-pub")?.textContent.includes("Barkeep Rowan") === true;
    window._onPanelSwitch = originalPanelHook;
    window.switchPanel("worlddev");
    checks.worlddevPanelSwitch = document.getElementById("panel-worlddev")?.classList.contains("active") === true;
    const originalArrivalPanelHook = window._onPanelSwitch;
    window._onPanelSwitch = () => {};
    window._charData = { ...window._charData, kingdom: "The Frosty Flagon — Frostspire", location: "The Frosty Flagon — Frostspire", continent: "Northern Continent" };
    window._pubOnArrival("The Frosty Flagon — Frostspire", "smoke-welcome-north");
    checks.northernWelcomeGreeting = document.getElementById("pub-welcome-overlay")?.textContent.includes("Welcome to The Frosty Flagon") === true
      && document.querySelector("#pub-welcome-overlay img")?.src.includes("welcoming%20runa%20animation.gif") === true
      && document.getElementById("panel-pub")?.classList.contains("active") === true
      && document.querySelector("#pub-hostess-stage .pub-hostess-portrait img")?.src.includes("master%20runa.png") === true;
    const northPortraitButton = document.querySelector("#pub-hostess-stage .pub-hostess-portrait");
    northPortraitButton?.click();
    checks.northernPortraitExpands = document.getElementById("pub-hostess-stage")?.classList.contains("is-expanded") === true;
    northPortraitButton?.click();
    checks.northernPortraitShrinks = !document.getElementById("pub-hostess-stage")?.classList.contains("is-expanded");
    window._closePubWelcome("frostveil:smoke-welcome-north");
    window.renderPubPanel();
    checks.northernGreetingDoesNotRepeatOnRender = !document.getElementById("pub-welcome-overlay");
    window._charData = { ...window._charData, kingdom: "The Sunken Cask — Solmere", location: "The Sunken Cask — Solmere", continent: "Western Continent" };
    window._pubOnArrival("The Sunken Cask — Solmere", "smoke-welcome-west");
    checks.westernWelcomeGreeting = document.getElementById("pub-welcome-overlay")?.textContent.includes("Welcome to The Sunken Cask") === true
      && document.querySelector("#pub-welcome-overlay img")?.src.includes("welcoming%20seraphine%20animation.gif") === true
      && document.getElementById("panel-pub")?.classList.contains("active") === true
      && document.querySelector("#pub-hostess-stage .pub-hostess-portrait img")?.src.includes("master%20seraphine.png") === true;
    window._closePubWelcome("verdantis:smoke-welcome-west");
    window.renderPubPanel();
    window._onPanelSwitch = originalArrivalPanelHook;
    window.setBattleMode("boss");
    checks.raidGuideContext = document.querySelector('.battle-guide-copy[data-guide-mode="boss"]')?.hidden === false
      && document.querySelector('.battle-guide-copy[data-guide-mode="farming"]')?.hidden === true;
    window.setBattleMode("farming");
    checks.farmingGuideContext = document.querySelector('.battle-guide-copy[data-guide-mode="farming"]')?.hidden === false;
    checks.sidebarIconSet = document.querySelectorAll('.sidebar-nav .nav-icon svg').length >= 15;
    checks.dashboardWelcomePersonalized = document.getElementById("panel-welcome")?.textContent.includes(window._charData?.name || "") === true
      && document.getElementById("panel-welcome")?.textContent.includes("realm awaits") === true;
    window.openProfilePicturePanel();
    checks.profilePicturePanel = document.getElementById("profile-picture-modal")?.style.display === "flex"
      && !!document.querySelector("#profile-picture-large img, #profile-picture-large span");
    window.editProfilePicture();
    checks.profilePictureEditOpensExistingEditor = document.getElementById("avatar-modal")?.style.display === "flex";
    window.closeAvatarModal();
    window._onPanelSwitch = originalPanelHook;

  } catch (e) { window.__smokeErrors.push(String(e)); }
  const out = document.createElement("pre");
  out.id = "local-smoke-result";
  const navigation = performance.getEntriesByType("navigation")[0];
  const metrics = {
    domContentLoadedMs: navigation ? Math.round(navigation.domContentLoadedEventEnd) : null,
    localResourceCount: performance.getEntriesByType("resource").filter(r => r.name.startsWith(location.origin)).length,
    viewport: [innerWidth, innerHeight],
    mainWidth: document.querySelector(".main-content")?.getBoundingClientRect().width,
    statGridWidth: document.querySelector("#panel-home .stat-grid")?.getBoundingClientRect().width,
    firstStatWidth: document.querySelector("#panel-home .stat-card")?.getBoundingClientRect().width,
    horizontalOverflow: document.documentElement.scrollWidth > innerWidth,
    characterGuideAbsent: !document.querySelector(".maerwen-guide, .hero-maerwen, .auth-maerwen, .create-maerwen")
  };
  out.textContent = JSON.stringify({ checks, initialLayout, metrics, errors: window.__smokeErrors });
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
      "--user-data-dir=" + profile, "--window-size=504,844", "--virtual-time-budget=5000", "--dump-dom",
      "http://127.0.0.1:" + server.address().port + "/html/dashboard.html",
    ], { timeout: 30000, maxBuffer: 16 * 1024 * 1024, windowsHide: true });
    const match = stdout.match(/<pre id="local-smoke-result">([^<]+)<\/pre>/);
    if (!match) throw new Error("Browser did not produce a smoke-test result.");
    const report = JSON.parse(match[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">"));
    console.log(JSON.stringify(report, null, 2));
    if (Object.values(report.checks).some(v => !v) || report.errors.length) process.exitCode = 1;
    if (process.argv.includes("--visual-checkpoint")) {
      const checkpointDir = path.join(root, "artifacts", "phase-1");
      fs.mkdirSync(checkpointDir, { recursive: true });
      const url = "http://127.0.0.1:" + server.address().port + "/html/dashboard.html";
      const captures = [];
      for (const [name, width, height] of [["dashboard-desktop.png", 1440, 1000], ["dashboard-mobile.png", 504, 844]]) {
        const target = path.join(checkpointDir, name);
        await promisify(execFile)(chrome, [
          "--headless", "--disable-gpu", "--no-first-run", "--disable-background-networking",
          "--hide-scrollbars", "--force-device-scale-factor=1", "--window-size=" + width + "," + height,
          "--virtual-time-budget=5000", "--screenshot=" + target, "--user-data-dir=" + path.join(profile, name), url,
        ], { timeout: 30000, maxBuffer: 4 * 1024 * 1024, windowsHide: true });
        captures.push({ name, width, height, bytes: fs.statSync(target).size });
      }
      console.log(JSON.stringify({ visualCheckpoints: captures }, null, 2));
    }
  } catch (err) {
    console.error(err.message, err.stderr ? err.stderr.toString() : ""); process.exitCode = 1;
  } finally {
    server.close();
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
  }
});
