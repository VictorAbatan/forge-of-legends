'use strict';

const { BATTLE_SKILLS, SKILL_DATA, SKILL_TIERS, applySkill } = require('./battleSkills');
const {
  effectiveMaxHp, effectiveMaxMana, calcCritChance, calcDodgeChance,
  healingReceivedMult, combatRegenAmount, lifestealChance,
} = require('./combatStats');

const RANKS = ['Wanderer','Follower','Disciple','Master','Exalted','Crown','Supreme','Legend','Myth','Eternal'];
const GRADE_STATS = {
  E: { hp:[80,100], atk:[10,12], def:[10,12], dex:[5,8] },
  D: { hp:[280,300], atk:[40,45], def:[40,45], dex:[30,35] },
  C: { hp:[1250,1300], atk:[130,135], def:[130,135], dex:[100,110] },
  B: { hp:[3550,3600], atk:[370,380], def:[370,380], dex:[300,310] },
  A: { hp:[4700,4750], atk:[490,495], def:[490,495], dex:[400,410] },
  S: { hp:[5500,5555], atk:[570,575], def:[570,575], dex:[440,450] },
};

function randInt(range, rng = Math.random) {
  return Math.floor(rng() * (range[1] - range[0] + 1)) + range[0];
}

function allowedSkills(char, stanceIndex = null) {
  const list = BATTLE_SKILLS[char.charClass] || [];
  const rankIdx = Math.max(0, RANKS.indexOf(char.rank || 'Wanderer'));
  if (stanceIndex !== null && stanceIndex !== undefined) {
    const stance = Array.isArray(char.stances) ? char.stances[stanceIndex] : null;
    if (!stance || !Array.isArray(stance.skills)) return new Set();
    const tiers = SKILL_TIERS[char.charClass] || {};
    const tierAllowed = new Set([...(tiers.basic || []), ...(rankIdx >= 1 ? tiers.intermediate || [] : []), ...(rankIdx >= 2 ? tiers.advanced || [] : [])]);
    return new Set(stance.skills.filter(name => tierAllowed.has(name) && list.includes(name)));
  }
  return new Set(list.slice(0, Math.max(2, rankIdx * 2 + 2)));
}

function createMonster({ grade, zoneName, levelBand, stats, names = [], rng = Math.random }) {
  const band = stats || GRADE_STATS[grade] || GRADE_STATS.E;
  const name = names.length ? names[Math.floor(rng() * names.length)] : `${grade}-Grade Monster`;
  const hp = randInt(band.hp, rng);
  return {
    name, grade, zoneName: zoneName || null, levelBand: levelBand || null,
    hp, maxHp: hp,
    atk: randInt(band.atk, rng), def: randInt(band.def, rng), dex: randInt(band.dex, rng),
  };
}

function tickBuffs(state) {
  const updates = {};
  for (const stat of ['str','int','def','dex']) {
    const key = `buff_${stat}`, turnsKey = `${key}_turns`;
    if ((state[key] || 0) > 0) {
      let turns = state[turnsKey] === undefined ? 3 : state[turnsKey];
      turns--;
      updates[turnsKey] = Math.max(0, turns);
      if (turns <= 0) updates[key] = 0;
    }
  }
  return updates;
}

function primaryStat(char, stats) {
  const field = { Warrior:'str', Guardian:'def', Arcanist:'int', Hunter:'dex', Assassin:'dex', Cleric:'int', Summoner:'int' }[char.charClass] || 'str';
  return stats[field] || 10;
}

function resolveTurn({ char, battle, action, skillName, stanceIndex = null, rng = Math.random }) {
  if (!battle || battle.status !== 'active') throw new Error('No active battle.');
  if (!['melee','skill','flee'].includes(action)) throw new Error('Invalid battle action.');
  const stats = require('./combatStats').resolveCombatStats(char);
  const hpMax = effectiveMaxHp(char), manaMax = effectiveMaxMana(char);
  let hp = Math.min(hpMax, Math.max(0, Number(battle.playerHp) || 0));
  let mana = Math.min(manaMax, Math.max(0, Number(battle.playerMana) || 0));
  const monster = { ...battle.monster };
  const updates = {}, log = [];
  if (action === 'flee') return { status:'fled', battle:{ ...battle, status:'fled' }, hp, mana, log:['You fled the battle.'] };

  if (battle.dotActive && battle.dotTurns > 0) {
    const dmg = Math.round((monster.maxHp || monster.hp) * (Number(battle.dotPct) || 0));
    monster.hp = Math.max(0, monster.hp - dmg);
    const turns = battle.dotTurns - 1;
    updates.dotActive = turns > 0; updates.dotTurns = turns;
    log.push(`🩸 ${battle.dotLabel || 'Bleed'}: ${dmg} damage to monster! (${turns} turns left)`);
    if (battle.dotLifesteal) hp = Math.min(hpMax, hp + Math.min(dmg, hpMax - hp));
    if (monster.hp <= 0) return { status:'victory', hp, mana, monster, updates, log, battle:{ ...battle, ...updates, monster, playerHp:hp, playerMana:mana, status:'victory' } };
  }
  if (battle.hotActive && battle.hotTurns > 0) {
    const heal = Math.round(hpMax * battle.hotPct * healingReceivedMult(char));
    hp = Math.min(hpMax, hp + heal);
    const turns = battle.hotTurns - 1;
    updates.hotActive = turns > 0; updates.hotTurns = turns;
    log.push(`💚 Regeneration: +${heal} HP! (${turns} turns left)`);
  }

  const before = monster.hp;
  if (action === 'melee') {
    const defFactor = battle.defBreak ? (1 - (battle.defBreakAmt || 0)) : 1;
    const effectiveDef = Math.floor(monster.def * defFactor);
    let dmg = Math.max(1, Math.round(primaryStat(char, stats) * (1 - effectiveDef / (effectiveDef + 50))));
    if (battle.defBreak) { updates.defBreak = false; updates.defBreakAmt = 0; }
    if (battle.deathMark) { dmg = Math.round(dmg * (1 + (battle.deathMarkBonus || 0.60))); updates.deathMark = false; log.push('☠️ Death Mark triggered!'); }
    monster.hp = Math.max(0, monster.hp - dmg);
    log.push(`⚔️ You attack for ${dmg} damage.`);
  } else {
    if (!allowedSkills(char, stanceIndex).has(skillName) || !SKILL_DATA[skillName]) throw new Error('That skill is not unlocked in the active stance.');
    const skill = SKILL_DATA[skillName];
    if (skill.mana > mana) throw new Error(`Not enough mana for ${skillName}.`);
    mana = Math.max(0, mana - skill.mana);
    const result = applySkill(skillName, hp, mana, hpMax, monster, stats, { ...battle, ...updates }, char);
    hp = result.playerHp; mana = result.playerMana; monster.hp = result.monsterHp;
    Object.assign(updates, result.updates);
    log.push(...result.log);
  }

  const active = { ...battle, ...updates };
  if (monster.hp < before && rng() < lifestealChance(char)) {
    const heal = Math.min(before - monster.hp, hpMax - hp);
    if (heal > 0) { hp += heal; log.push(`🩸 Nibblit siphons ${heal} HP!`); }
  }
  if ((active.summonActive || active.leviathanSummoned) && (active.summonTurns || 0) > 0 && monster.hp > 0) {
    const intStat = Math.round((stats.int || 10) * (1 + (active.buff_int || 0)));
    const dmg = Math.round(intStat * (active.summonDmgPct || 0.40));
    monster.hp = Math.max(0, monster.hp - dmg);
    const turns = active.leviathanSummoned ? active.summonTurns : active.summonTurns - 1;
    updates.summonActive = turns > 0; updates.summonTurns = turns;
    log.push(`🐉 ${active.leviathanSummoned ? 'Leviathan' : 'Summon'} attacks for ${dmg}!`);
  }
  if (monster.hp <= 0) {
    log.push(`💀 ${monster.name} defeated!`);
    return { status:'victory', hp, mana, monster, updates, log, battle:{ ...battle, ...updates, monster, playerHp:hp, playerMana:mana, status:'victory' } };
  }

  if (active.monsterStunned) {
    log.push('💫 Monster is stunned — skips their turn!'); updates.monsterStunned = false;
  } else {
    const mitigated = Math.min(Math.floor((stats.def || 10) * 0.3), Math.floor(monster.atk * 0.75));
    let dmg = Math.max(Math.ceil(monster.atk * 0.25), Math.round((monster.atk - mitigated) / (active.buff_def ? 1 + active.buff_def : 1)));
    if (active.monsterSkillLocked) { dmg = Math.max(1, Math.round(dmg * 0.5)); updates.monsterSkillLocked = false; }
    if (active.shieldPct) { dmg = Math.max(0, dmg - Math.round(dmg * active.shieldPct)); updates.shieldPct = 0; }
    const race = String(char.race || '').toLowerCase();
    if (race.includes('elder dragon')) dmg = Math.round(dmg * 0.8);
    else if (race.includes('dragonborn')) dmg = Math.round(dmg * 0.9);
    if (rng() < calcDodgeChance(stats.dex || 10, monster.dex || 10)) log.push('💨 You dodged the monster\'s attack!');
    else { hp = Math.max(0, hp - dmg); log.push(`👹 Monster attacks for ${dmg}. Your HP: ${hp}`); }
    Object.assign(updates, tickBuffs({ ...active, ...updates }));
  }
  if (hp > 0) {
    const regen = Math.min(combatRegenAmount(char, hpMax), hpMax - hp);
    if (regen > 0) { hp += regen; log.push(`🌿 Spriglet restores ${regen} HP.`); }
  }
  const status = hp <= 0 ? 'defeat' : 'ongoing';
  if (status === 'defeat') log.push('💀 You were defeated!');
  else log.push(`👹 Monster HP: ${monster.hp} / ${monster.maxHp}`);
  const nextBattle = { ...battle, ...updates, monster, playerHp:hp, playerMana:mana, turn:(battle.turn || 1) + 1, status };
  return { status, hp, mana, monster, updates, log, battle:nextBattle };
}

module.exports = { allowedSkills, createMonster, resolveTurn };
