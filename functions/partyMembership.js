"use strict";

function createPartyMembershipHandlers({ db, HttpsError }) {
  const fail = (code, message) => new HttpsError(code, message);
  const partyRef = (id) => db.collection("parties").doc(id);
  const charRef = (uid) => db.collection("characters").doc(uid);

  function validId(value) {
    return typeof value === "string" && value.length > 0 && value.length <= 128 && !value.includes("/");
  }

  function membership(party) {
    const uids = Array.isArray(party.memberUids) ? party.memberUids : [];
    const members = Array.isArray(party.members) ? party.members : [];
    if (new Set(uids).size !== uids.length || new Set(members.map((m) => m?.uid)).size !== members.length) {
      throw fail("failed-precondition", "Party membership data is inconsistent. Contact support.");
    }
    if (uids.length !== members.length || uids.some((uid) => !members.some((m) => m?.uid === uid))) {
      throw fail("failed-precondition", "Party membership data is inconsistent. Contact support.");
    }
    return { uids, members };
  }

  async function join(uid, data) {
    const code = typeof data.code === "string" ? data.code.trim().toUpperCase() : "";
    if (!/^[A-Z0-9]{6}$/.test(code)) throw fail("invalid-argument", "Enter a valid party code.");

    return db.runTransaction(async (tx) => {
      const [partyMatches, charSnap, existingParties] = await Promise.all([
        tx.get(db.collection("parties").where("code", "==", code).limit(2)),
        tx.get(charRef(uid)),
        tx.get(db.collection("parties").where("memberUids", "array-contains", uid).limit(2)),
      ]);
      if (!charSnap.exists) throw fail("not-found", "Character not found.");
      if (!partyMatches.size) throw fail("not-found", "Party not found.");
      if (partyMatches.size > 1) throw fail("failed-precondition", "That party code is duplicated. Ask the leader to create a new party.");

      const partySnap = partyMatches.docs[0];
      const party = partySnap.data();
      const { uids, members } = membership(party);
      if (party.raid?.active) throw fail("failed-precondition", "You cannot join while this party is in a raid.");
      if (existingParties.docs.some((docSnap) => docSnap.id !== partySnap.id)) {
        throw fail("failed-precondition", "Leave your current party before joining another.");
      }
      if (uids.includes(uid)) return { partyId: partySnap.id, alreadyJoined: true };

      const char = charSnap.data();
      const member = {
        uid,
        name: char.name || "Adventurer",
        avatar: char.avatarUrl || "",
        rank: char.rank || "Wanderer",
        level: char.level || 1,
      };
      tx.update(partySnap.ref, { memberUids: [...uids, uid], members: [...members, member] });
      return { partyId: partySnap.id, joined: true };
    });
  }

  async function leave(uid, data) {
    const id = data.partyId;
    if (!validId(id)) throw fail("invalid-argument", "Invalid party.");
    const nextLeaderUid = data.newLeaderUid;
    return db.runTransaction(async (tx) => {
      const ref = partyRef(id);
      const snap = await tx.get(ref);
      if (!snap.exists) return { left: true, deleted: true };
      const party = snap.data();
      const { uids, members } = membership(party);
      if (!uids.includes(uid)) throw fail("permission-denied", "You are not in this party.");
      if (party.raid?.active) throw fail("failed-precondition", "Finish or clear the active raid before leaving the party.");

      const remainingUids = uids.filter((memberUid) => memberUid !== uid);
      const remainingMembers = members.filter((member) => member.uid !== uid);
      if (party.leader === uid && remainingUids.length > 0) {
        if (typeof nextLeaderUid !== "string" || !remainingUids.includes(nextLeaderUid)) {
          throw fail("invalid-argument", "Choose a current party member to become leader.");
        }
        tx.update(ref, { leader: nextLeaderUid, memberUids: remainingUids, members: remainingMembers });
        return { left: true, newLeaderUid: nextLeaderUid };
      }
      if (party.leader === uid) {
        tx.delete(ref);
        return { left: true, deleted: true };
      }
      tx.update(ref, { memberUids: remainingUids, members: remainingMembers });
      return { left: true };
    });
  }

  async function kick(uid, data) {
    const id = data.partyId;
    const targetUid = data.targetUid;
    if (!validId(id) || !validId(targetUid)) throw fail("invalid-argument", "Invalid party member.");
    return db.runTransaction(async (tx) => {
      const ref = partyRef(id);
      const snap = await tx.get(ref);
      if (!snap.exists) throw fail("not-found", "Party not found.");
      const party = snap.data();
      if (party.leader !== uid) throw fail("permission-denied", "Only the party leader can remove a member.");
      if (party.raid?.active) throw fail("failed-precondition", "Finish or clear the active raid before changing membership.");
      if (targetUid === uid) throw fail("failed-precondition", "The leader must leave through the party leave action.");
      const { uids, members } = membership(party);
      if (!uids.includes(uid)) throw fail("failed-precondition", "Party leadership data is inconsistent. Contact support.");
      if (!uids.includes(targetUid)) throw fail("not-found", "That player is not in this party.");
      tx.update(ref, {
        memberUids: uids.filter((memberUid) => memberUid !== targetUid),
        members: members.filter((member) => member.uid !== targetUid),
      });
      return { kicked: true };
    });
  }

  return { join, leave, kick };
}

module.exports = { createPartyMembershipHandlers };
