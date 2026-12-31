"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

test("raid view renders live HP, party rows, and current-turn controls", async () => {
  const { createRaidView } = await import("../../js/raidView.js");
  const originalDocument = global.document;
  const nodes = {
    "raid-boss-hp-text":{ textContent:"" },
    "raid-boss-hp-fill":{ style:{} },
    "raid-party-rows":{ innerHTML:"" },
    "raid-log":{ innerHTML:"", scrollTop:0, scrollHeight:12 },
    "raid-turn-actions":{ style:{} },
    "raid-waiting-msg":{ style:{} },
    "raid-force-end-btn":{ style:{} },
  };
  const state = {
    boss:{ hp:50, maxHp:100 },
    party:[{ uid:"u1", name:"Fighter", hp:30, maxHp:40, mana:8, maxMana:10, status:"alive" }],
    currentTurnIdx:0,
    myIdx:0,
    status:"active",
    log:["Raid begins"],
  };
  global.document = { getElementById:id => nodes[id] || null };
  try {
    const view = createRaidView({
      getRaidState:() => state,
      getUid:() => "u1",
      getParty:() => ({ leader:"u1" }),
      clearBattleStatus:() => {},
      showRaidResult:() => {},
    });
    view.refreshRaidUI();
    assert.equal(nodes["raid-boss-hp-text"].textContent, "50 / 100");
    assert.match(nodes["raid-party-rows"].innerHTML, /Fighter/);
    assert.equal(nodes["raid-turn-actions"].style.display, "flex");
    assert.equal(nodes["raid-waiting-msg"].style.display, "none");
    assert.equal(nodes["raid-force-end-btn"].style.display, "inline-block");
  } finally {
    global.document = originalDocument;
  }
});
