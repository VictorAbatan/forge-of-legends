// Consumable effects and their dashboard updates.
export function createConsumableActions({
  getCharData, isAutoBattleRunning, itemAction, inkConfirm, refreshCharData,
  syncAllDisplays, logActivity, incrementQuest, renderBattlePotionStrip,
  updateZoneLocks, openClassPickerModal, openRacePickerModal, openDeityPickerModal,
}) {
async function _useItemInner(itemName, kind) {
  if (!(getCharData()?.inventory || []).some(i => i.name === itemName)) return;

  // Confirmations are only a speed bump in the browser — the SERVER re-checks everything
  // (it owns the item, the effect size, the once-per-day rule and the cooldown).
  if (itemName === 'Resurrection Potion') {
    if (!getCharData()?.isDead) {
      window.showToast('You are not dead. Save this for when you need it.', 'info');
      return;
    }
    if (!await inkConfirm('Use your <b>Resurrection Potion</b>?<br><span style="font-size:0.85rem;color:var(--ash)">You will be instantly revived at full HP and Mana.</span>')) return;
  } else if (itemName === 'Class Reset Potion') {
    if (!await inkConfirm('Use <b>Class Reset Potion</b>?<br><span style="font-size:0.85rem;color:var(--ash)">Your class, skills, and stances will be cleared. Stat points earned are kept.</span>')) return;
  } else if (itemName === 'Stat Reset Potion') {
    if (!await inkConfirm('Use <b>Stat Reset Potion</b>?<br><span style="font-size:0.85rem;color:var(--ash)">All stats reset to 10. Your earned stat points are refunded for redistribution.</span>')) return;
  } else if (itemName === 'Race Rebirth Potion') {
    if (!await inkConfirm('Use <b>Race Rebirth Potion</b>?<br><span style="font-size:0.85rem;color:var(--ash)">Your race and racial attribute will be cleared. Choose a new race.</span>')) return;
  } else if (itemName === 'Divine Shift Potion') {
    if (!await inkConfirm('Use <b>Divine Shift Potion</b>?<br><span style="font-size:0.85rem;color:var(--ash)">Your deity will be cleared and Faith Level reset to 0. Choose a new deity.</span>')) return;
  }

  // The SERVER removes one item and applies the effect in a single transaction.
  const res = await itemAction('useItem', { name: itemName, kind });

  // Adopt the authoritative numbers (battle-safe: refreshCharData keeps live battle HP/mana/inventory).
  const _idle = !isAutoBattleRunning() && document.getElementById('battle-arena')?.style.display === 'none';
  await refreshCharData();
  if (!_idle) {
    // mid-battle the on-screen inventory is kept as-is, so take the used item off it here
    const localInv = (getCharData().inventory || []).map(i => ({ ...i }));
    const li = localInv.findIndex(i => i.name === itemName);
    if (li !== -1) { if ((localInv[li].qty ?? 1) > 1) localInv[li].qty--; else localInv.splice(li, 1); }
    getCharData().inventory = localInv;
  }
  window._allInvItems = getCharData().inventory || [];

  // ── effects that open a follow-up screen ──
  if (res.effect === 'resurrect') {
    const banner   = document.getElementById('battle-dead-banner');
    const zoneArea = document.getElementById('battle-zone-select');
    if (banner)   banner.style.display   = 'none';
    if (zoneArea) zoneArea.style.display = 'block';
    updateZoneLocks();
    syncAllDisplays(getCharData());
    window._refreshInvDisplay();
    window.showToast('💀➡️✨ Resurrection Potion used — you have returned!', 'success');
    window.FOLMotion?.play(document.getElementById('toast'), 'reward', `consumable:${itemName}:${Date.now()}`);
    logActivity('💀', `Used a <b>Resurrection Potion</b> and returned from death.`, '#c9a84c');
    return;
  }
  if (res.effect === 'classReset') {
    syncAllDisplays(getCharData()); window._refreshInvDisplay();
    logActivity('⚗️', 'Used a <b>Class Reset Potion</b>. Class cleared — choosing again.', '#c9a84c');
    openClassPickerModal();
    return;
  }
  if (res.effect === 'statReset') {
    syncAllDisplays(getCharData()); window._refreshInvDisplay();
    window.showToast(`🔄 Stat Reset! ${res.earnedPoints} stat points refunded.`, 'success');
    logActivity('🔄', `Used a <b>Stat Reset Potion</b>. Stats reset to base, ${res.earnedPoints} points refunded.`, '#c9a84c');
    window.switchPanel?.('character');
    return;
  }
  if (res.effect === 'raceReset') {
    syncAllDisplays(getCharData()); window._refreshInvDisplay();
    logActivity('🌀', 'Used a <b>Race Rebirth Potion</b>. Race cleared — choosing again.', '#c9a84c');
    openRacePickerModal();
    return;
  }
  if (res.effect === 'deityReset') {
    syncAllDisplays(getCharData()); window._refreshInvDisplay();
    logActivity('🔮', 'Used a <b>Divine Shift Potion</b>. Deity cleared, Faith reset to 0.', '#c9a84c');
    openDeityPickerModal();
    return;
  }

  // ── potions, buffs and food ──
  let toastMsg = '';
  if (res.effect === 'hp')            toastMsg = `Used ${itemName} — restored ${res.applied} HP (+${Math.round(res.pct*100)}% of max)`;
  else if (res.effect === 'mana')     toastMsg = `Used ${itemName} — restored ${res.applied} Mana (+${Math.round(res.pct*100)}% of max)`;
  else if (res.effect === 'expBuff')  toastMsg = `Used ${itemName} — +${res.pct}% EXP gain active for 3 hours!`;
  else if (res.effect === 'luckBuff') toastMsg = `Used ${itemName} — +${res.pct}% Luck active for 3 hours!`;
  else if (res.effect === 'food')     toastMsg = res.stat
    ? `Consumed ${itemName} — +${Math.round(res.pct*100)}% ${res.stat.toUpperCase()} for ${res.dur} mins!`
    : `Consumed ${itemName}`;

  // Sync every display immediately
  syncAllDisplays(getCharData());
  window._refreshInvDisplay(); // re-render keeping the active tab filter

  if (toastMsg) {
    window.showToast(toastMsg, 'success');
    window.FOLMotion?.play(document.getElementById('toast'), 'confirm', `consumable:${itemName}:${Date.now()}`);
  }
  await incrementQuest(kind, 1);
  logActivity('🧪', `Used <b>${itemName}</b>.`, '#888');
  // Re-render potion strip if battle is active
  if (document.getElementById('battle-arena')?.style.display !== 'none') renderBattlePotionStrip();
}

// Wrapper: when the SERVER says the item is already gone (second tab, double
// click), _consumeOne aborts the write before any effect is applied — tell the
// player and resync instead of leaving a phantom item on screen.
window.useItem = async function(itemName, kind) {
  try {
    return await _useItemInner(itemName, kind);
  } catch (e) {
    if (e && e.userAbort) {
      window.showToast(e.message, 'error');
      if (!isAutoBattleRunning()) { try { await refreshCharData(); } catch (_) {} }
      window._refreshInvDisplay?.();
      return;
    }
    throw e;
  }
};

}
