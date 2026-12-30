"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

test("equipment dialog equips the selected copy and unequips it", async () => {
  const { createEquipmentActions } = await import("../../js/equipment.js");
  const old = { window: global.window, document: global.document };
  const row = { style: {}, focus: () => {} };
  const list = { children: [row] };
  const modal = { style: {} }, button = {}, error = {}, title = {};
  const elements = { "equip-modal": modal, "equip-modal-list": list, "btn-equip-confirm": button,
    "equip-modal-error": error, "equip-modal-title": title };
  const character = { equipment: {}, inventory: [{ name: "Iron Dagger", type: "weapon", iid: "copy1" }] };
  const calls = [];
  global.window = { _charData: character, _allInvItems: character.inventory };
  global.document = { getElementById: id => elements[id] };
  try {
    createEquipmentActions({
      ALL_WEAPON_NAMES: ["Iron Dagger"], ALL_ARMOR_NAMES: [], getItemIcon: () => "🗡️",
      itemAction: async (action, payload) => {
        calls.push({ action, payload });
        return { equipment: { weapon: action === "equip" ? "Iron Dagger" : "", weaponIid: action === "equip" ? "copy1" : "" } };
      },
      renderEquipPanel: () => {}, populateDashboard: () => {}, showToast: () => {},
    });
    window.openEquipModal("weapon");
    row.onclick();
    assert.equal(button.disabled, false);
    await button.onclick();
    assert.equal(character.equipment.weaponIid, "copy1");
    assert.equal(modal.style.display, "none");
    await window.unequipSlot("weapon");
    assert.equal(character.equipment.weapon, "");
    assert.deepEqual(calls.map(c => c.action), ["equip", "unequip"]);
    assert.equal(calls[0].payload.iid, "copy1");
  } finally {
    Object.assign(global, old);
  }
});
