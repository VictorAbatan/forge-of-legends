"use strict";

const { createRaidMechanics } = require("./raidMechanics");
const { createRaidTurnActions } = require("./raidTurnActions");
const { resolveCombatStats, calcCritChance, lifestealChance, combatRegenAmount, healingReceivedMult } = require("./combatStats");
const { bosses, skills, battleSkills } = require("./raidData.json");

const randInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
const primaryStat = (charClass, fighter) => fighter[({ Warrior:"str", Guardian:"def", Arcanist:"int", Hunter:"dex", Assassin:"dex", Cleric:"int", Summoner:"int" })[charClass] || "str"] || 10;

function buildFighter(c) {
  const stats = resolveCombatStats(c);
  return {
    uid:c.uid, name:c.name || "Unknown", rank:c.rank || "Wanderer", level:c.level || 1,
    charClass:c.charClass || "Warrior", avatarUrl:c.avatarUrl || "", race:c.race || "",
    companion:typeof c.companion === "string" ? c.companion : c.companion?.name || "",
    companionLevel:c.companionLevel || c.companion?.level || 1,
    hp:c.hp ?? stats.maxHp, maxHp:stats.maxHp, mana:c.mana ?? stats.maxMana, maxMana:stats.maxMana,
    str:stats.str,int:stats.int,def:stats.def,dex:stats.dex,status:"alive",
  };
}

function buildRaidState(party, boss) {
  const members = party.map(buildFighter);
  return {
    boss:{ ...boss.base, name:boss.name, id:boss.id, imageUrl:boss.imageUrl || "", icon:boss.icon || "👹", abilities:boss.abilities || [], maxHp:boss.base.hp,
      _iceArmor:0,_doom:0,_shield:0,_reflect:0,_berserked:false },
    party:members, leaderIdx:0, myIdx:0, runId:`${Date.now()}-${Math.random().toString(36).slice(2,10)}`,
    log:[`🛡️ Raid starts! ${members.map(p => p.name).join(", ")} vs ${boss.name}!`],
    status:"active",turn:1,currentTurnIdx:0,
  };
}

function applyRaidTurn(state, character, uid, action, skillName, stanceIndex = null) {
  const index = state.party.findIndex((fighter) => fighter.uid === uid);
  if (index < 0) throw Object.assign(new Error("You are not a fighter in this raid."), { code:"permission-denied" });
  if (state.currentTurnIdx !== index) throw Object.assign(new Error("It is not your turn."), { code:"failed-precondition" });
  if (state.party[index].status === "defeated") throw Object.assign(new Error("You are defeated."), { code:"failed-precondition" });
  if (!['melee','skill'].includes(action)) throw Object.assign(new Error("Invalid raid action."), { code:"invalid-argument" });
  if (action === "skill") {
    const rankIdx = Math.max(0, ["Wanderer","Follower","Disciple","Master","Exalted","Crown","Supreme","Legend","Myth","Eternal"].indexOf(character.rank || "Wanderer"));
    const allowed = (battleSkills[character.charClass] || []).slice(0, Math.max(2, rankIdx * 2 + 2));
    const stance = Number.isInteger(stanceIndex) ? character.stances?.[stanceIndex] : null;
    const available = stance?.skills?.length ? stance.skills.filter((name) => allowed.includes(name)) : allowed;
    if (!available.includes(skillName)) throw Object.assign(new Error("That skill is not available in your active stance."), { code:"permission-denied" });
  }

  let written = null;
  const mechanics = createRaidMechanics({ randInt });
  const handler = createRaidTurnActions({
    getState:() => state, getUid:() => uid, getCharData:() => character,
    getPrimaryStat:primaryStat, randInt, rollCrit:(chance) => ({ isCrit:Math.random() < chance }), calcCritChance,
    skillData:skills, advanceLeader:mechanics.advanceLeader, tickDoom:mechanics.tickDoom,
    bossUseAbility:mechanics.bossUseAbility, bossBasicAttack:mechanics.bossBasicAttack,
    checkPartyDefeated:mechanics.checkPartyDefeated, refreshRaidUI:() => {}, getPartyId:() => "server",
    lifestealChance, combatRegenAmount, healingReceivedMult, db:{}, doc:() => ({}),
    updateDoc:(_ref, value) => { written = value["raid.state"] || value; return Promise.resolve(); },
  });
  handler.doRaidTurn(action, skillName);
  if (Array.isArray(state.log) && state.log.length > 100) state.log = state.log.slice(-100);
  return written || state;
}

module.exports = { bosses, buildFighter, buildRaidState, applyRaidTurn };
