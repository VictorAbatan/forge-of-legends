"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

test("consumables reconcile the local battle inventory and update quest progress", async () => {
  const { createConsumableActions } = await import("../../js/consumables.js");
  const old = { window: global.window, document: global.document };
  const character = { inventory: [{ name: "Minor HP Potion", qty: 2 }] };
  const events = [];
  global.window = { showToast: () => {}, _refreshInvDisplay: () => events.push("refresh") };
  global.document = { getElementById: () => ({ style: { display: "block" } }) };
  try {
    createConsumableActions({
      getCharData: () => character, isAutoBattleRunning: () => true,
      itemAction: async (action, payload) => {
        assert.equal(action, "useItem");
        assert.equal(payload.name, "Minor HP Potion");
        return { effect: "hp", applied: 10, pct: 0.1 };
      },
      inkConfirm: async () => true, refreshCharData: async () => {},
      syncAllDisplays: () => events.push("sync"), logActivity: () => {},
      incrementQuest: async kind => events.push(kind), renderBattlePotionStrip: () => events.push("strip"),
    });
    await window.useItem("Minor HP Potion", "potion");
    assert.equal(character.inventory[0].qty, 1);
    assert.equal(window._allInvItems, character.inventory);
    assert.deepEqual(events, ["sync", "refresh", "potion", "strip"]);
  } finally {
    Object.assign(global, old);
  }
});

test("consumable errors marked for resync refresh the inventory", async () => {
  const { createConsumableActions } = await import("../../js/consumables.js");
  const old = { window: global.window, document: global.document };
  let refreshed = 0, notified = "";
  global.window = { showToast: message => { notified = message; }, _refreshInvDisplay: () => { refreshed++; } };
  global.document = {};
  try {
    createConsumableActions({
      getCharData: () => ({ inventory: [{ name: "Minor HP Potion", qty: 1 }] }),
      isAutoBattleRunning: () => false,
      itemAction: async () => { throw Object.assign(new Error("Item unavailable"), { userAbort: true }); },
      refreshCharData: async () => { refreshed++; },
    });
    await window.useItem("Minor HP Potion", "potion");
    assert.equal(notified, "Item unavailable");
    assert.equal(refreshed, 2);
  } finally {
    Object.assign(global, old);
  }
});
