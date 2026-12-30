"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

test("quest system loads stories and saves daily progress through its interface", async () => {
  const { createQuestSystem } = await import("../../js/quests.js");
  const old = { window: global.window, document: global.document, localStorage: global.localStorage };
  const writes = [];
  let unsubscribed = 0;
  global.window = {};
  global.document = { getElementById: () => null, querySelector: () => null };
  global.localStorage = { getItem: () => null, setItem: () => {} };
  try {
    const story = { id: "story1", data: () => ({ title: "A journey", reward: { exp: 10 } }) };
    const snap = { docs: [story], forEach: fn => [story].forEach(fn), docChanges: () => [] };
    const system = createQuestSystem({
      db: {}, collection: (_, name) => name, query: q => q, where: () => {}, orderBy: () => {},
      limit: () => {}, onSnapshot: (_, next) => { next(snap); return () => { unsubscribed++; }; },
      addDoc: async () => {}, serverTimestamp: () => 0, getDocs: async () => snap,
      doc: (_, name, uid) => ({ name, uid }), updateDoc: async () => {},
      getDoc: async ref => ref.name === "dailyQuests"
        ? { exists: () => true, data: () => ({ date: new Date().toISOString().slice(0, 10), storyProgress: { story1: { count: 2, locations: [] } } }) }
        : { exists: () => false },
      setDoc: async (ref, data) => { writes.push({ ref, data }); },
      getUid: () => "player", getCharData: () => ({ rank: "Wanderer" }),
      claimQuestSubmission: async () => {}, questClaimCall: async () => {},
      finishRewardLocal: async () => {}, logActivity: () => {},
    });
    await system.loadPublicStoryQuests();
    await system.loadPublicStoryQuests();
    assert.equal(unsubscribed, 1);
    assert.ok(window._knownStoryQuestIds.has("story1"));
    await system.loadQuestProgress();
    assert.ok(writes.at(-1).data.progress.story1);
    await system.incrementQuest("kill", 1);
    assert.equal(window._questProgress.hunter, 1);
    assert.equal(window._questProgress.slayer, 1);
    assert.equal(writes.at(-1).ref.name, "storyQuestProgress");
    assert.ok(writes.at(-1).data.progress.story1);
  } finally {
    Object.assign(global, old);
  }
});
