export function createRaidStarter({ partyState, getUid, bossList, resolveCombatStats, setBattleMode, setRaidState, showArena }) {
function _buildFighter(c) {
  // Same numbers as farming/auto-battle and duels: base + equipment (+Dwarf/Titan
  // gear bonus) + food buffs + race + companion, max HP incl. armor HP.
  const { str, int: int_, def, dex, maxHp, maxMana } = resolveCombatStats(c);

  return {
    uid:       c.uid || c.id || '?',
    name:      c.name || 'Unknown',
    rank:      c.rank || 'Wanderer',
    level:     c.level || 1,
    charClass: c.charClass || 'Warrior',
    avatarUrl: c.avatarUrl || c.avatar || '',
    race:      c.race || '',
    companion: c.companion?.name || '',
    companionLevel: c.companionLevel || 1,
    hp:        c.hp   ?? maxHp,
    maxHp,
    mana:      c.mana ?? maxMana,
    maxMana,
    str, int: int_, def, dex,
    status: 'alive',
  };
}

function startBossRaid(party, bossTemplate) {
  
  setBattleMode('boss');
  const boss = bossTemplate || bossList[0];

  // Apply leader-set member order if saved on the party document
  let orderedParty = party;
  if (partyState.party?.memberOrder && Array.isArray(partyState.party.memberOrder) && partyState.party.memberOrder.length > 0) {
    const orderMap = {};
    partyState.party.memberOrder.forEach((uid, i) => { orderMap[uid] = i; });
    orderedParty = [...party].sort((a, b) => {
      const ai = orderMap[a.uid] ?? 999;
      const bi = orderMap[b.uid] ?? 999;
      return ai - bi;
    });
  }

  // Build fighter objects from party members
  const raidParty = orderedParty.map(p => _buildFighter(p));
  

  const raidState = {
    boss: {
      ...boss.base,
      name: boss.name,
      id: boss.id,
      imageUrl: boss.imageUrl || '',
      icon: boss.icon || '👹',
      // Keep abilities as structured array; _bossUseAbility reads .type
      abilities: boss.abilities || [],
      maxHp: boss.base.hp,
      _iceArmor: 0, _doom: 0, _shield: 0, _reflect: 0, _berserked: false,
    },
    party: raidParty,
    leaderIdx: 0,
    myIdx: raidParty.findIndex(p => p.uid === getUid()) ?? 0,
    runId: Date.now() + '-' + Math.random().toString(36).slice(2, 8),
    log: [`🛡️ Raid starts! ${raidParty.map(p=>p.name).join(', ')} vs ${boss.name}!`],
    status: 'active',
    turn: 1,
    currentTurnIdx: 0, // index into party array whose turn it is
  };

  setRaidState(raidState);
  showArena();
  const isDeityEncounter = /deity|god|divine/i.test(boss.name || '');
  window.FOLAudio?.setEncounter(isDeityEncounter ? 'deity' : 'boss');
  window.FOLMotion?.play(document.getElementById('boss-raid-arena'), isDeityEncounter ? 'glow' : 'encounter', `raid-start:${raidState.runId}`);
};


  return { startBossRaid };
}
