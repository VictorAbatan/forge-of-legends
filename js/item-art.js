// One-to-one artwork assignments. A file is used for one catalog item only.
const ITEM_ART = {
  "Twin Daggers": [
    "comigo/Dagger.png",
    "gosbell/600x600_0040_Dagger.png"
  ],
  "Rusted Greatsword": "comigo/Sword-1.png",
  "Crude Bow": "comigo/Bow.png",
  "Iron Dagger": "comigo/Dagger_Fancy.png",
  "Apprentice Wand": "comigo/Staff.png",
  "Shortblade": "comigo/Sword.png",
  "Bone Mace": "comigo/Mace.png",
  "Hunter Knife": "comigo/Knife.png",
  "Quartz Rod": "gosbell/600x1200_0019_Staffsling.png",
  "Tin Blade": "comigo/Sword_Fancy.png",
  "Feather Knife": "gosbell/600x600_0026_Knife.png",
  "Obsidian Greatsword": "gosbell/600x1200_0002_Zweihander.png",
  "Longbow": "gosbell/600x1200_0013_Longbow.png",
  "Warhammer": "gosbell/600x1200_0006_Maul.png",
  "Bronze Blade": "gosbell/600x1200_0012_Longsword.png",
  "Hunter Bow": "gosbell/600x1200_0021_Crossbow.png",
  "Spiked Mace": "gosbell/600x1200_0009_Warhammer.png",
  "Silver Greatsword": "gosbell/600x600_0044_Sword.png",
  "War Maul": "gosbell/600x600_0035_Hammer.png",
  "Bronze Cleaver": "comigo/Axe.png",
  "Warbreaker": "gosbell/600x600_0037_Mace.png",
  "Star Lance": "gosbell/600x1200_0016_Javelin.png",
  "Realm Cleaver": "comigo/Axe_Fancy.png",
  "Shadow-Strike": "comigo/BowAndArrow.png",
  "Void-Steel": "comigo/Cleaver.png",
  "Crack": "comigo/Greathammer.png",
  "Divine Fall": "comigo/Greathammer_Fancy.png",
  "Holy Relic": "comigo/MagicWand.png",
  "BeastFang": "comigo/Rapier.png",
  "Scion": "comigo/Rapier_Fancy.png",
  "Abjuration": "gosbell/600x1200_0000_Greataxe.png",
  "Genesis": "gosbell/600x1200_0003_Pickaxe.png",
  "Longinus": "gosbell/600x1200_0004_Falx.png",
  "Jingu Bang": "gosbell/600x1200_0008_Greatclub.png",
  "Ragnarok": "gosbell/600x1200_0010_Estoc.png",
  "Godslayer": "gosbell/600x1200_0011_Claymore.png",
  "Durandal": "gosbell/600x1200_0022_Glaive.png",
  "Excalibur": "gosbell/600x1200_0025_Swordstaff.png",
  "Bane": "gosbell/600x1200_0026_Quarterstaff.png",
  "Judgment": "gosbell/600x1200_0027_Spear.png",
  "Realm-Bound Tunic": "comigo/Shirt.png",
  "Iron Plate": "comigo/Chestplate.png",
  "Marble Guard": "comigo/Buckler.png",
  "Silver Guard": "comigo/Heatshield.png",
  "Bone Fortress": "comigo/Shield.png",
  "Arcane Shell": "comigo/TowerShield.png",
  "Vasto-Shell": "gosbell/600x600_0014_TowerShield.png",
  "Worldshell": "gosbell/600x600_0015_Buckler.png",
  "Minor HP Potion": "gosbell/600x600_0045_Potion.png",
  "Standard HP Potion": "comigo/Alembic.png",
  "Greater HP Potion": "comigo/TestTube_01.png",
  "Minor Mana Potion": "comigo/TestTube_02.png",
  "Standard Mana Potion": "comigo/TestTube_03.png",
  "Roasted Carp": "comigo/Fish.png",
  "Grilled Meat Skewer": "comigo/Drumstick.png",
  "Spiced Steak": "comigo/Drumstick_Bitten.png",
  "Hunter's Feast": "comigo/Cauldron.png",
  "Dragonfire Roast": "comigo/Bread.png",
  "Eden Banquet": "comigo/Coffee.png",
  "Herb Fish Soup": "comigo/Dumpling_Manti.png",
  "Glow Stew": "comigo/Dumpling_Pelmen.png",
  "Mystic Broth": "comigo/Dumpling_Varenik.png",
  "Bloom Petals": "comigo/Flower.png",
  "Bitter Root": "comigo/Herb_01.png",
  "Lotus": "comigo/Rose.png",
  "Spirit Herb": "comigo/Herb_02.png",
  "Jade Vine": "comigo/Herb_03.png",
  "Ghost Root": "comigo/Leaf.png",
  "Crimson Toad Moss": "comigo/Log.png",
  "Herb": "comigo/Logs.png",
  "Garlic": "comigo/Tree.png",
  "Goldroot": "comigo/Twig.png",
  "Crystal Splash Meal": "comigo/Crystal.png",
  "Obsidian": "comigo/Rock.png",
  "Quartz": "comigo/CrystalBall.png",
  "Crystal Berries": "comigo/Diamond.png",
  "Ironbody Stew": "comigo/MetalBars.png",
  "Limestone": "gosbell/600x600_0004_Rock.png",
  "Eye of All-knowing": "comigo/Eye_Closed.png",
  "Feathers": "comigo/Feather.png",
  "The Void-Eye": "comigo/Eye_Open.png",
  "Frosthide Meal": "comigo/Blood.png",
  "Bone Fragments": "comigo/Skull.png",
  "Tough Hide": "comigo/Track.png",
  "Ancient Scroll Fragments": "comigo/Scroll_Open.png",
  "Void Orchid": "comigo/Star.png",
  "Orb of Silence": "comigo/Star_Puff.png",
  "Branch of Soul Tree": "gosbell/600x1200_0007_Morningstar.png",
  "Truths": "comigo/Book_Closed.png",
  "Verdict Quill": "comigo/Book_Open.png"
};
const ASSET_ROOT = new URL("../assets/art/items/", import.meta.url).href;

function normalizedName(item) {
  return String(typeof item === "string" ? item : item?.name || "")
    .replace(/\s*\+\d+$/, "")
    .replace(/[’‘]/g, "'")
    .trim();
}

export function resolveItemArtwork(item) {
  const name = normalizedName(item);
  if (Object.hasOwn(ITEM_ART, name)) return ITEM_ART[name];
  const tierless = name.replace(/^[A-S]-grade\s+/i, "");
  if (Object.hasOwn(ITEM_ART, tierless)) return ITEM_ART[tierless];
  const key = Object.keys(ITEM_ART).find(candidate => candidate.toLocaleLowerCase() === tierless.toLocaleLowerCase());
  return key ? ITEM_ART[key] : null;
}

function escapeAttribute(value) {
  return String(value).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
}

function renderImage(file, alt, className) {
  return '<img class="item-art-image ' + className + '" src="' + ASSET_ROOT + file.split('/').map(encodeURIComponent).join('/') + '" alt="' + alt + '" loading="lazy" decoding="async">';
}

export function renderItemArtwork(item, className = "") {
  const rawName = typeof item === "string" ? item : item?.name || "Item";
  const alt = escapeAttribute(rawName);
  const safeClass = String(className).replace(/[^a-z0-9 _-]/gi, "").trim();
  const artwork = resolveItemArtwork(item);
  if (!artwork) return '<span class="item-art-fallback ' + safeClass + '" role="img" aria-label="' + alt + '">✦</span>';
  if (Array.isArray(artwork)) return '<span class="item-art-pair ' + safeClass + '" role="img" aria-label="' + alt + '">' + artwork.map((file, index) => renderImage(file, escapeAttribute(rawName + ' dagger ' + (index + 1)), 'item-art-pair-piece')).join('') + '</span>';
  return renderImage(artwork, alt, safeClass);
}

if (typeof window !== "undefined") window.renderItemArtwork = renderItemArtwork;
