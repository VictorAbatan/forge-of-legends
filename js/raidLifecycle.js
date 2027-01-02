export function createRaidLifecycle({ partyState, getUid, getRaidRunId, setRaidState, resetLaunchGuard, resetSuppressGuard, suppressNextSnapshot, db, doc, updateDoc, raidAction }) {
window.resetBossRaid = function() {
  const runId = getRaidRunId?.();
  setRaidState(null);
  resetLaunchGuard(); // allow a new raid to launch cleanly
  // Robustly hide all raid-related UI
  const arena = document.getElementById('boss-raid-arena');
  if (arena) arena.style.display = 'none';
  const raidResult = document.getElementById('raid-result');
  if (raidResult) raidResult.style.display = 'none';
  const raidLog = document.getElementById('raid-log');
  if (raidLog) raidLog.innerHTML = '<div class="battle-log-entry">🔥 Raid begins...</div>';
  window._raidState = 'init';

  // Always re-enable and re-bind the Back to Raids button in case of stale UI
  const backBtn = document.querySelector('#raid-result button.btn-primary');
  if (backBtn) {
    backBtn.disabled = false;
    backBtn.onclick = function() { window.resetBossRaid(); };
  }

  // Clear raid from Firestore (leader only — one write covers everyone).
  // Members set a suppress flag so the snapshot re-trigger is ignored for one cycle.
  if (partyState.id && partyState.party) {
    if (partyState.party.leader === getUid()) {
      // Leader clears Firestore for everyone
      raidAction?.('clear', { partyId:partyState.id }).catch(() => {});
    } else {
      // Member: Firestore still shows raid.active=true until the leader clears it.
      // Suppress the next snapshot re-trigger so we don't get bounced back in.
      suppressNextSnapshot();
    }
  } else if (runId) {
    raidAction?.('clearSolo', { runId }).catch(() => {});
  }

  window.showBossSelect();
  window.FOLAudio?.setEncounter(null);
};

// ── Force-end a stuck raid (any member can call; leader clears Firestore for all) ──
window.forceEndRaid = async function() {
  const runId = getRaidRunId?.();
  if (!partyState.id && !runId) {
    window.showToast('No active party found.', 'error');
    return;
  }
  const isLeader = partyState.party && partyState.party.leader === getUid();
  // Reset local state for everyone
  setRaidState(null);
  resetLaunchGuard();
  resetSuppressGuard();
  const arena = document.getElementById('boss-raid-arena');
  if (arena) arena.style.display = 'none';
  const raidResult = document.getElementById('raid-result');
  if (raidResult) raidResult.style.display = 'none';
  const raidLog = document.getElementById('raid-log');
  if (raidLog) raidLog.innerHTML = '<div class="battle-log-entry">🔥 Raid begins...</div>';
  window._raidState = 'init';

  if (isLeader) {
    try {
      await raidAction('clear', { partyId:partyState.id });
      window.showToast('Raid ended and cleared for all members.', 'success');
    } catch (e) {
      window.showToast('Failed to clear raid from server: ' + e.message, 'error');
    }
  } else if (!partyState.id && runId) {
    try {
      await raidAction('clearSolo', { runId });
      window.showToast('Solo raid ended.', 'success');
    } catch (e) {
      window.showToast('Failed to clear solo raid: ' + e.message, 'error');
    }
  } else {
    // Non-leader: suppress re-trigger and return to party screen
    suppressNextSnapshot();
    window.showToast('Exited raid. Ask the leader to end it for everyone.', 'info');
  }
  window.showBossSelect();
  window.FOLAudio?.setEncounter(null);
};


  return { resetBossRaid:window.resetBossRaid, forceEndRaid:window.forceEndRaid };
}
