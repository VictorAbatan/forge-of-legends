"use strict";
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");

const root = path.resolve(__dirname, "../../..");
const chrome = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const imports = Object.fromEntries(["app", "auth", "firestore", "storage", "functions"].map(name => [
  `https://www.gstatic.com/firebasejs/10.12.2/firebase-${name}.js`,
  "/functions/test/browser/firebase-stub.js",
]));
const html = `<!doctype html><html><head><script>window.__FOL_DEITY_TEST = true;</script>
<script type="importmap">${JSON.stringify({ imports })}</script></head><body>
<div id="loading"></div><div id="deity-sigil-icon"></div><div id="deity-faith-notif-list"></div>
<input id="worshipper-search"/><select id="vision-target"></select><select id="faith-target"></select><select id="bestow-panel-target"></select>
<div id="worshipper-list"></div><div id="worshipper-activity-log"></div>
<div id="faction-members-list"></div><div id="faction-activity-log"></div>
<script type="module">
const report = { checks: {}, errors: [] };
const waitFor = async predicate => {
  for (let i = 0; i < 250; i++) {
    if (predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  throw new Error("Timed out waiting for pagination state.");
};
try {
  const { initDeityDashboard } = await import("/js/deity-dashboard.js");
  await initDeityDashboard();
  await waitFor(() => document.querySelector("#worshipper-list .member-list-pagination")?.textContent.includes("Loaded 25 of 53"));
  report.checks.worshippersFirstPage = document.querySelectorAll("#worshipper-list .worshipper-card").length === 25;
  report.checks.worshipperRecipientPager = [...document.querySelector("#vision-target").options].some(option => option.value === "__load_more_worshippers__");
  document.querySelector("#worshipper-list .member-list-pagination button").click();
  await waitFor(() => document.querySelector("#worshipper-list .member-list-pagination")?.textContent.includes("Loaded 50 of 53"));
  report.checks.worshippersSecondPage = document.querySelectorAll("#worshipper-list .worshipper-card").length === 50;
  const recipientSelect = document.querySelector("#vision-target");
  recipientSelect.value = "__load_more_worshippers__";
  recipientSelect.dispatchEvent(new Event("change", { bubbles: true }));
  await waitFor(() => document.querySelector("#worshipper-list .member-list-pagination")?.textContent.includes("Loaded 53 of 53"));
  report.checks.recipientPagerExhausts = ![...recipientSelect.options].some(option => option.value === "__load_more_worshippers__");
  window._onDeityPanelSwitch("worshippers");
  await waitFor(() => document.querySelector("#worshipper-activity-log")?.textContent.includes("Showing activity from 20 of 53"));
  document.querySelector("#worshipper-activity-log button").click();
  await waitFor(() => document.querySelector("#worshipper-activity-log")?.textContent.includes("Showing activity from 40 of 53"));
  report.checks.worshipperActivityPages = document.querySelectorAll("#worshipper-activity-log .activity-log-entry").length === 40;

  window._lastLoadedFactionLeaders = [{ deityUid: "test-player", faction: "Dawn" }];
  window._onDeityPanelSwitch("factions");
  await waitFor(() => document.querySelector("#faction-members-list")?.textContent.includes("Loaded 25 of 53"));
  await waitFor(() => document.querySelector("#faction-activity-log")?.textContent.includes("Activity from 20 of 53"));
  report.checks.factionFirstPage = document.querySelectorAll("#faction-members-list .worshipper-card").length === 25;
  document.querySelector("#faction-members-list .member-list-pagination button").click();
  await waitFor(() => document.querySelector("#faction-members-list")?.textContent.includes("Loaded 50 of 53"));
  document.querySelector("#faction-activity-log button").click();
  await waitFor(() => document.querySelector("#faction-activity-log")?.textContent.includes("Activity from 40 of 53"));
  document.querySelector("#faction-activity-log button").click();
  await waitFor(() => document.querySelector("#faction-members-list")?.textContent.includes("Loaded 53 of 53"));
  await waitFor(() => document.querySelector("#faction-activity-log")?.textContent.includes("Activity from 53 of 53"));
  report.checks.factionActivityKeepsMemberListInSync = document.querySelectorAll("#faction-members-list .worshipper-card").length === 53;
} catch (error) {
  report.errors.push(String(error?.stack || error));
}
const output = document.createElement("pre");
output.id = "deity-pagination-result";
output.textContent = JSON.stringify(report);
document.body.appendChild(output);
</script></body></html>`;

const types = { ".js": "text/javascript", ".cjs": "text/javascript", ".css": "text/css", ".html": "text/html" };
const server = http.createServer((req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  if (pathname === "/__deity_pagination_test__.html") {
    res.writeHead(200, { "Content-Type": "text/html" }).end(html);
    return;
  }
  const file = path.resolve(root, "." + pathname);
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { "Content-Type": types[path.extname(file)] || "application/octet-stream" })
    .end(fs.readFileSync(file));
});

server.listen(0, "127.0.0.1", async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "fol-deity-pagination-"));
  try {
    const { stdout } = await promisify(execFile)(chrome, [
      "--headless", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--no-first-run", "--disable-background-networking",
      "--user-data-dir=" + profile, "--virtual-time-budget=15000", "--dump-dom",
      `http://127.0.0.1:${server.address().port}/__deity_pagination_test__.html`,
    ], { timeout: 30000, maxBuffer: 16 * 1024 * 1024, windowsHide: true });
    const match = stdout.match(/<pre id="deity-pagination-result">([^<]+)<\/pre>/);
    if (!match) throw new Error("Browser did not produce a deity pagination result.");
    const report = JSON.parse(match[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">"));
    console.log(JSON.stringify(report, null, 2));
    assert.deepEqual(report.errors, []);
    assert.ok(Object.values(report.checks).every(Boolean), "All deity pagination checks must pass.");
  } finally {
    server.close();
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
  }
});
