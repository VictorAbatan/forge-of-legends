'use strict';
// GENERATED from js/dashboard.js by tools/gen-battle-skills.cjs.
const { calcCritChance, healingReceivedMult } = require('./combatStats');
const SKILL_DATA = {
  // ── Warrior ──
  "Cleave":            { mana:0,  type:"damage",      mult:1.05, stat:"str" },
  "Battle Cry":        { mana:10, type:"buff",         stat:"str",  buffMult:0.20 },
  "Crushing Blow":     { mana:0,  type:"damage",      mult:1.10, stat:"str", defPen:0.10 },
  "War Stomp":         { mana:0,  type:"stun",         mult:1.00, stat:"str" },
  "Bleeding Edge":     { mana:20, type:"dot",          dotPct:0.15, dotTurns:3, dotLabel:"Bleed", stat:"str" },
  "Iron Momentum":     { mana:20, type:"buff",         stat:"str",  buffMult:0.30 },
  "Blood Gamble":      { mana:25, type:"sacrificial",  selfHpCost:0.15, buffStat:"str", buffMult:0.50 },
  "Titan Breaker":     { mana:50, type:"damage",      mult:1.70, stat:"str", defPen:0.50 },
  "Berserker's Oath":  { mana:40, type:"sacrificial",  selfHpCost:0.25, buffStat:"str", buffMult:0.60, buffStat2:"dex", buffMult2:0.20 },
  "War God's Fury":    { mana:50, type:"buff",         stat:"str",  buffMult:0.80 },
  // ── Guardian ──
  "Shield Bash":       { mana:0,  type:"stun",         mult:1.00, stat:"def" },
  "Fortify":           { mana:10, type:"buff",         stat:"def",  buffMult:0.20 },
  "Iron Guard":        { mana:0,  type:"shield",       shieldPct:0.15 },
  "Stone Skin":        { mana:25, type:"buff",         stat:"def",  buffMult:0.40 },
  "Reinforced Core":   { mana:20, type:"hot",          hotPct:0.10, hotTurns:3 },
  "Taunting Roar":     { mana:20, type:"skillock" },
  "Pain Conversion":   { mana:25, type:"sacrificial",  selfHpCost:0.20, buffStat:"def", buffMult:0.50 },
  "Aegis of Eternity": { mana:40, type:"hpbuff",       hpMult:0.50 },
  "Colossus Form":     { mana:50, type:"buff",         stat:"def",  buffMult:0.60, hpBonus:0.30 },
  "Unbreakable Will":  { mana:50, type:"cleanse" },
  // ── Arcanist ──
  "Arcane Bolt":       { mana:5,  type:"damage",      mult:1.05, stat:"int" },
  "Mana Pulse":        { mana:0,  type:"damage",      mult:1.00, stat:"int" },
  "Robust Mind":       { mana:10, type:"buff",         stat:"int",  buffMult:0.20 },
  "Astral Lance":      { mana:25, type:"damage",      mult:1.40, stat:"int" },
  "Mind Burn":         { mana:20, type:"dot",          dotPct:0.15, dotTurns:3, dotLabel:"Mind Burn", stat:"int" },
  "Echo-strike":       { mana:25, type:"echo" },
  "Rune Sacrifice":    { mana:20, type:"sacrificial",  selfHpCost:0.20, buffStat:"int", buffMult:0.50 },
  "Meteorfall":        { mana:50, type:"damage",      mult:1.80, stat:"int" },
  "Arcane Shower":     { mana:50, type:"buff",         stat:"int",  buffMult:0.80 },
  "Hex":               { mana:50, type:"dot",          dotPct:0.05, dotTurns:5, dotLabel:"Hex Curse", stat:"int" },
  // ── Hunter ──
  "Pierce":            { mana:0,  type:"damage",      mult:1.05, stat:"dex" },
  "Hunter's Poison":   { mana:10, type:"dot",          dotPct:0.10, dotTurns:3, dotLabel:"Poison", stat:"dex" },
  "Quick Shot":        { mana:0,  type:"priority" },
  "Split Arrow":       { mana:20, type:"dot",          dotPct:0.15, dotTurns:3, dotLabel:"Bleeding", stat:"dex" },
  "Ensnare":           { mana:0,  type:"stun",         mult:0.80, stat:"dex" },
  "Falcon Sight":      { mana:20, type:"buff",         stat:"dex",  buffMult:0.30 },
  "Vital Shot":        { mana:0,  type:"damage",      mult:1.35, stat:"dex" },
  "Slayer":            { mana:0,  type:"damage",      mult:1.70, stat:"dex" },
  "Predator's Instinct":{ mana:40, type:"buff",        stat:"dex",  buffMult:0.60 },
  "Executioner":       { mana:50, type:"execute",     mult:2.00, stat:"dex", threshold:0.40 },
  // ── Assassin ──
  "Backstab":          { mana:0,  type:"backstab",    mult:1.20, multAfter:1.10, stat:"dex" },
  "Scorching Blade":   { mana:10, type:"dot",          dotPct:0.15, dotTurns:3, dotLabel:"Burn", stat:"dex" },
  "Shadow Step":       { mana:5,  type:"priority" },
  "Thunder Strike":    { mana:0,  type:"damage",      mult:1.35, stat:"dex" },
  "Venom Surge":       { mana:20, type:"dot",          dotPct:0.15, dotTurns:3, dotLabel:"Poison", stat:"dex" },
  "Trickster":         { mana:20, type:"cleanse" },
  "Blood Pact":        { mana:25, type:"sacrificial",  selfHpCost:0.15, buffStat:"dex", buffMult:0.50 },
  "Death Mark":        { mana:40, type:"debuff",       debuffType:"deathmark", dmgBonus:0.60 },
  "Phantom Assault":   { mana:50, type:"multihit",    hits:3,  multPerHit:0.65, stat:"dex" },
  "Predator":          { mana:50, type:"condDamage",  mult:2.00, stat:"dex", condDebuff:true },
  // ── Cleric ──
  "Healing Light":     { mana:10, type:"heal",         healPct:0.15 },
  "Sacred Spark":      { mana:5,  type:"damage",      mult:1.05, stat:"int" },
  "Neptune's Embrace": { mana:15, type:"buff",         stat:"all",  buffMult:0.20 },
  "Divine Barrier":    { mana:25, type:"shield",       shieldPct:0.80 },
  "Purify":            { mana:25, type:"cleanse" },
  "Radiant Pulse":     { mana:20, type:"hot",          hotPct:0.10, hotTurns:3 },
  "Life Exchange":     { mana:20, type:"sacrificial",  selfHpCost:0.15, buffStat:"all", buffMult:0.20 },
  "Sanctuary":         { mana:40, type:"hpbuff",       hpMult:0.50 },
  "Divine Ascension":  { mana:50, type:"buff",         stat:"all",  buffMult:0.60 },
  "Lazarus":           { mana:50, type:"heal",         healPct:0.50 },
  // ── Summoner ──
  "Lashing":           { mana:5,  type:"damage",      mult:1.05, stat:"int" },
  "Soul Bind":         { mana:10, type:"stun",         mult:1.00, stat:"int" },
  "Essence Sap":       { mana:10, type:"dot",          dotPct:0.10, dotTurns:4, dotLabel:"Essence Drain", stat:"int" },
  "Beastmaster":       { mana:25, type:"summon",       summonDmgPct:0.40, summonTurns:3 },
  "Beast Empowerment": { mana:25, type:"summonbuff",   summonBuffMult:0.30 },
  "Usurper":           { mana:25, type:"dot",          dotPct:0.05, dotTurns:4, dotLabel:"Life Sap", lifesteal:true, stat:"int" },
  "Offering":          { mana:20, type:"offering",     healPct:0.20 },  // sacrifices one summon for HP
  "Leviathan":         { mana:50, type:"summon",       summonDmgPct:1.20, stat:"int", unique:true },
  "Abyssal-touch":     { mana:50, type:"debuff",       debuffType:"defbreak", defReduce:0.40 },
  "Profane Lord":      { mana:50, type:"profanelord", mult:2.00, stat:"int" },
};
const BATTLE_SKILLS = {
  Warrior:  ["Cleave","Battle Cry","Crushing Blow","War Stomp","Bleeding Edge","Iron Momentum","Blood Gamble","Titan Breaker","Berserker's Oath","War God's Fury"],
  Guardian: ["Shield Bash","Fortify","Iron Guard","Stone Skin","Reinforced Core","Taunting Roar","Pain Conversion","Aegis of Eternity","Colossus Form","Unbreakable Will"],
  Arcanist: ["Arcane Bolt","Mana Pulse","Robust Mind","Astral Lance","Mind Burn","Echo-strike","Rune Sacrifice","Meteorfall","Arcane Shower","Hex"],
  Hunter:   ["Pierce","Hunter's Poison","Quick Shot","Split Arrow","Ensnare","Falcon Sight","Vital Shot","Slayer","Predator's Instinct","Executioner"],
  Assassin: ["Backstab","Scorching Blade","Shadow Step","Thunder Strike","Venom Surge","Trickster","Blood Pact","Death Mark","Phantom Assault","Predator"],
  Cleric:   ["Healing Light","Sacred Spark","Neptune's Embrace","Divine Barrier","Purify","Radiant Pulse","Life Exchange","Sanctuary","Divine Ascension","Lazarus"],
  Summoner: ["Lashing","Soul Bind","Essence Sap","Beastmaster","Beast Empowerment","Usurper","Offering","Leviathan","Abyssal-touch","Profane Lord"],
};
const SKILL_TIERS = {"Warrior":{"basic":["Cleave","Battle Cry","Crushing Blow"],"intermediate":["War Stomp","Bleeding Edge","Iron Momentum","Blood Gamble"],"advanced":["Titan Breaker","Berserker's Oath","War God's Fury"]},"Guardian":{"basic":["Shield Bash","Fortify","Iron Guard"],"intermediate":["Stone Skin","Reinforced Core","Taunting Roar","Pain Conversion"],"advanced":["Aegis of Eternity","Colossus Form","Unbreakable Will"]},"Arcanist":{"basic":["Arcane Bolt","Mana Pulse","Robust Mind"],"intermediate":["Astral Lance","Mind Burn","Echo-strike","Rune Sacrifice"],"advanced":["Meteorfall","Arcane Shower","Hex"]},"Hunter":{"basic":["Pierce","Hunter's Poison","Quick Shot"],"intermediate":["Split Arrow","Ensnare","Falcon Sight","Vital Shot"],"advanced":["Slayer","Predator's Instinct","Executioner"]},"Assassin":{"basic":["Backstab","Scorching Blade","Shadow Step"],"intermediate":["Thunder Strike","Venom Surge","Trickster","Blood Pact"],"advanced":["Death Mark","Phantom Assault","Predator"]},"Cleric":{"basic":["Healing Light","Sacred Spark","Neptune's Embrace"],"intermediate":["Divine Barrier","Purify","Radiant Pulse","Life Exchange"],"advanced":["Sanctuary","Divine Ascension","Lazarus"]},"Summoner":{"basic":["Lashing","Soul Bind","Essence Sap"],"intermediate":["Beastmaster","Beast Empowerment","Usurper","Offering"],"advanced":["Leviathan","Abyssal-touch","Profane Lord"]}};
function rollCrit(chance) { const isCrit = Math.random() < chance; return { isCrit, mult: isCrit ? 1.5 : 1.0 }; }
function applySkill(skillName, playerHp, playerMana, playerHpMax, monster, stats, b, char) {
  const sk   = SKILL_DATA[skillName];
  if (!sk) return { playerDmg:0, playerHp, playerMana, log:[`❓ Unknown skill: ${skillName}`], monsterHp: monster.hp, updates:{} };

  const log     = [];
  const updates = {};   // carries buff/debuff/dot state to persist in battle doc
  let   monHp   = monster.hp;
  let   dmg     = 0;

  // Helper: get stat value with active buffs
  const getStat = (s) => {
    const base = stats[s] || 10;
    const buffKey = `buff_${s}`;
    return Math.round(base * (1 + (b[buffKey] || 0)));
  };

  // defBreak factor: Abyssal-touch reduces monster DEF by defBreakAmt
  const defBreakFactor = b.defBreak ? (1 - (b.defBreakAmt || 0)) : 1;

  const primaryVal = getStat(sk.stat || "str");

  switch (sk.type) {
    case "damage":
    case "backstab": {
      const isBackstab = sk.type === "backstab";
      const isFirst    = !b.backstabUsed;
      const mult       = isBackstab ? (isFirst ? sk.mult : sk.multAfter) : sk.mult;
      const defPen     = sk.defPen || 0;
      const rawEffDefDP = Math.floor(monster.def * defBreakFactor * (1 - defPen));
    const _dpDefRatio = rawEffDefDP / (rawEffDefDP + 50);
    const effectiveDef = Math.round(primaryVal * _dpDefRatio);
      dmg = Math.max(1, Math.round(primaryVal * mult) - effectiveDef);
      if (b.defBreak) updates.defBreak = false;  // consume after use
      // Echo-strike doubles the hit
      if (b.echoActive) { dmg *= 2; updates.echoActive = false; log.push(`🔁 Echo-strike doubles the hit!`); }
      // Death Mark bonus
      if (b.deathMark) { dmg = Math.round(dmg * (1 + (b.deathMarkBonus || 0.60))); updates.deathMark = false; log.push(`☠️ Death Mark triggered!`); }
      // Crit roll
      const _critD = rollCrit(calcCritChance(char, b));
      if (_critD.isCrit) { dmg = Math.round(dmg * 1.5); log.push(`⚡ CRITICAL HIT!`); void ('monster-hp-fill', dmg, 'crit'); }
      else { void ('monster-hp-fill', dmg, 'normal'); }
      monHp = Math.max(0, monHp - dmg);
      log.push(`⚔️ ${skillName}: ${dmg} damage!`);
      if (isBackstab) updates.backstabUsed = true;
      break;
    }
    case "execute": {
      const hpPct = monster.hp / (monster.maxHp || monster.hp);
      const mult  = hpPct <= sk.threshold ? sk.mult : 1.05;
      // Diminishing-returns mitigation for skill damage (prevents 1-damage at high rank)
    const rawEffDefS = Math.floor(monster.def * defBreakFactor);
    const _skillDefRatio = rawEffDefS / (rawEffDefS + 50);
    const effectiveDef = Math.round(primaryVal * _skillDefRatio);
      dmg = Math.max(1, Math.round(primaryVal * mult) - effectiveDef);
      monHp = Math.max(0, monHp - dmg);
      log.push(hpPct <= sk.threshold
        ? `⚡ ${skillName}: EXECUTE — ${dmg} damage!`
        : `⚔️ ${skillName}: ${dmg} damage.`);
      break;
    }
    case "multihit": {
      let total = 0;
      for (let i = 0; i < sk.hits; i++) {
        const h = Math.max(1, Math.round(primaryVal * sk.multPerHit * (1 - (monster.def * defBreakFactor) / ((monster.def * defBreakFactor) + 50))));
        total += h; monHp = Math.max(0, monHp - h);
      }
      dmg = total;
      log.push(`💥 ${skillName}: ${sk.hits} hits for ${dmg} total!`);
      break;
    }
    case "condDamage": {
      const hasDebuff = b.dotActive || b.deathMark || b.defBreak;
      const mult      = hasDebuff ? sk.mult : 1.05;
      // Diminishing-returns mitigation for skill damage (prevents 1-damage at high rank)
    const rawEffDefS = Math.floor(monster.def * defBreakFactor);
    const _skillDefRatio = rawEffDefS / (rawEffDefS + 50);
    const effectiveDef = Math.round(primaryVal * _skillDefRatio);
      dmg = Math.max(1, Math.round(primaryVal * mult) - effectiveDef);
      monHp = Math.max(0, monHp - dmg);
      log.push(`🗡️ ${skillName}: ${dmg} damage${hasDebuff ? " (bonus vs debuffed!)" : ""}`);
      break;
    }
    case "dot": {
      const label = sk.dotLabel || "Bleed";
      updates.dotActive  = true;
      updates.dotPct     = sk.dotPct;
      updates.dotTurns   = sk.dotTurns;
      updates.dotLabel   = label;
      updates.dotLifesteal = sk.lifesteal || false;
      log.push(`🩸 ${skillName}: ${label} applied — ${Math.round(sk.dotPct*100)}% damage/turn × ${sk.dotTurns} turns!`);
      break;
    }
    case "hot": {
      updates.hotActive = true;
      updates.hotPct    = sk.hotPct;
      updates.hotTurns  = sk.hotTurns;
      log.push(`💚 ${skillName}: Regen active — ${Math.round(sk.hotPct*100)}% HP/turn × ${sk.hotTurns} turns!`);
      break;
    }
    case "heal": {
      const _glimmerMult = healingReceivedMult(char);
      const healed = Math.round(playerHpMax * sk.healPct * _glimmerMult);
      playerHp = Math.min(playerHpMax, playerHp + healed);
      log.push(`💚 ${skillName}: Restored ${healed} HP!`);
      void ('player-hp-fill', healed, 'heal');
      break;
    }
    case "hpbuff": {
      // BUG FIX: was Math.min(playerHpMax + gained, playerHp + gained) which let
      // playerHp exceed playerHpMax. updateBattleBars uses playerHpMax as the
      // denominator, so the HP bar would show 100% regardless of damage taken —
      // making the player effectively immortal until HP dropped below playerHpMax.
      // Cap at playerHpMax so the bar and damage tracking stay correct.
      const gained = Math.round(playerHpMax * sk.hpMult);
      playerHp = Math.min(playerHpMax, playerHp + gained);
      log.push(`💛 ${skillName}: HP surged by ${gained}!`);
      break;
    }
    case "shield": {
      updates.shieldPct = sk.shieldPct;
      log.push(`🛡️ ${skillName}: Shield absorbs ${Math.round(sk.shieldPct*100)}% of next hit!`);
      break;
    }
    case "buff": {
      const BUFF_CAP = 1.60;
      if (sk.stat === 'all') {
        // Buff all stats (Divine Ascension, Neptune's Embrace)
        let allCapped = true;
        for (const s of ['str','int','def','dex']) {
          const bk = `buff_${s}`;
          if ((b[bk] || 0) < BUFF_CAP) allCapped = false;
          updates[bk] = Math.min(BUFF_CAP, (b[bk] || 0) + sk.buffMult);
          updates[`${bk}_turns`] = sk.tier === 'advanced' ? 4 : 3; // reset duration on re-cast
        }
        if (allCapped) {
          log.push(`⬆️ ${skillName}: Buff cap reached (160% max)!`);
        } else {
          if (sk.hpBonus) { playerHp = Math.min(playerHpMax, playerHp + Math.round(playerHpMax * sk.hpBonus)); }
          log.push(`⬆️ ${skillName}: ALL STATS +${Math.round(sk.buffMult*100)}%!`);
        }
      } else {
        const bKey = `buff_${sk.stat}`;
        if ((b[bKey] || 0) >= BUFF_CAP) {
          log.push(`⬆️ ${skillName}: Buff cap reached (160% max)!`);
        } else {
          updates[bKey] = Math.min(BUFF_CAP, (b[bKey] || 0) + sk.buffMult);
          updates[`${bKey}_turns`] = sk.tier === 'advanced' ? 4 : 3; // reset duration on re-cast
          if (sk.hpBonus) { playerHp = Math.min(playerHpMax, playerHp + Math.round(playerHpMax * sk.hpBonus)); }
          log.push(`⬆️ ${skillName}: +${Math.round(sk.buffMult*100)}% ${sk.stat.toUpperCase()}! (Total: ${Math.round(updates[bKey]*100)}%) [${updates[`${bKey}_turns`]} turns]`);
        }
      }
      break;
    }
    case "sacrificial": {
      const BUFF_CAP_S = 1.60;
      if (sk.buffStat === 'all') {
        // Life Exchange — sacrifice HP to buff all stats
        let allCapped = ['str','int','def','dex'].every(s => (b[`buff_${s}`] || 0) >= BUFF_CAP_S);
        if (allCapped) {
          log.push(`🩸 ${skillName}: Buff cap reached — skill has no effect!`);
          break;
        }
        const cost = Math.round(playerHpMax * sk.selfHpCost);
        playerHp = Math.max(1, playerHp - cost);
        for (const s of ['str','int','def','dex']) {
          const bk = `buff_${s}`;
          updates[bk] = Math.min(BUFF_CAP_S, (b[bk] || 0) + sk.buffMult);
        }
        log.push(`🩸 ${skillName}: Sacrificed ${cost} HP → ALL STATS +${Math.round(sk.buffMult*100)}%!`);
      } else {
        const bKey = `buff_${sk.buffStat}`;
        if ((b[bKey] || 0) >= BUFF_CAP_S) {
          log.push(`🩸 ${skillName}: Buff cap reached — skill has no effect!`);
          break;
        }
        const cost = Math.round(playerHpMax * sk.selfHpCost);
        playerHp = Math.max(1, playerHp - cost);
        updates[bKey] = Math.min(BUFF_CAP_S, (b[bKey] || 0) + sk.buffMult);
        if (sk.buffStat2) {
          const bKey2 = `buff_${sk.buffStat2}`;
          updates[bKey2] = Math.min(BUFF_CAP_S, (b[bKey2] || 0) + (sk.buffMult2 || 0));
        }
        log.push(`🩸 ${skillName}: Sacrificed ${cost} HP → +${Math.round(sk.buffMult*100)}% ${sk.buffStat.toUpperCase()}! (Total: ${Math.round(updates[bKey]*100)}%)`);
      }
      break;
    }
    case "stun": {
      // Diminishing-returns mitigation for skill damage (prevents 1-damage at high rank)
    const rawEffDefS = Math.floor(monster.def * defBreakFactor);
    const _skillDefRatio = rawEffDefS / (rawEffDefS + 50);
    const effectiveDef = Math.round(primaryVal * _skillDefRatio);
      dmg = Math.max(1, Math.round(primaryVal * (sk.mult || 1.00)) - effectiveDef);
      monHp = Math.max(0, monHp - dmg);
      updates.monsterStunned = true;
      log.push(`💫 ${skillName}: ${dmg} damage! Monster is stunned and will skip next turn!`);
      void ('monster-hp-fill', '⚡ STUNNED!', 'stun');
      break;
    }
    case "skillock": {
      updates.monsterSkillLocked = true;
      log.push(`🔇 ${skillName}: Monster's special locked for 1 turn!`);
      break;
    }
    case "cleanse": {
      // Remove all active player debuffs and refresh status
      updates.dotActive       = false;
      updates.dotTurns        = 0;
      updates.dotLabel        = null;
      updates.dotPct          = 0;
      updates.dotLifesteal    = false;
      updates.deathMark       = false;
      updates.deathMarkBonus  = 0;
      log.push(`✨ ${skillName}: All debuffs cleared!`);
      break;
    }
    case "echo": {
      updates.echoActive = true;
      log.push(`🔁 ${skillName}: Next skill will hit twice!`);
      break;
    }
    case "debuff": {
      if (sk.debuffType === "deathmark") {
        updates.deathMark = true;
        updates.deathMarkBonus = sk.dmgBonus;
        log.push(`☠️ ${skillName}: Death Mark placed — next hit deals +${Math.round(sk.dmgBonus*100)}% damage!`);
      } else if (sk.debuffType === "defbreak") {
        updates.defBreak = true;
        updates.defBreakAmt = sk.defReduce;
        log.push(`💢 ${skillName}: Monster DEF reduced by ${Math.round(sk.defReduce*100)}%!`);
      }
      break;
    }
    case "summon": {
      // Leviathan can only be summoned once per battle
      if (sk.unique && b.leviathanSummoned) {
        log.push(`🐉 ${skillName}: Already summoned — can only call once per battle!`);
        break;
      }
      const intVal = getStat('int');
      // Apply Beast Empowerment summon buff if active
      const summonBuff = b.summonBuff || 0;
      const effectiveDmgPct = sk.summonDmgPct * (1 + summonBuff);
      dmg = Math.round(intVal * effectiveDmgPct);
      monHp = Math.max(0, monHp - dmg);
      updates.summonActive = true;
      updates.summonDmgPct = effectiveDmgPct;
      if (sk.unique) {
        updates.summonTurns = 999;  // Leviathan persists indefinitely (1 per battle)
        updates.leviathanSummoned = true;
        log.push(`🐉 ${skillName}: Leviathan rises! Deals ${dmg} damage and will attack every turn!`);
      } else {
        updates.summonTurns = sk.summonTurns;
        log.push(`🐉 ${skillName}: Summon deals ${dmg} damage! Active for ${sk.summonTurns} turns.`);
      }
      break;
    }
    case "offering": {
      // Offering — sacrifice one active summon to gain HP
      if (!b.summonActive || b.summonTurns <= 0) {
        log.push(`🐉 Offering: No active summons to sacrifice!`);
        break;
      }
      const _glimmerM = healingReceivedMult(char);
      const healed = Math.round(playerHpMax * sk.healPct * _glimmerM);
      playerHp = Math.min(playerHpMax, playerHp + healed);
      // Reduce summon count by 1 (Leviathan cannot be sacrificed)
      if (!b.leviathanSummoned) {
        const newTurns = Math.max(0, b.summonTurns - 1);
        updates.summonTurns = newTurns;
        updates.summonActive = newTurns > 0;
      }
      log.push(`🩸 Offering: Sacrificed a summon → +${healed} HP restored!`);
      break;
    }
    case "profanelord": {
      // Profane Lord — destroy ALL active summons (including Leviathan) → 200% INT damage
      if (!b.summonActive && !b.leviathanSummoned) {
        log.push(`🌑 Profane Lord: No summons to sacrifice — cast fails!`);
        break;
      }
      updates.summonActive        = false;
      updates.summonTurns         = 0;
      updates.leviathanSummoned   = false;
      // Diminishing-returns mitigation for skill damage (prevents 1-damage at high rank)
    const rawEffDefS = Math.floor(monster.def * defBreakFactor);
    const _skillDefRatio = rawEffDefS / (rawEffDefS + 50);
    const effectiveDef = Math.round(primaryVal * _skillDefRatio);
      dmg = Math.max(1, Math.round(primaryVal * sk.mult) - effectiveDef);
      if (b.echoActive) { dmg *= 2; updates.echoActive = false; log.push(`🔁 Echo-strike doubles the hit!`); }
      monHp = Math.max(0, monHp - dmg);
      log.push(`🌑 Profane Lord: All summons destroyed → ${dmg} damage!`);
      break;
    }
    case "summonbuff": {
      // Beast Empowerment — boosts summon damage
      const prevBuff = b.summonBuff || 0;
      updates.summonBuff = prevBuff + sk.summonBuffMult;
      // Also boost active summon dmgPct immediately if summons are out
      if (b.summonActive) {
        updates.summonDmgPct = (b.summonDmgPct || 0) * (1 + sk.summonBuffMult);
      }
      log.push(`🐉 ${skillName}: Summon damage boosted by +${Math.round(sk.summonBuffMult*100)}%!`);
      break;
    }
    default: {
      // Diminishing-returns mitigation for skill damage (prevents 1-damage at high rank)
    const rawEffDefS = Math.floor(monster.def * defBreakFactor);
    const _skillDefRatio = rawEffDefS / (rawEffDefS + 50);
    const effectiveDef = Math.round(primaryVal * _skillDefRatio);
      dmg = Math.max(1, Math.round(primaryVal * 1.05) - effectiveDef);
      monHp = Math.max(0, monHp - dmg);
      log.push(`⚔️ ${skillName}: ${dmg} damage.`);
    }
  }

  return { playerDmg: dmg, playerHp, playerMana, monsterHp: monHp, log, updates };
}
module.exports = { SKILL_DATA, BATTLE_SKILLS, SKILL_TIERS, applySkill };
