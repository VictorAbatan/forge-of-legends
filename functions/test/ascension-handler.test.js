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
