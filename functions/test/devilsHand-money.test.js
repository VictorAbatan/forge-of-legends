"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { loanNeeded, debtAfterRefund } = require("../devilsHand");

test("Devil's Hand borrows only the current stake shortfall when gold is negative", () => {
  assert.equal(loanNeeded(100, 50), 50);
  assert.equal(loanNeeded(100, 0), 100);
  assert.equal(loanNeeded(100, -100), 100);
  assert.equal(loanNeeded(100, 150), 0);
});

test("cancelling a stale Devil's Hand table reverses only its recorded loan", () => {
  assert.deepEqual(debtAfterRefund({ debtGold: 300, debtSource: "Devil's Hand" }, 200), {
    debtGold: 100, debtSource: "Devil's Hand",
  });
  assert.deepEqual(debtAfterRefund({ debtGold: 100, debtSource: "Devil's Hand" }, 100), {
    debtGold: 0, debtSource: null,
  });
  assert.deepEqual(debtAfterRefund({ debtGold: 75, debtSource: "Other" }, 0), {
    debtGold: 75, debtSource: "Other",
  });
});
