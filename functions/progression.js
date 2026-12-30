"use strict";

const RANK_ORDER = ["Wanderer","Follower","Disciple","Master","Exalted","Crown","Supreme","Legend","Myth","Eternal"];
const RANK_BASE_EXP = [100, 150, 225, 340, 500, 750, 1100, 1600, 2300, 3200];
const calcXpMax = (rankIdx, level) =>
  Math.round(RANK_BASE_EXP[rankIdx] * Math.pow(1.10, Math.max(0, ((level - 1) % 100))));

function processExp(xp, xpMax, level, rank, gain) {
  const rankIdx = Math.max(0, RANK_ORDER.indexOf(rank));
  let newXp = xp + gain, newLevel = level, newXpMax = xpMax;
  const cap = (rankIdx + 1) * 100;
  let xpOverflow = 0;
  while (newXp >= newXpMax) {
    if (newLevel >= cap) {
      xpOverflow = newXp - newXpMax;
      newXp = newXpMax;
      break;
    }
    newXp -= newXpMax;
    newLevel++;
    newXpMax = calcXpMax(rankIdx, newLevel);
  }
  return { newXp, newLevel, newRank: rank, newXpMax, leveledUp: newLevel > level, xpOverflow };
}

function levelBonuses(char, newLevel) {
  const levels = Math.max(0, newLevel - (Number(char.level) || 1));
  if (!levels) return {};
  return {
    hpMax: (Number(char.hpMax) || 100) + levels * 10,
    manaMax: (Number(char.manaMax) || 50) + levels * 5,
    statPoints: (Number(char.statPoints) || 0) + levels * 3,
  };
}

// Carry overflow into the next rank only after the player chooses to ascend.
function ascensionProgress(char) {
  const rankIdx = RANK_ORDER.indexOf(char.rank || "Wanderer");
  if (rankIdx < 0 || rankIdx >= RANK_ORDER.length - 1) throw new Error("Invalid next rank.");
  const rank = RANK_ORDER[rankIdx + 1];
  const level = (rankIdx + 1) * 100 + 1;
  const carry = Math.max(0, Number(char.pendingRankXp) || 0);
  const px = processExp(0, calcXpMax(rankIdx + 1, level), level, rank, carry);
  const bonusLevels = px.newLevel - level;
  return {
    rank, level: px.newLevel, xp: px.newXp, xpMax: px.newXpMax,
    pendingRankXp: rankIdx + 1 < RANK_ORDER.length - 1 ? px.xpOverflow : 0,
    hpMax: (Number(char.hpMax) || 100) + 150 + bonusLevels * 10,
    manaMax: (Number(char.manaMax) || 50) + 75 + bonusLevels * 5,
    statPoints: (Number(char.statPoints) || 0) + 25 + bonusLevels * 3,
  };
}

module.exports = { RANK_ORDER, calcXpMax, processExp, levelBonuses, ascensionProgress };
