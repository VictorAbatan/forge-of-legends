// Rebuild the one-file-per-item artwork registry and unresolved-name report.
// Run from the repository root with: node tools/build-item-art-registry.cjs
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync('js/dashboard.js', 'utf8');
const objectStart = source.indexOf('const ITEM_ICONS = {');
const objectEnd = source.indexOf('\n};', objectStart);
const itemBlock = source.slice(objectStart, objectEnd);
const itemNames = [...itemBlock.matchAll(/"([^"]+)"\s*:/g)].map(match => match[1]);
const readNames = pattern => [...source.match(pattern)[1].matchAll(/"([^"]+)"/g)].map(match => match[1]);
const weapons = readNames(/const ALL_WEAPON_NAMES = \[([\s\S]*?)\n\];/);
const armor = readNames(/const ALL_ARMOR_NAMES = \[([\s\S]*?)\n\];/);
const catalog = [...new Set([...itemNames, ...weapons, ...armor])];

const assets = [];
for (const directory of ['comigo', 'gosbell']) {
  for (const filename of fs.readdirSync(path.join('assets/art/items', directory))) {
    if (filename.toLowerCase().endsWith('.png')) {
      assets.push({ id: `${directory}/${filename}`, base: path.basename(filename, '.png') });
    }
  }
}

const decorativeOnly = /^(Arrow_|Frame|Maximize|Minify|Minus|Plus|Tick_|Shape|Letter_|Skill_|Tile_|Crosshair|Cursor|Select|Pointer|Human|Mustache|Ear$|Eye_Rolling|Exit$|Home$|UFO|Rocket|Satellite|Telegram|Cloud$|Downpour|Rain$|Rainbow|SunnyCloudy|Thunderstorm|SmokePoint|Shot$|Bite$|Rend$|Mag$|Monument|Pin$|File$|Files$|Folder|Briefcase|Eraser|Brush|Pen$|Pencil$|FountainPen|PaperPlane|Cross_|Gate$|Door$|Bridge$|Tower$|Forest|Pine$|Grass$|Banner$|Flag$|Ship$|Boat$|Bed$|Coffin$|Grave$|Human_Plus)/i;
const eligible = assets.filter(asset => !decorativeOnly.test(asset.base));
const norm = value => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const synonyms = {
  greatsword: 'sword', shortblade: 'sword', blade: 'sword', jian: 'sword', daggers: 'dagger', knife: 'dagger',
  wand: 'staff', rod: 'staff', scepter: 'staff', sceptre: 'staff', longbow: 'bow', crossbow: 'bow',
  zweihander: 'sword', longsword: 'sword', arming: 'sword', greataxe: 'axe', staffsling: 'staff',
  spellknife: 'dagger', shadowstrike: 'dagger', spellhammer: 'hammer', warbreaker: 'hammer',
  cleaver: 'axe', maul: 'hammer', mace: 'hammer', warhammer: 'hammer', javelin: 'spear', lance: 'spear',
  halberd: 'spear', glaive: 'spear', elixir: 'potion', draught: 'potion', tonic: 'potion', serum: 'potion',
  apples: 'apple', pear: 'apple', berries: 'berry', grapes: 'fruit', grape: 'fruit', fig: 'fruit', dragonfruit: 'fruit',
  venison: 'meat', steak: 'meat', roast: 'meat', feast: 'food', banquet: 'food', platter: 'food', meal: 'food',
  soup: 'food', stew: 'food', broth: 'food', sardine: 'fish', carp: 'fish', catfish: 'fish', pufferfish: 'fish',
  silverfin: 'fish', glowfish: 'fish', eel: 'fish', snapper: 'fish', minnow: 'fish', koi: 'fish', whale: 'fish',
  unagi: 'fish', leaves: 'leaf', sprigs: 'herb', root: 'herb', moss: 'herb', vine: 'herb', petals: 'flower',
  bloom: 'flower', orchid: 'flower', lotus: 'flower', woods: 'wood', bark: 'wood', branch: 'wood', logs: 'wood',
  fragments: 'fragment', shackles: 'chain', oaths: 'chain', feathers: 'feather', fangs: 'fang', claws: 'claw',
  horns: 'horn', scales: 'scale', hide: 'leather', ore: 'metal', ingot: 'metal', iron: 'metal', copper: 'metal',
  silver: 'metal', gold: 'metal', bronze: 'metal', mythril: 'metal', adamantium: 'metal', titanium: 'metal',
  palladium: 'metal', limestone: 'stone', marble: 'stone', quartz: 'crystal', obsidian: 'rock', aetherium: 'crystal',
  tear: 'droplet', dews: 'droplet', water: 'droplet', quill: 'pen', runestone: 'rune', runestones: 'rune',
  helm: 'helmet', warplate: 'armor', armor: 'armor', armour: 'armor', plate: 'armor', vest: 'armor', cuirass: 'armor',
  chainmail: 'armor', cloak: 'cloak', robe: 'robe', mantle: 'cloak', cape: 'cloak', shroud: 'cloak', tunic: 'shirt',
  hp: 'health', mana: 'magic', eye: 'eye', heart: 'heart', orb: 'orb', fur: 'fur'
};
const words = value => norm(value).split(' ').filter(Boolean).map(word => synonyms[word] || word);
const used = new Set(['comigo/Dagger.png', 'gosbell/600x600_0040_Dagger.png']);
const registry = {
  'Twin Daggers': ['comigo/Dagger.png', 'gosbell/600x600_0040_Dagger.png']
};

function assign(names, candidates, kind, isCompatible = () => true) {
  const available = candidates.filter(asset => !used.has(asset.id));
  const pending = names.filter(name => !registry[name]).map(name => {
    const nameWords = words(name);
    const ranked = available.map(asset => {
      const assetWords = words(asset.base);
      if (!isCompatible(name, asset.base, nameWords, assetWords)) return { id: asset.id, score: -1 };
      let score = nameWords.filter(word => assetWords.includes(word)).length * 5;
      score += assetWords.filter(word => nameWords.includes(word)).length * 2;
      if (kind === 'weapon') {
        const weaponType = ['sword', 'dagger', 'bow', 'staff', 'axe', 'hammer', 'spear'].find(type => nameWords.includes(type));
        if (weaponType && assetWords.includes(weaponType)) score += 20;
      }
      if (kind === 'armor' && /Chestplate|Helmet|Hat|Hood|Boots|Shield|Buckler|Shirt|Pants|Ring|Necklace|Belt|Cloak|Robe|Pouch|Cape|Circlet|Underwear|Shorts|Mantle|Vest/i.test(asset.base)) score += 20;
      if (kind === 'food') {
        const n = name.toLowerCase(), a = asset.base.toLowerCase();
        if (/meat|steak|roast|skewer/.test(n) && /drumstick/.test(a)) score += 24;
        if (/soup|stew|broth|feast|banquet|platter|meal|dish|infusion/.test(n) && /cauldron|dumpling|coffee/.test(a)) score += 24;
      }
      return { id: asset.id, score };
    }).sort((a, b) => b.score - a.score);
    return { name, ranked };
  }).sort((a, b) => (b.ranked[0]?.score || 0) - (a.ranked[0]?.score || 0));

  for (const { name, ranked } of pending) {
    const candidate = ranked.find(asset => asset.score >= 0 && !used.has(asset.id));
    if (candidate) {
      registry[name] = candidate.id;
      used.add(candidate.id);
    }
  }
}

const excludeEquipment = name => !weapons.includes(name) && !armor.includes(name);
const pickNames = expression => catalog.filter(name => excludeEquipment(name) && expression.test(name));
const pickAssets = expression => eligible.filter(asset => expression.test(asset.base));
const assetWeaponType = base => {
  const tokens = words(base);
  return ['sword', 'dagger', 'bow', 'staff', 'axe', 'hammer', 'spear'].find(type => tokens.includes(type));
};
const itemWeaponType = name => {
  const tokens = words(name);
  return ['sword', 'dagger', 'bow', 'staff', 'axe', 'hammer', 'spear'].find(type => tokens.includes(type));
};
const weaponCompatible = (name, base) => !itemWeaponType(name) || assetWeaponType(base) === itemWeaponType(name);
const armorSlot = name => {
  const n = name.toLowerCase();
  if (/helmet|helm|hat|hood|circlet|crown/.test(n)) return 'head';
  if (/boot|greave/.test(n)) return 'feet';
  if (/shield|guard|fortress|shell/.test(n)) return 'shield';
  if (/cloak|cape|robe|mantle|shroud|tunic|garb|veil|coat|vest/.test(n)) return 'cloth';
  return 'body';
};
const armorCompatible = (name, base) => {
  const slot = armorSlot(name), a = base.toLowerCase();
  if (slot === 'head') return /helmet|hat|hood|circlet|head/i.test(a);
  if (slot === 'feet') return /boots/i.test(a);
  if (slot === 'shield') return /shield|buckler/i.test(a);
  if (slot === 'cloth') return /shirt|cloak|robe|cape/i.test(a);
  return /chestplate|shirt|armor|plate/i.test(a);
};

assign(weapons, pickAssets(/Sword|Dagger|Knife|Bow|Staff|Wand|Axe|Cleaver|Hammer|Mace|Spear|Rapier|Javelin|Glaive|Maul|Club|Falx|Estoc|Claymore|Zweihander|Warhammer/i), 'weapon', weaponCompatible);
assign(armor, pickAssets(/Chestplate|Helmet|Hat|Hood|Boots|Shield|Buckler|Shirt|Pants|Ring|Necklace|Belt|Cloak|Robe|Pouch|Cape|Circlet|Underwear|Shorts|Mantle|Vest/i), 'armor', armorCompatible);
assign(pickNames(/potion|elixir|draught|tonic|serum|infusion/i), pickAssets(/TestTube|Potion|Alembic/i), 'potion');
assign(pickNames(/fish|carp|sardine|eel|snapper|minnow|koi|whale|unagi/i).filter(name => !/soup|sashimi/i.test(name)), pickAssets(/^Fish$/i), 'fish');
assign(pickNames(/meat|steak|roast|feast|banquet|platter|meal|soup|stew|broth|skewer|sashimi|dish/i), pickAssets(/Bread|Drumstick|Cauldron|Dumpling|Coffee/i), 'food', (name, base) => {
  const n = name.toLowerCase(), a = base.toLowerCase();
  if (/soup|stew|broth|feast|banquet|platter|meal|dish|infusion/.test(n)) return /cauldron|dumpling|coffee/i.test(a);
  if (/meat|steak|roast|skewer|sashimi/.test(n)) return /drumstick|bread/i.test(a);
  return /bread|drumstick|cauldron|dumpling|coffee/i.test(a);
});
assign(pickNames(/herb|leaf|root|moss|vine|petal|bloom|flower|rose|orchid|lotus|mushroom|seed|garlic/i), pickAssets(/Herb|Leaf|Flower|Rose|Mushroom|Tree|Twig|Log/i), 'plant', (name, base) => {
  const n = name.toLowerCase(), a = base.toLowerCase();
  if (/petal|bloom|flower|rose|orchid|lotus/.test(n)) return /flower|rose/i.test(a);
  if (/branch|wood|bark|tree|log/.test(n)) return /tree|twig|log/i.test(a);
  if (/leaf|vine/.test(n)) return /leaf|herb/i.test(a);
  return /herb|leaf|flower|rose|tree|twig|log/i.test(a);
});
assign(pickNames(/ore|metal|iron|copper|silver|gold|bronze|mythril|adamantium|titanium|palladium|quartz|crystal|gem|diamond|rock|stone|marble|limestone|obsidian/i), pickAssets(/MetalBars|Crystal|Diamond|Rock/i), 'mineral', (name, base) => {
  const n = name.toLowerCase(), a = base.toLowerCase();
  if (/iron|copper|silver|gold|bronze|mythril|adamantium|titanium|palladium|tin|ore/.test(n)) return /metalbars/i.test(a);
  if (/quartz|crystal|gem|diamond|pearl|ruby|sapphire|opal|jade/.test(n)) return /crystal|diamond/i.test(a);
  return /rock/i.test(a);
});
assign(pickNames(/bone|fang|claw|horn|hide|leather|fur|feather|scale|heart|eye|fat/i), pickAssets(/Skull|Feather|Eye|Blood|Track/i), 'creature', (name, base) => {
  const n = name.toLowerCase(), a = base.toLowerCase();
  if (/feather/.test(n)) return /feather/i.test(a);
  if (/eye/.test(n)) return /eye/i.test(a);
  if (/bone/.test(n)) return /skull/i.test(a);
  if (/track|footprint/.test(n)) return /track/i.test(a);
  return /blood|skull|track/i.test(a);
});
assign(pickNames(/wood|bark|branch|tree|log/i), pickAssets(/Log|Twig|Tree|Pine|Forest/i), 'wood', (name, base) => /log|twig|tree|pine|forest/i.test(base));
assign(pickNames(/scroll|fragment|truth|quill|ink|rune|orb|soul|magic|void|essence|relic/i), pickAssets(/Scroll|Book|CrystalBall|Star|MagicWand|Sparkles|Crystal|Eye|Note/i), 'magic', (name, base) => {
  const n = name.toLowerCase(), a = base.toLowerCase();
  if (/scroll|fragment|truth|quill|ink/.test(n)) return /scroll|book|note/i.test(a);
  if (/rune|orb|soul|magic|void|essence|relic/.test(n)) return /crystal|star|magicwand|eye/i.test(a);
  return false;
});

const missing = catalog.filter(name => !registry[name]);
const files = Object.values(registry).flatMap(value => typeof value === 'string' ? [value] : value);
const duplicates = files.filter((file, index) => files.indexOf(file) !== index);
if (duplicates.length) throw new Error(`Duplicate artwork assigned: ${[...new Set(duplicates)].join(', ')}`);

const js = `// One-to-one artwork assignments. A file is used for one catalog item only.\nconst ITEM_ART = ${JSON.stringify(registry, null, 2)};\nconst ASSET_ROOT = new URL("../assets/art/items/", import.meta.url).href;\n\nfunction normalizedName(item) {\n  return String(typeof item === "string" ? item : item?.name || "")\n    .replace(/\\s*\\+\\d+$/, "")\n    .replace(/^[A-S]-grade\\s+/i, "")\n    .replace(/[’‘]/g, "'")\n    .trim();\n}\n\nexport function resolveItemArtwork(item) {\n  const name = normalizedName(item);\n  return Object.hasOwn(ITEM_ART, name) ? ITEM_ART[name] : null;\n}\n\nfunction escapeAttribute(value) {\n  return String(value).replace(/[&<>\"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '\"': "&quot;", "'": "&#39;" })[ch]);\n}\n\nfunction renderImage(file, alt, className) {\n  return '<img class="item-art-image ' + className + '" src="' + ASSET_ROOT + file.split('/').map(encodeURIComponent).join('/') + '" alt="' + alt + '" loading="lazy" decoding="async">';\n}\n\nexport function renderItemArtwork(item, className = "") {\n  const rawName = typeof item === "string" ? item : item?.name || "Item";\n  const alt = escapeAttribute(rawName);\n  const safeClass = String(className).replace(/[^a-z0-9 _-]/gi, "").trim();\n  const artwork = resolveItemArtwork(item);\n  if (!artwork) return '<span class="item-art-fallback ' + safeClass + '" role="img" aria-label="' + alt + '">✦</span>';\n  if (Array.isArray(artwork)) return '<span class="item-art-pair ' + safeClass + '" role="img" aria-label="' + alt + '">' + artwork.map((file, index) => renderImage(file, rawName + ' dagger ' + (index + 1), 'item-art-pair-piece')).join('') + '</span>';\n  return renderImage(artwork, alt, safeClass);\n}\n\nif (typeof window !== "undefined") window.renderItemArtwork = renderItemArtwork;\n`;
const keepTierNames = js.replace('    .replace(/^[A-S]-grade\\s+/i, "")\n', '');
const robustLookup = keepTierNames.replace(
  '  return Object.hasOwn(ITEM_ART, name) ? ITEM_ART[name] : null;',
  '  if (Object.hasOwn(ITEM_ART, name)) return ITEM_ART[name];\n  const tierless = name.replace(/^[A-S]-grade\\s+/i, "");\n  if (Object.hasOwn(ITEM_ART, tierless)) return ITEM_ART[tierless];\n  const key = Object.keys(ITEM_ART).find(candidate => candidate.toLocaleLowerCase() === tierless.toLocaleLowerCase());\n  return key ? ITEM_ART[key] : null;'
);
const safePairAlt = robustLookup.replace(
  "renderImage(file, rawName + ' dagger ' + (index + 1), 'item-art-pair-piece')",
  "renderImage(file, escapeAttribute(rawName + ' dagger ' + (index + 1)), 'item-art-pair-piece')"
);
fs.writeFileSync('js/item-art.js', safePairAlt);
fs.writeFileSync('assets/art/items/ITEMS_NEEDING_ART.txt', `Items still using the star fallback (${missing.length}):\n\n${missing.map(name => `- ${name}`).join('\n')}\n`);
const groups = [
  ['Weapons', missing.filter(name => weapons.includes(name))],
  ['Armor', missing.filter(name => armor.includes(name))],
  ['Potions and food', missing.filter(name => !weapons.includes(name) && !armor.includes(name) && /potion|elixir|draught|tonic|serum|infusion|meat|steak|roast|feast|banquet|platter|meal|soup|stew|broth|skewer|sashimi|dish/i.test(name))],
  ['Materials, creatures, and quest items', missing.filter(name => !weapons.includes(name) && !armor.includes(name) && !/potion|elixir|draught|tonic|serum|infusion|meat|steak|roast|feast|banquet|platter|meal|soup|stew|broth|skewer|sashimi|dish/i.test(name))]
];
const markdown = [
  '# Items still using the star fallback',
  '',
  `**${missing.length} of ${catalog.length} catalog items** still need compatible, unique artwork. Each image assigned so far is used by one catalog item only.`,
  '',
  ...groups.flatMap(([heading, entries]) => [`## ${heading} (${entries.length})`, '', ...(entries.length ? entries.map(name => `- ${name}`) : ['- None']), '']),
  '## Sourcing plan',
  '',
  'The first candidate is [Larchrow’s 239 RPG Item Icons](https://larchrow.itch.io/larchrow-rpg-item-icons). Its creator lists distinct weapons, armor, potions, food, materials, magic and miscellaneous icons; says the set uses no generative AI; and permits use in commercial and non-commercial games. The pack license prohibits reselling or redistributing the assets as a standalone pack, so keep the files embedded in the game and retain the license/credit details.',
  '',
  'After adding a pack, match the missing names to the closest correct item type, keep every source file assigned once, and regenerate this report. For any remaining fantasy-specific names, source a second no-AI pack with an explicit game-use license or commission original icons; do not reuse a generic icon to fill the gap.',
  ''
].join('\n');
fs.writeFileSync('assets/art/items/ITEMS_NEEDING_ART.md', markdown);
console.log(`Registry: ${Object.keys(registry).length}/${catalog.length}; unresolved ${missing.length}; duplicate files ${duplicates.length}`);
