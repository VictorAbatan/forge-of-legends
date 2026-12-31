"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

test("leader force-end clears raid state for the whole party", async () => {
  const { createRaidLifecycle } = await import("../../js/raidLifecycle.js");
  const originalWindow = global.window;
  const originalDocument = global.document;
  const updates = [];
  const toasts = [];
  const nodes = { "boss-raid-arena":{ style:{} }, "raid-result":{ style:{} }, "raid-log":{ innerHTML:"" } };
  const partyState = { id:"party-1", party:{ leader:"u1" } };
  const guards = { launch:true, suppress:true };
  let raidState = { status:"active" };
  global.window = { showBossSelect:() => {}, showToast:(...args) => toasts.push(args) };
  global.document = { getElementById:id => nodes[id] || null, querySelector:() => null };
  try {
    const lifecycle = createRaidLifecycle({
      partyState, getUid:() => "u1", setRaidState:value => { raidState = value; },
      resetLaunchGuard:() => { guards.launch = false; },
      resetSuppressGuard:() => { guards.suppress = false; },
      suppressNextSnapshot:() => { guards.suppress = true; },
      db:{}, doc:(...args) => args,
      updateDoc:(...args) => { updates.push(args); return Promise.resolve(); },
      raidAction:async (...args) => { updates.push(args); return { cleared:true }; },
    });
    await lifecycle.forceEndRaid();
    assert.equal(raidState, null);
    assert.equal(guards.launch, false);
    assert.equal(guards.suppress, false);
    assert.equal(updates.length, 1);
    assert.deepEqual(updates[0], ["clear", { partyId:"party-1" }]);
    assert.ok(toasts.some(args => args[1] === "success"));
  } finally {
    global.window = originalWindow;
    global.document = originalDocument;
  }
});
