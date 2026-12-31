"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { raidClaimDenial } = require("../raidRewardClaims");

const base = { runClaimed: false, lastRunId: "newer-run", requestedRunId: "older-run", lastAt: 0, now: 600000, minGapMs: 180000 };

test("a previously claimed raid run stays blocked after newer runs", () => {
  assert.equal(raidClaimDenial({ ...base, runClaimed: true }), "already-exists");
});

test("legacy most-recent run marker still blocks the same run", () => {
  assert.equal(raidClaimDenial({ ...base, lastRunId: "older-run" }), "already-exists");
});

test("the existing per-player cooldown remains enforced", () => {
  assert.equal(raidClaimDenial({ ...base, lastAt: 590000 }), "resource-exhausted");
});

test("a new run after the cooldown may be paid", () => {
  assert.equal(raidClaimDenial(base), null);
});
