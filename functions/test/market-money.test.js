"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { marketPurchaseTotal } = require("../marketMoney");
const fail = (code, message) => Object.assign(new Error(message), { code });

test("market purchase total uses validated integer price and quantity", () => {
  assert.equal(marketPurchaseTotal({ pricePerUnit: 125, qty: 20 }, 4, fail), 500);
});

test("market purchase rejects malformed stored legacy prices before settlement", () => {
  for (const listing of [
    { pricePerUnit: -1, qty: 10 },
    { pricePerUnit: 0, qty: 10 },
    { pricePerUnit: 1.5, qty: 10 },
    { pricePerUnit: 1000000001, qty: 10 },
    { pricePerUnit: 100, qty: -1 },
    { pricePerUnit: 100, qty: 100001 },
  ]) {
    assert.throws(() => marketPurchaseTotal(listing, 1, fail), { code: "failed-precondition" });
  }
  assert.throws(() => marketPurchaseTotal({ pricePerUnit: 100, qty: 2 }, 3, fail), { code: "failed-precondition" });
});
