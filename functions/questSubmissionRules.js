"use strict";

function oneTimeQuestClaimBlock(quest, uid, submissions) {
  if (quest?.completionType !== "one_time") return null;

  const completedBy = Array.isArray(quest.completedBy) ? quest.completedBy : [];
  if (completedBy.some((entry) => entry && entry.uid && entry.uid !== uid)) {
    return "This one-time quest has already been claimed by another player.";
  }

  if (submissions.some((submission) =>
    submission.status === "approved" && submission.rewarded === true)) {
    return "Your one-time quest reward was already claimed.";
  }

  return null;
}

module.exports = { oneTimeQuestClaimBlock };
