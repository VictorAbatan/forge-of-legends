"use strict";

const { buildRaidState, applyRaidTurn, bosses } = require("./raidService");

async function findBoss(db, bossId) {
  const list = bosses.map((boss) => ({ ...boss }));
  const snap = await db.collection("bosses").get();
  snap.forEach((docSnap) => {
    const data = docSnap.data();
    const id = data.id || docSnap.id;
    const index = list.findIndex((boss) => boss.id === id);
    if (data.active === false) { if (index >= 0) list.splice(index, 1); return; }
    if (!data.name) return;
    const entry = { id, name:data.name, icon:data.icon || "👹", imageUrl:data.imageUrl || "", desc:data.desc || "",
      abilities:Array.isArray(data.abilities) ? data.abilities : [], base:data.base || { hp:1000, atk:70, def:35 } };
    if (index >= 0) list[index] = entry; else list.push(entry);
  });
  return list.find((boss) => boss.id === bossId) || null;
}

function createRaidHandlers({ db, HttpsError }) {
  const fail = (code, message) => new HttpsError(code, message);
  async function handle(uid, data) {
    const action = data?.action;
    const partyId = String(data?.partyId || "");
    if (action === "startSolo") {
      const boss = await findBoss(db, data.bossId);
      if (!boss) throw fail("invalid-argument", "Unknown boss.");
      const charRef = db.collection("characters").doc(uid);
      const sessionRef = db.collection("raidSessions").doc(uid);
      return db.runTransaction(async (tx) => {
        const [charSnap, sessionSnap] = await tx.getAll(charRef, sessionRef);
        if (!charSnap.exists) throw fail("not-found", "Character not found.");
        const char = charSnap.data();
        if (char.isDead) throw fail("failed-precondition", "Dead characters cannot start a raid.");
        const rankIdx = ["Wanderer","Follower","Disciple","Master","Exalted","Crown","Supreme","Legend","Myth","Eternal"].indexOf(char.rank || "Wanderer");
        if (rankIdx < 1) throw fail("failed-precondition", "Solo boss raids require Follower rank or higher.");
        if (sessionSnap.exists && ["victory", "defeat"].includes(sessionSnap.data().state?.status)) {
          return { state:sessionSnap.data().state, gold:Number(char.gold) || 0, resumed:true };
        }
        if (sessionSnap.exists && sessionSnap.data().active && sessionSnap.data().state?.status === "active") {
          return { state:sessionSnap.data().state, gold:Number(char.gold) || 0, resumed:true };
        }
        if (Number(char.gold) < 20000) throw fail("failed-precondition", "Not enough gold for solo boss raid (20,000 required).");
        const state = buildRaidState([{ uid, ...char }], boss);
        tx.update(charRef, { gold:Number(char.gold) - 20000 });
        tx.set(sessionRef, { active:true, serverOwned:true, state, startedAt:Date.now() });
        return { state, gold:Number(char.gold) - 20000 };
      });
    }

    if (action === "turn" && !partyId) {
      const characterRef = db.collection("characters").doc(uid);
      const sessionRef = db.collection("raidSessions").doc(uid);
      return db.runTransaction(async (tx) => {
        const [sessionSnap, charSnap] = await tx.getAll(sessionRef, characterRef);
        if (!sessionSnap.exists || !charSnap.exists) throw fail("not-found", "Solo raid session not found.");
        const session = sessionSnap.data();
        const state = session.state;
        if (!session.active || session.serverOwned !== true || !state || state.runId !== data.runId || state.status !== "active") {
          throw fail("failed-precondition", "There is no active server-owned solo raid.");
        }
        const char = charSnap.data();
        if (char.isDead) throw fail("failed-precondition", "Dead characters cannot take raid turns.");
        let next;
        try { next = applyRaidTurn(structuredClone(state), char, uid, data.move, data.skillName, Number.isInteger(data.stanceIndex) ? data.stanceIndex : null); }
        catch (error) { throw fail(error.code || "failed-precondition", error.message); }
        tx.update(sessionRef, { state:next, active:next.status === "active" });
        if (next.status === "victory") tx.set(db.collection("raidRuns").doc(next.runId), { partyId:null, state:next, serverOwned:true, completedAt:Date.now() });
        return { state:next };
      });
    }

    if (action === "clearSolo") {
      const sessionRef = db.collection("raidSessions").doc(uid);
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(sessionRef);
        if (!snap.exists) return;
        const session = snap.data();
        if (session.state?.runId !== data.runId) throw fail("failed-precondition", "That solo raid has changed.");
        tx.update(sessionRef, { active:false, state:null, clearedAt:Date.now() });
      });
      return { cleared:true };
    }

    if (!partyId || partyId.length > 128 || partyId.includes("/")) throw fail("invalid-argument", "Invalid party.");
    const partyRef = db.collection("parties").doc(partyId);
    const partySnap = await partyRef.get();
    if (!partySnap.exists) throw fail("not-found", "Party not found.");
    const party = partySnap.data();
    if (!(party.members || []).some((member) => member.uid === uid)) throw fail("permission-denied", "You are not in this party.");

    if (action === "start") {
      if (party.leader !== uid) throw fail("permission-denied", "Only the party leader can start a raid.");
      if ((party.members || []).length < 3) throw fail("failed-precondition", "A party raid needs at least three members.");
      if (party.raid?.active) throw fail("failed-precondition", "A raid is already active.");
      const boss = await findBoss(db, data.bossId);
      if (!boss) throw fail("invalid-argument", "Unknown boss.");
      const memberIds = (party.members || []).map((member) => member.uid).filter((id) => typeof id === "string");
      if (new Set(memberIds).size !== memberIds.length || memberIds.length < 3) throw fail("failed-precondition", "Party members are invalid.");
      const chars = await Promise.all(memberIds.map((id) => db.collection("characters").doc(id).get()));
      if (chars.some((snap) => !snap.exists || snap.data().isDead)) throw fail("failed-precondition", "Every raid fighter must have a living character.");
      let orderedIds = memberIds;
      if (Array.isArray(party.memberOrder) && party.memberOrder.length) {
        const order = new Map(party.memberOrder.map((id, index) => [id, index]));
        orderedIds = [...memberIds].sort((a, b) => (order.get(a) ?? 999) - (order.get(b) ?? 999));
      }
      const charsByUid = new Map(chars.map((snap, index) => [memberIds[index], snap.data()]));
      const fullParty = orderedIds.map((id) => ({ uid:id, ...charsByUid.get(id) }));
      const state = buildRaidState(fullParty, boss);
      await db.runTransaction(async (tx) => {
        const fresh = await tx.get(partyRef);
        if (!fresh.exists) throw fail("aborted", "Party changed while raid was starting.");
        const latest = fresh.data();
        const currentIds = (latest.members || []).map((member) => member.uid).filter((id) => typeof id === "string");
        if (latest.leader !== uid || latest.raid?.active || currentIds.length !== memberIds.length || currentIds.some((id) => !memberIds.includes(id))) {
          throw fail("aborted", "Party changed while raid was starting.");
        }
        tx.update(partyRef, { raid:{ active:true, bossId:boss.id, startedAt:Date.now(), state, serverOwned:true } });
      });
      return { state };
    }

    if (action === "turn") {
      const characterRef = db.collection("characters").doc(uid);
      return db.runTransaction(async (tx) => {
        const [freshParty, charSnap] = await tx.getAll(partyRef, characterRef);
        if (!freshParty.exists || !charSnap.exists) throw fail("not-found", "Party or character not found.");
        const latest = freshParty.data();
        if (!(latest.members || []).some((member) => member.uid === uid)) throw fail("permission-denied", "You are not in this party.");
        const state = latest.raid?.state;
        if (!latest.raid?.serverOwned || !state || state.status !== "active") throw fail("failed-precondition", "There is no active server-owned raid.");
        const char = charSnap.data();
        if (char.isDead) throw fail("failed-precondition", "Dead characters cannot take raid turns.");
        let next;
        try { next = applyRaidTurn(structuredClone(state), char, uid, data.move, data.skillName, Number.isInteger(data.stanceIndex) ? data.stanceIndex : null); }
        catch (error) { throw fail(error.code || "failed-precondition", error.message); }
        tx.update(partyRef, { "raid.state":next });
        if (next.status === "victory") {
          tx.set(db.collection("raidRuns").doc(next.runId), { partyId, state:next, serverOwned:true, completedAt:Date.now() });
        }
        return { state:next };
      });
    }

    if (action === "clear") {
      if (party.leader !== uid) throw fail("permission-denied", "Only the party leader can clear the raid.");
      await db.runTransaction(async (tx) => {
        const fresh = await tx.get(partyRef);
        if (!fresh.exists || fresh.data().leader !== uid) throw fail("permission-denied", "Only the party leader can clear the raid.");
        tx.update(partyRef, { raid:null });
      });
      return { cleared:true };
    }
    throw fail("invalid-argument", "Unknown raid action.");
  }
  return { handle };
}

module.exports = { createRaidHandlers, findBoss };
