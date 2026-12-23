// ═══════════════════════════════════════════════════════════════
//  FORGE OF LEGENDS — server-side reward rules
//  functions/rewardTables.js
//
//  GENERATED from js/dashboard.js (tables and formulas copied by script, not retyped)
//  so the server pays out exactly what the game shows. If you change a monster EXP/gold
//  value, a loot table or a multiplier in dashboard.js, the same change is needed here
//  until the client copy is retired. Only claimKill (index.js) uses this file.
// ═══════════════════════════════════════════════════════════════

function _getRaceExpMult(race) {
  // Spec: Human +10% EXP, Sage (ascended Human) +20%
  if (!race) return 1;
  const r = race.toLowerCase();
  if (r.includes('sage'))  return 1.20;
  if (r.includes('human')) return 1.10;
  return 1;
}

function _getLuckMult(charData) {
  // Returns luck multiplier from active luck potion buff
  const buff = charData?.luckBuff;
  if (!buff || !buff.expiry || Date.now() > buff.expiry) return 1;
  return 1 + (buff.pct / 100);
}

function _getExpBuffMult(charData) {
  // Returns EXP gain multiplier from active EXP potion buff
  const buff = charData?.expBuff;
  if (!buff || !buff.expiry || Date.now() > buff.expiry) return 1;
  return 1 + (buff.pct / 100);
}

const ALL_WEAPON_NAMES = [
  // E-GRADE
  "Rusted Greatsword","Crude Bow","Iron Dagger","Apprentice Wand","Shortblade","Bone Mace","Hunter Knife","Quartz Rod","Tin Blade","Feather Knife",
  // D-GRADE
  "Obsidian Greatsword","Silver Wand","Longbow","Twin Daggers","Warhammer","Arc Rod","Bronze Blade","Hunter Bow","Spiked Mace","Mystic Knife",
  // C-GRADE
  "Silver Greatsword","Arcane Staff","Composite Bow","Assassin Daggers","Mystic Blade","War Maul","Spellknife","Dagon Bow","Bronze Cleaver","Dark Rod",
  // B-GRADE
  "Myth-Blade","High-Scepter","Draconic Bow","Shadow-Strike","Warbreaker","Mystic Jian","Phantom Longbow","Spellhammer","Venom Daggers","Ancient Wand",
  // A-GRADE
  "Eragon-blade","Void-Steel","Star Lance","Crack","Divine Fall","Nether-Bow","Holy Relic","Realm Cleaver","BeastFang","Scion",
  // S-GRADE
  "Abjuration","Genesis","Longinus","Jingu Bang","Ragnarok","Godslayer","Durandal","Excalibur","Bane","Judgment"
];

const ALL_ARMOR_NAMES = [
  // E-GRADE
  "Leather Vest","Iron Plate","Bone Armor","Fur Coat","Hide Armor","Feather Cloak","Tin Armor","Copper Plate","Marble Guard","Obsidian Layer",
  // D-GRADE
  "Steel Armor","Reinforced Leather","Silver Guard","Bone Plate","Fur Armor","Horned Armor","Scale Vest","Bronze Armor","Obsidian Plate","Marble Armor",
  // C-GRADE
  "Shining Armor","Bronze Cuirass","Jagged Chainmail","Bone Fortress","Obsidian Vest","Reptilian Scale","Shadow Cloak","Golden Cape","Warlord Hide","Arcane Shell",
  // B-GRADE
  "Void-Spell Armor","Golden Scales","Night Cloak","Spirit-Ward","Paladin's Mantle","Draconic Robe","Titanic Hide","Golden Warplate","Mythic Cuirass","Quintessence Mantle",
  // A-GRADE
  "Heart Hide","Destroyer Mantle","Chaos-garb","Devastator Armor","Tectonic-Mail","Elemental Shroud","Colossal Veil","Realm-Bound Tunic","Serpentine-Robe","Vasto-Shell",
  // S-GRADE
  "Saturn","Unshadowed","Null","Dominion","Godshroud","Oblivion","Gungnir","Imperium","Worldshell","Eternity"
];

const FAITH_MANTLES = [
  { mantle: 0, label: "Faithless",   mult: 1.0, choirs: [5,   10,  15]  },
  { mantle: 1, label: "Initiate",    mult: 1.5, choirs: [30,  35,  40]  },
  { mantle: 2, label: "Devotee",     mult: 2.0, choirs: [80,  85,  90]  },
  { mantle: 3, label: "Acolyte",     mult: 3.0, choirs: [180, 185, 190] },
  { mantle: 4, label: "Zealot",      mult: 4.0, choirs: [380, 385, 390] },
  { mantle: 5, label: "Chosen",      mult: 5.0, choirs: [780, 785, 790] },
  { mantle: 6, label: "High Priest", mult: 6.0, choirs: [1580,1585,1590]},
];

function _getFaithTier(faithLevel) {
  // Find which mantle we're in
  let mantleIdx = 0;
  for (let i = FAITH_MANTLES.length - 1; i >= 0; i--) {
    if (faithLevel >= FAITH_MANTLES[i].choirs[0]) { mantleIdx = i; break; }
    if (i === 0 && faithLevel >= 0) { mantleIdx = 0; break; }
  }
  // Edge: still in the pre-C1 phase of Faithless (faith 0-4)
  if (faithLevel < FAITH_MANTLES[0].choirs[0]) mantleIdx = 0;

  const current = FAITH_MANTLES[mantleIdx];

  // Determine choir within this mantle (0 = between mantles / pre-C1)
  let choir = 0;
  for (let c = 2; c >= 0; c--) {
    if (faithLevel >= current.choirs[c]) { choir = c + 1; break; }
  }

  // Progress bar: toward next choir threshold or next mantle's C1
  const nextMantleData = mantleIdx < FAITH_MANTLES.length - 1 ? FAITH_MANTLES[mantleIdx + 1] : null;
  let nextThreshold = null;
  if (choir < 3) {
    nextThreshold = current.choirs[choir]; // next choir in same mantle
  } else if (nextMantleData) {
    nextThreshold = nextMantleData.choirs[0]; // first choir of next mantle
  }

  const prevThreshold = choir > 0 ? current.choirs[choir - 1] : (mantleIdx > 0 ? FAITH_MANTLES[mantleIdx - 1].choirs[2] : 0);
  const progress = nextThreshold
    ? Math.round(((faithLevel - prevThreshold) / (nextThreshold - prevThreshold)) * 100)
    : 100;

  // Effective multiplier: base mantle mult + small bonus per choir achieved
  const choirBonus = choir * (0.1);
  const effectiveMult = current.mult + choirBonus;

  // Build a next-step label for the UI
  let nextLabel = null;
  if (choir < 3) {
    nextLabel = { label: `${current.label} — Choir ${choir + 1}`, minFaith: current.choirs[choir] };
  } else if (nextMantleData) {
    nextLabel = { label: `${nextMantleData.label} — Choir 1`, minFaith: nextMantleData.choirs[0] };
  }

  return {
    current: { ...current, tier: current.mantle, choir, effectiveMult },
    next: nextLabel,
    progress,
  };
}

function _getFaithBlessingPct(charData) {
  const faith = charData?.faithLevel || 0;
  const { current } = _getFaithTier(faith);
  return (3 * current.effectiveMult) / 100; // e.g. Devotee C2 = (3×2.2)/100 = 6.6%
}

const RANK_BASE_EXP = [100, 150, 225, 340, 500, 750, 1100, 1600, 2300, 3200];

const RANK_EXP_MULT = 1.10;

function _calcXpMax(rankIdx, level) {
  const levelWithinRank = ((level - 1) % 100) + 1;
  const base = RANK_BASE_EXP[Math.min(rankIdx, 9)];
  return Math.round(base * Math.pow(RANK_EXP_MULT, Math.max(0, levelWithinRank - 1)));
}

const ITEM_TYPES = {
  consumable: ["Potion","Elixir","Food","Soup","Skewer","Herb Fish","Grilled","Roasted","Fried"],
  equipment:  ["Sword","Dagger","Bow","Vest","Plate","Armor","Shield","Staff","Robe","Axe","Spear","Blade","Wand","Mace","Knife","Rod","Bow","Cloak","Cuirass","Chainmail","Fortress","Mantle","Shroud","Tunic","Greatsword","Cleaver","Warplate","Warbreaker","Longbow","Spellknife","Spellhammer"],
  material:   ["Ore","Crystal","Rune","Wood","Herb","Bone","Thread","Essence","Dust","Shard","Leaf","Bark","Sprigs","Root","Bloom","Petal","Scale","Fang","Hide","Meat","Pelt","Claw","Horn","Fat","Feather","Stone","Fragment","Moss","Seed"],
  quest:      [
    // Generic catch patterns
    "Heart of","Gem of","Void-Eye","Orb of","Crown of","Tears of","Core of","Fruit of","Forgotten",
    "Scales of","Eye of","Divine Heart","Adonai","Ink of","Branch of","Ancient Scroll",
    // Exact deity ingredient names
    "Scales of Equilibrium","The Void-Eye","Gem of Luminance",
    "Crimson Toad Moss","Branch of Soul Tree","Bloom Petals","Moon Petals",
    "Ancient Scroll Fragments","White Mystic Woods","Truths","Crystallized Night Dews",
    "Oil-stained Feathers","Ephemeral Footprints","Devil-Spring Water",
    "Iron Oaths","Broken Shackles","Verdict Quill","Volcanic Roots","Ash of Elder Trees",
    "Ephemeral Footprints","Whispering Purple Sands",
    // Ascension ingredients
    "Ink of Time","Forgotten Desire Seed","Heart of the Red Phoenix",
    "Orb of Silence","Eye of All-knowing","Tears of The Endless Goldfish",
  ],
};

function getItemType(name) {
  // Equipment: check exact name lists first (strips enchant suffix like "+2")
  // This prevents S/A-grade items with unique names (Abjuration, Null, Saturn etc.)
  // from falling through to "material" via keyword mismatch.
  const baseName = (name || '').replace(/\s*\+\d+$/, '').trim();
  if (ALL_WEAPON_NAMES.includes(baseName) || ALL_ARMOR_NAMES.includes(baseName)) return 'equipment';
  // Everything else: keyword scan (consumables, quest items, materials)
  for (const [type, keywords] of Object.entries(ITEM_TYPES)) {
    if (type === 'equipment') continue; // already handled above
    if (keywords.some(k => name.includes(k))) return type;
  }
  return "material"; // default
}

const LEVEL_BAND_STATS = {
  '1-20':   { hp:[80,100],     atk:[10,12],   def:[10,12],   dex:[5,8],    exp:20,  gold:[18,22]  },
  '21-40':  { hp:[280,300],    atk:[40,45],   def:[40,45],   dex:[30,35],  exp:40,  gold:[28,32]  },
  '41-60':  { hp:[480,500],    atk:[70,75],   def:[70,75],   dex:[40,55],  exp:60,  gold:[38,42]  },
  '61-80':  { hp:[680,700],    atk:[90,95],   def:[90,95],   dex:[60,65],  exp:80,  gold:[48,52]  },
  '81-100': { hp:[880,900],    atk:[110,115], def:[110,115], dex:[70,75],  exp:100, gold:[48,52]  },
  // Shattered Heavens (levels 101–200)
  '101-120':{ hp:[1250,1300],  atk:[130,135], def:[130,135], dex:[100,110],exp:110, gold:[100,130]},
  '121-140':{ hp:[1450,1500],  atk:[150,155], def:[150,155], dex:[110,120],exp:120, gold:[100,130]},
  '141-160':{ hp:[1650,1700],  atk:[180,185], def:[180,185], dex:[120,130],exp:130, gold:[100,130]},
  '161-180':{ hp:[1850,1900],  atk:[200,205], def:[200,205], dex:[130,140],exp:140, gold:[100,130]},
  '181-200':{ hp:[2050,2100],  atk:[220,225], def:[220,225], dex:[140,150],exp:150, gold:[100,130]},
  // Glass Hell (levels 201–300)
  '201-220':{ hp:[2400,2450],  atk:[255,260], def:[255,260], dex:[200,210],exp:160, gold:[150,200]},
  '221-240':{ hp:[2600,2650],  atk:[275,280], def:[275,280], dex:[210,220],exp:170, gold:[150,200]},
  '241-260':{ hp:[2800,2850],  atk:[295,300], def:[295,300], dex:[220,230],exp:180, gold:[150,200]},
  '261-280':{ hp:[3000,3050],  atk:[315,320], def:[315,320], dex:[230,240],exp:190, gold:[150,200]},
  '281-300':{ hp:[3200,3250],  atk:[335,340], def:[335,340], dex:[240,250],exp:200, gold:[150,200]},
  // Corrupted Hallows (levels 301–400)
  '301-320':{ hp:[3550,3600],  atk:[370,380], def:[370,380], dex:[300,310],exp:210, gold:[200,280]},
  '321-340':{ hp:[3750,3800],  atk:[390,400], def:[390,400], dex:[310,320],exp:220, gold:[200,280]},
  '341-360':{ hp:[3950,4000],  atk:[410,420], def:[410,420], dex:[320,330],exp:230, gold:[200,280]},
  '361-380':{ hp:[4150,4200],  atk:[430,440], def:[430,440], dex:[330,340],exp:240, gold:[200,280]},
  '381-400':{ hp:[4350,4400],  atk:[450,460], def:[450,460], dex:[340,350],exp:250, gold:[200,280]},
  // Otherworld (levels 401–500)
  '401-420':{ hp:[4700,4750],  atk:[490,495], def:[490,495], dex:[400,410],exp:300, gold:[400,550]},
  '421-440':{ hp:[4900,4950],  atk:[510,515], def:[510,515], dex:[410,420],exp:320, gold:[400,550]},
  '441-460':{ hp:[5100,5150],  atk:[530,535], def:[530,535], dex:[420,430],exp:340, gold:[400,550]},
  '461-480':{ hp:[5300,5350],  atk:[550,555], def:[550,555], dex:[430,440],exp:360, gold:[400,550]},
  '481-500':{ hp:[5500,5550],  atk:[570,575], def:[570,575], dex:[440,450],exp:380, gold:[400,550]},
};

const ZONE_LEVEL_BAND = {
  // Dark Woodlands
  'Gremlin Hollows':      '1-20',
  'Serpent Mire':         '21-40',
  'Burrowdeep Basin':     '41-60',
  'Root Grove':           '61-80',
  'Crimson Fang':         '81-100',
  // Shattered Heavens
  'Titan Divide':         '101-120',
  'Veilwater Basin':      '121-140',
  'Frostfall Expanse':    '141-160',
  'Ember Horizon':        '161-180',
  'Tempest Crown':        '181-200',
  // Glass Hell
  'Lake of Reflections':  '201-220',
  'Crystal Cave':         '221-240',
  'Mirror Sky':           '241-260',
  'Rainbow Valley':       '261-280',
  'Shimmering Peak':      '281-300',
  // Corrupted Hallows
  'Gravemarch Fields':    '301-320',
  'Whispering Necropolis':'321-340',
  'Defiled Sanctum':      '341-360',
  'Dark Cathedral':       '361-380',
  'Fallen Bastion':       '381-400',
  // Otherworld
  'Blighted World':       '401-420',
  'Leviathan Depths':     '421-440',
  'Ashwing Aerie':        '441-460',
  'Sphinx Dominion':      '461-480',
  'Infernal Reach':       '481-500',
};

const MONSTER_EXP_LOCAL  = { E:20, D:50, C:120, B:300, A:700, S:1500 };

const MONSTER_GOLD_LOCAL = { E:[18,22], D:[28,32], C:[100,130], B:[200,280], A:[400,550], S:[900,1200] };

function _randInt(min, max) { return Math.floor(Math.random()*(max-min+1))+min; }

const COMMON_RESOURCE_POOL = [
  { name:'Iron',            weight:16 }, { name:'Wood',      weight:16 },
  { name:'Leather',         weight:16 }, { name:'Bone Fragments', weight:14 },
  { name:'Fur',             weight:12 }, { name:'Feathers',  weight:12 },
  { name:'Tin',             weight:8  }, { name:'Copper',    weight:6  },
];

const UNCOMMON_RESOURCE_POOL = [
  { name:'Silver',  weight:20 }, { name:'Bronze',  weight:18 },
  { name:'Quartz',  weight:18 }, { name:'Marble',  weight:16 },
  { name:'Obsidian',weight:14 }, { name:'Coal',    weight:14 },
];

const RARE_RESOURCE_POOL = [
  { name:'Dragon Scales', weight:25 }, { name:'Cyclops Eye', weight:25 },
  { name:'Phoenix Bloom', weight:20 }, { name:'Shadow Hide', weight:15 },
  { name:'Drake Meat',    weight:15 },
];

const LEGENDARY_RESOURCE_POOL = [
  { name:'Titanium',   weight:30 }, { name:'Adamantium', weight:28 },
  { name:'Mythril',    weight:22 }, { name:'Palladium',  weight:20 },
];

const MYTHIC_RESOURCE_POOL = [
  { name:'Aetherium',   weight:35 }, { name:'Titan Heart', weight:30 },
  { name:'Void Orchid', weight:20 }, { name:'Middlemist',  weight:15 },
];

const MINOR_POTION_POOL = [
  { name:'Minor HP Potion',   weight:40 },
  { name:'Minor Mana Potion', weight:35 },
  { name:'Minor Luck Potion', weight:25 },
];

const STANDARD_POTION_POOL = [
  { name:'Standard HP Potion',   weight:40 },
  { name:'Standard Mana Potion', weight:35 },
  { name:'Standard Luck Potion', weight:25 },
];

const GREATER_POTION_POOL = [
  { name:'Greater HP Potion',   weight:40 },
  { name:'Greater Mana Potion', weight:35 },
  { name:'Greater Luck Potion', weight:25 },
];

const ZONE_LOOT_TABLES = {
  // Gremlin Hollows — levels 1-20
  // 100% for 20 coins, 5% chance for any common resource
  'Gremlin Hollows': {
    gold: [20, 20],
    slots: [
      { chance:0.05, pool: COMMON_RESOURCE_POOL },
    ],
  },
  // Serpent Mire — levels 21-40
  // 100% for 30 coins, 10% common resource, 3% uncommon resource, 3% E-grade Runestone
  'Serpent Mire': {
    gold: [30, 30],
    slots: [
      { chance:0.10, pool: COMMON_RESOURCE_POOL   },
      { chance:0.03, pool: UNCOMMON_RESOURCE_POOL },
    ],
    bonus: { name:'E-grade Runestone', chance:0.03 },
  },
  // Burrowdeep Basin — levels 41-60
  // 100% for 40 coins, 30% common resource, 5% uncommon resource, 5% E-grade Runestone
  'Burrowdeep Basin': {
    gold: [40, 40],
    slots: [
      { chance:0.30, pool: COMMON_RESOURCE_POOL   },
      { chance:0.05, pool: UNCOMMON_RESOURCE_POOL },
    ],
    bonus: { name:'E-grade Runestone', chance:0.05 },
  },
  // Root Grove — levels 61-80
  // 100% for 50 coins, 50% common, 10% uncommon, 10% E-grade Runestone, 3% D-grade Runestone
  'Root Grove': {
    gold: [50, 50],
    slots: [
      { chance:0.50, pool: COMMON_RESOURCE_POOL   },
      { chance:0.10, pool: UNCOMMON_RESOURCE_POOL },
    ],
    bonus:     { name:'E-grade Runestone', chance:0.10 },
    rareBonus: { name:'D-grade Runestone', chance:0.03 },
  },
  // Crimson Fang — levels 81-100
  // 100% for 50 coins, 50% common, 30% uncommon, 30% E-grade Runestone, 5% D-grade Runestone
  'Crimson Fang': {
    gold: [50, 50],
    slots: [
      { chance:0.50, pool: COMMON_RESOURCE_POOL   },
      { chance:0.30, pool: UNCOMMON_RESOURCE_POOL },
    ],
    bonus:     { name:'E-grade Runestone', chance:0.30 },
    rareBonus: { name:'D-grade Runestone', chance:0.05 },
  },
};

const LOOT_TABLES = {
  E: {
    slots: [
      { chance:0.30, pool: COMMON_RESOURCE_POOL },  // 30% any common resource
      { chance:0.10, pool: MINOR_POTION_POOL    },  // 10% any minor potion
    ],
  },
  D: {
    slots: [
      { chance:0.50, pool: COMMON_RESOURCE_POOL   },  // 50% any common resource
      { chance:0.30, pool: UNCOMMON_RESOURCE_POOL },  // 30% any uncommon resource
      { chance:0.30, pool: MINOR_POTION_POOL      },  // 30% any minor potion
    ],
  },
  C: {
    slots: [
      { chance:1.00, pool: COMMON_RESOURCE_POOL   },  // 100% any common resource
      { chance:0.50, pool: UNCOMMON_RESOURCE_POOL },  // 50% any uncommon resource
      { chance:0.10, pool: RARE_RESOURCE_POOL     },  // 10% any rare resource
      { chance:0.10, pool: STANDARD_POTION_POOL   },  // 10% any standard potion
    ],
  },
  B: {
    slots: [
      { chance:1.00, pool: UNCOMMON_RESOURCE_POOL  },  // 100% any uncommon resource
      { chance:0.50, pool: RARE_RESOURCE_POOL      },  // 50% any rare resource
      { chance:0.05, pool: LEGENDARY_RESOURCE_POOL },  // 5% any legendary resource
      { chance:0.30, pool: STANDARD_POTION_POOL    },  // 30% any standard potion
    ],
  },
  A: {
    slots: [
      { chance:1.00, pool: RARE_RESOURCE_POOL      },  // 100% any rare resource
      { chance:0.30, pool: LEGENDARY_RESOURCE_POOL },  // 30% any legendary resource
      { chance:0.10, pool: GREATER_POTION_POOL     },  // 10% any greater potion
    ],
  },
  S: {
    slots: [
      { chance:0.50, pool: LEGENDARY_RESOURCE_POOL },  // 50% any legendary resource
      { chance:0.10, pool: MYTHIC_RESOURCE_POOL    },  // 10% any mythic resource
      { chance:0.30, pool: GREATER_POTION_POOL     },  // 30% any greater potion
    ],
  },
};

function _rollWeightedItem(pool) {
  const total = pool.reduce((s, i) => s + i.weight, 0);
  let roll = Math.random() * total;
  for (const item of pool) {
    roll -= item.weight;
    if (roll <= 0) return item.name;
  }
  return pool[0].name;
}

function _rollDrops(grade, zoneName, charData) {
  // Use zone-specific loot table if available (e.g. Dark Woodlands zones)
  const zoneTable = zoneName && ZONE_LOOT_TABLES[zoneName];
  let goldRange, tableSlots, bonusDrop, rareBonusDrop;

  if (zoneTable) {
    goldRange     = zoneTable.gold || [18, 22];
    tableSlots    = zoneTable.slots || [];
    bonusDrop     = zoneTable.bonus     || null;
    rareBonusDrop = zoneTable.rareBonus || null;
  } else {
    const band = zoneName && ZONE_LEVEL_BAND[zoneName];
    goldRange  = (band && LEVEL_BAND_STATS[band]?.gold) || MONSTER_GOLD_LOCAL[grade] || [20,30];
    tableSlots = (LOOT_TABLES[grade] || LOOT_TABLES.E).slots || [];
    bonusDrop  = null;
    rareBonusDrop = null;
  }

  // (Spriglet's bonus is +5% HP regen per combat turn — not a gold bonus.)
  const gold = _randInt(goldRange[0], goldRange[1]);

  // Luck potion multiplier boosts item drop chances
  const luckMult = _getLuckMult(charData);
  // Fairy/Spirit race: +10% luck
  const raceR = (charData?.race || '').toLowerCase();
  const raceLuck = (raceR.includes('fairy') || raceR.includes('spirit')) ? 1.10 : 1;
  const totalLuck = luckMult * raceLuck;

  const table = LOOT_TABLES[grade] || LOOT_TABLES.E;
  const items = [];

  // Roll each drop slot independently; pick one item from that slot's pool
  for (const slot of tableSlots) {
    const adjustedChance = Math.min(1, slot.chance * totalLuck);
    if (Math.random() < adjustedChance) {
      const name = _rollWeightedItem(slot.pool);
      // Avoid exact duplicates across slots
      if (!items.find(i => i.name === name)) {
        items.push({ name, qty: 1, type: getItemType(name) });
      }
    }
  }

  // Zone-level bonus drop (e.g. Runestone for Dark Woodlands)
  if (bonusDrop && Math.random() < Math.min(0.50, bonusDrop.chance * totalLuck)) {
    items.push({ name: bonusDrop.name, qty: 1, type: getItemType(bonusDrop.name) });
  }
  if (rareBonusDrop && Math.random() < Math.min(0.30, rareBonusDrop.chance * totalLuck)) {
    items.push({ name: rareBonusDrop.name, qty: 1, type: getItemType(rareBonusDrop.name) });
  }

  // Sah'run blessing: X% chance to also drop a random forge material
  if (charData?.deity === "Sah'run") {
    const sahPct = _getFaithBlessingPct(charData);
    if (Math.random() < sahPct) {
      const forgeMats = ['Iron','Copper','Tin','Silver','Bronze','Gold','Mythril','Titanium','Adamantium'];
      const mat = forgeMats[Math.floor(Math.random() * forgeMats.length)];
      items.push({ name: mat, qty: 1, type: 'material' });
    }
  }

  // Elionidas blessing: X% chance to find bonus precious loot
  if (charData?.deity === 'Elionidas') {
    const elionPct = _getFaithBlessingPct(charData);
    if (Math.random() < elionPct) {
      const preciousPool = ['Dragon Scales','Cyclops Eye','Phoenix Bloom','Adamantium','Titanium'];
      const bonus = preciousPool[Math.floor(Math.random() * preciousPool.length)];
      items.push({ name: bonus, qty: 1, type: getItemType(bonus) });
    }
  }

  return { gold, items };
}

function _processExp(xp, xpMax, level, rank, gain, charClass) {
  const RANK_ORDER_L = ["Wanderer","Follower","Disciple","Master","Exalted","Crown","Supreme","Legend","Myth","Eternal"];
  const rankIdx = Math.max(0, RANK_ORDER_L.indexOf(rank));
  let newXp = xp + gain, newLevel = level, newRank = rank, newXpMax = xpMax, leveledUp = false;

  // Each rank spans exactly 100 levels. The level cap for the current rank is rankIdx*100 + 100.
  // Players must ascend manually (via doRankAscension) — XP gain NEVER auto-promotes rank.
  const rankLevelCap = (rankIdx + 1) * 100;

  let xpOverflow = 0;
  while (newXp >= newXpMax) {
    // Hard stop at the rank's level cap — don't level up past it until the player ascends.
    // Clamp to xpMax (full bar shown) and store the overflow for after ascension.
    if (newLevel >= rankLevelCap) {
      xpOverflow = newXp - newXpMax; // carry remainder; ascension will consume it
      newXp = newXpMax;              // show bar as full (xp === xpMax = ascension ready)
      break;
    }
    newXp -= newXpMax; newLevel++; leveledUp = true;
    // Recalculate xpMax for the new level within the same rank (rank never changes here)
    newXpMax = _calcXpMax(rankIdx, newLevel);
  }
  return { newXp, newLevel, newRank, newXpMax, leveledUp, xpOverflow };
}

const ZONE_MONSTER_POOLS = {
  // ── Vorthak: Glass Hell ──────────────────────────────────────────────
  'Lake of Reflections':  ['Prism Spider','Glass Critter','Glass Centipede'],
  'Crystal Cave':         ['Diamond Golem','Luster Bat','Shiny Crustacean'],
  'Rainbow Valley':       ['Radiant Ifrit','Dazzling Fairy','Sparkling Elf'],
  'Shimmering Peak':      ['Red Spirit','Blue Spirit','Purple Spirit'],
  'Mirror Sky':           ['White Raven','Mirror-eyed Owl','Cloud Lurker'],
  // ── Vorthak: Shattered Heavens ───────────────────────────────────────
  'Tempest Crown':        ['Lightning Shroud','Mist Phantom','Hurricane Wraith'],
  'Frostfall Expanse':    ['Ice Ifrit','Vicious Snowman','Crow Frostling'],
  'Ember Horizon':        ['Flame Spirit','Burning Bush','Lava Golem'],
  'Veilwater Basin':      ['Water Wraith','Water Serpent','Liquid Phantom'],
  'Titan Divide':         ['Stone Golem','Moldy Giant','Clayface'],
  // ── Vorthak: Dark Woodlands ──────────────────────────────────────────
  'Crimson Fang':         ['Red-mane Wolf','Blue-mane Wolf','Alpha Beast Wolf'],
  'Root Grove':           ['Five-Fanged Bear','Rampage Bull','Blood-faced Yak'],
  'Serpent Mire':         ['Twin-faced Serpent','Razor-back Komodo','Giant-poison Toad'],
  'Burrowdeep Basin':     ['Groundhog Turtle','Possessed Hedgehog','Bloodlusted Warthog'],
  'Gremlin Hollows':      ['Vicious Gremlin','Scavenger','Vile Goblin'],
  // ── Vorthak: Corrupted Hallows ───────────────────────────────────────
  'Defiled Sanctum':      ['Penitent Priest','Cursed Fiend','Forsaken Follower'],
  'Dark Cathedral':       ['Revenant Bishop','Profane Priest','Profane Presbyter'],
  'Gravemarch Fields':    ['Skeletal Beast','Vile Thieving Vulture','Pallbearer'],
  'Fallen Bastion':       ['Condemned Knight','Nightmare Horse','Profane Jester'],
  'Whispering Necropolis':['Ghoul Blatherer','Condemned Siren','Weeping Apparition'],
  // ── Vorthak: Otherworld ──────────────────────────────────────────────
  'Blighted World':       ['Abomination','Corrupted Sage','Fallen Cyclops'],
  'Infernal Reach':       ['Devil Centurion','Demonic Herald','Cerberus'],
  'Sphinx Dominion':      ['Dark Sphinx','Desolate Matriarch','Bestial Sandworm'],
  'Ashwing Aerie':        ['Blue Phoenix','Glowing Griffin','Nebulous Phoenix'],
  'Leviathan Depths':     ['Blood Kraken','Lightning Eel','Colossal Black Serpent'],
  // ── Nyx Abyss: Fallen Heaven ─────────────────────────────────────────
  'Fractured Firmament':  ['Godless Thing','Dark Angel','Origin of Catastrophe'],
  'Maw of Eternity':      ['Great Devourer','Gastric Juices','Gourmet Devil'],
  'Veil of Madness':      ['Chaoswalker','Chaoshunter','Earl of Abolition'],
  'The Watching Expanse': ['Oblivion Eye','Pyramid Eye','Eye of Jujularim'],
  'Descent of the Nameless':['VoidSpawn','Faithless','Disciple of Silence'],
  // ── Nyx Abyss: Underworld ─────────────────────────────────────────────
  'Gravefall Descent':    ['Abyss Crawler','Filthy Monarch','Ferryman'],
  'Weeping Caverns':      ['Doom Leech','Scourge Wraith','Ancient Bane'],
  'Kingdom of Chains':    ['Shackled Sage','Chainbound Hound','Prisoner of Time'],
  'The Hollow Deep':      ['Eyeless: The Abomination','Pale Emperor','Keeper of Secrets'],
  'Throne of the Depths': ['King Yama','Anubis','Mictlantecuhtli'],
  // ── Nyx Abyss: Land of Sin ────────────────────────────────────────────
  'Throne of Pride':      ['Pride','Prejudice','Wrath'],
  'Hallow of Greed':      ['Greed','Avarice','Envy'],
  'Crimson Feast':        ['Gluttony','Insatiable Maw','Tail-Devourer'],
  'Veil of Desire':       ['Lust','Desire','Demoness'],
  'The Forsaken Graves':  ['Sloth','Despair','Sorrow'],
  // ── Nyx Abyss: Cosmos ─────────────────────────────────────────────────
  'Bleeding Constellations':['Star Phantom','The Unwinged Seraph','The Weeping Dust'],
  'The Watching Worlds':  ['The Watcher','Dark Planet','High-dimensional Seer'],
  'Nebula of Whispers':   ['The Whispering Gas','Cosmic Mist','The Hanging Lights'],
  'Eclipse Throne':       ['Fade to Black','Unfathomable Wall','Shadowed Sun'],
  'The Endless Maw':      ['Void Thing','The Twilight Horizon','The Singularity'],
  // ── Nyx Abyss: The Withering Tree ─────────────────────────────────────
  'Root of Malevolence':  ['Malevolence','Maleficence','Malediction'],
  'Grove of Horror':      ['Horror','Dread','Bane'],
  'Canopy of Despair':    ['Despair','Sorrow','Undoing'],
  'Crown of Madness':     ['Madness','Delusion','Paranoia'],
  'Heartwood Abyss':      ['Oblivion','Nihility','Entropy'],
};

// ── Companion EXP bonus (copied from js/combat-stats.js) ─────────
const COMPANION_LEVEL_STEP = 0.05;
const COMPANION_MAX_LEVEL  = 10;
const COMPANION_BASE_BONUS = { whispling: { exp: 0.10 } };   // only the EXP bonus matters for rewards
function companionNameOf(c) {
  const n = typeof c?.companion === 'string' ? c.companion : (c?.companion?.name || c?.companionName || '');
  return String(n).toLowerCase();
}
function companionLevelOf(c) {
  const lvl = Number(c?.companionLevel ?? 1) || 1;
  return Math.min(COMPANION_MAX_LEVEL, Math.max(1, lvl));
}
function companionScale(level) {
  return 1 + COMPANION_LEVEL_STEP * (Math.min(COMPANION_MAX_LEVEL, Math.max(1, level || 1)) - 1);
}
function companionExpMult(c) {
  const base = COMPANION_BASE_BONUS[companionNameOf(c)]?.exp || 0;
  return 1 + (base ? base * companionScale(companionLevelOf(c)) : 0);
}
// EXP a companion needs to leave level N is [N-1]; gain per manual kill by monster grade
const COMPANION_EXP_TABLE = [1000, 1800, 3000, 4200, 5700, 7000, 9600, 12000, 15000, 15000];
const COMPANION_KILL_EXP  = { E:10, D:25, C:60, B:150, A:400, S:1000 };

// ── Validation ───────────────────────────────────────────────────
const VALID_GRADES = ["E", "D", "C", "B", "A", "S"];
const VALID_ZONES = new Set([
  ...Object.keys(ZONE_MONSTER_POOLS), ...Object.keys(ZONE_LEVEL_BAND), ...Object.keys(ZONE_LOOT_TABLES),
]);
// A zone's level band must not be absurdly above the player's level (stops "level 1 farming the
// top zone"). Zones that high are unwinnable for a real player, so the slack never blocks play.
const ZONE_LEVEL_SLACK = 100;
function zoneMinLevel(zoneName) {
  const band = ZONE_LEVEL_BAND[zoneName];
  const m = band && /^(\d+)-/.exec(band);
  return m ? parseInt(m[1], 10) : 1;
}

// ── The payout, mirroring what dashboard.js did on the client ────
// source: 'manual' (companion earns EXP), 'dot' or 'auto' (it does not, as before).
function computeKillReward(char, { grade, zoneName, source }) {
  const drops = _rollDrops(grade, zoneName, char);
  const veil = char?.deity === 'Veil' ? (1 + _getFaithBlessingPct(char)) : 1;
  const baseExp = (zoneName ? LEVEL_BAND_STATS[ZONE_LEVEL_BAND[zoneName]]?.exp : null) || MONSTER_EXP_LOCAL[grade] || 10;
  const expGain = Math.round(baseExp * _getRaceExpMult(char?.race) * companionExpMult(char) * veil * _getExpBuffMult(char));
  const px = _processExp(char.xp || 0, char.xpMax || 100, char.level || 1, char.rank || 'Wanderer', expGain, char.charClass);

  let companion = null;
  if (source === 'manual' && char.companion) {
    let level = char.companionLevel || 1;
    let exp   = char.companionExp   || 0;
    let xpMax = COMPANION_EXP_TABLE[level - 1] || 1000;
    let leveledUp = false;
    const gain = COMPANION_KILL_EXP[grade] || 10;
    exp += gain;
    while (level < 10 && exp >= xpMax) {
      exp -= xpMax; level++; xpMax = COMPANION_EXP_TABLE[level - 1] || xpMax; leveledUp = true;
    }
    companion = { gain, level, exp, leveledUp };
  }
  return { drops, expGain, px, companion };
}

module.exports = {
  computeKillReward, VALID_GRADES, VALID_ZONES, ZONE_LEVEL_SLACK, zoneMinLevel, getItemType,
  processExp: _processExp, randInt: _randInt,
};