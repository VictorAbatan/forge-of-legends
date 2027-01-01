"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { payFleeFee } = require("../battleEconomy");

test("flee fee charges at most the current nonnegative gold balance", () => {
  assert.deepEqual(payFleeFee(100, 10), { gold: 90, paid: 10 });
  assert.deepEqual(payFleeFee(4, 10), { gold: 0, paid: 4 });
  assert.deepEqual(payFleeFee(-20, 10), { gold: 0, paid: 0 });
});
