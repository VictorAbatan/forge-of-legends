"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

test("duel and trade routes distinguish global and location chat", async () => {
  const { chatMessagesPath } = await import("../../js/chatRoute.js");
  assert.deepEqual(chatMessagesPath("general", "ignored"), ["general-chat", "global", "messages"]);
  assert.deepEqual(chatMessagesPath("rp", "Solmere"), ["chats", "Solmere", "messages"]);
  assert.equal(chatMessagesPath("rp", ""), null);
});

test("duel actions use their stat and corresponding buffs", async () => {
  const { resolveDuelAttackStat } = await import("../../js/duelStats.js");
  const fighter = { charClass: "Guardian", str: 12, int: 20, def: 30, dex: 8 };
  assert.equal(resolveDuelAttackStat(fighter, null), 30);
  assert.equal(resolveDuelAttackStat(fighter, "int", { buff_int: 0.5, buff_def: 1 }), 30);
  assert.equal(resolveDuelAttackStat(fighter, "def", { buff_def: 0.2 }), 36);
  assert.equal(resolveDuelAttackStat({ charClass: "Warrior", str: 0 }, null), 0);
});

test("duels preserve a chosen stance and provide unlocked skills without one", async () => {
  const { resolveDuelStance } = await import("../../js/duelStats.js");
  const trees = { Guardian: { basic: [{ name: "Basic" }], intermediate: [{ name: "Intermediate" }], advanced: [{ name: "Advanced" }] } };
  const character = { charClass: "Guardian", rank: "Follower", stances: [{ name: "Chosen", skills: ["Basic"] }] };
  assert.equal(resolveDuelStance(character, 0, trees).name, "Chosen");
  assert.deepEqual(resolveDuelStance({ ...character, stances: [] }, 0, trees).skills, ["Basic", "Intermediate"]);
});
