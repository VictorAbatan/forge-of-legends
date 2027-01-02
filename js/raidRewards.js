export function createRaidRewards({ getRaidState, getUid, getCharData, getPartyId, claimReward, applyKillRewardLocal, setBalance, displayLevel }) {
  let lastClaimError = null;
  async function _claimRaidRewardServer(partyId) {
    lastClaimError = null;
      try { return await claimReward(partyId, getRaidState()?.runId); }
    catch (error) { lastClaimError = error; return null; }
  }
  function raidResultHtml(bossName, reward) {
    const safeName = String(bossName || 'Boss').replace(/[&<>]/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;'}[ch]));
    if (reward?.pending) return `<div class="battle-result-log-line">Claiming your reward for defeating ${safeName}…</div>`;
    if (reward?.failed) return `<div class="battle-result-log-line">Reward could not be saved: ${reward.failed}</div>`;
    if (typeof reward?.gold === 'number') return `<div class="battle-result-log-line">🏆 ${safeName} defeated! You earned ${reward.gold} gold and ${reward.exp} EXP.</div>`;
    if (reward && Object.keys(reward).length === 0) return `<div class="battle-result-log-line">This raid reward was already claimed.</div>`;
    return `<div class="battle-result-log-line">Defeated ${safeName}. Your reward is being checked.</div>`;
  }

function _showRaidResult() {
  const s = getRaidState();
  // Close skill menu and action buttons
  document.getElementById('raid-skill-menu').style.display  = 'none';
  document.getElementById('raid-turn-actions').style.display = 'none';
  document.getElementById('raid-waiting-msg').style.display  = 'none';
  // Show result as fixed centered overlay (needs flex for centering)
  const resultEl = document.getElementById('raid-result');
  resultEl.style.display = 'flex';
  window.FOLMotion?.play(resultEl, 'milestone', `raid-result:${s.runId}:${s.status}`);
  window.FOLAudio?.setEncounter(null);

  const isWin = s.status === 'victory';
  document.getElementById('raid-result-icon').textContent  = isWin ? '🏆' : '💀';
  document.getElementById('raid-result-title').textContent = isWin ? 'RAID COMPLETE!' : 'PARTY WIPED';

  const logEl = document.getElementById('raid-result-log');
  if (isWin) {
    // _showRaidResult runs on EVERY arena re-render while the raid is over (each party
    // snapshot), so the claim must be strictly once per raid. The SERVER also enforces it
    // (once per runId, plus a cooldown); this local gate just avoids pointless calls.
    const _rk = 'raidPaid:' + getUid() + ':' + (s.runId || ((s.boss && s.boss.id) + '|' + ((s.log && s.log[0]) || '')));
    window._raidRewardCache = window._raidRewardCache || {};
    let _rw = window._raidRewardCache[_rk];
    let _claimedEarlier = false;
    try { _claimedEarlier = !!localStorage.getItem(_rk); } catch (_) {}
    let _payNow = false;
    if (!_rw && !_claimedEarlier && getCharData()) {
      _rw = { pending: true };
      window._raidRewardCache[_rk] = _rw;
      try { localStorage.setItem(_rk, '1'); } catch (_) {}
      _payNow = true;
    }
    logEl.innerHTML = raidResultHtml(s.boss.name, _rw);
    if (_payNow && getCharData()) {
      const _bossName = s.boss.name;
      _claimRaidRewardServer(getPartyId()).then(res => {
        const showNow = () => { const el = document.getElementById('raid-result-log'); if (el) el.innerHTML = raidResultHtml(_bossName, window._raidRewardCache[_rk]); };
        if (!res) {
          const code = lastClaimError?.code || '';
          const retryable = ['', 'functions/unavailable', 'functions/internal', 'functions/unknown', 'functions/deadline-exceeded'].includes(code);
          if (retryable) {
            // Network problem — release the claim so the next render can retry.
            delete window._raidRewardCache[_rk];
            try { localStorage.removeItem(_rk); } catch (_) {}
            window.showToast('Raid reward failed to save. Retrying…', 'error');
          } else if (code === 'functions/already-exists') {
            window._raidRewardCache[_rk] = {};          // shows "already claimed"
          } else {
            window._raidRewardCache[_rk] = { failed: lastClaimError?.message || 'The raid reward was refused.' };
          }
          showNow();
          return;
        }
        window._raidRewardCache[_rk] = { gold: res.gold, exp: res.expGain };
        applyKillRewardLocal({ local: res.local, px: res.px }, { items: [] });
        setBalance(getCharData().gold);
        if (res.px.leveledUp) window.showToast(`🎉 Level Up! ${res.px.newRank} Lv.${displayLevel(res.px.newLevel)}`, 'success');
        showNow();
      }).catch(() => {});
    }
  } else {
    logEl.innerHTML = `<div class="battle-result-log-line">No rewards. No death penalty — prepare better next time.</div>`;
  }
}


  return { showRaidResult:_showRaidResult };
}
