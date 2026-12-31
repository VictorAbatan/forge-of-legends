// Shared boss catalogue and Firestore overrides for the raid dashboard.
export const BOSS_LIST = [
  {
    id: 'frost_wyrm', name: 'Frost Wyrm',
    desc: 'An ancient ice dragon that freezes the battlefield.',
    abilities: [ { name:'Frost Breath', type:'aoe' }, { name:'Ice Armor', type:'shield' }, { name:'Tail Swipe', type:'aoe' } ],
    base: { hp:1200, atk:80, def:40 },
  },
  {
    id: 'abyssal_presbyter', name: 'Abyssal Presbyter',
    desc: 'A void priest who manipulates shadows and drains life.',
    abilities: [ { name:'Shadow Drain', type:'drain' }, { name:'Dark Pulse', type:'aoe' }, { name:'Curse of Weakness', type:'weaken' } ],
    base: { hp:1000, atk:70, def:35 },
  },
  {
    id: 'rampage_bull', name: 'Rampage Bull',
    desc: 'A colossal beast that tramples everything in its path.',
    abilities: [ { name:'Stampede', type:'aoe' }, { name:'Enrage', type:'enrage' }, { name:'Earthquake', type:'aoe' } ],
    base: { hp:1400, atk:90, def:30 },
  },
  {
    id: 'void_lurker', name: 'Void Lurker',
    desc: 'A horror from the abyss, warping reality.',
    abilities: [ { name:'Void Rift', type:'aoe' }, { name:'Abyssal Gaze', type:'instakill' }, { name:'Reality Tear', type:'drain' } ],
    base: { hp:1100, atk:85, def:45 },
  },
  {
    id: 'revenant_bishop', name: 'Revenant Bishop',
    desc: 'An undead bishop who commands spirits and curses.',
    abilities: [ { name:'Spirit Swarm', type:'aoe' }, { name:'Unholy Blessing', type:'heal' }, { name:'Doom Curse', type:'weaken' } ],
    base: { hp:1050, atk:75, def:38 },
  },
];

// Active Firestore bosses override matching built-ins; new bosses are appended.
// An inactive Firestore entry removes a matching built-in or previously added boss.
export async function loadFirestoreBosses({ db, getDocs, collection }) {
  try {
    const snap = await getDocs(collection(db, 'bosses'));
    snap.forEach(docSnap => {
      const data = docSnap.data();
      const bossId = data.id || docSnap.id;
      const existing = BOSS_LIST.findIndex(boss => boss.id === bossId);
      if (data.active === false) {
        if (existing >= 0) BOSS_LIST.splice(existing, 1);
        return;
      }
      if (!data.name) return;
      const entry = {
        id: bossId,
        name: data.name,
        icon: data.icon || '👹',
        imageUrl: data.imageUrl || '',
        desc: data.desc || '',
        abilities: Array.isArray(data.abilities) ? data.abilities : [],
        base: data.base || { hp:1000, atk:70, def:35 },
      };
      if (existing >= 0) BOSS_LIST[existing] = entry;
      else BOSS_LIST.push(entry);
    });
  } catch (error) {
    console.warn('[Bosses] Firestore load failed, using hardcoded list:', error.message);
  }
}
