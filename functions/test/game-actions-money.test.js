"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createGameHandlers } = require("../gameActions");

class TestHttpsError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

function handlersFor(balance, rng = () => 0) {
  const writes = [];
  const db = {
    collection: name => ({ doc: id => ({ name, id }) }),
    runTransaction: fn => fn({
      get: async () => ({ exists: true, data: () => ({ gold: balance }) }),
      update: (_ref, data) => writes.push(data),
    }),
  };
  return { handlers: createGameHandlers({ db, FieldValue: {}, HttpsError: TestHttpsError, rng }), writes };
}

test("house dice accepts whole safe wagers and pays the exact 5x amount", async () => {
  const { handlers, writes } = handlersFor(100, () => 0);
  const result = await handlers.handle("player", { action: "houseDice", bet: 10, pick: 1 });
  assert.equal(result.won, true);
  assert.equal(result.prize, 50);
  assert.equal(result.gold, 140);
  assert.deepEqual(writes, [{ gold: 140 }]);
});

test("house dice rejects fractional, coerced, and unsafe wagers before reading the wallet", async () => {
  const { handlers } = handlersFor(100);
  for (const bet of [1.5, "10", Number.MAX_SAFE_INTEGER]) {
    await assert.rejects(
      handlers.handle("player", { action: "houseDice", bet, pick: 1 }),
      error => error.code === "invalid-argument",
    );
  }
});

test("house dice refuses a payout that would exceed the safe wallet range", async () => {
  const { handlers, writes } = handlersFor(Number.MAX_SAFE_INTEGER, () => 0);
  await assert.rejects(
    handlers.handle("player", { action: "houseDice", bet: 1, pick: 1 }),
    error => error.code === "failed-precondition" && /supported gold range/.test(error.message),
  );
  assert.deepEqual(writes, []);
});
