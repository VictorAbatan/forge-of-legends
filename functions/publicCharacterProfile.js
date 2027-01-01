"use strict";

function publicCharacterProfile(character, uid) {
  const profile = { uid };
  const textFields = { name: 80, rank: 40, faction: 100, bio: 2000, race: 40, charClass: 40, avatarUrl: 2000 };
  for (const [field, maxLength] of Object.entries(textFields)) {
    if (typeof character?.[field] === "string") profile[field] = character[field].slice(0, maxLength);
  }
  if (Number.isFinite(character?.level)) profile.level = character.level;
  if (typeof character?.isDeity === "boolean") profile.isDeity = character.isDeity;
  if (Array.isArray(character?.achievements)) {
    profile.achievements = character.achievements
      .filter((value) => typeof value === "string")
      .slice(0, 100);
  }
  const leaveInfo = character?.factionLeaveInfo;
  if (leaveInfo && typeof leaveInfo === "object" && !Array.isArray(leaveInfo)) {
    profile.factionLeaveInfo = {
      ...(typeof leaveInfo.task === "string" ? { task: leaveInfo.task.slice(0, 500) } : {}),
      ...(typeof leaveInfo.taskCompleted === "boolean" ? { taskCompleted: leaveInfo.taskCompleted } : {}),
    };
  }
  return profile;
}

module.exports = { publicCharacterProfile };
