"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { resolveTurn, characterLocationId, duelContextError, unlockedDuelSkills, resolveDuelStance } = require("../chatDuels");
const { BATTLE_SKILLS } = require("../battleSkills");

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

test("location chat duels require both characters and the request to match their saved location", () => {
  const a = { kingdom: "Frostspire — Gladys Kingdom" };
  const b = { location: "Frostspire — Gladys Kingdom" };
  assert.equal(characterLocationId(a), "frostspire");
  assert.equal(duelContextError(a, b, "rp", "frostspire"), null);
  assert.match(duelContextError(a, { kingdom: "Solmere" }, "rp", "frostspire"), /same location/);
  assert.match(duelContextError(a, b, "rp", "solmere"), /same location/);
});

test("dead characters and invalid duel channels are refused", () => {
  assert.match(duelContextError({ isDead: true }, {}, "general", "global"), /Dead characters/);
  assert.match(duelContextError({}, {}, "direct-message", ""), /valid chat channel/);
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

test("server duel resolver rejects advanced skills forged into a low-rank stance", () => {
  const duel = activeDuel();
  duel.challengerData.rank = "Wanderer";
  duel.challengerSkills = ["Titan Breaker"];
  assert.equal(unlockedDuelSkills(duel.challengerData).has("Titan Breaker"), false);
  assert.throws(() => resolveTurn(duel, "a", "skill", "Titan Breaker"), { code:"permission-denied" });
});

test("server duel stance keeps configured skills that the player's class and rank unlock", () => {
  const stance = resolveDuelStance({ charClass:"Warrior", rank:"Wanderer", stances:[
    { name:"Forged", skills:["Cleave", "Titan Breaker", "Arcane Bolt"] },
  ] }, 0);
  assert.equal(stance.name, "Forged");
  assert.deepEqual(stance.skills, ["Cleave"]);
});

test("server duel resolver makes defense and turn advancement authoritative", () => {
  const duel = activeDuel();
  duel.challengerHp = 100;
  const resolved = resolveTurn(duel, "a", "defend");
  assert.equal(resolved.challengerHp, 150);
  assert.equal(resolved.challengerMana, 70);
  assert.equal(resolved.currentTurnUid, "b");
});

test("every registered chat duel skill resolves on the server", () => {
  for (const [charClass, names] of Object.entries(BATTLE_SKILLS)) for (const name of names) {
    const duel = activeDuel();
    duel.challengerData.charClass = charClass;
    duel.challengerData.rank = "Myth";
    duel.challengerSkills = [name];
    duel.challengerMana = 1000;
    const resolved = resolveTurn(duel, "a", "skill", name);
    assert.equal(resolved.currentTurnUid, "b", `${name} should advance the turn`);
    assert.ok(Number.isFinite(resolved.challengerMana), `${name} should leave a valid mana value`);
    assert.ok(typeof resolved.text === "string" && resolved.text.length > 0, `${name} should produce an event`);
  }
});

test("server resolver carries stun, poison, and skill-lock effects across turns", () => {
  const stunned = activeDuel();
  stunned.challengerSkills = ["War Stomp"];
  const attack = resolveTurn(stunned, "a", "skill", "War Stomp");
  assert.equal(attack.targetState.stunned, true);
  const skipped = resolveTurn({ ...stunned, ...attack }, "b", "stun_skip");
  assert.equal(skipped.targetState.stunned, false);
  assert.equal(skipped.currentTurnUid, "a");

  const poisoned = activeDuel();
  poisoned.challengerSkills = ["Bleeding Edge"];
  const poison = resolveTurn(poisoned, "a", "skill", "Bleeding Edge");
  const before = poison.targetHp;
  const tick = resolveTurn({ ...poisoned, ...poison }, "b", "melee");
  assert.equal(tick.targetHp, before - 75);

  const locked = activeDuel();
  locked.challengerData.charClass = "Guardian";
  locked.challengerSkills = ["Taunting Roar"];
  const lock = resolveTurn(locked, "a", "skill", "Taunting Roar");
  assert.equal(lock.targetState.skillLocked, true);
  const forcedMelee = resolveTurn({ ...locked, ...lock }, "b", "skill", "Fortify");
  assert.equal(forcedMelee.targetMana, locked.targetMana);
  assert.ok(forcedMelee.challengerHp < locked.challengerHp);
  assert.equal(forcedMelee.targetState.skillLocked, false);
});
