"use strict";

function raidClaimDenial({ runClaimed, lastRunId, requestedRunId, lastAt, now, minGapMs }) {
  if (runClaimed || lastRunId === requestedRunId) return "already-exists";
  if (lastAt && now - lastAt < minGapMs) return "resource-exhausted";
  return null;
}

module.exports = { raidClaimDenial };
