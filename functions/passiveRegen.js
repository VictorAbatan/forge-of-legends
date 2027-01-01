"use strict";

const { effectiveMaxHp, effectiveMaxMana } = require("./combatStats");
const HP_PER_MINUTE = 10;
const MANA_PER_MINUTE = 5;

function calculatePassiveRegen(character, now) {
  const lastActive = Number(character?.lastActive) || now;
  const elapsedMinutes = Math.max(0, now - lastActive) / 60000;
  if (elapsedMinutes < 1) return null;

  const hpMax = effectiveMaxHp(character);
  const manaMax = effectiveMaxMana(character);
  const currentHp = Number(character?.hp ?? hpMax);
  const currentMana = Number(character?.mana ?? manaMax);
  const hp = Math.min(hpMax, currentHp + Math.floor(HP_PER_MINUTE * elapsedMinutes));
  const mana = Math.min(manaMax, currentMana + Math.floor(MANA_PER_MINUTE * elapsedMinutes));
  if (hp <= currentHp && mana <= currentMana) return null;

  return { hp, mana, lastActive: now, hpGain: hp - currentHp, manaGain: mana - currentMana };
}

function createPassiveRegenAction({ db, HttpsError, now = () => Date.now() }) {
  const fail = (code, message) => new HttpsError(code, message);
  return async function regenerate(uid) {
    const charRef = db.collection("characters").doc(uid);
    const battleRef = db.collection("battles").doc(uid);
    return db.runTransaction(async tx => {
      const [charSnap, battleSnap] = await tx.getAll(charRef, battleRef);
      if (!charSnap.exists) throw fail("not-found", "Character not found.");
      const character = charSnap.data();
      const current = { hp: Number(character.hp) || 0, mana: Number(character.mana) || 0 };
      if (character.isDead) return { applied: false, ...current, reason: "dead" };
      if (battleSnap.exists && battleSnap.data().serverOwned === true && battleSnap.data().status === "active") {
        return { applied: false, ...current, reason: "battle" };
      }
      const t = now();
      const hpMax = effectiveMaxHp(character), manaMax = effectiveMaxMana(character);
      const clamped = {
        hp: Math.max(0, Math.min(hpMax, Number(character.hp ?? hpMax) || 0)),
        mana: Math.max(0, Math.min(manaMax, Number(character.mana ?? manaMax) || 0)),
      };
      const regen = calculatePassiveRegen({ ...character, ...clamped }, t);
      const hp = regen?.hp ?? clamped.hp, mana = regen?.mana ?? clamped.mana;
      const corrected = hp !== current.hp || mana !== current.mana;
      if (!regen && !corrected) return { applied: false, ...current };
      tx.update(charRef, {
        hp, mana,
        ...(regen ? { lastActive: regen.lastActive } : {}),
      });
      return {
        applied: true, hp, mana,
        hpGain: Math.max(0, hp - current.hp),
        manaGain: Math.max(0, mana - current.mana),
        corrected,
      };
    });
  };
}

module.exports = { calculatePassiveRegen, createPassiveRegenAction, HP_PER_MINUTE, MANA_PER_MINUTE };
