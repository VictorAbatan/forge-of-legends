function createRaidMechanics({ randInt }) {
const BOSS_MECHANIC_FNS = {
  aoe: (state, abilityName) => {
    const baseDmg = Math.round(state.boss.atk * 0.65);
    let _aoeDmgDealt = 0;
    state.party.forEach(p => {
      if (p.status === 'alive') {
        const r = (p.race || '').toLowerCase();
        const resist = r.includes('elder dragon') ? 0.20 : r.includes('dragonborn') ? 0.10 : 0;
        const dmg = Math.round(baseDmg * (1 - resist));
        p.hp = Math.max(0, p.hp - dmg);
        _aoeDmgDealt = dmg; // representative value (may vary by race)
      }
    });
    return `🌊 ${abilityName}! All party members take ~${_aoeDmgDealt} damage!`;
  },
  drain: (state, abilityName) => {
    const t = state.party.find(p => p.status === 'alive');
    if (!t) return '';
    const dmg = Math.round(state.boss.atk * 0.9);
    t.hp = Math.max(0, t.hp - dmg);
    state.boss.hp = Math.min(state.boss.maxHp, state.boss.hp + Math.round(dmg * 0.5));
    return `🩸 ${abilityName} — drains ${dmg} HP from ${t.name}! Boss heals for ${Math.round(dmg*0.5)}.`;
  },
  freeze: (state, abilityName) => {
    const t = state.party.find(p => p.status === 'alive' && !p._frozen);
    if (!t) {
      // All alive members already frozen — fallback to basic attack
      return _bossBasicAttack(state, abilityName);
    }
    t._frozen = 1;
    return `❄️ ${abilityName} — ${t.name} is frozen and will skip their next turn!`;
  },
  weaken: (state, abilityName) => {
    state.party.forEach(p => { if (p.status === 'alive') p._weakened = 2; });
    return `💀 ${abilityName} — party attack reduced for 2 turns!`;
  },
  enrage: (state, abilityName) => {
    state.boss.atk = Math.round(state.boss.atk * 1.3);
    return `😡 ${abilityName}! ${state.boss.name} enrages — attack boosted by 30%!`;
  },
  shield: (state, abilityName) => {
    state.boss._shield = 2;
    return `🛡️ ${abilityName}! ${state.boss.name} raises a shield — 50% damage reduction for 2 turns!`;
  },
  instakill: (state, abilityName) => {
    const t = state.party.find(p => p.status === 'alive');
    if (t && Math.random() < 0.15) {
      t.hp = 0;
      t.status = 'defeated';
      return `💀 ${abilityName}! ${t.name} is instantly slain by ${state.boss.name}!`;
    }
    return `💀 ${abilityName} — the killing gaze misses its mark...`;
  },
  heal: (state, abilityName) => {
    const healAmt = Math.round(state.boss.maxHp * 0.08);
    state.boss.hp = Math.min(state.boss.maxHp, state.boss.hp + healAmt);
    return `✨ ${abilityName}! ${state.boss.name} recovers ${healAmt} HP!`;
  },
  // ── Teleport: bypasses defense entirely, true damage to front target ──
  teleport: (state, abilityName) => {
    let target = state.party[state.leaderIdx];
    if (!target || target.status === 'defeated') target = state.party.find(p => p.status === 'alive');
    if (!target) return '';
    const dmg = Math.round(state.boss.atk * 1.1); // true dmg — no def reduction
    target.hp = Math.max(0, target.hp - dmg);
    if (target.hp <= 0) { target.status = 'defeated'; _advanceLeader(state); }
    return `🌀 ${abilityName}! ${state.boss.name} blinks behind ${target.name} — ${dmg} true damage, defense ignored!`;
  },

  // ── Summon: 2–4 phantom strikes hit random alive members ──
  summon: (state, abilityName) => {
    const alive = state.party.filter(p => p.status === 'alive');
    if (!alive.length) return '';
    const waves = randInt(2, 4);
    let log = [];
    for (let i = 0; i < waves; i++) {
      const t = alive[randInt(0, alive.length - 1)];
      const dmg = Math.round(state.boss.atk * 0.35);
      t.hp = Math.max(0, t.hp - dmg);
      log.push(`${t.name} −${dmg}`);
    }
    return `👾 ${abilityName}! ${waves} minions strike — ${log.join(', ')}!`;
  },

  // ── Curse: marks a random player; if they act next turn, curse detonates for big damage ──
  curse: (state, abilityName) => {
    const t = state.party.find(p => p.status === 'alive' && !p._cursed);
    if (!t) return _bossBasicAttack(state, abilityName);
    t._cursed = Math.round(state.boss.atk * 1.4); // stores the detonation damage
    return `🔮 ${abilityName}! ${t.name} is cursed — acting while cursed will detonate it!`;
  },

  // ── Reflect: boss mirrors a share of next incoming damage back at attacker for 1 turn ──
  reflect: (state, abilityName) => {
    state.boss._reflect = 1;
    return `🪞 ${abilityName}! ${state.boss.name} mirrors the next attack — 40% of damage will be reflected!`;
  },

  // ── Berserk: triggers a massive guaranteed strike when boss HP < 30%, otherwise pressures ──
  berserk: (state, abilityName) => {
    const hpRatio = state.boss.hp / state.boss.maxHp;
    if (hpRatio <= 0.30) {
      // Full berserk mode — hits entire party hard
      const dmg = Math.round(state.boss.atk * 0.9);
      state.party.forEach(p => { if (p.status === 'alive') p.hp = Math.max(0, p.hp - dmg); });
      return `💢 ${abilityName}! ${state.boss.name} goes full berserk — ALL take ${dmg} damage!`;
    }
    // Above threshold: still dangerous but only a pressure hit
    const t = state.party.find(p => p.status === 'alive');
    if (!t) return '';
    const dmg = Math.round(state.boss.atk * 0.85);
    t.hp = Math.max(0, t.hp - dmg);
    if (t.hp <= 0) { t.status = 'defeated'; _advanceLeader(state); }
    return `💢 ${abilityName}! ${state.boss.name} rages — ${t.name} takes ${dmg} damage! (Full berserk triggers at ≤30% HP)`;
  },

  // ── Silence: blocks target's skill use next turn (clears mana to 0) ──
  silence: (state, abilityName) => {
    const t = state.party.find(p => p.status === 'alive' && !p._silenced);
    if (!t) return _bossBasicAttack(state, abilityName);
    t._silenced = 1;
    return `🔇 ${abilityName}! ${t.name} is silenced — no skills next turn!`;
  },

  // ── Execute: guaranteed kill on any party member already below 20% HP ──
  execute: (state, abilityName) => {
    const lowHp = state.party.find(p => p.status === 'alive' && p.hp / p.maxHp <= 0.20);
    if (lowHp) {
      lowHp.hp = 0;
      lowHp.status = 'defeated';
      _advanceLeader(state);
      return `☠️ ${abilityName}! ${state.boss.name} executes ${lowHp.name} — they were below 20% HP!`;
    }
    // No valid target — does a strong single hit instead
    return _bossBasicAttack(state, abilityName) + ' (No target below 20% HP to execute.)';
  },

  // ── Blind: target's next attack has 60% chance to miss entirely ──
  blind: (state, abilityName) => {
    const t = state.party.find(p => p.status === 'alive' && !p._blinded);
    if (!t) return _bossBasicAttack(state, abilityName);
    t._blinded = 1;
    return `👁️ ${abilityName}! ${t.name} is blinded — next attack has 60% chance to miss!`;
  },

  // ── Leech: hits entire party for moderate damage, boss heals for the total dealt ──
  leech: (state, abilityName) => {
    const dmg = Math.round(state.boss.atk * 0.45);
    let totalDrained = 0;
    state.party.forEach(p => {
      if (p.status === 'alive') {
        const actual = Math.min(p.hp, dmg);
        p.hp = Math.max(0, p.hp - dmg);
        totalDrained += actual;
      }
    });
    state.boss.hp = Math.min(state.boss.maxHp, state.boss.hp + totalDrained);
    return `🦠 ${abilityName}! Life leeched from all — party loses ${dmg} each, boss regains ${totalDrained} HP!`;
  },

  basic: (state, abilityName) => _bossBasicAttack(state, abilityName),

  // ── Wormhole: true AoE — ignores ALL defense, hits every living member ──
  wormhole: (state, abilityName) => {
    const dmg = Math.round(state.boss.atk * 0.80); // true dmg — no def reduction
    let hits = [];
    state.party.forEach(p => {
      if (p.status === 'alive') {
        p.hp = Math.max(0, p.hp - dmg);
        if (p.hp <= 0) { p.status = 'defeated'; }
        hits.push(`${p.name} −${dmg}`);
      }
    });
    _checkPartyDefeated(state);
    return `🌀 ${abilityName}! Reality tears open — ${hits.join(', ')}! (Defense ignored)`;
  },

  // ── Time Warp: boss immediately takes an extra basic attack this round ──
  timewarp: (state, abilityName) => {
    const first = _bossBasicAttack(state, abilityName);
    // Second strike — slightly weaker follow-up
    const second = _bossBasicAttack(state, `${abilityName} (echo)`);
    return `⏳ ${abilityName}! Time fractures — the boss strikes twice! ${first} | ${second}`;
  },

  // ── Petrify: target is locked for 2 turns (stronger than freeze) ──
  petrify: (state, abilityName) => {
    const t = state.party.find(p => p.status === 'alive' && !p._petrified && !p._frozen);
    if (!t) return _bossBasicAttack(state, abilityName);
    t._petrified = 2; // handled same as _frozen in doRaidTurn but lasts 2 turns
    t._frozen = 2;    // reuse existing frozen check; value > 1 means multi-turn
    return `🗿 ${abilityName}! ${t.name} is turned to stone — cannot act for 2 turns!`;
  },

  // ── Shatter: permanently halves the target's DEF for the rest of the fight ──
  shatter: (state, abilityName) => {
    const t = state.party.find(p => p.status === 'alive' && !(p._shattered));
    if (!t) return _bossBasicAttack(state, abilityName);
    t.def = Math.max(1, Math.floor((t.def || 10) * 0.5));
    t._shattered = true;
    const dmg = Math.round(state.boss.atk * 0.6);
    t.hp = Math.max(0, t.hp - dmg);
    if (t.hp <= 0) { t.status = 'defeated'; _advanceLeader(state); }
    return `💥 ${abilityName}! ${t.name}'s armor shatters — DEF halved permanently! Also takes ${dmg} damage!`;
  },

  // ── Doom Mark: target must defeat the boss within 3 turns or they die ──
  doommark: (state, abilityName) => {
    const t = state.party.find(p => p.status === 'alive' && !p._doomMarked);
    if (!t) return _bossBasicAttack(state, abilityName);
    t._doomMarked = 3; // countdown turns
    // Tick doom marks every boss turn in doRaidTurn (checked via _tickDoomMarks)
    return `💀 ${abilityName}! ${t.name} is marked for death — they will fall in 3 turns if the boss lives!`;
  },
};

function _bossUseAbility(state) {
  if (state.boss._stunned) {
    state.boss._stunned = false;
    return `💫 ${state.boss.name} is stunned — skips their turn!`;
  }
  const abilities = state.boss.abilities || [];
  if (!abilities.length) return _bossBasicAttack(state);

  // Pick a random ability from boss list
  const ability = abilities[randInt(0, abilities.length - 1)];

  // Support both structured { name, type } and legacy plain strings
  let abilityName, mechType;
  if (typeof ability === 'object' && ability !== null) {
    abilityName = ability.name || 'Unknown Strike';
    mechType    = ability.type || 'basic';
  } else {
    // Legacy: plain string — treat as basic attack
    abilityName = String(ability).split(' (')[0];
    mechType    = 'basic';
  }

  const fn = BOSS_MECHANIC_FNS[mechType] || BOSS_MECHANIC_FNS.basic;
  const msg = fn(state, abilityName);
  _checkPartyDefeated(state);
  return msg;
}

function _bossBasicAttack(state, abilityName) {
  if (state.boss._stunned) {
    state.boss._stunned = false;
    return `💫 ${state.boss.name} is stunned — skips their turn!`;
  }
  // Target: front-line alive member (leaderIdx first, then next alive)
  let target = state.party[state.leaderIdx];
  if (!target || target.status === 'defeated') {
    target = state.party.find(p => p.status === 'alive');
  }
  if (!target) return '';
  const def = target.def || 5;
  let dmg = Math.max(1, state.boss.atk - Math.floor(def * 0.4) + randInt(-3, 3));
  // Shield mechanic (replaces legacy _iceArmor — same effect, generic name)
  if (state.boss._shield > 0) { dmg = Math.round(dmg * 0.5); state.boss._shield--; }
  else if (state.boss._iceArmor > 0) { dmg = Math.round(dmg * 0.5); state.boss._iceArmor--; } // legacy compat
  target.hp = Math.max(0, target.hp - dmg);
  const label = abilityName || state.boss.name;
  if (target.hp <= 0) {
    target.status = 'defeated';
    _advanceLeader(state);
    return `⚔️ ${label} strikes ${target.name} for ${dmg}! ${target.name} has fallen!`;
  }
  return `⚔️ ${label} attacks ${target.name} for ${dmg} damage.`;
}

function _advanceLeader(state) {
  // Called when the current turn-holder dies mid-turn.
  // Advance currentTurnIdx to the next alive member so the raid never stalls.
  const len = state.party.length;
  for (let i = 1; i <= len; i++) {
    const next = (state.currentTurnIdx + i) % len;
    if (state.party[next]?.status === 'alive') {
      state.currentTurnIdx = next;
      return;
    }
  }
  // No alive members left — _checkPartyDefeated will handle wipe
}

function _checkPartyDefeated(state) {
  state.party.forEach(p => { if (p.hp <= 0) p.status = 'defeated'; });
}

// ── DOOM tick ──
function _tickDoom(state) {
  if (state.boss._doom > 0) {
    state.boss._doom--;
    if (state.boss._doom === 0) {
      const dmg = Math.round(state.boss.maxHp * 0.25);
      state.party.forEach(p => { if (p.status==='alive') p.hp = Math.max(0, p.hp - dmg); });
      _checkPartyDefeated(state);
      return `💥 DOOM triggers! All party members take ${dmg} damage!`;
    }
    return `⏳ Doom in ${state.boss._doom} turn${state.boss._doom===1?'':'s'}...`;
  }
  return null;
}


  return {
    bossUseAbility:_bossUseAbility,
    bossBasicAttack:_bossBasicAttack,
    advanceLeader:_advanceLeader,
    checkPartyDefeated:_checkPartyDefeated,
    tickDoom:_tickDoom,
  };
}

module.exports = { createRaidMechanics };
