// Equipment selection and actions for the player dashboard.
export function createEquipmentActions({
  ALL_WEAPON_NAMES, ALL_ARMOR_NAMES, getItemIcon, renderItemArtwork, itemAction,
  renderEquipPanel, populateDashboard, showToast,
}) {
window.closeEquipModal = function() {
  const m = document.getElementById('equip-modal');
  if (m) m.style.display = 'none';
};

window.unequipSlot = async function(type) {
  try {
    const _res = await itemAction('unequip', { slot: type });
    if (window._charData) {
      if (!window._charData.equipment) window._charData.equipment = {};
      window._charData.equipment[type] = _res.equipment[type];
      window._charData.equipment[type + 'Iid'] = _res.equipment[type + 'Iid'];
    }
    renderEquipPanel(window._charData || {});
    window.FOLMotion?.play(document.querySelector(`.equip-slot-card[data-slot="${type}"]`) || document.getElementById('panel-character'), 'confirm', `unequip:${type}:${Date.now()}`);
    populateDashboard(window._charData);
    showToast(type === 'weapon' ? 'Weapon unequipped.' : 'Armor unequipped.', 'info');
  } catch(e) {
    showToast(e?.userAbort ? e.message : 'Failed to unequip. Try again.', 'error');
  }
};
window.openEquipModal = function(type) {
  const modal = document.getElementById('equip-modal');
  // Keep the fixed overlay outside animated/overflow-clipped dashboard panels.
  if (modal && modal.parentElement !== document.body) document.body.appendChild(modal);
  const list = document.getElementById('equip-modal-list');
  const title = document.getElementById('equip-modal-title');
  const btn = document.getElementById('btn-equip-confirm');
  const error = document.getElementById('equip-modal-error');
  let selected = null;
  error.textContent = '';
  btn.disabled = true;
  btn.onclick = null;

  // Filter inventory for correct type using explicit name lists
  const inv = window._allInvItems || [];
  // Strip +N suffix before matching so enchanted items (e.g. "Iron Dagger +2") are included
  // Also exclude whatever is already equipped in this slot
  const currentEquip = (window._charData?.equipment?.[type] || '').replace(/\s*\+\d+$/, '').trim();
  const equippedIid  = window._charData?.equipment?.[type + 'Iid'] || '';
  let _legacySkipped = false;
  let rawFiltered = inv.filter(i => {
    const base = (i.name || '').replace(/\s*\+\d+$/, '').trim();
    if (type === 'weapon') {
      if (!(i.type === 'weapon' || i.type === 'equipment') || !ALL_WEAPON_NAMES.includes(base)) return false;
    } else {
      if (!(i.type === 'armor' || i.type === 'equipment') || !ALL_ARMOR_NAMES.includes(base)) return false;
    }
    // Exclude ONLY the exact copy that is equipped (other copies of the same gear stay selectable).
    // Old saves with no recorded iid: skip just the first matching copy.
    if (equippedIid) {
      if (i.iid === equippedIid) return false;
    } else if (currentEquip && base === currentEquip && !_legacySkipped) {
      _legacySkipped = true;
      return false;
    }
    return true;
  });
  // Deduplicate — one entry per base name, keeping the highest enchant level
  // Identical copies (same gear, same enchant, same grade) collapse into one row with a ×N count;
  // copies that differ (e.g. +0 vs +2) each get their own row so you can pick the exact one.
  const _seenBases = new Map();
  const _copyCount = new Map();
  rawFiltered.forEach(i => {
    const base = (i.name || '').replace(/\s*\+\d+$/, '').trim();
    const lvl  = i.enchantLevel || parseInt((i.name || '').match(/\+(\d+)$/)?.[1] || '0');
    const key  = base + '|' + lvl + '|' + (i.grade || '');
    if (!_seenBases.has(key)) _seenBases.set(key, i);
    _copyCount.set(key, (_copyCount.get(key) || 0) + 1);
  });
  const _countFor = (i) => {
    const base = (i.name || '').replace(/\s*\+\d+$/, '').trim();
    const lvl  = i.enchantLevel || parseInt((i.name || '').match(/\+(\d+)$/)?.[1] || '0');
    return _copyCount.get(base + '|' + lvl + '|' + (i.grade || '')) || 1;
  };
  // Sort: by enchant level desc (enchanted first), then alphabetically
  let filtered = Array.from(_seenBases.values()).sort((a, b) => {
    const ea = a.enchantLevel || 0, eb = b.enchantLevel || 0;
    if (eb !== ea) return eb - ea;
    return (a.name || '').localeCompare(b.name || '');
  });

  // Modal title
  title.textContent = type === 'weapon' ? 'Equip Weapon' : 'Equip Armor';

  // List items
  if (filtered.length === 0) {
    list.innerHTML = `<div style="color:var(--text-dim);font-size:0.95rem;padding:18px 0;text-align:center">No ${type === 'weapon' ? 'weapons' : 'armor'} available in inventory.</div>`;
    btn.disabled = true;
    modal.style.display = 'flex';
    return;
  }
  list.innerHTML = filtered.map((item, idx) => {
    const baseName     = (item.name || '').replace(/\s*\+\d+$/, '');
    const enchantLevel = item.enchantLevel || 0;
    const enchantBadge = enchantLevel > 0
      ? `<span style="font-family:var(--font-mono);font-size:0.58rem;padding:1px 6px;border-radius:5px;background:rgba(201,168,76,0.12);border:1px solid rgba(201,168,76,0.3);color:var(--gold);margin-left:4px">✨ +${enchantLevel}</span>`
      : '';
    const gradeBadge = item.grade
      ? `<span style="font-family:var(--font-mono);font-size:0.55rem;padding:1px 5px;border-radius:5px;margin-left:4px;background:rgba(128,128,128,0.1);color:var(--text-dim)">${item.grade}</span>`
      : '';
    return `<div class="equip-modal-item" data-idx="${idx}" tabindex="0" style="display:flex;align-items:center;gap:10px;padding:10px 8px;cursor:pointer;border-radius:8px;border:1px solid transparent;margin-bottom:6px;transition:background 0.15s">
      <span class="equip-modal-art">${renderItemArtwork(baseName)}</span>
      <span style="flex:1;font-size:0.92rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${baseName}${gradeBadge}${enchantBadge}</span>
      ${_countFor(item) > 1 ? `<span style="font-family:var(--font-mono);font-size:0.7rem;color:var(--text-dim)">×${_countFor(item)}</span>` : ''}
    </div>`;
  }).join('');

  // Selection logic
  Array.from(list.children).forEach((el, idx) => {
    el.onclick = () => select(idx);
    el.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') select(idx); };
  });
  function select(idx) {
    selected = filtered[idx];
    Array.from(list.children).forEach((el, i) => {
      el.style.background = i === idx ? 'rgba(201,168,76,0.08)' : '';
      el.style.borderColor = i === idx ? 'var(--gold-dim)' : 'transparent';
    });
    btn.disabled = false;
  }

  btn.onclick = async () => {
    if (!selected) return;
    btn.disabled = true;
    error.textContent = '';
    try {
      // Always store the base name — enchant level lives on the inventory item
      const storeName = (selected.name || '').replace(/\s*\+\d+$/, '').trim();
      // Also record WHICH copy is equipped (unique id) so its own enchant is the one used
      // The SERVER checks you own the item and that it fits this slot, and records the exact copy.
      const _eqRes = await itemAction('equip', { slot: type, iid: selected.iid || '', name: selected.name });
      if (window._charData) {
        if (!window._charData.equipment) window._charData.equipment = {};
        window._charData.equipment[type] = _eqRes.equipment[type];
        window._charData.equipment[type + 'Iid'] = _eqRes.equipment[type + 'Iid'];
      }
      renderEquipPanel(window._charData || {});
      populateDashboard(window._charData);
      window.FOLMotion?.play(document.querySelector(`.equip-slot-card[data-slot="${type}"]`) || document.getElementById('panel-character'), 'confirm', `equip:${type}:${selected.iid || selected.name}:${Date.now()}`);
      window.closeEquipModal();
      const enchantLevel = selected.enchantLevel || 0;
      const displayName = enchantLevel ? `${storeName} +${enchantLevel}` : storeName;
      showToast(`${displayName} is now equipped and ready for the road.`, 'success');
    } catch(e) {
      error.textContent = e?.userAbort ? e.message : 'Failed to equip. Try again.';
      btn.disabled = false;
    }
  };

  modal.style.display = 'flex';
  // Trap focus for accessibility
  setTimeout(() => { list.children[0]?.focus(); }, 100);
};

}
