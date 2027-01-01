function sanitizeBestowRequest(data, { HttpsError, getItemType, makeIid }) {
  const targetUid = data?.targetUid;
  if (typeof targetUid !== "string" || !targetUid.trim() || targetUid.includes("/"))
    throw new HttpsError("invalid-argument", "Choose a valid recipient.");

  const gold = data?.gold == null ? 0 : data.gold;
  if (!Number.isSafeInteger(gold) || gold < 0 || gold > 10_000_000)
    throw new HttpsError("invalid-argument", "Gold must be a whole amount between 0 and 10,000,000.");

  const rawItems = data?.items == null ? [] : data.items;
  if (!Array.isArray(rawItems) || rawItems.length > 20)
    throw new HttpsError("invalid-argument", "Choose up to 20 item types.");

  const items = rawItems.flatMap((item) => {
    if (!item || typeof item.name !== "string" || !item.name.trim() || item.name.trim().length > 80)
      throw new HttpsError("invalid-argument", "Each bestowed item needs a valid name.");
    const qty = item.qty;
    if (!Number.isSafeInteger(qty) || qty < 1 || qty > 1000)
      throw new HttpsError("invalid-argument", "Each item quantity must be a whole amount from 1 to 1,000.");
    const name = item.name.trim();
    const type = getItemType(name);
    if (["equipment", "weapon", "armor"].includes(type)) {
      if (qty > 10) throw new HttpsError("invalid-argument", "Equipment bestowals are limited to 10 copies per item.");
      return Array.from({ length: qty }, () => ({ name, type, qty: 1, iid: makeIid() }));
    }
    const normalized = { name, type, qty };
    if (typeof item.icon === "string" && item.icon.length <= 8) normalized.icon = item.icon;
    return [normalized];
  });
  if (items.length === 0 && gold === 0)
    throw new HttpsError("invalid-argument", "Bestow at least one item or a positive amount of gold.");
  return { targetUid: targetUid.trim(), gold, items };
}

module.exports = { sanitizeBestowRequest };
