"use strict";

function createNpcAutoReplyHandler({ db, FieldValue, HttpsError, now = () => Date.now(), rng = Math.random }) {
  const fail = (code, message) => new HttpsError(code, message);
  const toMillis = (value) => value?.toMillis ? value.toMillis() : (value ? new Date(value).getTime() : 0);

  return async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw fail("unauthenticated", "Must be logged in.");
    const { locationId, messageId } = request.data || {};
    if (typeof locationId !== "string" || !/^[a-z0-9-]{1,80}$/.test(locationId)
      || typeof messageId !== "string" || !messageId || messageId.length > 128 || messageId.includes("/")) {
      throw fail("invalid-argument", "Invalid chat message.");
    }

    const messageRef = db.collection("chats").doc(locationId).collection("messages").doc(messageId);
    const messageSnap = await messageRef.get();
    if (!messageSnap.exists || messageSnap.data().uid !== uid) {
      throw fail("permission-denied", "Only the author can request an NPC reply.");
    }
    const message = messageSnap.data();
    const text = typeof message.text === "string" ? message.text.slice(0, 1000) : "";
    if (!text) return { replied: false };
    if (now() - toMillis(message.timestamp) > 2 * 60 * 1000) {
      throw fail("failed-precondition", "That chat message is too old for an NPC reply.");
    }

    const npcSnap = await db.collection("npcs").doc(locationId).collection("list").limit(100).get();
    let selected = null;
    for (const npcDoc of npcSnap.docs) {
      const npc = npcDoc.data();
      const name = typeof npc.name === "string" ? npc.name.trim() : "";
      if (!name || !new RegExp(`@${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i").test(text)) continue;
      const responses = Array.isArray(npc.autoResponses) ? npc.autoResponses : [];
      const matched = responses.find((response) => response?.trigger
        && text.toLowerCase().includes(String(response.trigger).toLowerCase()));
      const defaults = responses.filter((response) => !response?.trigger && typeof response?.reply === "string");
      const response = matched || (defaults.length ? defaults[Math.floor(rng() * defaults.length)] : null);
      if (response && typeof response.reply === "string" && response.reply.trim()) {
        selected = { id: npcDoc.id, npc, reply: response.reply.trim().slice(0, 1000) };
        break;
      }
    }
    if (!selected) return { replied: false };

    const presenceRef = (presenceUid) => db.collection("presence").doc(locationId).collection("players").doc(presenceUid);
    const presenceIds = [`npc_${selected.id}`, selected.npc.deityUid].filter((id) => typeof id === "string" && id);
    const presenceSnaps = await Promise.all(presenceIds.map((id) => presenceRef(id).get()));
    if (presenceSnaps.some((snap) => {
      const seenAt = snap.exists ? toMillis(snap.data().lastSeen) : 0;
      return seenAt > 0 && now() - seenAt <= 5 * 60 * 1000;
    })) {
      return { replied: false, skipped: "npc_present" };
    }

    const receiptRef = db.collection("chatAutoReplies").doc(`${locationId}_${messageId}`);
    const replyRef = db.collection("chats").doc(locationId).collection("messages").doc();
    return db.runTransaction(async (tx) => {
      const receiptSnap = await tx.get(receiptRef);
      if (receiptSnap.exists) return { replied: false, duplicate: true };
      tx.create(receiptRef, { uid, locationId, messageId, npcId: selected.id, createdAt: FieldValue.serverTimestamp() });
      tx.create(replyRef, {
        uid: `npc_${selected.id}`,
        charName: selected.npc.name || "NPC",
        avatarUrl: selected.npc.avatar || "🧙",
        rank: "NPC",
        level: 0,
        title: selected.npc.description || "",
        location: locationId,
        text: selected.reply,
        isNpc: true,
        isAutoReply: true,
        npcId: selected.id,
        timestamp: FieldValue.serverTimestamp(),
      });
      return { replied: true, npcId: selected.id };
    });
  };
}

module.exports = { createNpcAutoReplyHandler };
