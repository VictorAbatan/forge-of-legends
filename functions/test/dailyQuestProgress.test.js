"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createDailyQuestProgress, dailyDateKey } = require("../dailyQuestProgress");

test("daily progress counts only server supplied actions and caps at each target", async () => {
  const docs = new Map();
  const db = { collection: () => ({ doc: uid => ({ uid }) }) };
  const bump = createDailyQuestProgress({ db });
  const tx = {
    get: async ref => ({ exists: docs.has(ref.uid), data: () => docs.get(ref.uid) }),
    set: (ref, data) => docs.set(ref.uid, data),
  };
  const now = Date.UTC(2026, 11, 30, 12);

  await bump(tx, "p1", { hunter: 25, slayer: 1, invalid: 100, explorer: "Westreach" }, now);
  await bump(tx, "p1", { slayer: 2, explorer: "Westreach" }, now);
  assert.deepEqual(docs.get("p1"), {
    date: "2026-12-30",
    progress: { hunter: 20, slayer: 3, explorer: ["Westreach"] },
  });
});

test("daily progress rolls over by UTC day", async () => {
  const docs = new Map();
  const db = { collection: () => ({ doc: uid => ({ uid }) }) };
  const bump = createDailyQuestProgress({ db });
  const tx = {
    get: async ref => ({ exists: docs.has(ref.uid), data: () => docs.get(ref.uid) }),
    set: (ref, data) => docs.set(ref.uid, data),
  };
  const yesterday = Date.UTC(2026, 11, 30, 23, 59);
  const today = yesterday + 2 * 60 * 1000;

  await bump(tx, "p1", { hunter: 19 }, yesterday);
  await bump(tx, "p1", { gatherer: 2 }, today);
  assert.equal(dailyDateKey(today), "2026-12-31");
  assert.deepEqual(docs.get("p1"), { date: "2026-12-31", progress: { gatherer: 2 } });
});
