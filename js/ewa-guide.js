import { getEwaDialogue, getEwaTopics, EWA_CATEGORIES } from "./ewa-content.js?v=1";
import { getEwaAvailableAtMs, launchEwaIntro, loadEwaUserData, isEwaReplayAvailable, syncEwaLocalState } from "./ewa-state.js?v=1";

const portraitFiles = {
  master: "master ewa-1024.png",
  explaining: "explaining ewa-1024.png",
  thoughtful: "thoughtful ewa-1024.png",
  magical: "magical ewa-1024.png",
  travelling: "travelling ewa-1024.png",
};

const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[ch]);

export function initEwaGuide(initialCharacter, uid) {
  const root = document.getElementById("ewa-guide");
  if (!root || !uid) return;
  const character = initialCharacter || {};
  const topics = getEwaTopics();
  const categoryRoot = root.querySelector("#ewa-guide-categories");
  const topicTitle = root.querySelector("#ewa-guide-topic-title");
  const dialogue = root.querySelector("#ewa-guide-dialogue");
  const portrait = root.querySelector("#ewa-guide-portrait");
  const poseName = root.querySelector("#ewa-guide-pose-name");
  const portraitFrame = root.querySelector(".ewa-guide-portrait-frame");
  const previous = root.querySelector("#ewa-guide-previous");
  const next = root.querySelector("#ewa-guide-next");
  const count = root.querySelector("#ewa-guide-count");
  const replayShortcut = document.getElementById("overview-watch-intro");
  let selectedId = "overview";
  let expandedCategory = "essentials";
  let replayTimer = null;

  function renderCategories() {
    categoryRoot.innerHTML = EWA_CATEGORIES.map(category => {
      const open = expandedCategory === category.id;
      const itemButtons = open ? category.topics.map(topicId => {
        const entry = topics.find(item => item.id === topicId);
        if (!entry) return "";
        return `<button class="ewa-topic-button${selectedId === topicId ? " is-selected" : ""}" type="button" data-topic="${esc(topicId)}" aria-current="${selectedId === topicId ? "page" : "false"}">${esc(entry.title)}</button>`;
      }).join("") : "";
      return `<section class="ewa-category${open ? " is-open" : ""}">
        <button class="ewa-category-button" type="button" data-category="${esc(category.id)}" aria-expanded="${open}">
          <span class="ewa-category-icon" aria-hidden="true">${esc(category.icon)}</span><span>${esc(category.label)}</span><span class="ewa-category-chevron" aria-hidden="true">⌄</span>
        </button>
        <div class="ewa-topic-list"${open ? "" : " hidden"}>${itemButtons}</div>
      </section>`;
    }).join("");
  }

  function refreshReplayShortcut(userData = {}) {
    if (!replayShortcut) return;
    if (replayTimer) window.clearTimeout(replayTimer);
    const visible = isEwaReplayAvailable(uid, userData);
    replayShortcut.hidden = !visible;
    if (visible) {
      const start = getEwaAvailableAtMs(uid, userData);
      const wait = start ? Math.max(1000, 24 * 60 * 60 * 1000 - (Date.now() - start) + 100) : 1000;
      replayTimer = window.setTimeout(() => refreshReplayShortcut(userData), Math.min(wait, 2_147_000_000));
    }
  }

  function renderDialogue() {
    const index = Math.max(0, topics.findIndex(topic => topic.id === selectedId));
    const topic = topics[index] || topics[0];
    if (!topic) return;
    const entry = getEwaDialogue(topic.id, window._charData || character);
    topicTitle.textContent = `${topic.categoryLabel} · ${entry.title}`;
    dialogue.classList.add("is-changing");
    window.setTimeout(() => {
      dialogue.textContent = entry.text;
      dialogue.classList.remove("is-changing");
    }, 100);
    count.textContent = `${index + 1} / ${topics.length}`;
    previous.disabled = index === 0;
    next.disabled = index === topics.length - 1;
    const filename = portraitFiles[entry.pose] || portraitFiles.master;
    root.dataset.pose = entry.pose || "master";
    portraitFrame?.classList.add("is-speaking");
    window.setTimeout(() => portraitFrame?.classList.remove("is-speaking"), 650);
    const src = `../assets/art/characters/ewa-optimized/${encodeURIComponent(filename)}`;
    if (portrait.getAttribute("src") !== src) {
      portrait.classList.add("is-changing");
      const probe = new Image();
      probe.onload = () => {
        portrait.src = src;
        poseName.textContent = entry.pose === "master" ? "AT YOUR SERVICE" : entry.title.toUpperCase();
        requestAnimationFrame(() => portrait.classList.remove("is-changing"));
      };
      probe.onerror = () => portrait.classList.remove("is-changing");
      probe.src = src;
    } else {
      poseName.textContent = entry.pose === "master" ? "AT YOUR SERVICE" : entry.title.toUpperCase();
    }
    renderCategories();
  }

  categoryRoot.addEventListener("click", event => {
    const categoryButton = event.target.closest("[data-category]");
    if (categoryButton) {
      const id = categoryButton.dataset.category;
      expandedCategory = expandedCategory === id ? "" : id;
      if (expandedCategory && !EWA_CATEGORIES.find(item => item.id === id)?.topics.includes(selectedId)) {
        selectedId = EWA_CATEGORIES.find(item => item.id === id)?.topics[0] || selectedId;
      }
      renderDialogue();
      return;
    }
    const topicButton = event.target.closest("[data-topic]");
    if (topicButton) {
      selectedId = topicButton.dataset.topic;
      expandedCategory = topicButton.closest(".ewa-category")?.querySelector("[data-category]")?.dataset.category || expandedCategory;
      renderDialogue();
    }
  });
  previous.addEventListener("click", () => {
    const i = topics.findIndex(topic => topic.id === selectedId);
    if (i > 0) { selectedId = topics[i - 1].id; expandedCategory = topics[i - 1].categoryId; renderDialogue(); }
  });
  next.addEventListener("click", () => {
    const i = topics.findIndex(topic => topic.id === selectedId);
    if (i >= 0 && i < topics.length - 1) { selectedId = topics[i + 1].id; expandedCategory = topics[i + 1].categoryId; renderDialogue(); }
  });
  root.querySelector("#ewa-guide-replay").addEventListener("click", () => launchEwaIntro({ replay: true }));
  document.getElementById("ewa-guide-return")?.addEventListener("click", () => window.switchPanel?.("home"));
  replayShortcut?.addEventListener("click", () => launchEwaIntro({ replay: true }));

  window._refreshEwaGuide = () => {
    renderDialogue();
    loadEwaUserData(uid).then(refreshReplayShortcut).catch(() => refreshReplayShortcut({}));
  };
  renderDialogue();
  loadEwaUserData(uid).then(data => {
    void syncEwaLocalState(uid, data);
    refreshReplayShortcut(data);
  }).catch(() => refreshReplayShortcut({}));
}
