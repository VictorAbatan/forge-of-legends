"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

test("raid victory claims server rewards and updates the local character", async () => {
  const { createRaidRewards } = await import("../../js/raidRewards.js");
  const originalWindow = global.window;
  const originalDocument = global.document;
  const originalStorage = global.localStorage;
  const stored = new Map();
  const char = { uid:"u1", gold:20, level:2 };
  const nodes = {
    "raid-skill-menu":{ style:{} },
    "raid-turn-actions":{ style:{} },
    "raid-waiting-msg":{ style:{} },
    "raid-result":{ style:{} },
    "raid-result-icon":{ textContent:"" },
    "raid-result-title":{ textContent:"" },
    "raid-result-log":{ innerHTML:"" },
  };
  let claims = 0;
  global.window = { showToast:() => {} };
  global.document = { getElementById:id => nodes[id] || null };
  global.localStorage = { getItem:key => stored.get(key) || null, setItem:(key,value) => stored.set(key,value), removeItem:key => stored.delete(key) };
  try {
    const rewards = createRaidRewards({
      getRaidState:() => ({ status:"victory", runId:"run-1", boss:{ id:"boss-1", name:"Boss One" }, log:[] }),
      getUid:() => "u1", getCharData:() => char, getPartyId:() => "party-1",
      claimReward:async (partyId, runId) => {
        assert.equal(partyId, "party-1");
        assert.equal(runId, "run-1");
        claims++;
        return { gold:350, expGain:400, px:{ leveledUp:false }, local:{ gold:370 } };
      },
      applyKillRewardLocal:result => Object.assign(char, result.local),
      setBalance:() => {}, displayLevel:level => level,
    });
    rewards.showRaidResult();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(claims, 1);
    assert.equal(char.gold, 370);
    assert.match(nodes["raid-result-log"].innerHTML, /earned 350 gold and 400 EXP/);
    rewards.showRaidResult();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(claims, 1);
  } finally {
    global.window = originalWindow;
    global.document = originalDocument;
    if (originalStorage === undefined) delete global.localStorage;
    else global.localStorage = originalStorage;
  }
});
