"use strict";
const { calcXpMax, ascensionProgress } = require("./progression");
const { effectiveMaxHp, effectiveMaxMana, healingReceivedMult, EQUIP_WEAPON_STATS, EQUIP_ARMOR_STATS } = require("./combatStats");
const { createDailyQuestProgress } = require("./dailyQuestProgress");
// ═══════════════════════════════════════════════════════════════
//  functions/itemActions.js — server-side inventory writers
//
//  One callable (exports.itemAction in index.js) with a named action per job, built the
//  same way as trades.js / gameActions.js. Identity = request.auth.uid.
//
//  The browser only ASKS ("gather", "sell one Iron"). The server rolls the drop, works out
//  XP, checks the player really has the item, prices the sale from its own table, and writes
//  the character doc in ONE transaction. Nothing the browser sends can pick its own reward.
//
//  Actions in this file:
//    gather        — roll a resource, profession XP, companion XP (Forager/Hunter/Angler only), weekly-quota reset, and the
//                    30% bonus-find event, all in one write. Enforces a minimum gap between gathers.
//    sellMaterial  — sell material(s) to the shop at the server's price tiers.
//    useItem       — potions (HP / Mana / EXP / Luck / Resurrection), food buffs, and the four
//                    reset potions (Class / Stat / Race Rebirth / Divine Shift). The item is
//                    removed and the effect applied in ONE transaction; effect sizes, cooldowns
//                    and max HP / mana come from the server.
//    equip         — put a weapon / armor from your inventory in its slot (ownership, slot and
//                    item type are checked; the unique id of the exact copy is recorded).
//    unequip       — empty a slot.
//    shrineExplore — the 10% (+Mah'run blessing) chance to find a worship material at a shrine.
//    shrineSacrifice — offer the three worship materials for +1 Faith (must be at YOUR deity's shrine).
//    chooseIdentity — pick a class / race / deity, ONLY while that slot is empty (after a reset potion).
//    allocateStats — spend stat points; the server checks you never spend more than you have.
//    repairDerived — recompute max HP / mana / XP from level and rank (the old login migration).
//    joinFaction / leaveFaction — the 500 gold join fee, the 2,000 gold leave fee and the 7-day
//                    re-join cooldown, charged and recorded by the server.
//    assignLeaveTask — a faction leader gives one of their members a leave task.
//    stampIids     — give every piece of gear its own unique id, split old stacked gear into single
//                    items, and correct wrong item types (the old browser-side "stamper").
//    chooseCompanion — pick a companion (Follower rank+); switching needs and consumes a
//                    Companion Change Potion and resets the companion to level 1.
//    quotaSubmit   — hand in the weekly profession quota: the server checks you really have
//                    the materials, removes them, lists them on the market at the fixed
//                    prices and marks the quota done (+10% luck) — all in one write.
//    quotaWeekCheck— weekly rollover: -20% profession EXP if last week's quota was missed
//                    (applied once per week, decided from the server doc).
//    chooseProfession — pick a profession (only possible while you have none).
//    ascend        — rank ascension: level 100 + full EXP bar + the deity ingredients
//                    (consumed here), then new rank, +150 max HP, +75 max mana, +25 stat points.
//
//  The tables below are COPIED from dashboard.js (PROF_RESOURCES, FIND_RATES, PROF_EXP_TABLE,
//  the sell tiers, the faith mantles) and must be kept in step with it if you ever rebalance.
// ═══════════════════════════════════════════════════════════════

// ── Quota / ascension tables (copied from dashboard.js) ──────
const PROF_QUOTA_TABLE = [
  {common:40,  uncommon:10, rare:0,  legendary:0,  mythic:0},
  {common:50,  uncommon:12, rare:3,  legendary:0,  mythic:0},
  {common:60,  uncommon:15, rare:5,  legendary:0,  mythic:0},
  {common:70,  uncommon:18, rare:6,  legendary:1,  mythic:0},
  {common:80,  uncommon:20, rare:8,  legendary:2,  mythic:0},
  {common:90,  uncommon:24, rare:10, legendary:3,  mythic:0},
  {common:100, uncommon:28, rare:12, legendary:4,  mythic:0},
  {common:110, uncommon:30, rare:18, legendary:5,  mythic:1},
  {common:120, uncommon:32, rare:20, legendary:8,  mythic:3},
  {common:130, uncommon:35, rare:24, legendary:10, mythic:5},
  {common:140, uncommon:40, rare:28, legendary:12, mythic:6},
];
const RARITIES = ["common", "uncommon", "rare", "legendary", "mythic"];
// Quota auto-listing prices — midpoints of the resource market brackets
const QUOTA_PRICE = { common: 75, uncommon: 275, rare: 1450, legendary: 4500, mythic: 14000 };
const DEITY_INGREDIENTS = {
  "Sah'run":   ["Heart of the Red Phoenix", "Gem of Luminance"],
  "Alistor":   ["The Void-Eye", "Orb of Silence"],
  "Elionidas": ["Crown of Fortune", "Tears of The Endless Goldfish"],
  "Mah'run":   ["Core of a Fallen Star", "Fruit of World Tree"],
  "Freyja":    ["Divine Heart Essence", "Forgotten Desire Seed"],
  "Arion":     ["Scales of Equilibrium", "Adonai Sword"],
  "Veil":      ["Ink of Time", "Eye of All-knowing"],
};
// ── Gathering tables ─────────────────────────────────────────
const PROF_RESOURCES = {
  Miner: {
    common: ["Iron", "Copper", "Tin", "Limestone", "Coal"],
    uncommon: ["Silver", "Bronze", "Obsidian", "Marble", "Quartz"],
    rare: ["Gold", "Mythril", "Palladium"],
    legendary: ["Titanium", "Adamantium"],
    mythic: ["Aetherium"],
  },
  Forager: {
    common: ["Blueberries", "Apples", "Garlic", "Mushroom", "Melons"],
    uncommon: ["Golden Pears", "Moon Grapes", "Sunfruit", "Crystal Berries", "Bitter Root"],
    rare: ["Spirit Plum", "Frost Apples", "Ember Fruit"],
    legendary: ["Celestial Fig", "Dragonfruit"],
    mythic: ["Eden's Tear"],
  },
  Herbalist: {
    common: ["Mint Leaves", "Basil Sprigs", "Wild Herbs", "Soft Bark", "Wood"],
    uncommon: ["Silverleaf", "Goldroot", "Nightshade", "Glowleaf", "Lotus"],
    rare: ["Spirit Herb", "Jade Vine", "Ghost Root"],
    legendary: ["Phoenix Bloom", "Middlemist"],
    mythic: ["Void Orchid"],
  },
  Angler: {
    common: ["Trout", "Carp", "Catfish", "Sardine", "Pufferfish"],
    uncommon: ["Silverfin", "Glowfish", "Spotted Eel", "Coral Snapper", "Red Minnow"],
    rare: ["Shadowfish", "Flamefish", "Ying Koi"],
    legendary: ["Celestial Whale", "Black Unagi"],
    mythic: ["Cosmic Leviathan"],
  },
  Hunter: {
    common: ["Raw Meat", "Tough Hide", "Bone Fragments", "Feathers", "Animal Fat"],
    uncommon: ["Leather", "Fangs", "Fur", "Horns", "Claws"],
    rare: ["Spirit Venison", "Shadow Hide", "Drake Meat"],
    legendary: ["Cyclops Eye", "Dragon Scales"],
    mythic: ["Titan Heart"],
  },
};

const PROF_ZONES = {
  Miner:     ["hobbit_cave", "suldan_mine", "argent_grotto", "shiny_cavern", "hobbit cave", "suldan mine", "argent grotto", "shiny cavern"],
  Angler:    ["silver_lake", "dream_river", "moss_stream", "golden_river", "silver lake", "dream river", "moss stream", "golden river"],
  Forager:   ["wisteria", "arctic_willow", "arctic_willow_west", "asahi", "summer_willow", "wisteria forest", "arctic willow", "asahi valley", "summer willow"],
  Herbalist: ["wisteria", "arctic_willow", "arctic_willow_west", "asahi", "summer_willow", "wisteria forest", "arctic willow", "asahi valley", "summer willow"],
  Hunter:    ["wisteria", "asahi", "summer_willow", "wisteria forest", "asahi valley", "summer willow"],
};

const FIND_RATES = [
  { common: 80, uncommon: 20, rare: 0,  legendary: 0,  mythic: 0   }, // Lv0
  { common: 75, uncommon: 20, rare: 5,  legendary: 0,  mythic: 0   }, // Lv1
  { common: 70, uncommon: 22, rare: 8,  legendary: 0,  mythic: 0   }, // Lv2
  { common: 65, uncommon: 25, rare: 9,  legendary: 1,  mythic: 0   }, // Lv3
  { common: 60, uncommon: 27, rare: 11, legendary: 2,  mythic: 0   }, // Lv4
  { common: 55, uncommon: 30, rare: 12, legendary: 3,  mythic: 0   }, // Lv5
  { common: 50, uncommon: 32, rare: 14, legendary: 4,  mythic: 0   }, // Lv6
  { common: 40, uncommon: 30, rare: 25, legendary: 5,  mythic: 0.1 }, // Lv7
  { common: 37, uncommon: 30, rare: 20, legendary: 12, mythic: 1   }, // Lv8
  { common: 35, uncommon: 25, rare: 23, legendary: 14, mythic: 3   }, // Lv9
  { common: 20, uncommon: 25, rare: 30, legendary: 20, mythic: 5   }, // Lv10
];
const DOUBLE_CHANCE = [0, 0, 5, 10, 30, 50, 100, 100, 100, 100, 100];
const TRIPLE_CHANCE = [0, 0, 0, 0, 0, 0, 3, 5, 10, 30, 30];

const PROF_EXP_TABLE = [3000, 6000, 12000, 24000, 48000, 96000, 192000, 384000, 768000, 1536000];
const COMP_TABLE     = [1000, 1800, 3000, 4200, 5700, 7000, 9600, 12000, 15000, 15000];
// Design doc: "Companions feed on Foraging, Hunting, as well as Fishing resources." Only these
// professions feed a companion; Miner and Herbalist gathering gives pets no EXP.
const PET_FEEDING_PROFESSIONS = ["Forager", "Hunter", "Angler"];
const BASE_XP        = { common: 10, uncommon: 25, rare: 60, legendary: 150, mythic: 500 };

// The 30% "bonus find" that used to be rolled in the browser (_RANDOM_EVENTS.gather).
const GATHER_EVENTS = {
  Miner:     { qty: () => 0, pool: ["Iron", "Copper", "Tin", "Limestone", "Coal", "Silver", "Bronze", "Obsidian", "Marble", "Quartz"], title: "Rich Vein Found!" },
  Angler:    { qty: 2, pool: ["Trout", "Carp", "Catfish", "Sardine", "Pufferfish", "Silverfin", "Glowfish", "Spotted Eel", "Coral Snapper", "Red Minnow", "Shadowfish", "Flamefish", "Ying Koi"], title: "Golden Catch!" },
  Forager:   { qty: 3, pool: ["Blueberries", "Apples", "Garlic", "Mushroom", "Melons", "Golden Pears", "Moon Grapes", "Sunfruit", "Crystal Berries", "Bitter Root", "Spirit Plum"], title: "Bloom Surge!" },
  Herbalist: { qty: 2, pool: ["Mint Leaves", "Basil Sprigs", "Wild Herbs", "Soft Bark", "Wood", "Silverleaf", "Goldroot", "Nightshade", "Glowleaf", "Lotus", "Spirit Herb", "Jade Vine", "Ghost Root"], title: "Herb Patch!" },
  Hunter:    { qty: 2, pool: ["Raw Meat", "Tough Hide", "Bone Fragments", "Feathers", "Animal Fat", "Leather", "Fangs", "Fur", "Horns", "Claws"], title: "Rare Prey!" },
};
const GATHER_EVENT_CHANCE = 0.30;

// Minimum gap between two gathers. The browser animation alone is 2 s and the button stays
// locked 3 s after, so a real player is never closer than ~5 s; 2.5 s leaves room for jitter.
const MIN_GATHER_MS = 2500;

// ── Faith (for the Veil deity's +% EXP blessing) ─────────────
const FAITH_MANTLES = [
  { mult: 1.0, choirs: [5, 10, 15] },
  { mult: 1.5, choirs: [30, 35, 40] },
  { mult: 2.0, choirs: [80, 85, 90] },
  { mult: 3.0, choirs: [180, 185, 190] },
  { mult: 4.0, choirs: [380, 385, 390] },
  { mult: 5.0, choirs: [780, 785, 790] },
  { mult: 6.0, choirs: [1580, 1585, 1590] },
];
function faithEffectiveMult(faithLevel) {
  const f = faithLevel || 0;
  let idx = 0;
  for (let i = FAITH_MANTLES.length - 1; i >= 0; i--) {
    if (f >= FAITH_MANTLES[i].choirs[0]) { idx = i; break; }
  }
  if (f < FAITH_MANTLES[0].choirs[0]) idx = 0;
  const cur = FAITH_MANTLES[idx];
  let choir = 0;
  for (let c = 2; c >= 0; c--) { if (f >= cur.choirs[c]) { choir = c + 1; break; } }
  return cur.mult + choir * 0.1;
}
function faithBlessingPct(faithLevel) {
  const f = faithLevel || 0;
  let idx = 0;
  for (let i = FAITH_MANTLES.length - 1; i >= 0; i--) {
    if (f >= FAITH_MANTLES[i].choirs[0]) { idx = i; break; }
  }
  if (f < FAITH_MANTLES[0].choirs[0]) idx = 0;
  const cur = FAITH_MANTLES[idx];
  let choir = 0;
  for (let c = 2; c >= 0; c--) { if (f >= cur.choirs[c]) { choir = c + 1; break; } }
  return (3 * (cur.mult + choir * 0.1)) / 100;
}

// Trackit companion: +10% resource find, +5% of that per companion level (combat-stats.js).
function trackitFindMult(c) {
  const name = String(typeof c.companion === "string" ? c.companion : (c.companion?.name || c.companionName || "")).toLowerCase();
  if (name !== "trackit") return 1;
  const lvl = Math.min(10, Math.max(1, Number(c.companionLevel ?? 1) || 1));
  return 1 + 0.10 * (1 + 0.05 * (lvl - 1));
}

// ── Shop sell tiers (materials) ──────────────────────────────
const SELL_RATES = { mythic: 10000, legendary: 500, rare: 150, uncommon: 40, common: 10 };
const MYTHIC    = ["Aetherium", "Eden's Tear", "Cosmic Leviathan", "Void Orchid", "Titan Heart"];
const LEGENDARY = ["Titanium", "Adamantium", "Celestial Fig", "Dragonfruit", "Celestial Whale", "Black Unagi", "Phoenix Bloom", "Middlemist", "Cyclops Eye", "Dragon Scales"];
const RARE      = ["Gold", "Mythril", "Palladium", "Spirit Plum", "Frost Apples", "Ember Fruit", "Shadowfish", "Flamefish", "Ying Koi", "Spirit Herb", "Jade Vine", "Ghost Root", "Spirit Venison", "Shadow Hide", "Drake Meat"];
const UNCOMMON  = ["Silver", "Bronze", "Marble", "Obsidian", "Quartz", "Golden Pears", "Moon Grapes", "Sunfruit", "Crystal Berries", "Bitter Root", "Silverfin", "Glowfish", "Spotted Eel", "Coral Snapper", "Red Minnow", "Silverleaf", "Goldroot", "Nightshade", "Glowleaf", "Lotus", "Leather", "Fangs", "Fur", "Horns", "Claws"];

// Curly and straight apostrophes are the same item ("Eden's Tear" is stored with a straight one).
const normName = (s) => String(s || "").replace(/[\u2018\u2019\u02BC`\u00B4]/g, "'").trim();
const _tierSets = {
  mythic: new Set(MYTHIC.map(normName)), legendary: new Set(LEGENDARY.map(normName)),
  rare: new Set(RARE.map(normName)), uncommon: new Set(UNCOMMON.map(normName)),
};
function sellTierOf(name) {
  const n = normName(name);
  if (_tierSets.mythic.has(n)) return "mythic";
  if (_tierSets.legendary.has(n)) return "legendary";
  if (_tierSets.rare.has(n)) return "rare";
  if (_tierSets.uncommon.has(n)) return "uncommon";
  return "common";
}

// ISO week label ("2026-W50"), only used as a fallback when a quota record has no week yet.
function isoWeekLabel(d) {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = (t.getUTCDay() + 6) % 7;
  t.setUTCDate(t.getUTCDate() - day + 3);
  const first = new Date(Date.UTC(t.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((t - first) / 86400000 - 3 + ((first.getUTCDay() + 6) % 7)) / 7);
  return `${t.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}


// ── Item-use tables ──────────────────────────────────────────
const FOOD_STATS = {
  // STR foods
  "Grilled Meat Skewer":    { stat: "str", pct: 0.05, dur: 10 },
  "Spiced Steak":           { stat: "str", pct: 0.10, dur: 15 },
  "Hunter's Feast":         { stat: "str", pct: 0.15, dur: 20 },
  "Dragonfire Roast":       { stat: "str", pct: 0.20, dur: 30 },
  "Eden Banquet":           { stat: "str", pct: 0.25, dur: 40 },
  // INT foods
  "Herb Fish Soup":         { stat: "int", pct: 0.05, dur: 10 },
  "Glow Stew":              { stat: "int", pct: 0.10, dur: 15 },
  "Mystic Broth":           { stat: "int", pct: 0.15, dur: 20 },
  "Celestial Sashimi":      { stat: "int", pct: 0.20, dur: 30 },
  "Cosmic Infusion":        { stat: "int", pct: 0.25, dur: 40 },
  // DEF foods
  "Roasted Carp":           { stat: "def", pct: 0.05, dur: 10 },
  "Ironbody Stew":          { stat: "def", pct: 0.10, dur: 15 },
  "Frosthide Meal":         { stat: "def", pct: 0.15, dur: 20 },
  "Titan Shell Dish":       { stat: "def", pct: 0.20, dur: 30 },
  "Eternal Fortress Feast": { stat: "def", pct: 0.25, dur: 40 },
  // DEX foods
  "Fried Sardine":          { stat: "dex", pct: 0.05, dur: 10 },
  "Crystal Splash Meal":    { stat: "dex", pct: 0.10, dur: 15 },
  "Assassin's Dish":        { stat: "dex", pct: 0.15, dur: 20 },
  "Phantom Platter":        { stat: "dex", pct: 0.20, dur: 30 },
  "Divine Speed Feast":     { stat: "dex", pct: 0.25, dur: 40 },
};
const RANK_ORDER = ["Wanderer", "Follower", "Disciple", "Master", "Exalted", "Crown", "Supreme", "Legend", "Myth", "Eternal"];
const BUFF_DURATION_MS = 3 * 60 * 60 * 1000;   // EXP / Luck potions last 3 hours

// "Once per day" resets at midnight in this timezone (the browser used the player's local
// midnight). The string format matches Date.toDateString(), so existing saved `usedDate`
// values keep working. Change GAME_TZ if most of your players are elsewhere.
const GAME_TZ = "Africa/Lagos";
function gameDayString(ms) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: GAME_TZ, weekday: "short", month: "short", day: "2-digit", year: "numeric" })
    .formatToParts(new Date(ms));
  const g = (t) => parts.find(p => p.type === t)?.value;
  return `${g("weekday")} ${g("month")} ${g("day")} ${g("year")}`;
}

// ── Shrines and companions (copied from dashboard.js) ────────
const SHRINE_DEITIES = {
  "shrine of secrets": "Veil",
  "aurora basin": "Mah'run",
  "forgotten estuary": "Alistor",
  "purgatory of light": "Sah'run",
  "temple of verdict": "Arion",
  "heart garden": "Freyja",
  "valley of overflowing": "Elionidas"
};
const WORSHIP_MATS = {
  "Sah'run": [
    "Volcanic Roots",
    "Devil-Spring Water",
    "Ash of Elder Trees"
  ],
  "Alistor": [
    "Ephemeral Footprints",
    "Oil-stained Feathers",
    "Whispering Purple Sands"
  ],
  "Elionidas": [
    "Golden Wheat Sheaves",
    "Miracle Coins",
    "Ancient Mint Seeds"
  ],
  "Mah'run": [
    "Starlight Dust",
    "Moon Petals",
    "Crystallized Night Dews"
  ],
  "Freyja": [
    "Crimson Toad Moss",
    "Branch of Soul Tree",
    "Bloom Petals"
  ],
  "Arion": [
    "Broken Shackles",
    "Iron Oaths",
    "Verdict Quill"
  ],
  "Veil": [
    "Ancient Scroll Fragments",
    "White Mystic Woods",
    "Truths"
  ]
};
const MIN_SHRINE_MS = 1500;   // the browser's "exploring..." animation alone takes 1.8 s

const COMPANIONS = {
  "Bubbloon": { icon: "https://firebasestorage.googleapis.com/v0/b/inkcraftrp.firebasestorage.app/o/companion-images%2Fbubbloon.jpg?alt=media&token=b9e56702-2037-47b6-8ec8-6dcca63026a1", bonus: "" },
  "Duskit": { icon: "https://firebasestorage.googleapis.com/v0/b/inkcraftrp.firebasestorage.app/o/companion-images%2Fduskit.jpg?alt=media&token=59da7b4e-5969-4292-a002-4569586d4d99", bonus: "" },
  "Emberling": { icon: "https://firebasestorage.googleapis.com/v0/b/inkcraftrp.firebasestorage.app/o/companion-images%2Femberling.jpg?alt=media&token=81df87ae-e95d-44bf-8599-78e16dfd0058", bonus: "" },
  "Glimmer": { icon: "https://firebasestorage.googleapis.com/v0/b/inkcraftrp.firebasestorage.app/o/companion-images%2Fglimmer.jpg?alt=media&token=b7ce2ceb-6520-4e35-847b-eff27e16d0e7", bonus: "" },
  "Nibblit": { icon: "https://firebasestorage.googleapis.com/v0/b/inkcraftrp.firebasestorage.app/o/companion-images%2Fnibblit.jpg?alt=media&token=47cd0def-ef58-4153-9f96-8b17dd1a88e7", bonus: "" },
  "Pebblin": { icon: "https://firebasestorage.googleapis.com/v0/b/inkcraftrp.firebasestorage.app/o/companion-images%2Fpebblin.jpg?alt=media&token=bbe2e024-f50e-4db1-9636-b006278321c0", bonus: "" },
  "Spriglet": { icon: "https://firebasestorage.googleapis.com/v0/b/inkcraftrp.firebasestorage.app/o/companion-images%2Fspriglet.jpg?alt=media&token=96419618-7b63-4e5d-98aa-881738885d67", bonus: "" },
  "Trackit": { icon: "https://firebasestorage.googleapis.com/v0/b/inkcraftrp.firebasestorage.app/o/companion-images%2Ftrackit.jpg?alt=media&token=fa089337-1884-4a16-8f79-234ff211c007", bonus: "" },
  "Whispling": { icon: "https://firebasestorage.googleapis.com/v0/b/inkcraftrp.firebasestorage.app/o/companion-images%2Fwhispling.jpg?alt=media&token=932ab710-7eaa-4c5e-a2f6-e27d6867a618", bonus: "" },
  "Zappit": { icon: "https://firebasestorage.googleapis.com/v0/b/inkcraftrp.firebasestorage.app/o/companion-images%2Fzappit.jpg?alt=media&token=b39c8ca0-e5b7-4e0f-9280-61ecc66668fc", bonus: "" },
};

// ── Identity tables (copied from dashboard.js) ───────────────
const CLASS_ROLES = {
  "Warrior": "Damage Dealer",
  "Guardian": "Tank",
  "Arcanist": "Damage Dealer",
  "Hunter": "Damage Dealer",
  "Assassin": "Damage Dealer",
  "Cleric": "Support/Healer",
  "Summoner": "Summoner"
};
const RACE_ATTRS = {
  "Human": "EXP Bonus",
  "Orc": "Strength Bonus",
  "Undead": "Defense Bonus",
  "Dragonborn": "Magic Resistance",
  "Fairy": "Luck Bonus",
  "Dwarf": "Gear Bonus",
  "Lich": "Battle Revival"
};
const DEITY_TITLES = {
  "Sah'run": "God of Flames",
  "Alistor": "God of Darkness",
  "Elionidas": "God of Abundance",
  "Mah'run": "Goddess of Stars",
  "Freyja": "Goddess of Love",
  "Arion": "God of Justice",
  "Veil": "God of Knowledge"
};
const DEITY_BLESSING_NAMES = {
  "Sah'run": "Flame of Forge",
  "Alistor": "Veil-step",
  "Elionidas": "Fortune's Drift",
  "Mah'run": "Astral Sight",
  "Freyja": "Heart's Favour",
  "Arion": "Balanced Scales",
  "Veil": "Seeker's Mind"
};
// Blessing text shown on the profile; the % grows with Faith (same wording as the client).
function blessingDescFor(deity, faithLevel) {
  const eff = Math.round(3 * faithEffectiveMult(faithLevel));
  const descs = {
    "Sah'run":   `${eff}% chance enemies drop forge materials on defeat`,
    "Alistor":   `${eff}% reduced chance of getting robbed/attacked while exploring`,
    "Elionidas": `${eff}% chance of finding precious loot while exploring`,
    "Mah'run":   `+${eff}% chance of encountering rare events and special locations`,
    "Freyja":    `+${eff}% chance of receiving gifts from NPCs`,
    "Arion":     `Balances good/bad encounters (${eff}% correction strength)`,
    "Veil":      `+${eff}% EXP gained from all activities`,
  };
  return descs[deity] || `+${eff}% blessing effect`;
}
const STAT_KEYS = ["str", "int", "def", "dex"];

// ── Factions (names copied from dashboard.js) ────────────────
const FACTION_NAMES = ["The Veil of Dusk", "The Aethel Archive", "The Iron Covenant", "The Green Pact", "The Gold Syndicate", "The Obsidian Order", "The Crimson Hand"];
const FACTION_JOIN_FEE = 500, FACTION_LEAVE_FEE = 2000;
const FACTION_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;
// The leave dialog promises a 7-day cooldown before joining another faction. Set to false to
// turn that rule off (the browser never enforced it before; only the server does now).
const ENFORCE_FACTION_COOLDOWN = true;

const makeIid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

function createItemHandlers({ db, FieldValue, HttpsError, getItemType, random = Math.random, now = () => Date.now() }) {
  const bumpDailyProgress = createDailyQuestProgress({ db });
  const fail = (code, msg) => { throw new HttpsError(code, msg); };
  const typeOf = (name) => { try { return getItemType ? (getItemType(name) || "material") : "material"; } catch (_) { return "material"; } };
  const pick = (arr) => arr[Math.floor(random() * arr.length)];

  // Add `qty` of a stackable item to an inventory array (mutates the array).
  function addStack(inv, name, qty) {
    const ex = inv.find(i => i.name === name && !i.iid);
    if (ex) ex.qty = (ex.qty || 0) + qty;
    else inv.push({ name, qty, type: typeOf(name) });
  }

  // ═══ gather ═══════════════════════════════════════════════
  async function gather(uid) {
    const ref = db.collection("characters").doc(uid);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) fail("not-found", "Character not found.");
      const c = snap.data();

      if (c.isDead) fail("failed-precondition", "☠️ You are dead. You cannot gather resources.");
      const prof = c.profession;
      const resources = PROF_RESOURCES[prof];
      if (!prof || !resources) fail("failed-precondition", "Choose a profession first.");

      const loc = String(c.kingdom || c.location || "").toLowerCase();
      if (!(PROF_ZONES[prof] || []).some(z => loc.includes(z))) {
        fail("failed-precondition", `Travel to a ${prof} resource zone on the World Map before gathering.`);
      }

      const t = now();
      if (c.lastGatherAt && t - c.lastGatherAt < MIN_GATHER_MS) {
        fail("failed-precondition", "You're still working — give it a moment.");
      }

      // ── roll the find ──
      const lvl = c.professionLvl || 0;
      const rates = FIND_RATES[Math.min(lvl, 10)];
      const buff = c.luckBuff;
      const luckM = (!buff || !buff.expiry || t > buff.expiry) ? 1 : 1 + (buff.pct / 100);
      const race = String(c.race || "").toLowerCase();
      const raceLk = (race.includes("fairy") || race.includes("spirit")) ? 1.10 : 1;
      const totalLuck = luckM * raceLk * trackitFindMult(c);
      const roll = Math.max(0, (random() * 100) / totalLuck);

      let rarity = "common", cum = 0;
      for (const [r, pct] of Object.entries(rates)) {
        cum += pct;
        if (roll < cum) { rarity = r; break; }
      }
      const found = pick(resources[rarity] || resources.common);

      const dbl = DOUBLE_CHANCE[Math.min(lvl, 10)], trp = TRIPLE_CHANCE[Math.min(lvl, 10)];
      let count = 1;
      if (random() * 100 < trp) count = 3;
      else if (random() * 100 < dbl) count = 2;

      // ── XP ──
      const veil = c.deity === "Veil" ? 1 + faithBlessingPct(c.faithLevel) : 1;
      const xpGain = Math.round((BASE_XP[rarity] || 10) * count * veil);
      const compGain = (BASE_XP[rarity] || 10) * count;

      let profXp = (c.professionXp || 0) + xpGain, profLvl = lvl, leveled = false;
      while (profLvl < 10) {
        const needed = PROF_EXP_TABLE[profLvl];
        if (needed == null || profXp < needed) break;
        profXp -= needed; profLvl++; leveled = true;
      }
      if (profLvl >= 10) profXp = 0;

      let compLvl = c.companionLevel || 1, compExp = c.companionExp || 0, compLeveled = false;
      const feedsPet = !!c.companion && PET_FEEDING_PROFESSIONS.includes(prof);
      if (feedsPet) {
        compExp += compGain;
        while (compLvl < 10 && compExp >= (COMP_TABLE[compLvl - 1] || 1000)) {
          compExp -= (COMP_TABLE[compLvl - 1] || 1000); compLvl++; compLeveled = true;
        }
      }

      // ── inventory (find + optional bonus event) ──
      const inv = (c.inventory || []).map(i => ({ ...i }));
      addStack(inv, found, count);

      let bonus = null;
      const ev = GATHER_EVENTS[prof];
      if (ev && random() < GATHER_EVENT_CHANCE) {
        const item = pick(ev.pool);
        const qty = typeof ev.qty === "function" ? Math.floor(random() * 2) + 1 : ev.qty;
        addStack(inv, item, qty);
        bonus = { title: ev.title, name: item, qty };
      }

      // ── write ──
      const upd = { inventory: inv, professionXp: profXp, professionLvl: profLvl, lastGatherAt: t };
      if (feedsPet) { upd.companionExp = compExp; upd.companionLevel = compLvl; }

      // Level-up mid-week with the quota unfinished: start the new level's quota fresh.
      let qpReset = null;
      if (leveled) {
        const qp = c.quotaProgress || {};
        if (!qp.completed) {
          qpReset = {
            week: qp.week || isoWeekLabel(new Date(t)),
            submitted: { common: 0, uncommon: 0, rare: 0, legendary: 0, mythic: 0 },
            completed: false, penalty: false, bonus: false,
          };
          upd.quotaProgress = qpReset;
        }
      }

      await bumpDailyProgress(tx, uid, { gatherer: count }, t);
      tx.update(ref, upd);
      return {
        success: true, found, rarity, count, bonus,
        prof: { xp: profXp, lvl: profLvl, leveled },
        companion: feedsPet ? { exp: compExp, lvl: compLvl, leveled: compLeveled } : null,
        qpReset,
      };
    });
  }

  // ═══ sellMaterial ═════════════════════════════════════════
  async function sellMaterial(uid, data) {
    const name = typeof data.name === "string" ? data.name.trim() : "";
    const qty = data.qty === undefined ? 1 : data.qty;
    if (!name) fail("invalid-argument", "No item specified.");
    if (!Number.isInteger(qty) || qty < 1 || qty > 100000) fail("invalid-argument", "Invalid quantity.");

    const ref = db.collection("characters").doc(uid);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) fail("not-found", "Character not found.");
      const c = snap.data();
      const inv = (c.inventory || []).map(i => ({ ...i }));

      const idx = inv.findIndex(i => i.name === name && !i.iid);
      if (idx === -1) fail("failed-precondition", `You don't have any ${name}.`);
      const it = inv[idx];
      const eqType = it.type === "equipment" || it.type === "weapon" || it.type === "armor" || typeOf(name) === "equipment";
      if (eqType) fail("failed-precondition", "Equipment can't be sold to the shop this way.");
      if ((it.qty || 0) < qty) fail("failed-precondition", `You only have ${it.qty || 0} ${name}.`);

      const tier = sellTierOf(name);
      const gold = SELL_RATES[tier] * qty;
      it.qty -= qty;
      if (it.qty <= 0) inv.splice(idx, 1);

      tx.update(ref, { inventory: inv, gold: FieldValue.increment(gold) });
      return { success: true, name, qty, tier, gold };
    });
  }


  // ═══ useItem ══════════════════════════════════════════════
  async function useItem(uid, data) {
    const name = typeof data.name === "string" ? data.name.trim() : "";
    const kind = data.kind;
    const inBattle = data.inBattle === true;   // in-battle potions: HP/mana live in the fight, not on the doc
    if (!name) fail("invalid-argument", "No item specified.");

    const ref = db.collection("characters").doc(uid);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) fail("not-found", "Character not found.");
      const c = snap.data();
      const inv = (c.inventory || []).map(i => ({ ...i }));
      const idx = inv.findIndex(i => i.name === name && !i.iid);
      if (idx === -1) fail("failed-precondition", `You don't have any ${name}.`);
      const t = now();

      const upd = {};
      const out = { success: true, name };

      if (name.includes("HP Potion") || name.includes("Health Potion")) {
        const pct = name.includes("Minor") ? 0.20 : name.includes("Greater") ? 0.70 : 0.40;
        const maxHp = effectiveMaxHp(c);
        const heal = Math.round(maxHp * pct * healingReceivedMult(c));
        Object.assign(out, { effect: "hp", pct, heal, maxHp });
        if (!inBattle) {
          const cur = c.hp || 0;
          const applied = Math.min(heal, maxHp - cur);
          upd.hp = Math.min(maxHp, cur + applied);
          out.applied = applied;
        }
      } else if (name.includes("Mana Potion")) {
        const pct = name.includes("Minor") ? 0.20 : name.includes("Greater") ? 0.70 : 0.40;
        const maxMana = effectiveMaxMana(c);
        const restore = Math.round(maxMana * pct);
        Object.assign(out, { effect: "mana", pct, restore, maxMana });
        if (!inBattle) {
          const cur = c.mana || 0;
          const applied = Math.min(restore, maxMana - cur);
          upd.mana = Math.min(maxMana, cur + applied);
          out.applied = applied;
        }
      } else if (name.includes("EXP Potion") || name.includes("Insight") || name.includes("Luck Potion")) {
        const isExp = name.includes("EXP Potion") || name.includes("Insight");
        const pct = isExp
          ? (name.includes("Minor") ? 5 : name.includes("Greater") ? 20 : 15)
          : (name.includes("Minor") ? 5 : name.includes("Greater") ? 30 : 15);
        const label = isExp ? "EXP" : "Luck";
        const existing = isExp ? c.expBuff : c.luckBuff;
        if (existing?.expiry > t) {
          fail("failed-precondition", `${label} buff already active — ${Math.ceil((existing.expiry - t) / 60000)}m remaining.`);
        }
        const today = gameDayString(t);
        if (existing?.usedDate === today) {
          fail("failed-precondition", `${isExp ? "EXP Potion" : "Luck Potion"} already used today. Resets at midnight.`);
        }
        upd[isExp ? "expBuff" : "luckBuff"] = { pct, expiry: t + BUFF_DURATION_MS, usedDate: today };
        Object.assign(out, { effect: isExp ? "expBuff" : "luckBuff", pct });
      } else if (kind === "food" || FOOD_STATS[name]) {
        const def = FOOD_STATS[name];
        if (!def && typeOf(name) !== "food") fail("failed-precondition", "That isn't something you can eat.");
        out.effect = "food";
        if (def) {
          const activeFoods = { ...(c.activeFoods || {}) };
          activeFoods[def.stat] = { itemName: name, pct: def.pct, expiry: t + def.dur * 60 * 1000 };   // same-stat buff is overwritten
          upd.activeFoods = activeFoods;
          Object.assign(out, { stat: def.stat, pct: def.pct, dur: def.dur });
        }
      } else if (name === "Resurrection Potion") {
        if (!c.isDead) fail("failed-precondition", "You are not dead. Save this for when you need it.");
        Object.assign(upd, { isDead: false, hp: effectiveMaxHp(c), mana: effectiveMaxMana(c), resurrectAt: null });
        out.effect = "resurrect";
      } else if (name === "Class Reset Potion") {
        Object.assign(upd, { charClass: null, classRole: null, skills: [], stances: [] });
        out.effect = "classReset";
      } else if (name === "Stat Reset Potion") {
        // 20 welcome points + 3 per real level-up + 25 per rank ascension. Level is absolute
        // (rankIdx*100 + level-in-rank) and each ascension moves it up by one WITHOUT the +3.
        const rankIdx = Math.max(0, RANK_ORDER.indexOf(c.rank || "Wanderer"));
        const earned = 20 + Math.max(0, ((c.level || 1) - 1 - rankIdx) * 3) + rankIdx * 25;
        Object.assign(upd, { stats: { str: 10, int: 10, def: 10, dex: 10 }, statPoints: earned });
        Object.assign(out, { effect: "statReset", earnedPoints: earned });
      } else if (name === "Race Rebirth Potion") {
        Object.assign(upd, { race: null, raceAttr: null });
        out.effect = "raceReset";
      } else if (name === "Divine Shift Potion") {
        Object.assign(upd, { deity: null, deityTitle: null, faithLevel: 0, blessing: null, blessingDesc: null });
        out.effect = "deityReset";
      } else {
        fail("failed-precondition", "Nothing happens.");   // unknown items are not consumed
      }

      // consume exactly one
      const it = inv[idx];
      if ((it.qty || 1) > 1) it.qty = (it.qty || 1) - 1; else inv.splice(idx, 1);
      upd.inventory = inv;
      if (out.effect === "food") await bumpDailyProgress(tx, uid, { food: 1 }, t);
      else if (["hp", "mana", "expBuff", "luckBuff"].includes(out.effect)) {
        await bumpDailyProgress(tx, uid, { potions: 1 }, t);
      }
      tx.update(ref, upd);
      return out;
    });
  }


  // ═══ equip / unequip ══════════════════════════════════════
  const stripEnchant = (n) => String(n || "").replace(/\s*\+\d+$/, "").trim();
  const equipmentOut = (eq) => ({ weapon: eq.weapon || "", weaponIid: eq.weaponIid || "", armor: eq.armor || "", armorIid: eq.armorIid || "" });

  async function equip(uid, data) {
    const slot = data.slot;
    if (slot !== "weapon" && slot !== "armor") fail("invalid-argument", "Invalid slot.");
    const iid  = typeof data.iid === "string" ? data.iid : "";
    const name = typeof data.name === "string" ? data.name : "";
    if (!iid && !name) fail("invalid-argument", "No item specified.");

    const table = slot === "weapon" ? EQUIP_WEAPON_STATS : EQUIP_ARMOR_STATS;
    const okTypes = slot === "weapon" ? ["weapon", "equipment"] : ["armor", "equipment"];

    const ref = db.collection("characters").doc(uid);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) fail("not-found", "Character not found.");
      const c = snap.data();
      const inv = c.inventory || [];
      const eq = c.equipment || {};

      // The exact copy by its unique id; older saves without ids fall back to the base name
      // (preferring a copy that is not the one already worn).
      let item = null;
      if (iid) {
        item = inv.find(i => i.iid === iid);
      } else {
        const base = stripEnchant(name);
        const cands = inv.filter(i => stripEnchant(i.name) === base);
        item = cands.find(i => !(i.iid && i.iid === eq[slot + "Iid"])) || cands[0];
      }
      if (!item) fail("failed-precondition", "You no longer have that item.");

      const base = stripEnchant(item.name);
      if (!okTypes.includes(item.type) || !Object.prototype.hasOwnProperty.call(table, base)) {
        fail("failed-precondition", slot === "weapon" ? "That isn't a weapon you can equip." : "That isn't armor you can equip.");
      }

      tx.update(ref, { ["equipment." + slot]: base, ["equipment." + slot + "Iid"]: item.iid || "" });
      const next = { ...eq, [slot]: base, [slot + "Iid"]: item.iid || "" };
      return { success: true, slot, name: base, equipment: equipmentOut(next) };
    });
  }

  async function unequip(uid, data) {
    const slot = data.slot;
    if (slot !== "weapon" && slot !== "armor") fail("invalid-argument", "Invalid slot.");
    const ref = db.collection("characters").doc(uid);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) fail("not-found", "Character not found.");
      const eq = snap.data().equipment || {};
      tx.update(ref, { ["equipment." + slot]: "", ["equipment." + slot + "Iid"]: "" });
      return { success: true, slot, equipment: equipmentOut({ ...eq, [slot]: "", [slot + "Iid"]: "" }) };
    });
  }

  // ═══ weekly quota rollover (shared by quotaWeekCheck and quotaSubmit) ═══
  // Returns null when this week is already set up, else { fields, penalized }.
  function rolloverQuota(c, week) {
    const fp = c.quotaProgress || {};
    if (fp.week === week) return null;
    const np = { week, submitted: { common: 0, uncommon: 0, rare: 0, legendary: 0, mythic: 0 }, completed: false, penalty: false, bonus: false };
    if (!fp.completed) {
      // Missed quota: -20% profession EXP (decided here, once per week, from the server value)
      return { fields: { professionXp: Math.floor((Number(c.professionXp) || 0) * 0.8), quotaProgress: np }, penalized: true };
    }
    return { fields: { quotaProgress: np, professionLuckBonus: false }, penalized: false };
  }

  async function quotaWeekCheck(uid) {
    const ref = db.collection("characters").doc(uid);
    const week = isoWeekLabel(new Date(now()));
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) fail("not-found", "Character not found.");
      const r = rolloverQuota(snap.data(), week);
      if (!r) return { skipped: true };
      tx.update(ref, r.fields);
      return { penalized: r.penalized, ...r.fields };
    });
  }

  // ═══ quotaSubmit ═══
  async function quotaSubmit(uid, data) {
    const icons = data && typeof data.icons === "object" && data.icons ? data.icons : {};
    const ref = db.collection("characters").doc(uid);
    const week = isoWeekLabel(new Date(now()));
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) fail("not-found", "Character not found.");
      const c = snap.data();
      const pools = PROF_RESOURCES[c.profession];
      if (!c.profession || !pools) fail("failed-precondition", "Choose a profession first.");

      // a new week that nobody has rolled over yet is rolled over first (penalty included)
      const roll = rolloverQuota(c, week);
      const base = roll ? { ...c, ...roll.fields } : c;
      const qp = base.quotaProgress || {};
      if (qp.completed) fail("failed-precondition", "This week's quota is already complete.");
      const submitted = qp.submitted || {};
      const level = Math.min(10, Math.max(0, Math.floor(Number(c.professionLvl) || 0)));
      const quota = PROF_QUOTA_TABLE[level];

      const inv = (c.inventory || []).map(i => ({ ...i }));
      const takes = [];
      for (const rarity of RARITIES) {
        let needed = (quota[rarity] || 0) - (Number(submitted[rarity]) || 0);
        if (needed <= 0) continue;
        for (const mat of (pools[rarity] || [])) {
          if (needed <= 0) break;
          const entry = inv.find(i => i.name === mat && !i.iid);
          if (!entry || (entry.qty ?? 1) < 1) continue;
          const take = Math.min(entry.qty ?? 1, needed);
          takes.push({ name: mat, qty: take, rarity, rest: { ...entry } });
          entry.qty = (entry.qty ?? 1) - take;
          needed -= take;
        }
        if (needed > 0) fail("failed-precondition", `Not enough ${rarity} materials (${needed} short) for this week's quota.`);
      }
      const invLeft = inv.filter(i => (i.qty ?? 1) > 0);

      for (const t of takes) {
        const price = QUOTA_PRICE[t.rarity];
        const { qty: _q, ...itemData } = t.rest;
        tx.set(db.collection("marketListings").doc(), {
          sellerUid: uid, sellerName: c.name || "Unknown", itemName: t.name,
          itemIcon: String(icons[t.name] || "📦").slice(0, 16), itemType: "material", marketClass: "Resources",
          qty: t.qty, pricePerUnit: price, totalPrice: price * t.qty,
          listedAt: FieldValue.serverTimestamp(), itemData,
        });
      }
      const quotaProgress = { week, submitted: { ...quota }, completed: true, penalty: false, bonus: true };
      const upd = { inventory: invLeft, quotaProgress, professionLuckBonus: true };
      if (roll && roll.penalized) upd.professionXp = roll.fields.professionXp;
      tx.update(ref, upd);
      return { quotaProgress, inventory: invLeft, listed: takes.length, professionXp: upd.professionXp ?? c.professionXp ?? 0 };
    });
  }

  // ═══ chooseProfession ═══
  async function chooseProfession(uid, data) {
    const prof = String(data.profession || "");
    if (!Object.prototype.hasOwnProperty.call(PROF_RESOURCES, prof)) fail("invalid-argument", "Unknown profession.");
    const ref = db.collection("characters").doc(uid);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) fail("not-found", "Character not found.");
      if (snap.data().profession) fail("failed-precondition", "You already have a profession.");
      tx.update(ref, { profession: prof, professionXp: 0, professionLvl: 0 });
      return { profession: prof };
    });
  }

  // ═══ ascend ═══
  async function ascend(uid) {
    const ref = db.collection("characters").doc(uid);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) fail("not-found", "Character not found.");
      const c = snap.data();
      const rank = c.rank || "Wanderer";
      const rankIdx = RANK_ORDER.indexOf(rank);
      if (rankIdx < 0) fail("failed-precondition", "Unknown rank.");
      if (rankIdx >= RANK_ORDER.length - 1) fail("failed-precondition", "Already at maximum rank.");
      const ings = DEITY_INGREDIENTS[c.deity];
      if (!ings) fail("failed-precondition", "No deity assigned.");
      const level = Number(c.level) || 1;
      const xp = Number(c.xp) || 0, xpMax = Number(c.xpMax) || 1;
      if ((((level - 1) % 100) + 1) !== 100 || xp < xpMax)
        fail("failed-precondition", "Reach Level 100 and fill your EXP bar before ascending.");

      const required = Math.pow(2, rankIdx);
      const inv = (c.inventory || []).map(i => ({ ...i }));
      for (const ing of ings) {
        const it = inv.find(i => i.name === ing);
        if (!it || (it.qty ?? 0) < required) fail("failed-precondition", `Not enough ${ing}. Need ${required}×.`);
      }
      for (const ing of ings) inv.find(i => i.name === ing).qty -= required;
      const invLeft = inv.filter(i => (i.qty ?? 1) > 0);

      const out = ascensionProgress(c);
      tx.update(ref, { ...out, inventory: invLeft });
      return { ...out, inventory: invLeft };
    });
  }


  // ═══ shrines ═══════════════════════════════════════════════
  const shrineDeityAt = (c) => {
    const loc = String(c.kingdom || c.location || "").toLowerCase().replace(/_/g, " ");
    const key = Object.keys(SHRINE_DEITIES).find(k => loc.includes(k));
    return key ? SHRINE_DEITIES[key] : null;
  };

  async function shrineExplore(uid) {
    const ref = db.collection("characters").doc(uid);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) fail("not-found", "Character not found.");
      const c = snap.data();
      if (c.isDead) fail("failed-precondition", "☠️ You are dead. You cannot explore.");
      const deity = shrineDeityAt(c);
      if (!deity) fail("failed-precondition", "Travel to a deity shrine first.");
      const t = now();
      if (c.lastShrineAt && t - c.lastShrineAt < MIN_SHRINE_MS) fail("failed-precondition", "You're still searching — give it a moment.");

      const mats = WORSHIP_MATS[deity] || [];
      const chance = 0.10 + (c.deity === "Mah'run" ? faithBlessingPct(c.faithLevel) : 0);
      const found = random() < chance;
      const upd = { lastShrineAt: t };
      let mat = null;
      if (found && mats.length) {
        mat = pick(mats);
        const inv = (c.inventory || []).map(i => ({ ...i }));
        const ex = inv.find(i => i.name === mat && !i.iid);
        if (ex) ex.qty = (ex.qty || 0) + 1; else inv.push({ name: mat, qty: 1, type: "material" });
        upd.inventory = inv;
      }
      tx.update(ref, upd);
      return { success: true, found: !!mat, mat, deity };
    });
  }

  async function shrineSacrifice(uid) {
    const ref = db.collection("characters").doc(uid);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) fail("not-found", "Character not found.");
      const c = snap.data();
      const mats = WORSHIP_MATS[c.deity];
      if (!c.deity || !mats) fail("failed-precondition", "You have no deity to worship.");
      if (shrineDeityAt(c) !== c.deity) fail("failed-precondition", `You must be at ${c.deity}'s shrine to sacrifice.`);

      const inv = (c.inventory || []).map(i => ({ ...i }));
      for (const m of mats) {
        const it = inv.find(i => i.name === m && !i.iid);
        if (!it || (it.qty || 0) < 1) fail("failed-precondition", `Missing: ${m}`);
      }
      for (const m of mats) {
        const it = inv.find(i => i.name === m && !i.iid);
        it.qty -= 1;
        if (it.qty <= 0) inv.splice(inv.indexOf(it), 1);
      }
      tx.update(ref, { inventory: inv, faithLevel: FieldValue.increment(1) });
      return { success: true, faithLevel: (c.faithLevel || 0) + 1 };
    });
  }

  // ═══ companion ═════════════════════════════════════════════
  async function chooseCompanion(uid, data) {
    const name = typeof data.name === "string" ? data.name : "";
    const def = Object.prototype.hasOwnProperty.call(COMPANIONS, name) ? COMPANIONS[name] : null;
    if (!def) fail("invalid-argument", "Unknown companion.");

    const ref = db.collection("characters").doc(uid);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) fail("not-found", "Character not found.");
      const c = snap.data();
      if (!(RANK_ORDER.indexOf(c.rank) >= 1 || c.isDeity)) fail("failed-precondition", "Companions unlock at Follower rank.");

      const current = typeof c.companion === "string" ? c.companion : (c.companion?.name || "");
      if (current === name) fail("failed-precondition", "That is already your companion.");

      const upd = {};
      let usedPotion = false;
      if (current) {
        // switching: one Companion Change Potion, taken from the server inventory in this same write
        const inv = (c.inventory || []).map(i => ({ ...i }));
        const idx = inv.findIndex(i => i.name === "Companion Change Potion" && (i.qty || 0) >= 1);
        if (idx === -1) fail("failed-precondition", "You need a Companion Change Potion to switch companions.");
        if (inv[idx].qty > 1) inv[idx].qty -= 1; else inv.splice(idx, 1);
        upd.inventory = inv;
        usedPotion = true;
      }
      const companion = { name, icon: def.icon, bonus: def.bonus, level: 1, exp: 0, expMax: 1000 };
      upd.companion = companion; upd.companionLevel = 1; upd.companionExp = 0;
      tx.update(ref, upd);
      return { success: true, companion, switched: !!current, usedPotion };
    });
  }


  // ═══ identity: class / race / deity ═══════════════════════
  async function chooseIdentity(uid, data) {
    const kind = data.kind, name = typeof data.name === "string" ? data.name : "";
    const has = (o) => Object.prototype.hasOwnProperty.call(o, name);
    const ref = db.collection("characters").doc(uid);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) fail("not-found", "Character not found.");
      const c = snap.data();
      let upd, out;
      if (kind === "class") {
        if (!has(CLASS_ROLES)) fail("invalid-argument", "Unknown class.");
        if (c.charClass) fail("failed-precondition", "You already have a class. Use a Class Reset Potion to change it.");
        upd = { charClass: name, classRole: CLASS_ROLES[name] };
        out = { charClass: name, classRole: CLASS_ROLES[name] };
      } else if (kind === "race") {
        if (!has(RACE_ATTRS)) fail("invalid-argument", "Unknown race.");
        if (c.race) fail("failed-precondition", "You already have a race. Use a Race Rebirth Potion to change it.");
        upd = { race: name, raceAttr: RACE_ATTRS[name] };
        out = { race: name, raceAttr: RACE_ATTRS[name] };
      } else if (kind === "deity") {
        if (!has(DEITY_TITLES)) fail("invalid-argument", "Unknown deity.");
        if (c.deity) fail("failed-precondition", "You already follow a deity. Use a Divine Shift Potion to change it.");
        const blessing = DEITY_BLESSING_NAMES[name] || name;
        const blessingDesc = blessingDescFor(name, c.faithLevel || 0);
        upd = { deity: name, deityTitle: DEITY_TITLES[name], blessing, blessingDesc };
        out = { ...upd };
      } else {
        fail("invalid-argument", "Unknown choice.");
      }
      tx.update(ref, upd);
      return { success: true, kind, ...out };
    });
  }

  // ═══ stat points ══════════════════════════════════════════
  async function allocateStats(uid, data) {
    const next = data.stats;
    if (!next || typeof next !== "object" || Array.isArray(next)) fail("invalid-argument", "Invalid stats.");
    const keys = Object.keys(next);
    if (keys.length !== STAT_KEYS.length || !STAT_KEYS.every(k => keys.includes(k))) fail("invalid-argument", "Invalid stats.");
    for (const k of STAT_KEYS) {
      if (!Number.isInteger(next[k]) || next[k] < 0 || next[k] > 1000000) fail("invalid-argument", "Invalid stats.");
    }

    const ref = db.collection("characters").doc(uid);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) fail("not-found", "Character not found.");
      const c = snap.data();
      const cur = { str: 10, int: 10, def: 10, dex: 10, ...(c.stats || {}) };
      let spent = 0;
      for (const k of STAT_KEYS) {
        const d = next[k] - cur[k];
        if (d < 0) fail("failed-precondition", "Stats can only go up. Use a Stat Reset Potion to respec.");
        spent += d;
      }
      const pts = Number(c.statPoints) || 0;
      if (spent > pts) fail("failed-precondition", `You only have ${pts} stat point${pts === 1 ? "" : "s"} to spend.`);
      const stats = { ...cur, ...Object.fromEntries(STAT_KEYS.map(k => [k, next[k]])) };
      const statPoints = pts - spent;
      tx.update(ref, { stats, statPoints });
      return { success: true, stats, statPoints, spent };
    });
  }

  // ═══ repairDerived (the login "migration") ════════════════
  // Max HP, max mana and max XP are fully determined by level and rank, so the server
  // recomputes them from its own copy of the character. Same rules the browser used.
  async function repairDerived(uid) {
    const ref = db.collection("characters").doc(uid);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) fail("not-found", "Character not found.");
      const c = snap.data();
      const level = c.level || 1, rankIdx = Math.max(0, RANK_ORDER.indexOf(c.rank || "Wanderer"));
      const lw = ((level - 1) % 100) + 1;
      const correctHpMax = 100 + lw * 10 + rankIdx * 150;
      const correctManaMax = 50 + lw * 5 + rankIdx * 75;
      const updates = {};
      if ((c.hpMax || 100) < correctHpMax) { updates.hpMax = correctHpMax; updates.hp = Math.min(c.hp ?? correctHpMax, correctHpMax); }
      if ((c.manaMax || 50) < correctManaMax) { updates.manaMax = correctManaMax; updates.mana = Math.min(c.mana ?? correctManaMax, correctManaMax); }
      const correctXpMax = calcXpMax(rankIdx, level);
      if (Math.abs((c.xpMax || 100) - correctXpMax) > 5) updates.xpMax = correctXpMax;
      const effXpMax = updates.xpMax || (c.xpMax || 100);
      if (lw === 100) { if ((c.xp || 0) > effXpMax) updates.xp = effXpMax; }
      else if ((c.xp || 0) >= effXpMax) updates.xp = effXpMax - 1;
      if (Object.keys(updates).length) tx.update(ref, updates);
      return { success: true, updates };
    });
  }


  // ═══ factions ══════════════════════════════════════════════
  async function joinFaction(uid, data) {
    const name = typeof data.name === "string" ? data.name : "";
    if (!FACTION_NAMES.includes(name)) fail("invalid-argument", "Unknown faction.");
    const ref = db.collection("characters").doc(uid);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) fail("not-found", "Character not found.");
      const c = snap.data();
      if (c.faction) fail("failed-precondition", "Already in a faction.");
      const until = c.factionLeaveInfo?.cooldownUntil || 0;
      if (ENFORCE_FACTION_COOLDOWN && until > now()) {
        fail("failed-precondition", `You left a faction recently. You can join another in ${Math.ceil((until - now()) / 86400000)} day(s).`);
      }
      const gold = Number(c.gold) || 0;
      if (gold < FACTION_JOIN_FEE) fail("failed-precondition", `Not enough gold to join (${FACTION_JOIN_FEE} needed).`);
      tx.update(ref, {
        faction: name,
        gold: FieldValue.increment(-FACTION_JOIN_FEE),
        factionLeaveInfo: { cooldownUntil: until },
      });
      return { success: true, faction: name, gold: gold - FACTION_JOIN_FEE };
    });
  }

  async function leaveFaction(uid, data) {
    const name = typeof data.name === "string" ? data.name : "";
    const ref = db.collection("characters").doc(uid);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) fail("not-found", "Character not found.");
      const c = snap.data();
      if (!c.faction || c.faction !== name) fail("failed-precondition", "Not in this faction.");
      const gold = Number(c.gold) || 0;
      if (gold < FACTION_LEAVE_FEE) fail("failed-precondition", `Not enough gold to leave (${FACTION_LEAVE_FEE.toLocaleString("en-US")} required).`);
      const factionLeaveInfo = { cooldownUntil: now() + FACTION_COOLDOWN_MS };
      tx.update(ref, { faction: null, gold: FieldValue.increment(-FACTION_LEAVE_FEE), factionLeaveInfo });
      return { success: true, gold: gold - FACTION_LEAVE_FEE, factionLeaveInfo };
    });
  }

  async function completeFactionLeaveTask(uid) {
    const ref = db.collection("characters").doc(uid);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) fail("not-found", "Character not found.");
      const c = snap.data();
      const info = c.factionLeaveInfo || {};
      if (!c.faction || !info.task) fail("failed-precondition", "There is no active faction task.");
      if (info.taskCompleted) fail("failed-precondition", "This faction task is already marked complete.");
      const factionLeaveInfo = { ...info, taskCompleted: true, taskCompletedAt: now() };
      tx.update(ref, { factionLeaveInfo });
      return { success: true, factionLeaveInfo };
    });
  }

  async function assignLeaveTask(uid, data) {
    const memberUid = typeof data.memberUid === "string" ? data.memberUid : "";
    const task = typeof data.task === "string" ? data.task.trim() : "";
    if (!memberUid || memberUid === uid) fail("invalid-argument", "Pick another member.");
    if (task.length < 1 || task.length > 200) fail("invalid-argument", "The task must be 1-200 characters.");

    const meRef = db.collection("characters").doc(uid);
    const targetRef = db.collection("characters").doc(memberUid);
    return db.runTransaction(async (tx) => {
      const [meSnap, tSnap] = await Promise.all([tx.get(meRef), tx.get(targetRef)]);
      if (!meSnap.exists || !tSnap.exists) fail("not-found", "Character not found.");
      const me = meSnap.data(), target = tSnap.data();
      if (!me.faction) fail("failed-precondition", "You are not in a faction.");
      // The legacy leader profile stores a display name, not a player UID. Require that name
      // to resolve to exactly one current character in the faction before granting authority.
      const leaderQuery = db.collection("factionLeaders").where("faction", "==", me.faction);
      const nameQuery = db.collection("characters").where("name", "==", me.name);
      const [leaders, nameMatches] = await Promise.all([tx.get(leaderQuery), tx.get(nameQuery)]);
      const matchingFactionCharacters = nameMatches.docs.filter(d => d.data().faction === me.faction);
      if (
        matchingFactionCharacters.length !== 1
        || matchingFactionCharacters[0].id !== uid
        || !leaders.docs.some(d => d.data().leaderName === me.name)
      ) {
        fail("permission-denied", "Only the faction leader can assign a leave task.");
      }
      if (target.faction !== me.faction) fail("failed-precondition", "That player is not in your faction.");
      tx.update(targetRef, { factionLeaveInfo: { task, taskCompleted: false, assignedBy: me.name, assignedAt: now() } });
      return { success: true };
    });
  }


  // ═══ stampIids ═════════════════════════════════════════════
  // Same rules the browser's _stampMissingIids used, but applied to the SERVER inventory and
  // returned to the browser, so the ids on screen are the ids that really exist.
  async function stampIids(uid) {
    const ref = db.collection("characters").doc(uid);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) fail("not-found", "Character not found.");
      const c = snap.data();
      const out = [];
      let changed = false;
      for (const item of (c.inventory || [])) {
        const base = stripEnchant(item.name);
        const isArmor  = Object.prototype.hasOwnProperty.call(EQUIP_ARMOR_STATS, base);
        const isWeapon = Object.prototype.hasOwnProperty.call(EQUIP_WEAPON_STATS, base);
        const correctType = typeOf(item.name);
        const isEquip = correctType === "equipment" || isArmor || isWeapon;

        let storageType = item.type;
        if (isEquip) {
          const correctStorage = isArmor ? "armor" : isWeapon ? "weapon" : "equipment";
          if (!storageType || (item.type !== correctStorage && item.type !== "weapon" && item.type !== "armor")) {
            storageType = correctStorage; changed = true;
          }
        } else if (!storageType) {
          storageType = correctType; changed = true;
        } else if (item.type !== correctType && item.type === "material" && correctType !== "material") {
          storageType = correctType; changed = true;
        }

        if (!isEquip) { out.push({ ...item, type: storageType }); continue; }

        const qty = item.qty ?? 1;
        if (qty > 1) {
          for (let i = 0; i < qty; i++) out.push({ ...item, qty: 1, iid: makeIid(), type: storageType });
          changed = true;
        } else if (!item.iid) {
          out.push({ ...item, qty: 1, iid: makeIid(), type: storageType });
          changed = true;
        } else {
          out.push({ ...item, type: storageType });
        }
      }
      if (changed) tx.update(ref, { inventory: out });
      return { success: true, changed, inventory: out };
    });
  }

  return {
    async handle(uid, data) {
      switch (data.action) {
        case "gather":       return gather(uid);
        case "sellMaterial": return sellMaterial(uid, data);
        case "useItem":      return useItem(uid, data);
        case "equip":        return equip(uid, data);
        case "unequip":      return unequip(uid, data);
        case "quotaSubmit":  return quotaSubmit(uid, data);
        case "quotaWeekCheck": return quotaWeekCheck(uid);
        case "chooseProfession": return chooseProfession(uid, data);
        case "ascend":       return ascend(uid);
        case "shrineExplore":   return shrineExplore(uid);
        case "shrineSacrifice": return shrineSacrifice(uid);
        case "chooseCompanion": return chooseCompanion(uid, data);
        case "chooseIdentity":  return chooseIdentity(uid, data);
        case "allocateStats":   return allocateStats(uid, data);
        case "repairDerived":   return repairDerived(uid);
        case "joinFaction":     return joinFaction(uid, data);
        case "leaveFaction":    return leaveFaction(uid, data);
        case "assignLeaveTask": return assignLeaveTask(uid, data);
        case "completeFactionLeaveTask": return completeFactionLeaveTask(uid);
        case "stampIids":       return stampIids(uid);
        default: fail("invalid-argument", "Unknown action.");
      }
    },
    // exposed for tests
    _internals: { sellTierOf, faithBlessingPct, isoWeekLabel, gameDayString },
  };
}

module.exports = { createItemHandlers };
