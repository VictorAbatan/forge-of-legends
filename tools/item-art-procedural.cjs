const fs = require('node:fs');
const path = require('node:path');

const escapeXml = value => String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[ch]);
const hashName = name => [...name].reduce((hash, char) => (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0, 7);

function createItemArtwork(name, family, weapon, armorSlot) {
  const hash = hashName(name), variant = hash % 7, hue = hash % 3;
  const stroke = '#f2ca72', secondary = ['#d59c42', '#e4b856', '#bf893d'][hue];
  const line = `fill="none" stroke="${stroke}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"`;
  const sparkle = `<path d="M32 8v5m0 38v5M8 32h5m38 0h5" ${line}/><circle cx="32" cy="32" r="2.2" fill="${secondary}"/>`;
  let art = '';
  if (family === 'weapon') {
    if (weapon === 'bow') art = `<path d="M17 9Q53 32 17 55M18 10V54M18 32H48M42 26L49 32L42 38" ${line}/>`;
    else if (weapon === 'axe') art = `<path d="M18 52L43 15M35 15Q56 13 52 31Q47 35 35 31Z" ${line}/>`;
    else if (weapon === 'hammer') art = `<path d="M20 50L42 19M24 13L49 17L45 29L21 25Z" ${line}/>`;
    else if (weapon === 'staff') art = `<path d="M22 54L42 15M35 14Q40 6 47 13Q53 20 43 25Q34 23 35 14Z" ${line}/>`;
    else if (weapon === 'spear') art = `<path d="M21 55L43 13M34 20L48 10L46 28Z" ${line}/>`;
    else art = `<path d="M32 8L37 27L49 46L32 41L15 46L27 27Z M32 41V55M25 49H39" ${line}/>`;
  } else if (family === 'armor') {
    if (armorSlot === 'head') art = `<path d="M17 45Q18 16 32 12Q47 17 47 45L40 43L36 50L28 50L24 43Z M21 35H43M27 49L25 56M37 49L39 56" ${line}/>`;
    else if (armorSlot === 'feet') art = `<path d="M24 12V36Q21 44 14 48V54H37V48Q32 42 34 33L38 17M24 33L39 30M24 41L34 40" ${line}/>`;
    else if (armorSlot === 'shield') art = `<path d="M32 8L50 16V30Q46 46 32 55Q18 46 14 30V16Z M32 13V49M19 27H45" ${line}/>`;
    else if (armorSlot === 'cloth') art = `<path d="M22 12L32 18L42 12L50 25L43 28L46 52H18L21 28L14 25Z M24 28L27 50M40 28L37 50" ${line}/>`;
    else art = `<path d="M23 12L32 18L41 12L50 20L45 29L43 52H21L19 29L14 20Z M23 27L32 34L41 27M32 34V52" ${line}/>`;
    art += `<path d="M27 23L32 27L37 23" ${line}/>`;
  } else if (family === 'potion') {
    art = `<path d="M26 10H38M28 10V20L20 28V49Q20 54 25 54H39Q44 54 44 49V28L36 20V10M21 38Q32 34 43 38M26 20H38" ${line}/><path d="M25 44Q32 41 39 44" fill="none" stroke="${secondary}" stroke-width="3"/>`;
  } else if (family === 'fish') {
    art = `<path d="M12 32Q24 14 43 27L53 18V46L43 37Q24 50 12 32ZM20 29L15 22M20 35L15 42M39 28L34 22M39 36L34 42" ${line}/><circle cx="25" cy="30" r="1.8" fill="${stroke}"/>`;
  } else if (family === 'food') {
    if (/skewer/i.test(name)) art = `<path d="M15 48L48 15M19 44L25 50M28 35L35 42M37 26L44 33" ${line}/><circle cx="20" cy="43" r="4" ${line}/><circle cx="31" cy="32" r="4" ${line}/><circle cx="42" cy="21" r="4" ${line}/>`;
    else if (/meat|steak|roast|venison/i.test(name)) art = `<path d="M20 24Q27 14 39 20Q52 27 43 39Q34 51 22 42Q12 35 20 24ZM40 39L49 45M47 43L52 47M26 25Q33 22 38 27" ${line}/>`;
    else art = `<path d="M13 34H51Q48 51 32 53Q16 51 13 34ZM18 28Q32 20 46 28M20 35Q32 44 44 35M25 18L23 12M38 18L41 12" ${line}/>`;
  } else if (family === 'plant') {
    if (/mushroom|toad/i.test(name)) art = `<path d="M15 30Q16 15 32 14Q48 15 49 30Q40 34 32 30Q24 35 15 30ZM28 31L25 50H39L36 31M24 50H40" ${line}/>`;
    else if (/fruit|berry|apple|pear|melon|grape|fig/i.test(name)) art = `<path d="M32 22Q24 17 19 25Q13 38 23 49Q29 54 32 49Q36 54 42 49Q52 37 45 25Q39 17 32 22ZM32 21Q31 14 38 11M33 17Q41 12 45 16Q40 21 33 17Z" ${line}/>`;
    else if (/flower|petal|bloom|orchid|lotus|rose/i.test(name)) art = `<path d="M32 27Q22 24 26 16Q32 10 37 20Q44 12 48 20Q49 28 38 31Q50 36 44 43Q37 47 33 36Q28 48 21 43Q17 36 28 31Q16 30 19 22Q23 17 32 27ZM32 36V54M32 46L24 42M32 48L41 43" ${line}/>`;
    else art = `<path d="M17 47Q21 22 45 14Q43 39 19 48ZM20 46L43 19M27 39L23 31M35 31L31 24M31 36L39 37" ${line}/>`;
  } else if (family === 'mineral') {
    if (/metal|iron|copper|silver|gold|bronze|mythril|adamantium|titanium|palladium|ingot/i.test(name)) art = `<path d="M17 24L25 17H43L50 24L46 45L39 50H22L15 43Z M17 24H50M22 44H46M25 17L22 24" ${line}/>`;
    else art = `<path d="M18 45L17 29L26 15L38 12L49 25L46 42L35 51L23 49Z M17 29L33 32L49 25M33 32L35 51M26 15L33 32M33 32L46 42" ${line}/>`;
  } else if (family === 'creature') {
    if (/feather/i.test(name)) art = `<path d="M17 51Q15 23 47 12Q46 42 17 51ZM18 50L42 19M25 42L22 33M32 34L29 26M38 27L36 20" ${line}/>`;
    else if (/heart/i.test(name)) art = `<path d="M32 50L17 35Q10 26 19 20Q26 16 32 25Q39 15 47 21Q54 28 47 36Z M24 28L28 33L33 29L38 36" ${line}/>`;
    else if (/bone|fang|tooth|horn|claw/i.test(name)) art = `<path d="M22 16Q27 11 31 18L38 36Q43 42 48 47Q52 52 47 54Q43 55 39 50L31 43L25 28Q18 24 19 19Q20 16 22 16Z M25 27L37 39" ${line}/>`;
    else art = `<path d="M32 11L47 20L44 40L32 53L20 40L17 21Z M23 27Q32 18 41 27M24 37Q32 42 40 37" ${line}/>`;
  } else if (family === 'wood') {
    art = `<path d="M14 24Q32 15 50 24V43Q32 52 14 43Z M14 24Q32 33 50 24M14 43Q32 34 50 43M23 22V46M40 22V46M29 27Q36 29 32 34" ${line}/>`;
  } else if (family === 'magic') {
    if (/scroll|fragment|truth|quill|ink/i.test(name)) art = `<path d="M20 13H44Q40 18 45 22Q40 27 45 31V50H20Q24 45 19 41Q24 36 19 32V17Q19 14 20 13ZM26 25H39M26 32H38M26 39H35" ${line}/>`;
    else if (/tear|dew|water/i.test(name)) art = `<path d="M32 10Q17 28 18 38Q19 52 32 53Q45 52 46 38Q47 28 32 10ZM25 38Q26 46 33 47" ${line}/>`;
    else art = `<path d="M32 8L38 24L53 32L38 39L32 56L25 39L10 32L25 24Z M32 18V46M18 32H46" ${line}/>`;
  } else {
    art = `<path d="M20 22L32 14L44 22V43L32 51L20 43Z M20 22L32 30L44 22M32 30V51" ${line}/>`;
  }
  const marks = variant % 2 ? `<path d="M${14 + variant} ${13 + hue}l3 3m${31 - variant} 35l3 3" ${line}/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="${escapeXml(name)}"><g ${line}>${art}${sparkle}${marks}</g></svg>`;
}

function writeUnmappedArtwork(catalog, registry, used, root, familyFor, weaponType, armorSlot) {
  const generatedDirectory = path.join(root, 'generated');
  fs.mkdirSync(generatedDirectory, { recursive: true });
  for (const name of catalog.filter(item => !registry[item])) {
    const hash = hashName(name);
    const filename = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-' + hash.toString(16) + '.svg';
    const file = `generated/${filename}`;
    fs.writeFileSync(path.join(generatedDirectory, filename), createItemArtwork(name, familyFor(name), weaponType(name), armorSlot(name)));
    registry[name] = file;
    used.add(file);
  }
}

module.exports = { writeUnmappedArtwork };
