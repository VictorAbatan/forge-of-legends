"use strict";

const DAILY_TARGETS = Object.freeze({
  hunter: 20,
  gatherer: 20,
  market: 5,
  potions: 2,
  food: 2,
  explorer: 3,
  slayer: 5,
});

function dailyDateKey(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}

function createDailyQuestProgress({ db }) {
  return async function bumpDailyProgress(tx, uid, increments, now = Date.now()) {
    const ref = db.collection("dailyQuests").doc(uid);
    const snap = await tx.get(ref);
    const date = dailyDateKey(now);
    const progress = snap.exists && snap.data().date === date
      ? { ...(snap.data().progress || {}) }
      : {};

    for (const [key, value] of Object.entries(increments || {})) {
      if (!Object.prototype.hasOwnProperty.call(DAILY_TARGETS, key)) continue;
      if (key === "explorer") {
        if (typeof value !== "string" || !value) continue;
        const seen = Array.isArray(progress.explorer) ? progress.explorer : [];
        progress.explorer = [...new Set([...seen, value])].slice(0, DAILY_TARGETS.explorer);
        continue;
      }
      const amount = Number(value);
      if (!Number.isFinite(amount) || amount <= 0) continue;
      const current = Math.max(0, Number(progress[key]) || 0);
      progress[key] = Math.min(DAILY_TARGETS[key], current + Math.floor(amount));
    }

    tx.set(ref, { date, progress });
    return progress;
  };
}

module.exports = { DAILY_TARGETS, dailyDateKey, createDailyQuestProgress };
