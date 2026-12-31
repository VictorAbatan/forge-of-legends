"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { resolveTurn } = require("../chatDuels");

function activeDuel() {
  const fighter = (uid, name, charClass) => ({ uid, name, charClass, rank:"Follower", level:5, maxHp:500, maxMana:100, str:30, int:15, def:20, dex:15, race:"", companionName:"", companionLevel:1 });
  return { status:"active", challengerId:"a", targetId:"b", challengerName:"A", targetName:"B", challengerData:fighter("a","A","Warrior"), targetData:fighter("b","B","Guardian"), challengerHp:300, targetHp:300, challengerMana:50, targetMana:50, challengerSkills:["Battle Cry"], targetSkills:["Fortify"], round:1, currentTurnUid:"a" };
}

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

test("server duel resolver applies only the active player's allowed skill", () => {
  const duel = activeDuel();
  const resolved = resolveTurn(duel, "a", "skill", "Battle Cry");
  assert.equal(resolved.challengerState.buff_str, 0.2);
  assert.equal(resolved.challengerMana, 40);
  assert.equal(resolved.currentTurnUid, "b");
  assert.throws(() => resolveTurn(duel, "a", "skill", "Fortify"), { code:"permission-denied" });
});

test("server duel resolver makes defense and turn advancement authoritative", () => {
  const duel = activeDuel();
  duel.challengerHp = 100;
  const resolved = resolveTurn(duel, "a", "defend");
  assert.equal(resolved.challengerHp, 150);
  assert.equal(resolved.challengerMana, 70);
  assert.equal(resolved.currentTurnUid, "b");
});
