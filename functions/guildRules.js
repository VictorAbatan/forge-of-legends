"use strict";

function guildPromotionDenial({ actorUid, actor, guild, targetUid, target, newRank }) {
  if (!actor?.guildId || actor.guildId !== guild?.id) return "You are not in this guild.";
  if (!guild || !Array.isArray(guild.members) || !guild.members.some(member => member.uid === targetUid))
    return "That player is not a member of your guild.";
  const actorMember = guild.members.find(entry => entry.uid === actorUid);
  if (!actorMember || actorMember.rank !== actor.guildRank)
    return "Your guild role data is out of sync; ask a deity to repair it.";
  if (target?.guildId !== actor.guildId) return "That character is no longer in your guild.";

  const member = guild.members.find(entry => entry.uid === targetUid);
  if (!target || member.rank !== target.guildRank) return "Guild role data is out of sync; ask a deity to repair it.";
  if (actor.guildRank !== "Leader" && actor.guildRank !== "Officer")
    return "Only Leaders and Officers can change guild roles.";
  if (actor.guildRank === "Leader" && guild.leaderId !== actorUid)
    return "Only the recorded guild leader can manage officer roles.";
  if (newRank === "Leader") {
    return actor.guildRank === "Leader" && guild.leaderId === actorUid && targetUid !== actorUid
      ? null
      : "Only the recorded guild leader can transfer leadership to another member.";
  }
  if (guild.leaderId === targetUid) return "The guild leader role cannot be changed here.";
  if (actor.guildRank === "Officer" && member.rank !== "Member")
    return "Officers can only change Member roles.";
  return null;
}

module.exports = { guildPromotionDenial };
