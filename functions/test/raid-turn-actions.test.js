"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

test("active raid turn applies melee and persists shared state", async () => {
  const { createRaidTurnActions } = await import("../../js/raidTurnActions.js");
  const state = {
    status:"active", myIdx:0, currentTurnIdx:0, turn:1, log:[],
    boss:{ name:"Boss", hp:1000, maxHp:1000, def:10, atk:1, _reflect:0 },
    party:[{ uid:"u1", name:"Fighter", charClass:"Warrior", hp:100, maxHp:100, mana:20, maxMana:20, str:20, dex:5, int:5, def:5, status:"alive" }],
  };
  const writes = [];
  const actions = createRaidTurnActions({
    getState:() => state, getUid:() => "u1", getCharData:() => ({ str:20 }),
    getPrimaryStat:() => 20, randInt:() => 0, rollCrit:() => ({ isCrit:false }), calcCritChance:() => 0,
    skillData:{}, advanceLeader:() => {}, tickDoom:() => null,
    bossUseAbility:() => "ability", bossBasicAttack:() => "boss hit", checkPartyDefeated:() => {},
    refreshRaidUI:() => {}, getPartyId:() => "party-1", lifestealChance:() => 0,
    combatRegenAmount:() => 0, healingReceivedMult:() => 1,
    db:{}, doc:(...args) => args, updateDoc:(...args) => { writes.push(args); return Promise.resolve(); },
  });
  actions.doRaidTurn("melee");
  assert.ok(state.boss.hp < 1000);
  assert.equal(state.party[0].status, "alive");
  assert.equal(writes.length, 1);
  assert.equal(writes[0][0][2], "party-1");
});
