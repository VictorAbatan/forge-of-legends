"use strict";

async function applyFaithUpdate({ db, targetUid, deityName, amount, HttpsError }) {
  if (typeof targetUid !== "string" || !targetUid || targetUid.includes("/")) {
    throw new HttpsError("invalid-argument", "Select a valid worshipper.");
  }
  if (typeof deityName !== "string" || !deityName) {
    throw new HttpsError("failed-precondition", "Deity identity is missing.");
  }
  if (!Number.isSafeInteger(amount) || amount === 0) {
    throw new HttpsError("invalid-argument", "Faith change must be a non-zero whole number.");
  }

  const targetRef = db.collection("characters").doc(targetUid);
  return db.runTransaction(async tx => {
    const snap = await tx.get(targetRef);
    if (!snap.exists) throw new HttpsError("not-found", "Character not found.");
    const targetChar = snap.data();
    if (targetChar.deity !== deityName) {
      throw new HttpsError("failed-precondition", "That player does not worship your deity.");
    }

    const storedFaith = Number(targetChar.faithLevel);
    const oldFaith = Number.isSafeInteger(storedFaith) ? Math.max(0, storedFaith) : 0;
    const newFaith = Math.max(0, oldFaith + amount);
    if (!Number.isSafeInteger(newFaith)) {
      throw new HttpsError("invalid-argument", "Faith value is outside the supported range.");
    }
    tx.update(targetRef, { faithLevel: newFaith });
    return { targetChar, oldFaith, newFaith };
  });
}

module.exports = { applyFaithUpdate };
