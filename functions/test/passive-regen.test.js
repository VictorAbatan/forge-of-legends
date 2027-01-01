"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { calculatePassiveRegen, createPassiveRegenAction } = require("../passiveRegen");

test("passive recovery uses elapsed server time and respects max values", () => {
  assert.deepEqual(calculatePassiveRegen({ hp: 50, hpMax: 100, mana: 20, manaMax: 50, lastActive: 1 }, 180001), {
    hp: 80, mana: 35, lastActive: 180001, hpGain: 30, manaGain: 15,
  });
  assert.deepEqual(calculatePassiveRegen({ hp: 95, hpMax: 100, mana: 49, manaMax: 50, lastActive: 1 }, 60001), {
    hp: 100, mana: 50, lastActive: 60001, hpGain: 5, manaGain: 1,
  });
});

test("passive recovery does not apply before one minute or when already full", () => {
  assert.equal(calculatePassiveRegen({ hp: 50, mana: 20, lastActive: 1000 }, 60000), null);
  assert.equal(calculatePassiveRegen({ hp: 100, hpMax: 100, mana: 50, manaMax: 50, lastActive: 0 }, 60000), null);
});

function actionFixture({ character, battle = null, now = 180001 }) {
  const refs = {
    characters: { collection: "characters", id: "player" },
    battles: { collection: "battles", id: "player" },
  };
  const writes = [];
  const db = {
    collection: name => ({ doc: uid => ({ collection: name, id: uid }) }),
    runTransaction: fn => fn({
      getAll: async (...requested) => requested.map(ref => {
        const data = ref.collection === "characters" ? character : battle;
        return { exists: !!data, data: () => data };
      }),
      update: (ref, update) => writes.push({ ref, update }),
    }),
  };
  class HttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
  return { run: createPassiveRegenAction({ db, HttpsError, now: () => now }), writes };
}

test("server recovery writes capped vitals and server timestamp atomically", async () => {
  const f = actionFixture({ character: { hp: 50, hpMax: 100, mana: 20, manaMax: 50, lastActive: 1 }, now: 180001 });
  assert.deepEqual(await f.run("player"), { applied: true, hp: 80, mana: 35, hpGain: 30, manaGain: 15, corrected: true });
  assert.deepEqual(f.writes[0].update, { hp: 80, mana: 35, lastActive: 180001 });
});

test("server recovery skips dead characters and active server battles", async () => {
  const dead = actionFixture({ character: { hp: 0, mana: 0, isDead: true, lastActive: 1 } });
  assert.equal((await dead.run("player")).reason, "dead");
  assert.equal(dead.writes.length, 0);
  const fighting = actionFixture({
    character: { hp: 50, mana: 20, hpMax: 100, manaMax: 50, lastActive: 1 },
    battle: { serverOwned: true, status: "active" },
  });
  assert.equal((await fighting.run("player")).reason, "battle");
  assert.equal(fighting.writes.length, 0);
});
