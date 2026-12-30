"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

test("inventory filters items and refreshes the trade view", async () => {
  const { createInventorySystem, renderEquipPanel } = await import("../../js/inventory.js");
  const old = { window: global.window, document: global.document };
  const grid = {}, panel = {};
  let tradeData;
  const character = { equipment: { weapon: "Iron Dagger" }, inventory: [
    { name: "Iron Dagger", qty: 1 }, { name: "Iron", qty: 3 },
  ] };
  global.window = { _charData: character, _allInvItems: character.inventory,
    updateTradeCharData: data => { tradeData = data; } };
  global.document = { getElementById: id => ({ "inventory-grid": grid, "equip-panel": panel })[id],
    querySelectorAll: () => [] };
  try {
    createInventorySystem({
      getItemType: name => name === "Iron Dagger" ? "equipment" : "material",
      getItemIcon: () => "📦", getCharData: () => character,
      itemAction: async () => {}, refreshCharData: async () => {}, syncAllDisplays: () => {},
      logActivity: () => {}, inkConfirm: async () => false,
    });
    window._refreshInvDisplay();
    assert.match(grid.innerHTML, /Iron/);
    assert.doesNotMatch(grid.innerHTML, /Iron Dagger/);
    assert.equal(tradeData.inventory.length, 1);
    window.filterInv({ classList: { add: () => {} } }, "material");
    assert.equal(window._activeInvTab, "material");
    renderEquipPanel(character, { getItemIcon: () => "🗡️", EQUIP_WEAPON_STATS: {}, EQUIP_ARMOR_STATS: {} });
    assert.match(panel.innerHTML, /Iron Dagger/);
  } finally {
    Object.assign(global, old);
  }
});
