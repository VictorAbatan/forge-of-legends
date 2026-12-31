"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createRaidHandlers } = require("../raidActions");

class TestHttpsError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

function fakeDb(seed) {
  const docs = new Map(Object.entries(seed));
  const ref = (path) => ({ path, get:async () => snap(docs.get(path)), collection:name => ref(`${path}/${name}`) });
  const snap = (value) => ({ exists:value !== undefined, data:() => value });
  return {
    docs,
    collection:name => ({
      doc:id => ref(`${name}/${id}`),
      get:async () => ({ forEach:() => {} }),
    }),
    runTransaction:async callback => callback({
      get:async document => snap(docs.get(document.path)),
      getAll:async (...documents) => documents.map(document => snap(docs.get(document.path))),
      update:(document, value) => docs.set(document.path, { ...docs.get(document.path), ...value }),
      set:(document, value) => docs.set(document.path, value),
    }),
  };
}

test("solo raid start charges 20,000 and saves the state from server character data", async () => {
  const db = fakeDb({
    "characters/u1":{ uid:"u1", name:"Solo", rank:"Follower", gold:25000, stats:{ str:30, int:10, def:10, dex:10 }, hp:100, hpMax:100, mana:30, manaMax:30, inventory:[], equipment:{} },
  });
  const handlers = createRaidHandlers({ db, HttpsError:TestHttpsError });
  const result = await handlers.handle("u1", { action:"startSolo", bossId:"frost_wyrm" });
  assert.equal(result.gold, 5000);
  assert.equal(db.docs.get("characters/u1").gold, 5000);
  assert.equal(db.docs.get("raidSessions/u1").serverOwned, true);
  assert.equal(result.state.party[0].uid, "u1");
});

test("solo raid start refuses insufficient gold without changing the character", async () => {
  const character = { uid:"u1", rank:"Follower", gold:19999, stats:{} };
  const db = fakeDb({ "characters/u1":character });
  const handlers = createRaidHandlers({ db, HttpsError:TestHttpsError });
  await assert.rejects(handlers.handle("u1", { action:"startSolo", bossId:"frost_wyrm" }), { code:"failed-precondition" });
  assert.equal(db.docs.get("characters/u1").gold, 19999);
  assert.equal(db.docs.has("raidSessions/u1"), false);
});

test("solo raid start resumes an active session without charging again", async () => {
  const character = { uid:"u1", name:"Solo", rank:"Follower", gold:5000, stats:{ str:30 }, hp:100, hpMax:100, mana:30, manaMax:30, inventory:[], equipment:{} };
  const state = { status:"active", runId:"existing-run", party:[{ uid:"u1" }] };
  const db = fakeDb({ "characters/u1":character, "raidSessions/u1":{ active:true, serverOwned:true, state } });
  const handlers = createRaidHandlers({ db, HttpsError:TestHttpsError });
  const result = await handlers.handle("u1", { action:"startSolo", bossId:"frost_wyrm" });
  assert.equal(result.resumed, true);
  assert.equal(result.state.runId, "existing-run");
  assert.equal(db.docs.get("characters/u1").gold, 5000);
});
