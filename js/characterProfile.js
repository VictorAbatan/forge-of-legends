// Character profile fields in the player dashboard.
export function getStatAllocationSync(character, base, pending) {
  if (base && pending && Object.keys(pending).some(key => pending[key] !== base[key])) return null;
  return {
    stats: { ...(character.stats || { str: 10, int: 10, def: 10, dex: 10 }) },
    points: character.statPoints ?? 0,
  };
}

export function renderCharacterProfile(c, {
  set, classIcon, deityIcon, deityArt, getActiveFoodDesc,
  resolveContinentFromLocation, rankOrder, document: doc = document,
}) {
  // Character profile
  set("prof-name",         c.name);
  set("prof-name-display", c.name);
  set("prof-title",        (c.titles||[])[0] || "");
  set("prof-rank-badge",   `Rank: ${c.rank||"Wanderer"}`);
  set("prof-race",         c.race       || "—");
  set("prof-race-attr",    c.raceAttr   || "—");
  const buffDesc = getActiveFoodDesc(c);
  const buffEl = doc.getElementById('prof-active-buffs');
  if (buffEl) buffEl.textContent = buffDesc || 'None';
  set("prof-class",        `${classIcon} ${c.charClass||"—"}`);
  set("prof-class-role",   c.classRole  || "—");
  set("prof-deity",        `${deityIcon} ${c.deity||"—"}`);
  set("prof-deity-title",  c.deityTitle || "—");
  // Show deity art in character sheet if available
  const deityArtUrl = deityArt[c.deity];
  const deityArtEl = doc.getElementById("prof-deity-art");
  if (deityArtEl && deityArtUrl) {
    deityArtEl.className = 'deity-art';
    deityArtEl.innerHTML = `<img src="${deityArtUrl}" alt="${c.deity}" />`;
    deityArtEl.style.display = "flex";
  }
  set("prof-blessing",     c.blessing   || "—");
  set("prof-blessing-desc",c.blessingDesc||"—");
  // Show kingdom and continent together, just like in Overview
  const kingdom = c.kingdom || c.location || "—";
  const continent = c.continent || c.travelContinent || resolveContinentFromLocation(c) || "—";
  set("prof-kingdom", `${kingdom}${continent ? ' — ' + continent : ''}`);
  set("prof-continent", continent);
  set("prof-profession",   c.profession || "None yet");
  set("prof-faction",      c.faction    || "None yet");
  // Always refresh companion EXP/level UI using new PET GROWTH curve
  const hasUnlocked = (rankOrder.indexOf(c.rank) >= 1) || c.isDeity;   // Follower+ (was a bogus rank list that locked out Master and Crown+)
  if (c.companion && typeof c.companion === 'object' && c.companion.name) {
    const COMPANION_EXP_TABLE = [1000, 1800, 3000, 4200, 5700, 7000, 9600, 12000, 15000, 15000] /* EXP needed to leave level N is [N-1]: 1→2 = 1000 … 9→10 = 15000 (was shifted one level) */;
    let compLevel = c.companionLevel || 1;
    let compExp = c.companionExp || 0;
    let compXpMax = COMPANION_EXP_TABLE[compLevel-1] || 1000;
    while (compLevel < 10 && compExp >= compXpMax) {
      compExp -= compXpMax;
      compLevel++;
      compXpMax = COMPANION_EXP_TABLE[compLevel-1] || compXpMax;
    }
    set("prof-companion", `${c.companion.name} (Lv.${compLevel} — ${compExp}/${compXpMax} EXP)`);
  } else if (hasUnlocked) {
    set("prof-companion", "None yet");
  } else {
    set("prof-companion", "Unlocks at Follower rank");
  }
  set("prof-sex",          c.sex        || "—");
  set("prof-age",          c.age        || "—");
  set("prof-bio",          c.bio        || "No history written yet.");

}
