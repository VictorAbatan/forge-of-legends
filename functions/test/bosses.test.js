"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

test("boss catalog merges active overrides, appends new bosses, and removes inactive ones", async () => {
  const { BOSS_LIST, loadFirestoreBosses } = await import("../../js/bosses.js");
  const collection = (_db, name) => ({ name });
  const getDocs = async ref => {
    assert.equal(ref.name, "bosses");
    return { forEach(callback) {
      callback({ id:"frost_wyrm", data:() => ({ name:"Winter Wyrm", base:{ hp:1800, atk:95, def:55 } }) });
      callback({ id:"abyssal_presbyter", data:() => ({ active:false }) });
      callback({ id:"test_boss", data:() => ({ name:"Test Boss", abilities:["Roar"] }) });
    } };
  };
  await loadFirestoreBosses({ db:{}, getDocs, collection });
  assert.equal(BOSS_LIST.find(boss => boss.id === "frost_wyrm").name, "Winter Wyrm");
  assert.equal(BOSS_LIST.some(boss => boss.id === "abyssal_presbyter"), false);
  assert.equal(BOSS_LIST.find(boss => boss.id === "test_boss").name, "Test Boss");
});
