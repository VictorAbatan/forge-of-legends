const DEFAULTS = { master: 0.82, music: 0.38, ambience: 0.2, effects: 0.42, muted: false };
const SETTINGS_KEY = 'fol-audio-v1';

const TRACKS = {
  main: 'music/1. Main theme (Peace of a Journey).wav',
  town: 'music/1. Main theme (Peace of a Journey).wav',
  exploration: 'music/3. Exploration Theme (Off the Horizon).wav',
  dungeon: 'music/4. Dungeon Theme (Unknown Echoes).wav',
  combat: 'music/5. Normal Battle Theme (Familiar Obstacles).wav',
  boss: 'music/6. Boss Battle Theme (Great Conquerors).wav',
  emotional: 'music/7. Emotional Theme (Sentimental Wishes).wav',
  deity: 'music/daydream_of_a deityMP3.mp3',
  pub: 'music/deuslower-medieval-citytavern-ambient-235876.mp3'
};

const AMBIENCE = {
  forest: 'ambience/loops/forest_day.ogg',
  cave: 'ambience/loops/cave_drips.ogg',
  storm: 'ambience/loops/thunderstorm.ogg'
};

const SFX = {
  click: 'sfx/vol1/07_UI/click.ogg', tab: 'sfx/vol1/07_UI/tab.ogg',
  open: 'sfx/vol1/07_UI/open.ogg', close: 'sfx/vol1/07_UI/close.ogg', error: 'sfx/vol1/07_UI/error.ogg',
  confirm: 'sfx/vol2/07_UI_Extra/confirm.ogg', cancel: 'sfx/vol2/07_UI_Extra/cancel.ogg',
  fail: 'sfx/vol2/07_UI_Extra/purchase_fail.ogg', notify: 'sfx/vol2/07_UI_Extra/notification.ogg',
  achievement: 'sfx/vol2/07_UI_Extra/achievement.ogg', quest: 'sfx/vol2/07_UI_Extra/quest_accept.ogg',
  questDone: 'sfx/vol2/07_UI_Extra/quest_complete.ogg',
  hit: 'sfx/vol1/01_Combat/hit.ogg', crit: 'sfx/vol1/01_Combat/crit.ogg',
  dodge: 'sfx/vol1/01_Combat/dodge.ogg', heal: 'sfx/vol1/01_Combat/heal.ogg',
  magic: 'sfx/vol1/01_Combat/magic.ogg', sword: 'sfx/vol1/01_Combat/sword.ogg',
  dagger: 'sfx/vol1/01_Combat/dagger.ogg', arrow: 'sfx/vol1/01_Combat/arrow.ogg',
  victory: 'sfx/vol1/01_Combat/victory.ogg', retreat: 'sfx/vol1/01_Combat/retreat.ogg',
  monster: 'sfx/vol1/03_Monsters/beast_atk.ogg', monsterDie: 'sfx/vol1/03_Monsters/monster_die.ogg', dragon: 'sfx/vol1/03_Monsters/dragon_atk.ogg',
  beast: 'sfx/vol1/03_Monsters/beast_atk.ogg', undead: 'sfx/vol1/03_Monsters/undead_atk.ogg',
  potion: 'sfx/vol2/05_Items_Use/potion_drink.ogg', pickup: 'sfx/vol2/05_Items_Use/item_pickup.ogg',
  drop: 'sfx/vol2/05_Items_Use/item_drop.ogg', equip: 'sfx/vol2/03_Movement_Body/armor_equip.ogg',
  food: 'sfx/vol2/05_Items_Use/eat_food.ogg', map: 'sfx/vol2/05_Items_Use/map_open.ogg',
  buy: 'sfx/vol1/06_Town_Shop_Pets/buy.ogg', sell: 'sfx/vol1/06_Town_Shop_Pets/sell.ogg',
  coins: 'sfx/vol1/06_Town_Shop_Pets/coins.ogg', anvil: 'sfx/vol1/05_Items_Crafting/anvil.ogg',
  refine: 'sfx/vol1/05_Items_Crafting/refine.ogg', craftFail: 'sfx/vol1/05_Items_Crafting/refine_fail.ogg',
  shrine: 'sfx/vol1/06_Town_Shop_Pets/shrine.ogg', pet: 'sfx/vol1/06_Town_Shop_Pets/pet_pull.ogg',
  door: 'sfx/vol2/04_Dungeon_World/door_wood_open.ogg', birds: 'sfx/vol2/06_Nature/birds_takeoff.ogg',
  wind: 'ambience/transitions/wind_gust.ogg', level: 'music/cues/Level Up & Quest Completed - Succesful Tromebone.wav',
  defeat: 'music/cues/Death Sounds - Failed Steps.wav'
};

function localAsset(file) { return new URL(`../assets/audio/${file}`, import.meta.url).href; }
function clamp(value) { return Math.min(1, Math.max(0, Number(value) || 0)); }

class CrossfadeBus {
  constructor(category) {
    this.category = category;
    this.current = null;
    this.outgoing = null;
    this.token = 0;
  }
  set(file, baseVolume, duration = 1800) {
    const volume = clamp(baseVolume) * effectiveMaster();
    if (this.current?.file === file) {
      this.current.baseVolume = baseVolume;
      if (!document.hidden && this.current.audio.paused && unlocked) this.current.audio.play().catch(() => {});
      this.current.audio.volume = volume;
      return;
    }
    const token = ++this.token;
    if (this.outgoing) { this.outgoing.audio.pause(); this.outgoing = null; }
    const previous = this.current;
    if (!file) {
      this.current = null;
      if (previous) this.fade(previous, previous.audio.volume, 0, duration, token, true);
      return;
    }
    const audio = new Audio(localAsset(file));
    audio.loop = true;
    audio.preload = 'none';
    audio.volume = 0;
    const next = { file, audio, baseVolume };
    audio.play().then(() => {
      if (token !== this.token) { audio.pause(); return; }
      this.current = next;
      if (previous && previous.audio !== audio) {
        this.outgoing = previous;
        this.fade(previous, previous.audio.volume, 0, duration, token, true);
      }
      this.fade(next, 0, volume, duration, token, false);
    }).catch(() => {
      if (token === this.token) this.current = previous;
      audio.pause();
    });
  }
  fade(slot, from, to, duration, token, stopAtEnd) {
    const start = performance.now();
    const tick = now => {
      if (token !== this.token || document.hidden) return;
      const progress = Math.min(1, (now - start) / Math.max(1, duration));
      const desired = from + (to - from) * progress;
      slot.audio.volume = clamp(desired * (slot === this.current ? effectiveMaster() / Math.max(effectiveMaster(), 0.0001) : 1));
      if (progress < 1) requestAnimationFrame(tick);
      else if (stopAtEnd) {
        slot.audio.pause();
        if (this.outgoing === slot) this.outgoing = null;
      }
    };
    requestAnimationFrame(tick);
  }
  refresh() {
    for (const slot of [this.current, this.outgoing]) {
      if (!slot) continue;
      const bus = settings[this.category];
      slot.audio.volume = effectiveMaster() * bus * (slot === this.outgoing ? 1 : 1);
    }
  }
  pause() {
    for (const slot of [this.current, this.outgoing]) slot?.audio.pause();
  }
  resume() {
    for (const slot of [this.current, this.outgoing]) if (slot) slot.audio.play().catch(() => {});
    this.refresh();
  }
}

let settings = { ...DEFAULTS };
let activeUid = null;
let unlocked = false;
let initialized = false;
let desiredMusic = null;
let desiredAmbience = null;
let lastStateKey = '';
let lastSfxAt = 0;
let lastToastAt = 0;
let lastTravelCueKey = '';
let stateTimer = null;
const musicBus = new CrossfadeBus('music');
const ambienceBus = new CrossfadeBus('ambience');
const sfxPools = new Map();

function effectiveMaster() { return settings.muted ? 0 : clamp(settings.master); }
function settingsStorageKey(uid = activeUid) { return `${SETTINGS_KEY}:${uid || 'guest'}`; }
function saveSettings() {
  try { localStorage.setItem(settingsStorageKey(), JSON.stringify(settings)); } catch (_) {}
}
function loadSettings(uid = activeUid) {
  try {
    const stored = JSON.parse(localStorage.getItem(settingsStorageKey(uid)) || 'null');
    if (stored && typeof stored === 'object') settings = { ...DEFAULTS, ...stored };
  } catch (_) { settings = { ...DEFAULTS }; }
  renderSettings();
  applyVolumes();
}
function adoptUid(uid) {
  const next = uid || null;
  if (next === activeUid) return;
  activeUid = next;
  if (next) {
    let hasSavedSettings = false;
    try {
      const stored = localStorage.getItem(settingsStorageKey(next));
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed && typeof parsed === 'object') { settings = { ...DEFAULTS, ...parsed }; hasSavedSettings = true; }
      }
      if (!hasSavedSettings) localStorage.setItem(settingsStorageKey(next), JSON.stringify(settings));
    } catch (_) {}
    renderSettings();
    applyVolumes();
  } else loadSettings(null);
}
function applyVolumes() {
  musicBus.refresh();
  ambienceBus.refresh();
  for (const pool of sfxPools.values()) for (const audio of pool) audio.volume = effectiveMaster() * settings.effects * (audio._folGain || 1);
}

function renderSettings() {
  const form = document.getElementById('audio-settings-form');
  if (!form) return;
  for (const key of ['master', 'music', 'ambience', 'effects']) {
    const slider = form.querySelector(`[data-audio-setting="${key}"]`);
    const output = form.querySelector(`[data-audio-value="${key}"]`);
    if (slider) slider.value = String(Math.round(settings[key] * 100));
    if (output) output.textContent = `${Math.round(settings[key] * 100)}%`;
  }
  const mute = form.querySelector('[data-audio-setting="muted"]');
  if (mute) mute.checked = settings.muted;
}

function updateSetting(key, value) {
  if (key === 'muted') settings.muted = Boolean(value);
  else settings[key] = clamp(Number(value) / 100);
  saveSettings();
  renderSettings();
  applyVolumes();
  if (unlocked) syncGameState(true);
}

function playSfx(name, gain = 0.68) {
  if (!unlocked || document.hidden || !SFX[name] || !effectiveMaster() || !settings.effects) return;
  const now = performance.now();
  if (name !== 'level' && name !== 'defeat' && now - lastSfxAt < 110) return;
  lastSfxAt = now;
  const file = SFX[name];
  let pool = sfxPools.get(file);
  if (!pool) { pool = []; sfxPools.set(file, pool); }
  let audio = pool.find(item => item.paused || item.ended);
  if (!audio && pool.length < 3) {
    audio = new Audio(localAsset(file));
    audio.preload = 'none';
    pool.push(audio);
  }
  if (!audio) return;
  audio._folGain = clamp(gain);
  audio.volume = effectiveMaster() * settings.effects * audio._folGain;
  audio.currentTime = 0;
  audio.play().catch(() => {});
}

function isVisible(element) {
  return !!element && element.style.display !== 'none';
}
function activePanel() { return document.querySelector('.panel.active')?.id?.replace(/^panel-/, '') || 'home'; }
function currentPlayerData() { return window._charData || window._characterData || {}; }
function currentPlace() {
  const character = currentPlayerData();
  const travelUntil = character.travelingUntil?.toDate?.() || character.travelingUntil;
  const travelling = travelUntil && new Date(travelUntil).getTime() > Date.now();
  const raw = travelling ? (character.travelDest || character.travelContinent) : (character.location || character.kingdom || character.currentLocation || '');
  return { name: String(raw || '').trim(), travelling: !!travelling };
}
function locationType(location) {
  const place = location.toLowerCase();
  if (/forest|woods|grove|woodland|meadow|wilds|verdantis/.test(place)) return 'forest';
  if (/cave|cavern|mine|grotto|hollow|sanctum|cathedral|crypt|dungeon|temple|ruins/.test(place)) return 'dungeon';
  if (/town|city|village|kingdom|capital|solmere|frostspire|castle|settlement/.test(place)) return 'town';
  return 'exploration';
}
function ambienceFor(location) {
  const place = location.toLowerCase();
  if (/storm|thunder|rain/.test(place)) return AMBIENCE.storm;
  if (/cave|cavern|mine|grotto|hollow|sanctum|cathedral|crypt|dungeon|ruins/.test(place)) return AMBIENCE.cave;
  if (/forest|woods|grove|woodland|meadow|wilds|verdantis/.test(place)) return AMBIENCE.forest;
  return null;
}
function isAtPub(place) { return /the frosty flagon|the sunken cask/.test(place.toLowerCase()); }
function battleState() {
  const bossArena = document.getElementById('boss-raid-arena');
  const battleArena = document.getElementById('battle-arena');
  const bossActive = isVisible(bossArena) && !isVisible(document.getElementById('raid-result'));
  const battleActive = isVisible(battleArena);
  if (bossActive) {
    const bossName = String(document.getElementById('raid-boss-arena-name')?.textContent || '').toLowerCase();
    return bossName && /deity|god|divine/.test(bossName) ? 'deity' : 'boss';
  }
  // Battle state is reflected by the arena's inline display state. The battle
  // engine's private `_currentBattle` binding is module-scoped in another
  // module, so referencing it here would throw in browsers without a global.
  if (battleActive) return 'combat';
  return null;
}
function selectAudioState() {
  const place = currentPlace();
  const character = currentPlayerData();
  const combat = battleState();
  const panel = activePanel();
  let music;
  if (combat === 'deity' || (combat && window._folAudioEncounter === 'deity')) music = TRACKS.deity;
  else if (combat === 'boss') music = TRACKS.boss;
  else if (combat === 'combat') music = TRACKS.combat;
  else if (place.travelling) music = TRACKS.exploration;
  else if (panel === 'pub' && isAtPub(place.name)) music = TRACKS.pub;
  else if (panel === 'home') music = TRACKS.main;
  else music = TRACKS[locationType(place.name)] || TRACKS.exploration;

  const locationForAmbience = place.travelling
    ? `${character.travelDest || ''} ${character.travelContinent || ''}`
    : place.name;
  return { music, ambience: ambienceFor(locationForAmbience), place, combat, panel };
}
function syncGameState(force = false) {
  if (!initialized) return;
  const playerUid = window._uid || window._user?.uid || currentPlayerData().uid || null;
  adoptUid(playerUid);
  const state = selectAudioState();
  const key = [state.music, state.ambience, state.combat, state.panel, state.place.name, state.place.travelling].join('|');
  if (!force && key === lastStateKey) return;
  lastStateKey = key;
  desiredMusic = state.music;
  desiredAmbience = state.ambience;
  if (unlocked && !document.hidden) {
    musicBus.set(desiredMusic, settings.music, state.combat ? 850 : 1900);
    ambienceBus.set(desiredAmbience, settings.ambience, 2400);
    const travelCueKey = state.place.travelling ? state.place.name.toLowerCase() : '';
    if (travelCueKey && travelCueKey !== lastTravelCueKey && /forest|wood|grove|meadow/i.test(travelCueKey)) playSfx('wind', 0.42);
    lastTravelCueKey = travelCueKey;
  }
}

function unlockAudio() {
  if (unlocked) return;
  unlocked = true;
  document.removeEventListener('pointerdown', unlockAudio, true);
  document.removeEventListener('keydown', unlockAudio, true);
  syncGameState(true);
}

function observeBattleLogs() {
  for (const selector of ['#battle-log', '#raid-log']) {
    const log = document.querySelector(selector);
    if (!log || log.dataset.folAudioObserved) continue;
    log.dataset.folAudioObserved = '1';
    const observe = new MutationObserver(() => {
      const line = [...log.querySelectorAll('.battle-log-entry')].at(-1)?.textContent?.trim() || log.textContent.trim().slice(-240);
      if (!line || line === log.dataset.folAudioLastLine) return;
      log.dataset.folAudioLastLine = line;
      const text = line.toLowerCase();
      if (/victory|wins the|boss defeated/.test(text)) return playSfx('victory', 0.78);
      if (/defeat|fallen|killed|slain/.test(text)) return playSfx('defeat', 0.68);
      if (/critical|crit!/.test(text)) return playSfx('crit', 0.64);
      if (/heals?|restores?\s+(?:\d+\s+)?(?:hp|health)|recover(?:s|ed)?\s+(?:\d+\s+)?(?:hp|health)/.test(text)) return playSfx('heal', 0.55);
      if (/dodges?|misses?/.test(text)) return playSfx('dodge', 0.48);
      if (/dragon/.test(text) && /attack|strike|breath|claw/.test(text)) return playSfx('dragon', 0.46);
      if (/undead|skeleton|wraith|zombie/.test(text) && /attack|strike|hits/.test(text)) return playSfx('undead', 0.42);
      if (/beast|wolf|canine|dire/.test(text) && /attack|strike|hits/.test(text)) return playSfx('beast', 0.42);
      if (/spell|magic|cast|curse|flame|fireball|lightning/.test(text)) return playSfx('magic', 0.52);
      if (/arrow|bow/.test(text)) return playSfx('arrow', 0.48);
      if (/dagger|knife/.test(text)) return playSfx('dagger', 0.45);
      if (/attack|strikes?|slashes?|hits?/.test(text)) return playSfx(/monster|enemy|boss/.test(text) ? 'monster' : 'sword', 0.4);
    });
    observe.observe(log, { childList: true, subtree: true, characterData: true });
  }
  for (const selector of ['#battle-result', '#raid-result']) {
    const result = document.querySelector(selector);
    if (!result || result.dataset.folAudioObserved) continue;
    result.dataset.folAudioObserved = '1';
    const observe = new MutationObserver(() => {
      if (!isVisible(result)) return;
      const title = (result.querySelector('#battle-result-title, #raid-result-title')?.textContent || result.textContent || '').trim().toLowerCase();
      if (!title || title === result.dataset.folAudioLastResult) return;
      result.dataset.folAudioLastResult = title;
      if (/victory|won/.test(title)) playSfx('victory', 0.8);
      else if (/defeat|fallen|lost/.test(title)) playSfx('defeat', 0.66);
    });
    observe.observe(result, { attributes: true, attributeFilter: ['style', 'class'], childList: true, subtree: true, characterData: true });
  }
}

function installToastSounds() {
  const original = window.showToast;
  if (typeof original !== 'function' || original._folAudioWrapped) return;
  const wrapped = function(message, type, ...rest) {
    const text = String(message || '').toLowerCase();
    const now = performance.now();
    if (now - lastToastAt > 380) {
      lastToastAt = now;
      if (type === 'error') playSfx('error', 0.5);
      else if (type === 'success') {
        if (/victory|won the|boss defeated/.test(text)) playSfx('victory', 0.78);
        else if (/defeat|you died|was slain/.test(text)) playSfx('defeat', 0.65);
        else if (/level up|leveled up|quest complete|quest completed/.test(text)) playSfx(/level up|leveled up/.test(text) ? 'level' : 'questDone', 0.46);
        else if (/sold|sell/.test(text)) playSfx('sell', 0.48);
        else if (/bought|purchase|purchased|market/.test(text)) playSfx('buy', 0.48);
        else if (/craft|forge|smelt|brew|refin/.test(text)) playSfx('refine', 0.42);
        else if (/found|gather|collected|added to your pack|loot|received/.test(text)) playSfx('pickup', 0.46);
        else if (/quest/.test(text)) playSfx('quest', 0.45);
        else if (/shrine|deity|divine|offering/.test(text)) playSfx('shrine', 0.43);
        else if (/companion|pet|summon/.test(text)) playSfx('pet', 0.42);
        else if (/arrived|travel/.test(text)) playSfx('wind', 0.42);
        else playSfx('confirm', 0.38);
      }
    }
    return original.call(this, message, type, ...rest);
  };
  wrapped._folAudioWrapped = true;
  window.showToast = wrapped;
}

function installInteractions() {
  document.addEventListener('click', event => {
    const control = event.target.closest('button, .nav-item, [role="button"]');
    if (!control || control.matches('[data-audio-ignore], input, label')) return;
    if (control.classList.contains('nav-item')) {
      const panel = control.dataset.panel;
      playSfx(panel === 'map' ? 'map' : 'tab', 0.3);
      return;
    }
    const text = (control.getAttribute('aria-label') || control.title || control.textContent || '').trim().toLowerCase();
    if (/cancel|close|dismiss|back/.test(text)) { playSfx('close', 0.32); return; }
    if (/buy|purchase|sell|trade/.test(text)) { playSfx('coins', 0.34); return; }
    if (/equip|wear/.test(text)) { playSfx('equip', 0.34); return; }
    if (/drink|potion/.test(text)) { playSfx('potion', 0.34); return; }
    if (/eat|food/.test(text)) { playSfx('food', 0.32); return; }
    if (/forge|craft|refine|brew/.test(text)) { playSfx('anvil', 0.32); return; }
    if (/map|travel/.test(text)) { playSfx('map', 0.3); return; }
    if (/shrine|pray|offering/.test(text)) { playSfx('shrine', 0.34); return; }
    if (/confirm|begin|enter|save|accept|collect|claim/.test(text)) { playSfx('confirm', 0.34); return; }
    if (control.classList.contains('btn-primary') || control.classList.contains('popup-action-btn')) playSfx('click', 0.25);
  }, true);

  const form = document.getElementById('audio-settings-form');
  form?.addEventListener('input', event => {
    const key = event.target.dataset.audioSetting;
    if (key && key !== 'muted') updateSetting(key, event.target.value);
  });
  form?.addEventListener('change', event => {
    if (event.target.dataset.audioSetting === 'muted') updateSetting('muted', event.target.checked);
  });
}

export function initGameAudio() {
  if (initialized || !document.querySelector('.main-content')) return;
  initialized = true;
  loadSettings(null);
  document.addEventListener('pointerdown', unlockAudio, true);
  document.addEventListener('keydown', unlockAudio, true);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      musicBus.pause(); ambienceBus.pause();
      for (const pool of sfxPools.values()) for (const audio of pool) audio.pause();
    } else if (unlocked) {
      musicBus.resume(); ambienceBus.resume();
      syncGameState(true);
    }
  });
  installInteractions();
  installToastSounds();
  syncGameState(true);
  observeBattleLogs();
  stateTimer = setInterval(() => {
    installToastSounds();
    syncGameState();
    observeBattleLogs();
  }, 900);
  window.FOLAudio = Object.freeze({
    play: playSfx,
    refresh: () => syncGameState(true),
    setEncounter(kind) { window._folAudioEncounter = kind || null; syncGameState(true); },
    setVolume: updateSetting,
    getSettings: () => ({ ...settings })
  });
  window.addEventListener('beforeunload', () => {
    clearInterval(stateTimer);
    musicBus.pause(); ambienceBus.pause();
  }, { once: true });
}
