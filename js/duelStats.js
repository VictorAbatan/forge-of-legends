// Resolve the stat used by a chat duel action, including active buffs.
export function resolveDuelAttackStat(fighter, skillStat, state = {}) {
  const defaults = {
    Mage: 'int', Scholar: 'int', Arcanist: 'int', Cleric: 'int', Summoner: 'int',
    Ranger: 'dex', Rogue: 'dex', Hunter: 'dex', Assassin: 'dex', Guardian: 'def',
  };
  const stat = ['str', 'int', 'def', 'dex'].includes(skillStat)
    ? skillStat : (defaults[fighter.charClass] || 'str');
  return Math.round((fighter[stat] ?? 10) * (1 + (state['buff_' + stat] || 0)));
}

// Preserve a configured stance. Characters without one can use their unlocked class skills.
export function resolveDuelStance(character, selectedIndex, trees) {
  const configured = character.stances?.[selectedIndex ?? 0];
  if (configured?.skills?.length) return configured;
  const ranks = ['Wanderer', 'Follower', 'Disciple', 'Master', 'Exalted', 'Crown', 'Supreme', 'Legend', 'Myth', 'Eternal'];
  const rank = Math.max(0, ranks.indexOf(character.rank || 'Wanderer'));
  const tree = trees?.[character.charClass];
  if (!tree) return null;
  const tiers = ['basic', 'intermediate', 'advanced'].slice(0, Math.min(3, rank + 1));
  const skills = tiers.flatMap(tier => (tree[tier] || []).map(skill => skill.name).filter(Boolean));
  return skills.length ? { name: 'Class skills', skills } : null;
}
