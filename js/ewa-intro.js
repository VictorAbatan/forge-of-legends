import { auth, db } from "../firebase/firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getIntroLine, INTRODUCTION_LINES } from "./ewa-content.js?v=1";
import {
  getEwaIntroStep, loadEwaUserData, readEwaLocalState,
  saveEwaIntroProgress, shouldAutoStartEwaIntro, syncEwaLocalState,
} from "./ewa-state.js?v=1";

const isReplay = new URLSearchParams(location.search).get("replay") === "1";
const REPLAY_KEY = "fol.maerwen-intro-replay-step";
const els = {
  text: document.getElementById("ewa-intro-text"),
  portrait: document.getElementById("ewa-intro-portrait"),
  continue: document.getElementById("ewa-intro-continue"),
  skip: document.getElementById("ewa-intro-skip"),
  fill: document.getElementById("ewa-intro-progress-fill"),
  label: document.getElementById("ewa-intro-progress-label"),
  notice: document.getElementById("ewa-intro-notice"),
};

let uid = null;
let character = {};
let step = 0;
let busy = false;
const introPoseFiles = {
  welcoming: "welcoming ewa-1024.png",
  explaining: "explaining ewa-1024.png",
  thoughtful: "thoughtful ewa-1024.png",
  magical: "magical ewa-1024.png",
  travelling: "travelling ewa-1024.png",
};

function setNotice(message) {
  els.notice.textContent = message;
  els.notice.hidden = !message;
}

function revealEwa() {
  window.setTimeout(() => els.portrait.closest(".ewa-intro-portrait-wrap")?.classList.add("has-arrived"), 520);
}

function setPose(pose) {
  const filename = introPoseFiles[pose] || introPoseFiles.welcoming;
  const nextSrc = `../assets/art/characters/ewa-optimized/${encodeURIComponent(filename)}`;
  const portraitWrap = els.portrait.closest(".ewa-intro-portrait-wrap");
  if (portraitWrap) portraitWrap.dataset.pose = pose;
  if (els.portrait.getAttribute("src") === nextSrc) return;
  els.portrait.classList.add("is-changing");
  const img = new Image();
  img.onload = () => {
    els.portrait.src = nextSrc;
    requestAnimationFrame(() => els.portrait.classList.remove("is-changing"));
  };
  img.onerror = () => els.portrait.classList.remove("is-changing");
  img.src = nextSrc;
}

function renderStep() {
  const last = INTRODUCTION_LINES.length - 1;
  step = Math.max(0, Math.min(step, last));
  const line = getIntroLine(step, character);
  const portraitWrap = els.portrait.closest(".ewa-intro-portrait-wrap");
  portraitWrap?.classList.remove("is-speaking");
  if (portraitWrap) {
    portraitWrap.dataset.pose = line.pose;
    requestAnimationFrame(() => portraitWrap.classList.add("is-speaking"));
    window.setTimeout(() => portraitWrap.classList.remove("is-speaking"), 900);
  }
  els.text.classList.add("is-changing");
  window.setTimeout(() => {
    els.text.textContent = line.text;
    els.text.classList.remove("is-changing");
  }, 100);
  setPose(line.pose);
  els.label.textContent = `${step + 1} / ${INTRODUCTION_LINES.length}`;
  els.fill.style.width = `${((step + 1) / INTRODUCTION_LINES.length) * 100}%`;
  els.continue.innerHTML = step === last ? 'ENTER THE FORGE <span aria-hidden="true">→</span>' : 'CONTINUE <span aria-hidden="true">→</span>';
}

function continueToWorld(status) {
  if (busy) return;
  busy = true;
  els.continue.disabled = true;
  els.skip.disabled = true;
  const nextStep = status === "completed" ? INTRODUCTION_LINES.length : step;
  if (isReplay) {
    try { sessionStorage.removeItem(REPLAY_KEY); } catch (_) {}
    location.href = "dashboard.html";
    return;
  }
  void saveEwaIntroProgress(uid, nextStep, status);
  // Navigation is immediate. Local progress is written synchronously first, so a slow
  // Firestore request can never hold the player inside onboarding.
  location.href = "dashboard.html";
}

els.continue.addEventListener("click", () => {
  if (busy) return;
  if (step >= INTRODUCTION_LINES.length - 1) {
    continueToWorld("completed");
    return;
  }
  step += 1;
  renderStep();
  if (isReplay) {
    try { sessionStorage.setItem(REPLAY_KEY, String(step)); } catch (_) {}
  } else {
    void saveEwaIntroProgress(uid, step, "pending");
  }
});

els.skip.addEventListener("click", () => {
  continueToWorld(isReplay ? "replay" : "skipped");
});

onAuthStateChanged(auth, async (user) => {
  if (!user) { location.replace("auth.html"); return; }
  uid = user.uid;
  try {
    const [userData, charSnap] = await Promise.all([
      loadEwaUserData(uid),
      getDoc(doc(db, "characters", uid)).catch(error => { console.warn("[Ewa] Character read failed.", error); return null; }),
    ]);
    if (!isReplay && !shouldAutoStartEwaIntro(uid, userData)) {
      location.replace("dashboard.html");
      return;
    }
    if (!isReplay) await syncEwaLocalState(uid, userData);
    if (charSnap?.exists()) character = charSnap.data() || {};
    else {
      const local = readEwaLocalState(uid);
      character = local?.character || {};
      setNotice("Some details are taking a moment to arrive. You can continue now, or skip into the Forge.");
    }
    if (isReplay) {
      try { step = Math.max(0, Number(sessionStorage.getItem(REPLAY_KEY)) || 0); } catch (_) { step = 0; }
    } else {
      step = getEwaIntroStep(uid, userData);
      if (step >= INTRODUCTION_LINES.length) {
        void saveEwaIntroProgress(uid, INTRODUCTION_LINES.length, "completed");
        location.replace("dashboard.html");
        return;
      }
    }
    renderStep();
    // Let the scene settle before Ẹwà makes her entrance. The pending step is already
    // persisted by the existing local/cloud flow, so an interrupted load can resume.
    revealEwa();
  } catch (error) {
    console.error("[Ewa] Introduction could not initialise safely.", error);
    if (!isReplay && !shouldAutoStartEwaIntro(uid, {})) {
      location.replace("dashboard.html");
      return;
    }
    character = readEwaLocalState(uid)?.character || {};
    step = isReplay ? 0 : getEwaIntroStep(uid, {});
    setNotice("Your guide is here, though the realm's records are slow. You can still continue or skip into the Forge.");
    renderStep();
    revealEwa();
  }
});
