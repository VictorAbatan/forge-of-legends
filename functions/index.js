// ═══════════════════════════════════════════════════════════════
//  FORGE OF LEGENDS — Cloud Functions
//  functions/index.js
// ═══════════════════════════════════════════════════════════════

// ── IMPORTS (only once, at the very top) ──
const { onCall, HttpsError }        = require("firebase-functions/v2/https");
const { onSchedule }                = require("firebase-functions/v2/scheduler");
const { onDocumentUpdated, onDocumentWritten } = require("firebase-functions/v2/firestore");
const { getFirestore, FieldValue, FieldPath } = require("firebase-admin/firestore");
const { initializeApp }             = require("firebase-admin/app");
const crypto                         = require("node:crypto");

initializeApp();
const db = getFirestore();

// Server-authoritative player-to-player trades (escrow engine in ./trades.js)
const { createTradeHandlers } = require("./trades");
const { createNpcAutoReplyHandler } = require("./npcAutoReply");
const { createChatDuelHandler } = require("./chatDuels");
const { isSoloHostTable, isSupportedPubGame, isValidD20Pick, isSafeGoldStake, readOpenPubTable } = require("./pubGameGuards");

// Server-side gold / death / travel / party / PvP-wager actions (./gameActions.js)
const { createGameHandlers, FEES } = require("./gameActions");
const { payFleeFee } = require("./battleEconomy");
const { createItemHandlers } = require("./itemActions");
const { applyFaithUpdate } = require("./faithProgression");
const { createEnchantActions } = require("./enchantActions");
const { sanitizeBestowRequest } = require("./bestowValidation");
const { marketPurchaseTotal } = require("./marketMoney");
const { guildPromotionDenial } = require("./guildRules");
const { createRaidHandlers } = require("./raidActions");
const { levelBonuses, RANK_ORDER: progressionRanks } = require("./progression");
const { createDailyQuestProgress, dailyDateKey } = require("./dailyQuestProgress");
const bumpDailyProgress = createDailyQuestProgress({ db });

// Server-side kill reward rules (generated from the game's own tables) used by claimKill
const { computeKillReward, VALID_GRADES, VALID_ZONES, ZONE_LEVEL_SLACK, zoneMinLevel,
        getItemType: rewardItemType, processExp: rewardProcessExp, randInt: rewardRandInt,
        LEVEL_BAND_STATS, ZONE_LEVEL_BAND, ZONE_MONSTER_POOLS, ZONE_GRADE } = require("./rewardTables");
const { resolveTurn: resolveServerBattleTurn, createMonster: createServerMonster } = require("./battleEngine");
const { effectiveMaxHp, effectiveMaxMana } = require("./combatStats");
const { oneTimeQuestClaimBlock } = require("./questSubmissionRules");
const { raidClaimDenial } = require("./raidRewardClaims");
const { publicCharacterProfile } = require("./publicCharacterProfile");

function timestampAtOrAfter(left, right) {
  if (!left || !right) return false;
  return left.seconds > right.seconds || (left.seconds === right.seconds && left.nanoseconds >= right.nanoseconds);
}

// ═══════════════════════════════════════════════════════════════
//  STATIC DATA (mirrors docs)
// ═══════════════════════════════════════════════════════════════

const RANK_ORDER = [
  "Wanderer","Follower","Disciple","Master",
  "Exalted","Crown","Supreme","Legend","Myth","Eternal"
];

const RANK_MULTIPLIERS = [1,2,3,4,5,7,9,11,13,15];

const MONSTER_STATS = {
  E: { hp:[80,120],    atk:[8,12],    def:[5,10],    dex:[5,10]    },
  D: { hp:[150,220],   atk:[15,22],   def:[10,18],   dex:[10,18]   },
  C: { hp:[300,450],   atk:[30,45],   def:[20,35],   dex:[20,35]   },
  B: { hp:[600,900],   atk:[60,85],   def:[40,65],   dex:[40,65]   },
  A: { hp:[1200,1800], atk:[110,160], def:[80,120],  dex:[80,120]  },
  S: { hp:[2500,4000], atk:[200,300], def:[150,220], dex:[150,220] },
};

const MONSTER_EXP = { E:20, D:50, C:120, B:300, A:700, S:1500 };

const MONSTER_DROPS = {
  E: { coins:[20,30],   resources:[{rarity:"common",chance:0.30}],                                                               potions:[{type:"minor_hp",chance:0.10}],    runestone:{grade:"E",chance:0.05} },
  D: { coins:[40,60],   resources:[{rarity:"common",chance:0.50},{rarity:"uncommon",chance:0.30}],                               potions:[{type:"minor_hp",chance:0.30}],    runestone:{grade:"D",chance:0.05} },
  C: { coins:[80,120],  resources:[{rarity:"common",chance:1.0},{rarity:"uncommon",chance:0.50},{rarity:"rare",chance:0.10}],    potions:[{type:"standard_hp",chance:0.10}], runestone:{grade:"C",chance:0.05} },
  B: { coins:[180,260], resources:[{rarity:"uncommon",chance:1.0},{rarity:"rare",chance:0.50},{rarity:"legendary",chance:0.05}], potions:[{type:"standard_hp",chance:0.30}], runestone:{grade:"B",chance:0.05} },
  A: { coins:[400,550], resources:[{rarity:"rare",chance:1.0},{rarity:"legendary",chance:0.30}],                                 potions:[{type:"greater_hp",chance:0.10}],  runestone:{grade:"A",chance:0.05} },
  S: { coins:[900,1200],resources:[{rarity:"legendary",chance:0.50},{rarity:"mythic",chance:0.10}],                              potions:[{type:"greater_hp",chance:0.30}],  runestone:{grade:"S",chance:0.05} },
};

const RESOURCE_POOLS = {
  common:    ["Iron","Copper","Tin","Blueberry","Apple","Trout","Carp","Mint Leaves","Basil Sprigs","Raw Meat","Tough Hide","Bone Fragments"],
  uncommon:  ["Silver","Bronze","Obsidian","Golden Pear","Moon Grape","Silverfin","Glowfish","Silverleaf","Goldroot","Leather","Fangs"],
  rare:      ["Gold","Mythril","Spirit Plum","Frost Apple","Shadow Fish","Flame Fish","Spirit-Herb","Jade-Vine","Spirit-Venison","Shadow-Hide"],
  legendary: ["Titanium","Adamantium","Celestial Fig","Dragonfruit","Celestial-Whale","Black-Unagi","Phoenix-Bloom","Middlemist-Red","Cyclops-Eye","Dragon Scales"],
  mythic:    ["Aetherium","Eden's Tear","Cosmic Leviathan","Void Orchid","Titan Heart"],
};

// ── Profession-specific resource pools ──────────────────────────────────────
// Monster drop loot is filtered to the character's profession so a Hunter
// never receives mining ores and a Miner never receives hunting materials.
// Falls back to the global RESOURCE_POOLS if profession is unknown.
const PROFESSION_RESOURCE_POOLS = {
  Miner:    {
    common:    ["Iron","Copper","Tin","Limestone","Coal"],
    uncommon:  ["Silver","Bronze","Obsidian","Marble","Quartz"],
    rare:      ["Gold","Mythril","Palladium"],
    legendary: ["Titanium","Adamantium"],
    mythic:    ["Aetherium"],
  },
  Forager:  {
    common:    ["Blueberries","Apples","Garlic","Mushroom","Melons"],
    uncommon:  ["Golden Pears","Moon Grapes","Sunfruit","Crystal Berries","Bitter Root"],
    rare:      ["Spirit Plum","Frost Apples","Ember Fruit"],
    legendary: ["Celestial Fig","Dragonfruit"],
    mythic:    ["Eden's Tear"],
  },
  Angler:   {
    common:    ["Trout","Carp","Catfish","Sardine","Pufferfish"],
    uncommon:  ["Silverfin","Glowfish","Spotted Eel","Coral Snapper","Red Minnow"],
    rare:      ["Shadow Fish","Flame Fish","Ying Koi"],
    legendary: ["Celestial-Whale","Black-Unagi"],
    mythic:    ["Cosmic Leviathan"],
  },
  Herbalist:{
    common:    ["Mint Leaves","Basil Sprigs","Wild Herbs","Soft Bark","Wood"],
    uncommon:  ["Silverleaf","Goldroot","Nightshade","Glowleaf","Lotus"],
    rare:      ["Spirit-Herb","Jade-Vine","Ghost Root"],
    legendary: ["Phoenix-Bloom","Middlemist-Red"],
    mythic:    ["Void Orchid"],
  },
  Hunter:   {
    common:    ["Raw Meat","Tough Hide","Bone Fragments","Feathers","Animal Fat"],
    uncommon:  ["Leather","Fangs","Fur","Horns","Claws"],
    rare:      ["Spirit-Venison","Shadow-Hide","Drake Meat"],
    legendary: ["Dragon Scales","Cyclops-Eye"],
    mythic:    ["Titan Heart"],
  },
};

const GUILD_RANKS = ["Leader","Officer","Member"];

const CORS_ORIGINS = [
  "http://127.0.0.1:5500",
  "http://localhost:5500",
  "https://inkcraftrp.web.app",
  "https://inkcraftrp.firebaseapp.com",
  "https://victorabatan.github.io",
];

const CALL_OPTS = { cors: CORS_ORIGINS, region: "europe-west1", invoker: "public" };

exports.chatDuelAction = onCall(CALL_OPTS, createChatDuelHandler({ db, fieldValue: FieldValue }));
exports.npcAutoReply = onCall(CALL_OPTS, createNpcAutoReplyHandler({ db, FieldValue, HttpsError }));
exports.syncPublicCharacterProfile = onDocumentWritten(
  { document: "characters/{uid}", region: "europe-west1" },
  async (event) => {
    const uid = event.params.uid;
    const after = event.data?.after;
    const profileRef = db.collection("characterProfiles").doc(uid);
    if (!after?.exists) {
      await profileRef.delete();
      return;
    }
    const profile = publicCharacterProfile(after.data(), uid);
    const before = event.data?.before;
    if (before?.exists && JSON.stringify(publicCharacterProfile(before.data(), uid)) === JSON.stringify(profile)) return;
    const sourceUpdatedAt = after.updateTime;
    await db.runTransaction(async (tx) => {
      const current = await tx.get(profileRef);
      if (current.exists && timestampAtOrAfter(current.data().sourceUpdatedAt, sourceUpdatedAt)) return;
      tx.set(profileRef, { ...profile, sourceUpdatedAt });
    });
  },
);

// One-page admin migration for profiles that existed before the projection trigger.
// Call again with nextCursor until it returns null.
exports.backfillPublicCharacterProfiles = onCall(CALL_OPTS, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Must be logged in.");
  if (request.auth.token.email_verified !== true) throw new HttpsError("permission-denied", "Verified deity access is required.");
  const user = await db.collection("users").doc(uid).get();
  if (user.data()?.role !== "deity") throw new HttpsError("permission-denied", "Verified deity access is required.");
  const cursor = request.data?.cursor;
  if (cursor != null && (typeof cursor !== "string" || cursor.length > 128 || cursor.includes("/"))) {
    throw new HttpsError("invalid-argument", "Invalid migration cursor.");
  }
  let query = db.collection("characters").orderBy(FieldPath.documentId()).limit(300);
  if (cursor) query = query.startAfter(db.collection("characters").doc(cursor));
  const page = await query.get();
  if (page.empty) return { processed: 0, nextCursor: null };
  await db.runTransaction(async (tx) => {
    const profileRefs = page.docs.map((character) => db.collection("characterProfiles").doc(character.id));
    const existingProfiles = await tx.getAll(...profileRefs);
    page.docs.forEach((character, index) => {
      const sourceUpdatedAt = character.updateTime;
      if (existingProfiles[index].exists && timestampAtOrAfter(existingProfiles[index].data().sourceUpdatedAt, sourceUpdatedAt)) return;
      tx.set(profileRefs[index], { ...publicCharacterProfile(character.data(), character.id), sourceUpdatedAt });
    });
  });
  return { processed: page.size, nextCursor: page.size === 300 ? page.docs[page.size - 1].id : null };
});

const raidHandlers = createRaidHandlers({ db, HttpsError });
exports.raidAction = onCall(CALL_OPTS, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Must be logged in.");
  return raidHandlers.handle(uid, request.data || {});
});

// ═══════════════════════════════════════════════════════════════
//  HELPERS
// ═══════════════════════════════════════════════════════════════

function rand(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

async function getCharacter(uid) {
  const snap = await db.collection("characters").doc(uid).get();
  if (!snap.exists) throw new HttpsError("not-found", "Character not found.");
  return { id: snap.id, ...snap.data() };
}

// Safe read-modify-write for inventory (and any other char fields).
// Retries automatically on contention. Use instead of getCharacter + .update()
// whenever the write includes inventory to prevent race-condition clobbers.
async function withCharTransaction(uid, fn) {
  const charRef = db.collection("characters").doc(uid);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(charRef);
    if (!snap.exists) throw new HttpsError("not-found", "Character not found.");
    const char = { id: snap.id, ...snap.data() };
    const updates = await fn(char, tx);
    if (updates && Object.keys(updates).length > 0) {
      tx.update(charRef, updates);
    }
    return updates;
  });
}

function getRankIdx(rank) {
  return Math.max(0, RANK_ORDER.indexOf(rank));
}

function generateMonster(grade, rankIdx) {
  const base  = MONSTER_STATS[grade];
  const multi = RANK_MULTIPLIERS[rankIdx] || 1;
  const names = {
    E: ["Blue-mane Wolf","Five-Fanged Bear","Groundhog Turtle","Twin-faced Serpent","Vicious Gremlin","Rampage Bull"],
    D: ["Flame Spirit","Water Wraith","Stone Golem","Ice Ifrit","Lightning Shroud","Mist Phantom"],
    C: ["Skeletal Beast","Condemned Knight","Revenant Bishop","Ghoul Blatherer","Cursed Fiend","Penitent Priest"],
    B: ["Dark Sphinx","Blue Phoenix","Fallen Cyclops","Cerberus","Blood Kraken"],
    A: ["Profane Priest","Devil Centurion","Demonic Herald","Corrupted Sage","Abomination"],
    S: ["Abyssal Eater","Void Lurker","Chaoswalker","Oblivion Eye","Godless Thing"],
  };
  return {
    grade,
    name:  pick(names[grade] || ["Unknown"]),
    hp:    rand(base.hp[0],  base.hp[1])  * multi,
    maxHp: rand(base.hp[0],  base.hp[1])  * multi,
    atk:   rand(base.atk[0], base.atk[1]) * multi,
    def:   rand(base.def[0], base.def[1]) * multi,
    dex:   rand(base.dex[0], base.dex[1]) * multi,
  };
}

// profession is optional — if provided (e.g. char.profession) drops are filtered
// to only include resources that belong to that profession. Falls back to the
// global pool so callers that don't pass profession still work correctly.
function rollDrops(grade, profession) {
  const table   = MONSTER_DROPS[grade];
  const gold    = rand(table.coins[0], table.coins[1]);
  const rewards = { gold, items: [] };

  // Choose the right pool: profession-specific if available, global otherwise
  const profPools = (profession && PROFESSION_RESOURCE_POOLS[profession]) || null;

  table.resources.forEach(r => {
    if (Math.random() < r.chance) {
      const pool = (profPools && profPools[r.rarity] && profPools[r.rarity].length > 0)
        ? profPools[r.rarity]
        : (RESOURCE_POOLS[r.rarity] || RESOURCE_POOLS.common);
      rewards.items.push({ name: pick(pool), icon:"📦", type:"material", rarity: r.rarity, qty:1 });
    }
  });

  if (table.potions && Math.random() < table.potions[0].chance) {
    rewards.items.push({ name:"Minor HP Potion", icon:"🧪", type:"consumable", qty:1 });
  }

  if (table.runestone && Math.random() < table.runestone.chance) {
    rewards.items.push({ name:`${table.runestone.grade}-grade Runestone`, icon:"💎", type:"material", qty:1 });
  }

  return rewards;
}

function makeIid() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}
function isEquipmentType(type) {
  // The client stores gear as "equipment" (older paths used "weapon"/"armor") — accept all three
  return type === "weapon" || type === "armor" || type === "equipment";
}
function mergeInventory(inventory, newItems) {
  const inv = [...inventory];
  newItems.forEach(newItem => {
    if (isEquipmentType(newItem.type)) {
      // Each equipment piece is unique — never stack, always push with a fresh iid
      const qty = newItem.qty || 1;
      for (let i = 0; i < qty; i++) {
        inv.push({ ...newItem, qty: 1, iid: makeIid() });
      }
    } else {
      const existing = inv.find(i => i.name === newItem.name);
      if (existing) existing.qty += newItem.qty;
      else inv.push({ ...newItem });
    }
  });
  return inv;
}

function getPrimaryStat(charClass, stats) {
  const map = { Warrior:"str", Guardian:"def", Arcanist:"int", Hunter:"dex", Assassin:"dex", Cleric:"int", Summoner:"int" };
  return stats[map[charClass] || "str"] || 10;
}

function calcSkillDamage(skillName, stats, currentMana, charClass) {
  const SKILLS = {
    "Cleave":           { dmgPct:1.05, stat:"str", mana:0  },
    "Battle Cry":       { dmgPct:0,    stat:"str", mana:10, effect:"STR +20%" },
    "Crushing Blow":    { dmgPct:1.10, stat:"str", mana:0  },
    "War Stomp":        { dmgPct:0,    stat:"str", mana:0,  effect:"Enemy stunned for 1 turn" },
    "Bleeding Edge":    { dmgPct:0.15, stat:"str", mana:20, effect:"Bleed: +15% STR/turn for 3 turns" },
    "Titan Breaker":    { dmgPct:1.70, stat:"str", mana:50 },
    "Berserker's Oath": { dmgPct:0,    stat:"str", mana:40, effect:"STR +60%, DEX +20%, costs 25% HP" },
    "War God's Fury":   { dmgPct:0,    stat:"str", mana:50, effect:"STR +80%" },
    "Arcane Bolt":      { dmgPct:1.05, stat:"int", mana:5  },
    "Mana Pulse":       { dmgPct:1.00, stat:"int", mana:0  },
    "Astral Lance":     { dmgPct:1.40, stat:"int", mana:25 },
    "Meteorfall":       { dmgPct:1.80, stat:"int", mana:50 },
    "Pierce":           { dmgPct:1.05, stat:"dex", mana:0  },
    "Vital Shot":       { dmgPct:1.35, stat:"dex", mana:0  },
    "Slayer":           { dmgPct:1.70, stat:"dex", mana:0  },
    "Backstab":         { dmgPct:1.20, stat:"dex", mana:0  },
    "Thunder Strike":   { dmgPct:1.35, stat:"dex", mana:0  },
    "Healing Light":    { dmgPct:0,    stat:"int", mana:10, effect:"Restores 15% HP" },
    "Sacred Spark":     { dmgPct:1.05, stat:"int", mana:5  },
    "Lashing":          { dmgPct:1.05, stat:"int", mana:5  },
  };

  const skill = SKILLS[skillName];
  if (!skill) return { error: `Unknown skill: ${skillName}` };
  if (currentMana < skill.mana) return { error: `Not enough mana. Need ${skill.mana}.` };

  const statVal = stats[skill.stat] || 10;
  const damage  = Math.round(statVal * skill.dmgPct);
  return { damage, manaCost: skill.mana, effect: skill.effect || null };
}

function getCraftingRecipes() {
  // Full recipe list mirroring the frontend CANONICAL_* recipe objects.
  // Keyed by npc type — the craftItem function looks up by npc + recipeName.
  // Equipment uses grade sub-keys but the cloud function flattens them into
  // a single blacksmith list for lookup.
  // PRICES: synced from CANONICAL_EQUIP_RECIPES in dashboard.js (authoritative source).
  const EQUIP = {
    E: [
      { name:"Rusted Greatsword", type:"weapon", cost:2200,  requires:[{name:"Iron",qty:10},{name:"Tough Hide",qty:4}] },
      { name:"Crude Bow",         type:"weapon", cost:2100,  requires:[{name:"Iron",qty:8},{name:"Leather",qty:2}] },
      { name:"Iron Dagger",       type:"weapon", cost:2000,  requires:[{name:"Iron",qty:8},{name:"Bone Fragments",qty:2}] },
      { name:"Apprentice Wand",   type:"weapon", cost:2300,  requires:[{name:"Quartz",qty:6},{name:"Animal Fat",qty:4}] },
      { name:"Shortblade",        type:"weapon", cost:2100,  requires:[{name:"Iron",qty:10}] },
      { name:"Bone Mace",         type:"weapon", cost:2150,  requires:[{name:"Bone Fragments",qty:8},{name:"Iron",qty:2}] },
      { name:"Hunter Knife",      type:"weapon", cost:2100,  requires:[{name:"Iron",qty:6},{name:"Fur",qty:4}] },
      { name:"Quartz Rod",        type:"weapon", cost:2400,  requires:[{name:"Quartz",qty:8},{name:"Limestone",qty:4}] },
      { name:"Tin Blade",         type:"weapon", cost:2000,  requires:[{name:"Tin",qty:10}] },
      { name:"Feather Knife",     type:"weapon", cost:2150,  requires:[{name:"Iron",qty:6},{name:"Feathers",qty:4}] },
      { name:"Leather Vest",      type:"armor",  cost:2000,  requires:[{name:"Leather",qty:10}] },
      { name:"Iron Plate",        type:"armor",  cost:2300,  requires:[{name:"Iron",qty:10}] },
      { name:"Bone Armor",        type:"armor",  cost:2100,  requires:[{name:"Bone Fragments",qty:10}] },
      { name:"Fur Coat",          type:"armor",  cost:1900,  requires:[{name:"Fur",qty:9}] },
      { name:"Hide Armor",        type:"armor",  cost:2050,  requires:[{name:"Tough Hide",qty:10}] },
      { name:"Feather Cloak",     type:"armor",  cost:1900,  requires:[{name:"Feathers",qty:9}] },
      { name:"Tin Armor",         type:"armor",  cost:2150,  requires:[{name:"Tin",qty:10}] },
      { name:"Copper Plate",      type:"armor",  cost:2100,  requires:[{name:"Copper",qty:10}] },
      { name:"Marble Guard",      type:"armor",  cost:2300,  requires:[{name:"Marble",qty:12}] },
      { name:"Obsidian Layer",    type:"armor",  cost:2400,  requires:[{name:"Obsidian",qty:15}] },
    ],
    D: [
      { name:"Obsidian Greatsword", type:"weapon", cost:8600,  requires:[{name:"Obsidian",qty:20},{name:"Coal",qty:10}] },
      { name:"Silver Wand",         type:"weapon", cost:8400,  requires:[{name:"Silver",qty:20},{name:"Tough Hide",qty:8}] },
      { name:"Longbow",             type:"weapon", cost:8300,  requires:[{name:"Leather",qty:20},{name:"Iron",qty:8}] },
      { name:"Twin Daggers",        type:"weapon", cost:8350,  requires:[{name:"Fangs",qty:20},{name:"Copper",qty:8}] },
      { name:"Warhammer",           type:"weapon", cost:8700,  requires:[{name:"Bronze",qty:25},{name:"Bone Fragments",qty:10}] },
      { name:"Arc Rod",             type:"weapon", cost:8500,  requires:[{name:"Quartz",qty:20},{name:"Feathers",qty:12}] },
      { name:"Bronze Blade",        type:"weapon", cost:8300,  requires:[{name:"Bronze",qty:15},{name:"Leather",qty:10}] },
      { name:"Hunter Bow",          type:"weapon", cost:8250,  requires:[{name:"Fur",qty:15},{name:"Tin",qty:10}] },
      { name:"Spiked Mace",         type:"weapon", cost:8450,  requires:[{name:"Marble",qty:20},{name:"Bone Fragments",qty:10}] },
      { name:"Mystic Knife",        type:"weapon", cost:8550,  requires:[{name:"Claws",qty:15},{name:"Horns",qty:10}] },
      { name:"Steel Armor",         type:"armor",  cost:8600,  requires:[{name:"Iron",qty:20},{name:"Silver",qty:10}] },
      { name:"Reinforced Leather",  type:"armor",  cost:8200,  requires:[{name:"Leather",qty:14},{name:"Coal",qty:8}] },
      { name:"Silver Guard",        type:"armor",  cost:8500,  requires:[{name:"Silver",qty:20},{name:"Animal Fat",qty:10}] },
      { name:"Bone Plate",          type:"armor",  cost:8700,  requires:[{name:"Bone Fragments",qty:25},{name:"Marble",qty:10}] },
      { name:"Fur Armor",           type:"armor",  cost:8100,  requires:[{name:"Fur",qty:10},{name:"Limestone",qty:10}] },
      { name:"Horned Armor",        type:"armor",  cost:8750,  requires:[{name:"Horns",qty:28},{name:"Tin",qty:15}] },
      { name:"Scale Vest",          type:"armor",  cost:8450,  requires:[{name:"Tough Hide",qty:15},{name:"Silver",qty:10}] },
      { name:"Bronze Armor",        type:"armor",  cost:8600,  requires:[{name:"Bronze",qty:20},{name:"Copper",qty:15}] },
      { name:"Obsidian Plate",      type:"armor",  cost:8800,  requires:[{name:"Obsidian",qty:30},{name:"Claws",qty:10}] },
      { name:"Marble Armor",        type:"armor",  cost:8400,  requires:[{name:"Marble",qty:20},{name:"Bone Fragments",qty:10}] },
    ],
    C: [
      { name:"Silver Greatsword", type:"weapon", cost:32800,  requires:[{name:"Silver",qty:56},{name:"Spirit Venison",qty:16}] },
      { name:"Arcane Staff",      type:"weapon", cost:35200,  requires:[{name:"Quartz",qty:64},{name:"Shadow Hide",qty:24}] },
      { name:"Composite Bow",     type:"weapon", cost:33600,  requires:[{name:"Leather",qty:56},{name:"Gold",qty:24}] },
      { name:"Assassin Daggers",  type:"weapon", cost:34400,  requires:[{name:"Fangs",qty:55},{name:"Palladium",qty:16}] },
      { name:"Mystic Blade",      type:"weapon", cost:33200,  requires:[{name:"Marble",qty:48},{name:"Spirit Venison",qty:16}] },
      { name:"War Maul",          type:"weapon", cost:36800,  requires:[{name:"Obsidian",qty:64},{name:"Mythril",qty:24}] },
      { name:"Spellknife",        type:"weapon", cost:34800,  requires:[{name:"Quartz",qty:56},{name:"Shadow Hide",qty:16}] },
      { name:"Dagon Bow",         type:"weapon", cost:34000,  requires:[{name:"Silver",qty:56},{name:"Drake Meat",qty:24}] },
      { name:"Bronze Cleaver",    type:"weapon", cost:33600,  requires:[{name:"Bronze",qty:40},{name:"Palladium",qty:24}] },
      { name:"Dark Rod",          type:"weapon", cost:38000,  requires:[{name:"Quartz",qty:56},{name:"Obsidian",qty:40}] },
      { name:"Shining Armor",     type:"armor",  cost:36000,  requires:[{name:"Silver",qty:64},{name:"Spirit Venison",qty:40}] },
      { name:"Bronze Cuirass",    type:"armor",  cost:37200,  requires:[{name:"Bronze",qty:72},{name:"Gold",qty:50}] },
      { name:"Jagged Chainmail",  type:"armor",  cost:35200,  requires:[{name:"Claws",qty:56},{name:"Palladium",qty:24}] },
      { name:"Bone Fortress",     type:"armor",  cost:37600,  requires:[{name:"Horns",qty:72},{name:"Mythril",qty:40}] },
      { name:"Obsidian Vest",     type:"armor",  cost:38400,  requires:[{name:"Obsidian",qty:80},{name:"Shadow Hide",qty:40}] },
      { name:"Reptilian Scale",   type:"armor",  cost:35600,  requires:[{name:"Marble",qty:56},{name:"Drake Meat",qty:32}] },
      { name:"Shadow Cloak",      type:"armor",  cost:34400,  requires:[{name:"Fur",qty:48},{name:"Shadow Hide",qty:24}] },
      { name:"Golden Cape",       type:"armor",  cost:33600,  requires:[{name:"Leather",qty:48},{name:"Gold",qty:16}] },
      { name:"Warlord Hide",      type:"armor",  cost:36400,  requires:[{name:"Horns",qty:64},{name:"Palladium",qty:40}] },
      { name:"Arcane Shell",      type:"armor",  cost:39200,  requires:[{name:"Obsidian",qty:80},{name:"Spirit Venison",qty:48}] },
    ],
    B: [
      { name:"Myth-Blade",       type:"weapon", cost:163000, requires:[{name:"Mythril",qty:150},{name:"Adamantium",qty:50}] },
      { name:"High-Scepter",     type:"weapon", cost:163500, requires:[{name:"Spirit Venison",qty:170},{name:"Adamantium",qty:50}] },
      { name:"Draconic Bow",     type:"weapon", cost:160000, requires:[{name:"Drake Meat",qty:150},{name:"Dragon Scales",qty:40}] },
      { name:"Shadow-Strike",    type:"weapon", cost:163200, requires:[{name:"Shadow Hide",qty:140},{name:"Titanium",qty:50}] },
      { name:"Warbreaker",       type:"weapon", cost:166000, requires:[{name:"Palladium",qty:190},{name:"Titanium",qty:60}] },
      { name:"Mystic Jian",      type:"weapon", cost:163400, requires:[{name:"Spirit Venison",qty:140},{name:"Dragon Scales",qty:50}] },
      { name:"Phantom Longbow",  type:"weapon", cost:163100, requires:[{name:"Gold",qty:160},{name:"Cyclops Eye",qty:30}] },
      { name:"Spellhammer",      type:"weapon", cost:163600, requires:[{name:"Shadow Hide",qty:180},{name:"Cyclops Eye",qty:30}] },
      { name:"Venom Daggers",    type:"weapon", cost:163300, requires:[{name:"Palladium",qty:150},{name:"Adamantium",qty:40}] },
      { name:"Ancient Wand",     type:"weapon", cost:166200, requires:[{name:"Mythril",qty:200},{name:"Cyclops Eye",qty:40}] },
      { name:"Void-Spell Armor",    type:"armor",  cost:166000, requires:[{name:"Shadow Hide",qty:170},{name:"Titanium",qty:100}] },
      { name:"Golden Scales",       type:"armor",  cost:163000, requires:[{name:"Gold",qty:150},{name:"Dragon Scales",qty:70}] },
      { name:"Night Cloak",         type:"armor",  cost:163500, requires:[{name:"Shadow Hide",qty:140},{name:"Cyclops Eye",qty:90}] },
      { name:"Spirit-Ward",         type:"armor",  cost:166500, requires:[{name:"Spirit Venison",qty:180},{name:"Adamantium",qty:120}] },
      { name:"Paladin's Mantle",    type:"armor",  cost:160800, requires:[{name:"Palladium",qty:100},{name:"Dragon Scales",qty:60}] },
      { name:"Draconic Robe",       type:"armor",  cost:163200, requires:[{name:"Drake Meat",qty:150},{name:"Dragon Scales",qty:70}] },
      { name:"Titanic Hide",        type:"armor",  cost:169500, requires:[{name:"Palladium",qty:200},{name:"Titanium",qty:150}] },
      { name:"Golden Warplate",     type:"armor",  cost:166800, requires:[{name:"Gold",qty:200},{name:"Adamantium",qty:120}] },
      { name:"Mythic Cuirass",      type:"armor",  cost:163400, requires:[{name:"Mythril",qty:140},{name:"Cyclops Eye",qty:70}] },
      { name:"Quintessence Mantle", type:"armor",  cost:169000, requires:[{name:"Spirit Venison",qty:200},{name:"Shadow Hide",qty:150}] },
    ],
    A: [
      { name:"Eragon-blade",  type:"weapon", cost:684000, requires:[{name:"Dragon Scales",qty:360},{name:"Adamantium",qty:144},{name:"Palladium",qty:120}] },
      { name:"Void-Steel",    type:"weapon", cost:682000, requires:[{name:"Cyclops Eye",qty:396},{name:"Titanium",qty:120},{name:"Shadow Hide",qty:108}] },
      { name:"Star Lance",    type:"weapon", cost:688000, requires:[{name:"Dragon Scales",qty:420},{name:"Aetherium",qty:12}] },
      { name:"Crack",         type:"weapon", cost:682500, requires:[{name:"Adamantium",qty:324},{name:"Titanium",qty:144},{name:"Mythril",qty:168}] },
      { name:"Divine Fall",   type:"weapon", cost:684500, requires:[{name:"Cyclops Eye",qty:372},{name:"Dragon Scales",qty:144},{name:"Gold",qty:120}] },
      { name:"Nether-Bow",    type:"weapon", cost:682000, requires:[{name:"Adamantium",qty:324},{name:"Titanium",qty:120},{name:"Shadow Hide",qty:108}] },
      { name:"Holy Relic",    type:"weapon", cost:690000, requires:[{name:"Dragon Scales",qty:360},{name:"Titan Heart",qty:12},{name:"Aetherium",qty:12}] },
      { name:"Realm Cleaver", type:"weapon", cost:686500, requires:[{name:"Titanium",qty:384},{name:"Titan Heart",qty:12},{name:"Mythril",qty:144}] },
      { name:"BeastFang",     type:"weapon", cost:684000, requires:[{name:"Dragon Scales",qty:360},{name:"Adamantium",qty:120},{name:"Drake Meat",qty:84}] },
      { name:"Scion",         type:"weapon", cost:686000, requires:[{name:"Cyclops Eye",qty:372},{name:"Aetherium",qty:12},{name:"Spirit Venison",qty:120}] },
      { name:"Heart Hide",        type:"armor",  cost:686000, requires:[{name:"Adamantium",qty:396},{name:"Titan Heart",qty:24}] },
      { name:"Destroyer Mantle",  type:"armor",  cost:690000, requires:[{name:"Titanium",qty:432},{name:"Aetherium",qty:24},{name:"Gold",qty:84}] },
      { name:"Chaos-garb",        type:"armor",  cost:682500, requires:[{name:"Cyclops Eye",qty:312},{name:"Dragon Scales",qty:120},{name:"Shadow Hide",qty:108}] },
      { name:"Devastator Armor",  type:"armor",  cost:680000, requires:[{name:"Adamantium",qty:288},{name:"Cyclops Eye",qty:120},{name:"Drake Meat",qty:108}] },
      { name:"Tectonic-Mail",     type:"armor",  cost:684500, requires:[{name:"Titanium",qty:360},{name:"Aetherium",qty:12}] },
      { name:"Elemental Shroud",  type:"armor",  cost:686500, requires:[{name:"Cyclops Eye",qty:384},{name:"Aetherium",qty:12},{name:"Mythril",qty:204}] },
      { name:"Colossal Veil",     type:"armor",  cost:688500, requires:[{name:"Titanium",qty:420},{name:"Dragon Scales",qty:156},{name:"Shadow Hide",qty:132}] },
      { name:"Realm-Bound Tunic", type:"armor",  cost:684000, requires:[{name:"Dragon Scales",qty:360},{name:"Cyclops Eye",qty:144},{name:"Spirit Venison",qty:120}] },
      { name:"Serpentine-Robe",   type:"armor",  cost:680500, requires:[{name:"Adamantium",qty:300},{name:"Cyclops Eye",qty:120},{name:"Drake Meat",qty:108}] },
      { name:"Vasto-Shell",       type:"armor",  cost:688000, requires:[{name:"Titanium",qty:240},{name:"Titan Heart",qty:12},{name:"Aetherium",qty:12}] },
    ],
    S: [
      { name:"Abjuration", type:"weapon", cost:2800000, requires:[{name:"Aetherium",qty:140},{name:"Titan Heart",qty:140},{name:"Titanium",qty:280},{name:"Palladium",qty:700}] },
      { name:"Genesis",    type:"weapon", cost:2800000, requires:[{name:"Aetherium",qty:140},{name:"Titan Heart",qty:140},{name:"Adamantium",qty:280},{name:"Spirit Venison",qty:700}] },
      { name:"Longinus",   type:"weapon", cost:2800000, requires:[{name:"Aetherium",qty:140},{name:"Titan Heart",qty:140},{name:"Cyclops Eye",qty:280},{name:"Gold",qty:700}] },
      { name:"Jingu Bang", type:"weapon", cost:2800000, requires:[{name:"Aetherium",qty:140},{name:"Titan Heart",qty:140},{name:"Dragon Scales",qty:280},{name:"Mythril",qty:700}] },
      { name:"Ragnarok",   type:"weapon", cost:2800000, requires:[{name:"Aetherium",qty:140},{name:"Titan Heart",qty:140},{name:"Titanium",qty:280},{name:"Shadow Hide",qty:700}] },
      { name:"Godslayer",  type:"weapon", cost:2800000, requires:[{name:"Aetherium",qty:140},{name:"Titan Heart",qty:140},{name:"Adamantium",qty:280},{name:"Spirit Venison",qty:700}] },
      { name:"Durandal",   type:"weapon", cost:2800000, requires:[{name:"Aetherium",qty:140},{name:"Titan Heart",qty:140},{name:"Dragon Scales",qty:280},{name:"Drake Meat",qty:700}] },
      { name:"Excalibur",  type:"weapon", cost:2800000, requires:[{name:"Aetherium",qty:140},{name:"Titan Heart",qty:140},{name:"Dragon Scales",qty:280},{name:"Gold",qty:700}] },
      { name:"Bane",       type:"weapon", cost:2800000, requires:[{name:"Aetherium",qty:140},{name:"Titan Heart",qty:140},{name:"Cyclops Eye",qty:280},{name:"Shadow Hide",qty:700}] },
      { name:"Judgment",   type:"weapon", cost:2800000, requires:[{name:"Aetherium",qty:140},{name:"Titan Heart",qty:140},{name:"Titanium",qty:280},{name:"Mythril",qty:700}] },
      { name:"Saturn",     type:"armor",  cost:2800000, requires:[{name:"Aetherium",qty:140},{name:"Titan Heart",qty:140},{name:"Dragon Scales",qty:280},{name:"Gold",qty:700}] },
      { name:"Unshadowed", type:"armor",  cost:2800000, requires:[{name:"Aetherium",qty:140},{name:"Titan Heart",qty:140},{name:"Cyclops Eye",qty:280},{name:"Spirit Venison",qty:700}] },
      { name:"Null",       type:"armor",  cost:2800000, requires:[{name:"Aetherium",qty:140},{name:"Titan Heart",qty:140},{name:"Titanium",qty:280},{name:"Shadow Hide",qty:700}] },
      { name:"Dominion",   type:"armor",  cost:2800000, requires:[{name:"Aetherium",qty:140},{name:"Titan Heart",qty:140},{name:"Adamantium",qty:280},{name:"Palladium",qty:700}] },
      { name:"Godshroud",  type:"armor",  cost:2800000, requires:[{name:"Aetherium",qty:140},{name:"Titan Heart",qty:140},{name:"Dragon Scales",qty:280},{name:"Gold",qty:700}] },
      { name:"Oblivion",   type:"armor",  cost:2800000, requires:[{name:"Aetherium",qty:140},{name:"Titan Heart",qty:140},{name:"Cyclops Eye",qty:280},{name:"Shadow Hide",qty:700}] },
      { name:"Gungnir",    type:"armor",  cost:2800000, requires:[{name:"Aetherium",qty:140},{name:"Titan Heart",qty:140},{name:"Titanium",qty:280},{name:"Mythril",qty:700}] },
      { name:"Imperium",   type:"armor",  cost:2800000, requires:[{name:"Aetherium",qty:140},{name:"Titan Heart",qty:140},{name:"Dragon Scales",qty:280},{name:"Gold",qty:700}] },
      { name:"Worldshell", type:"armor",  cost:2800000, requires:[{name:"Aetherium",qty:140},{name:"Titan Heart",qty:140},{name:"Adamantium",qty:280},{name:"Spirit Venison",qty:700}] },
      { name:"Eternity",   type:"armor",  cost:2800000, requires:[{name:"Aetherium",qty:140},{name:"Titan Heart",qty:140},{name:"Cyclops Eye",qty:280},{name:"Drake Meat",qty:700}] },
    ],
  };

  // Flatten all equipment grades into a single blacksmith list
  const blacksmith = Object.entries(EQUIP).flatMap(([grade, items]) => items.map(item => ({ ...item, grade })));

  const alchemist = [
    // ── HP Potions ───────────────────────────────────────────────────────────
    { name:"Minor HP Potion",       type:"consumable", cost:100,  requires:[{name:"Mint Leaves",qty:2},{name:"Wood",qty:2},{name:"Silverleaf",qty:2}] },
    { name:"Standard HP Potion",    type:"consumable", cost:500,  requires:[{name:"Goldroot",qty:2},{name:"Spirit Herb",qty:2}] },
    { name:"Greater HP Potion",     type:"consumable", cost:1000, requires:[{name:"Phoenix Bloom",qty:2},{name:"Void Orchid",qty:2}] },
    // ── Mana Potions ─────────────────────────────────────────────────────────
    { name:"Minor Mana Potion",     type:"consumable", cost:100,  requires:[{name:"Wild Herbs",qty:2},{name:"Wood",qty:2},{name:"Lotus",qty:2}] },
    { name:"Standard Mana Potion",  type:"consumable", cost:500,  requires:[{name:"Glowleaf",qty:2},{name:"Ghost Root",qty:2}] },
    { name:"Greater Mana Potion",   type:"consumable", cost:1000, requires:[{name:"Middlemist",qty:2},{name:"Void Orchid",qty:2}] },
    // ── Luck Potions ─────────────────────────────────────────────────────────
    { name:"Minor Luck Potion",     type:"consumable", cost:100,  requires:[{name:"Basil Sprigs",qty:2},{name:"Wood",qty:2},{name:"Nightshade",qty:2}] },
    { name:"Standard Luck Potion",  type:"consumable", cost:500,  requires:[{name:"Goldroot",qty:2},{name:"Jade Vine",qty:2}] },
    { name:"Greater Luck Potion",   type:"consumable", cost:1000, requires:[{name:"Middlemist",qty:1},{name:"Phoenix Bloom",qty:1},{name:"Void Orchid",qty:1}] },
    // ── EXP (Insight) Potions ────────────────────────────────────────────────
    { name:"Minor EXP Potion",      type:"consumable", cost:100,  requires:[{name:"Soft Bark",qty:2},{name:"Wood",qty:2},{name:"Glowleaf",qty:2}] },
    { name:"Standard EXP Potion",   type:"consumable", cost:500,  requires:[{name:"Nightshade",qty:2},{name:"Lotus",qty:2}] },
    { name:"Greater EXP Potion",    type:"consumable", cost:1000, requires:[{name:"Silverleaf",qty:1},{name:"Middlemist",qty:1},{name:"Phoenix Bloom",qty:1},{name:"Void Orchid",qty:1}] },
  ];

  const cook = [
    // ── Strength Foods ───────────────────────────────────────────────────────
    { name:"Grilled Meat Skewer",    type:"consumable", cost:300,   requires:[{name:"Raw Meat",qty:5},{name:"Garlic",qty:2},{name:"Apples",qty:2}] },
    { name:"Spiced Steak",           type:"consumable", cost:900,   requires:[{name:"Raw Meat",qty:5},{name:"Golden Pears",qty:2},{name:"Bitter Root",qty:2}] },
    { name:"Hunter's Feast",        type:"consumable", cost:2700,  requires:[{name:"Raw Meat",qty:5},{name:"Spirit Plum",qty:2},{name:"Shadowfish",qty:2}] },
    { name:"Dragonfire Roast",       type:"consumable", cost:8100,  requires:[{name:"Raw Meat",qty:5},{name:"Dragonfruit",qty:2},{name:"Black Unagi",qty:2}] },
    { name:"Eden Banquet",           type:"consumable", cost:24300, requires:[{name:"Eden's Tear",qty:1},{name:"Cosmic Leviathan",qty:1},{name:"Red Minnow",qty:5},{name:"Crystal Berries",qty:5}] },
    // ── Intelligence Foods ───────────────────────────────────────────────────
    { name:"Herb Fish Soup",         type:"consumable", cost:300,   requires:[{name:"Trout",qty:5},{name:"Garlic",qty:2},{name:"Melons",qty:2}] },
    { name:"Glow Stew",              type:"consumable", cost:900,   requires:[{name:"Pufferfish",qty:5},{name:"Glowfish",qty:2},{name:"Moon Grapes",qty:2}] },
    { name:"Mystic Broth",           type:"consumable", cost:2700,  requires:[{name:"Catfish",qty:5},{name:"Shadowfish",qty:2},{name:"Spirit Plum",qty:2}] },
    { name:"Celestial Sashimi",      type:"consumable", cost:8100,  requires:[{name:"Mushroom",qty:5},{name:"Celestial Whale",qty:2},{name:"Celestial Fig",qty:2}] },
    { name:"Cosmic Infusion",        type:"consumable", cost:24300, requires:[{name:"Cosmic Leviathan",qty:1},{name:"Eden's Tear",qty:1},{name:"Spotted Eel",qty:5},{name:"Sunfruit",qty:5}] },
    // ── Defense Foods ────────────────────────────────────────────────────────
    { name:"Roasted Carp",           type:"consumable", cost:300,   requires:[{name:"Carp",qty:5},{name:"Apples",qty:2},{name:"Mushroom",qty:2}] },
    { name:"Ironbody Stew",          type:"consumable", cost:900,   requires:[{name:"Bone Fragments",qty:5},{name:"Silverfin",qty:2},{name:"Coral Snapper",qty:2}] },
    { name:"Frosthide Meal",         type:"consumable", cost:2700,  requires:[{name:"Tough Hide",qty:5},{name:"Ying Koi",qty:2},{name:"Frost Apples",qty:2}] },
    { name:"Titan Shell Dish",       type:"consumable", cost:8100,  requires:[{name:"Blueberries",qty:5},{name:"Black Unagi",qty:2},{name:"Dragonfruit",qty:2}] },
    { name:"Eternal Fortress Feast", type:"consumable", cost:24300, requires:[{name:"Cosmic Leviathan",qty:1},{name:"Eden's Tear",qty:1},{name:"Silverfin",qty:5},{name:"Moon Grapes",qty:5}] },
    // ── Dexterity Foods ──────────────────────────────────────────────────────
    { name:"Fried Sardine",          type:"consumable", cost:300,   requires:[{name:"Sardine",qty:5},{name:"Blueberries",qty:2},{name:"Melons",qty:2}] },
    { name:"Crystal Splash Meal",    type:"consumable", cost:900,   requires:[{name:"Melon",qty:5},{name:"Crystal Berries",qty:2},{name:"Sunfruit",qty:2}] },
    { name:"Assassin's Dish",       type:"consumable", cost:2700,  requires:[{name:"Garlic",qty:5},{name:"Flamefish",qty:2},{name:"Ember Fruit",qty:2}] },
    { name:"Phantom Platter",        type:"consumable", cost:8100,  requires:[{name:"Feathers",qty:5},{name:"Black Unagi",qty:2},{name:"Celestial Fig",qty:2}] },
    { name:"Divine Speed Feast",     type:"consumable", cost:24300, requires:[{name:"Cosmic Leviathan",qty:1},{name:"Eden's Tear",qty:1},{name:"Golden Pears",qty:5},{name:"Coral Snapper",qty:5}] },
  ];

  return { blacksmith, alchemist, cook, enchanter: [] };
}

async function requireDeity(uid) {
  const userSnap = await db.collection("users").doc(uid).get();
  if (!userSnap.exists || userSnap.data().role !== "deity") {
    throw new HttpsError("permission-denied", "Only Deity accounts can perform this action.");
  }
}

// ═══════════════════════════════════════════════════════════════
//  SCHEDULED CLEANUP: Activity Events (weekly)
// ═══════════════════════════════════════════════════════════════

exports.cleanupOldActivityEvents = onSchedule({
  schedule:  "every sunday 03:00",
  timeZone:  "Europe/London",
  region:    "europe-west1",
}, async () => {
  const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const snap   = await db.collection("activityEvents").where("timestamp", "<", new Date(cutoff)).get();
  const batch  = db.batch();
  snap.forEach(d => batch.delete(d.ref));
  if (!snap.empty) await batch.commit();
  console.log(`Deleted ${snap.size} old activity events.`);
  return { deleted: snap.size };
});

// ═══════════════════════════════════════════════════════════════
//  COMBAT FUNCTIONS
// ═══════════════════════════════════════════════════════════════

exports.startBattle = onCall(CALL_OPTS, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Must be logged in.");
  const { grade, zoneName = null, mode = "manual" } = request.data || {};
  if (!VALID_GRADES.includes(grade)) throw new HttpsError("invalid-argument", "Invalid monster grade.");
  if (!['manual','auto'].includes(mode)) throw new HttpsError("invalid-argument", "Invalid battle mode.");
  if (typeof zoneName !== "string" || !VALID_ZONES.has(zoneName)) throw new HttpsError("invalid-argument", "Choose a valid battle zone.");
  if (ZONE_GRADE[zoneName] !== grade) throw new HttpsError("invalid-argument", "That monster grade is not available in this zone.");

  const charRef = db.collection("characters").doc(uid);
  const battleRef = db.collection("battles").doc(uid);
  const now = Date.now();
  const band = zoneName ? ZONE_LEVEL_BAND[zoneName] : null;
  const monster = createServerMonster({
    grade, zoneName, levelBand: band, stats: band ? LEVEL_BAND_STATS[band] : null,
    names: zoneName ? (ZONE_MONSTER_POOLS[zoneName] || []) : [],
  });
  return db.runTransaction(async (tx) => {
    const [cSnap, bSnap] = await Promise.all([tx.get(charRef), tx.get(battleRef)]);
    if (!cSnap.exists) throw new HttpsError("not-found", "Character not found.");
    const char = cSnap.data();
    if (char.isDead) throw new HttpsError("failed-precondition", "You are dead and cannot battle.");
    if (Number.isFinite(Number(char.hp)) && Number(char.hp) <= 0) {
      throw new HttpsError("failed-precondition", "Your HP is depleted. You cannot start another battle.");
    }
    if (zoneName && zoneMinLevel(zoneName) > (Number(char.level) || 1) + ZONE_LEVEL_SLACK) {
      throw new HttpsError("permission-denied", "You are far too low level for that zone.");
    }
    if (zoneName) {
      const key = zonePoolKey(zoneName);
      const saved = (char.zoneKills && char.zoneKills[key]) || {};
      const resetAt = Number(saved.resetAt) || 0;
      if (resetAt > now) {
        const mins = Math.max(1, Math.ceil((resetAt - now) / 60000));
        throw new HttpsError("resource-exhausted", `The monsters in this zone are all slain. They respawn in ${mins} min.`);
      }
    }
    if (bSnap.exists && bSnap.data().serverOwned && bSnap.data().status === "active") {
      const active = bSnap.data();
      return { grade:active.grade, zoneName:active.zoneName || null, monster:active.monster,
        playerHp:active.playerHp, playerMana:active.playerMana, turn:active.turn || 1, status:active.status,
        log:active.log || [], resumed:true };
    }
    const hpMax = effectiveMaxHp(char), manaMax = effectiveMaxMana(char);
    const hp = Math.min(hpMax, Math.max(1, Number(char.hp) || hpMax));
    const mana = Math.min(manaMax, Math.max(0, Number(char.mana) || 0));
    const battle = {
      serverOwned:true, uid, grade, zoneName, mode, monster, playerHp:hp, playerMana:mana,
      turn:1, status:"active", log:[`⚔️ You encountered a ${monster.name}! ${band ? `(Lv.${band})` : `(Grade ${grade})`}`],
      startedAt:now, lastActionAt:now,
    };
    tx.set(battleRef, battle);
    return { grade, zoneName, monster, playerHp:hp, playerMana:mana, turn:1, status:"active", log:battle.log };
  });
});

exports.battleTurn = onCall(CALL_OPTS, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Must be logged in.");
  const { action, skillName = null, stanceIndex = null, expectedTurn } = request.data || {};
  if (!['melee','skill','flee'].includes(action)) throw new HttpsError("invalid-argument", "Invalid battle action.");
  if (!Number.isInteger(expectedTurn) || expectedTurn < 1) {
    throw new HttpsError("invalid-argument", "Battle turn is missing. Refresh the battle and try again.");
  }
  const charRef = db.collection("characters").doc(uid);
  const battleRef = db.collection("battles").doc(uid);
  const limitRef = db.collection("killClaims").doc(uid);
  const now = Date.now();
  const result = await db.runTransaction(async (tx) => {
    const [cSnap, bSnap, limitSnap] = await Promise.all([tx.get(charRef), tx.get(battleRef), tx.get(limitRef)]);
    if (!cSnap.exists) throw new HttpsError("not-found", "Character not found.");
    if (!bSnap.exists || !bSnap.data().serverOwned || bSnap.data().status !== "active") {
      throw new HttpsError("failed-precondition", "No active server battle.");
    }
    const char = cSnap.data(), battle = bSnap.data();
    if (battle.turn !== expectedTurn) {
      throw new HttpsError("failed-precondition", "That battle turn has already advanced. Refresh the battle state and try again.");
    }
    if (char.isDead) throw new HttpsError("failed-precondition", "You are dead and cannot battle.");
    let resolved;
    try { resolved = resolveServerBattleTurn({ char, battle, action, skillName, stanceIndex }); }
    catch (err) { throw new HttpsError("failed-precondition", err.message || "Invalid battle action."); }

    const savedBattle = { ...resolved.battle, lastActionAt:now, log:resolved.log };
    if (resolved.status === "victory") {
      const limit = limitSnap.exists ? limitSnap.data() : {};
      if (limit.lastAt && now - Number(limit.lastAt) < KILL_MIN_GAP_MS) {
        throw new HttpsError("resource-exhausted", "Too fast: that kill came in quicker than a fight can last.");
      }
      let windowStart = Number(limit.windowStart) || 0;
      let count = Number(limit.count) || 0;
      if (!windowStart || now - windowStart >= KILL_WINDOW_MS) { windowStart = now; count = 0; }
      if (count >= KILL_HOURLY_CAP) throw new HttpsError("resource-exhausted", "Hourly kill limit reached. Try again later.");
      const reward = computeKillReward(char, { grade:battle.grade, zoneName:battle.zoneName || null, source:battle.mode || "manual" });
      const payout = applyPayout(char, { gold:reward.drops.gold, px:reward.px, items:reward.drops.items });
      const update = { ...payout.upd, hp:resolved.hp, mana:resolved.mana, lastActive:now };
      if (reward.companion) {
        update.companionLevel = reward.companion.level;
        update.companionExp = reward.companion.exp;
      }
      if (battle.zoneName) {
        const key = zonePoolKey(battle.zoneName);
        const poolSize = ZONE_POOL_SIZE_BY_NAME[battle.zoneName] || ZONE_POOL_SIZE[battle.grade] || 40;
        const saved = (char.zoneKills && char.zoneKills[key]) || {};
        let count = Number(saved.count) || 0, resetAt = Number(saved.resetAt) || 0;
        if (resetAt && now >= resetAt) { count = 0; resetAt = 0; }
        if (resetAt && now < resetAt) throw new HttpsError("resource-exhausted", "This zone's monsters have not respawned yet.");
        if (count >= poolSize) count = 0;
        count++;
        if (count >= poolSize) resetAt = now + ZONE_RESPAWN_MS;
        update.zoneKills = { ...(char.zoneKills || {}), [key]:{ count, resetAt } };
        savedBattle.zone = { zone:battle.zoneName, count, resetAt, poolSize };
      }
      await bumpDailyProgress(tx, uid, { hunter:1, slayer:1 }, now);
      tx.update(charRef, update);
      tx.set(limitRef, { lastAt:now, windowStart, count:count + 1 });
      const { inventory:_inventory, ...localUpdate } = update;
      savedBattle.rewards = { drops:{ gold:reward.drops.gold, items:payout.given }, expGain:reward.expGain, px:reward.px, local:localUpdate, companion:reward.companion };
      tx.set(battleRef, savedBattle);
      return { ...resolved, battle:savedBattle, rewards:{ ...savedBattle.rewards, local:{ ...localUpdate, inventory:update.inventory } } };
    }
    const characterUpdate = { hp:resolved.hp, mana:resolved.mana, lastActive:now };
    const fleePayment = action === "flee" ? payFleeFee(char.gold, FEES.flee) : null;
    if (fleePayment) characterUpdate.gold = fleePayment.gold;
    tx.update(charRef, characterUpdate);
    tx.set(battleRef, savedBattle);
    return { ...resolved, battle:savedBattle, ...(fleePayment ? { gold:fleePayment.gold } : {}) };
  });
  if (result.status === "defeat") {
    const death = await gameHandlers.handle(uid, { action:"die" });
    result.resurrectAt = death.resurrectAt;
    result.inventory = death.inventory;
  }
  return result;
});

exports.useBattlePotion = onCall(CALL_OPTS, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Must be logged in.");
  const name = String(request.data?.name || "").trim();
  const isHp = name.includes("HP Potion") || name.includes("Health Potion");
  const isMana = name.includes("Mana Potion");
  if (!name || (!isHp && !isMana)) throw new HttpsError("invalid-argument", "That item is not a battle potion.");
  const charRef = db.collection("characters").doc(uid);
  const battleRef = db.collection("battles").doc(uid);
  return db.runTransaction(async (tx) => {
    const [cSnap, bSnap] = await Promise.all([tx.get(charRef), tx.get(battleRef)]);
    if (!cSnap.exists || !bSnap.exists) throw new HttpsError("not-found", "Battle not found.");
    const battle = bSnap.data();
    if (!battle.serverOwned || battle.status !== "active") throw new HttpsError("failed-precondition", "No active server battle.");
    const char = cSnap.data();
    const inventory = (char.inventory || []).map((item) => ({ ...item }));
    const index = inventory.findIndex((item) => item.name === name && !item.iid);
    if (index < 0) throw new HttpsError("failed-precondition", `You don't have any ${name}.`);
    if ((Number(inventory[index].qty) || 1) > 1) inventory[index].qty = (Number(inventory[index].qty) || 1) - 1;
    else inventory.splice(index, 1);
    const playerHpMax = effectiveMaxHp(char), playerManaMax = effectiveMaxMana(char);
    let playerHp = Math.min(playerHpMax, Number(battle.playerHp) || 0);
    let playerMana = Math.min(playerManaMax, Number(battle.playerMana) || 0);
    const pct = name.includes("Minor") ? 0.20 : name.includes("Greater") ? 0.70 : 0.40;
    const restore = isHp ? Math.round(playerHpMax * pct * require("./combatStats").healingReceivedMult(char)) : Math.round(playerManaMax * pct);
    const applied = isHp ? Math.min(restore, playerHpMax - playerHp) : Math.min(restore, playerManaMax - playerMana);
    if (isHp) playerHp += applied; else playerMana += applied;
    await bumpDailyProgress(tx, uid, { potions:1 }, Date.now());
    tx.update(charRef, { inventory, hp:playerHp, mana:playerMana, lastActive:Date.now() });
    tx.update(battleRef, { playerHp, playerMana, lastActionAt:Date.now() });
    return { success:true, name, effect:isHp ? "hp" : "mana", applied, playerHp, playerMana, inventory };
  });
});

exports.stopBattle = onCall(CALL_OPTS, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Must be logged in.");
  const battleRef = db.collection("battles").doc(uid);
  const charRef = db.collection("characters").doc(uid);
  return db.runTransaction(async (tx) => {
    const [bSnap, cSnap] = await Promise.all([tx.get(battleRef), tx.get(charRef)]);
    if (!bSnap.exists || !bSnap.data().serverOwned || bSnap.data().status !== "active") return { stopped:false };
    const battle = bSnap.data(), now = Date.now();
    tx.update(battleRef, { status:"stopped", lastActionAt:now });
    if (cSnap.exists) tx.update(charRef, { hp:battle.playerHp, mana:battle.playerMana, lastActive:now });
    return { stopped:true, playerHp:battle.playerHp, playerMana:battle.playerMana };
  });
});

exports.autoBattle = onCall(CALL_OPTS, async () => {
  // RETIRED: this legacy function paid rewards using old formulas and trusted the browser
  // for the monster grade. All kill rewards now go through claimKill.
  throw new HttpsError("unimplemented", "This function was retired. Kills are paid through claimKill.");
});

exports.resurrect = onCall(CALL_OPTS, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Must be logged in.");

  const char = await getCharacter(uid);
  if (!char.isDead) throw new HttpsError("failed-precondition", "You are not dead.");

  const resurrectAt = char.resurrectAt?.toDate?.() || new Date(char.resurrectAt);
  if (resurrectAt > new Date()) {
    const remaining = Math.ceil((resurrectAt - Date.now()) / 60000);
    throw new HttpsError("failed-precondition", `Cannot resurrect yet. ${remaining} minutes remaining.`);
  }

  await db.collection("characters").doc(uid).update({
    isDead:      false,
    resurrectAt: null,
    lastActive: Date.now(),
    hp:          Math.floor((char.hpMax||100) * 0.5),
    mana:        Math.floor((char.manaMax||50) * 0.5),
  });

  return { success: true, message: "You have been resurrected at 50% HP." };
});

// ═══════════════════════════════════════════════════════════════
//  CRAFTING
// ═══════════════════════════════════════════════════════════════

exports.craftItem = onCall(CALL_OPTS, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Must be logged in.");

  const { recipeName, npc } = request.data;
  const RECIPES = getCraftingRecipes();

  // Primary lookup: exact npc key + case-insensitive name match
  const normalised = recipeName?.trim().toLowerCase();
  let recipe = RECIPES[npc]?.find(r => r.name.toLowerCase() === normalised);

  // Fallback: search every NPC list so a wrong npc value never blocks a valid recipe
  if (!recipe) {
    for (const list of Object.values(RECIPES)) {
      recipe = list.find(r => r.name.toLowerCase() === normalised);
      if (recipe) break;
    }
  }

  if (!recipe) throw new HttpsError("not-found", `Recipe not found: ${recipeName}`);

  // Use a transaction so a simultaneous gather/battle victory can't clobber inventory
  let craftedItem;
  await withCharTransaction(uid, async (char) => {
    const inv = [...(char.inventory||[])];

    for (const req of recipe.requires) {
      const owned = inv.find(i => i.name === req.name);
      if (!owned || owned.qty < req.qty)
        throw new HttpsError("failed-precondition", `Missing materials: need ${req.qty}x ${req.name}, have ${owned?.qty||0}`);
    }
    if ((char.gold||0) < (recipe.cost||0))
      throw new HttpsError("failed-precondition", `Not enough gold. Need ${recipe.cost}, have ${char.gold||0}`);

    for (const req of recipe.requires) {
      const item = inv.find(i => i.name === req.name);
      item.qty -= req.qty;
      if (item.qty <= 0) inv.splice(inv.indexOf(item), 1);
    }

    const typeIcons = { weapon:"⚔️", armor:"🛡️", consumable:"🧪" };
    craftedItem = { name: recipe.name, icon: recipe.icon || typeIcons[recipe.type] || "📦", type: recipe.type, qty: 1 };
    if (isEquipmentType(recipe.type) && recipe.grade) craftedItem.grade = recipe.grade;
    if (isEquipmentType(recipe.type)) craftedItem.iid = makeIid();
    const merged = mergeInventory(inv, [craftedItem]);

    return { inventory: merged, gold: (char.gold||0) - (recipe.cost||0) };
  });

  return { success: true, item: craftedItem, message: `${craftedItem.name} crafted successfully!` };
});

// ═══════════════════════════════════════════════════════════════
//  ENCHANTMENT
// ═══════════════════════════════════════════════════════════════

const enchantCharacter = createEnchantActions({
  HttpsError,
  gradeForName: (name) => getCraftingRecipes().blacksmith.find(recipe => recipe.name === name)?.grade || "E",
});

exports.enchantItem = onCall(CALL_OPTS, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Must be logged in.");
  let result;
  await withCharTransaction(uid, async (char) => {
    const attempt = enchantCharacter(char, request.data || {});
    result = attempt.result;
    return attempt.updates;
  });
  return result;
});

// ═══════════════════════════════════════════════════════════════
//  RANK ASCENSION
// ═══════════════════════════════════════════════════════════════

exports.ascendRank = onCall(CALL_OPTS, async () => {
  // RETIRED: rank ascension now runs in itemAction ("ascend"), which the game uses. This older
  // copy used different formulas, so it is switched off rather than left callable.
  throw new HttpsError("unimplemented", "This function was retired. Ascension is handled by itemAction.");
});

// ═══════════════════════════════════════════════════════════════
//  GUILD SYSTEM
// ═══════════════════════════════════════════════════════════════

exports.createGuild = onCall(CALL_OPTS, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Must be logged in.");

  const { name: rawName, description, avatarUrl } = request.data || {};
  const name = typeof rawName === "string" ? rawName.trim() : "";
  if (name.length < 3 || name.length > 30)
    throw new HttpsError("invalid-argument", "Guild name must be 3-30 characters.");

  const GUILD_COST = 500;
  const charRef = db.collection("characters").doc(uid);
  const guilds = db.collection("guilds");
  const guildRef = guilds.doc();
  const nameKey = crypto.createHash("sha256").update(name.toLocaleLowerCase("en-US")).digest("hex");
  const reservationRef = db.collection("guildNameReservations").doc(nameKey);
  await db.runTransaction(async tx => {
    const [charSnap, reservationSnap, existingSnap] = await Promise.all([
      tx.get(charRef), tx.get(reservationRef),
      tx.get(guilds.where("name", "==", name).limit(1)),
    ]);
    if (!charSnap.exists) throw new HttpsError("not-found", "Character not found.");
    const char = charSnap.data();
    if (char.guildId) throw new HttpsError("failed-precondition", "You are already in a guild.");
    const balance = Number(char.gold) || 0;
    if (balance < GUILD_COST) {
      throw new HttpsError("failed-precondition", `Creating a guild costs ${GUILD_COST} gold. You have ${balance}.`);
    }
    if (reservationSnap.exists || !existingSnap.empty) {
      throw new HttpsError("already-exists", "Guild name already taken.");
    }
    const member = { uid, name: char.name || "Player", rank: "Leader", joinedAt: new Date() };
    tx.create(guildRef, {
      name, description:description||"", avatarUrl:avatarUrl||"",
      leaderId:uid, members:[member],
      memberCount:1, createdAt:FieldValue.serverTimestamp(), missions:[], gold:0,
    });
    tx.create(reservationRef, { guildId: guildRef.id, name, createdAt: FieldValue.serverTimestamp() });
    tx.update(charRef, { guildId: guildRef.id, guildName: name, guildRank: "Leader", gold: balance - GUILD_COST });
  });

  return { success:true, guildId:guildRef.id, name, message:`Guild "${name}" created!` };
});

exports.joinGuild = onCall(CALL_OPTS, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Must be logged in.");

  const { guildId } = request.data || {};
  if (typeof guildId !== "string" || !guildId || guildId.includes("/"))
    throw new HttpsError("invalid-argument", "Invalid guild.");
  const charRef = db.collection("characters").doc(uid);
  const guildRef = db.collection("guilds").doc(guildId);
  let guildName = "";
  await db.runTransaction(async tx => {
    const [charSnap, guildSnap] = await Promise.all([tx.get(charRef), tx.get(guildRef)]);
    if (!charSnap.exists) throw new HttpsError("not-found", "Character not found.");
    if (!guildSnap.exists) throw new HttpsError("not-found", "Guild not found.");
    const char = charSnap.data();
    const guild = guildSnap.data();
    if (char.guildId) throw new HttpsError("failed-precondition", "Already in a guild. Leave first.");
    const members = Array.isArray(guild.members) ? guild.members : [];
    if (members.some(member => member.uid === uid)) {
      throw new HttpsError("failed-precondition", "Your character is already listed in this guild.");
    }
    guildName = guild.name || "Guild";
    const nextMembers = [...members, { uid, name: char.name || "Player", rank: "Member", joinedAt: new Date() }];
    tx.update(guildRef, { members: nextMembers, memberCount: nextMembers.length });
    tx.update(charRef, { guildId, guildName, guildRank: "Member" });
  });

  return { success:true, guildName, message:`Joined "${guildName}"!` };
});

exports.leaveGuild = onCall(CALL_OPTS, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Must be logged in.");

  const charRef = db.collection("characters").doc(uid);
  await db.runTransaction(async tx => {
    const charSnap = await tx.get(charRef);
    if (!charSnap.exists) throw new HttpsError("not-found", "Character not found.");
    const char = charSnap.data();
    if (!char.guildId) throw new HttpsError("failed-precondition", "Not in a guild.");
    const guildRef = db.collection("guilds").doc(char.guildId);
    const guildSnap = await tx.get(guildRef);
    if (!guildSnap.exists) throw new HttpsError("not-found", "Guild not found.");
    const guild = guildSnap.data();
    const members = (Array.isArray(guild.members) ? guild.members : []).filter(m => m.uid !== uid);
    if (guild.leaderId === uid && members.length > 0) {
      throw new HttpsError("failed-precondition", "Transfer leadership before leaving.");
    }
    tx.update(charRef, { guildId: null, guildName: null, guildRank: null });
    if (members.length === 0) {
      const nameKey = crypto.createHash("sha256").update(String(guild.name || "").trim().toLocaleLowerCase("en-US")).digest("hex");
      tx.delete(guildRef);
      tx.delete(db.collection("guildNameReservations").doc(nameKey));
    } else {
      tx.update(guildRef, { members, memberCount: members.length });
    }
  });
  return { success:true, message:"You left the guild." };
});

exports.promoteGuildMember = onCall(CALL_OPTS, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Must be logged in.");

  const { targetUid, newRank } = request.data || {};
  if (typeof targetUid !== "string" || !targetUid || targetUid.includes("/"))
    throw new HttpsError("invalid-argument", "Invalid guild member.");
  if (!GUILD_RANKS.includes(newRank)) throw new HttpsError("invalid-argument", "Invalid rank.");
  const charRef = db.collection("characters").doc(uid);
  const targetRef = db.collection("characters").doc(targetUid);
  await db.runTransaction(async tx => {
    const actorSnap = await tx.get(charRef);
    if (!actorSnap.exists) throw new HttpsError("not-found", "Character not found.");
    const actor = actorSnap.data();
    if (!actor.guildId) throw new HttpsError("failed-precondition", "Not in a guild.");
    if (actor.guildRank !== "Leader" && actor.guildRank !== "Officer") {
      throw new HttpsError("permission-denied", "Only Leaders and Officers can promote members.");
    }
    const guildRef = db.collection("guilds").doc(actor.guildId);
    const [guildSnap, targetSnap] = await Promise.all([tx.get(guildRef), tx.get(targetRef)]);
    if (!guildSnap.exists) throw new HttpsError("not-found", "Guild not found.");
    if (!targetSnap.exists) throw new HttpsError("not-found", "Guild member not found.");
    const guild = guildSnap.data();
    const members = Array.isArray(guild.members) ? guild.members : [];
    const denial = guildPromotionDenial({
      actorUid: uid,
      actor,
      guild: { ...guild, id: actor.guildId, members },
      targetUid,
      target: targetSnap.data(),
      newRank,
    });
    if (denial) throw new HttpsError("permission-denied", denial);
    if (newRank === "Leader") {
      const nextMembers = members.map(member => {
        if (member.uid === uid) return { ...member, rank: "Officer" };
        if (member.uid === targetUid) return { ...member, rank: "Leader" };
        return member;
      });
      tx.update(guildRef, { leaderId: targetUid, members: nextMembers });
      tx.update(charRef, { guildRank: "Officer" });
      tx.update(targetRef, { guildRank: "Leader" });
      return;
    }
    tx.update(guildRef, { members: members.map(member => member.uid === targetUid ? { ...member, rank: newRank } : member) });
    tx.update(targetRef, { guildRank: newRank });
  });

  return { success:true, message:`Member promoted to ${newRank}.` };
});

exports.createGuildMission = onCall(CALL_OPTS, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Must be logged in.");

  const { title, description, reward } = request.data;
  const char = await getCharacter(uid);
  if (!char.guildId) throw new HttpsError("failed-precondition", "Not in a guild.");
  if (char.guildRank !== "Leader" && char.guildRank !== "Officer")
    throw new HttpsError("permission-denied", "Only Leaders and Officers can create missions.");

  const mission = {
    id:          db.collection("_").doc().id,
    title, description, reward,
    createdBy:   char.name,
    createdAt:   new Date(),
    completedBy: null,
    status:      "active",
  };

  await db.collection("guilds").doc(char.guildId).update({ missions: FieldValue.arrayUnion(mission) });
  return { success:true, mission };
});

// ═══════════════════════════════════════════════════════════════
//  DEITY FUNCTIONS
// ═══════════════════════════════════════════════════════════════

exports.sendDivineVision = onCall(CALL_OPTS, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Must be logged in.");
  await requireDeity(uid);

  const { targetUid, message, type } = request.data;
  if (!targetUid || !message) throw new HttpsError("invalid-argument", "Missing targetUid or message.");

  const charSnap = await db.collection("characters").doc(uid).get();
  const charData = charSnap.data() || {};
  const deityName = (charData.name || charData.charClass || "").trim() || "Unknown Deity";

  await db.collection("divineVisions").doc(targetUid).collection("messages").add({
    message,
    type:      type || "knowledge",
    deityUid:  uid,
    deityName,
    from:      deityName,
    read:      false,
    sentAt:    FieldValue.serverTimestamp(),
  });

  return { success:true, message:"Divine vision sent." };
});

exports.bestowResources = onCall(CALL_OPTS, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Must be logged in.");
  await requireDeity(uid);

  const { targetUid, items, gold } = sanitizeBestowRequest(request.data || {}, {
    HttpsError,
    getItemType: rewardItemType,
    makeIid,
  });
  if (targetUid === uid) throw new HttpsError("failed-precondition", "Choose one of your worshippers.");
  const deityChar = await getCharacter(uid);
  const deityName = deityChar.charClass || deityChar.deity;
  if (typeof deityName !== "string" || !deityName.trim())
    throw new HttpsError("failed-precondition", "Your deity identity is not set.");
  const deityDisplayName = deityChar.name || deityName;

  let targetName;
  const bestowId = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  await withCharTransaction(targetUid, async (targetChar) => {
    if (targetChar.deity !== deityName)
      throw new HttpsError("permission-denied", "You can bestow resources only on your worshippers.");
    targetName = targetChar.name;
    const inv = mergeInventory(targetChar.inventory||[], items);
    const updates = {
      inventory:      inv,
      lastBestowId:   bestowId,
      lastBestowItems: items.reduce((s, i) => s + (i.qty||1), 0),
      lastBestowGold: gold,
    };
    // Use increment so concurrent gold changes (battle loot, market) are never overwritten
    if (gold > 0) {
      updates.gold = FieldValue.increment(gold);
    }
    return updates;
  });
  // Write a bestow record so deities can review history per worshipper
  try {
    await db.collection('deityNotifications').add({
      type:       'bestow',
      deityUid:   uid,
      deityName: deityDisplayName,
      playerUid:  targetUid,
      playerName: targetName,
      items:      items || [],
      gold:       gold  || 0,
      read:       true,   // bestow records are informational — no badge needed
      createdAt:  FieldValue.serverTimestamp(),
    });
  } catch(notifErr) {
    console.warn('[bestowResources] Notification write failed:', notifErr.message);
  }

  return { success:true, message:`Resources bestowed upon ${targetName}.` };
});

exports.createWorldEvent = onCall(CALL_OPTS, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Must be logged in.");
  await requireDeity(uid);

  const { title, description, type, duration, rewards } = request.data;
  const charSnap = await db.collection("characters").doc(uid).get();

  const eventRef = await db.collection("worldEvents").add({
    title, description,
    type:         type || "rp_plotline",
    createdBy:    charSnap.data()?.name || "A Deity",
    deityUid:     uid,
    status:       "active",
    participants: [],
    rewards:      rewards || [],
    expiresAt:    duration ? new Date(Date.now() + duration * 60 * 60 * 1000) : null,
    createdAt:    FieldValue.serverTimestamp(),
  });

  return { success:true, eventId:eventRef.id, message:`World event "${title}" created!` };
});

exports.updateFaithLevel = onCall(CALL_OPTS, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Must be logged in.");
  await requireDeity(uid);

  const { targetUid, amount } = request.data || {};
  if (targetUid === uid) throw new HttpsError("failed-precondition", "Choose one of your worshippers.");
  const deityChar = await getCharacter(uid);
  const deityName = deityChar.charClass || deityChar.deity;
  const faithUpdate = await applyFaithUpdate({
    db,
    targetUid,
    deityName,
    amount: amount === undefined ? 1 : amount,
    HttpsError,
  });
  const { targetChar, oldFaith, newFaith } = faithUpdate;

  // Notify the deity if faith increased
  if (newFaith > oldFaith) {
    try {
      // ── Derive mantle + choir from faith level (mirrors FAITH_MANTLES in dashboard.js) ──
      const FAITH_MANTLES = [
        { mantle: 0, label: "Faithless",   choirs: [5,    10,   15]   },
        { mantle: 1, label: "Initiate",    choirs: [30,   35,   40]   },
        { mantle: 2, label: "Devotee",     choirs: [80,   85,   90]   },
        { mantle: 3, label: "Acolyte",     choirs: [180,  185,  190]  },
        { mantle: 4, label: "Zealot",      choirs: [380,  385,  390]  },
        { mantle: 5, label: "Chosen",      choirs: [780,  785,  790]  },
        { mantle: 6, label: "High Priest", choirs: [1580, 1585, 1590] },
      ];
      const _getFaithTier = (faith) => {
        let mantleIdx = 0;
        for (let i = FAITH_MANTLES.length - 1; i >= 0; i--) {
          if (faith >= FAITH_MANTLES[i].choirs[0]) { mantleIdx = i; break; }
          if (i === 0 && faith >= 0) { mantleIdx = 0; break; }
        }
        if (faith < FAITH_MANTLES[0].choirs[0]) mantleIdx = 0;
        const current = FAITH_MANTLES[mantleIdx];
        let choir = 0;
        for (let c = 2; c >= 0; c--) {
          if (faith >= current.choirs[c]) { choir = c + 1; break; }
        }
        return { label: current.label, mantleIdx, choir };
      };

      const oldTier = _getFaithTier(oldFaith);
      const newTier = _getFaithTier(newFaith);
      const mantleAscended = newTier.mantleIdx > oldTier.mantleIdx;

      await db.collection("deityNotifications").add({
        deityUid:   uid,
        type:       "faith_increase",
        subtype:    mantleAscended ? "mantle_ascension" : "choir_advancement",
        playerUid:  targetUid,
        playerName: targetChar.name || "Unknown",
        mantle:     newTier.label,
        choir:      newTier.choir,
        faithLevel: newFaith,
        oldFaith,
        newFaith,
        read:       false,
        createdAt:  require("firebase-admin/firestore").FieldValue.serverTimestamp(),
      });
    } catch(notifErr) {
      console.warn("[updateFaithLevel] Notification write failed:", notifErr.message);
    }
  }

  return { success:true, newFaith, message:`Faith level updated to ${newFaith}.` };
});

// ── Market helpers (shared by createListing / cancelListing / buyListing) ──
const MARKET_CLASSES = ["Resources", "Weapons", "Armor", "Food"];

function _baseName(name) {
  return String(name || "").replace(/\s*\+\d+$/, "").trim();
}

// Give items to an inventory WITHOUT regenerating iids (mergeInventory re-stamps them,
// which would lose the identity/enchant of a unique piece of gear).
function _giveItemsKeepIids(inv, items) {
  const out = inv.map(i => ({ ...i }));
  items.forEach(it => {
    if (isEquipmentType(it.type)) {
      out.push({ ...it, qty: 1, iid: it.iid || makeIid() });
    } else {
      const ex = out.find(i => i.name === it.name);
      if (ex) ex.qty = (ex.qty || 0) + (it.qty || 1);
      else out.push({ ...it, qty: it.qty || 1 });
    }
  });
  return out;
}

// What a buyer / cancelling seller receives for `n` units of a listing.
// New listings carry the full item objects (listing.stock for gear, listing.itemData for
// stackables); legacy listings fall back to a rebuilt item.
function _takeFromListing(listing, n) {
  const type = listing.itemType || "material";
  if (isEquipmentType(type)) {
    const stock = Array.isArray(listing.stock) ? listing.stock : [];
    const items = [];
    for (let i = 0; i < n; i++) {
      const s = stock[i];
      items.push(s
        ? { ...s, qty: 1, iid: s.iid || makeIid() }
        : { name: listing.itemName, icon: listing.itemIcon || "📦", type, qty: 1, iid: makeIid() });
    }
    return { items, stock: stock.slice(n) };
  }
  const base = listing.itemData
    ? { ...listing.itemData }
    : { name: listing.itemName, icon: listing.itemIcon || "📦", type };
  return { items: [{ ...base, name: listing.itemName, qty: n }], stock: null };
}

// ═══════════════════════════════════════════════════════════════
//  PLAYER MARKET — Create Listing(s)
//  Atomically removes the items from the seller's REAL inventory and creates the
//  listing(s) with the full item objects. Clients can no longer write marketListings.
//  Accepts { listings: [{ name, iid?, qty, pricePerUnit, marketClass, itemIcon }] } (1-20),
//  all-or-nothing in one transaction.
// ═══════════════════════════════════════════════════════════════
exports.createListing = onCall(CALL_OPTS, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Must be logged in.");

  const raw = Array.isArray(request.data?.listings) ? request.data.listings : [];
  if (raw.length < 1 || raw.length > 20) throw new HttpsError("invalid-argument", "Invalid listing request.");

  const reqs = raw.map(r => {
    const qty   = r?.qty;
    const price = r?.pricePerUnit;
    const name  = typeof r?.name === "string" ? r.name.trim() : "";
    const iid   = typeof r?.iid  === "string" ? r.iid : "";
    if (!Number.isInteger(qty)   || qty < 1   || qty > 100000)    throw new HttpsError("invalid-argument", "Invalid quantity.");
    if (!Number.isInteger(price) || price < 1 || price > 1000000000) throw new HttpsError("invalid-argument", "Invalid price.");
    if (!name && !iid) throw new HttpsError("invalid-argument", "No item specified.");
    return {
      name, iid, qty, price,
      marketClass: MARKET_CLASSES.includes(r.marketClass) ? r.marketClass : "Resources",
      icon: typeof r.itemIcon === "string" ? r.itemIcon.slice(0, 16) : "",
    };
  });

  const charRef     = db.collection("characters").doc(uid);
  const listingRefs = reqs.map(() => db.collection("marketListings").doc());

  return await db.runTransaction(async (tx) => {
    const snap = await tx.get(charRef);
    if (!snap.exists) throw new HttpsError("not-found", "Character not found.");
    const c   = snap.data();
    const inv = (c.inventory || []).map(i => ({ ...i }));
    const eq  = c.equipment || {};
    const unequip = {};          // dotted-field updates for any slot whose item leaves
    const docs = [];

    reqs.forEach((r, n) => {
      // ── locate the item in the SERVER inventory ──
      let idx = -1;
      if (r.iid) {
        idx = inv.findIndex(i => i.iid === r.iid);
      } else {
        const cands = inv.map((it, k) => ({ it, k })).filter(x => x.it.name === r.name);
        // for gear, prefer a copy that is not currently equipped
        const free = cands.find(x => !(x.it.iid && (x.it.iid === eq.weaponIid || x.it.iid === eq.armorIid)));
        idx = (free || cands[0] || { k: -1 }).k;
      }
      if (idx === -1) throw new HttpsError("failed-precondition", "You no longer have that item.");
      const entry = inv[idx];
      const have  = entry.qty || 1;
      if (have < r.qty) throw new HttpsError("failed-precondition", `You only have ${have} of ${entry.name}.`);

      const isEquip = isEquipmentType(entry.type);
      if (isEquip && (/\+\d+$/.test(String(entry.name || "").trim()) || (entry.enchantLevel || 0) > 0)) {
        throw new HttpsError("failed-precondition", "Enchanted equipment cannot be listed.");
      }

      // ── take the items out ──
      let stock = null, itemData = null;
      if (isEquip) {
        stock = [];
        for (let k = 0; k < r.qty; k++) {
          stock.push({ ...entry, qty: 1, iid: (have === 1 && k === 0 && entry.iid) ? entry.iid : makeIid() });
        }
      } else {
        const { qty: _q, ...rest } = entry;
        itemData = rest;
      }
      entry.qty = have - r.qty;
      if (entry.qty <= 0) inv.splice(idx, 1);

      // ── if equipped gear is leaving, clear the slot ──
      if (isEquip) {
        ["weapon", "armor"].forEach(slot => {
          const slotIid = eq[slot + "Iid"];
          if (slotIid && stock.some(s => s.iid === slotIid)) {
            unequip["equipment." + slot] = "";
            unequip["equipment." + slot + "Iid"] = "";
          } else if (!slotIid && eq[slot] && _baseName(eq[slot]) === _baseName(entry.name)
                     && !inv.some(i => _baseName(i.name) === _baseName(entry.name))) {
            // legacy name-only equip and that was the last copy
            unequip["equipment." + slot] = "";
          }
        });
      }

      const listing = {
        sellerUid:    uid,
        sellerName:   c.name || "Unknown",
        itemName:     entry.name,
        itemIcon:     entry.icon || r.icon || "📦",
        itemType:     entry.type || "material",
        marketClass:  r.marketClass,
        qty:          r.qty,
        pricePerUnit: r.price,
        totalPrice:   r.price * r.qty,
        listedAt:     FieldValue.serverTimestamp(),
      };
      if (stock)    listing.stock    = stock;
      if (itemData) listing.itemData = itemData;
      docs.push({ ref: listingRefs[n], data: listing });
    });

    await bumpDailyProgress(tx, uid, { market: 1 });
    tx.update(charRef, { inventory: inv, ...unequip });
    docs.forEach(d => tx.set(d.ref, d.data));
    return { success: true, listingIds: listingRefs.map(r => r.id) };
  });
});

// ═══════════════════════════════════════════════════════════════
//  PLAYER MARKET — Cancel Listing (seller only): returns the unsold stock
// ═══════════════════════════════════════════════════════════════
exports.cancelListing = onCall(CALL_OPTS, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Must be logged in.");
  const { listingId } = request.data || {};
  if (!listingId || typeof listingId !== "string") throw new HttpsError("invalid-argument", "Invalid listing.");

  const listingRef = db.collection("marketListings").doc(listingId);
  const charRef    = db.collection("characters").doc(uid);

  return await db.runTransaction(async (tx) => {
    const [lSnap, cSnap] = await Promise.all([tx.get(listingRef), tx.get(charRef)]);
    if (!lSnap.exists) throw new HttpsError("not-found", "Listing no longer exists.");
    if (!cSnap.exists) throw new HttpsError("not-found", "Character not found.");
    const listing = lSnap.data();
    if (listing.sellerUid !== uid) throw new HttpsError("permission-denied", "That is not your listing.");
    if (!(listing.qty > 0)) throw new HttpsError("failed-precondition", "Nothing left to cancel.");

    const { items } = _takeFromListing(listing, listing.qty);
    const inv = _giveItemsKeepIids(cSnap.data().inventory || [], items);

    tx.update(charRef, { inventory: inv });
    tx.update(listingRef, {
      qty: 0, totalPrice: 0, stock: [], cancelled: true,
      cancelledAt: FieldValue.serverTimestamp(),
    });
    return { success: true, itemName: listing.itemName, returned: listing.qty };
  });
});

// ═══════════════════════════════════════════════════════════════
//  PLAYER MARKET — Buy Listing
// ═══════════════════════════════════════════════════════════════

exports.buyListing = onCall(CALL_OPTS, async (request) => {
  const buyerUid = request.auth?.uid;
  if (!buyerUid) throw new HttpsError("unauthenticated", "Must be logged in.");

  const { listingId, qty } = request.data || {};
  if (!listingId || typeof listingId !== "string" || !Number.isInteger(qty) || qty < 1) {
    throw new HttpsError("invalid-argument", "Invalid listing or quantity.");
  }

  const listingRef = db.collection("marketListings").doc(listingId);
  const buyerRef   = db.collection("characters").doc(buyerUid);

  return await db.runTransaction(async (tx) => {
    const [listingSnap, buyerSnap] = await Promise.all([
      tx.get(listingRef),
      tx.get(buyerRef),
    ]);

    if (!listingSnap.exists) throw new HttpsError("not-found", "Listing no longer exists.");
    if (!buyerSnap.exists)   throw new HttpsError("not-found", "Character not found.");

    const listing = listingSnap.data();
    const buyer   = buyerSnap.data();

    if (listing.sellerUid === buyerUid) throw new HttpsError("failed-precondition", "Cannot buy your own listing.");
    const totalPrice = marketPurchaseTotal(listing, qty,
      (code, message) => new HttpsError(code, message));
    if ((buyer.gold || 0) < totalPrice) throw new HttpsError("failed-precondition", "Not enough gold.");

    const sellerRef = db.collection("characters").doc(listing.sellerUid);

    // Buyer receives the ORIGINAL item objects (iid / grade / enchant preserved)
    const { items, stock } = _takeFromListing(listing, qty);
    const buyerInv = _giveItemsKeepIids(buyer.inventory || [], items);

    tx.update(buyerRef,   { gold: FieldValue.increment(-totalPrice), inventory: buyerInv });
    tx.update(sellerRef,  { gold: FieldValue.increment(totalPrice) });
    const listingUpdate = { qty: FieldValue.increment(-qty) };
    if (stock) listingUpdate.stock = stock;
    tx.update(listingRef, listingUpdate);

    tx.set(db.collection("notifications").doc(), {
      uid:       listing.sellerUid,
      type:      "sale",
      message:   `💰 ${buyer.name} bought ${qty}× ${listing.itemName} for ${totalPrice} coins!`,
      coins:     totalPrice,
      timestamp: FieldValue.serverTimestamp(),
      read:      false,
    });

    return { success: true, totalPrice, itemName: listing.itemName, qty };
  });
});

// ═══════════════════════════════════════════════════════════════
//  NPC SHOP — server-authoritative purchases
//  The price list lives HERE, not in the browser. The client only says which
//  item and how many; the server looks up the price, checks the real gold
//  balance and adds the item in one transaction. (Previously the browser sent
//  the price, so a tampered client could buy anything for 1 gold.)
//  If you change a price, change it here AND in the vendor cards in
//  dashboard.html (the HTML is only for display now).
// ═══════════════════════════════════════════════════════════════
const SHOP_CATALOG = {
  // Blacksmith
  "Rusted Greatsword":   { icon: "⚔️", price: 4550,  type: "weapon" },
  "Iron Dagger":         { icon: "🗡️", price: 4550,  type: "weapon" },
  "Crude Bow":           { icon: "🏹", price: 4550,  type: "weapon" },
  "Leather Vest":        { icon: "🥋", price: 4550,  type: "armor" },
  "Iron Plate":          { icon: "🛡️", price: 4550,  type: "armor" },
  // Alchemist
  "Minor HP Potion":     { icon: "🧪", price: 500,   type: "consumable" },
  "Minor Mana Potion":   { icon: "💧", price: 500,   type: "consumable" },
  "Minor Luck Potion":   { icon: "🍀", price: 500,   type: "consumable" },
  "Minor EXP Potion":    { icon: "✨", price: 500,   type: "consumable" },
  // Cook
  "Grilled Meat Skewer": { icon: "🍖", price: 1560,  type: "consumable" },
  "Herb Fish Soup":      { icon: "🍲", price: 1560,  type: "consumable" },
  "Roasted Carp":        { icon: "🐟", price: 1560,  type: "consumable" },
  "Fried Sardine":       { icon: "🐟", price: 1560,  type: "consumable" },
  // Mystic Vendor
  "Stat Reset Potion":   { icon: "🔄", price: 2000,  type: "consumable" },
  "Class Reset Potion":  { icon: "⚗️", price: 5000,  type: "consumable" },
  "Race Rebirth Potion": { icon: "🌀", price: 10000, type: "consumable" },
  "Divine Shift Potion": { icon: "✨", price: 20000, type: "consumable" },
  "Companion Change Potion": { icon: "🐾", price: 6000,  type: "consumable" },
  "Resurrection Potion":     { icon: "💀", price: 20000, type: "consumable" },
};

exports.buyFromShop = onCall(CALL_OPTS, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Must be logged in.");

  const { itemName, qty } = request.data || {};
  if (typeof itemName !== "string" || !Object.prototype.hasOwnProperty.call(SHOP_CATALOG, itemName)) {
    throw new HttpsError("invalid-argument", "That item is not sold in the shop.");
  }
  const entry   = SHOP_CATALOG[itemName];
  const isEquip = isEquipmentType(entry.type);
  if (!Number.isInteger(qty) || qty < 1 || qty > (isEquip ? 1 : 99)) {
    throw new HttpsError("invalid-argument", "Invalid quantity.");
  }
  const totalPrice = entry.price * qty;

  const charRef = db.collection("characters").doc(uid);
  return await db.runTransaction(async (tx) => {
    const snap = await tx.get(charRef);
    if (!snap.exists) throw new HttpsError("not-found", "Character not found.");
    const char = snap.data();
    const gold = Number(char.gold) || 0;
    if (gold < totalPrice) {
      throw new HttpsError("failed-precondition", `Not enough gold. You have ${gold} coins.`);
    }

    const inv = (char.inventory || []).map(i => ({ ...i }));
    let given;
    if (isEquip) {
      // Gear is always unique: its own iid, never stacked.
      given = { name: itemName, icon: entry.icon, type: entry.type, qty: 1, iid: makeIid() };
      inv.push(given);
    } else {
      const existing = inv.find(i => i.name === itemName);
      if (existing) existing.qty = (existing.qty || 0) + qty;
      else inv.push({ name: itemName, icon: entry.icon, type: entry.type, qty });
      given = { name: itemName, icon: entry.icon, type: entry.type, qty };
    }

    tx.update(charRef, { gold: gold - totalPrice, inventory: inv });
    return { success: true, totalPrice, gold: gold - totalPrice, item: given };
  });
});

// ═══════════════════════════════════════════════════════════════
//  KILL REWARDS — claimKill  (server decides every reward)
//  The browser sends ONLY: grade, zoneName, source ('manual' | 'auto' | 'dot') and its
//  current hp/mana. It never sends gold, XP or items. Gold, EXP, drops, level-ups and
//  companion EXP are computed here from rewardTables.js and written in ONE transaction.
//  Limits a real player never hits: a minimum gap between claims, an hourly cap, a zone
//  the player's level could plausibly be fighting in, and no claims while dead.
//  Rate-limit state lives in killClaims/{uid} (no client rule = admin SDK only).
// ═══════════════════════════════════════════════════════════════
// KILL-REWARDS-BEGIN
const KILL_MIN_GAP_MS  = 800;                // auto-battle's fastest real loop is ~1.0 s per kill
const KILL_WINDOW_MS   = 60 * 60 * 1000;
const KILL_HOURLY_CAP  = 2500;               // real play is bounded by zone pools (10 min respawn)

function mergeKillDrops(inv, items) {
  const out = (inv || []).map(i => ({ ...i }));
  const given = [];
  for (const item of items || []) {
    const isEquip = rewardItemType(item.name) === "equipment";
    const existing = out.find(i => i.name === item.name);
    if (existing && !isEquip) {
      existing.qty = (existing.qty ?? 1) + (item.qty ?? 1);
      given.push({ ...item });
    } else {
      const ni = { ...item };
      if (isEquip) ni.iid = makeIid();     // gear is always unique
      out.push(ni);
      given.push({ ...ni });
    }
  }
  return { inv: out, given };
}

function clampVital(v, max) {
  const n = Number(v);
  if (!Number.isFinite(n)) return undefined;
  return Math.max(0, Math.min(Math.round(n), max));
}

// ONE place that turns "gold + EXP + items" into a character update, used by every
// server-paid reward (kills, raids, and later quests). Level-ups pay +10 max HP,
// +5 max mana and +3 stat points, exactly as the game always did. `px` is the result of
// processExp for this character. Returns { upd, given, hpMax, manaMax } where `upd` is
// ready for tx.update (it includes the new inventory).
function applyPayout(char, { gold, px, items }) {
  const { inv, given } = mergeKillDrops(char.inventory, items);
  const upd = {
    gold: (Number(char.gold) || 0) + (Number(gold) || 0),
    xp: px.newXp, xpMax: px.newXpMax, level: px.newLevel, rank: px.newRank,
    inventory: inv,
  };
  let hpMax   = Number(char.hpMax)   || 100;
  let manaMax = Number(char.manaMax) || 50;
  const bonuses = levelBonuses(char, px.newLevel);
  Object.assign(upd, bonuses);
  hpMax = bonuses.hpMax || hpMax;
  manaMax = bonuses.manaMax || manaMax;
  if (char.rank !== progressionRanks[progressionRanks.length - 1] && px.xpOverflow > 0) {
    upd.pendingRankXp = Math.max(0, Number(char.pendingRankXp) || 0) + px.xpOverflow;
  }
  return { upd, given, hpMax, manaMax };
}

// ── Zone pools (FARMING) ─────────────────────────────────────────
// Each zone holds a limited number of monsters; the kill that empties it starts a 10-minute
// respawn. Counted HERE, on the server's own copy of the character, so it cannot be reset from
// the browser. Sizes are the game's own (copied from dashboard.js).
const ZONE_POOL_SIZE = { E: 80, D: 60, C: 40, B: 25, A: 15, S: 10 };
const ZONE_POOL_SIZE_BY_NAME = {
  "Gremlin Hollows": 60, "Serpent Mire": 80, "Burrowdeep Basin": 100, "Root Grove": 100, "Crimson Fang": 120,
};
const ZONE_RESPAWN_MS = 10 * 60 * 1000;
const zonePoolKey = (zone) => String(zone).replace(/\s+/g, "_");

exports.claimKill = onCall(CALL_OPTS, async (request) => {
  if (!request.auth?.uid) throw new HttpsError('unauthenticated', 'Must be logged in.');
  throw new HttpsError('failed-precondition', 'Direct kill claims are retired. Complete a server-owned battle instead.');
});


// ═══════════════════════════════════════════════════════════════
//  RAID REWARDS — claimRaidReward (server-confirmed run, one claim per run, cooldown)
//  Party and solo victories are copied to raidRuns by raidAction in the same transaction
//  that resolves the final turn. Reward amounts are selected here, never by the browser.
// ═══════════════════════════════════════════════════════════════
// RAID-REWARDS-BEGIN
const RAID_MIN_GAP_MS = 3 * 60 * 1000;

exports.claimRaidReward = onCall(CALL_OPTS, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Must be logged in.");

  const { partyId, runId } = request.data || {};
  if (partyId !== null && partyId !== undefined && (typeof partyId !== "string" || !partyId || partyId.length > 128 || partyId.includes("/"))) {
    throw new HttpsError("invalid-argument", "Invalid party.");
  }
  if (typeof runId !== "string" || !runId || runId.length > 80 || runId.includes("/")) {
    throw new HttpsError("invalid-argument", "Invalid raid run.");
  }

  const charRef  = db.collection("characters").doc(uid);
  const limitRef = db.collection("raidClaims").doc(uid);
  const completedRef = db.collection("raidRuns").doc(runId);

  return await db.runTransaction(async (tx) => {
    const [cSnap, lSnap, completedSnap] = await tx.getAll(charRef, limitRef, completedRef);
    if (!cSnap.exists) throw new HttpsError("not-found", "Character not found.");
    const expectedPartyId = partyId || null;
    if (!completedSnap.exists || completedSnap.data().serverOwned !== true || (completedSnap.data().partyId || null) !== expectedPartyId) {
      throw new HttpsError("failed-precondition", "That raid has no server-confirmed victory.");
    }
    const rewardState = completedSnap.data().state;
    if (!rewardState || rewardState.status !== "victory" || Number(rewardState.boss?.hp) > 0) {
      throw new HttpsError("failed-precondition", "There is no completed raid to claim.");
    }
    if (!rewardState.party?.some(f => f && f.uid === uid)) {
      throw new HttpsError("permission-denied", "You were not a fighter in this raid.");
    }
    const runRef = limitRef.collection("runs").doc(runId);
    const runSnap = await tx.get(runRef);

    const now = Date.now();
    const lim = lSnap.exists ? lSnap.data() : {};
    const denial = raidClaimDenial({
      runClaimed: runSnap.exists,
      lastRunId: lim.lastRunId,
      requestedRunId: runId,
      lastAt: lim.lastAt,
      now,
      minGapMs: RAID_MIN_GAP_MS,
    });
    if (denial === "already-exists") throw new HttpsError(denial, "You already claimed this raid's reward.");
    if (denial) throw new HttpsError(denial, "Raid rewards are limited to one every few minutes.");

    const char    = cSnap.data();
    const gold    = rewardRandInt(200, 500);
    const expGain = rewardRandInt(300, 600);
    const px = rewardProcessExp(char.xp || 0, char.xpMax || 100, char.level || 1,
                                char.rank || "Wanderer", expGain, char.charClass);
    const { upd } = applyPayout(char, { gold, px, items: [] });

    tx.update(charRef, upd);
    tx.set(limitRef, { lastAt: now, lastRunId: runId });
    tx.create(runRef, { partyId:expectedPartyId, runId, claimedAt: now });

    const { inventory, ...local } = upd;
    return { success: true, gold, expGain, px, local };
  });
});
// RAID-REWARDS-END

// ═══════════════════════════════════════════════════════════════
//  QUEST REWARDS — claimDailyQuest / claimQuestSubmissionReward  (server decides every reward)
//  Daily quests: the browser sends only the quest key. The server holds the reward table,
//  checks the saved progress reached the target, and records the claim in questClaims/{uid}
//  (no client rule = admin SDK only) in the SAME transaction that pays. The 200-gold bonus is
//  paid by the claim that completes all seven.
//  Story / faction quests: the browser sends only { kind, questId }. The server finds the
//  caller's submission, requires status 'approved' and not yet rewarded, pays the reward
//  written on the quest document, and flips `rewarded` in the same transaction.
//  Day handling: the browser saves its own local date string (toDateString) in dailyQuests.
//  The server cannot know the player's time zone, so it accepts that date if it is close to
//  now and NEVER lets it move backwards for a player, so a forged date can gain at most a
//  couple of days of claims, not unlimited ones.
// ═══════════════════════════════════════════════════════════════
// QUEST-REWARDS-BEGIN
const DAILY_QUEST_TABLE = {
  hunter:   { target: 20, xp: 10, gold: 50,  items: [{ name: "Iron",            qty: 1 }] },
  gatherer: { target: 20, xp: 10, gold: 50,  items: [{ name: "Minor HP Potion", qty: 1 }] },
  market:   { target: 5,  xp: 10, gold: 60,  items: [{ name: "Herb Fish Soup",  qty: 1 }] },
  potions:  { target: 2,  xp: 10, gold: 50,  items: [{ name: "Iron",            qty: 1 }] },
  food:     { target: 2,  xp: 10, gold: 50,  items: [{ name: "Minor HP Potion", qty: 1 }] },
  explorer: { target: 3,  xp: 20, gold: 80,  items: [{ name: "Iron",            qty: 2 }] },
  slayer:   { target: 5,  xp: 20, gold: 100, items: [{ name: "Dragon Scales",   qty: 2 }] },
};
const DAILY_QUEST_KEYS = Object.keys(DAILY_QUEST_TABLE);
const DAILY_QUEST_BONUS_GOLD = 200;
function _dailyProgressOf(progress, key) {
  const p = progress ? progress[key] : 0;
  if (key === "explorer") {
    return Array.isArray(p) ? new Set(p.filter(x => typeof x === "string" || typeof x === "number")).size : 0;
  }
  const n = Number(p);
  return Number.isFinite(n) ? n : 0;
}

exports.claimDailyQuest = onCall(CALL_OPTS, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Must be logged in.");

  const { questKey } = request.data || {};
  const def = (typeof questKey === "string" && Object.prototype.hasOwnProperty.call(DAILY_QUEST_TABLE, questKey))
    ? DAILY_QUEST_TABLE[questKey] : null;
  if (!def) throw new HttpsError("invalid-argument", "Invalid quest key.");

  const dailyRef = db.collection("dailyQuests").doc(uid);
  const charRef  = db.collection("characters").doc(uid);
  const claimRef = db.collection("questClaims").doc(uid);

  return await db.runTransaction(async (tx) => {
    const [dSnap, cSnap, kSnap] = await tx.getAll(dailyRef, charRef, claimRef);
    if (!cSnap.exists) throw new HttpsError("not-found", "Character not found.");
    if (!dSnap.exists) throw new HttpsError("failed-precondition", "No quest progress saved yet.");
    const char = cSnap.data();
    const dq   = dSnap.data();

    const now     = Date.now();
    const dateStr = dailyDateKey(now);
    if (dq.date !== dateStr) throw new HttpsError("failed-precondition", "Your daily progress is out of date. Reload the game.");
    const dateMs = Date.parse(dateStr + "T00:00:00.000Z");

    const rec = kSnap.exists ? kSnap.data() : {};
    const recMs = Number(rec.dateMs) || 0;
    if (recMs > dateMs) {
      throw new HttpsError("failed-precondition", "That quest day has already passed.");
    }
    let claimed = Array.isArray(rec.claimed) ? rec.claimed.filter(k => DAILY_QUEST_KEYS.includes(k)) : [];
    let bonus   = !!rec.bonus;
    if (dateMs > recMs) { claimed = []; bonus = false; }   // a new day

    if (claimed.includes(questKey)) throw new HttpsError("already-exists", "Reward already claimed.");
    if (_dailyProgressOf(dq.progress, questKey) < def.target) {
      throw new HttpsError("failed-precondition", "That quest is not complete yet.");
    }

    claimed.push(questKey);
    let gold = def.gold;
    let bonusGold = 0;
    if (!bonus && DAILY_QUEST_KEYS.every(k => claimed.includes(k))) {
      bonus = true; bonusGold = DAILY_QUEST_BONUS_GOLD; gold += bonusGold;
    }

    const items = def.items.map(i => ({ name: i.name, qty: i.qty, type: rewardItemType(i.name) }));
    const px = rewardProcessExp(char.xp || 0, char.xpMax || 100, char.level || 1,
                                char.rank || "Wanderer", def.xp, char.charClass);
    const { upd, given } = applyPayout(char, { gold, px, items });

    tx.update(charRef, upd);
    tx.set(claimRef, { date: dateStr, dateMs, claimed, bonus, updatedAt: now });

    const { inventory, ...local } = upd;
    return { success: true, gold: def.gold, bonusGold, expGain: def.xp, px, given, claimed, bonus, local };
  });
});

const QUEST_SUBMISSION_KINDS = {
  story:   { subs: "questSubmissions",        quests: "storyQuests" },
  faction: { subs: "factionQuestSubmissions", quests: "factionMissions" },
};

// Reward as written on a quest document: { gold, exp|xp, items:[{name,qty,icon?}] }.
// Clamped so a typo on a quest document can never pay out something absurd.
function _cleanQuestReward(r) {
  const num = (v, max) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? Math.max(0, Math.min(n, max)) : 0; };
  const out = { gold: num(r?.gold, 10000000), exp: num(r?.exp ?? r?.xp, 10000000), items: [] };
  for (const it of (Array.isArray(r?.items) ? r.items : []).slice(0, 10)) {
    if (!it || typeof it.name !== "string" || !it.name.trim() || it.name.length > 80) continue;
    const qty  = Math.max(1, num(it.qty ?? 1, 1000));
    const type = rewardItemType(it.name);
    const base = { name: it.name.trim(), type };
    if (typeof it.icon === "string" && it.icon.length <= 8) base.icon = it.icon;
    if (type === "equipment") {                      // gear is always one unique item per copy
      for (let i = 0; i < Math.min(qty, 10); i++) out.items.push({ ...base, qty: 1 });
    } else {
      out.items.push({ ...base, qty });
    }
  }
  return out;
}

exports.claimQuestSubmissionReward = onCall(CALL_OPTS, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Must be logged in.");

  const { kind, questId } = request.data || {};
  const cfg = (typeof kind === "string" && Object.prototype.hasOwnProperty.call(QUEST_SUBMISSION_KINDS, kind))
    ? QUEST_SUBMISSION_KINDS[kind] : null;
  if (!cfg) throw new HttpsError("invalid-argument", "Invalid quest type.");
  if (typeof questId !== "string" || !questId || questId.length > 128 || questId.includes("/")) {
    throw new HttpsError("invalid-argument", "Invalid quest.");
  }

  const subQuery = db.collection(cfg.subs).where("uid", "==", uid).where("questId", "==", questId);
  const questRef = db.collection(cfg.quests).doc(questId);
  const charRef  = db.collection("characters").doc(uid);

  return await db.runTransaction(async (tx) => {
    const subSnap = await tx.get(subQuery);
    const [qSnap, cSnap] = await tx.getAll(questRef, charRef);
    if (!cSnap.exists) throw new HttpsError("not-found", "Character not found.");

    const approved = subSnap.docs.filter(d => d.data().status === "approved");
    const waiting  = approved.find(d => d.data().rewarded !== true);
    if (!waiting) {
      if (approved.length) throw new HttpsError("already-exists", "That quest's reward was already claimed.");
      throw new HttpsError("failed-precondition", "That quest has not been approved.");
    }
    const receiptRef = db.collection("questRewardClaims").doc(waiting.id);
    const receiptSnap = await tx.get(receiptRef);
    if (receiptSnap.exists) throw new HttpsError("already-exists", "That quest submission has already been paid.");
    if (!qSnap.exists) throw new HttpsError("not-found", "Quest not found.");

    const quest = qSnap.data();
    const oneTimeBlock = oneTimeQuestClaimBlock(
      quest,
      uid,
      subSnap.docs.map((docSnap) => ({ id: docSnap.id, ...docSnap.data() })),
    );
    if (oneTimeBlock) throw new HttpsError("already-exists", oneTimeBlock);
    const char  = cSnap.data();
    const rw    = _cleanQuestReward(quest.reward);
    const px = rewardProcessExp(char.xp || 0, char.xpMax || 100, char.level || 1,
                                char.rank || "Wanderer", rw.exp, char.charClass);
    const { upd, given } = applyPayout(char, { gold: rw.gold, px, items: rw.items });

    tx.update(charRef, upd);
    tx.update(waiting.ref, { rewarded: true, rewardedAt: Date.now() });
    tx.create(receiptRef, { uid, kind, questId, submissionId: waiting.id, paidAt: Date.now() });
    // Completion log shown to the deity (and used by one-time quests)
    const doneBy = Array.isArray(quest.completedBy) ? quest.completedBy : [];
    if (!doneBy.some(c => c && c.uid === uid)) {
      tx.update(questRef, {
        completedBy: FieldValue.arrayUnion({ uid, playerName: char.name || "?", completedAt: new Date() }),
      });
    }

    const { inventory, ...local } = upd;
    return { success: true, gold: rw.gold, expGain: rw.exp, px, given, local, title: quest.title || "" };
  });
});
// QUEST-REWARDS-END


// ═══════════════════════════════════════════════════════════════
//  PLAYER TRADES — server-authoritative escrow
//  Every trade change (create, accept, edit offer, lock/confirm, unlock, cancel,
//  settle) goes through this ONE callable. Firestore rules deny direct client
//  writes to /trades, so a tampered browser cannot forge escrow, confirmations
//  or completion. Identity comes from the auth token, never the request body.
// ═══════════════════════════════════════════════════════════════
const tradeHandlers = createTradeHandlers({ db, FieldValue, HttpsError });

exports.tradeAction = onCall(CALL_OPTS, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Must be logged in.");
  return tradeHandlers.handle(uid, request.data || {});
});

// gameAction — fees, names, party membership, death, travel and pub actions.
// Identity = request.auth.uid. See functions/gameActions.js.
const gameHandlers = createGameHandlers({ db, FieldValue, HttpsError, getItemType: rewardItemType });
exports.gameAction = onCall(CALL_OPTS, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Must be logged in.");
  return gameHandlers.handle(uid, request.data || {});
});

// itemAction — gather, sell, use items, equip, shrine, companion, identity, stats, factions...
// See functions/itemActions.js. (Must stay at the TOP LEVEL, not inside gameAction.)
const itemHandlers = createItemHandlers({ db, FieldValue, HttpsError, getItemType: rewardItemType });
exports.itemAction = onCall(CALL_OPTS, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Must be logged in.");
  return itemHandlers.handle(uid, request.data || {});
});

// ═══════════════════════════════════════════════════════════════
//  AUTO-ARCHIVE WORLD EVENTS (onCreate trigger)
// ═══════════════════════════════════════════════════════════════
// ═══════════════════════════════════════════════════════════════
//  PUB GAMES — Server-side gold settlement
// ═══════════════════════════════════════════════════════════════

const PUB_REGION = "europe-west1";

// ── settlePubGame ─────────────────────────────────────────────
//  Firestore trigger: fires when a pubGames doc transitions to
//  status === 'complete'. Awards the full pot to the winner.
//  Runs as admin — bypasses all security rules.
exports.settlePubGame = onDocumentUpdated(
  { document: "pubGames/{gameId}", region: PUB_REGION },
  async (event) => {
    const before = event.data.before.data();
    const after  = event.data.after.data();

    // Only act on the transition to 'complete', and only once
    if (before.status === "complete" || after.status !== "complete") return;

    // Devil's Hand settles gold round-by-round on the client; skip trigger
    if (after.gameType === "devils-hand") return;

    // `prize` is written only by rollPubGame (admin) from the pubEscrow ledger; the
    // `pot` field on the document can be edited by players, so it is NOT used here.
    const { winnerUid, prize, goldSettled } = after;
    const pot = Math.floor(Number(prize) || 0);
    if (!winnerUid || !(pot > 0) || goldSettled) return;

    await db.runTransaction(async (tx) => {
      const gameRef  = event.data.after.ref;
      const gameSnap = await tx.get(gameRef);
      // Guard against double-settlement
      if (gameSnap.data()?.goldSettled) return;

      const winnerRef = db.collection("characters").doc(winnerUid);
      tx.update(winnerRef, { gold: FieldValue.increment(pot) });
      tx.update(gameRef,   { goldSettled: true });
    });

    console.log("[PubGames] Settled " + event.params.gameId + ": awarded " + pot + " gold to " + winnerUid);
  }
);

// ── createPubGame ─────────────────────────────────────────────
//  Callable: host creates a table and their bet is deducted
//  atomically — no client-side gold write needed.
// ── cancelStalePubGames ──────────────────────────────────────
//  Runs every minute. Cancels any pub game table that has been
//  open/lobby for 3+ minutes with only the host seated (no one joined).
//  Regular games refund the host's original bet. DH lobby tables are
//  simply deleted (gold is deducted per-round at deal, not on create).
exports.cancelStalePubGames = onSchedule({
  schedule: "every 1 minutes",
  timeZone: "Europe/London",
  region:   "europe-west1",
}, async () => {
  const cutoff = new Date(Date.now() - 3 * 60 * 1000); // 3 minutes ago

  const snap = await db.collection("pubGames")
    .where("status", "in", ["open", "lobby"])
    .where("createdAt", "<", cutoff)
    .get();

  if (snap.empty) return;

  // FIXED: previously used a batch delete + separate refund loop.
  // Race: the client-side cancel (pub.js) also runs a transaction that sets
  // status='cancelled' and then refunds. If both fire simultaneously, the
  // scheduled function's refund loop would still execute after the client
  // already refunded, resulting in a double gold award.
  // Fix: process each game in its own transaction that atomically checks the
  // current status before deleting and refunding — if the client already
  // claimed it (status='cancelled' or doc deleted), we skip the refund.
  let cancelled = 0;
  for (const docSnap of snap.docs) {
    const game = docSnap.data();
    // Only cancel solo tables (no one joined yet)
    if (!game.players || game.players.length !== 1) continue;

    const isRegularGame = game.gameType !== "devils-hand" && game.hostUid && game.tableStake > 0;

    try {
      await db.runTransaction(async (tx) => {
        const freshSnap = await tx.get(docSnap.ref);
        if (!freshSnap.exists) return; // already deleted by client cancel
        const freshGame = freshSnap.data();
        // The host must still be alone in the current transaction snapshot. A
        // join that lands after the scheduled query must keep every stake safe.
        if (!isSoloHostTable(freshGame)) return;
        const freshHostUid = freshGame.hostUid;
        const freshIsRegularGame = freshGame.gameType !== "devils-hand" && freshHostUid && freshGame.tableStake > 0;

        // Refund the stake recorded in the pubEscrow ledger, NOT game.tableStake
        // (players can edit that field on the table document).
        const escRef  = db.collection("pubEscrow").doc(docSnap.id);
        const escSnap = await tx.get(escRef);
        const stake   = escSnap.exists
          ? Math.floor(Number(escSnap.data().stakes?.[freshHostUid]) || 0)
          : 0;

        tx.delete(docSnap.ref);
        if (escSnap.exists) tx.delete(escRef);

        if (freshIsRegularGame && stake > 0) {
          const charRef = db.collection("characters").doc(freshHostUid);
          tx.update(charRef, { gold: FieldValue.increment(stake) });
        }
      });
      cancelled++;
      if (isRegularGame) {
        console.log(`[cancelStalePubGames] Refunded ${game.tableStake} gold to ${game.hostUid}`);
      }
    } catch (e) {
      console.warn(`[cancelStalePubGames] Failed to cancel game ${docSnap.id}:`, e.message);
    }
  }

  console.log(`[cancelStalePubGames] Cancelled ${cancelled} stale table(s).`);
});

exports.createPubGame = onCall(CALL_OPTS, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Must be logged in.");

  const { gameType, pick: playerPick, bet, pubLocation, playerName } = request.data;
  if (!isSupportedPubGame(gameType) || !isSafeGoldStake(bet, 10) || !pubLocation
      || (gameType === "tavern-dice" && !isValidD20Pick(playerPick)))
    throw new HttpsError("invalid-argument", "Missing required fields.");

  const charRef = db.collection("characters").doc(uid);

  return await db.runTransaction(async (tx) => {
    const charSnap = await tx.get(charRef);
    if (!charSnap.exists) throw new HttpsError("not-found", "Character not found.");
    const char = charSnap.data();
    if ((char.gold || 0) < bet)
      throw new HttpsError("failed-precondition", "Not enough gold. You have " + (char.gold || 0) + ".");

    // Block if a table is already open at this pub for this game type
    const openSnap = await readOpenPubTable(tx, db.collection("pubGames"), gameType, pubLocation);
    if (!openSnap.empty)
      throw new HttpsError("already-exists", "A table is already open — join it instead!");

    const gameRef    = db.collection("pubGames").doc();
    const playerEntry = gameType === "tavern-dice"
      ? { uid, name: playerName || char.name, avatarUrl: char.avatarUrl || "", pick: playerPick, bet }
      : { uid, name: playerName || char.name, avatarUrl: char.avatarUrl || "", bet, roll: null };

    tx.set(gameRef, {
      gameType,
      status:      "open",
      hostUid:     uid,
      pubLocation,
      tableStake:  bet,
      players:     [playerEntry],
      pot:         bet,
      rollResult:  null,
      winnerUid:   null,
      winnerName:  null,
      prize:       0,
      goldSettled: false,
      createdAt:   FieldValue.serverTimestamp(),
      completedAt: null,
    });
    tx.update(charRef, { gold: FieldValue.increment(-bet) });
    // Server-only money ledger for this table (refunds / pot are read from here)
    tx.set(db.collection("pubEscrow").doc(gameRef.id), {
      kind: "regular", tableStake: bet, stakes: { [uid]: bet }, createdAt: FieldValue.serverTimestamp(),
    });

    return { success: true, gameId: gameRef.id, tableStake: bet };
  });
});

// ── joinPubGame ───────────────────────────────────────────────
//  Callable: player joins an existing open table. Enforces the
//  table stake, deducts their gold, and adds them atomically.
exports.joinPubGame = onCall(CALL_OPTS, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Must be logged in.");

  const { gameId, pick: playerPick, playerName } = request.data;
  if (!gameId) throw new HttpsError("invalid-argument", "Missing gameId.");

  const gameRef = db.collection("pubGames").doc(gameId);
  const charRef = db.collection("characters").doc(uid);
  const escRef  = db.collection("pubEscrow").doc(gameId);

  return await db.runTransaction(async (tx) => {
    const [gameSnap, charSnap, escSnap] = await Promise.all([tx.get(gameRef), tx.get(charRef), tx.get(escRef)]);

    if (!gameSnap.exists) throw new HttpsError("not-found", "Game not found.");
    if (!charSnap.exists) throw new HttpsError("not-found", "Character not found.");
    if (!escSnap.exists) throw new HttpsError("failed-precondition", "This table predates an update — please open a new one.");

    const game = gameSnap.data();
    const char = charSnap.data();

    if (game.status !== "open")
      throw new HttpsError("failed-precondition", "Table is no longer open.");

    if (!isSupportedPubGame(game.gameType))
      throw new HttpsError("failed-precondition", "This table uses an unsupported game type.");
    if (game.gameType === "tavern-dice" && !isValidD20Pick(playerPick))
      throw new HttpsError("invalid-argument", "Choose a number from 1 to 20.");

    // The stake is the one recorded by the server when the table was created
    // (game.tableStake on the document can be edited by the host).
    const bet = escSnap.data().tableStake || 100;
    if (!isSafeGoldStake(bet, 10)) throw new HttpsError("failed-precondition", "This table has an invalid stake and cannot accept players.");

    if ((char.gold || 0) < bet)
      throw new HttpsError("failed-precondition", "Not enough gold for this table's stake (" + bet + ").");
    if (game.players.some(p => p.uid === uid))
      throw new HttpsError("already-exists", "Already seated at this table.");
    if (game.gameType === "tavern-dice" && game.players.some(p => p.pick === playerPick))
      throw new HttpsError("failed-precondition", "That number is already taken.");
    const maxPlayers = game.gameType === "tavern-dice" ? 8 : 10;
    if (game.players.length >= maxPlayers)
      throw new HttpsError("failed-precondition", "Table is full.");

    const playerEntry = game.gameType === "tavern-dice"
      ? { uid, name: playerName || char.name, avatarUrl: char.avatarUrl || "", pick: playerPick, bet }
      : { uid, name: playerName || char.name, avatarUrl: char.avatarUrl || "", bet, roll: null };

    tx.update(gameRef, {
      players: FieldValue.arrayUnion(playerEntry),
      pot:     FieldValue.increment(bet),
    });
    tx.update(charRef, { gold: FieldValue.increment(-bet) });
    tx.set(escRef, { ...escSnap.data(), stakes: { ...(escSnap.data().stakes || {}), [uid]: bet } });

    return { success: true, gameId, bet, tableStake: bet };
  });
});

// ── rollPubGame ───────────────────────────────────────────────
//  Callable: host triggers the dice roll for tavern-dice or
//  highest-roll. Computes result server-side and writes ALL
//  outcome fields (winnerUid, winnerName, prize, goldSettled)
//  as admin — bypassing the client-write restriction on those
//  fields in Firestore rules.  Gold is then awarded by the
//  settlePubGame onDocumentUpdated trigger.
exports.rollPubGame = onCall(CALL_OPTS, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Must be logged in.");

  const { gameId } = request.data;
  if (!gameId) throw new HttpsError("invalid-argument", "Missing gameId.");

  const gameRef = db.collection("pubGames").doc(gameId);

  return await db.runTransaction(async (tx) => {
    const [gameSnap, escSnap] = await Promise.all([tx.get(gameRef), tx.get(db.collection("pubEscrow").doc(gameId))]);
    if (!gameSnap.exists) throw new HttpsError("not-found", "Game not found.");
    if (!escSnap.exists) throw new HttpsError("failed-precondition", "This table predates an update — please open a new one.");

    const game = gameSnap.data();
    // Only players who really staked (pubEscrow) can win, and the prize is the real
    // total of their stakes — not the editable `pot` / `players` fields on the document.
    const stakes = escSnap.data().stakes || {};
    game.players = (game.players || []).filter(p => Number(stakes[p.uid]) > 0);
    game.pot = Object.values(stakes).reduce((a, b) => a + (Number(b) || 0), 0);

    if (game.hostUid !== uid)
      throw new HttpsError("permission-denied", "Only the host can roll.");
    if (game.status !== "open")
      throw new HttpsError("failed-precondition", "Game is not in an open state.");
    if (!game.players || game.players.length < 2)
      throw new HttpsError("failed-precondition", "Need at least 2 players to roll.");

    // ── Transition to rolling ─────────────────────────────────
    // We skip the intermediate 'rolling' status here and go
    // straight to computing + writing 'complete' atomically.
    // The client already shows a rolling animation from the
    // status update written below.

    let rollResult, winner, players;

    if (game.gameType === "tavern-dice") {
      rollResult = Math.floor(Math.random() * 20) + 1;
      players    = game.players;
      // Exact match first, then closest
      winner = players.find(p => p.pick === rollResult);
      if (!winner) {
        let minDiff = Infinity;
        players.forEach(p => {
          const diff = Math.abs(p.pick - rollResult);
          if (diff < minDiff) { minDiff = diff; winner = p; }
        });
      }
    } else if (game.gameType === "highest-roll") {
      players    = game.players.map(p => ({ ...p, roll: Math.floor(Math.random() * 20) + 1 }));
      rollResult = Math.max(...players.map(p => p.roll));
      winner     = players.find(p => p.roll === rollResult);
    } else {
      throw new HttpsError("invalid-argument", "Unknown game type: " + game.gameType);
    }

    const prize = game.pot;

    const update = {
      status:      "complete",
      rollResult,
      winnerUid:   winner.uid,
      winnerName:  winner.name,
      winnerAvatarUrl: winner.avatarUrl || "",
      prize,
      goldSettled: false,   // settlePubGame trigger will flip this and award gold
      completedAt: FieldValue.serverTimestamp(),
    };
    if (game.gameType === "highest-roll") {
      update.players = players;  // include individual roll results
    }

    tx.update(gameRef, update);
    return { success: true, rollResult, winnerUid: winner.uid, winnerName: winner.name, prize };
  });
});

// ── createDevilsHandGame ──────────────────────────────────────
//  Callable: host opens a Devil's Hand lobby. Validates gold
//  (must cover 5 rounds), creates the pubGames doc as admin,
//  and deducts nothing yet — gold is deducted per round at deal.
exports.createDevilsHandGame = onCall(CALL_OPTS, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Must be logged in.");

  const { baseStake, pubLocation, playerName } = request.data;
  if (!isSafeGoldStake(baseStake, 20) || !pubLocation)
    throw new HttpsError("invalid-argument", "Missing required fields.");

  const charRef = db.collection("characters").doc(uid);

  return await db.runTransaction(async (tx) => {
    const charSnap = await tx.get(charRef);
    if (!charSnap.exists) throw new HttpsError("not-found", "Character not found.");
    const char = charSnap.data();

    const minGold = baseStake * 5;
    if ((char.gold || 0) < minGold)
      throw new HttpsError(
        "failed-precondition",
        `Need at least ${minGold} 💰 to cover 5 rounds. You have ${char.gold || 0}.`
      );

    // Block if a lobby is already open at this pub
    const openSnap = await readOpenPubTable(tx, db.collection("pubGames"), "devils-hand", pubLocation, "lobby");
    if (!openSnap.empty)
      throw new HttpsError("already-exists", "A Devil's Hand table is already open — join it instead!");

    const gameRef = db.collection("pubGames").doc();
    tx.set(gameRef, {
      gameType:      "devils-hand",
      status:        "lobby",
      pubLocation,
      hostUid:       uid,
      baseStake,
      round:         0,
      tableCards:    [],
      hands:         {},
      players:       [{ uid, name: playerName || char.name, avatarUrl: char.avatarUrl || "", status: "waiting", totalBet: 0, roundsWon: 0 }],
      turnOrder:     [],
      currentTurn:   0,
      roundPot:      0,
      totalPot:      0,
      notifications: ["Table opened. Waiting for players..."],
      roundWinner:   null,
      winnerUid:     null,
      winnerName:    null,
      prize:         0,
      goldSettled:   true,   // DH money is tracked in pubEscrow; block the trigger
      createdAt:     FieldValue.serverTimestamp(),
    });
    // Server-only money ledger: stake size, seated players, what each paid in, what was paid out.
    tx.set(db.collection("pubEscrow").doc(gameRef.id), {
      kind: "dh", baseStake, players: [uid], contributions: {}, bets: {}, paidOut: {},
      lastActivity: Date.now(), createdAt: FieldValue.serverTimestamp(),
    });

    return { success: true, gameId: gameRef.id };
  });
});

// ── joinDevilsHandGame ────────────────────────────────────────
//  Callable: player joins an existing Devil's Hand lobby. Validates
//  gold (must cover 5 rounds) and adds them atomically.
exports.joinDevilsHandGame = onCall(CALL_OPTS, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Must be logged in.");

  const { pubLocation, playerName } = request.data;
  if (!pubLocation) throw new HttpsError("invalid-argument", "Missing pubLocation.");

  const charRef = db.collection("characters").doc(uid);

  return await db.runTransaction(async (tx) => {
    const charSnap = await tx.get(charRef);
    if (!charSnap.exists) throw new HttpsError("not-found", "Character not found.");
    const char = charSnap.data();

    // Find the open lobby
    const lobbySnap = await readOpenPubTable(tx, db.collection("pubGames"), "devils-hand", pubLocation, "lobby");
    if (lobbySnap.empty)
      throw new HttpsError("not-found", "No open Devil's Hand table found.");

    const gameRef  = lobbySnap.docs[0].ref;
    const escRef   = db.collection("pubEscrow").doc(lobbySnap.docs[0].id);
    const [gameSnap, escSnap] = await Promise.all([tx.get(gameRef), tx.get(escRef)]);
    if (!gameSnap.exists || gameSnap.data().gameType !== "devils-hand"
        || gameSnap.data().status !== "lobby" || gameSnap.data().pubLocation !== pubLocation) {
      throw new HttpsError("failed-precondition", "That Devil's Hand lobby is no longer open.");
    }
    const game = gameSnap.data();
    if (!escSnap.exists) throw new HttpsError("failed-precondition", "This table predates an update — please open a new one.");
    const baseStake = escSnap.data().baseStake || 100;   // the server-recorded stake
    if (!isSafeGoldStake(baseStake, 20)) throw new HttpsError("failed-precondition", "This table has an invalid stake and cannot accept players.");
    const minGold   = baseStake * 5;

    if ((char.gold || 0) < minGold)
      throw new HttpsError(
        "failed-precondition",
        `Need at least ${minGold} 💰 to cover 5 rounds. You have ${char.gold || 0}.`
      );
    if (game.players.some(p => p.uid === uid))
      throw new HttpsError("already-exists", "Already seated at this table.");
    if (game.players.length >= 4)
      throw new HttpsError("failed-precondition", "Table is full. (4 players max)");

    const newPlayer = { uid, name: playerName || char.name, avatarUrl: char.avatarUrl || "", status: "waiting", totalBet: 0, roundsWon: 0 };

    tx.update(gameRef, {
      players:       FieldValue.arrayUnion(newPlayer),
      notifications: FieldValue.arrayUnion(`${playerName || char.name} joined the table!`),
    });
    tx.set(escRef, { ...escSnap.data(), players: [...(escSnap.data().players || []), uid], lastActivity: Date.now() });

    return { success: true, gameId: lobbySnap.docs[0].id, baseStake };
  });
});

// ═══════════════════════════════════════════════════════════════
//  SCHEDULED: Expire overdue quests (story + faction) every 5 min
// ═══════════════════════════════════════════════════════════════

exports.expireQuests = onSchedule({
  schedule:  "every 5 minutes",
  timeZone:  "Europe/London",
  region:    "europe-west1",
}, async () => {
  const now   = new Date();
  const batch = db.batch();
  let   count = 0;

  // Story quests
  const sqSnap = await db.collection("storyQuests")
    .where("status",    "==", "active")
    .where("expiresAt", "<=", now)
    .get();
  sqSnap.forEach(d => { batch.update(d.ref, { status: "expired" }); count++; });

  // Faction missions
  const fqSnap = await db.collection("factionMissions")
    .where("status",    "==", "active")
    .where("expiresAt", "<=", now)
    .get();
  fqSnap.forEach(d => { batch.update(d.ref, { status: "expired" }); count++; });

  if (count > 0) await batch.commit();
  console.log(`[expireQuests] Expired ${count} quest(s).`);
});

exports.autoArchiveWorldEvents = require('./autoArchiveWorldEvents').autoArchiveWorldEvents;
