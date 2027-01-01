"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { isSoloHostTable, isSupportedPubGame, isValidD20Pick, isSafeGoldStake, readOpenPubTable } = require("../pubGameGuards");

test("stale cleanup only refunds an open table that still contains its host alone", () => {
  const solo = { status:"open", hostUid:"host", players:[{ uid:"host" }] };
  assert.equal(isSoloHostTable(solo), true);
  assert.equal(isSoloHostTable({ ...solo, players:[...solo.players, { uid:"joiner" }] }), false);
  assert.equal(isSoloHostTable({ ...solo, hostUid:"other" }), false);
  assert.equal(isSoloHostTable({ ...solo, status:"complete" }), false);
});

test("regular pub game inputs match the implemented games and D20 range", () => {
  assert.equal(isSupportedPubGame("tavern-dice"), true);
  assert.equal(isSupportedPubGame("highest-roll"), true);
  assert.equal(isSupportedPubGame("devils-hand"), false);
  assert.equal(isSupportedPubGame("house-mode"), false);
  assert.equal(isSupportedPubGame("unknown"), false);
  assert.equal(isValidD20Pick(1), true);
  assert.equal(isValidD20Pick(20), true);
  assert.equal(isValidD20Pick(0), false);
  assert.equal(isValidD20Pick(21), false);
  assert.equal(isValidD20Pick("8"), false);
});

test("pub stakes and their maximum pot stay within safe integer arithmetic", () => {
  const maxStake = Math.floor(Number.MAX_SAFE_INTEGER / 10);
  assert.equal(isSafeGoldStake(1, 10), true);
  assert.equal(isSafeGoldStake(maxStake, 10), true);
  assert.equal(isSafeGoldStake(maxStake + 1, 10), false);
  assert.equal(isSafeGoldStake(1.5, 10), false);
  assert.equal(isSafeGoldStake("100", 10), false);
  assert.equal(isSafeGoldStake(1, 0), false);
});

test("pub table lookup uses the caller's transaction and requested status", async () => {
  const constraints = [];
  const pubGames = {
    where: (...args) => { constraints.push({ kind: "where", args }); return pubGames; },
    limit: count => { constraints.push({ kind: "limit", count }); return "open-table-query"; },
  };
  let transactionQuery = null;
  const tx = { get: async query => { transactionQuery = query; return { empty: true }; } };

  const result = await readOpenPubTable(tx, pubGames, "tavern-dice", "Moonhaven", "lobby");
  assert.equal(result.empty, true);
  assert.equal(transactionQuery, "open-table-query");
  assert.deepEqual(constraints, [
    { kind: "where", args: ["gameType", "==", "tavern-dice"] },
    { kind: "where", args: ["status", "==", "lobby"] },
    { kind: "where", args: ["pubLocation", "==", "Moonhaven"] },
    { kind: "limit", count: 1 },
  ]);
});
