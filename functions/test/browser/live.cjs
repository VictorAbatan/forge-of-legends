"use strict";
// Run inside firebase emulators:exec with the demo project only.
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn, execFileSync } = require("node:child_process");
const { initializeApp, deleteApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const runtime = path.join(__dirname, "runtime");
const esbuild = require(path.join(runtime, "node_modules", "esbuild"));
const project = "demo-fol-local";
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function main() {
  assert.equal(process.env.GCLOUD_PROJECT, project);
  assert.match(process.env.FIRESTORE_EMULATOR_HOST || "", /^(127\.0\.0\.1|localhost):8080$/);
  assert.match(process.env.FIREBASE_AUTH_EMULATOR_HOST || "", /^(127\.0\.0\.1|localhost):9099$/);
  const app = initializeApp({ projectId: project }, "live-browser-test");
  const db = getFirestore(app);
  const users = {};
  const children = [];
  const profiles = [];
  let server;
  const ready = new Set(), failures = [], queues = { A: [], B: [] }, pending = new Map();
  let sequence = 0;
  try {
    for (const role of ["A", "B"]) {
      const response = await fetch("http://" + process.env.FIREBASE_AUTH_EMULATOR_HOST +
        "/identitytoolkit.googleapis.com/v1/accounts:signUp?key=local-test", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: role + "@example.test", password: "local-test-password", returnSecureToken: true }),
      });
      const user = await response.json();
      assert.ok(response.ok && user.localId, JSON.stringify(user));
      users[role] = { uid: user.localId, name: "Player " + role };
      await db.collection("characters").doc(user.localId).set({
        ...users[role], rank: "Follower", level: 5, charClass: role === "A" ? "Warrior" : "Guardian",
        stats: { str: 30, int: 15, def: 20, dex: 15 }, hp: 500, hpMax: 500, mana: 100, manaMax: 100,
        gold: 1000, inventory: [{ name: "Iron", type: "material", qty: 5 }],
        stances: [{ name: "Test stance", skills: role === "A" ? ["Cleave", "Battle Cry"] : ["Fortify", "Iron Guard"] }],
      });
    }
    const bundle = await esbuild.build({
      entryPoints: [path.join(__dirname, "live-client.js")], bundle: true, write: false,
      platform: "browser", format: "iife", logLevel: "silent",
      plugins: [{ name: "local-firebase", setup(build) {
        build.onResolve({ filter: /firebase\/firebase\.js$/ }, () => ({ path: path.join(__dirname, "live-firebase.js") }));
        build.onResolve({ filter: /^https:\/\/www\.gstatic\.com\/firebasejs\// }, args => {
          const name = args.path.match(/firebase-(\w+)\.js$/)?.[1];
          return build.resolve("firebase/" + name, { resolveDir: runtime, kind: args.kind, pluginData: { resolved: true } });
        });
        build.onResolve({ filter: /^firebase\// }, args => {
          if (args.pluginData?.resolved) return;
          return build.resolve(args.path, { resolveDir: runtime, kind: args.kind, pluginData: { resolved: true } });
        });
      } }],
    });
    const js = bundle.outputFiles[0].contents;
    const readBody = async req => { let body = ""; for await (const chunk of req) body += chunk; return body; };
    server = http.createServer(async (req, res) => {
      const url = new URL(req.url, "http://127.0.0.1");
      const role = url.searchParams.get("role");
      const json = value => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(value)); };
      if (url.pathname === "/") {
        res.setHeader("Content-Type", "text/html");
        return res.end('<!doctype html><html><body><div id="chat"></div><script src="/bundle.js"></script></body></html>');
      }
      if (url.pathname === "/bundle.js") { res.setHeader("Content-Type", "text/javascript"); return res.end(js); }
      if (url.pathname === "/identity") return json(users[role]);
      if (url.pathname === "/ready") { ready.add(role); return json(true); }
      if (url.pathname === "/failure") { failures.push(role + ": " + await readBody(req)); return json(true); }
      if (url.pathname === "/next") return json(queues[role]?.shift() || null);
      if (url.pathname === "/result") {
        const result = JSON.parse(await readBody(req));
        const waiter = pending.get(result.id);
        if (waiter) { pending.delete(result.id); clearTimeout(waiter.timer); waiter.resolve(result); }
        return json(true);
      }
      res.writeHead(404).end();
    });
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    const chrome = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
    for (const role of ["A", "B"]) {
      const profile = fs.mkdtempSync(path.join(os.tmpdir(), "fol-live-"));
      profiles.push(profile);
      const child = spawn(chrome, ["--headless", "--disable-gpu", "--no-first-run", "--disable-background-networking",
        "--user-data-dir=" + profile, "http://127.0.0.1:" + server.address().port + "/?role=" + role],
      { windowsHide: true, stdio: "ignore" });
      children.push(child);
    }
    const until = async (predicate, label, timeout = 30000) => {
      const end = Date.now() + timeout;
      while (Date.now() < end) {
        if (failures.length) throw Error(failures.join("\n"));
        const value = await predicate();
        if (value) return value;
        await sleep(150);
      }
      throw Error("Timed out: " + label);
    };
    const command = async (role, action, args = {}) => {
      const id = ++sequence;
      const result = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => { pending.delete(id); reject(Error("Command timed out: " + action)); }, 30000);
        pending.set(id, { resolve, timer });
        queues[role].push({ id, action, args });
      });
      assert.ok(!result.error, result.error);
      const errors = (result.notices || []).filter(n => n.type === "error");
      assert.deepEqual(errors, [], role + " " + action + " " + JSON.stringify(errors));
      return result.value;
    };
    await until(() => ready.size === 2, "both browsers ready");
    const findDuel = async () => until(async () => {
      const q = await db.collection("chatDuels").where("status", "==", "pending")
        .orderBy("createdAt", "desc").get();
      return q.docs.at(-1);
    }, "duel created");
    const checkCard = async (role, id) => until(async () => (await command(role, "inspect")).cards.includes(id), "live duel card " + role);
    for (const tab of ["general", "rp"]) {
      await command("A", "startDuel", { tab, location: tab === "general" ? "global" : "test-town" });
      const duel = await findDuel(), id = duel.id;
      assert.ok((await duel.ref.get()).data().messageId, "server-owned duel must retain its live chat card id");
      await checkCard("A", id); await checkCard("B", id);
      assert.equal(await command("A", "tamperDuel", { id }), true, "direct player writes to a server-owned duel must be rejected");
      await command("B", "acceptDuel", { id });
      let state = (await duel.ref.get()).data();
      const messagesPath = tab === "general" ? "general-chat/global/messages" : "chats/test-town/messages";
      const duelCards = await db.collection(messagesPath).where("duelId", "==", id).where("isDuelCard", "==", true).get();
      assert.equal(duelCards.size, 1, "accept should reuse the initial live card instead of posting a duplicate");
      assert.equal(state.currentTurnUid, users.A.uid, JSON.stringify(state));
      assert.equal(state.targetState?.stunned, undefined, JSON.stringify(state));
      await command("A", "turn", { id, action: "skill", skill: "Battle Cry" });
      state = (await duel.ref.get()).data();
      assert.equal(state.currentTurnUid, users.B.uid);
      assert.ok(state.challengerState.buff_str > 0);
      await command("B", "turn", { id, action: "skill", skill: "Fortify" });
      state = (await duel.ref.get()).data();
      assert.ok(state.targetState.buff_def > 0);
      await command("A", "turn", { id, action: "melee" });
      await command("B", "turn", { id, action: "defend" });
      await command("A", "forfeit", { id });
      assert.equal((await duel.ref.get()).data().status, "complete");
      assert.equal((await duelCards.docs[0].ref.get()).data().isLiveDuelCard, false, "completed duel card must stop its live listener");
      console.log("PASS two-browser " + tab + " duel, skills, melee, defense, forfeit");
    }
    for (const tab of ["general", "rp"]) {
      await command("A", "startTrade", { tab, location: tab === "general" ? "global" : "test-town" });
      const q = await db.collection("trades").where("status", "==", "pending")
        .orderBy("createdAt", "desc").get();
      const id = q.docs.at(-1).id;
      await command("B", "acceptTrade", { id });
      await command("A", "add", { id, name: "Iron", qty: 1 });
      await command("B", "gold", { id, amount: 25 });
      await command("A", "confirm", { id });
      await command("B", "confirm", { id });
      await until(async () => {
        const t = (await db.collection("trades").doc(id).get()).data();
        return t.status === "complete" && !(t.settleFor || []).length;
      }, "both trade shares settled");
      console.log("PASS two-browser " + tab + " trade and settlement");
    }
    const a = (await db.collection("characters").doc(users.A.uid).get()).data();
    const b = (await db.collection("characters").doc(users.B.uid).get()).data();
    assert.equal(a.gold, 1050); assert.equal(b.gold, 950);
    assert.equal(a.inventory.find(i => i.name === "Iron").qty, 3);
    assert.equal(b.inventory.find(i => i.name === "Iron").qty, 7);
    console.log("PASS final player balances and inventories");
  } finally {
    for (const child of children) {
      if (child.pid && child.exitCode === null) {
        try { execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }); }
        catch { child.kill(); }
      }
    }
    if (server) await new Promise(resolve => server.close(resolve));
    for (const profile of profiles) {
      try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
    }
    await deleteApp(app);
  }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
