"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { applyFaithUpdate } = require("../faithProgression");

class HttpsError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

function fixture(initial) {
  let character = structuredClone(initial);
  let writes = 0;
  let transactions = 0;
  const ref = { uid: "worshipper" };
  const db = {
    collection: () => ({ doc: () => ref }),
    runTransaction: async callback => {
      transactions++;
      return callback({
        get: async () => ({ exists: !!character, data: () => structuredClone(character) }),
        update: (_, updates) => { character = { ...character, ...updates }; writes++; },
      });
    },
  };
  return {
    apply: args => applyFaithUpdate({ db, HttpsError, ...args }),
    read: () => character,
    writes: () => writes,
    transactions: () => transactions,
  };
}

test("faith updates transactionally change only a matching deity's worshipper", async () => {
  const f = fixture({ name: "Aster", deity: "Veil", faithLevel: 12 });
  const result = await f.apply({ targetUid: "worshipper", deityName: "Veil", amount: 8 });
  assert.equal(result.oldFaith, 12);
  assert.equal(result.newFaith, 20);
  assert.equal(f.read().faithLevel, 20);
  assert.equal(f.transactions(), 1);
  assert.equal(f.writes(), 1);
});

test("faith cannot be changed for a player who follows another deity", async () => {
  const f = fixture({ deity: "Freyja", faithLevel: 12 });
  await assert.rejects(f.apply({ targetUid: "worshipper", deityName: "Veil", amount: 8 }), /does not worship your deity/);
  assert.equal(f.read().faithLevel, 12);
  assert.equal(f.writes(), 0);
});

test("faith reductions clamp at zero", async () => {
  const f = fixture({ deity: "Veil", faithLevel: 3 });
  const result = await f.apply({ targetUid: "worshipper", deityName: "Veil", amount: -10 });
  assert.equal(result.newFaith, 0);
  assert.equal(f.read().faithLevel, 0);
});

test("invalid faith amounts and target paths are rejected without writes", async () => {
  const f = fixture({ deity: "Veil", faithLevel: 3 });
  await assert.rejects(f.apply({ targetUid: "worshipper", deityName: "Veil", amount: 0 }), /non-zero whole number/);
  await assert.rejects(f.apply({ targetUid: "worshipper", deityName: "Veil", amount: 1.5 }), /non-zero whole number/);
  await assert.rejects(f.apply({ targetUid: "bad/path", deityName: "Veil", amount: 1 }), /valid worshipper/);
  assert.equal(f.writes(), 0);
});
