"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

test("market loads listings and cancels through the existing interface", async () => {
  const { createMarketSystem } = await import("../../js/market.js");
  const old = { window: global.window, document: global.document, confirm: global.confirm };
  const container = {};
  let refreshes = 0, reads = 0, renders = 0, calls = [];
  global.window = { showToast: () => {} };
  global.document = { getElementById: id => id === "sell-item-select" ? { dataset: { sortSearch: "1" } }
    : id === "player-listings" ? container : null };
  global.confirm = () => true;
  try {
    const listing = { itemName: "Iron", qty: 2, pricePerUnit: 75, listedAt: { toMillis: () => 10 } };
    const system = createMarketSystem({
      db: {}, collection: () => ({}), query: (...args) => args, orderBy: () => {}, where: () => {},
      limit: () => {}, getDocs: async () => { reads++; return { docs: [{ id: "l1", data: () => listing }] }; },
      httpsCallable: (_, name) => async payload => { calls.push({ name, payload }); return { data: { returned: 2 } }; },
      getFunctionsInstance: () => ({}), getUid: () => "player", getCharData: () => ({ inventory: [] }),
      isAutoBattleRunning: () => false, getItemType: () => "material", getItemIcon: () => "",
      EQUIP_WEAPON_STATS: {}, EQUIP_ARMOR_STATS: {}, ALL_WEAPON_NAMES: [], ALL_ARMOR_NAMES: [],
      refreshCharData: async () => { refreshes++; }, syncAllDisplays: () => {},
      incrementQuest: async () => {}, logActivity: () => {}, openBuyModal: () => {},
    });
    window.renderPlayerMarketListings = () => { renders++; };
    await system.loadPlayerListings();
    assert.equal(window._allMarketListings.length, 1);
    assert.equal(window._myMarketListings[0].id, "l1");
    assert.deepEqual(window._getListingBracket({ name: "Iron" }), { minP: 50, maxP: 100, blocked: false });
    await window._cancelListing("l1");
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(calls, [{ name: "cancelListing", payload: { listingId: "l1" } }]);
    assert.equal(refreshes, 1);
    assert.equal(reads, 4);
    assert.equal(renders, 2);
  } finally {
    Object.assign(global, old);
  }
});
