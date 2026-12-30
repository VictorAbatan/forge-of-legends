"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

test("stat refresh picks up earned points while preserving unsaved allocations", async () => {
  const { getStatAllocationSync } = await import("../../js/characterProfile.js");
  const base = { str: 10, int: 10, def: 10, dex: 10 };
  const character = { stats: base, statPoints: 3 };
  assert.deepEqual(getStatAllocationSync(character, base, { ...base }), { stats: base, points: 3 });
  assert.equal(getStatAllocationSync(character, base, { ...base, str: 11 }), null);
  assert.equal(getStatAllocationSync({ stats: base, statPoints: 0 }, base, base).points, 0);
});

test("profile renderer updates identity and companion fields", async () => {
  const { renderCharacterProfile } = await import("../../js/characterProfile.js");
  const fields = new Map();
  const buffs = {};
  const art = { style: {} };
  const document = { getElementById: id => ({ "prof-active-buffs": buffs, "prof-deity-art": art })[id] };
  renderCharacterProfile({
    name: "Aster", rank: "Follower", deity: "Veil", location: "Solmere",
    companion: { name: "Whispling" }, companionLevel: 1, companionExp: 1100,
  }, {
    set: (id, value) => fields.set(id, value), classIcon: "C", deityIcon: "D",
    deityArt: { Veil: "veil.jpg" }, getActiveFoodDesc: () => "",
    resolveContinentFromLocation: () => "Western", rankOrder: ["Wanderer", "Follower"], document,
  });
  assert.equal(fields.get("prof-name"), "Aster");
  assert.equal(fields.get("prof-kingdom"), "Solmere — Western");
  assert.equal(fields.get("prof-companion"), "Whispling (Lv.2 — 100/1800 EXP)");
  assert.equal(buffs.textContent, "None");
  assert.equal(art.style.display, "flex");
});
