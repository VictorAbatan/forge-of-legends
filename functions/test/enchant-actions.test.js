"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createEnchantActions } = require("../enchantActions");

class HttpsError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

function fixture({ item, runestones, gold = 10000, rng = () => 0 }) {
  const enchant = createEnchantActions({ HttpsError, rng, gradeForName: name => ({ "E Blade": "E", "S Blade": "S" })[name] || "E" });
  const grade = item.grade || ({ "E Blade": "E", "S Blade": "S" }[item.name.replace(/\s*\+\d+$/, "")] || "E");
  const char = { gold, inventory: [{ type: "weapon", ...structuredClone(item) }, { name: `${grade}-grade Runestone`, qty: runestones }] };
  return { attempt: data => enchant(char, data), char };
}

test("enchantment uses the owned item grade and level, ignoring spoofed client values", () => {
  const f = fixture({ item: { iid: "gear1", name: "S Blade +2", grade: "S", enchantLevel: 2 }, runestones: 10 });
  const { updates, result } = f.attempt({ iid: "gear1", itemGrade: "E", currentEnchantLevel: 0, itemName: "Fake +0" });
  assert.equal(result.successRate, 30);
  assert.equal(result.newEnchantLevel, 3);
  assert.equal(result.item.name, "S Blade +3");
  assert.equal(updates.gold, 8500);
  assert.equal(updates.inventory.some(item => item.name === "S-grade Runestone"), false);
});

test("legacy gear resolves its grade from the canonical recipe name", () => {
  const f = fixture({ item: { iid: "gear2", name: "S Blade +1", enchantLevel: 1 }, runestones: 8 });
  const { result } = f.attempt({ iid: "gear2", itemGrade: "E", currentEnchantLevel: 0 });
  assert.equal(result.successRate, 50);
  assert.equal(result.item.grade, "S");
  assert.equal(result.item.enchantLevel, 2);
});

test("maximum level and invalid levels are rejected without changing inventory", () => {
  const maxed = fixture({ item: { iid: "gear3", name: "E Blade +5", enchantLevel: 5 }, runestones: 20 });
  assert.throws(() => maxed.attempt({ iid: "gear3", currentEnchantLevel: 0 }), /maximum enchant level/);
  const invalid = fixture({ item: { iid: "gear4", name: "E Blade", enchantLevel: 5.5 }, runestones: 20 });
  assert.throws(() => invalid.attempt({ iid: "gear4" }), /level is invalid/);
});

test("the owned iid is required and must resolve to an inventory item", () => {
  const f = fixture({ item: { iid: "gear5", name: "E Blade" }, runestones: 2 });
  assert.throws(() => f.attempt({ iid: "missing" }), /Item not found/);
  assert.throws(() => f.attempt({ itemGrade: "S" }), /item id is required/);
});
