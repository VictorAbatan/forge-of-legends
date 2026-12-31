"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

test("raid skill menu renders affordable skills and dispatches selection", async () => {
  const { createRaidSkillMenu } = await import("../../js/raidSkillMenu.js");
  const originalWindow = global.window;
  let selected = null;
  const handlers = {};
  const item = { dataset:{ skill:"Strike" }, addEventListener:(name, fn) => { handlers[name] = fn; } };
  const list = { innerHTML:"", querySelectorAll:() => [item] };
  global.window = { _activeStanceIdx:null };
  try {
    const menu = createRaidSkillMenu({
      getRaidState:() => ({ myIdx:0, party:[{ uid:"u1", mana:5 }] }),
      getUid:() => "u1",
      getCharData:() => ({ rank:"Wanderer", charClass:"Warrior", mana:5 }),
      battleSkills:{ Warrior:["Strike", "Heavy Strike"] },
      skillData:{ Strike:{ mana:4, type:"damage" }, "Heavy Strike":{ mana:8, type:"damage" } },
      getStances:() => [],
    });
    menu.fill(list, skill => { selected = skill; }, 5);
    assert.match(list.innerHTML, /Strike/);
    assert.match(list.innerHTML, /data-usable="false"/);
    handlers.click();
    assert.equal(selected, "Strike");
  } finally {
    global.window = originalWindow;
  }
});
