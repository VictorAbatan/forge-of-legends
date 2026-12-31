"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

test("party leader starts a raid through the shared party document", async () => {
  const { createRaidSetup } = await import("../../js/raidSetup.js");
  const originalWindow = global.window;
  const actions = [];
  const loaders = [];
  const partyState = {
    id:"party-1",
    party:{ leader:"u1", members:[{ uid:"u1" }, { uid:"u2" }, { uid:"u3" }] },
  };
  global.window = { showToast:() => {}, _charData:{ uid:"u1", rank:"Wanderer", gold:0 } };
  try {
    const setup = createRaidSetup({
      partyState,
      getUid:() => "u1",
      getCharData:() => global.window._charData,
      bossList:[{ id:"boss-1", name:"Boss One" }],
      canSoloBoss:() => false,
      isValidParty:party => party.length >= 3,
      getRankIdx:() => 0,
      gameAction:async () => ({}),
      raidAction:async (...args) => { actions.push(args); return { state:{ status:"active" } }; },
      updateDoc:(...args) => { updates.push(args); return Promise.resolve(); },
      doc:(...args) => args,
      db:{},
      showPartyLoader:type => loaders.push(type),
    });
    setup.tryStartBossRaid("boss-1");
    await Promise.resolve();
    assert.equal(loaders[0], "raid");
    assert.deepEqual(actions, [["start", { partyId:"party-1", bossId:"boss-1" }]]);
  } finally {
    global.window = originalWindow;
  }
});
