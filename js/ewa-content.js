// Dialogue is deliberately separate from the Guide UI so future voice lines can
// attach to stable IDs while this text remains the subtitle source.
export const EWA_CATEGORIES = [
  { id: "world", label: "The World", icon: "✦", topics: ["realms", "continents", "kingdoms", "locations", "exploration"] },
  { id: "character", label: "Your Character", icon: "♙", topics: ["profile", "attributes", "levels", "ranks", "professions", "progression"] },
  { id: "adventures", label: "Adventures", icon: "⚔", topics: ["quests", "hunting", "battles", "bosses", "raids", "parties"] },
  { id: "craft", label: "Craft and Trade", icon: "⌂", topics: ["gathering", "inventory", "crafting", "market", "trading"] },
  { id: "powers", label: "Greater Powers", icon: "✧", topics: ["deities", "faith", "blessings", "skills", "ascension"] },
  { id: "living", label: "The Living World", icon: "❖", topics: ["npcs", "factions", "companions", "roleplay", "social"] },
  { id: "essentials", label: "The Essentials", icon: "☼", topics: ["overview", "navigation", "notifications", "tips"] },
];

const topicLabels = {
  realms: "The Realms", continents: "Continents", kingdoms: "Kingdoms", locations: "Locations", exploration: "Exploring the World",
  profile: "Character Profile", attributes: "Attributes and Statistics", levels: "Levels and Experience", ranks: "Ranks", professions: "Professions", progression: "Character Progression",
  quests: "Quests", hunting: "Hunting", battles: "Battles", bosses: "Boss Encounters", raids: "Boss Raids", parties: "Parties and Group Activities",
  gathering: "Gathering Materials", inventory: "Inventory", crafting: "Crafting", market: "The Marketplace", trading: "Buying, Selling and Trading",
  deities: "Deities", faith: "Faith", blessings: "Blessings", skills: "Skills", ascension: "Ascension",
  npcs: "NPCs", factions: "Factions", companions: "Companions", roleplay: "Roleplay", social: "Social Interactions",
  overview: "Dashboard Overview", navigation: "Navigating the Interface", notifications: "Notifications", tips: "A Few Useful Tips",
};

const entries = {
  realms: { pose: "thoughtful", text: "The realm is broad, and its stories are still being written. Your map is the best place to see the lands currently open to you." },
  continents: { pose: "thoughtful", text: "Continents give the world its great shape. Your present home is on {continent}; the World Map shows the other regions and routes that are available." },
  kingdoms: { pose: "explaining", text: "You began in {kingdom}. That choice is recorded as your starting kingdom and location; the world map can show you where your next journey leads." },
  locations: { pose: "explaining", text: "Your current location is {location}. The Map panel shows places to visit, while travel routes tell you the cost and time before you depart." },
  exploration: { pose: "travelling", text: "When you are ready to roam, open World Map, choose an available destination and review its travel details. Travel time passes in the world; you can follow it in the travel display." },
  profile: { pose: "master", text: "Your Character panel holds the details that define {name}: identity, class, race, deity and the choices you have made along the way." },
  attributes: { pose: "explaining", text: "Strength, intelligence, defence and dexterity shape your character. Unspent stat points can be assigned from the Character panel." },
  levels: { pose: "explaining", text: "Experience moves you toward another level. Your current record shows level {level} and rank {rank}; battles and other supported activities can advance your journey." },
  ranks: { pose: "thoughtful", text: "Ranks mark a longer climb beyond ordinary levels. You are currently {rank}; the Skills and Character panels show parts of the progression available to you." },
  professions: { pose: "explaining", variants: [
    { when: { profession: "none" }, text: "You have not chosen a profession yet. When you do, the Profession panel will guide your gathering work and profession experience." },
    { when: { profession: "set" }, text: "Your profession is {profession}, with {professionXp} profession experience recorded. The Profession panel is where you continue that craft." },
  ] },
  progression: { pose: "thoughtful", text: "Your progress is reflected in your level, rank, experience, skills and choices. I will keep my advice grounded in what your character has actually recorded." },
  quests: { pose: "explaining", text: "The Quest Board gathers the quests available to you. Read each objective and its reward before you set out; completed work is tracked by the game." },
  hunting: { pose: "travelling", text: "Hunting begins from the Battle panel. Pick an available zone and encounter, then use the battle controls to face its creatures. I will not claim a hunt you have not recorded." },
  battles: { pose: "explaining", text: "The Battle panel offers encounters and battle actions. Watch your health and mana, and choose skills you can afford before committing to an attack." },
  bosses: { pose: "thoughtful", text: "Boss encounters are found through the battle and raid areas when available. Check the encounter details and your party's readiness before starting." },
  raids: { pose: "explaining", text: "Boss Raids let a party face a stronger foe together. In Battle, open the Boss Raid tab to create a party or join one with its code; the game shows the current requirements there." },
  parties: { pose: "explaining", text: "Group play is organised from the Boss Raid tab inside Battle. You can create a party as its leader or join one with its code, then see who is ready before the encounter." },
  gathering: { pose: "travelling", text: "Gathering is tied to your profession and the locations available in the world. Check the Profession panel for its current actions and requirements." },
  inventory: { pose: "master", text: "Your Inventory panel holds the items your character has collected. Equipment, materials and consumables each serve different purposes; use the panel controls to manage them." },
  crafting: { pose: "explaining", text: "Crafting lets you work with materials through the Crafting panel. Available recipes and requirements are shown there, so you can see what you need before making an item." },
  market: { pose: "explaining", text: "The Marketplace is where player listings are browsed. Review an item's details and price carefully before buying or listing your own goods." },
  trading: { pose: "master", text: "Player trades are handled through the trade controls when another player is available. Review the offered items and confirm each exchange deliberately." },
  deities: { pose: "magical", text: "You chose {deity} as your deity. The Shrine panel explains the worship and faith features currently available to your character." },
  faith: { pose: "magical", variants: [
    { when: { faithMin: 1 }, text: "Your faith is recorded at level {faithLevel}. The Shrine panel shows the faith options available to you." },
    { when: { faithMax: 0 }, text: "Your faith level is currently {faithLevel}. The Shrine panel explains how worship works in the realm." },
  ] },
  blessings: { pose: "magical", text: "Your deity's blessing is recorded as {blessing}. Its description is shown with your character and in the Shrine panel; I will leave the precise effect to the game's own details." },
  skills: { pose: "explaining", text: "The Skills panel shows your available abilities and their requirements. Some skills depend on your rank or stance, so check the details before battle." },
  ascension: { pose: "magical", text: "Ascension advances your rank when its requirements are met. Your current rank is {rank}; the Character and Skills panels show your recorded progress." },
  npcs: { pose: "master", text: "NPCs can be found in locations across the realm. Their available interactions depend on where you are and what that part of the world supports." },
  factions: { pose: "thoughtful", text: "Factions offer a place to discover allegiances and related quests. The Faction panel shows the options currently open to your character." },
  companions: { pose: "master", text: "Companions can provide bonuses and company. The Companion panel shows whether this feature is unlocked for your current rank and what companions are available." },
  roleplay: { pose: "thoughtful", text: "RP Chat lets you speak with others in your current location. Choose your words as carefully as you choose your road; the realm is shared by its players." },
  social: { pose: "explaining", text: "The game includes player chat, parties and trades. Use each panel's controls to see who is available and what actions are supported." },
  overview: { pose: "master", text: "Overview gathers a quick view of your rank, level, gold, health, mana and location, alongside current world and quest information." },
  navigation: { pose: "explaining", text: "Use the sidebar to move between dashboard panels. On a phone, the menu button opens it; selecting a panel closes the menu and takes you there." },
  notifications: { pose: "master", text: "The bell in the header opens your notifications. Unread notices appear there when the game has something to tell you." },
  tips: { pose: "thoughtful", text: "Take a moment to read a panel's requirements before acting. Your progress is saved as you play, and you can return to the Guide whenever you need a reminder." },
};

export function ewaTopicLabel(id) { return topicLabels[id] || "Guide Topic"; }

export function getEwaTopics() {
  return EWA_CATEGORIES.flatMap(category => category.topics.map(topic => ({
    id: topic,
    categoryId: category.id,
    categoryLabel: category.label,
    title: ewaTopicLabel(topic),
    ...entries[topic],
  })).filter(entry => entry.text || entry.variants?.length));
}

function contextMatches(when, character = {}) {
  const hasProfession = Boolean(character.profession && character.profession !== "none");
  if (when.profession === "none" && hasProfession) return false;
  if (when.profession === "set" && !hasProfession) return false;
  if (typeof when.faithMin === "number" && (character.faithLevel || 0) < when.faithMin) return false;
  if (typeof when.faithMax === "number" && (character.faithLevel || 0) > when.faithMax) return false;
  return true;
}

export function getEwaDialogue(topicId, character = {}) {
  const entry = entries[topicId] || entries.overview;
  const variant = entry.variants?.find(item => contextMatches(item.when || {}, character));
  const template = variant?.text || entry.text || "I do not have a note for that path yet. Ask me about another part of the realm.";
  const values = {
    name: character.name || "traveller",
    kingdom: character.kingdom || "your chosen kingdom",
    continent: character.continent || "your continent",
    location: character.location || character.kingdom || "your current location",
    level: Number.isFinite(character.level) ? character.level : 1,
    rank: character.rank || "Wanderer",
    profession: typeof character.profession === "string" ? character.profession : (character.profession?.name || "your profession"),
    professionXp: Number.isFinite(character.professionXp) ? character.professionXp : 0,
    deity: character.deity || "your chosen deity",
    faithLevel: Number.isFinite(character.faithLevel) ? character.faithLevel : 0,
    blessing: character.blessing || "your recorded blessing",
  };
  const text = template.replace(/\{([a-zA-Z]+)\}/g, (_, key) => String(values[key] ?? ""));
  return { id: topicId, title: ewaTopicLabel(topicId), pose: entry.pose || "master", text, subtitleText: text, audioRef: null };
}

export const INTRODUCTION_LINES = [
  {
    pose: "welcoming",
    text: "I am Ẹwà, keeper of old paths and companion to those who are finding their way. And you are {name}, newly arrived in {kingdom}. The realm has already begun to take note of you.",
  },
  {
    pose: "explaining",
    text: "There is room here for a great many kinds of story: a map to explore, a craft to master, companions to meet, and dangers worth facing. You need not discover it all in a single night.",
  },
  {
    pose: "travelling",
    text: "Your first home is on {continent}, at {kingdom}. When you are ready, the World Map will show your routes. The Quest Board and the other panels will reveal more as you wander.",
  },
  {
    pose: "welcoming",
    text: "I will be close at hand if the paths grow tangled. Come find me in the Guide whenever you need a little direction—or simply a second opinion. Shall we see what awaits?",
  },
];

export function getIntroLine(index, character = {}) {
  const line = INTRODUCTION_LINES[index] || INTRODUCTION_LINES[0];
  const values = {
    name: character.name || "traveller",
    kingdom: character.kingdom || "your new home",
    continent: character.continent || "this continent",
  };
  const text = line.text.replace(/\{([a-zA-Z]+)\}/g, (_, key) => String(values[key] ?? ""));
  return { id: `intro-${index + 1}`, categoryId: "introduction", subtopicId: `scene-${index + 1}`, pose: line.pose, text, subtitleText: text, audioRef: null };
}
