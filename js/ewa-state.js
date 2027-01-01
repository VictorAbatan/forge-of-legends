import { db } from "../firebase/firebase.js";
import { doc, getDoc, serverTimestamp, setDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// Keep the existing local key and Firestore field names so in-progress and completed
// Maerwen-era onboarding records continue to resume without a migration or reset.
const LOCAL_PREFIX = "fol.maerwen-intro.v1:";
const INTRO_HOURS = 24;
const TERMINAL = new Set(["completed", "skipped"]);

function localKey(uid) { return `${LOCAL_PREFIX}${uid}`; }

export function readEwaLocalState(uid) {
  if (!uid) return null;
  try {
    const raw = localStorage.getItem(localKey(uid));
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

export function writeEwaLocalState(uid, patch) {
  if (!uid) return;
  try {
    const current = readEwaLocalState(uid) || {};
    localStorage.setItem(localKey(uid), JSON.stringify({ ...current, ...patch, updatedAtMs: Date.now() }));
  } catch (_) { /* Private browsing/storage limits must never block entering the game. */ }
}

export function timestampToMs(value) {
  if (!value) return null;
  if (typeof value.toMillis === "function") return value.toMillis();
  if (typeof value.seconds === "number") return value.seconds * 1000;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function getEwaAvailableAtMs(uid, userData = {}) {
  return timestampToMs(userData.maerwenIntroAvailableAt)
    ?? readEwaLocalState(uid)?.availableAtMs
    ?? null;
}

export function shouldAutoStartEwaIntro(uid, userData = {}) {
  const local = readEwaLocalState(uid) || {};
  if (TERMINAL.has(local.status) && userData.maerwenIntroStatus === "pending") return false;
  const status = userData.maerwenIntroStatus || local.status;
  const availableAt = getEwaAvailableAtMs(uid, userData);
  return status === "pending" && availableAt !== null;
}

export function isEwaReplayAvailable(uid, userData = {}, now = Date.now()) {
  const availableAt = getEwaAvailableAtMs(uid, userData);
  return availableAt !== null && now >= availableAt && now - availableAt < INTRO_HOURS * 60 * 60 * 1000;
}

export function getEwaIntroStep(uid, userData = {}) {
  const localStep = readEwaLocalState(uid)?.step;
  const cloudStep = userData.maerwenIntroStep;
  const validLocal = Number.isInteger(localStep) && localStep >= 0 ? localStep : 0;
  const validCloud = Number.isInteger(cloudStep) && cloudStep >= 0 ? cloudStep : 0;
  const step = Math.max(validLocal, validCloud);
  return Number.isInteger(step) && step >= 0 ? step : 0;
}

export async function loadEwaUserData(uid) {
  const local = readEwaLocalState(uid) || {};
  try {
    const snap = await getDoc(doc(db, "users", uid));
    const data = snap.exists() ? snap.data() : {};
    // A terminal local state protects the player if the completion write was interrupted.
    if (TERMINAL.has(local.status) && data.maerwenIntroStatus === "pending") {
      return { ...data, __ewaRemoteStatus: data.maerwenIntroStatus, maerwenIntroStatus: local.status, maerwenIntroStep: local.step };
    }
    return data;
  } catch (error) {
    console.warn("[Ewa] Could not load guide state; using safe local fallback.", error);
    return local;
  }
}

export async function initialiseEwaIntro(uid, character = {}) {
  const availableAtMs = Date.now();
  const characterContext = Object.fromEntries(["name", "kingdom", "continent", "location", "deity", "blessing", "level", "rank", "profession", "professionXp", "faithLevel"]
    .filter(key => character[key] !== undefined).map(key => [key, character[key]]));
  writeEwaLocalState(uid, { availableAtMs, status: "pending", step: 0, character: characterContext });
  try {
    await setDoc(doc(db, "users", uid), {
      maerwenIntroAvailableAt: serverTimestamp(),
      maerwenIntroStatus: "pending",
      maerwenIntroStep: 0,
    }, { merge: true });
    return true;
  } catch (error) {
    console.warn("[Ewa] Intro state saved locally; Firestore will be retried on later use.", error);
    return false;
  }
}

export async function saveEwaIntroProgress(uid, step, status = "pending") {
  writeEwaLocalState(uid, { step, status });
  try {
    await setDoc(doc(db, "users", uid), {
      maerwenIntroStep: step,
      maerwenIntroStatus: status,
    }, { merge: true });
    return true;
  } catch (error) {
    console.warn("[Ewa] Intro progress saved locally; Firestore write failed.", error);
    return false;
  }
}

export async function syncEwaLocalState(uid, userData = {}) {
  const local = readEwaLocalState(uid);
  const remoteStatus = userData.__ewaRemoteStatus ?? userData.maerwenIntroStatus;
  if (!local || TERMINAL.has(remoteStatus)) return;
  const patch = {};
  if (local.availableAtMs && !userData.maerwenIntroAvailableAt) patch.maerwenIntroAvailableAt = new Date(local.availableAtMs);
  if (local.status === "pending") {
    if (userData.maerwenIntroStatus && userData.maerwenIntroStatus !== "pending") return;
    patch.maerwenIntroStatus = "pending";
    patch.maerwenIntroStep = Math.max(local.step || 0, userData.maerwenIntroStep || 0);
  } else if (TERMINAL.has(local.status)) {
    patch.maerwenIntroStep = local.step ?? 0;
    patch.maerwenIntroStatus = local.status;
  } else {
    return;
  }
  try {
    await setDoc(doc(db, "users", uid), patch, { merge: true });
  } catch (error) {
    console.warn("[Ewa] Could not sync local intro status yet.", error);
  }
}

export function launchEwaIntro({ replay = false } = {}) {
  window.location.href = replay ? "ewa-intro.html?replay=1" : "ewa-intro.html";
}
