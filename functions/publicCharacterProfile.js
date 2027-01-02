"use strict";

function publicCharacterProfile(character, uid) {
  const profile = { uid };
  const textFields = { name: 80, rank: 40, faction: 100, race: 40, charClass: 40, avatarUrl: 2000 };
  for (const [field, maxLength] of Object.entries(textFields)) {
    if (typeof character?.[field] === "string") profile[field] = character[field].slice(0, maxLength);
  }
  if (Number.isFinite(character?.level)) profile.level = character.level;
  if (typeof character?.isDeity === "boolean") profile.isDeity = character.isDeity;
  profile.nameLower = String(profile.name || "").trim().toLocaleLowerCase("en");
  profile.directoryVisible = character?.directoryVisible !== false;
  return profile;
}

module.exports = { publicCharacterProfile };
