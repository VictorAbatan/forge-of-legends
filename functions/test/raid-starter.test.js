"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

test("raid starter applies saved turn order and builds a shared raid state", async () => {
  const { createRaidStarter } = await import("../../js/raidStarter.js");
  const partyState = { party:{ memberOrder:["u2", "u1"] } };
  const changes = [];
  let raidState = null;
  let shown = false;
  const starter = createRaidStarter({
    partyState,
    getUid:() => "u2",
    bossList:[{ id:"boss-1", name:"Boss One", base:{ hp:500, atk:20, def:10 }, abilities:[] }],
    resolveCombatStats:char => ({ str:char.str, int:char.int, def:char.def, dex:char.dex, maxHp:100, maxMana:30 }),
    setBattleMode:mode => changes.push(mode),
    setRaidState:state => { raidState = state; },
    showArena:() => { shown = true; },
  });
  starter.startBossRaid([
    { uid:"u1", name:"First", str:10 },
    { uid:"u2", name:"Second", str:20 },
  ]);
  assert.deepEqual(changes, ["boss"]);
  assert.deepEqual(raidState.party.map(member => member.uid), ["u2", "u1"]);
  assert.equal(raidState.myIdx, 0);
  assert.equal(raidState.boss.maxHp, 500);
  assert.equal(raidState.status, "active");
  assert.equal(shown, true);
});
