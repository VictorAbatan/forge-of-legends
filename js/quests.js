// Daily and story quests for the player dashboard.
export function createQuestSystem({
  db, collection, query, where, orderBy, limit, onSnapshot, addDoc,
  serverTimestamp, getDocs, doc, updateDoc, getDoc, setDoc,
  getUid, getCharData, claimQuestSubmission: _claimQuestSubmission,
  questClaimCall: _questClaimCall, finishRewardLocal: _finishRewardLocal, logActivity,
}) {
// ── Load public story quests from Firestore ──
// Dismissed quest IDs for this player (completed/closed cards they've cleared from view)
if (!window._dismissedStoryQuests) {
  // Persist dismissed IDs in localStorage so they survive page refresh
  try {
    const _saved = JSON.parse(localStorage.getItem('dismissedStoryQuests') || '[]');
    window._dismissedStoryQuests = new Set(_saved);
  } catch(e) { window._dismissedStoryQuests = new Set(); }
}

let _storyQuestsUnsub = null;
// IDs seen on first snapshot — used to skip notifying for pre-existing quests
if (!window._knownStoryQuestIds) window._knownStoryQuestIds = null;

function loadPublicStoryQuests() {
  if (_storyQuestsUnsub) { _storyQuestsUnsub(); _storyQuestsUnsub = null; window._knownStoryQuestIds = null; }
  // Return a Promise that resolves after the FIRST snapshot so callers that
  // await this are guaranteed STORY_QUESTS is populated before continuing.
  return new Promise((resolve, reject) => {
  let _resolved = false;
  try {
    const q = query(
      collection(db, "storyQuests"),
      where("assignedTo", "==", null),
      orderBy("createdAt", "desc"),
      limit(100)
    );
    _storyQuestsUnsub = onSnapshot(q, snap => {
      const now = Date.now();
      const isInitialLoad = window._knownStoryQuestIds === null;

      // On first snapshot, seed the known-IDs set — no notifications for existing quests
      if (isInitialLoad) {
        window._knownStoryQuestIds = new Set(snap.docs.map(d => d.id));
      }

      STORY_QUESTS.length = 0;
      snap.forEach(docSnap => {
        const d = docSnap.data();
        const expiresAt = d.expiresAt?.toDate?.() || null;
        const isExpired = expiresAt && expiresAt.getTime() < now;
        const firestoreStatus = d.status || "active";
        const effectiveStatus = (firestoreStatus === "closed" || isExpired) ? "closed" : "active";
        // One-time quest: if completedBy has any entry AND completionType is one_time,
        // treat as closed for players who haven't completed it themselves
        const completionType = d.completionType || 'open';
        const completedBy    = d.completedBy || [];
        const alreadyDoneByMe = completedBy.some(c => c.uid === getUid());
        const lockedOut = completionType === 'one_time' && completedBy.length > 0 && !alreadyDoneByMe;
        const oneTimeEffectiveStatus = lockedOut ? 'closed' : effectiveStatus;

        STORY_QUESTS.push({
          id: docSnap.id,
          title: d.title,
          desc: d.description || d.desc || "",
          type: d.objectives ? "objectives" : "generic",
          objectives: d.objectives || [],
          reward: {
            xp: d.reward?.exp || d.reward?.xp || 0,
            gold: d.reward?.gold || 0,
            item: (d.reward?.items && d.reward.items.length > 0) ? d.reward.items[0] : null
          },
          unlockRank: d.unlockRank || "Wanderer",
          target: d.target || 1,
          expiresAt,
          status: oneTimeEffectiveStatus,
          completionType,
          lockedOut,
        });
      });

      // Notify player about newly posted story quests (skip on initial page load)
      if (!isInitialLoad && getUid()) {
        snap.docChanges().forEach(change => {
          if (change.type !== 'added') return;
          const id = change.doc.id;
          if (window._knownStoryQuestIds.has(id)) return;
          window._knownStoryQuestIds.add(id);
          const d = change.doc.data();
          // Skip if already closed or expired
          const exAt = d.expiresAt?.toDate?.() || null;
          if (d.status === 'closed' || (exAt && exAt.getTime() < now)) return;
          const rewardParts = [];
          if (d.reward?.gold) rewardParts.push('\uD83E\uDE99 ' + d.reward.gold + ' gold');
          if (d.reward?.exp)  rewardParts.push('\u2728 ' + d.reward.exp + ' EXP');
          const rewardStr = rewardParts.length ? ' — Reward: ' + rewardParts.join(' · ') : '';
          addDoc(collection(db, 'notifications'), {
            uid: getUid(),
            message: '\uD83D\uDCDC <b>New Story Quest:</b> <b>' + d.title + '</b> has been posted by a deity!' + rewardStr,
            read: false,
            type: 'quest-new-story',
            timestamp: serverTimestamp(),
          }).catch(e => console.warn('Story quest notification failed:', e));
        });
      }

      _renderStoryQuests();
      // Resolve on first snapshot so awaiting callers can proceed
      if (!_resolved) { _resolved = true; resolve(); }
    }, e => { console.error("Failed to load story quests:", e); if (!_resolved) { _resolved = true; reject(e); } });
  } catch (e) {
    console.error("Failed to load story quests:", e);
    if (!_resolved) { _resolved = true; reject(e); }
  }
  }); // end Promise
}


// ═══════════════════════════════════════════════════
//  QUEST SYSTEM (Daily + Story)
//  (Faction Quests handled in Faction panel; World Dev quests removed)
// ═══════════════════════════════════════════════════

// ── Daily quest config ──
const DAILY_QUESTS = {
  hunter:   { target: 20, label: "Hunter's Routine",  reward: { xp:10,  gold:50,  item:{ name:"Iron",        qty:1 } } },
  gatherer: { target: 20, label: "Gatherer's Duty",   reward: { xp:10,  gold:50,  item:{ name:"Minor HP Potion", qty:1 } } },
  market:   { target: 5,  label: "Market Hustle",     reward: { xp:10,  gold:60,  item:{ name:"Herb Fish Soup",  qty:1 } } },
  potions:  { target: 2,  label: "Prepared Mind",     reward: { xp:10,  gold:50,  item:{ name:"Iron",        qty:1 } } },
  food:     { target: 2,  label: "Gusto",             reward: { xp:10,  gold:50,  item:{ name:"Minor HP Potion", qty:1 } } },
  explorer: { target: 3,  label: "Explorer's Path",   reward: { xp:20,  gold:80,  item:{ name:"Iron",        qty:2 } } },
  slayer:   { target: 5,  label: "Combat Drills",     reward: { xp:20,  gold:100, item:{ name:"Dragon Scales",   qty:2 } } },
};
const DAILY_BONUS = { gold: 200 };

// ── Story quest config ──
const STORY_QUESTS = [];

// ── In-memory state ──
window._questProgress   = {};
window._completedQuests = new Set();
window._bonusClaimed    = false;
window._storyProgress   = {};
if (!window._storyQuestDone) window._storyQuestDone = {}; // in-memory session guard — never persisted

// ── Helpers ──
function _getDailyProgress(id) {
  const p = window._questProgress[id];
  if (id === "explorer") return p instanceof Set ? p.size : 0;
  return p || 0;
}

function _renderQuestProgress() {
  Object.keys(DAILY_QUESTS).forEach(id => {
    const q    = DAILY_QUESTS[id];
    const prog = _getDailyProgress(id);
    const done = window._completedQuests.has(id);
    const item = document.querySelector(`[data-quest="${id}"]`);
    if (!item) return;
    let label = item.querySelector(".dq-progress");
    if (!label) {
      label = document.createElement("div");
      label.className = "dq-progress";
      item.querySelector(".dq-info").appendChild(label);
    }
    label.textContent = done ? "✓ Complete" : `${prog} / ${q.target}`;
    label.style.color = done ? "var(--gold)" : "var(--text-dim)";
    if (done) item.classList.add("completed");
  });
}

// Track active tab: 'active' | 'completed' | 'closed'
if (!window._sqActiveTab) window._sqActiveTab = 'active';

function _renderStoryQuests() {
  const container = document.getElementById('story-quests-list');
  if (!container) return;
  // Preserve which quest bodies are currently open so a re-render doesn't slam them shut
  const _openIds = new Set();
  container.querySelectorAll('.sq-item').forEach(el => {
    const body = el.querySelector('.sq-body');
    if (body && body.style.display !== 'none') _openIds.add(el.dataset.questId);
  });
  container.innerHTML = '';

  if (!STORY_QUESTS.length) {
    container.innerHTML = '<div class="story-quest-empty">No story quests yet.</div>';
    return;
  }

  const now = Date.now();

  // Classify each quest into its bucket
  const buckets = { active: [], completed: [], closed: [] };
  STORY_QUESTS.forEach(q => {
    const sp   = window._storyProgress[q.id] || { count: 0, done: false, locations: new Set() };
    const done = sp.done;
    // Re-check expiry live (timer may have run out since load)
    const isExpired = q.expiresAt && q.expiresAt.getTime() < now;
    const isClosed  = q.status === 'closed' || isExpired;
    if (done) {
      buckets.completed.push(q);
    } else if (isClosed) {
      buckets.closed.push(q);
    } else {
      buckets.active.push(q);
    }
  });

  // ── Tab bar ──────────────────────────────────────────
  const counts = {
    active:    buckets.active.length,
    completed: buckets.completed.length,
    closed:    buckets.closed.length,
  };
  const tabBar = document.createElement('div');
  tabBar.className = 'sq-tab-bar';
  ['active','completed','closed'].forEach(tab => {
    const btn = document.createElement('button');
    btn.className = `sq-tab${window._sqActiveTab === tab ? ' sq-tab--on' : ''}`;
    btn.dataset.tab = tab;
    btn.innerHTML = `${tab.charAt(0).toUpperCase()+tab.slice(1)} <span class="sq-tab-count">${counts[tab]}</span>`;
    btn.onclick = () => { window._sqActiveTab = tab; _renderStoryQuests(); };
    tabBar.appendChild(btn);
  });
  container.appendChild(tabBar);

  // ── Quest list for current tab ───────────────────────
  const list = buckets[window._sqActiveTab];
  if (!list.length) {
    const empty = document.createElement('div');
    empty.className = 'story-quest-empty';
    const labels = { active: 'No active story quests.', completed: 'No completed quests yet.', closed: 'No closed quests.' };
    empty.textContent = labels[window._sqActiveTab];
    container.appendChild(empty);
    return;
  }

  list.forEach(q => {
    const sp      = window._storyProgress[q.id] || { count: 0, done: false, locations: new Set() };
    const prog    = q.type === "locations" ? (sp.locations instanceof Set ? sp.locations.size : sp.count) : sp.count;
    const done    = sp.done;
    const isExpired = q.expiresAt && q.expiresAt.getTime() < now;
    const isClosed  = q.status === 'closed' || isExpired;
    const pct     = Math.min(100, Math.round((prog / q.target) * 100));
    const isDismissed = window._dismissedStoryQuests.has(q.id);
    if (isDismissed) return; // player deleted it from their view

    // Build expiry label
    let expiryHtml = '';
    if (q.expiresAt) {
      if (isClosed) {
        expiryHtml = `<span class="sq-expiry sq-expiry--expired">⏱ Expired ${q.expiresAt.toLocaleString()}</span>`;
      } else {
        expiryHtml = `<span class="sq-expiry">⏱ Expires ${q.expiresAt.toLocaleString()}</span>`;
      }
    }

    const descHtml = (q.desc||"").split(/\n+/).map(p => p ? `<p style='margin:0 0 8px 0'>${p}</p>` : '').join('');

    // Delete button — only for completed and closed tabs
    const canDelete = done || isClosed;
    const deleteBtn = canDelete
      ? `<button class="sq-delete-btn" title="Dismiss from your view" onclick="event.stopPropagation();window._dismissStoryQuest('${q.id}')">✕ Dismiss</button>`
      : '';

    // Status badge
    let badge = '';
    if (done)           badge = `<span class="sq-badge sq-badge--completed">✓ Completed</span>`;
    else if (q.lockedOut) badge = `<span class="sq-badge sq-badge--closed">🔒 Claimed</span>`;
    else if (isClosed)    badge = `<span class="sq-badge sq-badge--closed">✕ Closed</span>`;
    else                  badge = `<span class="sq-badge sq-badge--active">● Active</span>`;

    const el = document.createElement('div');
    el.className = `story-quest-item sq-item${done ? ' sq-item--completed' : isClosed ? ' sq-item--closed' : ''}`;
    el.dataset.questId = q.id;

    el.innerHTML = `
      <div class="sq-header" onclick="window._toggleSqItem(this)">
        <div class="sq-header-left">
          ${badge}
          <span class="sq-title">${q.title}</span>
        </div>
        <div class="sq-header-right">
          ${deleteBtn}
          <span class="sq-chevron">▾</span>
        </div>
      </div>
      <div class="sq-body" style="display:none">
        <div class="dq-desc">${descHtml}</div>
        ${q.objectives && q.objectives.length ? `
        <ul class="sq-objectives">
          ${q.objectives.map(obj => `<li class="sq-objective-item">📌 ${obj}</li>`).join('')}
        </ul>` : ''}
        ${expiryHtml}
        ${q.lockedOut ? `<div class="sq-closed-note">🔒 This quest has already been claimed by another player.</div>` : !isClosed ? (() => {
          const sub = window._questSubmissions?.[q.id];
          if (done) {
            return `<div class="dq-progress" style="color:var(--gold)">✓ Complete — Reward claimed</div>`;
          } else if (sub === 'approved') {
            return `<div class="dq-progress" style="color:var(--gold)">✓ Approved by deity</div>`;
          } else if (sub === 'pending') {
            return `<div class="sq-pending-note">⏳ Awaiting deity approval…</div>`;
          } else if (sub === 'rejected') {
            return `<div class="sq-rejected-note">✕ Submission rejected — check your notifications for details.</div>
                    <button class="sq-submit-btn" onclick="event.stopPropagation();window._submitQuestForReview('${q.id}','${q.title.replace(/'/g,"\\'").replace(/"/g,'&quot;')}')">↩ Resubmit</button>`;
          } else {
            return `<button class="sq-submit-btn" onclick="event.stopPropagation();window._submitQuestForReview('${q.id}','${q.title.replace(/'/g,"\\'").replace(/"/g,'&quot;')}')">📜 Submit for Review</button>`;
          }
        })() : `<div class="sq-closed-note">This quest has closed. Tasks completed before closing are not rewarded.</div>`}
        <div class="dq-reward">↳ +${q.reward.xp} EXP · +${q.reward.gold} Coins${q.reward.item ? ` · ${q.reward.item.qty}× ${q.reward.item.name}` : ''}</div>
      </div>`;
    // Restore open state if this card was open before the re-render
    if (_openIds.has(q.id)) {
      const body = el.querySelector('.sq-body');
      const chevron = el.querySelector('.sq-chevron');
      if (body) body.style.display = 'block';
      if (chevron) chevron.textContent = '▴';
    }
    container.appendChild(el);
  });
}

// Toggle story quest accordion item
window._toggleSqItem = function(headerEl) {
  const body = headerEl.closest('.sq-item')?.querySelector('.sq-body');
  const chevron = headerEl.querySelector('.sq-chevron');
  if (!body) return;
  const isOpen = body.style.display !== 'none';
  body.style.display = isOpen ? 'none' : 'block';
  if (chevron) chevron.textContent = isOpen ? '▾' : '▴';
};

// Dismiss a completed/closed quest from the player's view
window._dismissStoryQuest = function(questId) {
  window._dismissedStoryQuests.add(questId);
  try { localStorage.setItem('dismissedStoryQuests', JSON.stringify([...window._dismissedStoryQuests])); } catch(e) {}
  _renderStoryQuests();
};

// ── Quest submission state: questId → 'pending' | 'approved' | 'rejected' ──
if (!window._questSubmissions) window._questSubmissions = {};
let _questSubUnsub = null; // unsubscribe handle — prevents stacked listeners

window._loadQuestSubmissions = async function() {
  if (!getUid()) return;
  // Tear down any existing listener before registering a new one
  if (_questSubUnsub) { _questSubUnsub(); _questSubUnsub = null; }
  try {
    const q = query(collection(db, 'questSubmissions'), where('uid', '==', getUid()));
    // Live listener for status changes (approval/rejection by deity)
    _questSubUnsub = onSnapshot(q, snap => {
      window._questSubmissions = {};
      snap.forEach(d => {
        const data = d.data();
        window._questSubmissions[data.questId] = data.status;
        // Guard uses BOTH:
        // Guard uses BOTH:
        // 1. data.rewarded — persisted on the submission doc; survives reloads
        // 2. _storyQuestDone[questId] — in-memory flag for same-session double-fire
        //    (intentionally NOT persisted — data.rewarded handles reload safety)
        if (data.status === 'approved' && !data.rewarded && !window._storyQuestDone[data.questId]) {
          const quest = STORY_QUESTS.find(sq => sq.id === data.questId);
          if (quest) {
            // The SERVER pays (claimQuestSubmissionReward) and flags the submission in one
            // transaction. The in-memory flag stops a double fire while the call runs; it is
            // cleared only after a network-type failure so the next snapshot retries.
            window._storyQuestDone[data.questId] = true;
            _claimQuestSubmission('story', data.questId).then(res => {
              if (!res.ok) {
                if (res.retry) delete window._storyQuestDone[data.questId];
                else if (res.code !== 'functions/already-exists') window.showToast(`⚠️ Quest reward: ${res.message || 'could not be paid.'}`, 'error');
                return;
              }
              _completeStoryQuest(quest, res.result);
            });
          }
        }
      });
      _renderStoryQuests();
    });
  } catch(e) { console.error('Failed to load quest submissions:', e); }
};

window._submitQuestForReview = async function(questId, questTitle) {
  if (!getUid() || !getCharData()) return;
  // ── Dead player restriction ───────────────────────────────────────────────
  if (getCharData().isDead) {
    window.showToast("☠️ You are dead. You cannot submit quests.", "error"); return;
  }
  const existing = window._questSubmissions[questId];
  if (existing === 'pending')   return window.showToast('Already submitted — awaiting approval.', 'info');
  if (existing === 'approved')  return window.showToast('Already approved!', 'info');

  // Show structured submission modal
  document.getElementById('sq-submit-modal')?.remove();
  const modal = document.createElement('div');
  modal.id = 'sq-submit-modal';
  modal.style.cssText = 'position:fixed;top:0;left:0;width:100vw;height:100vh;background:rgba(0,0,0,0.6);z-index:10000;display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box';
  modal.innerHTML = `
    <div style="background:var(--ink2);border-radius:14px;border:1px solid var(--border);max-width:480px;width:100%;padding:24px;box-shadow:0 8px 40px #0008;max-height:90vh;overflow-y:auto">
      <div style="font-family:var(--font-mono);font-size:0.7rem;color:var(--gold-dim);letter-spacing:0.1em;text-transform:uppercase;margin-bottom:4px">Submit for Review</div>
      <div style="font-weight:700;font-size:1.05rem;color:var(--gold);margin-bottom:16px">${questTitle}</div>

      <div style="margin-bottom:12px">
        <label style="font-size:0.78rem;font-family:var(--font-mono);color:var(--text-dim);letter-spacing:0.05em;display:block;margin-bottom:5px">📍 WHERE did you complete this?</label>
        <input id="sq-proof-location" type="text" placeholder="e.g. Whitecrest Village" maxlength="80"
          style="width:100%;box-sizing:border-box;background:var(--ink3);border:1px solid var(--border);border-radius:6px;padding:8px 10px;color:var(--text-light);font-size:0.9rem;outline:none">
      </div>

      <div style="margin-bottom:12px">
        <label style="font-size:0.78rem;font-family:var(--font-mono);color:var(--text-dim);letter-spacing:0.05em;display:block;margin-bottom:5px">⚔️ WHAT did you do? (be specific)</label>
        <textarea id="sq-proof-what" rows="3" maxlength="400" placeholder="e.g. Traveled to Whitecrest at dusk, fought 4 Blood Wolves near the shrine..."
          style="width:100%;box-sizing:border-box;background:var(--ink3);border:1px solid var(--border);border-radius:6px;padding:8px 10px;color:var(--text-light);font-size:0.9rem;outline:none;resize:vertical;font-family:inherit"></textarea>
      </div>

      <div style="margin-bottom:16px">
        <label style="font-size:0.78rem;font-family:var(--font-mono);color:var(--text-dim);letter-spacing:0.05em;display:block;margin-bottom:5px">👥 WITNESSES (optional, other player names)</label>
        <input id="sq-proof-witnesses" type="text" placeholder="e.g. PlayerA, PlayerB" maxlength="120"
          style="width:100%;box-sizing:border-box;background:var(--ink3);border:1px solid var(--border);border-radius:6px;padding:8px 10px;color:var(--text-light);font-size:0.9rem;outline:none">
      </div>

      <div id="sq-submit-error" style="color:#c08080;font-size:0.82rem;margin-bottom:10px;display:none"></div>
      <div style="display:flex;gap:10px">
        <button id="sq-submit-confirm" class="sq-submit-btn" style="margin-top:0;flex:1">📜 Submit</button>
        <button onclick="document.getElementById('sq-submit-modal').remove()"
          style="flex:0 0 auto;background:none;border:1px solid var(--border);border-radius:6px;color:var(--text-dim);font-family:var(--font-mono);font-size:0.8rem;padding:8px 16px;cursor:pointer">Cancel</button>
      </div>
    </div>`;
  document.body.appendChild(modal);
  modal.addEventListener('click', e => { if (e.target === modal) modal.remove(); });

  document.getElementById('sq-submit-confirm').onclick = async () => {
    const location = document.getElementById('sq-proof-location').value.trim();
    const what     = document.getElementById('sq-proof-what').value.trim();
    const witnesses = document.getElementById('sq-proof-witnesses').value.trim();
    const errEl    = document.getElementById('sq-submit-error');

    if (!location) { errEl.textContent = 'Please fill in where you completed this.'; errEl.style.display='block'; return; }
    if (!what)     { errEl.textContent = 'Please describe what you did.'; errEl.style.display='block'; return; }
    errEl.style.display = 'none';

    const btn = document.getElementById('sq-submit-confirm');
    btn.disabled = true; btn.textContent = 'Submitting…';

    try {
      // Fetch last 20 activity events for auto-snapshot
      let activitySnapshot = [];
      try {
        const actSnap = await getDocs(query(
          collection(db, 'activity', getUid(), 'events'),
          orderBy('timestamp', 'desc'),
          limit(20)
        ));
        actSnap.forEach(d => {
          const ev = d.data();
          const ts = ev.timestamp?.toDate?.()?.toLocaleString() || '';
          // Strip HTML tags for clean text
          const msg = (ev.message || '').replace(/<[^>]+>/g, '');
          activitySnapshot.push(`${ev.icon || ''} ${msg} — ${ts}`);
        });
      } catch(e) { console.warn('Could not fetch activity snapshot:', e); }

      const proof = { location, what, witnesses: witnesses || null };

      // ── One-time race-condition guard ─────────────────────────────────────
      // Before writing, check if ANY other player already has a pending or
      // approved submission for this quest. If so, the slot is already taken.
      const _sqLocal = STORY_QUESTS.find(q => q.id === questId);
      if (_sqLocal?.completionType === 'one_time') {
        const rivalSnap = await getDocs(query(
          collection(db, 'questSubmissions'),
          where('questId', '==', questId),
          where('status', 'in', ['pending', 'approved'])
        ));
        const rivalTaken = rivalSnap.docs.some(d => d.data().uid !== getUid());
        if (rivalTaken) {
          btn.disabled = false; btn.textContent = '📜 Submit';
          errEl.textContent = '🔒 This quest was just claimed by another player.';
          errEl.style.display = 'block';
          // Mark lockedOut in the local STORY_QUESTS entry so the card closes on next render
          _sqLocal.lockedOut = true;
          _sqLocal.status = 'closed';
          _renderStoryQuests();
          modal.remove();
          return;
        }
      }
      // ─────────────────────────────────────────────────────────────────────

      const existingQ = query(
        collection(db, 'questSubmissions'),
        where('uid', '==', getUid()),
        where('questId', '==', questId)
      );
      const existingSnap = await getDocs(existingQ);
      if (!existingSnap.empty) {
        await updateDoc(doc(db, 'questSubmissions', existingSnap.docs[0].id), {
          status: 'pending',
          submittedAt: serverTimestamp(),
          proof,
          activitySnapshot,
        });
      } else {
        await addDoc(collection(db, 'questSubmissions'), {
          questId,
          questTitle,
          uid: getUid(),
          playerName: getCharData().name || '?',
          playerRank:  getCharData().rank  || 'Wanderer',
          submittedAt: serverTimestamp(),
          status: 'pending',
          proof,
          activitySnapshot,
        });
      }
      window._questSubmissions[questId] = 'pending';
      modal.remove();
      _renderStoryQuests();
      window.showToast('📜 Submission sent — awaiting deity review.', 'success');
      logActivity('📜', `<b>Quest Submitted:</b> <b>${questTitle}</b> sent for deity review.`, '#c9a84c');
    } catch(e) {
      console.error('Quest submission failed:', e);
      btn.disabled = false; btn.textContent = '📜 Submit';
      errEl.textContent = 'Failed to submit. Try again.'; errEl.style.display='block';
    }
  };
};

// ── Progress incrementor ──
async function _incrementQuest(type, value = 1) {
  if (!getUid()) return;
  if (getCharData()?.isDead) return; // ── Dead player restriction ──
  if (type === "kill")    { window._questProgress.hunter = (window._questProgress.hunter||0) + value; await _checkDailyCompletion("hunter"); }
  if (type === "kill")    { window._questProgress.slayer = (window._questProgress.slayer||0) + value; await _checkDailyCompletion("slayer"); }
  if (type === "gather")  { window._questProgress.gatherer = (window._questProgress.gatherer||0) + value; await _checkDailyCompletion("gatherer"); }
  if (type === "listing") { window._questProgress.market = (window._questProgress.market||0) + value; await _checkDailyCompletion("market"); }
  if (type === "potion")  { window._questProgress.potions = (window._questProgress.potions||0) + value; await _checkDailyCompletion("potions"); }
  if (type === "food")    { window._questProgress.food = (window._questProgress.food||0) + value; await _checkDailyCompletion("food"); }
  if (type === "location") {
    if (!(window._questProgress.explorer instanceof Set)) window._questProgress.explorer = new Set();
    window._questProgress.explorer.add(value);
    await _checkDailyCompletion("explorer");
  }
  for (const q of STORY_QUESTS) {
    const sp = window._storyProgress[q.id] || { count:0, done:false, locations: new Set() };
    if (sp.done) continue;
    let progressed = false;
    if (q.type === "kills"      && type === "kill")      { sp.count += value; progressed = true; }
    if (q.type === "eliteKills" && type === "eliteKill") { sp.count += value; progressed = true; }
    if (q.type === "gathers"    && type === "gather")    { sp.count += value; progressed = true; }
    if (q.type === "listings"   && type === "listing")   { sp.count += value; progressed = true; }
    if (q.type === "locations"  && type === "location")  {
      if (!sp.locations) sp.locations = new Set();
      sp.locations.add(value); sp.count = sp.locations.size; progressed = true;
    }
    if (progressed) {
      window._storyProgress[q.id] = sp;
      // (Objective quests that auto-complete in the browser were removed: story rewards are only
      //  paid by the server after a deity approves a submission.)
    }
  }
  _renderQuestProgress();
  _renderStoryQuests();
  await _saveAllQuestProgress();
}

// Daily quests are paid by the SERVER (claimDailyQuest). The server reads the progress we
// saved to dailyQuests, so it is saved first. A failed claim is retried at most every 30 s.
window._dailyClaiming = window._dailyClaiming || new Set();
window._dailyRetryAt  = window._dailyRetryAt  || {};
async function _checkDailyCompletion(id) {
  if (window._completedQuests.has(id)) return;
  if (window._dailyClaiming.has(id)) return;
  if (Date.now() < (window._dailyRetryAt[id] || 0)) return;
  const q    = DAILY_QUESTS[id];
  const prog = _getDailyProgress(id);
  if (prog < q.target) return;
  window._dailyClaiming.add(id);
  try {
    await _saveAllQuestProgress();
    const prevRank = getCharData()?.rank || 'Wanderer';
    const res = await _questClaimCall('claimDailyQuest', { questKey: id });
    if (!res.ok) {
      if (res.code === 'functions/already-exists') {        // we were behind: it is already paid
        window._completedQuests.add(id);
        _renderQuestProgress();
      } else {
        window._dailyRetryAt[id] = Date.now() + 30000;
        if (!res.retry) window.showToast(`⚠️ Quest reward: ${res.message || 'could not be paid.'}`, 'error');
      }
      return;
    }
    const r = res.result;
    (r.claimed || [id]).forEach(k => window._completedQuests.add(k));
    window._bonusClaimed = !!r.bonus;
    await _finishRewardLocal(r, { gold: r.gold + (r.bonusGold || 0), items: r.given }, prevRank);
    window.showToast(`Quest fulfilled: ${q.label}. You claim ${r.gold} gold and ${r.expGain} EXP.`, "success");
    window.FOLMotion?.play(document.getElementById('toast'), 'milestone', `daily-quest:${id}:${new Date().toDateString()}`);
    logActivity('📋', `<b>Daily Quest Complete:</b> ${q.label}. +${r.gold}💰 +${r.expGain} EXP`, '#70c090');
    if (r.bonusGold) {
      window.showToast(`The day's tasks are done. Your bonus of ${r.bonusGold} gold is yours.`, "success");
      logActivity('🏆', `<b>All Daily Quests Complete!</b> +${r.bonusGold} bonus gold claimed.`, '#c9a84c');
    }
    document.getElementById("quest-bonus-bar")?.classList.toggle("achieved", window._completedQuests.size === 7);
    document.getElementById("quest-completed-all")?.classList.toggle("show",  window._completedQuests.size === 7);
    _renderQuestProgress();
  } finally {
    window._dailyClaiming.delete(id);
  }
}

// Story quest paid by the server (claimQuestSubmissionReward) — this only shows the result.
// The server also writes the completedBy log on the quest document.
async function _completeStoryQuest(q, r) {
  if (!window._storyProgress[q.id]) window._storyProgress[q.id] = { count: 0, done: false, locations: new Set() };
  if (window.FOLScroll) window.FOLScroll.show({ title: 'STORY FULFILLED', icon: '📜', message: `${q.title}\n\nYou claim ${Number(r.gold || 0).toLocaleString()} gold and ${Number(r.expGain || 0).toLocaleString()} EXP.`, size: 'standard', actions: [{ label: 'CONTINUE' }] });
  else window.showToast(`Story fulfilled: ${q.title}. You claim ${r.gold} gold and ${r.expGain} EXP.`, "success");
  window.FOLMotion?.play(document.getElementById('toast'), 'milestone', `story-quest:${q.id}`);
  logActivity('📖', `<b>Story Quest Complete:</b> ${q.title}. +${r.gold}💰 +${r.expGain} EXP`, '#c9a84c');
}

// (Faction quest completion log is written by the server in claimQuestSubmissionReward.)

// Quest, faction and story rewards are paid by the SERVER (claimDailyQuest /
// claimQuestSubmissionReward); the browser only shows the result below.

// Multi-item reward variant — delivers every item in the items array


async function loadQuestProgress() {
  try {
    const uid = getUid();
    const today = new Date().toISOString().slice(0, 10);
    const [snap, storySnap] = await Promise.all([
      getDoc(doc(db, "dailyQuests", uid)),
      getDoc(doc(db, "storyQuestProgress", uid)),
    ]);
    const data = snap.exists() ? snap.data() : {};
    const prog = data.date === today ? (data.progress || {}) : {};
    window._questProgress = {
      hunter:prog.hunter||0, gatherer:prog.gatherer||0, market:prog.market||0,
      potions:prog.potions||0, food:prog.food||0, explorer:new Set(prog.explorer||[]), slayer:prog.slayer||0,
    };
    window._completedQuests = new Set();
    // Which quests are paid today comes from questClaims (written only by the server),
    // not from dailyQuests.completed, which the browser can edit.
    window._bonusClaimed = false;
    try {
      const cl = await getDoc(doc(db, "questClaims", uid));
      if (cl.exists() && cl.data().date === today) {
        (cl.data().claimed || []).forEach(id => window._completedQuests.add(id));
        window._bonusClaimed = !!cl.data().bonus;
      }
    } catch (e) { console.warn("[Quests] could not read today's claims:", e); }
    const savedStoryProgress = storySnap.exists()
      ? (storySnap.data().progress || {})
      : (data.storyProgress || {}); // migrate story progress from the previous dailyQuests shape
    _restoreStoryProgress(savedStoryProgress);
    if (!storySnap.exists() && Object.keys(savedStoryProgress).length) {
      await _saveAllQuestProgress();
    }
    const all = window._completedQuests.size === 7;
    document.getElementById("quest-bonus-bar")?.classList.toggle("achieved", all);
    document.getElementById("quest-completed-all")?.classList.toggle("show", all);
    _renderQuestProgress(); _renderStoryQuests();
  } catch(err) { console.error("Quest load error:", err); }
}

function _restoreStoryProgress(saved) {
  window._storyProgress = {};
  STORY_QUESTS.forEach(q => {
    const s = saved[q.id] || {};
    window._storyProgress[q.id] = { count:s.count||0, done:false, locations:new Set(s.locations||[]) }; // done always starts false — _storyQuestDone handles session guard
  });
}

async function _saveAllQuestProgress() {
  try {
    const storyProgress = {};
    STORY_QUESTS.forEach(q => {
      const sp = window._storyProgress[q.id]||{};
      storyProgress[q.id] = { count:sp.count||0, locations:[...(sp.locations instanceof Set?sp.locations:[])] }; // done intentionally not persisted
    });
    await setDoc(doc(db, "storyQuestProgress", getUid()), { progress: storyProgress }, { merge: true });
  } catch(err) { console.error("Quest save error:", err); }
}


  return { loadPublicStoryQuests, loadQuestProgress, incrementQuest: _incrementQuest,
    saveAllQuestProgress: _saveAllQuestProgress };
}
