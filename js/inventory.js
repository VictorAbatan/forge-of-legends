// Inventory display and material-sale interface.
import { formatGold } from "./formatting.js?v=1";
export function renderEquipPanel(charData, { getItemIcon, renderItemArtwork, EQUIP_WEAPON_STATS, EQUIP_ARMOR_STATS }) {
  const panel = document.getElementById('equip-panel');
  if (!panel) return;

  const inv = window._allInvItems || [];
  const gradeColour = { E:'#888', D:'#5dbe85', C:'#5b9fe0', B:'#c9a84c', A:'#e07060', S:'#b88fe0' };

  function resolveGrade(baseName) {
    const fromInv = inv.find(i => (i.name || '').replace(/\s*\+\d+$/, '') === baseName);
    if (fromInv?.grade) return fromInv.grade;
    if (window.ITEMS) {
      const found = window.ITEMS.find(i => i.name === baseName);
      if (found?.grade) return found.grade;
    }
    return 'E';
  }

  function makeSlotCard(slotLabel, slotType, itemName) {
    const isEmpty  = !itemName;
    const baseName = itemName ? itemName.replace(/\s*\+\d+$/, '') : '';

    // Find best enchanted match from inventory
    let enchantLevel = 0, invGrade = '';
    if (baseName) {
      const matches = inv
        .filter(i => (i.name || '').replace(/\s*\+\d+$/, '') === baseName)
        .sort((a, b) => (b.enchantLevel || 0) - (a.enchantLevel || 0));
      if (matches.length) { enchantLevel = matches[0].enchantLevel || 0; invGrade = matches[0].grade || ''; }
    }

    const grade    = invGrade || (baseName ? resolveGrade(baseName) : 'E');
    const gradeCol = gradeColour[grade] || '#888';
    const statsMap = slotType === 'weapon' ? EQUIP_WEAPON_STATS : EQUIP_ARMOR_STATS;
    const rawStats = baseName ? (statsMap[baseName] || {}) : {};
    const enchBonus = enchantLevel > 0 ? enchantLevel : 0;
    const statParts = Object.entries(rawStats).map(([k, v]) => {
      const label = k.toUpperCase();
      return enchBonus > 0
        ? `+${v}<span class="equip-item-enchant-bonus">+${enchBonus}</span> ${label}`
        : `+${v} ${label}`;
    });
    const statsHtml = statParts.length
      ? statParts.join(' &thinsp;·&thinsp; ')
      : (isEmpty ? '' : '<span style="color:var(--text-dim);font-style:italic">—</span>');

    const icon = baseName ? renderItemArtwork(baseName) : '—';
    const gradeBadge   = !isEmpty ? `<span class="equip-item-grade" style="color:${gradeCol};border-color:${gradeCol}33;background:${gradeCol}11">${grade}</span>` : '';
    const enchantBadge = enchantLevel > 0 ? `<span class="equip-item-enchant">✨ +${enchantLevel}</span>` : '';
    const displayName  = isEmpty
      ? `<span class="equip-item-name equip-item-none">— None —</span>`
      : `<span class="equip-item-name">${baseName}</span>`;

    return `
      <div class="equip-item-card${isEmpty ? ' equip-item-empty' : ''}">
        <div class="equip-item-slot-label">${slotLabel}</div>
        <div class="equip-item-row">
          <span class="equip-item-icon">${icon}</span>
          <div class="equip-item-info">
            <div class="equip-item-nameline">${displayName}${gradeBadge}${enchantBadge}</div>
            ${statsHtml ? `<div class="equip-item-stats">${statsHtml}</div>` : ''}
          </div>
          <div style="display:flex;flex-direction:column;gap:4px;align-items:flex-end">
            <button class="equip-item-change-btn" onclick="openEquipModal('${slotType}')">Change</button>
            ${!isEmpty ? `<button class="equip-item-unequip-btn" onclick="unequipSlot('${slotType}')">Remove</button>` : ''}
          </div>
        </div>
      </div>`;
  }

  panel.innerHTML =
    makeSlotCard('WEAPON', 'weapon', charData.equipment?.weapon || '') +
    makeSlotCard('ARMOR',  'armor',  charData.equipment?.armor  || '');
}


export function createInventorySystem({
  getItemType, getItemIcon, renderItemArtwork, getCharData, itemAction, refreshCharData,
  syncAllDisplays, logActivity, inkConfirm,
}) {
window.renderInventory = function(items) {
  const grid = document.getElementById("inventory-grid");
  if (!grid) return;

  if (!items || items.length === 0) {
    const activeTab = window._activeInvTab || "all";
    if (activeTab === "ingredient") {
      // Deity Ingredients tab — no items means none granted yet; the tracker below handles display
      grid.innerHTML = '';
      return;
    }
    const emptyMessages = {
      consumable: "No consumables yet. Craft or buy potions and food from the market.",
      material:   "No materials yet. Gather resources or defeat monsters to collect them.",
      equipment:  "No equipment yet. Craft weapons and armor or buy from a vendor.",
      all:        "Your inventory is empty. Defeat monsters, gather resources, or buy from the market.",
    };
    const msg = emptyMessages[activeTab] || emptyMessages.all;
    grid.innerHTML = `<div style="grid-column:1/-1;text-align:center;padding:40px;color:var(--text-dim);font-style:italic;font-size:0.88rem">${msg}</div>`;
    return;
  }

  // Expand equipment items into individual cards (one per unit so each can be enchanted separately)
  const expandedItems = [];
  items.forEach(item => {
    const type = getItemType(item.name);
    if (type === 'equipment') {
      const qty = item.qty ?? 1;
      for (let i = 0; i < qty; i++) expandedItems.push({...item, qty: 1});
    } else {
      expandedItems.push(item);
    }
  });

  // Alphabetical by item name (case-insensitive, numbers sort naturally); on ties the
  // higher enchant level comes first. Display-only: the stored inventory order is untouched.
  const _enchOf = it => it.enchantLevel || parseInt(((it.name || '').match(/\+(\d+)$/) || [])[1] || '0');
  expandedItems.sort((a, b) => {
    const an = (a.name || '').replace(/\s*\+\d+$/, '').trim();
    const bn = (b.name || '').replace(/\s*\+\d+$/, '').trim();
    return an.localeCompare(bn, undefined, { sensitivity: 'base', numeric: true }) || (_enchOf(b) - _enchOf(a));
  });

  grid.innerHTML = expandedItems.map((item, idx) => {
    const type = getItemType(item.name);
    const isConsumable = type === "consumable";
    const isFood = ["Soup","Skewer","Carp","Sardine","Meat","Food","Herb Fish","Grilled","Roasted","Fried"].some(k => item.name.includes(k));
    const isEquipment = type === 'equipment';
    // Strip any +N suffix baked into the name by the Cloud Function, then show a single enchant badge
    const baseName = item.name.replace(/\s*\+\d+$/, '');
    const enchantMatch = (item.name || '').match(/\+(\d+)$/);
    const enchantLevel = item.enchantLevel || (enchantMatch ? parseInt(enchantMatch[1]) : 0);
    const enchantSuffix = (isEquipment && enchantLevel) ? ` <span style="color:var(--gold);font-size:0.7rem">+${enchantLevel}</span>` : '';
    const safeBase = baseName.replace(/'/g, "\\'");
    return `
    <div class="inv-item" data-type="${type}">
      <div class="inv-item-icon">${renderItemArtwork(baseName)}</div>
      <div class="inv-item-name">${baseName}${enchantSuffix}</div>
      ${!isEquipment ? `<div class="inv-item-qty">x${item.qty ?? 1}</div>` : ''}
      ${isConsumable ? `<button class="vendor-buy-btn" style="margin-top:6px;font-size:0.6rem;padding:3px 8px" onclick="useItem('${safeBase}','${isFood?'food':'potion'}')">USE</button>` : ''}
      ${isEquipment ? `<button class="vendor-buy-btn" style="margin-top:6px;font-size:0.6rem;padding:3px 8px;background:rgba(91,159,224,0.12);color:#5b9fe0;border-color:#5b9fe044" onclick="window.openItemStatModal('${safeBase}',${enchantLevel})">VIEW</button>` : ''}
      ${type === 'material' ? `<button class="vendor-buy-btn" style="margin-top:6px;font-size:0.6rem;padding:3px 8px;background:rgba(201,168,76,0.1)" onclick="previewSellMaterial('${safeBase}')">SELL</button>` : ''}
    </div>`;
  }).join('');
};

// Show gold preview before selling
window.previewSellMaterial = function(itemName) {
  const SELL_RATES = { mythic:10000, legendary:500, rare:150, uncommon:40, common:10 };
  const MYTHIC    = ["Aetherium","Eden’s Tear","Cosmic Leviathan","Void Orchid","Titan Heart"];
  const LEGENDARY = ["Titanium","Adamantium","Celestial Fig","Dragonfruit","Celestial Whale","Black Unagi","Phoenix Bloom","Middlemist","Cyclops Eye","Dragon Scales"];
  const RARE      = ["Gold","Mythril","Palladium","Spirit Plum","Frost Apples","Ember Fruit","Shadowfish","Flamefish","Ying Koi","Spirit Herb","Jade Vine","Ghost Root","Spirit Venison","Shadow Hide","Drake Meat"];
  const UNCOMMON  = ["Silver","Bronze","Marble","Obsidian","Quartz","Golden Pears","Moon Grapes","Sunfruit","Crystal Berries","Bitter Root","Silverfin","Glowfish","Spotted Eel","Coral Snapper","Red Minnow","Silverleaf","Goldroot","Nightshade","Glowleaf","Lotus","Leather","Fangs","Fur","Horns","Claws"];
  // curly and straight apostrophes are the same item (the server prices it the same way)
  const _ap = t => String(t).replace(/[\u2018\u2019]/g, "'");
  const _in = list => list.some(x => _ap(x) === _ap(itemName));
  const tier = _in(MYTHIC) ? "mythic"
             : _in(LEGENDARY) ? "legendary"
             : _in(RARE) ? "rare"
             : _in(UNCOMMON) ? "uncommon" : "common";
  const goldVal = SELL_RATES[tier];
  const tierColour = { mythic:"#d070e0", legendary:"#c9a84c", rare:"#5b9fe0", uncommon:"#70c090", common:"#aaa" }[tier];
  inkConfirm(
    `Sell <strong style="color:var(--gold)">${itemName}</strong> for <strong style="color:${tierColour}">${formatGold(goldVal)} 🪙</strong>?`
  ).then(confirmed => { if (confirmed) window.convertMaterialToGold(itemName); });
};

// Convert one material to gold (base rate: rarity-based)
window.convertMaterialToGold = async function(itemName) {
  // Quick pre-check against local state so we can bail early
  const localItem = (getCharData()?.inventory || []).find(i => i.name === itemName);
  if (!localItem || localItem.qty < 1) return;
  // The SERVER owns the price tiers and removes the item; the browser only asks.
  let _sold;
  try { _sold = await itemAction('sellMaterial', { name: itemName, qty: 1 }); }
  catch (e) { window.showToast(e?.userAbort ? e.message : 'Could not sell right now. Try again.', 'error'); return; }
  const goldVal = _sold.gold;
  await refreshCharData();
  window._allInvItems = getCharData().inventory;
  syncAllDisplays(getCharData());
  window._refreshInvDisplay();
  window.showToast('Sold ' + itemName + ' and gained ' + formatGold(goldVal) + ' gold.', 'success');
  window.FOLMotion?.play(document.getElementById('toast'), 'confirm', `material-sale:${itemName}:${Date.now()}`);
  logActivity('💱', '<b>Converted</b> ' + itemName + ' → <b>' + formatGold(goldVal) + '🪙</b>.', '#c9a84c');
};

window._activeInvTab = "all"; // track active tab globally

window.filterInv = function(btn, type) {
  document.querySelectorAll(".inv-tab").forEach(t => t.classList.remove("active"));
  btn.classList.add("active");
  window._activeInvTab = type;
  const all = window._allInvItems || [];
  const filtered = type === "all" ? all : all.filter(item => getItemType(item.name) === type);
  window.renderInventory(filtered);
};

// Re-render inventory respecting whatever tab is currently active
window._refreshInvDisplay = function() {
  const all = window._allInvItems || [];
  const type = window._activeInvTab || "all";
  // Exclude currently-equipped items from inventory display (they show in the equip panel)
  const equippedWeapon = (window._charData?.equipment?.weapon || '').replace(/\s*\+\d+$/, '').trim().toLowerCase();
  const equippedArmor  = (window._charData?.equipment?.armor  || '').replace(/\s*\+\d+$/, '').trim().toLowerCase();
  // Only hide ONE instance of each equipped item — if a player owns 2x Abjuration but
  // has one equipped, the second should still appear in inventory.
  let _weaponHidden = false;
  let _armorHidden  = false;
  const withoutEquipped = all.filter(item => {
    const base = (item.name || '').replace(/\s*\+\d+$/, '').trim().toLowerCase();
    if (!_weaponHidden && equippedWeapon && base === equippedWeapon && getItemType(item.name) === 'equipment') {
      _weaponHidden = true;
      return false;
    }
    if (!_armorHidden && equippedArmor && base === equippedArmor && getItemType(item.name) === 'equipment') {
      _armorHidden = true;
      return false;
    }
    return true;
  });
  const filtered = type === "all" ? withoutEquipped : withoutEquipped.filter(item => getItemType(item.name) === type);
  window.renderInventory(filtered);
  // Keep trade.js in sync — it holds its own charData reference which goes stale after
  // any inventory/equip/craft/market change. Push the current snapshot every time the
  // display refreshes so the item picker always shows the live inventory.
  if (window._charData && window.updateTradeCharData) {
    // Pass a charData snapshot with the FILTERED inventory (equipped items excluded)
    // so trade shows the same items as inventory — not the raw Firestore array.
    window.updateTradeCharData({ ...window._charData, inventory: withoutEquipped });
  }
};


}
