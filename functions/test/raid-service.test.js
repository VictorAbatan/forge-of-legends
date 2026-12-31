"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { bosses, buildRaidState, applyRaidTurn } = require("../raidService");

function fighters() {
  return ["u1","u2","u3"].map((uid, index) => ({
    uid, name:`Fighter ${index + 1}`, charClass:"Warrior", rank:"Follower", level:5,
    stats:{ str:30, int:10, def:10, dex:10 }, hp:100, hpMax:100, mana:40, manaMax:40,
    equipment:{}, inventory:[], stances:[{ name:"Warrior", skills:["Cleave"] }],
  }));
}

test("server raid state is initialized from server character data", () => {
  const state = buildRaidState(fighters(), bosses[0]);
  assert.equal(state.party.length, 3);
  assert.equal(state.boss.id, bosses[0].id);
  assert.equal(state.status, "active");
  assert.ok(state.runId);
});

test("server raid turn changes boss state and advances to the next fighter", () => {
  const party = fighters();
  const state = buildRaidState(party, bosses[0]);
  const next = applyRaidTurn(state, party[0], "u1", "melee", null, 0);
  assert.ok(next.boss.hp < next.boss.maxHp);
  assert.equal(next.currentTurnIdx, 1);
  assert.equal(next.log.length > 1, true);
});

test("server raid turn rejects a fighter who does not own the current turn", () => {
  const party = fighters();
  const state = buildRaidState(party, bosses[0]);
  assert.throws(() => applyRaidTurn(state, party[1], "u2", "melee"), { code:"failed-precondition" });
});

test("server raid turn validates skill against character rank and stance", () => {
  const party = fighters();
  const state = buildRaidState(party, bosses[0]);
  assert.throws(() => applyRaidTurn(state, party[0], "u1", "skill", "War God's Fury", 0), { code:"permission-denied" });
  const next = applyRaidTurn(state, party[0], "u1", "skill", "Cleave", 0);
  assert.equal(next.currentTurnIdx, 1);
});

test("server raid state bounds the persisted combat log", () => {
  const party = fighters();
  const state = buildRaidState(party, bosses[0]);
  state.log = Array(140).fill("old event");
  const next = applyRaidTurn(state, party[0], "u1", "melee");
  assert.equal(next.log.length, 100);
  assert.match(next.log.at(-1), /strikes/);
});
