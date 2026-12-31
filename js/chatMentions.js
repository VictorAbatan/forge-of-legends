// Chat mention badge, in-chat highlight, and jump-button behavior.
export function createChatMentionSystem({ db, doc, setDoc, serverTimestamp, onSnapshot, getUid, getCharData }) {
  let mentionUnsub = null;
  let viewObserver = null;
  let pendingCount = 0;
  let chatOpen = false;

  function setNavBadge(count) {
    const badge = document.getElementById('nav-mention-badge');
    if (!badge) return;
    badge.textContent = count > 0 ? count : '';
    badge.style.display = count > 0 ? '' : 'none';
  }

  async function clearMentionCount() {
    const uid = getUid();
    if (!uid) return;
    try {
      await setDoc(doc(db, 'mentions', uid), { count: 0, lastUpdated: serverTimestamp() }, { merge: true });
    } catch (e) { console.warn('[Mentions] Failed to clear count:', e); }
  }

  function onMentionViewed(msgEl) {
    if (msgEl.dataset.mentionSeen === '1') return;
    msgEl.dataset.mentionSeen = '1';
    const uid = getUid();
    const msgId = msgEl.dataset.id;
    if (msgId && uid) {
      try {
        const key = `_seenMentions_${uid}`;
        const seen = JSON.parse(localStorage.getItem(key) || '{}');
        seen[msgId] = 1;
        const keys = Object.keys(seen);
        if (keys.length > 300) keys.slice(0, keys.length - 300).forEach(k => delete seen[k]);
        localStorage.setItem(key, JSON.stringify(seen));
      } catch (_) {}
    }
    msgEl.querySelectorAll('.mention-inline-badge').forEach(badge => {
      badge.style.transition = 'opacity 0.3s';
      badge.style.opacity = '0';
      setTimeout(() => badge.remove(), 320);
    });
    pendingCount = Math.max(0, pendingCount - 1);
    setNavBadge(pendingCount);
    if (pendingCount === 0) clearMentionCount();
  }

  function listen() {
    const uid = getUid();
    if (!uid) return;
    mentionUnsub?.();
    mentionUnsub = onSnapshot(doc(db, 'mentions', uid), snap => {
      const count = snap.exists() ? (snap.data()?.count || 0) : 0;
      if (!chatOpen) {
        pendingCount = count;
        setNavBadge(count);
      } else if (count > pendingCount) {
        pendingCount = count;
        setNavBadge(count);
      }
    });
  }

  function updateJumpButton(container) {
    const button = document.getElementById('mention-jump-btn');
    const countEl = document.getElementById('mention-jump-badge');
    if (!button || !container) return;
    const mentions = Array.from(container.querySelectorAll('[data-mention-el="1"]:not([data-mention-seen="1"])'));
    if (!mentions.length) { button.style.display = 'none'; return; }
    const top = container.getBoundingClientRect().top + 40;
    const above = mentions.filter(el => el.getBoundingClientRect().bottom < top);
    if (above.length) {
      button.style.display = 'flex';
      if (countEl) { countEl.textContent = above.length; countEl.style.display = 'flex'; }
    } else button.style.display = 'none';
  }

  function applyHighlights() {
    const uid = getUid(), charData = getCharData();
    if (!uid || !charData?.name) return;
    const container = document.getElementById('chat-messages');
    if (!container) return;
    const myName = charData.name.toLowerCase();
    let seenIds = {};
    try { seenIds = JSON.parse(localStorage.getItem(`_seenMentions_${uid}`) || '{}'); } catch (_) {}
    container.querySelectorAll('.chat-msg:not([data-mention-checked])').forEach(el => {
      el.setAttribute('data-mention-checked', '1');
      const msgId = el.dataset.id;
      if (msgId && seenIds[msgId]) { el.dataset.mentionSeen = '1'; return; }
      const textEl = el.querySelector('.chat-msg-text');
      if (!textEl || !new RegExp(`@${myName}`, 'i').test(textEl.textContent || '') || el.classList.contains('own')) return;
      el.classList.add('is-mentioned');
      el.dataset.mentionEl = '1';
      textEl.querySelectorAll('.chat-mention').forEach(span => {
        if (span.textContent.replace('@', '').trim().toLowerCase() !== myName) return;
        if (span.nextSibling?.classList?.contains('mention-inline-badge')) return;
        const badge = document.createElement('span');
        badge.className = 'mention-inline-badge';
        badge.textContent = '@';
        span.insertAdjacentElement('afterend', badge);
      });
      viewObserver?.observe(el);
    });
    updateJumpButton(container);
  }

  function setupViewObserver(container) {
    if (!container) return;
    viewObserver?.disconnect();
    viewObserver = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        onMentionViewed(entry.target);
        viewObserver.unobserve(entry.target);
        updateJumpButton(container);
      });
    }, { root: container, threshold: 0.5 });
    container.querySelectorAll('[data-mention-el="1"]:not([data-mention-seen="1"])').forEach(el => viewObserver.observe(el));
  }

  function setupJumpButton(container) {
    const button = document.getElementById('mention-jump-btn');
    if (!button || !container) return;
    container.addEventListener('scroll', () => updateJumpButton(container), { passive: true });
    button.onclick = () => {
      const all = Array.from(container.querySelectorAll('[data-mention-el="1"]:not([data-mention-seen="1"])'));
      const top = container.getBoundingClientRect().top + 40;
      const above = all.filter(el => el.getBoundingClientRect().bottom < top);
      if (!above.length) { button.style.display = 'none'; return; }
      const target = above[above.length - 1];
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      target.style.transition = 'background 0.3s';
      target.style.background = 'rgba(37,211,102,0.18)';
      setTimeout(() => { target.style.background = ''; }, 1200);
    };
  }

  function observeChat() {
    const container = document.getElementById('chat-messages');
    if (!container) return;
    chatOpen = true;
    applyHighlights();
    const unseen = container.querySelectorAll('[data-mention-el="1"]:not([data-mention-seen="1"])').length;
    pendingCount = unseen;
    setNavBadge(unseen);
    if (unseen === 0) clearMentionCount();
    setupViewObserver(container);
    setupJumpButton(container);
    window._mentionHighlightObserver?.disconnect();
    window._mentionHighlightObserver = new MutationObserver(() => {
      applyHighlights();
      container.querySelectorAll('[data-mention-el="1"]:not([data-mention-seen="1"])').forEach(el => viewObserver?.observe(el));
    });
    window._mentionHighlightObserver.observe(container, { childList: true });
  }

  function leaveChat() {
    chatOpen = false;
    viewObserver?.disconnect();
    viewObserver = null;
    window._mentionHighlightObserver?.disconnect();
  }

  return { listen, observeChat, leaveChat };
}
