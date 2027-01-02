// Player market, NPC purchases and item previews for the dashboard.
import { formatGold } from "./formatting.js?v=1";
export function createMarketSystem({
  db, collection, query, orderBy, where, limit, startAfter, getDocs, httpsCallable,
  getFunctionsInstance, getUid, getCharData, isAutoBattleRunning,
  getItemType, getItemIcon, renderItemArtwork, EQUIP_WEAPON_STATS, EQUIP_ARMOR_STATS,
  ALL_WEAPON_NAMES, ALL_ARMOR_NAMES, refreshCharData, syncAllDisplays,
  incrementQuest, logActivity, openBuyModal,
}) {
const MARKET_PAGE_SIZE = 100;
let _marketBrowseCursor = null;
let _marketBrowseHasMore = true;
let _marketBrowseLoading = false;
let _marketMineCursor = null;
let _marketMineHasMore = true;
let _marketMineLoading = false;
let _marketLoadGeneration = 0;
// ═══════════════════════════════════════════════════
//  MARKETPLACE
// ═══════════════════════════════════════════════════
async function buyItem({ name, qty = 1, price }) {
  const errEl = document.getElementById("buy-error");
  errEl.textContent = "";
  // Friendly pre-check only. The SERVER looks up the real price and checks the real
  // gold balance (buyFromShop), so a tampered price here changes nothing.
  const gold = getCharData()?.gold ?? 0;
  if (price && gold < price * qty) { errEl.textContent = `Not enough gold. You have ${formatGold(gold)} coins.`; return; }

  const btn = document.getElementById("btn-confirm-buy");
  btn.disabled = true; btn.textContent = "BUYING...";

  try {
    // The server charges the gold and adds the item (with its unique id for gear) in one
    // transaction. The browser no longer decides the price or writes gold/inventory here.
    const res = (await httpsCallable(getFunctionsInstance(), "buyFromShop")({ itemName: name, qty })).data;

    // Patch the live getCharData() from the server's answer. (refreshCharData deliberately keeps
    // local gold/inventory during battle, so we apply the result directly, as before.)
    getCharData().gold = res.gold;
    const inv = getCharData().inventory || (getCharData().inventory = []);
    const given = res.item;
    if (given.iid) {
      inv.push({ ...given });
    } else {
      const ex = inv.find(i => i.name === given.name);
      if (ex) ex.qty = (ex.qty || 0) + given.qty;
      else inv.push({ ...given });
    }

    window._allInvItems = getCharData()?.inventory || [];
    syncAllDisplays(getCharData());
    window._refreshInvDisplay();
    window.FOLMotion?.play(document.getElementById('panel-market'), 'reward', `buy:${name}:${Date.now()}`);
    document.getElementById("buy-modal").style.display = "none";
    window.showToast(`The merchant's bargain is sealed: ${qty} × ${name} added to your pack.`, "success");
    const npcMsgEl = document.getElementById("npc-market-success-msg");
    if (npcMsgEl) {
      npcMsgEl.textContent = `Successfully bought ${qty}x ${name}!`;
      npcMsgEl.style.display = "block";
      setTimeout(() => npcMsgEl.style.display = "none", 5000);
    }
    logActivity('🛍️', `<b>Purchased</b> ${qty}x ${name} from the NPC shop for ${res.totalPrice}💰.`, '#a09080');
  } catch(err) {
    console.error(err);
    const msg = err?.details?.message || err?.message;
    errEl.textContent = (err?.code === 'functions/failed-precondition' || err?.code === 'functions/invalid-argument')
      ? (msg || "Purchase failed.") : "Purchase failed. Try again.";
    if (!isAutoBattleRunning()) { try { await refreshCharData(); syncAllDisplays(getCharData()); } catch (_) {} }
  } finally {
    btn.disabled = false; btn.textContent = "BUY";
  }
}

// ── Item stat preview modal ───────────────────────────────────────────────────
window.openItemStatModal = function(name, enchantLevel) {
  enchantLevel = parseInt(enchantLevel) || 0;
  // Strip any +N suffix baked into the name by the Cloud Function before stat lookup
  const baseName = name.replace(/\s*\+\d+$/, '');
  const weaponStats = EQUIP_WEAPON_STATS[baseName];
  const armorStats  = EQUIP_ARMOR_STATS[baseName];
  const isEquip = weaponStats || armorStats;
  const stats   = weaponStats || armorStats;

  // Try to find the item in crafting recipes for full data (grade, requires)
  let grade = '', recipeData = null;
  for (const [g, items] of Object.entries(window.CANONICAL_EQUIP_RECIPES || {})) {
    const found = items.find(i => i.name === baseName);
    if (found) { grade = g; recipeData = found; break; }
  }

  // Try potion data
  let potionData = null;
  for (const items of Object.values(window.CANONICAL_POTION_RECIPES || {})) {
    const found = items.find(i => i.name === baseName);
    if (found) { potionData = found; break; }
  }

  // Try food data
  let foodData = null;
  for (const items of Object.values(window.CANONICAL_FOOD_RECIPES || {})) {
    const found = items.find(i => i.name === baseName);
    if (found) { foodData = found; break; }
  }

  // Build stat lines for equipment
  const STAT_LABELS = { str:'Strength', int:'Intelligence', def:'Defense', dex:'Dexterity', hp:'HP Bonus' };
  const GRADE_COLOURS = { E:'#aaa', D:'#70c090', C:'#5b9fe0', B:'#c9a84c', A:'#b86fde', S:'#e05555' };
  let bodyHtml = '';

  if (isEquip && stats) {
    // Enchant bonus: +1 to all stats per enchant level
    const enchantBonus = enchantLevel > 0 ? enchantLevel : 0;
    const statLines = Object.entries(stats)
      .map(([k, v]) => {
        const total = v + enchantBonus;
        const bonusHtml = enchantBonus > 0
          ? ` <span style="color:var(--gold);font-size:0.75em">(${v} + <span style="color:#c9a84c">+${enchantBonus}</span> = ${total})</span>`
          : '';
        return `<div class="istat-row"><span class="istat-label">${STAT_LABELS[k]||k.toUpperCase()}</span><span class="istat-val">+${total}${bonusHtml}</span></div>`;
      }).join('');
    const gradeLabel = grade
      ? `<span style="font-family:var(--font-mono);font-size:0.6rem;padding:2px 8px;border-radius:4px;background:rgba(255,255,255,0.05);color:${GRADE_COLOURS[grade]||'#aaa'};border:1px solid ${GRADE_COLOURS[grade]||'#aaa'}">GRADE ${grade}</span>`
      : '';
    const typeLabel = `<span style="font-family:var(--font-mono);font-size:0.6rem;color:var(--ash);text-transform:uppercase">${weaponStats?'Weapon':'Armor'}</span>`;
    const enchantBadge = enchantLevel > 0
      ? `<span style="font-family:var(--font-mono);font-size:0.6rem;padding:2px 8px;border-radius:4px;background:rgba(201,168,76,0.12);color:#c9a84c;border:1px solid rgba(201,168,76,0.3)">✨ +${enchantLevel} Enchanted</span>`
      : `<span style="font-family:var(--font-mono);font-size:0.6rem;color:var(--ash)">Unenchanted</span>`;
    const enchantNote = enchantLevel >= 5
      ? `<div style="font-size:0.7rem;color:#c9a84c;margin-top:10px;font-style:italic">✨ Max enchantment reached (+5).</div>`
      : `<div style="font-size:0.7rem;color:var(--ash);margin-top:10px;font-style:italic">✨ Can be enchanted up to +5 for additional stat bonuses.</div>`;
    bodyHtml = `
      <div style="display:flex;gap:8px;align-items:center;margin-bottom:12px;flex-wrap:wrap">
        ${typeLabel} ${gradeLabel} ${enchantBadge}
      </div>
      <div class="istat-grid">${statLines}</div>
      ${enchantNote}`;
  } else if (potionData) {
    const usageRule = baseName.includes('Luck') || baseName.includes('EXP') || baseName.includes('Insight')
      ? `<div style="font-size:0.7rem;color:#c9a84c;margin-top:8px;padding:6px 10px;background:rgba(201,168,76,0.08);border-radius:6px;border:1px solid rgba(201,168,76,0.2)">⚠️ Max 3 uses/day · Non-stackable · Each use lasts 1 hour</div>`
      : '';
    bodyHtml = `
      <div class="istat-effect">${potionData.effect}</div>
      ${usageRule}`;
  } else if (foodData) {
    bodyHtml = `
      <div class="istat-effect">${foodData.effect}</div>
      <div style="font-size:0.7rem;color:var(--ash);margin-top:6px">Grade: ${foodData.grade||'—'}</div>`;
  } else {
    bodyHtml = `<div style="color:var(--ash);font-size:0.85rem;font-style:italic">No stat data available for this item.</div>`;
  }

  const modal = document.getElementById('item-stat-modal');
  document.getElementById('istat-icon').innerHTML    = renderItemArtwork(baseName);
  document.getElementById('istat-name').textContent  = baseName;
  document.getElementById('istat-body').innerHTML    = bodyHtml;
  modal.style.display = 'flex';
};
window.closeItemStatModal = function() {
  document.getElementById('item-stat-modal').style.display = 'none';
};

// ─────────────────────────────────────────────────────────────────────────────
// _getItemRarity(itemName) → 'Common' | 'Uncommon' | 'Rare' | 'Legendary' | 'Mythic'
// Single source of truth for resource/food/potion rarity used across activity
// logs, gather logs, listing brackets, and any other display that needs rarity.
// Equipment is grade-based (E-S), not rarity — this covers resources & consumables.
// ─────────────────────────────────────────────────────────────────────────────
function _getItemRarity(itemName) {
  if (!itemName) return 'Common';
  const n = itemName.toLowerCase();

  // ── Cooked food: look up grade from CANONICAL_FOOD_RECIPES ───────────────
  if (window.CANONICAL_FOOD_RECIPES) {
    for (const recipes of Object.values(window.CANONICAL_FOOD_RECIPES)) {
      const found = recipes.find(r => r.name === itemName);
      if (found?.grade) return found.grade;
    }
  }

  // ── Potions: map by tier ──────────────────────────────────────────────────
  if (n.includes('potion') || n.includes('elixir')) {
    if (n.startsWith('greater')) return 'Rare';
    if (n.startsWith('standard')) return 'Uncommon';
    return 'Common'; // minor
  }

  // ── Mythic resources ──────────────────────────────────────────────────────
  if (["aetherium","titan heart","eden's tear","cosmic leviathan","void orchid"].some(x => n.includes(x))) return 'Mythic';

  // ── Legendary resources ───────────────────────────────────────────────────
  if (["adamantium","titanium","dragon scales","cyclops eye","phoenix bloom","middlemist","celestial whale","black unagi","celestial fig","dragonfruit"].some(x => n.includes(x))) return 'Legendary';

  // ── Rare resources ────────────────────────────────────────────────────────
  if (["gold ore","palladium","mythril","shadow hide","spirit venison","drake meat","shadowfish","flamefish","ying koi","spirit herb","jade vine","ghost root","frost apples","ember fruit","spirit plum"].some(x => n.includes(x))) return 'Rare';
  // gold (resource) — careful: "gold" substring hits "goldroot" and "goldfish" so match precisely
  if (n === 'gold' || n === 'gold ore') return 'Rare';

  // ── Uncommon resources ────────────────────────────────────────────────────
  if (["silver","bronze","obsidian","marble","quartz","tough hide","fangs","fur","horns","claws","leather","silverfin","glowfish","spotted eel","coral snapper","red minnow","silverleaf","goldroot","nightshade","glowleaf","lotus","golden pears","moon grapes","sunfruit","crystal berries","bitter root"].some(x => n.includes(x))) return 'Uncommon';

  // ── Common resources (explicit list — avoids false positives) ────────────
  const COMMON = new Set([
    // Mining
    "iron","copper","tin","limestone","coal",
    // Foraging
    "blueberries","apples","garlic","mushroom","melons",
    // Angling
    "trout","carp","catfish","sardine","pufferfish",
    // Herbalist
    "mint leaves","basil sprigs","wild herbs","soft bark","wood",
    // Hunter
    "raw meat","tough hide","bone fragments","feathers","animal fat",
  ]);
  if (COMMON.has(n)) return 'Common';

  return 'Common'; // fallback
}
window._getItemRarity = _getItemRarity;

// ─────────────────────────────────────────────────────────────────────────────
// _getMarketClass(item) → 'Resources' | 'Weapons' | 'Armor' | 'Food'
// Automatically classifies a listable item into a Player Market category so
// listings can be grouped/sorted (and so the seller's chosen item is auto-tagged
// at listing time — the player never has to pick a class themselves).
// Only called for items that already pass _getListingBracket (i.e. listable).
// ─────────────────────────────────────────────────────────────────────────────
window._getMarketClass = function(item) {
  if (!item) return 'Resources';
  const itemType = getItemType(item.name);
  const baseName = (item.name || '').replace(/\s*\+\d+$/, '').trim();

  if (itemType === 'equipment') {
    if (ALL_WEAPON_NAMES.includes(baseName)) return 'Weapons';
    if (ALL_ARMOR_NAMES.includes(baseName))  return 'Armor';
    // Fallback: item.type set at acquisition time (weapon/armor)
    if (item.type === 'weapon') return 'Weapons';
    if (item.type === 'armor')  return 'Armor';
    return 'Weapons';
  }

  if (itemType === 'consumable') {
    // Non-potion consumables that reach here are cooked food (potions are blocked)
    return 'Food';
  }

  // Materials / resources
  return 'Resources';
};

// Returns { minP, maxP, blocked } for a given inventory item — used by the sell modal UI
// to show the price range hint before the player enters an amount.
window._getListingBracket = function(item) {
  // ─────────────────────────────────────────────────────────────────────────
  // Market listing rules — only three item classes may be listed:
  //   1. Resources / raw materials   (by rarity)
  //   2. Unenchanted equipment        (by grade E–S)
  //   3. Cooked food                  (by recipe grade)
  //
  // Potions, quest/ascension items, and enchanted or merged equipment
  // are permanently blocked.  Returns { blocked, reason } or { minP, maxP }.
  // ─────────────────────────────────────────────────────────────────────────
  if (!item) return null;
  const n        = item.name.toLowerCase();
  const itemType = getItemType(item.name);

  // ── Blocked: quest / ascension items ─────────────────────────────────────
  if (itemType === 'quest') {
    return { blocked: true, reason: 'Quest and advancement materials cannot be listed on the market.' };
  }

  // ── Blocked: potions and elixirs ─────────────────────────────────────────
  const POTION_NAMES = [
    "Minor HP Potion","Standard HP Potion","Greater HP Potion",
    "Minor Mana Potion","Standard Mana Potion","Greater Mana Potion",
    "Minor Luck Potion","Standard Luck Potion","Greater Luck Potion",
    "Minor EXP Potion","Standard EXP Potion","Greater EXP Potion",
    "Stat Reset Potion","Class Reset Potion","Resurrection Potion",
    "Companion Change Potion","Race Rebirth Potion","Divine Shift Potion",
  ];
  if (itemType === 'consumable' && (
    POTION_NAMES.includes(item.name) || ["potion","elixir"].some(x => n.includes(x))
  )) {
    return { blocked: true, reason: 'Potions cannot be listed on the market.' };
  }

  // ── Blocked: enchanted or merged equipment ───────────────────────────────
  if (itemType === 'equipment') {
    const enchLvl = item.enchantLevel || (parseInt((item.name || '').match(/\+(\d+)$/)?.[1]) || 0);
    if (enchLvl > 0) {
      return { blocked: true, reason: 'Enchanted or merged equipment cannot be listed. Only base (unenchanted) gear may be sold.' };
    }
  }

  // ── Price brackets ────────────────────────────────────────────────────────
  // Raw resources / gathered materials — tiered by rarity
  const RESOURCE_BRACKETS = {
    Common:    [50,    100],
    Uncommon:  [250,   300],
    Rare:      [1400,  1500],
    Legendary: [4000,  5000],
    Mythic:    [13000, 15000],
  };
  // Cooked food — tiered by recipe grade
  const FOOD_BRACKETS = {
    Common:    [1560,  1600],
    Uncommon:  [3380,  3500],
    Rare:      [11960, 13000],
    Legendary: [37180, 40000],
    Mythic:    [74390, 80000],
  };
  // Equipment — tiered by item grade (unenchanted only, enforced above)
  // Prices derived from: Crafting Fee + Max Material Cost + 30% profit + range rounding
  const EQUIP_BRACKETS = {
    E: [4550,    5000],
    D: [20410,   23000],
    C: [110760,  120000],
    B: [1347450, 1500000],
    A: [4173000, 5000000],
    S: [8645000, 10000000],
  };

  let minP, maxP;

  if (itemType === 'equipment') {
    const g = item.grade || window._resolveEquipGrade(item.name);
    [minP, maxP] = EQUIP_BRACKETS[g] || EQUIP_BRACKETS['E'];

  } else if (itemType === 'consumable') {
    // Non-potion consumable → cooked food; resolve grade from recipe registry
    let foodGrade = 'Common';
    if (window.CANONICAL_FOOD_RECIPES) {
      for (const recipes of Object.values(window.CANONICAL_FOOD_RECIPES)) {
        const found = recipes.find(r => r.name === item.name);
        if (found?.grade) { foodGrade = found.grade; break; }
      }
    }
    [minP, maxP] = FOOD_BRACKETS[foodGrade] || FOOD_BRACKETS['Common'];

  } else {
    // Raw material / resource — detect rarity from stored field or item name
    let rarity = item.rarity || 'Common';
    if (!item.rarity) rarity = _getItemRarity(item.name);
    [minP, maxP] = RESOURCE_BRACKETS[rarity] || RESOURCE_BRACKETS['Common'];
  }

  return { minP, maxP, blocked: false };
};

// ── Sell dropdown: alphabetical + search ─────────────────────────────────────
// The sell modal's <select> is filled elsewhere with option values = index into
// window._allInvItems (sellItem reads it that way). This keeps every option's value
// untouched and only (a) sorts the options A-Z and (b) adds a search box above them.
(function _enhanceSellDropdown() {
  let tries = 0;
  const attach = () => {
    const sel = document.getElementById('sell-item-select');
    if (!sel) { if (++tries < 40) setTimeout(attach, 500); return; }
    if (sel.dataset.sortSearch) return;
    sel.dataset.sortSearch = '1';

    const search = document.createElement('input');
    search.type = 'text';
    search.id = 'sell-item-search';
    search.placeholder = 'Search your items…';
    search.autocomplete = 'off';
    search.className = sel.className;
    search.style.cssText = 'width:100%;box-sizing:border-box;margin-bottom:8px;' +
      (sel.className ? '' : 'padding:10px;background:var(--ink3);color:var(--text);border:1px solid var(--border);border-radius:6px;');
    sel.parentNode.insertBefore(search, sel);

    const noMatch = document.createElement('option');
    noMatch.disabled = true;
    noMatch.textContent = 'No matching items';

    let phNode = null;   // the "Choose from inventory..." placeholder option
    let master = [];     // real option elements, sorted A-Z
    const obs = new MutationObserver(() => onBuilderFill());

    function renderList() {
      obs.disconnect();
      const q = search.value.trim().toLowerCase();
      const keep = master.filter(o => !q || o.textContent.toLowerCase().includes(q));
      const prev = sel.value;
      while (sel.firstChild) sel.removeChild(sel.firstChild);
      if (phNode) sel.appendChild(phNode);
      keep.forEach(o => sel.appendChild(o));
      if (q && !keep.length) sel.appendChild(noMatch);
      sel.value = keep.some(o => o.value === prev) ? prev : '';
      // while searching, show matches as an open list so they are visible as you type
      if (q) sel.size = Math.min(8, keep.length + 1 + (keep.length ? 0 : 1));
      else sel.removeAttribute('size');
      obs.takeRecords();
      obs.observe(sel, { childList: true });
      if (sel.value !== prev) sel.dispatchEvent(new Event('change'));
    }

    function onBuilderFill() {
      obs.disconnect();
      const opts = Array.from(sel.options);
      phNode = opts.find(o => o.value === '') || null;
      master = opts.filter(o => o.value !== '' && o !== noMatch);
      master.sort((a, b) => a.textContent.trim().localeCompare(b.textContent.trim(), undefined, { sensitivity: 'base', numeric: true }));
      search.value = '';
      renderList();
    }

    search.addEventListener('input', renderList);
    if (sel.options.length > 1) onBuilderFill(); else obs.observe(sel, { childList: true });
  };
  attach();
})();
// ── end sell dropdown ────────────────────────────────────────────────────────

async function sellItem() {
  console.log('[DEBUG] sellItem called');
  const errEl = document.getElementById("sell-error");
  const selEl = document.getElementById("sell-item-select");
  const qtyEl = document.getElementById("sell-qty");
  const priceEl = document.getElementById("sell-price");
  const btn = document.querySelector('#sell-modal .btn-primary[onclick="confirmSell()"]');
  errEl.textContent = "";

  const idx   = parseInt(selEl.value);
  const qty   = parseInt(qtyEl.value);
  const price = parseInt(priceEl.value);
  const item  = window._allInvItems[idx];

  if (!item)      { errEl.textContent = "Select an item.";               return; }
  if (!qty||qty<1){ errEl.textContent = "Enter a valid quantity.";        return; }
  if (!price||price<1){ errEl.textContent = "Enter a valid price.";       return; }
  if (qty > item.qty){ errEl.textContent = "Not enough of that item.";    return; }

  // ── Listing type restriction + price bracket (delegate to _getListingBracket) ──
  // Only resources, unenchanted equipment, and cooked food may be listed.
  const bracket = window._getListingBracket(item);
  if (!bracket) { errEl.textContent = "Unable to determine listing price for this item."; return; }
  if (bracket.blocked) { errEl.textContent = bracket.reason || "This item cannot be listed on the market."; return; }
  const { minP, maxP } = bracket;
  if (price < minP || (maxP !== Infinity && price > maxP)) {
    const rangeLabel = maxP === Infinity
      ? `at least ${formatGold(minP)} coins`
      : `between ${formatGold(minP)} and ${formatGold(maxP)} coins`;
    errEl.textContent = `Price for this item must be ${rangeLabel}.`;
    return;
  }

  if (btn) {
    btn.disabled = true;
    btn.textContent = "LISTING...";
  }
  try {
    const marketClass = window._getMarketClass ? window._getMarketClass(item) : 'Resources';
    // The SERVER removes the items from the real inventory and creates the listing in one
    // atomic step (clients can no longer write marketListings directly). Equipped gear is
    // unequipped server-side and the full item (iid / grade) travels with the listing.
    await httpsCallable(getFunctionsInstance(), "createListing")({
      listings: [{
        name: item.name, iid: item.iid || "", qty, pricePerUnit: price,
        marketClass, itemIcon: getItemIcon(item.name),
      }],
    });
    await refreshCharData();
    window._allInvItems = getCharData()?.inventory || [];
    syncAllDisplays(getCharData());
    window._refreshInvDisplay?.();

    window.showToast(`${item.name} is offered on the market for ${formatGold(price)} coins each.`, "success");
    logActivity('🏪', `<b>Listed on Market:</b> ${item.name} × ${qty} @ ${formatGold(price)}💰 each.`, '#c9a84c');
    await incrementQuest("listing", 1);
    window.FOLMotion?.play(document.getElementById('panel-market'), 'confirm', `market-list:${item.iid || item.name}:${Date.now()}`);
    document.getElementById("sell-modal").style.display = "none";
    loadPlayerListings();
  } catch(err) {
    console.error(err);
    errEl.textContent = (err?.message && !/^internal$/i.test(err.message)) ? err.message : "Failed to list item. Try again.";
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = "LIST FOR SALE";
    }
  }
}

// Ensure this is defined before any calls
window.renderPlayerMarketListings = function() {
  const container = document.getElementById("player-listings");
  if (!container) return;
  const search    = (document.getElementById("market-search-input")?.value || "").toLowerCase();
  const classSel  = document.getElementById("market-class-filter")?.value || "";
  const viewSel   = document.getElementById("market-view-filter")?.value || "all";
  const showMine  = viewSel === "mine";

  let listings = showMine
    ? (window._myMarketListings || [])
    : (window._allMarketListings || []);

  if (search) {
    listings = listings.filter(l => l.itemName.toLowerCase().includes(search));
  }
  if (classSel) {
    listings = listings.filter(l => (l.marketClass || window._classifyExistingListing?.(l)) === classSel);
  }

  if (!listings.length) {
    container.innerHTML = `<div class="listing-empty">${showMine ? "You have no listings yet." : "No items found."}</div>`;
    _appendMarketLoadMore(container, showMine);
    return;
  }
  container.innerHTML = "";
  let displayedAny = false;
  listings.forEach(l => {
    // In the general browse view, sold-out listings are hidden (nothing left to buy)
    // but they are NEVER deleted — they remain in Firestore and still show up
    // under "My Listings" so sellers can see their full listing history.
    if (!showMine && l.qty <= 0) return;
    displayedAny = true;
    const el = document.createElement("div");
    el.className = "listing-card";
    const hasStatView = (l.itemType === 'weapon' || l.itemType === 'armor' || l.itemType === 'consumable' || l.itemType === 'equipment');
    const viewBtn = hasStatView
      ? `<button class="vendor-buy-btn" style="margin-bottom:4px;width:100%" onclick="openItemStatModal('${l.itemName.replace(/'/g,"\\'")}')">VIEW STATS</button>`
      : '';
    let buyBtn;
    if (l.sellerUid === getUid()) {
      buyBtn = (l.qty > 0)
        ? `<button class="vendor-buy-btn" style="width:100%" onclick="window._cancelListing('${l.id}')">CANCEL LISTING</button>`
        : `<button class="vendor-buy-btn" style="opacity:0.5;cursor:not-allowed;width:100%">${l.cancelled ? 'Cancelled' : 'Sold Out'}</button>`;
    } else if (l.qty <= 0) {
      buyBtn = `<button class="vendor-buy-btn" style="opacity:0.5;cursor:not-allowed;width:100%">Sold Out</button>`;
    } else {
      buyBtn = `<button class="vendor-buy-btn" style="width:100%" onclick="window._buyListing('${l.id}','${l.itemName}','${l.itemIcon}',${l.pricePerUnit},'${l.itemType}',${l.qty})">BUY</button>`;
    }
    const cls = l.marketClass || window._classifyExistingListing?.(l) || 'Resources';
    el.innerHTML = `
      <div class="listing-item-icon">${renderItemArtwork(l.itemName)}</div>
      <div class="listing-item-name">${l.itemName}</div>
      <div class="listing-item-class" style="font-family:var(--font-mono);font-size:0.6rem;letter-spacing:0.1em;color:var(--gold-dim);text-transform:uppercase;margin:2px 0">${cls}</div>
      <div class="listing-item-qty">Qty: ${l.qty}</div>
      <div class="listing-price">${formatGold(l.pricePerUnit)} 🪙 <span class="listing-price-sub">per unit</span></div>
      <div class="listing-seller">by ${l.sellerName}</div>
      <div style="margin-top:8px">${viewBtn}${buyBtn}</div>`;
    container.appendChild(el);
  });
  if (!displayedAny) {
    container.innerHTML = `<div class="listing-empty">${showMine ? "You have no listings yet." : "No items found."}</div>`;
  }
  _appendMarketLoadMore(container, showMine);
};

function _appendMarketLoadMore(container, showMine) {
  const hasMore = showMine ? _marketMineHasMore : _marketBrowseHasMore;
  const loading = showMine ? _marketMineLoading : _marketBrowseLoading;
  if (!hasMore) return;
  const button = document.createElement("button");
  button.className = "btn-secondary";
  button.style.cssText = "display:block;margin:14px auto;padding:9px 18px";
  button.textContent = loading ? "Loading…" : showMine ? "Load more of my listings" : "Load more listings";
  button.disabled = loading;
  button.onclick = () => showMine ? window._loadMoreMyListings?.() : window._loadMoreMarketListings?.();
  container.appendChild(button);
}

window._loadMoreMarketListings = async function() {
  if (_marketBrowseLoading || !_marketBrowseHasMore) return;
  _marketBrowseLoading = true;
  const generation = _marketLoadGeneration;
  window.renderPlayerMarketListings();
  try {
    const constraints = [orderBy("listedAt", "desc")];
    if (_marketBrowseCursor) constraints.push(startAfter(_marketBrowseCursor));
    constraints.push(limit(MARKET_PAGE_SIZE));
    const snap = await getDocs(query(collection(db, "marketListings"), ...constraints));
    if (generation !== _marketLoadGeneration) return;
    const merged = new Map((window._allMarketListings || []).map(l => [l.id, l]));
    snap.docs.forEach(d => merged.set(d.id, { id: d.id, ...d.data() }));
    window._allMarketListings = Array.from(merged.values()).sort((a, b) => {
      const at = a.listedAt?.toMillis ? a.listedAt.toMillis() : 0;
      const bt = b.listedAt?.toMillis ? b.listedAt.toMillis() : 0;
      return bt - at;
    });
    if (snap.docs.length) _marketBrowseCursor = snap.docs[snap.docs.length - 1];
    _marketBrowseHasMore = snap.docs.length === MARKET_PAGE_SIZE;
  } catch (err) {
    console.error("[Market] Could not load more listings:", err);
    window.showToast?.("Could not load more listings. Try again.", "error");
  } finally {
    if (generation === _marketLoadGeneration) {
      _marketBrowseLoading = false;
      window.renderPlayerMarketListings();
    }
  }
};

window._loadMoreMyListings = async function() {
  if (_marketMineLoading || !_marketMineHasMore) return;
  _marketMineLoading = true;
  const generation = _marketLoadGeneration;
  window.renderPlayerMarketListings();
  try {
    const constraints = [where("sellerUid", "==", getUid()), orderBy("listedAt", "desc")];
    if (_marketMineCursor) constraints.push(startAfter(_marketMineCursor));
    constraints.push(limit(MARKET_PAGE_SIZE));
    const snap = await getDocs(query(collection(db, "marketListings"), ...constraints));
    if (generation !== _marketLoadGeneration) return;
    const merged = new Map((window._myMarketListings || []).map(l => [l.id, l]));
    snap.docs.forEach(d => merged.set(d.id, { id: d.id, ...d.data() }));
    window._myMarketListings = Array.from(merged.values()).sort((a, b) => {
      const at = a.listedAt?.toMillis ? a.listedAt.toMillis() : 0;
      const bt = b.listedAt?.toMillis ? b.listedAt.toMillis() : 0;
      return bt - at;
    });
    if (snap.docs.length) _marketMineCursor = snap.docs[snap.docs.length - 1];
    _marketMineHasMore = snap.docs.length === MARKET_PAGE_SIZE;
  } catch (err) {
    console.error("[Market] Could not load more of your listings:", err);
    window.showToast?.("Could not load more of your listings. Try again.", "error");
  } finally {
    if (generation === _marketLoadGeneration) {
      _marketMineLoading = false;
      window.renderPlayerMarketListings();
    }
  }
};

// Best-effort classification for listings created before marketClass was tracked —
// derives the category from itemType/name so old listings still sort correctly.
window._classifyExistingListing = function(l) {
  if (!l) return 'Resources';
  if (l.itemType === 'weapon') return 'Weapons';
  if (l.itemType === 'armor')  return 'Armor';
  if (l.itemType === 'equipment') {
    if (ALL_WEAPON_NAMES.includes(l.itemName)) return 'Weapons';
    if (ALL_ARMOR_NAMES.includes(l.itemName))  return 'Armor';
    return 'Weapons';
  }
  if (l.itemType === 'consumable') return 'Food';
  return 'Resources';
};

window.filterPlayerMarketListings = function() {
  window.renderPlayerMarketListings();
};

async function loadPlayerListings() {
  const container = document.getElementById("player-listings");
  if (!container) return;
  // Hide old alert if it exists (for backward compatibility)
  const oldAlert = document.getElementById("market-success-msg");
  if (oldAlert) oldAlert.style.display = "none";
  container.innerHTML = `<div class="listing-empty">Loading listings...</div>`;
  const generation = ++_marketLoadGeneration;
  _marketBrowseCursor = null;
  _marketBrowseHasMore = true;
  _marketBrowseLoading = false;
  _marketMineCursor = null;
  _marketMineHasMore = true;
  _marketMineLoading = false;

  try {
    // Load a small recent page first. Older active listings remain reachable through
    // explicit pagination, while the seller's own history is loaded separately.
    const q    = query(collection(db, "marketListings"), orderBy("listedAt","desc"), limit(MARKET_PAGE_SIZE));
    const mineQ = query(collection(db, "marketListings"), where("sellerUid","==", getUid()), orderBy("listedAt", "desc"), limit(MARKET_PAGE_SIZE));

    const [snap, mineSnap] = await Promise.all([getDocs(q), getDocs(mineQ)]);
    if (generation !== _marketLoadGeneration) return;

    window._allMarketListings = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    if (snap.docs.length) _marketBrowseCursor = snap.docs[snap.docs.length - 1];
    _marketBrowseHasMore = snap.docs.length === MARKET_PAGE_SIZE;
    if (mineSnap.docs.length) _marketMineCursor = mineSnap.docs[mineSnap.docs.length - 1];
    _marketMineHasMore = mineSnap.docs.length === MARKET_PAGE_SIZE;

    // Merge the seller's own listings into the browse cache even if they are old.
    const merged = new Map(window._allMarketListings.map(l => [l.id, l]));
    mineSnap.docs.forEach(d => {
      const data = { id: d.id, ...d.data() };
      merged.set(d.id, data);
    });
    window._allMarketListings = Array.from(merged.values()).sort((a, b) => {
      const at = a.listedAt?.toMillis ? a.listedAt.toMillis() : 0;
      const bt = b.listedAt?.toMillis ? b.listedAt.toMillis() : 0;
      return bt - at;
    });

    window._myMarketListings = mineSnap.docs
      .map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => {
        const at = a.listedAt?.toMillis ? a.listedAt.toMillis() : 0;
        const bt = b.listedAt?.toMillis ? b.listedAt.toMillis() : 0;
        return bt - at;
      });

    window.renderPlayerMarketListings();
  } catch(err) {
    console.error(err);
    container.innerHTML = `<div class="listing-empty">Failed to load listings.</div>`;
  }
}

window._cancelListing = async (listingId) => {
  if (!listingId) return;
  const message = "Cancel this listing and return the unsold items to your inventory?";
  const confirmed = window.FOLScroll?.confirm
    ? await window.FOLScroll.confirm({ title: 'CANCEL MARKET LISTING', message })
    : confirm(message);
  if (!confirmed) return;
  try {
    const res = await httpsCallable(getFunctionsInstance(), "cancelListing")({ listingId });
    await refreshCharData();
    window._allInvItems = getCharData()?.inventory || [];
    syncAllDisplays(getCharData());
    window._refreshInvDisplay?.();
    window.showToast(`Listing cancelled. ${res?.data?.returned ?? ''} returned to your inventory.`, "success");
  } catch (e) {
    console.error("[_cancelListing]", e);
    window.showToast(e?.message || "Could not cancel the listing.", "error");
  }
  loadPlayerListings();
};

window._buyListing = async (listingId, name, icon, price, type, maxQty) => {
  openBuyModal(name, icon, price, type, maxQty);
  window._buyItem = async (target) => {
    const errEl = document.getElementById("buy-error");
    errEl.textContent = "";
    const gold = getCharData()?.gold ?? 0;
    const qty = target.qty || 1;
    const totalPrice = target.price * qty;

    if (gold < totalPrice) { errEl.textContent = `Not enough gold. You have ${formatGold(gold)} coins.`; return; }
    if (!listingId) { errEl.textContent = "Invalid listing. Please refresh the market."; return; }

    const btn = document.getElementById("btn-confirm-buy");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "BUYING...";
    }

    try {
      // Call the secure Cloud Function
      const fnBuyListing = httpsCallable(getFunctionsInstance(), "buyListing");
      const result = await fnBuyListing({ listingId, qty });

      // Pull authoritative gold/inventory straight from the server (no optimistic guess)
      await refreshCharData();
      window._allInvItems = getCharData()?.inventory || [];
      syncAllDisplays(getCharData());
      window._refreshInvDisplay?.();
      document.getElementById("buy-modal").style.display = "none";

      window.showToast(`The trade is complete: ${qty} × ${target.name} is yours.`, "success");
      logActivity('🛍️', `<b>Bought</b> ${qty}x ${target.name} from the Player Market for ${totalPrice}💰.`, '#a09080');
      const playerMsgEl = document.getElementById("player-market-success-msg");
      if (playerMsgEl) {
        playerMsgEl.textContent = `Successfully bought ${qty}x ${target.name}!`;
        playerMsgEl.style.display = "block";
        setTimeout(() => playerMsgEl.style.display = "none", 5000);
      }
      // Refresh market so the purchased listing updates
      loadPlayerListings();
    } catch(e) {
      console.error("[_buyListing] Cloud Function error:", e);
      // Surface the actual error message from the Cloud Function
      const msg = e?.details?.message || e?.message || String(e);
      errEl.textContent = `Purchase failed: ${msg}`;
      // Also reload market in case listing is stale (e.g. already sold)
      loadPlayerListings();
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "BUY";
      }
    }
  };
};


  return { buyItem, sellItem, loadPlayerListings, loadMoreMyListings: () => window._loadMoreMyListings(), getItemRarity: _getItemRarity };
}
