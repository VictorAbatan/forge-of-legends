const ENCHANT_REQS = {
  E: [{stones:2,coins:100},{stones:4,coins:200},{stones:6,coins:300},{stones:8,coins:400},{stones:10,coins:500}],
  D: [{stones:2,coins:200},{stones:4,coins:300},{stones:6,coins:400},{stones:8,coins:500},{stones:10,coins:600}],
  C: [{stones:2,coins:300},{stones:4,coins:400},{stones:6,coins:500},{stones:8,coins:600},{stones:10,coins:700}],
  B: [{stones:4,coins:500},{stones:6,coins:700},{stones:8,coins:900},{stones:10,coins:1000},{stones:12,coins:1300}],
  A: [{stones:4,coins:600},{stones:6,coins:900},{stones:8,coins:1000},{stones:10,coins:1300},{stones:12,coins:1500}],
  S: [{stones:6,coins:700},{stones:8,coins:1000},{stones:10,coins:1500},{stones:12,coins:2500},{stones:15,coins:4000}],
};

const ENCHANT_SUCCESS_RATES = {
  E:[1.0,0.95,0.85,0.75,0.65], D:[1.0,0.95,0.85,0.75,0.65], C:[1.0,0.95,0.85,0.75,0.65],
  B:[1.0,0.85,0.70,0.55,0.40], A:[1.0,0.85,0.70,0.55,0.40], S:[0.70,0.50,0.30,0.10,0.03],
};

function baseEquipmentName(name) {
  return typeof name === "string" ? name.replace(/\s*\+\d+$/, "").trim() : "";
}

function createEnchantActions({ gradeForName, rng = Math.random, HttpsError }) {
  return function enchantCharacter(char, { iid }) {
    if (typeof iid !== "string" || !iid.trim()) throw new HttpsError("invalid-argument", "An item id is required.");
    const inventory = [...(char.inventory || [])];
    const targetItem = inventory.find(item => item.iid === iid);
    if (!targetItem) throw new HttpsError("not-found", "Item not found in inventory.");
    if (!["weapon", "armor", "equipment"].includes(targetItem.type))
      throw new HttpsError("failed-precondition", "Only owned equipment can be enchanted.");

    const derivedGrade = gradeForName(baseEquipmentName(targetItem.name));
    const itemGrade = typeof targetItem.grade === "string" ? targetItem.grade.toUpperCase() : derivedGrade;
    if (!ENCHANT_REQS[itemGrade] || !ENCHANT_SUCCESS_RATES[itemGrade])
      throw new HttpsError("failed-precondition", "This item has no valid enchantment grade.");

    const currentEnchantLevel = targetItem.enchantLevel == null ? 0 : Number(targetItem.enchantLevel);
    if (!Number.isInteger(currentEnchantLevel) || currentEnchantLevel < 0 || currentEnchantLevel > 5)
      throw new HttpsError("failed-precondition", "This item's enchantment level is invalid.");
    if (currentEnchantLevel >= 5) throw new HttpsError("failed-precondition", "Item is already at maximum enchant level (+5).");

    const reqs = ENCHANT_REQS[itemGrade][currentEnchantLevel];
    const successRate = ENCHANT_SUCCESS_RATES[itemGrade][currentEnchantLevel];
    const runestoneName = `${itemGrade}-grade Runestone`;
    const runeItem = inventory.find(item => item.name === runestoneName);
    if (!runeItem || runeItem.qty < reqs.stones)
      throw new HttpsError("failed-precondition", `Need ${reqs.stones}x ${runestoneName}. Have ${runeItem?.qty || 0}.`);
    if ((char.gold || 0) < reqs.coins)
      throw new HttpsError("failed-precondition", `Need ${reqs.coins} gold. Have ${char.gold || 0}.`);

    runeItem.qty -= reqs.stones;
    if (runeItem.qty <= 0) inventory.splice(inventory.indexOf(runeItem), 1);
    const success = rng() < successRate;
    let message;
    let newEnchantLevel = currentEnchantLevel;
    if (success) {
      newEnchantLevel += 1;
      targetItem.grade = itemGrade;
      targetItem.enchantLevel = newEnchantLevel;
      targetItem.name = `${baseEquipmentName(targetItem.name)} +${newEnchantLevel}`;
      if (["A", "S"].includes(itemGrade) && (newEnchantLevel === 3 || newEnchantLevel === 5))
        targetItem.bonusEffect = newEnchantLevel === 3 ? "Minor Effect Unlocked" : "Major Effect Unlocked";
      message = `✨ Enchantment succeeded! ${targetItem.name}`;
    } else {
      message = `💔 Enchantment failed. ${reqs.stones}x ${runestoneName} and ${reqs.coins} gold were consumed.`;
    }
    return {
      updates: { inventory, gold: (char.gold || 0) - reqs.coins },
      result: { success, message, newEnchantLevel, successRate: Math.round(successRate * 100), item: targetItem },
    };
  };
}

module.exports = { baseEquipmentName, createEnchantActions };
