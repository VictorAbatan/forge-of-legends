"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { RANK_ORDER, calcXpMax, processExp, levelBonuses, ascensionProgress } = require("../progression");
const rewards = require("../rewardTables");

test("every rank has a finite base and level thresholds reset within rank", () => {
  const bases = [100, 150, 225, 340, 500, 750, 1100, 1600, 2300, 3200];
  RANK_ORDER.forEach((rank, i) => {
    assert.equal(calcXpMax(i, i * 100 + 1), bases[i], rank);
    assert.ok(Number.isFinite(calcXpMax(i, i * 100 + 100)), rank);
  });
});

test("multiple levels award bonuses for every level gained", () => {
  const px = processExp(0, 100, 1, "Wanderer", 500);
  assert.equal(px.newLevel, 5);
  assert.deepEqual(levelBonuses({ level: 1, hpMax: 110, manaMax: 55, statPoints: 20 }, px.newLevel),
    { hpMax: 150, manaMax: 75, statPoints: 32 });
  assert.deepEqual(levelBonuses({ level: 5 }, 5), {});
});

test("rank cap holds the full bar and reports overflow", () => {
  const px = processExp(90, 100, 100, "Wanderer", 30);
  assert.equal(px.newLevel, 100);
  assert.equal(px.newXp, 100);
  assert.equal(px.xpOverflow, 20);
  assert.equal(processExp(100, 100, 100, "Wanderer", 30).xpOverflow, 30);
});

test("ascension applies banked XP and rewards extra levels", () => {
  const out = ascensionProgress({ rank: "Wanderer", level: 100, pendingRankXp: 150,
    hpMax: 1100, manaMax: 550, statPoints: 10 });
  assert.equal(out.rank, "Follower");
  assert.equal(out.level, 102);
  assert.equal(out.xp, 0);
  assert.equal(out.xpMax, 165);
  assert.equal(out.hpMax, 1260);
  assert.equal(out.manaMax, 630);
  assert.equal(out.statPoints, 38);
  assert.equal(out.pendingRankXp, 0);
});

test("legacy ascension starts with zero XP when no overflow was saved", () => {
  const out = ascensionProgress({ rank: "Wanderer", level: 100 });
  assert.equal(out.level, 101);
  assert.equal(out.xp, 0);
  assert.equal(out.xpMax, 150);
  assert.throws(() => ascensionProgress({ rank: "Eternal" }));
});

test("reward tables use the shared progression calculation", () => {
  assert.equal(rewards.processExp, processExp);
});
