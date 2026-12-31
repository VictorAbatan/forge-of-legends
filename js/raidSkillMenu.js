export function createRaidSkillMenu({ getRaidState, getUid, getCharData, battleSkills, skillData, getStances }) {
window.openRaidSkillMenu = function() {
  const menu = document.getElementById('raid-skill-menu');
  const list = document.getElementById('raid-skill-list');
  if (!menu || !list) return;
  // Pass live mana from raid party member so affordability reflects actual spent mana
  const _raidMyIdx = getRaidState()?.myIdx ?? getRaidState()?.party?.findIndex(p => p.uid === getUid()) ?? 0;
  const _raidMe = getRaidState()?.party?.[_raidMyIdx];
  fillSkillMenu(list, (s) => { window.doRaidTurn('skill', s); window.closeRaidSkillMenu(); }, _raidMe?.mana);
  menu.style.display = 'block';
};
window.closeRaidSkillMenu = function() {
  const m = document.getElementById('raid-skill-menu');
  if (m) m.style.display = 'none';
};

function fillSkillMenu(listEl, onSelect, liveMana) {
  if (!getCharData()) return;
  const RANK_ORDER_B = ["Wanderer","Follower","Disciple","Master","Exalted","Crown","Supreme","Legend","Myth","Eternal"];
  const rankIdx = RANK_ORDER_B.indexOf(getCharData().rank || "Wanderer");
  const unlockedCount = Math.max(2, rankIdx * 2 + 2);
  // liveMana: passed by boss raid / PvP for real-time affordability; falls back to charData snapshot
  const myMana = liveMana ?? getCharData().mana ?? getCharData().manaMax ?? 50;

  // Use active stance if set, otherwise full class list
  const activeIdx = window._activeStanceIdx;
  const stances   = getStances();
  let classSkills;
  let stanceName = null;
  if (activeIdx !== null && stances[activeIdx]?.skills?.length) {
    classSkills = stances[activeIdx].skills.filter(n => skillData[n]);
    stanceName  = stances[activeIdx].name;
  } else {
    classSkills = (battleSkills[getCharData().charClass] || []).slice(0, unlockedCount);
  }

  const badge = stanceName
    ? `<div class="skill-menu-stance-badge">⚔ ${stanceName}</div>`
    : '';

  listEl.innerHTML = badge + (classSkills.map(s => {
    const sk = skillData[s] || {};
    const usable = (sk.mana || 0) <= myMana;
    return `<div class="skill-menu-item" data-skill="${s}" data-usable="${usable}"
      style="opacity:${usable?1:0.45};cursor:${usable?'pointer':'not-allowed'}">
      <div class="skill-menu-item-name">${s}</div>
      <div style="font-family:var(--font-mono);font-size:0.58rem;color:var(--text-dim)">${sk.mana||0} MP · ${sk.type||'—'}</div>
    </div>`;
  }).join('') || '<div style="color:var(--text-dim);font-style:italic;font-size:0.8rem;padding:10px">No skills in this stance.</div>');

  listEl.querySelectorAll('.skill-menu-item[data-usable="true"]').forEach(el => {
    el.addEventListener('click', () => onSelect(el.dataset.skill));
  });
}

// ═══════════════════════════════════════════════════

  return { open:window.openRaidSkillMenu, close:window.closeRaidSkillMenu, fill:fillSkillMenu };
}
