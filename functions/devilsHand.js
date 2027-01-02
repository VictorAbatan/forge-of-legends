// ═══════════════════════════════════════════════════════════════
//  FORGE OF LEGENDS — Devil's Hand, run entirely by the server
//  functions/devilsHand.js  (wired into gameAction in gameActions.js)
//
//  Nothing about a Devil's Hand table is decided by a browser any more:
//    dhStart   host starts the game (3–4 players): server shuffles and deals round 1
//    dhLeave   leave a table that has not started
//    dhAct     fold (half stake) or raise (full stake) on your turn. The server takes the
//              gold, and when the last player has acted it scores the round at once.
//    dhAdvance (any seated player, ~4 s after a round ends) deals the next round, or after
//              round 5 pays the winner(s) straight into their characters.
//
//  Hidden information: hands live in pubEscrow/{id}.hands (server only) and each player's
//  own hand is copied to pubGames/{id}/privateHands/{uid} (only that player can read it).
//  The public table document shows hands only once a round has ended.
//
//  Money: pubEscrow/{id}.contributions is the ledger of what each player really paid in.
//  The prize is the sum of that ledger, never a number stored on the table document.
//  (A player who cannot afford a stake takes a loan: gold goes negative and debtGold is
//  recorded, exactly as before. A winner's debt is cleared on payout.)
// ═══════════════════════════════════════════════════════════════
"use strict";

const CARD_IDS = ["baal", "death", "desire", "despair", "envy", "gluttony", "greed", "lust",
  "pride", "sin", "sloth", "vain", "vas", "vile", "wrath"];
const TOTAL_ROUNDS = 5;
const MIN_PLAYERS = 3;
const MAX_PLAYERS = 4;
const ADVANCE_DELAY_MS = 3000;   // the client waits 4 s; a little tolerance for clock drift

function formatGold(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "0";
  const abs = Math.abs(amount);
  if (abs < 1000) return Math.round(amount).toLocaleString("en-US");
  const suffixes = ["", "k", "M", "B", "T", "Qa", "Qi", "Sx", "Sp", "Oc", "No"];
  const tier = Math.min(suffixes.length - 1, Math.floor(Math.log(abs) / Math.log(1000)));
  const scaled = Number((abs / (1000 ** tier)).toPrecision(3));
  const sign = amount < 0 ? "−" : "";
  return `${sign}${scaled}${suffixes[tier]}`;
}

function buildDeck() {
  const deck = [];
  for (const id of CARD_IDS) for (let i = 0; i < 3; i++) deck.push(`${id}_${i}`);
  return deck;
}
function shuffle(arr, rng) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const baseId = (id) => String(id).replace(/_\d+$/, "");
function countMatches(hand, tableCards) {
  const t = (tableCards || []).map(baseId);
  return (hand || []).filter((c) => t.includes(baseId(c))).length;
}
const sumVals = (o) => Object.values(o || {}).reduce((a, b) => a + (Number(b) || 0), 0);
function loanNeeded(amount, balance) {
  return Math.max(0, Math.floor(Number(amount) || 0) - Math.max(0, Math.floor(Number(balance) || 0)));
}
function debtAfterRefund(character, loanRefund) {
  const debtGold = Math.max(0, Math.floor(Number(character?.debtGold) || 0) - Math.max(0, Math.floor(Number(loanRefund) || 0)));
  return { debtGold, debtSource: debtGold > 0 ? (character?.debtSource || "Devil's Hand") : null };
}

// ── Scoring one round (pure) ───────────────────────────────────
// players: [{uid,name,status,roundsWon,...}], hands: {uid:[cards]}
function scoreRound({ players, hands, tableCards, round }) {
  const updated = players.map((p) => ({ ...p }));
  const notifs = [];
  const active = updated.filter((p) => p.status !== "folded");
  let roundWinner = null;
  notifs.push("🃏 Cards revealed!");
  if (active.length === 0) {
    notifs.push("🏳 Everyone folded — no round winner. (pot still accumulating)");
    return { roundWinner: "none", players: updated, notifs };
  }
  const scored = active.map((p) => ({ uid: p.uid, name: p.name, matches: countMatches(hands[p.uid], tableCards), status: p.status }));
  scored.forEach((s) => notifs.push(`  ${s.name}: ${s.matches} match${s.matches !== 1 ? "es" : ""}`));
  const maxMatches = Math.max(...scored.map((s) => s.matches));
  const winners = scored.filter((s) => s.matches === maxMatches);
  const give = (uid) => { const i = updated.findIndex((p) => p.uid === uid); if (i >= 0) updated[i].roundsWon = (updated[i].roundsWon || 0) + 1; };
  if (winners.length === 1) {
    roundWinner = winners[0].uid; give(roundWinner);
    notifs.push(`🏆 ${winners[0].name} wins round ${round} with ${maxMatches} match${maxMatches !== 1 ? "es" : ""}! (pot still accumulating)`);
  } else {
    const raisers = winners.filter((w) => w.status === "raised");
    const tb = raisers.length === 1 ? raisers : winners;
    if (tb.length === 1) {
      roundWinner = tb[0].uid; give(roundWinner);
      notifs.push(`⚔ Tiebreaker! ${tb[0].name} wins round ${round} (raised). (pot still accumulating)`);
    } else {
      roundWinner = "tie"; tb.forEach((w) => give(w.uid));
      notifs.push(`🤝 Tied round! ${tb.map((w) => w.name).join(" & ")} each earn 1 round win — pot keeps building.`);
    }
  }
  return { roundWinner, players: updated, notifs };
}

// ── End of game: who gets what (pure) ──────────────────────────
function scoreGame({ players, totalPrize }) {
  const sorted = [...players].sort((a, b) => (b.roundsWon || 0) - (a.roundsWon || 0));
  const topWins = sorted[0].roundsWon || 0;
  const top = sorted.filter((p) => (p.roundsWon || 0) === topWins);
  const isTie = top.length > 1;
  const split = Math.floor(totalPrize / top.length);
  const remainder = totalPrize - split * top.length;
  const splitPayouts = {};
  top.forEach((p, i) => { splitPayouts[p.uid] = split + (i === 0 ? remainder : 0); });
  const names = top.map((p) => p.name).join(", ");
  const notifs = [];
  if (isTie) {
    notifs.push(`🤝 Tie! ${names} each won ${topWins} round${topWins !== 1 ? "s" : ""} — pot split!`);
    top.forEach((p) => notifs.push(`💰 ${p.name}: +${formatGold(splitPayouts[p.uid])} 💰`));
  } else {
    notifs.push(`🏆 ${top[0].name} wins DEVIL'S HAND with ${topWins} round${topWins !== 1 ? "s" : ""} won!`);
    notifs.push(`💰 Total prize: ${totalPrize.toLocaleString("en-US")} 💰`);
  }
  return { top, isTie, splitPayouts, winnerUid: isTie ? "tie" : top[0].uid, winnerName: isTie ? names : top[0].name,
    prize: isTie ? split : totalPrize, notifs };
}

function createDhHandlers({ db, FieldValue, HttpsError, rng = Math.random, now = () => Date.now() }) {
  const fail = (code, msg) => new HttpsError(code, msg);
  const gameRefOf = (id) => db.collection("pubGames").doc(id);
  const escRefOf = (id) => db.collection("pubEscrow").doc(id);
  const charRefOf = (uid) => db.collection("characters").doc(uid);
  const handRefOf = (id, uid) => db.collection(`pubGames/${id}/privateHands`).doc(uid);
  const gold = (c) => Math.max(-1e12, Math.floor(Number(c?.gold) || 0));
  const gid = (d) => {
    const id = String(d.gameId || "");
    if (!id || id.includes("/")) throw fail("invalid-argument", "Bad game id.");
    return id;
  };

  // Deal a round. Returns what to write; the caller does the tx writes.
  function deal({ players, baseStake, round, totalPot }) {
    const deck = shuffle(buildDeck(), rng);
    const tableCards = deck.splice(0, 5);
    const hands = {};
    for (const p of players) hands[p.uid] = deck.splice(0, 5);
    const turnOrder = players.map((p) => p.uid);
    const fresh = players.map((p) => ({ ...p, status: "waiting" }));
    const gameUpdate = {
      status: "betting", round, tableCards, hands: {}, players: fresh, turnOrder, participants: turnOrder,
      currentTurn: 0, roundPot: 0, totalPot,
      notifications: [`📜 Round ${round} begins. Stake: ${baseStake} 💰 to raise, ${Math.floor(baseStake / 2)} 💰 to fold.`,
        `👁 ${fresh[0].name}'s turn to act.`],
      roundWinner: null, roundEndAt: null,
    };
    return { gameUpdate, hands };
  }
  function writeHands(tx, id, hands, round) {
    for (const [uid, cards] of Object.entries(hands)) tx.set(handRefOf(id, uid), { cards, round });
  }

  async function start(uid, d) {
    const id = gid(d);
    return db.runTransaction(async (tx) => {
      const [gSnap, eSnap] = await Promise.all([tx.get(gameRefOf(id)), tx.get(escRefOf(id))]);
      if (!gSnap.exists || !eSnap.exists) throw fail("not-found", "Table not found.");
      const game = gSnap.data(), esc = eSnap.data();
      if (game.gameType !== "devils-hand" || esc.kind !== "dh") throw fail("invalid-argument", "Not a Devil's Hand table.");
      if (game.hostUid !== uid) throw fail("permission-denied", "Only the host can start.");
      if (game.status !== "lobby") throw fail("failed-precondition", "The game has already started.");
      const players = (game.players || []).filter((p) => (esc.players || []).includes(p.uid)).slice(0, MAX_PLAYERS);
      if (players.length < MIN_PLAYERS) throw fail("failed-precondition", "Need at least 3 players.");
      const { gameUpdate, hands } = deal({ players, baseStake: Math.floor(esc.baseStake), round: 1, totalPot: 0 });
      tx.update(gameRefOf(id), gameUpdate);
      tx.set(escRefOf(id), { ...esc, hands, round: 1, lastActivity: now() });
      writeHands(tx, id, hands, 1);
      return { ok: true };
    });
  }

  async function leave(uid, d) {
    const id = gid(d);
    return db.runTransaction(async (tx) => {
      const [gSnap, eSnap] = await Promise.all([tx.get(gameRefOf(id)), tx.get(escRefOf(id))]);
      if (!gSnap.exists) return { gone: true };
      const game = gSnap.data();
      if (game.gameType !== "devils-hand") throw fail("invalid-argument", "Not a Devil's Hand table.");
      if (game.status !== "lobby") throw fail("failed-precondition", "Game has already started — you can't leave now.");
      const me = (game.players || []).find((p) => p.uid === uid);
      if (!me) return { gone: true };
      const remaining = game.players.filter((p) => p.uid !== uid);
      if (remaining.length === 0) {
        tx.delete(gameRefOf(id)); if (eSnap.exists) tx.delete(escRefOf(id));
      } else {
        tx.update(gameRefOf(id), {
          players: remaining,
          hostUid: game.hostUid === uid ? remaining[0].uid : game.hostUid,
          notifications: [...(game.notifications || []), `${me.name || "A player"} left the table.`],
        });
        if (eSnap.exists) tx.set(escRefOf(id), { ...eSnap.data(), players: (eSnap.data().players || []).filter((u) => u !== uid) });
      }
      return { left: true };
    });
  }

  async function act(uid, d) {
    const id = gid(d);
    const kind = String(d.kind || "");
    if (kind !== "fold" && kind !== "raise") throw fail("invalid-argument", "Unknown action.");
    return db.runTransaction(async (tx) => {
      const [gSnap, eSnap, cSnap] = await Promise.all([tx.get(gameRefOf(id)), tx.get(escRefOf(id)), tx.get(charRefOf(uid))]);
      if (!gSnap.exists || !eSnap.exists) throw fail("not-found", "Table not found.");
      if (!cSnap.exists) throw fail("not-found", "Character not found.");
      const game = gSnap.data(), esc = eSnap.data(), c = cSnap.data();
      if (esc.kind !== "dh") throw fail("invalid-argument", "Not a Devil's Hand table.");
      if (game.status !== "betting") throw fail("failed-precondition", "Betting is not open.");
      if (game.turnOrder?.[game.currentTurn] !== uid) throw fail("failed-precondition", "Not your turn!");
      const idx = game.players.findIndex((p) => p.uid === uid);
      if (idx < 0 || !(esc.players || []).includes(uid)) throw fail("permission-denied", "You are not at this table.");
      if (game.players[idx].status !== "waiting") throw fail("failed-precondition", "You have already acted this round.");

      const stake = Math.floor(Number(esc.baseStake) || 0);
      const amount = kind === "raise" ? stake : Math.floor(stake / 2);
      const g = gold(c);
      const loan = loanNeeded(amount, g);
      const upd = { gold: g - amount };
      if (loan > 0) { upd.debtGold = (Number(c.debtGold) || 0) + loan; upd.debtSource = "Devil's Hand"; }
      tx.update(charRefOf(uid), upd);

      const contributions = { ...(esc.contributions || {}) };
      contributions[uid] = (Number(contributions[uid]) || 0) + amount;
      const loans = { ...(esc.loans || {}) };
      if (loan > 0) loans[uid] = (Number(loans[uid]) || 0) + loan;

      let players = game.players.map((p, i) => i === idx
        ? { ...p, status: kind === "raise" ? "raised" : "folded", totalBet: (p.totalBet || 0) + amount } : { ...p });
      const me = players[idx];
      let notifs = [...(game.notifications || []),
        kind === "raise" ? `${me.name || "Player"} raises! +${amount} 💰${loan > 0 ? " (loan)" : ""}`
                         : `${me.name || "Player"} folds. Pays ${amount} 💰 (half stake).`];
      const out = { roundPot: (game.roundPot || 0) + amount, totalPot: (game.totalPot || 0) + amount };
      const waiting = players.filter((p) => p.status === "waiting");
      const activeCount = players.filter((p) => p.status !== "folded").length;
      const round = Number(game.round) || 1;
      let escUpd = { ...esc, contributions, loans, lastActivity: now() };

      if (waiting.length === 0 || activeCount <= 1) {
        // Everyone has acted (or only one player is left): score the round right now.
        const res = scoreRound({ players, hands: esc.hands || {}, tableCards: game.tableCards, round });
        Object.assign(out, {
          status: "round_end", roundWinner: res.roundWinner, players: res.players,
          notifications: [...notifs, ...res.notifs], hands: esc.hands || {}, roundEndAt: now(),
        });
        // a player who still had not acted when the rest folded is simply out of the round
      } else {
        let next = game.currentTurn;
        for (let i = 1; i <= game.turnOrder.length; i++) {
          const j = (game.currentTurn + i) % game.turnOrder.length;
          if (players.find((p) => p.uid === game.turnOrder[j])?.status === "waiting") { next = j; break; }
        }
        const nextName = players.find((p) => p.uid === game.turnOrder[next])?.name;
        if (nextName) notifs = [...notifs, `👁 ${nextName}'s turn to act.`];
        Object.assign(out, { players, currentTurn: next, notifications: notifs });
      }
      tx.update(gameRefOf(id), out);
      tx.set(escRefOf(id), escUpd);
      return { gold: g - amount, loan, debt: Number(upd.debtGold ?? c.debtGold) || 0, status: out.status || "betting" };
    });
  }

  async function advance(uid, d) {
    const id = gid(d);
    return db.runTransaction(async (tx) => {
      const [gSnap, eSnap] = await Promise.all([tx.get(gameRefOf(id)), tx.get(escRefOf(id))]);
      if (!gSnap.exists || !eSnap.exists) return { gone: true };
      const game = gSnap.data(), esc = eSnap.data();
      if (esc.kind !== "dh") throw fail("invalid-argument", "Not a Devil's Hand table.");
      if (!(esc.players || []).includes(uid)) throw fail("permission-denied", "You are not at this table.");
      if (game.status !== "round_end") return { skipped: true };
      if (now() - (Number(game.roundEndAt) || 0) < ADVANCE_DELAY_MS) return { skipped: true, early: true };
      const round = Number(game.round) || 1;

      if (round < TOTAL_ROUNDS) {
        const { gameUpdate, hands } = deal({ players: game.players, baseStake: Math.floor(esc.baseStake), round: round + 1, totalPot: game.totalPot || 0 });
        tx.update(gameRefOf(id), gameUpdate);
        tx.set(escRefOf(id), { ...esc, hands, round: round + 1, lastActivity: now() });
        writeHands(tx, id, hands, round + 1);
        return { dealt: round + 1 };
      }

      // Game over: pay from the escrow ledger straight into the characters
      const totalPrize = Math.max(0, Math.floor(sumVals(esc.contributions)));
      const res = scoreGame({ players: game.players, totalPrize });
      const payees = Object.keys(res.splitPayouts).filter((u) => res.splitPayouts[u] > 0);
      const snaps = await Promise.all(payees.map((u) => tx.get(charRefOf(u))));
      snaps.forEach((s, i) => {
        if (!s.exists) return;
        const c = s.data();
        const upd = { gold: gold(c) + res.splitPayouts[payees[i]] };
        if ((Number(c.debtGold) || 0) > 0) { upd.debtGold = 0; upd.debtSource = null; }
        tx.update(charRefOf(payees[i]), upd);
      });
      tx.update(gameRefOf(id), {
        status: "complete", winnerUid: res.winnerUid, winnerName: res.winnerName, prize: res.prize,
        splitPayouts: res.splitPayouts, splitWinners: res.top.map((p) => ({ uid: p.uid, name: p.name })),
        isTie: res.isTie, notifications: [...(game.notifications || []), ...res.notifs],
        completedAt: FieldValue.serverTimestamp(), goldSettled: true,
      });
      tx.set(escRefOf(id), { ...esc, paidOut: res.splitPayouts, lastActivity: now() });
      return { complete: true, prize: totalPrize };
    });
  }

  return { start, leave, act, advance };
}

module.exports = { createDhHandlers, scoreRound, scoreGame, countMatches, buildDeck, shuffle, baseId, loanNeeded, debtAfterRefund, TOTAL_ROUNDS };
