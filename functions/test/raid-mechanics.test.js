"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

test("raid mechanics apply deterministic boss damage and advance defeated leaders", async () => {
  const { createRaidMechanics } = await import("../../js/raidMechanics.js");
  const mechanics = createRaidMechanics({ randInt:() => 0 });
  const state = {
    boss:{ name:"Boss", atk:10, abilities:[] },
    party:[
      { name:"Front", hp:7, def:0, status:"alive" },
      { name:"Next", hp:20, def:0, status:"alive" },
    ],
    leaderIdx:0,
    currentTurnIdx:0,
  };
  const message = mechanics.bossBasicAttack(state);
  assert.match(message, /Front has fallen/);
  assert.equal(state.party[0].status, "defeated");
  assert.equal(state.currentTurnIdx, 1);
});

test("doom tick damages living raid members and reports the event", async () => {
  const { createRaidMechanics } = await import("../../js/raidMechanics.js");
  const mechanics = createRaidMechanics({ randInt:() => 0 });
  const state = {
    boss:{ maxHp:100, _doom:1 },
    party:[{ hp:40, status:"alive" }, { hp:20, status:"defeated" }],
  };
  assert.match(mechanics.tickDoom(state), /DOOM triggers/);
  assert.equal(state.party[0].hp, 15);
  assert.equal(state.party[1].hp, 20);
});
