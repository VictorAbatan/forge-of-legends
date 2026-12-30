// ═══════════════════════════════════════════════════════════════
//  FORGE OF LEGENDS — server-side game actions
//  functions/gameActions.js
//
//  ONE callable (gameAction in index.js) for gold / inventory / location writes that
//  used to be done straight from the browser. Identity is request.auth.uid, never the
//  request body. Every action reads the FRESH server doc inside a transaction.
//
//  Actions: fee, changeName, partyCreate, die, travelStart, travelArrive, pvpSettle,
//           houseDice, pubLeave, pubCancel (pub games), dhStart, dhLeave, dhAct, dhAdvance (Devil's Hand)
//
//  PUB MONEY LEDGER: pubEscrow/{gameId} is written ONLY by the server (index.js
//  createPubGame / joinPubGame / createDevilsHandGame / joinDevilsHandGame + the actions
//  below). It records who staked what, so refunds, pots and payouts never trust numbers
//  stored on the pubGames document (which players' browsers can edit).
//
//  Known limit (by design for now): travel PRICE and TIME are sent by the client (the
//  price table lives in map.js). The server caps them (cost <= 100, time <= 600 s), so
//  nobody can mint gold with them, but a tampered browser could travel cheaper than
//  the map says. Fix later = generate a price table from map.js like rewardTables.js.
// ═══════════════════════════════════════════════════════════════
"use strict";

const { createDhHandlers } = require("./devilsHand");
const { createDailyQuestProgress } = require("./dailyQuestProgress");

const FEES = { soloRaid: 20000, flee: 10 };      // flee is clamped at 0, soloRaid must be affordable
const PARTY_FEE = 5000;
const NAME_CHANGE_COST = 100;                    // first change is free
const NAME_COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000;
const DEATH_RESPAWN_MS = 5 * 60 * 60 * 1000;
const MAX_TRAVEL_COST = 100;
const MAX_TRAVEL_SECONDS = 600;
const EXPLORE_EVENT_CHANCE = 0.30;
const MAX_WAGER = 1000000000;
const HOUSE_MULTIPLIER = 5;
const PUB_OPEN_EXPIRY_MS = 170 * 1000;   // client cancels an unjoined table after 3 min
const PUB_STALE_MS = 110 * 1000;         // client watchdog is 2 min of no activity
const DH_TERMINAL = ['complete', 'rolling', 'resolving', 'cancelled'];
const sumVals = (o) => Object.values(o || {}).reduce((a, b) => a + (Number(b) || 0), 0);

// Copied from dashboard.js (FAITH_MANTLES / _getFaithTier / _getFaithBlessingPct)
const FAITH_MANTLES = [
  { mantle: 0, mult: 1.0, choirs: [5,   10,  15]  },
  { mantle: 1, mult: 1.5, choirs: [30,  35,  40]  },
  { mantle: 2, mult: 2.0, choirs: [80,  85,  90]  },
  { mantle: 3, mult: 3.0, choirs: [180, 185, 190] },
  { mantle: 4, mult: 4.0, choirs: [380, 385, 390] },
  { mantle: 5, mult: 5.0, choirs: [780, 785, 790] },
  { mantle: 6, mult: 6.0, choirs: [1580,1585,1590]},
];

function faithBlessingPct(faithLevel) {
  const faith = Number(faithLevel) || 0;
  let mantleIdx = 0;
  for (let i = FAITH_MANTLES.length - 1; i >= 0; i--) {
    if (faith >= FAITH_MANTLES[i].choirs[0]) { mantleIdx = i; break; }
  }
  const current = FAITH_MANTLES[mantleIdx];
  let choir = 0;
  for (let c = 2; c >= 0; c--) {
    if (faith >= current.choirs[c]) { choir = c + 1; break; }
  }
  return (3 * (current.mult + choir * 0.1)) / 100;
}

function randInt(lo, hi, rng) { return Math.floor(rng() * (hi - lo + 1)) + lo; }

// Same events and weights as the old client _RANDOM_EVENTS.exploring + deity blessings.
const EXPLORE_GIFTS = ["Minor HP Potion", "Minor Mana Potion", "Minor Luck Potion"];
function exploreWeights(char) {
  const base = [20, 20, 15, 10, 35]; // robbed, kind stranger, hidden loot, lost traveler, nothing
  const deity = char?.deity;
  const pct = faithBlessingPct(char?.faithLevel);
  const w = base.slice();
  if (deity === "Alistor") w[0] = Math.max(1, Math.round(w[0] * (1 - pct)));
  if (deity === "Arion") {
    const bal = pct * 0.5;
    w[0] = Math.max(1, Math.round(w[0] * (1 - bal)));
    w[1] = Math.round(w[1] * (1 + bal));
    w[2] = Math.round(w[2] * (1 + bal));
  }
  if (deity === "Mah'run") { w[2] = Math.round(w[2] * (1 + pct)); w[3] = Math.round(w[3] * (1 + pct)); }
  if (deity === "Freyja")  { w[1] = Math.round(w[1] * (1 + pct)); }
  return w;
}
function pickIndex(weights, rng) {
  const total = weights.reduce((s, x) => s + x, 0);
  let roll = rng() * total;
  for (let i = 0; i < weights.length; i++) { roll -= weights[i]; if (roll <= 0) return i; }
  return weights.length - 1;
}

function createGameHandlers({ db, FieldValue, HttpsError, getItemType, rng = Math.random, now = () => Date.now() }) {
  const bumpDailyProgress = createDailyQuestProgress({ db });
  const charRef = (uid) => db.collection("characters").doc(uid);
  const fail = (code, msg) => new HttpsError(code, msg);
  const gold = (c) => Math.max(0, Math.floor(Number(c?.gold) || 0));

  async function withChar(uid, fn) {
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(charRef(uid));
      if (!snap.exists) throw fail("not-found", "Character not found.");
      return fn(tx, snap.data(), charRef(uid));
    });
  }

  // ── fee: fixed-price gold sinks (solo raid entry, fleeing) ────────────────
  async function fee(uid, d) {
    const kind = String(d.kind || "");
    if (!Object.prototype.hasOwnProperty.call(FEES, kind)) throw fail("invalid-argument", "Unknown fee.");
    const cost = FEES[kind];
    return withChar(uid, (tx, c, ref) => {
      const g = gold(c);
      if (kind === "flee") {
        const ng = Math.max(0, g - cost);
        tx.update(ref, { gold: ng });
        return { gold: ng, paid: g - ng };
      }
      if (g < cost) throw fail("failed-precondition", `Not enough gold (${cost.toLocaleString("en-US")} needed).`);
      tx.update(ref, { gold: g - cost });
      return { gold: g - cost, paid: cost };
    });
  }

  // ── changeName ────────────────────────────────────────────────────────────
  async function changeName(uid, d) {
    const name = String(d.name || "").trim();
    if (name.length < 2)  throw fail("invalid-argument", "Name must be at least 2 characters.");
    if (name.length > 30) throw fail("invalid-argument", "Name cannot exceed 30 characters.");
    return withChar(uid, (tx, c, ref) => {
      if (name === c.name) return { name, gold: gold(c), lastNameChange: c.lastNameChange || null, unchanged: true };
      const last = Number(c.lastNameChange) || 0;
      const t = now();
      if (last && t - last < NAME_COOLDOWN_MS) {
        const days = Math.ceil((NAME_COOLDOWN_MS - (t - last)) / 86400000);
        throw fail("failed-precondition", `Cooldown active — ${days} day(s) remaining.`);
      }
      const cost = last ? NAME_CHANGE_COST : 0;
      const g = gold(c);
      if (g < cost) throw fail("failed-precondition", `Not enough gold. You need ${cost} coins.`);
      const upd = { name, lastNameChange: t };
      if (cost) upd.gold = g - cost;
      tx.update(ref, upd);
      return { name, gold: g - cost, lastNameChange: t };
    });
  }

  // ── partyCreate: fee + party doc in ONE transaction (no refund trick possible) ──
  async function partyCreate(uid) {
    const partyRef = db.collection("parties").doc();
    return withChar(uid, (tx, c, ref) => {
      const g = gold(c);
      if (g < PARTY_FEE) throw fail("failed-precondition", "Not enough gold to create a party (5,000 needed).");
      const code = Math.floor(rng() * 36 ** 6).toString(36).toUpperCase().padStart(6, "0");
      const member = { uid, name: c.name || "Adventurer", avatar: c.avatarUrl || "", rank: c.rank || "Wanderer", level: c.level || 1 };
      const party = { id: partyRef.id, code, leader: uid, members: [member], memberUids: [uid], raid: null };
      tx.update(ref, { gold: g - PARTY_FEE });
      tx.set(partyRef, { ...party, createdAt: FieldValue.serverTimestamp() });
      return { gold: g - PARTY_FEE, party };
    });
  }

  // ── die: halve inventory, mark dead (idempotent — a second call does nothing) ──
  async function die(uid) {
    return withChar(uid, (tx, c, ref) => {
      if (c.isDead) {
        const at = c.resurrectAt?.toDate ? c.resurrectAt.toDate().getTime() : (c.resurrectAt ? new Date(c.resurrectAt).getTime() : null);
        return { alreadyDead: true, inventory: c.inventory || [], resurrectAt: at };
      }
      const inventory = (c.inventory || []).map((it) => ({ ...it, qty: Math.max(1, Math.floor((it.qty ?? 1) / 2)) }));
      const resurrectAt = now() + DEATH_RESPAWN_MS;
      tx.update(ref, { hp: 0, inventory, resurrectAt: new Date(resurrectAt), isDead: true });
      return { alreadyDead: false, inventory, resurrectAt };
    });
  }

  // ── travelStart: fare + departure ─────────────────────────────────────────
  async function travelStart(uid, d) {
    const dest = String(d.dest || "").trim();
    const continent = String(d.continent || "").trim();
    if (!dest || dest.length > 120 || continent.length > 120) throw fail("invalid-argument", "Bad destination.");
    const cost = Math.min(MAX_TRAVEL_COST, Math.max(0, Math.floor(Number(d.cost) || 0)));
    const seconds = Math.min(MAX_TRAVEL_SECONDS, Math.max(0, Math.floor(Number(d.seconds) || 0)));
    return withChar(uid, (tx, c, ref) => {
      if (c.isDead) throw fail("failed-precondition", "You cannot travel while dead.");
      const tu = c.travelingUntil?.toDate?.();
      if (tu && tu.getTime() > now()) throw fail("failed-precondition", "You're already traveling.");
      if ((c.kingdom || c.location) === dest) throw fail("failed-precondition", "You're already there.");
      const g = gold(c);
      if (g < cost) throw fail("failed-precondition", `Not enough gold. You have ${g} coins.`);
      const arrivalMs = now() + seconds * 1000;
      const upd = { travelingUntil: new Date(arrivalMs), travelDest: dest, travelContinent: continent };
      if (cost > 0) upd.gold = g - cost;
      tx.update(ref, upd);
      return { gold: g - cost, arrivalMs };
    });
  }

  // ── travelArrive: land + (30%) roll an exploring event, all on the server ─────
  async function travelArrive(uid) {
    return withChar(uid, async (tx, c, ref) => {
      const tu = c.travelingUntil?.toDate?.();
      if (!tu || !c.travelDest) throw fail("failed-precondition", "You are not traveling.");
      if (tu.getTime() > now() + 3000) throw fail("failed-precondition", "You have not arrived yet.");
      const upd = {
        location: c.travelDest, kingdom: c.travelDest, continent: c.travelContinent || c.continent || "",
        travelingUntil: null, travelDest: null,
      };
      let g = gold(c);
      let inventory = c.inventory || [];
      let event = null;
      if (rng() < EXPLORE_EVENT_CHANCE) {
        const idx = pickIndex(exploreWeights(c), rng);
        if (idx === 0) {
          const lost = Math.floor(g * randInt(5, 15, rng) / 100);
          if (lost > 0) { g -= lost; event = { kind: "robbed", gold: lost }; }
        } else if (idx === 1) {
          const amt = Math.max(10, Math.floor(g * randInt(3, 10, rng) / 100));
          const item = EXPLORE_GIFTS[Math.floor(rng() * EXPLORE_GIFTS.length)];
          g += amt;
          inventory = inventory.map((i) => ({ ...i }));
          const ex = inventory.find((i) => i.name === item);
          if (ex) ex.qty = (ex.qty ?? 0) + 1; else inventory.push({ name: item, qty: 1, type: getItemType ? getItemType(item) : "consumable" });
          upd.inventory = inventory;
          event = { kind: "stranger", gold: amt, item };
        } else if (idx === 2) {
          const amt = randInt(20, 100, rng);
          g += amt;
          event = { kind: "loot", gold: amt };
        } else if (idx === 3) {
          event = { kind: "traveler" };
        }
        if (event && event.gold) upd.gold = g;
      }
      await bumpDailyProgress(tx, uid, { explorer: c.travelDest }, now());
      tx.update(ref, upd);
      return { location: c.travelDest, continent: upd.continent, gold: g, inventory, event };
    });
  }

  // ── pvpSettle: move the wager, exactly once per match ────────────────────
  //  Either duelist may call it (so a crashed winner doesn't strand the gold).
  //  Needs status 'complete', a winner who is a participant, and wager > 0.
  //  The firestore rules make `wager` immutable and require the target to accept.
  async function pvpSettle(uid, d) {
    const matchId = String(d.matchId || "");
    if (!matchId || matchId.includes("/")) throw fail("invalid-argument", "Bad match id.");
    const matchRef = db.collection("pvpChallenges").doc(matchId);
    const doneRef = db.collection("pvpSettlements").doc(matchId);
    return db.runTransaction(async (tx) => {
      const [mSnap, dSnap] = await Promise.all([tx.get(matchRef), tx.get(doneRef)]);
      if (!mSnap.exists) throw fail("not-found", "Match not found.");
      const m = mSnap.data();
      const parts = Array.isArray(m.participants) ? m.participants : [];
      if (!parts.includes(uid)) throw fail("permission-denied", "You are not in this match.");
      if (dSnap.exists) return { already: true, amount: dSnap.data().amount, winnerId: dSnap.data().winnerId };
      const wager = Math.floor(Number(m.wager) || 0);
      if (m.status !== "complete" || wager <= 0 || wager > MAX_WAGER) return { amount: 0, noWager: true };
      if (!m.winnerId || !parts.includes(m.winnerId)) throw fail("failed-precondition", "No valid winner recorded.");
      const loserId = parts.find((p) => p !== m.winnerId);
      if (!loserId) throw fail("failed-precondition", "No opponent recorded.");
      const [wSnap, lSnap] = await Promise.all([tx.get(charRef(m.winnerId)), tx.get(charRef(loserId))]);
      if (!wSnap.exists || !lSnap.exists) throw fail("not-found", "Character missing.");
      const amount = Math.min(wager, gold(lSnap.data()));
      if (amount > 0) {
        tx.update(charRef(loserId), { gold: gold(lSnap.data()) - amount });
        tx.update(charRef(m.winnerId), { gold: gold(wSnap.data()) + amount });
      }
      tx.set(doneRef, { matchId, winnerId: m.winnerId, loserId, amount, wager, at: now() });
      return { amount, winnerId: m.winnerId, loserId };
    });
  }

  // ═══════════════════ PUB GAMES ═══════════════════
  const escrowRef = (id) => db.collection("pubEscrow").doc(id);
  const tsMs = (t) => (t?.toDate ? t.toDate().getTime() : (t ? new Date(t).getTime() : 0));

  // houseDice: Tavern "against Rowan" — server rolls both dice and settles in one write.
  async function houseDice(uid, d) {
    const bet = Math.floor(Number(d.bet));
    const pick = Math.floor(Number(d.pick));
    if (!(bet >= 1) || !Number.isFinite(bet)) throw fail("invalid-argument", "Enter a valid bet.");
    if (!(pick >= 1 && pick <= 6)) throw fail("invalid-argument", "Pick a face from 1 to 6.");
    return withChar(uid, (tx, c, ref) => {
      const g = gold(c);
      if (g < bet) throw fail("failed-precondition", `Not enough gold. You have ${g}.`);
      const playerRoll = Math.floor(rng() * 6) + 1;
      const houseRoll = Math.floor(rng() * 6) + 1;
      const won = playerRoll === pick;
      const net = won ? bet * HOUSE_MULTIPLIER - bet : -bet;
      tx.update(ref, { gold: g + net });
      return { playerRoll, houseRoll, won, prize: bet * HOUSE_MULTIPLIER, gold: g + net };
    });
  }

  // pubLeave: a player leaves a regular (dice) table that has not rolled yet; their
  // recorded stake comes back, exactly once.
  async function pubLeave(uid, d) {
    const gameId = String(d.gameId || "");
    if (!gameId || gameId.includes("/")) throw fail("invalid-argument", "Bad game id.");
    const gameRef = db.collection("pubGames").doc(gameId);
    return db.runTransaction(async (tx) => {
      const [gSnap, eSnap, cSnap] = await Promise.all([tx.get(gameRef), tx.get(escrowRef(gameId)), tx.get(charRef(uid))]);
      if (!gSnap.exists) return { refund: 0, gone: true };
      const game = gSnap.data();
      if (game.gameType === "devils-hand") throw fail("invalid-argument", "Use the Devil's Hand controls.");
      if (game.status !== "open") return { refund: 0 };
      if (!eSnap.exists) throw fail("failed-precondition", "This table predates the update; it will expire on its own.");
      if (!cSnap.exists) throw fail("not-found", "Character not found.");
      const stakes = { ...(eSnap.data().stakes || {}) };
      const amount = Math.floor(Number(stakes[uid]) || 0);
      if (!(amount > 0)) return { refund: 0 };
      delete stakes[uid];
      const remaining = (game.players || []).filter((p) => p.uid !== uid && stakes[p.uid]);
      if (remaining.length === 0) {
        tx.delete(gameRef); tx.delete(escrowRef(gameId));
      } else {
        tx.update(gameRef, { players: remaining, pot: sumVals(stakes), hostUid: remaining[0].uid });
        tx.set(escrowRef(gameId), { ...eSnap.data(), stakes });
      }
      tx.update(charRef(uid), { gold: gold(cSnap.data()) + amount });
      return { refund: amount };
    });
  }

  // pubCancel: any seated player may cancel an EXPIRED table (nobody joined in 3 min) or a
  // stale Devil's Hand table (no activity for ~2 min). Everyone gets their recorded stake back.
  async function pubCancel(uid, d) {
    const gameId = String(d.gameId || "");
    if (!gameId || gameId.includes("/")) throw fail("invalid-argument", "Bad game id.");
    const gameRef = db.collection("pubGames").doc(gameId);
    return db.runTransaction(async (tx) => {
      const [gSnap, eSnap] = await Promise.all([tx.get(gameRef), tx.get(escrowRef(gameId))]);
      if (!gSnap.exists) return { gone: true };
      const game = gSnap.data();
      if (DH_TERMINAL.includes(game.status)) return { skipped: true };
      if (!eSnap.exists) throw fail("failed-precondition", "This table predates the update; it will expire on its own.");
      const e = eSnap.data();
      const seated = e.kind === "dh" ? (e.players || []) : Object.keys(e.stakes || {});
      if (!seated.includes(uid)) throw fail("permission-denied", "You are not at this table.");
      const t = now();
      if (game.status === "open" || game.status === "lobby") {
        const created = tsMs(game.createdAt) || tsMs(e.createdAt);
        if (!created || t - created < PUB_OPEN_EXPIRY_MS) throw fail("failed-precondition", "This table has not expired yet.");
      } else if (t - (Number(e.lastActivity) || 0) < PUB_STALE_MS) {
        throw fail("failed-precondition", "This table is still active.");
      }
      const refunds = e.kind === "dh" ? { ...(e.contributions || {}) } : { ...(e.stakes || {}) };
      const uids = Object.keys(refunds).filter((u) => Number(refunds[u]) > 0);
      const snaps = await Promise.all(uids.map((u) => tx.get(charRef(u))));
      snaps.forEach((s2, i) => {
        if (s2.exists) tx.update(charRef(uids[i]), { gold: gold(s2.data()) + Math.floor(Number(refunds[uids[i]])) });
      });
      tx.delete(gameRef); tx.delete(escrowRef(gameId));
      return { refunded: uids.length, mine: Math.floor(Number(refunds[uid]) || 0) };
    });
  }

  // Devil's Hand is run entirely by the server (functions/devilsHand.js)
  const dh = createDhHandlers({ db, FieldValue, HttpsError, rng, now });
  const ACTIONS = {
    fee, changeName, partyCreate, die, travelStart, travelArrive, pvpSettle, houseDice, pubLeave, pubCancel,
    dhStart: dh.start, dhLeave: dh.leave, dhAct: dh.act, dhAdvance: dh.advance,
  };
  async function handle(uid, data) {
    const fn = ACTIONS[String(data?.action || "")];
    if (!fn) throw fail("invalid-argument", "Unknown action.");
    return fn(uid, data);
  }
  return { handle };
}

module.exports = { createGameHandlers, faithBlessingPct, exploreWeights, FEES, PARTY_FEE };
