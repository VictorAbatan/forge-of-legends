"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { sanitizeBestowRequest } = require("../bestowValidation");

class HttpsError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

function sanitize(data) {
  let nextId = 0;
  return sanitizeBestowRequest(data, {
    HttpsError,
    getItemType: name => name === "Canonical Blade" ? "equipment" : "material",
    makeIid: () => `server-iid-${++nextId}`,
  });
}

test("bestow payload normalizes item types and creates server-owned equipment ids", () => {
  const result = sanitize({
    targetUid: "player1",
    gold: 500,
    items: [{ name: "Canonical Blade", type: "material", iid: "forged", qty: 2 }, { name: "Ink of Time", type: "weapon", qty: 3 }],
  });
  assert.equal(result.gold, 500);
  assert.deepEqual(result.items.slice(0, 2).map(item => item.iid), ["server-iid-1", "server-iid-2"]);
  assert.equal(result.items[0].type, "equipment");
  assert.equal(result.items[0].qty, 1);
  assert.equal(result.items[2].type, "material");
  assert.equal(result.items[2].iid, undefined);
});

test("bestow payload rejects malformed recipients, gold, and oversized item quantities", () => {
  assert.throws(() => sanitize({ targetUid: "bad/path" }), /valid recipient/);
  assert.throws(() => sanitize({ targetUid: "player1", gold: -1 }), /whole amount/);
  assert.throws(() => sanitize({ targetUid: "player1", gold: 10_000_001 }), /whole amount/);
  assert.throws(() => sanitize({ targetUid: "player1" }), /Bestow at least one/);
  assert.throws(() => sanitize({ targetUid: "player1", items: [{ name: "Material", qty: 1001 }] }), /quantity/);
  assert.throws(() => sanitize({ targetUid: "player1", items: [{ name: "Canonical Blade", qty: 11 }] }), /Equipment bestowals/);
});
