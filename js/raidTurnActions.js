export function createRaidTurnActions({ getState, getUid, getCharData, getPrimaryStat, randInt, rollCrit, calcCritChance, skillData, advanceLeader, tickDoom, bossUseAbility, bossBasicAttack, checkPartyDefeated, refreshRaidUI, getPartyId, lifestealChance, combatRegenAmount, healingReceivedMult, db, doc, updateDoc, serverTurn, getStanceIndex }) {
async function doRaidTurn(action, skillName) {
  const s = getState();
  if (!s || s.status !== 'active') return;

  const myIdx = s.myIdx ?? s.party.findIndex(p => p.uid === getUid());
  if (s.currentTurnIdx !== myIdx) return;

  const me = s.party[myIdx];
  const _bossHpBeforeAction = s.boss.hp;   // for Nibblit: damage dealt by this action
  if (!me || me.status === 'defeated') return;

  if (serverTurn) {
    try {
      const result = await serverTurn({ partyId:getPartyId() || null, runId:s.runId, move:action, skillName:skillName || null, stanceIndex:getStanceIndex?.() ?? null });
      if (result?.state) {
        for (const key of Object.keys(s)) delete s[key];
        Object.assign(s, result.state);
        s.myIdx = s.party.findIndex(p => p.uid === getUid());
        refreshRaidUI();
      }
    } catch (error) {
      window.showToast?.(error?.message || 'Raid turn could not be saved.', 'error');
    }
    return;
  }

  const primary = getPrimaryStat(me.charClass, me);
  let playerDmg = 0;

  if (action === 'melee') {
    const def = Math.floor((s.boss.def || 10) * 0.4);
    playerDmg = Math.max(1, primary - def + randInt(-2, 3));
    if (me._weakened) { playerDmg = Math.round(playerDmg * 0.7); me._weakened--; }
    if (me._stunned)  { me._stunned = 0; s.log.push(`😵 ${me.name} was stunned and couldn't act!`); }
    else if (me._frozen)   { me._frozen = Math.max(0, me._frozen - 1); s.log.push(`❄️ ${me.name} is frozen and skips their turn!`); }
    else if (me._silenced) { me._silenced = 0; /* silenced only blocks skills, melee still fires */ s.log.push(`🔇 ${me.name} is silenced but swings anyway!`);
      // Curse detonation — acting while cursed
      if (me._cursed) { const cDmg = me._cursed; me._cursed = 0; me.hp = Math.max(0, me.hp - cDmg); if (me.hp <= 0) me.status = 'defeated'; s.log.push(`🔮 Curse detonates on ${me.name} for ${cDmg} damage!`); }
      // Blind check
      if (me._blinded && Math.random() < 0.60) { me._blinded = 0; s.log.push(`👁️ ${me.name} is blinded — attack misses!`); }
      else {
        me._blinded = 0;
        // Crit roll (spec Section 3)
        const _raidCrit1 = rollCrit(calcCritChance(getCharData(), {}));
        if (_raidCrit1.isCrit) { playerDmg = Math.round(playerDmg * 1.5); s.log.push(`⚡ CRITICAL HIT!`); }
        s.boss.hp = Math.max(0, s.boss.hp - playerDmg);
        s.log.push(`⚔️ ${me.name} strikes ${s.boss.name} for ${playerDmg} damage!${_raidCrit1.isCrit ? ' ⚡' : ''}`);
        // (Nibblit lifesteal + Spriglet regen are handled once per turn below, so every
        //  kind of attack — melee, skill, silenced strike — gets them, not just this branch.)
        if (s.boss._reflect > 0) { const rDmg = Math.round(playerDmg * 0.4); me.hp = Math.max(0, me.hp - rDmg); if (me.hp <= 0) me.status = 'defeated'; s.boss._reflect = 0; s.log.push(`🪞 Reflected! ${me.name} takes ${rDmg} reflected damage!`); }
      }
    }
    else {
      // Curse detonation — acting while cursed
      if (me._cursed) { const cDmg = me._cursed; me._cursed = 0; me.hp = Math.max(0, me.hp - cDmg); if (me.hp <= 0) me.status = 'defeated'; s.log.push(`🔮 Curse detonates on ${me.name} for ${cDmg} damage!`); }
      // Blind check
      if (me._blinded && Math.random() < 0.60) { me._blinded = 0; s.log.push(`👁️ ${me.name} is blinded — attack misses!`); }
      else {
        me._blinded = 0;
        // Crit roll
        const _raidCrit2 = rollCrit(calcCritChance(getCharData(), {}));
        if (_raidCrit2.isCrit) { playerDmg = Math.round(playerDmg * 1.5); s.log.push(`⚡ CRITICAL HIT!`); }
        s.boss.hp = Math.max(0, s.boss.hp - playerDmg);
        s.log.push(`⚔️ ${me.name} strikes ${s.boss.name} for ${playerDmg} damage!${_raidCrit2.isCrit ? ' ⚡' : ''}`);
        // Reflect check
        if (s.boss._reflect > 0) {
          const rDmg = Math.round(playerDmg * 0.4);
          me.hp = Math.max(0, me.hp - rDmg);
          if (me.hp <= 0) me.status = 'defeated';
          s.boss._reflect = 0;
          s.log.push(`🪞 Reflected! ${me.name} takes ${rDmg} damage back!`);
        }
      }
    }
  } else if (action === 'skill' && skillName) {
    const sk = skillData[skillName];
    if (sk && me.mana >= (sk.mana || 0)) {
      me.mana = Math.max(0, me.mana - sk.mana);
      if (me._stunned)  { me._stunned = 0; s.log.push(`😵 ${me.name} was stunned!`); }
      else if (me._frozen)   { me._frozen = 0; s.log.push(`❄️ ${me.name} is frozen and skips their turn!`); }
      else if (me._silenced) { me._silenced = 0; s.log.push(`🔇 ${me.name} is silenced — can't use skills this turn!`); }
      else {
        // Curse detonation — acting while cursed
        if (me._cursed) { const cDmg = me._cursed; me._cursed = 0; me.hp = Math.max(0, me.hp - cDmg); if (me.hp <= 0) me.status = 'defeated'; s.log.push(`🔮 Curse detonates on ${me.name} for ${cDmg} damage!`); }
        if (sk.type === 'damage') {
          const stat = me[sk.stat] || primary;
          playerDmg = Math.max(1, Math.round(stat * (sk.mult||1)) - Math.floor((s.boss.def||10)*0.3));
          if (me._weakened) { playerDmg = Math.round(playerDmg * 0.7); me._weakened--; }
          // Crit roll on skill damage
          const _raidSkCrit = rollCrit(calcCritChance(getCharData(), {}));
          if (_raidSkCrit.isCrit) { playerDmg = Math.round(playerDmg * 1.5); s.log.push(`⚡ CRITICAL HIT!`); }
          s.boss.hp = Math.max(0, s.boss.hp - playerDmg);
          s.log.push(`✨ ${me.name} uses ${skillName} for ${playerDmg} damage!${_raidSkCrit.isCrit ? ' ⚡' : ''}`);
          // Reflect check on skill damage too
          if (s.boss._reflect > 0) {
            const rDmg = Math.round(playerDmg * 0.4);
            me.hp = Math.max(0, me.hp - rDmg);
            if (me.hp <= 0) me.status = 'defeated';
            s.boss._reflect = 0;
            s.log.push(`🪞 Reflected! ${me.name} takes ${rDmg} damage back!`);
          }
        } else if (sk.type === 'dot') {
          s.boss._dotActive  = true;
          s.boss._dotPct     = sk.dotPct  || 0.10;
          s.boss._dotTurns   = sk.dotTurns || 3;
          s.boss._dotLabel   = sk.dotLabel || 'Poison';
          s.boss._dotLifesteal = sk.lifesteal || false;
          s.boss._dotHealer  = me.uid || me.name; // track who applied it (for lifesteal)
          const dotAppliedLabel = `${Math.round((sk.dotPct||0.10)*100)}%×${sk.dotTurns||3} turns`;
          s.log.push(`🩸 ${me.name} uses ${skillName} — ${s.boss._dotLabel} applied! (${dotAppliedLabel})`);
        } else if (sk.type === 'stun') {
          const stat = me[sk.stat] || primary;
          playerDmg = Math.max(1, Math.round(stat * (sk.mult||1)) - Math.floor((s.boss.def||10)*0.3));
          s.boss.hp = Math.max(0, s.boss.hp - playerDmg);
          s.boss._stunned = true;
          s.log.push(`💫 ${me.name} uses ${skillName} for ${playerDmg} damage! ${s.boss.name} is stunned — will skip next attack!`);
        } else if (sk.type === 'heal' || sk.type === 'hot') {
          const _healPct = sk.healPct || 0.15;
          const _glimmerRaid = healingReceivedMult(me);
          const healAmt = Math.round(me.maxHp * _healPct * _glimmerRaid);
          me.hp = Math.min(me.maxHp, me.hp + healAmt);
          s.log.push(`💚 ${me.name} uses ${skillName} — heals ${healAmt} HP!`);
        } else if (sk.type === 'buff') {
          s.log.push(`✨ ${me.name} uses ${skillName}! (${sk.stat?.toUpperCase()} boosted)`);
        } else {
          playerDmg = Math.max(1, primary - Math.floor((s.boss.def||10)*0.3));
          s.boss.hp = Math.max(0, s.boss.hp - playerDmg);
          s.log.push(`✨ ${me.name} uses ${skillName} for ${playerDmg} damage!`);
        }
      }
    } else {
      s.log.push(`❌ Not enough mana for ${skillName}!`);
    }
  }

  // Check boss death
  if (s.boss.hp <= 0) {
    s.status = 'victory';
    s.log.push(`🏆 ${s.boss.name} has been slain!`);
    refreshRaidUI();
    // Sync state to Firestore
    if (getPartyId()) updateDoc(doc(db, 'parties', getPartyId()), { 'raid.state': s });
    return;
  }

  // Advance to next alive party member
  let next = (s.currentTurnIdx + 1) % s.party.length;
  let attempts = 0;
  while (s.party[next]?.status === 'defeated' && attempts < s.party.length) {
    next = (next + 1) % s.party.length;
    attempts++;
  }

  // All party members defeated — wipe (safety net; _checkPartyDefeated should catch this)
  if (attempts >= s.party.length) {
    s.status = 'defeat';
    s.log.push(`💀 Your party has been wiped by ${s.boss.name}...`);
    refreshRaidUI();
    if (getPartyId()) updateDoc(doc(db, 'parties', getPartyId()), { 'raid.state': s });
    return;
  }

  // Boss acts once per full round — track via a round counter rather than index wrap
  // A new round starts whenever next <= currentTurnIdx (we've looped past the last alive slot)
  const roundComplete = next <= s.currentTurnIdx || attempts > 0 && next < s.currentTurnIdx + attempts;
  if (roundComplete) {
    // Boss turn
    const doomMsg = tickDoom(s);
    if (doomMsg) s.log.push(doomMsg);

    // Tick Doom Marks — countdown; execute player when it hits 0
    s.party.forEach(p => {
      if (p.status === 'alive' && p._doomMarked > 0) {
        p._doomMarked--;
        if (p._doomMarked === 0) {
          p.hp = 0;
          p.status = 'defeated';
          advanceLeader(s);
          s.log.push(`💀 The Doom Mark claims ${p.name}! They have fallen!`);
        } else {
          s.log.push(`☠️ Doom Mark on ${p.name} — ${p._doomMarked} turn${p._doomMarked === 1 ? '' : 's'} remaining!`);
        }
      }
    });

    // Passive berserk threshold — fires once when boss drops below 30% HP
    if (!s.boss._berserked && s.boss.hp / s.boss.maxHp <= 0.30 && s.boss.hp > 0) {
      s.boss._berserked = true;
      s.boss.atk = Math.round(s.boss.atk * 2);
      s.log.push(`💢 ${s.boss.name} crosses the threshold — BERSERK! Attack permanently doubled!`);
    }

    // ── Nibblit lifesteal / Spriglet regen (once per player turn) ──
    if (me.status !== 'defeated') {
      const _dealt = _bossHpBeforeAction - s.boss.hp;
      if (_dealt > 0 && Math.random() < lifestealChance(me)) {
        const steal = Math.min(_dealt, me.maxHp - me.hp);
        if (steal > 0) { me.hp += steal; s.log.push(`🩸 Nibblit siphons ${steal} HP for ${me.name}!`); }
      }
      const _reg = Math.min(combatRegenAmount(me, me.maxHp), me.maxHp - me.hp);
      if (_reg > 0 && me.hp > 0) { me.hp += _reg; s.log.push(`🌿 Spriglet restores ${_reg} HP for ${me.name}.`); }
    }
    // ── Tick DoT on boss ──
    if (s.boss._dotActive && s.boss._dotTurns > 0) {
      const dotDmg = Math.round(s.boss.maxHp * (s.boss._dotPct || 0.10));
      s.boss.hp = Math.max(0, s.boss.hp - dotDmg);
      s.boss._dotTurns--;
      if (s.boss._dotTurns <= 0) s.boss._dotActive = false;
      const turnsLeft = s.boss._dotTurns;
      s.log.push(`🩸 ${s.boss._dotLabel||'Poison'}: ${dotDmg} dmg to ${s.boss.name}!${turnsLeft > 0 ? ` (${turnsLeft} turn${turnsLeft===1?'':'s'} left)` : ' (expired)'}`);
      if (s.boss.hp <= 0) {
        s.status = 'victory';
        s.log.push(`🏆 ${s.boss.name} has been slain!`);
        refreshRaidUI();
        if (getPartyId()) updateDoc(doc(db, 'parties', getPartyId()), { 'raid.state': s });
        return;
      }
    }

    // Boss uses ability every 3 turns, otherwise basic attack
    const bossMsg = (s.turn % 3 === 0) ? bossUseAbility(s) : bossBasicAttack(s);
    if (bossMsg) s.log.push(bossMsg);
    s.turn++;

    checkPartyDefeated(s);

    // Lich race: one resurrection per battle at 50% HP
    s.party.forEach(p => {
      if (p.status === 'defeated' && !p._lichUsed && (p.race||'').toLowerCase().includes('lich')) {
        p.hp = Math.round(p.maxHp * 0.50);
        p.status = 'alive';
        p._lichUsed = true;
        s.log.push(`💀 ${p.name} invokes Lich Resurrection — returned at 50% HP!`);
      }
    });

    // Check wipe
    if (s.party.every(p => p.status === 'defeated')) {
      s.status = 'defeat';
      s.log.push(`💀 Your party has been wiped by ${s.boss.name}...`);
      refreshRaidUI();
      // Sync state to Firestore
      if (getPartyId()) updateDoc(doc(db, 'parties', getPartyId()), { 'raid.state': s });
      return;
    }

    // After boss acts, re-find next alive member starting from next
    // (boss attack may have killed whoever 'next' pointed at)
    let safeNext = next;
    let safeAttempts = 0;
    while (s.party[safeNext]?.status === 'defeated' && safeAttempts < s.party.length) {
      safeNext = (safeNext + 1) % s.party.length;
      safeAttempts++;
    }
    next = safeNext;
  }

  s.currentTurnIdx = next;
  refreshRaidUI();
  // Sync state to Firestore
  if (getPartyId()) updateDoc(doc(db, 'parties', getPartyId()), { 'raid.state': s });
};


  return { doRaidTurn };
}
