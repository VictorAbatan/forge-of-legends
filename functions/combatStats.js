"use strict";
// GENERATED FILE — do not edit by hand.
// Source: js/combat-stats.js   Regenerate: node tools/gen-combat-stats.js js/combat-stats.js functions/combatStats.js
// (CommonJS twin of the browser module, so Cloud Functions use the very same equipment tables and formulas.)
// ═══════════════════════════════════════════════════
//  FORGE OF LEGENDS — shared combat stat rules
//  js/combat-stats.js
//
//  The SINGLE source of truth for how a character's combat numbers are worked out.
//  dashboard.js (farming, auto-battle, boss raids, PvP) and duel.js (chat duels)
//  both import from here. They used to each keep their own copy of the equipment
//  tables and their own stat resolver, which drifted: duels ignored food buffs and
//  companion bonuses, never saw race/companion for crit, and armor HP only counted
//  on one screen. Change a rule HERE and every mode follows.
//
//  This file has no Firebase / DOM dependencies on purpose.
// ═══════════════════════════════════════════════════

// Armor HP (the `hp` key on armor below) adds to max HP everywhere — battles,
// regen caps, potions, duels, the sidebar. Set to false to make armor HP
// cosmetic again; this one switch controls every screen.
const ARMOR_HP_COUNTS = true;

// ── Equipment stat tables ──────────────────────────
const EQUIP_WEAPON_STATS = {
  // E-GRADE
  "Rusted Greatsword":{str:7}, "Crude Bow":{dex:6}, "Iron Dagger":{dex:5}, "Apprentice Wand":{int:8},
  "Shortblade":{str:6}, "Bone Mace":{str:7}, "Hunter Knife":{dex:6}, "Quartz Rod":{int:9},
  "Tin Blade":{str:5}, "Feather Knife":{dex:6},
  // D-GRADE
  "Obsidian Greatsword":{str:14,dex:5}, "Silver Wand":{int:12,dex:6}, "Longbow":{dex:13,str:5},
  "Twin Daggers":{dex:11,str:6}, "Warhammer":{str:15,def:4}, "Arc Rod":{int:14,str:5},
  "Bronze Blade":{str:13,dex:6}, "Hunter Bow":{dex:12,int:5}, "Spiked Mace":{str:14,dex:5},
  "Mystic Knife":{dex:13,int:6},
  // C-GRADE
  "Silver Greatsword":{str:25,dex:8}, "Arcane Staff":{int:28,dex:10}, "Composite Bow":{dex:26,str:9},
  "Assassin Daggers":{dex:27,int:8}, "Mystic Blade":{str:24,int:11}, "Spellknife":{dex:23,int:12},
  "Dagon Bow":{dex:25,str:9}, "Bronze Cleaver":{str:28,dex:7}, "Dark Rod":{int:29,str:6}, "War Maul":{str:30,dex:5},
  // B-GRADE
  "Myth-Blade":{str:48,dex:15}, "High-Scepter":{int:50,str:14}, "Draconic Bow":{dex:47,str:16},
  "Shadow-Strike":{dex:46,int:18}, "Warbreaker":{str:52,dex:10}, "Mystic Jian":{str:45,int:20},
  "Phantom Longbow":{dex:48,int:14}, "Spellhammer":{str:51,int:12}, "Venom Daggers":{dex:47,str:16},
  "Ancient Wand":{int:53,dex:10},
  // A-GRADE
  "Eragon-blade":{str:70,dex:20}, "Void-Steel":{str:75,def:15}, "Star Lance":{int:78,dex:18},
  "Crack":{dex:68,int:22}, "Divine Fall":{str:72,int:20}, "Nether-Bow":{dex:69,str:19},
  "Holy Relic":{int:77,str:16}, "Realm Cleaver":{str:74,dex:18}, "BeastFang":{dex:71,str:20},
  "Scion":{str:73,int:17},
  // S-GRADE
  "Abjuration":{str:100,dex:40,int:30}, "Genesis":{int:100,str:35,dex:35}, "Longinus":{dex:100,str:40,int:25},
  "Jingu Bang":{dex:100,int:45,str:20}, "Ragnarok":{str:100,dex:30,int:30}, "Godslayer":{int:100,str:30,dex:30},
  "Durandal":{str:100,dex:35,int:20}, "Excalibur":{str:100,int:25,dex:35}, "Bane":{dex:100,int:35,str:25},
  "Judgment":{int:100,str:30,dex:30},
};
const EQUIP_ARMOR_STATS = {
  // E-GRADE
  "Leather Vest":{def:6}, "Iron Plate":{def:8}, "Bone Armor":{def:7}, "Fur Coat":{def:5},
  "Hide Armor":{def:6}, "Feather Cloak":{def:5}, "Tin Armor":{def:7}, "Copper Plate":{def:6},
  "Marble Guard":{def:8}, "Obsidian Layer":{def:9},
  // D-GRADE
  "Steel Armor":{def:15,hp:7}, "Reinforced Leather":{def:13,hp:6}, "Silver Guard":{def:14,hp:7},
  "Bone Plate":{def:16,hp:8}, "Fur Armor":{def:12,hp:6}, "Horned Armor":{def:17,hp:9},
  "Scale Vest":{def:15,hp:7}, "Bronze Armor":{def:16,hp:8}, "Obsidian Plate":{def:18,hp:9},
  "Marble Armor":{def:14,hp:6},
  // C-GRADE
  "Shining Armor":{def:30,hp:15}, "Bronze Cuirass":{def:32,hp:18}, "Jagged Chainmail":{def:28,hp:14},
  "Bone Fortress":{def:31,hp:16}, "Obsidian Vest":{def:33,hp:17}, "Reptilian Scale":{def:29,hp:14},
  "Shadow Cloak":{def:27,hp:13}, "Golden Cape":{def:26,hp:12}, "Warlord Hide":{def:30,hp:15},
  "Arcane Shell":{def:34,hp:19},
  // B-GRADE
  "Void-Spell Armor":{def:50,hp:30}, "Golden Scales":{def:48,hp:25}, "Night Cloak":{def:45,hp:28},
  "Spirit-Ward":{def:52,hp:35}, "Paladin's Mantle":{def:44,hp:24}, "Draconic Robe":{def:49,hp:27},
  "Titanic Hide":{def:54,hp:39}, "Golden Warplate":{def:53,hp:36}, "Mythic Cuirass":{def:46,hp:26},
  "Quintessence Mantle":{def:51,hp:33},
  // A-GRADE
  "Heart Hide":{def:75,hp:55}, "Destroyer Mantle":{def:79,hp:59}, "Chaos-garb":{def:68,hp:47},
  "Devastator Armor":{def:66,hp:45}, "Tectonic-Mail":{def:72,hp:50}, "Elemental Shroud":{def:74,hp:52},
  "Colossal Veil":{def:78,hp:58}, "Realm-Bound Tunic":{def:70,hp:49}, "Serpentine-Robe":{def:65,hp:44},
  "Vasto-Shell":{def:76,hp:54},
  // S-GRADE
  "Saturn":{def:100,hp:80}, "Unshadowed":{def:100,hp:70}, "Null":{def:100,hp:78},
  "Dominion":{def:100,hp:80}, "Godshroud":{def:100,hp:68}, "Oblivion":{def:100,hp:75},
  "Gungnir":{def:100,hp:76}, "Imperium":{def:100,hp:79}, "Worldshell":{def:100,hp:74},
  "Eternity":{def:100,hp:77},
};

function getRaceEquipBonus(race) {
  // Spec: Dwarf +10% gear stats, Titan (ascended Dwarf) +20%
  if (!race) return 0;
  const r = race.toLowerCase();
  if (r.includes('titan'))  return 0.20;  // Dwarf ascension
  if (r.includes('dwarf'))  return 0.10;
  return 0;
}

// Equipment bonus for a character doc: weapon + armor (+1 per enchant level on each
// stat the item actually has) then the Dwarf/Titan gear multiplier.
// Enchant is looked up in the RAW inventory (c.inventory) — the display array
// (_allInvItems) hides equipped items so their enchant would read as 0.
function calcEquipBonus(c) {
  const bonus = { str:0, int:0, def:0, dex:0, hp:0 };
  if (!c) return bonus;
  const rawInv = c.inventory || globalThis.window?._allInvItems || [];
  // Find the EXACT equipped copy by its unique id (equipment.weaponIid / armorIid, written
  // when the item is equipped). Equipment is otherwise stored as a base name only, so
  // with two copies of the same weapon at different enchant levels the old name lookup
  // could pick the wrong one. Legacy items without an id fall back to the name match.
  const enchantOf = (baseName, iid) => {
    const item = (iid && rawInv.find(i => i.iid === iid))
              || rawInv.find(i => (i.name||'').replace(/\s*\+\d+$/,'').trim() === baseName);
    return item?.enchantLevel || parseInt((item?.name||'').match(/\+(\d+)$/)?.[1] || '0');
  };
  if (c.equipment?.weapon) {
    const wBase = c.equipment.weapon.replace(/\s*\+\d+$/, '').trim();
    const w = EQUIP_WEAPON_STATS[wBase];
    if (w) { const e = enchantOf(wBase, c.equipment.weaponIid); for (const k in w) bonus[k] = (bonus[k]||0) + w[k] + (w[k] ? e : 0); }
  }
  if (c.equipment?.armor) {
    const aBase = c.equipment.armor.replace(/\s*\+\d+$/, '').trim();
    const a = EQUIP_ARMOR_STATS[aBase];
    if (a) { const e = enchantOf(aBase, c.equipment.armorIid); for (const k in a) bonus[k] = (bonus[k]||0) + a[k] + (a[k] ? e : 0); }
  }
  const racePct = getRaceEquipBonus(c.race);
  for (const k in bonus) bonus[k] = Math.round(bonus[k] * (1 + racePct));
  return bonus;
}

// Max HP including armor HP. Use this — never raw c.hpMax — for any cap or bar.
function effectiveMaxHp(c) {
  const base = c?.hpMax ?? 100;
  return ARMOR_HP_COUNTS ? base + (calcEquipBonus(c).hp || 0) : base;
}

// ── Companions (design doc: COMPANIONS + PET GROWTH) ─
// One table is the source of truth for every pet effect; each value is the bonus at
// companion level 1. Every new level adds +5% OF that base bonus
// (COMPANION_LEVEL_STEP), so level 10 = base x 1.45 (Emberling: +10% STR -> +14.5%).
// If "+5% per level" was meant as +5 percentage points instead, change the step
// handling in companionScale() below — nothing else needs to move.
const COMPANION_LEVEL_STEP = 0.05;
const COMPANION_MAX_LEVEL  = 10;
const COMPANION_BASE_BONUS = {
  emberling: { str: 0.10 },           // +10% STR
  bubbloon:  { maxMana: 0.10 },       // +10% mana pool
  spriglet:  { combatRegen: 0.05 },   // +5% max HP regen per turn (combat)
  pebblin:   { def: 0.10 },           // +10% DEF
  zappit:    { dex: 0.10 },           // +10% DEX
  duskit:    { crit: 0.10 },          // +10% crit chance
  glimmer:   { healing: 0.15 },       // +15% healing received
  trackit:   { resourceFind: 0.10 },  // +10% resource find rate
  whispling: { exp: 0.10 },           // +10% EXP gain
  nibblit:   { lifesteal: 0.05 },     // 5% chance to lifesteal the damage dealt on hit
};

// Accepts a character doc, a duel combatant or a raid fighter.
function companionNameOf(c) {
  const n = typeof c?.companion === 'string' ? c.companion : (c?.companion?.name || c?.companionName || '');
  return String(n).toLowerCase();
}
function companionLevelOf(c) {
  const lvl = Number(c?.companionLevel ?? 1) || 1;
  return Math.min(COMPANION_MAX_LEVEL, Math.max(1, lvl));
}
function companionScale(level) {
  return 1 + COMPANION_LEVEL_STEP * (Math.min(COMPANION_MAX_LEVEL, Math.max(1, level || 1)) - 1);
}
// Bonus value for `key` (e.g. 'str', 'crit', 'healing'); 0 if this companion doesn't have it.
function companionBonus(c, key) {
  const base = COMPANION_BASE_BONUS[companionNameOf(c)]?.[key] || 0;
  return base ? base * companionScale(companionLevelOf(c)) : 0;
}

// Max mana including Bubbloon's pool bonus. Use this — never raw c.manaMax — for caps/bars.
function effectiveMaxMana(c) {
  return Math.round((c?.manaMax ?? 50) * (1 + companionBonus(c, 'maxMana')));
}
function companionExpMult(c)      { return 1 + companionBonus(c, 'exp'); }          // Whispling
function resourceFindMult(c)      { return 1 + companionBonus(c, 'resourceFind'); } // Trackit
function healingReceivedMult(c)   { return 1 + companionBonus(c, 'healing'); }      // Glimmer
// HP regained at the end of each combat turn (Spriglet); 0 for everyone else.
function combatRegenAmount(c, maxHp) {
  const pct = companionBonus(c, 'combatRegen');
  return pct ? Math.max(1, Math.round(maxHp * pct)) : 0;
}
// Chance (0-1) that a hit heals the attacker for the damage dealt (Nibblit).
function lifestealChance(c) { return companionBonus(c, 'lifesteal'); }

// Full effective combat numbers for a PLAYER character doc:
// base stats + equipment + food buffs + race + companion.
function resolveCombatStats(c) {
  const base  = c.stats || { str:10, int:10, def:10, dex:10 };
  const bonus = calcEquipBonus(c);
  let str  = (base.str ?? 10) + (bonus.str || 0);
  let int_ = (base.int ?? 10) + (bonus.int || 0);
  let def  = (base.def ?? 10) + (bonus.def || 0);
  let dex  = (base.dex ?? 10) + (bonus.dex || 0);

  // Active food buffs (timed)
  const now = Date.now();
  const foods = c.activeFoods || {};
  if (foods.str && foods.str.expiry > now) str  = Math.round(str  * (1 + foods.str.pct));
  if (foods.int && foods.int.expiry > now) int_ = Math.round(int_ * (1 + foods.int.pct));
  if (foods.def && foods.def.expiry > now) def  = Math.round(def  * (1 + foods.def.pct));
  if (foods.dex && foods.dex.expiry > now) dex  = Math.round(dex  * (1 + foods.dex.pct));

  // Race bonuses (Human/Fairy/Dragonborn effects are applied elsewhere)
  const race = (c.race || '').toLowerCase();
  if (race.includes('orc') || race.includes('warlord'))  str = Math.round(str * 1.10);
  if (race.includes('undead') || race.includes('lich'))  def = Math.round(def * 1.10);

  // Companion bonuses (scaled by companion level): Emberling STR, Pebblin DEF,
  // Zappit DEX, Bubbloon mana pool. (Spriglet/Glimmer/Duskit/Nibblit/Whispling/Trackit
  // are not stat bonuses — see the helpers above.)
  str = Math.round(str * (1 + companionBonus(c, 'str')));
  def = Math.round(def * (1 + companionBonus(c, 'def')));
  dex = Math.round(dex * (1 + companionBonus(c, 'dex')));
  const maxMana = effectiveMaxMana(c);

  return { str, int: int_, def, dex, maxHp: effectiveMaxHp(c), maxMana };
}

// ── Crit / dodge ───────────────────────────────────
// Crit chance (0–0.60): base 5% + companion + Fairy race + any active crit buff
// (battleState.critBoost, e.g. Predator's Instinct).
function calcCritChance(char, battleState) {
  let chance = 0.05;
  chance += companionBonus(char, 'crit');   // Duskit
  const race = (char?.race || '').toLowerCase();
  if (race.includes('fairy')) chance += 0.03;
  if (battleState?.critBoost) chance += battleState.critBoost;
  return Math.min(0.60, chance);
}

// Dodge chance (0–0.35): 1% per full 10 points of DEX advantage.
function calcDodgeChance(defenderDex, attackerDex) {
  if (defenderDex <= attackerDex) return 0;
  return Math.min(0.35, Math.floor((defenderDex - attackerDex) / 10) * 0.01);
}
module.exports = { ARMOR_HP_COUNTS, EQUIP_WEAPON_STATS, EQUIP_ARMOR_STATS, getRaceEquipBonus, calcEquipBonus, effectiveMaxHp, COMPANION_LEVEL_STEP, COMPANION_MAX_LEVEL, COMPANION_BASE_BONUS, companionNameOf, companionLevelOf, companionScale, companionBonus, effectiveMaxMana, companionExpMult, resourceFindMult, healingReceivedMult, combatRegenAmount, lifestealChance, resolveCombatStats, calcCritChance, calcDodgeChance };