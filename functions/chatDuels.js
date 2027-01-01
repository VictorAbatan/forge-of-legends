"use strict";

const { HttpsError } = require("firebase-functions/v2/https");
const { resolveCombatStats, calcCritChance, calcDodgeChance, healingReceivedMult, combatRegenAmount, lifestealChance } = require("./combatStats");
const { SKILL_TIERS } = require("./battleSkills");
const SKILL_DATA = require("./duelSkills");

const RANKS = ["Wanderer", "Follower", "Disciple", "Master", "Exalted", "Crown", "Supreme", "Legend", "Myth", "Eternal"];
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

function unlockedDuelSkills(character) {
  const rankIdx = Math.max(0, RANKS.indexOf(character?.rank || "Wanderer"));
  const tiers = SKILL_TIERS[character?.charClass] || {};
  return new Set([
    ...(tiers.basic || []),
    ...(rankIdx >= 1 ? tiers.intermediate || [] : []),
    ...(rankIdx >= 2 ? tiers.advanced || [] : []),
  ]);
}

function resolveDuelStance(character, stanceIndex = 0) {
  const allowed = unlockedDuelSkills(character);
  const configured = Array.isArray(character?.stances) ? character.stances[stanceIndex] : null;
  const requested = Array.isArray(configured?.skills) && configured.skills.length
    ? configured.skills
    : [...allowed];
  return {
    name: configured?.name || "Class skills",
    skills: [...new Set(requested.filter((name) => allowed.has(name) && SKILL_DATA[name]))],
  };
}

function characterLocationId(character) {
  return String(character?.kingdom || character?.location || "")
    .split("—")[0].trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function duelContextError(challenger, target, chatTab, chatLocationId) {
  if (chatTab !== "rp" && chatTab !== "general") return "Choose a valid chat channel.";
  if (challenger?.isDead || target?.isDead) return "Dead characters cannot duel.";
  if (chatTab === "rp") {
    const challengerLocation = characterLocationId(challenger);
    const targetLocation = characterLocationId(target);
    if (!challengerLocation || challengerLocation !== targetLocation || chatLocationId !== challengerLocation) {
      return "Both players must be in the same location chat to duel.";
    }
  }
  return null;
}

function combatant(c, uid) {
  const stats = resolveCombatStats(c || {});
  return {
    uid, name: c?.name || c?.charName || "Fighter", charClass: c?.charClass || "Warrior",
    rank: c?.rank || "Wanderer", level: Number(c?.level) || 1,
    race: c?.race || "", companionName: c?.companion?.name || c?.companionName || "",
    companionLevel: Number(c?.companionLevel) || 1,
    hp: Number(c?.hp ?? stats.maxHp), maxHp: stats.maxHp,
    mana: Number(c?.mana ?? stats.maxMana), maxMana: stats.maxMana,
    str: stats.str, int: stats.int, def: stats.def, dex: stats.dex,
    avatarUrl: c?.avatarUrl || "", stances: c?.stances || [],
  };
}

function npcLocationId(chatTab, chatLocationId) {
  return chatTab === "general" ? "global" : String(chatLocationId || "");
}

function npcCombatant(npc, uid) {
  const hpMax = clamp(Number(npc?.hpMax ?? npc?.hp ?? 120) || 120, 1, 100000);
  const manaMax = clamp(Number(npc?.manaMax ?? npc?.mana ?? 60) || 60, 0, 100000);
  const number = (value, fallback) => clamp(Number(value) || fallback, 0, 100000);
  const currentHpValue = Number(npc?.hp ?? hpMax);
  const currentManaValue = Number(npc?.mana ?? manaMax);
  return {
    uid,
    name: String(npc?.name || npc?.charName || "Opponent").slice(0, 80),
    charClass: String(npc?.charClass || "Warrior"),
    rank: RANKS.includes(npc?.rank) ? npc.rank : "Wanderer",
    level: clamp(Math.floor(Number(npc?.level) || 1), 1, 1000),
    race: String(npc?.race || ""),
    companionName: "",
    companionLevel: 1,
    hp: clamp(Number.isFinite(currentHpValue) ? currentHpValue : hpMax, 0, hpMax),
    maxHp: hpMax,
    mana: clamp(Number.isFinite(currentManaValue) ? currentManaValue : manaMax, 0, manaMax),
    maxMana: manaMax,
    str: number(npc?.str, 12), int: number(npc?.int, 10),
    def: number(npc?.def, 6), dex: number(npc?.dex, 10),
    avatarUrl: String(npc?.avatarUrl || npc?.avatar || ""),
    stances: Array.isArray(npc?.stances) ? npc.stances : [],
  };
}

function npcSkills(npc) {
  const configured = Array.isArray(npc?.stances?.[0]?.skills) && npc.stances[0].skills.length
    ? npc.stances[0].skills
    : (Array.isArray(npc?.skills) ? npc.skills.slice(0, 3) : []);
  return [...new Set(configured.filter((name) => typeof name === "string" && SKILL_DATA[name]))];
}

async function isVerifiedDeity(db, request) {
  const uid = request.auth?.uid;
  if (!uid || request.auth?.token?.email_verified !== true) return false;
  const user = await db.doc(`users/${uid}`).get();
  return user.exists && user.data()?.role === "deity";
}

function attackStat(f, skillStat, state) {
  const defaults = { Mage:"int", Scholar:"int", Arcanist:"int", Cleric:"int", Summoner:"int", Ranger:"dex", Rogue:"dex", Hunter:"dex", Assassin:"dex", Guardian:"def" };
  const stat = ["str", "int", "def", "dex"].includes(skillStat) ? skillStat : defaults[f.charClass] || "str";
  return Math.round((f[stat] ?? 10) * (1 + (state[`buff_${stat}`] || 0)));
}

function damage(me, opp, skill, mine, theirs, defPen = 0) {
  const ri = Math.max(0, RANKS.indexOf(me.rank || "Wanderer"));
  const oi = Math.max(0, RANKS.indexOf(opp.rank || "Wanderer"));
  const al = ri * 10 + (me.level || 1), dl = oi * 10 + (opp.level || 1);
  const ratio = clamp(al / Math.max(1, dl), 0.5, 5);
  const crit = Math.random() < calcCritChance(me, mine);
  const raw = attackStat(me, skill?.stat, mine) * ratio * (0.85 + Math.random() * 0.3) * (crit ? 1.5 : 1) * (skill?.mult || 1);
  const defense = Math.max(0, (opp.def ?? 5) * (1 + (theirs.buff_def || 0)) * (theirs.defBreak ? 1 - (theirs.defBreakAmt || 0.15) : 1) * (1 - clamp(defPen, 0, 1)));
  return { amount: Math.max(1, Math.floor(raw * (1 - defense / (defense + 25)))), crit };
}

function resolveTurn(duel, uid, action, skillName) {
  const a = duel.challengerId === uid;
  const me = a ? duel.challengerData : duel.targetData;
  const opp = a ? duel.targetData : duel.challengerData;
  const hk = a ? "challengerHp" : "targetHp", ohk = a ? "targetHp" : "challengerHp", mk = a ? "challengerMana" : "targetMana";
  const sk = a ? "challengerState" : "targetState", osk = a ? "targetState" : "challengerState";
  let myHp = duel[hk], oppHp = duel[ohk], myMana = duel[mk];
  const mine = { ...(duel[sk] || {}) }, theirs = { ...(duel[osk] || {}) };
  let text = "", icon = "⚔️", dealt = 0;
  if (action === "stun_skip") {
    if (!mine.stunned) throw new HttpsError("failed-precondition", "That turn is no longer stunned.");
    mine.stunned = false; mine.stunAnnounced = false;
    return { [sk]: mine, round: duel.round + 1, currentTurnUid: a ? duel.targetId : duel.challengerId, text: `${me.name} is stunned and loses their turn!`, icon:"💫" };
  }
  if (mine.stunned) {
    mine.stunned = false; mine.stunAnnounced = false;
    return { [sk]: mine, round: duel.round + 1, currentTurnUid: a ? duel.targetId : duel.challengerId, text: `${me.name} is stunned and loses their turn!`, icon:"💫" };
  }
  if (mine.dotActive && mine.dotTurns > 0) {
    const dot = Math.max(1, Math.round(me.maxHp * (mine.dotPct || 0.1)));
    myHp = Math.max(0, myHp - dot); mine.dotTurns--; mine.dotActive = mine.dotTurns > 0;
    if (mine.dotLifesteal) oppHp = Math.min(opp.maxHp, oppHp + dot);
    if (myHp <= 0) return { [hk]:0, [ohk]:oppHp, [sk]:mine, status:"complete", winnerId:opp.uid, winnerName:opp.name, loserName:me.name, currentTurnUid:null, text:`${me.name} has been slain by ${mine.dotLabel || "damage"}! ${opp.name} wins!`, icon:"🏆" };
  }
  if (mine.skillLocked && action === "skill") {
    action = "melee";
    mine.skillLocked = false;
  } else if (mine.skillLocked && action === "melee") mine.skillLocked = false;
  if (!["melee", "defend", "skill"].includes(action)) throw new HttpsError("invalid-argument", "Invalid duel action.");
  if (action === "defend") {
    const hp = Math.round(me.maxHp * 0.10 * healingReceivedMult(me));
    const mp = Math.round(me.maxMana * 0.20);
    myHp = Math.min(me.maxHp, myHp + hp); myMana = Math.min(me.maxMana, myMana + mp);
    icon = "🛡️"; text = `${me.name} defends and recovers ${hp} HP and ${mp} MP.`;
  } else {
    let skill = action === "melee" ? { mana:0, type:"damage", mult:1 } : SKILL_DATA[skillName];
    if (action === "skill" && !skill) throw new HttpsError("invalid-argument", "That skill is not available.");
    const isNpcFighter = String(a ? duel.challengerId : duel.targetId || "").startsWith("npc_");
    if (action === "skill" && !isNpcFighter && !unlockedDuelSkills(me).has(skillName)) throw new HttpsError("permission-denied", "That skill is not unlocked for your class and rank.");
    if (action === "skill" && !(duel[a ? "challengerSkills" : "targetSkills"] || []).includes(skillName)) throw new HttpsError("permission-denied", "That skill is not in your active stance.");
    if (myMana < (skill.mana || 0)) throw new HttpsError("failed-precondition", "Not enough mana.");
    myMana -= skill.mana || 0;
    if (skill.type === "damage" || skill.type === "stun" || skill.type === "priority" || skill.type === "execute" || skill.type === "backstab" || skill.type === "condDamage" || skill.type === "multihit" || skill.type === "summon" || skill.type === "profanelord") {
      let spec = skill;
      if (skill.type === "execute") spec = { ...skill, mult: (oppHp / opp.maxHp) <= (skill.threshold || 0.35) ? skill.mult : 1.05 };
      if (skill.type === "backstab") spec = { ...skill, mult: mine.backstabUsed ? skill.multAfter : skill.mult };
      if (skill.type === "condDamage") spec = { ...skill, mult: theirs.dotActive || theirs.deathMark || theirs.defBreak ? skill.mult : 1.05 };
      if (skill.type === "profanelord" && !mine.summonActive && !mine.leviathanSummoned) {
        spec = null;
        text = `${me.name} has no summon to destroy.`;
      }
      if (skill.type === "summon" && mine.summonBuff) spec = { ...skill, mult: skill.summonDmgPct * (1 + mine.summonBuff) };
      if (spec) {
        const hits = skill.type === "multihit" ? skill.hits || 2 : 1;
        let amt = 0, crit = false;
        for (let i = 0; i < hits; i++) { const d = damage(me, opp, hits > 1 ? { ...spec, mult:skill.multPerHit } : spec, mine, theirs, skill.defPen); amt += d.amount; crit ||= d.crit; }
        if (mine.echoActive) { amt *= 2; mine.echoActive = false; }
        if (theirs.deathMark) { amt = Math.round(amt * (1 + (theirs.deathMarkBonus || .6))); theirs.deathMark = false; }
        if (theirs.shieldPct) { amt -= Math.round(amt * theirs.shieldPct); theirs.shieldPct = 0; }
        dealt = Math.max(1, amt); oppHp = Math.max(0, oppHp - dealt);
        text = `${me.name} uses ${skillName || "melee"} for ${dealt} damage${crit ? " (critical hit)" : ""}.`;
        if (skill.type === "backstab") mine.backstabUsed = true;
        if (skill.type === "stun") theirs.stunned = true;
        if (skill.type === "summon") { mine.summonActive = true; mine.summonTurns = skill.unique ? 999 : skill.summonTurns || 3; mine.summonDmgPct = skill.summonDmgPct || .35; mine.leviathanSummoned = !!skill.unique; }
        if (skill.type === "profanelord") { mine.summonActive = false; mine.summonTurns = 0; mine.leviathanSummoned = false; }
      }
    } else if (skill.type === "buff") {
      const stats = skill.stat === "all" ? ["str","int","def","dex"] : [skill.stat];
      for (const stat of stats) mine[`buff_${stat}`] = Math.min(1.6, (mine[`buff_${stat}`] || 0) + (skill.buffMult || 0));
      if (skill.stat !== "all") mine[`buff_${skill.stat}_turns`] = skill.mana >= 40 ? 4 : 3;
      if (skill.hpBonus) myHp = Math.min(me.maxHp, myHp + Math.round(me.maxHp * skill.hpBonus));
      text = `${me.name} uses ${skillName}; ${skill.stat} is strengthened.`;
    } else if (skill.type === "shield") { mine.shieldPct = skill.shieldPct || .2; text = `${me.name} raises a protective shield.`; }
    else if (skill.type === "heal") { const n=Math.round(me.maxHp*(skill.healPct||.25)*healingReceivedMult(me)); myHp=Math.min(me.maxHp,myHp+n); text=`${me.name} heals ${n} HP.`; }
    else if (skill.type === "hot") { mine.hotActive=true; mine.hotPct=skill.hotPct||.15; mine.hotTurns=skill.hotTurns||3; mine.hotLabel=skillName; text=`${me.name} activates healing over time.`; }
    else if (skill.type === "dot") { theirs.dotActive=true; theirs.dotPct=skill.dotPct||.1; theirs.dotTurns=skill.dotTurns||3; theirs.dotLabel=skill.dotLabel||"Poison"; theirs.dotLifesteal=!!skill.lifesteal; text=`${me.name} applies ${theirs.dotLabel}.`; }
    else if (skill.type === "skillock") { theirs.skillLocked=true; text=`${me.name} locks ${opp.name}'s skills.`; }
    else if (skill.type === "cleanse") { for (const k of ["dotActive","dotTurns","dotLabel","dotPct","dotLifesteal","deathMark","deathMarkBonus","stunned","skillLocked"]) mine[k]=false; text=`${me.name} cleanses debuffs.`; }
    else if (skill.type === "echo") { mine.echoActive=true; text=`${me.name} prepares an Echo-strike.`; }
    else if (skill.type === "debuff") { if (skill.debuffType === "deathmark") { theirs.deathMark=true; theirs.deathMarkBonus=skill.dmgBonus||.6; } else { theirs.defBreak=true; theirs.defBreakAmt=skill.defReduce||.15; } text=`${me.name} applies ${skill.debuffType}.`; }
    else if (skill.type === "summonbuff") { mine.summonBuff=(mine.summonBuff||0)+(skill.summonBuffMult||0); text=`${me.name} empowers their summon.`; }
    else if (skill.type === "hpbuff") { const n=Math.round(me.maxHp*(skill.hpMult||.5)); myHp+=n; mine.hpBuffBonus=(mine.hpBuffBonus||0)+n; text=`${me.name} increases maximum HP.`; }
    else if (skill.type === "offering") { if (mine.summonActive||mine.leviathanSummoned) { const n=Math.round(me.maxHp*(skill.healPct||.2)*healingReceivedMult(me)); myHp=Math.min(me.maxHp,myHp+n); mine.summonActive=false; mine.summonTurns=0; text=`${me.name} sacrifices a summon and heals ${n} HP.`; } else text=`${me.name} has no summon to sacrifice.`; }
    else if (skill.type === "sacrificial") { myHp=Math.max(1,myHp-Math.round(me.maxHp*(skill.selfHpCost||.15))); const stats=skill.buffStat==="all"?["str","int","def","dex"]:[skill.buffStat,skill.buffStat2].filter(Boolean); for (const stat of stats) mine[`buff_${stat}`]=Math.min(1.6,(mine[`buff_${stat}`]||0)+(stat===skill.buffStat2?skill.buffMult2:skill.buffMult)||0); text=`${me.name} sacrifices HP for power.`; }
    else throw new HttpsError("invalid-argument", "Unsupported skill effect.");
    if ((action === "melee" || action === "skill") && dealt > 0 && Math.random() < calcDodgeChance(opp.dex || 8, me.dex || 8)) { oppHp = duel[ohk]; dealt = 0; text += ` ${opp.name} dodges the hit.`; }
  }
  if (dealt > 0 && Math.random() < lifestealChance(me)) myHp = Math.min(me.maxHp, myHp + Math.min(dealt, me.maxHp-myHp));
  if (myHp > 0) myHp = Math.min(me.maxHp, myHp + combatRegenAmount(me, me.maxHp));
  if (mine.hotActive && mine.hotTurns > 0) { myHp = Math.min(me.maxHp, myHp + Math.round(me.maxHp * (mine.hotPct || .1))); mine.hotTurns--; mine.hotActive = mine.hotTurns > 0; }
  if (mine.summonActive && mine.summonTurns > 0 && !mine.leviathanSummoned) {
    const summonDamage = Math.max(1, Math.round(attackStat(me, "int", mine) * (mine.summonDmgPct || .35)));
    oppHp = Math.max(0, oppHp - summonDamage);
    mine.summonTurns--;
    mine.summonActive = mine.summonTurns > 0;
  }
  for (const stat of ["str", "int", "def", "dex"]) {
    const key = `buff_${stat}`, turnsKey = `${key}_turns`;
    if ((mine[key] || 0) > 0) {
      mine[turnsKey] = (mine[turnsKey] ?? 3) - 1;
      if (mine[turnsKey] <= 0) { mine[key] = 0; mine[turnsKey] = 0; }
    }
  }
  if (theirs.defBreak) {
    theirs.defBreakTurns = (theirs.defBreakTurns ?? 2) - 1;
    if (theirs.defBreakTurns <= 0) { theirs.defBreak = false; theirs.defBreakAmt = 0; theirs.defBreakTurns = 0; }
  }
  const next = a ? duel.targetId : duel.challengerId;
  const over = oppHp <= 0;
  const round = a ? duel.round : duel.round + 1;
  return { [hk]:myHp, [ohk]:oppHp, [mk]:myMana, [sk]:mine, [osk]:theirs, round, currentTurnUid:over?null:next,
    ...(over?{status:"complete",winnerId:uid,winnerName:me.name,loserName:opp.name}:{}), text, icon:action==="defend"?"🛡️":"⚔️" };
}

function createChatDuelHandler({ db, fieldValue }) {
  return async request => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Must be logged in.");
    const { action, duelId, move, skillName, targetUid, targetName, chatTab, chatLocationId, stanceIndex = 0 } = request.data || {};
    if (!duelId && action !== "challenge") throw new HttpsError("invalid-argument", "Missing duel id.");
    if (action === "challenge") {
      if (typeof targetUid !== "string" || targetUid === uid || targetUid.length > 140) throw new HttpsError("invalid-argument", "Choose a valid target.");
      const rawMeSnap = await db.doc(`characters/${uid}`).get();
      if (!rawMeSnap.exists) throw new HttpsError("not-found", "Your character was not found.");
      const rawMe = rawMeSnap.data();
      const tab = chatTab || "rp";
      const requestedLocation = String(chatLocationId || "").trim().toLowerCase();
      if (requestedLocation.length > 80) throw new HttpsError("invalid-argument", "Invalid chat location.");
      const locationId = npcLocationId(tab, requestedLocation);
      const isNpcTarget = targetUid.startsWith("npc_");
      let rawTarget, target, targetSkills = [], targetStance = "No Stance";
      if (isNpcTarget) {
        if (!/^npc_[A-Za-z0-9_-]{1,128}$/.test(targetUid)) throw new HttpsError("invalid-argument", "Invalid NPC target.");
        if (tab !== "rp" && tab !== "general") throw new HttpsError("invalid-argument", "Choose a valid chat channel.");
        if (rawMe.isDead) throw new HttpsError("failed-precondition", "Dead characters cannot duel.");
        if (tab === "rp" && (!characterLocationId(rawMe) || characterLocationId(rawMe) !== locationId)) {
          throw new HttpsError("failed-precondition", "Travel to this location before challenging its NPCs.");
        }
        const npcId = targetUid.slice(4);
        const npcSnap = await db.doc(`npcs/${locationId}/list/${npcId}`).get();
        if (!npcSnap.exists) throw new HttpsError("not-found", "That NPC is not available in this chat.");
        rawTarget = npcSnap.data();
        target = npcCombatant(rawTarget, targetUid);
        targetSkills = npcSkills(rawTarget);
        targetStance = rawTarget.stances?.[0]?.name || (targetSkills.length ? `${target.name}'s Style` : "No Stance");
      } else {
        const targetSnap = await db.doc(`characters/${targetUid}`).get();
        if (!targetSnap.exists) throw new HttpsError("not-found", "Player not found.");
        rawTarget = targetSnap.data();
        const contextError = duelContextError(rawMe, rawTarget, tab, requestedLocation);
        if (contextError) throw new HttpsError("failed-precondition", contextError);
        target = combatant(rawTarget, targetUid);
      }
      const me = combatant(rawMe, uid);
      if (!Number.isInteger(stanceIndex) || stanceIndex < 0 || stanceIndex > 25) throw new HttpsError("invalid-argument", "Invalid stance selection.");
      const stance=resolveDuelStance(rawMe, stanceIndex);
      const ref=db.collection("chatDuels").doc();
      const data={challengerId:uid,challengerName:me.name,challengerData:me,challengerHp:me.hp,challengerMana:me.mana,challengerMaxHp:me.maxHp,challengerMaxMana:me.maxMana,challengerStance:stance.name||"No Stance",challengerSkills:stance.skills||[],targetId:targetUid,targetName:target.name||targetName||"Opponent",targetData:target,targetHp:target.hp,targetMana:target.mana,targetMaxHp:target.maxHp,targetMaxMana:target.maxMana,targetStance,targetSkills,targetRank:target.rank,targetLevel:target.level,targetAvatar:target.avatarUrl,participants:[uid,targetUid],chatTab:tab,chatLocationId:locationId,currentTurnUid:uid,round:1,status:"pending",log:[],serverOwned:true,targetIsNpc:isNpcTarget,...(isNpcTarget?{npcId:targetUid.slice(4),npcLocationId:locationId}:{}),createdAt:fieldValue.serverTimestamp()};
      await ref.create(data); return {duelId:ref.id, duel:data};
    }
    const ref=db.doc(`chatDuels/${duelId}`);
    return db.runTransaction(async tx=>{
      const snap=await tx.get(ref); if(!snap.exists) throw new HttpsError("not-found","Duel not found.");
      const duel=snap.data();
      if (action === "linkCard") {
        const deityMayLinkNpc = duel.targetId?.startsWith("npc_") && await isVerifiedDeity(db, request);
        if (!duel.serverOwned || (!duel.participants?.includes(uid) && !deityMayLinkNpc)) {
          throw new HttpsError("permission-denied", "You cannot link a card to this duel.");
        }
        const messageId = String(request.data?.messageId || "");
        if (!messageId || messageId.length > 128 || messageId.includes("/")) {
          throw new HttpsError("invalid-argument", "Invalid duel card.");
        }
        if (duel.messageId && duel.messageId !== messageId) return { messageId:duel.messageId };
        if (!duel.messageId) tx.update(ref, { messageId });
        return { messageId };
      }
      if (action === "acceptNpc") {
        if (!(await isVerifiedDeity(db, request))) throw new HttpsError("permission-denied", "Verified deity access is required.");
        if (!duel.serverOwned || !duel.targetIsNpc || !duel.targetId?.startsWith("npc_") || duel.status !== "pending") {
          throw new HttpsError("failed-precondition", "This NPC challenge is no longer pending.");
        }
        const npcRef = db.doc(`npcs/${duel.npcLocationId}/list/${duel.npcId}`);
        const playerRef = db.doc(`characters/${duel.challengerId}`);
        const [npcSnap, playerSnap] = await tx.getAll(npcRef, playerRef);
        if (!npcSnap.exists || !playerSnap.exists) throw new HttpsError("not-found", "The challenger or NPC could not be found.");
        const rawPlayer = playerSnap.data();
        if (rawPlayer.isDead) throw new HttpsError("failed-precondition", "Dead characters cannot duel.");
        if (duel.chatTab === "rp" && characterLocationId(rawPlayer) !== duel.npcLocationId) {
          throw new HttpsError("failed-precondition", "The challenger has left this location.");
        }
        const npc = rawPlayer && npcSnap.data();
        const target = npcCombatant(npc, duel.targetId);
        const skills = npcSkills(npc);
        const stance = npc.stances?.[0]?.name || (skills.length ? `${target.name}'s Style` : "No Stance");
        const fields = {
          targetData: target, targetHp: target.hp, targetMana: target.mana,
          targetMaxHp: target.maxHp, targetMaxMana: target.maxMana,
          targetName: target.name, targetStance: stance, targetSkills: skills,
          targetRank: target.rank, targetLevel: target.level, targetAvatar: target.avatarUrl,
          status: "active", acceptedAt: fieldValue.serverTimestamp(),
          currentTurnUid: duel.challengerId, round: 1, log: [], serverOwned: true,
        };
        tx.update(ref, fields);
        return { ...duel, ...fields };
      }
      if (action === "declineNpc") {
        if (!(await isVerifiedDeity(db, request))) throw new HttpsError("permission-denied", "Verified deity access is required.");
        if (!duel.serverOwned || !duel.targetIsNpc || duel.status !== "pending") {
          throw new HttpsError("failed-precondition", "This NPC challenge is no longer pending.");
        }
        tx.update(ref, { status: "declined", serverOwned: true });
        return { ...duel, status: "declined", serverOwned: true };
      }
      if (action === "accept") {
        if (duel.targetId!==uid || duel.status!=="pending") throw new HttpsError("failed-precondition","This challenge is no longer pending for you.");
        const [cs, challengerSnap] = await tx.getAll(db.doc(`characters/${uid}`), db.doc(`characters/${duel.challengerId}`));
        if(!cs.exists || !challengerSnap.exists) throw new HttpsError("not-found","Character not found.");
        const contextError = duelContextError(challengerSnap.data(), cs.data(), duel.chatTab, duel.chatLocationId);
        if (contextError) throw new HttpsError("failed-precondition", contextError);
        if (!Number.isInteger(stanceIndex) || stanceIndex < 0 || stanceIndex > 25) throw new HttpsError("invalid-argument", "Invalid stance selection.");
        const c=combatant(cs.data(),uid), stance=resolveDuelStance(cs.data(), stanceIndex);
        const fields={targetData:c,targetHp:c.hp,targetMana:c.mana,targetMaxHp:c.maxHp,targetMaxMana:c.maxMana,targetStance:stance.name||"No Stance",targetSkills:stance.skills||[],targetRank:c.rank,targetLevel:c.level,targetAvatar:c.avatarUrl,status:"active",acceptedAt:fieldValue.serverTimestamp(),currentTurnUid:duel.challengerId,round:1,log:[],serverOwned:true};
        tx.update(ref,fields); return { ...duel,...fields };
      }
      if (action === "decline") {
        if(duel.targetId!==uid||duel.status!=="pending") throw new HttpsError("failed-precondition","This challenge is no longer pending for you.");
        tx.update(ref,{status:"declined",serverOwned:true}); return { ...duel,status:"declined" };
      }
      if (action === "forfeit") {
        const deityForfeitsNpc = duel.targetId?.startsWith("npc_") && await isVerifiedDeity(db, request);
        if((!duel.participants?.includes(uid) && !deityForfeitsNpc)||duel.status!=="active") throw new HttpsError("permission-denied","You cannot forfeit this duel.");
        const challengerForfeits = duel.challengerId === uid;
        const winnerId=challengerForfeits?duel.targetId:duel.challengerId;
        const winnerName=challengerForfeits?duel.targetName:duel.challengerName;
        const loserName=challengerForfeits?duel.challengerName:duel.targetName;
        const fields={status:"complete",winnerId,winnerName,loserName,forfeit:true,currentTurnUid:null,serverOwned:true}; tx.update(ref,fields); return { ...duel,...fields };
      }
      if (action === "turn") {
        if (!duel.serverOwned) throw new HttpsError("failed-precondition", "This legacy duel must be restarted before it can continue.");
        const deityActsForNpc = duel.targetId?.startsWith("npc_")
          && duel.currentTurnUid === duel.targetId
          && await isVerifiedDeity(db, request);
        if(duel.status!=="active"||(duel.currentTurnUid!==uid&&!deityActsForNpc)) throw new HttpsError("failed-precondition","It is not your turn.");
        const actorUid = deityActsForNpc ? duel.targetId : uid;
        const fields=resolveTurn(duel,actorUid,move,skillName); tx.update(ref,{...fields,serverOwned:true,lastActionAt:fieldValue.serverTimestamp()}); return { ...duel,...fields };
      }
      throw new HttpsError("invalid-argument","Unknown duel action.");
    });
  };
}

module.exports={createChatDuelHandler,resolveTurn,characterLocationId,duelContextError,unlockedDuelSkills,resolveDuelStance};
