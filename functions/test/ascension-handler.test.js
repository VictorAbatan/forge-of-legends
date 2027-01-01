"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createItemHandlers } = require("../itemActions");

function fixture(initial) {
  let character = structuredClone(initial);
  let writes = 0;
  const db = {
    collection: () => ({ doc: () => ({}) }),
    runTransaction: async (fn) => fn({
      get: async () => ({ exists: true, data: () => structuredClone(character) }),
      update: (_, data) => { character = { ...character, ...structuredClone(data) }; writes++; },
    }),
  };
  class HttpsError extends Error {
    constructor(code, message) { super(message); this.code = code; }
  }
  return {
    handlers: createItemHandlers({ db, HttpsError }),
    read: () => character,
    writes: () => writes,
  };
}

const ready = () => ({
  rank: "Wanderer", level: 100, xp: 100, xpMax: 100, deity: "Veil",
  pendingRankXp: 150, hpMax: 1100, manaMax: 550, statPoints: 10,
  inventory: [{ name: "Ink of Time", qty: 1 }, { name: "Eye of All-knowing", qty: 2 }],
});

test("ascension handler consumes ingredients and persists carried XP and bonuses", async () => {
  const f = fixture(ready());
  const result = await f.handlers.handle("player", { action: "ascend" });
  assert.equal(result.level, 102);
  assert.equal(f.read().rank, "Follower");
  assert.equal(f.read().statPoints, 38);
  assert.equal(f.read().hpMax, 1260);
  assert.equal(f.read().manaMax, 630);
  assert.equal(f.read().pendingRankXp, 0);
  assert.deepEqual(f.read().inventory, [{ name: "Eye of All-knowing", qty: 1 }]);
  assert.equal(f.writes(), 1);
});

test("incomplete ascension leaves the character unchanged", async () => {
  const initial = { ...ready(), inventory: [] };
  const f = fixture(initial);
  await assert.rejects(f.handlers.handle("player", { action: "ascend" }), /Not enough/);
  assert.deepEqual(f.read(), initial);
  assert.equal(f.writes(), 0);
});

test("a faction member can mark an assigned leave task complete once", async () => {
  const f = fixture({
    faction: "The Iron Covenant",
    factionLeaveInfo: { task: "Deliver 3 iron ingots", taskCompleted: false, assignedBy: "Faction Leader" },
  });
  const result = await f.handlers.handle("player", { action: "completeFactionLeaveTask" });
  assert.equal(result.success, true);
  assert.equal(f.read().factionLeaveInfo.taskCompleted, true);
  assert.equal(typeof f.read().factionLeaveInfo.taskCompletedAt, "number");
  assert.equal(f.writes(), 1);
});

test("a faction member cannot complete a missing or already completed leave task", async () => {
  const missing = fixture({ faction: "The Iron Covenant" });
  await assert.rejects(missing.handlers.handle("player", { action: "completeFactionLeaveTask" }), /no active faction task/);
  assert.equal(missing.writes(), 0);

  const completed = fixture({
    faction: "The Iron Covenant",
    factionLeaveInfo: { task: "Deliver 3 iron ingots", taskCompleted: true },
  });
  await assert.rejects(completed.handlers.handle("player", { action: "completeFactionLeaveTask" }), /already marked complete/);
  assert.equal(completed.writes(), 0);
});
