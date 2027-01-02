// Small, dependency-free motion helper for brief, successful gameplay feedback.
const seen = new WeakMap();
const active = new WeakMap();
const running = new Set();
const detachedCleanup = new MutationObserver(() => {
  for (const el of [...running]) if (!el.isConnected) active.get(el)?.cancel();
});
if (document.documentElement) detachedCleanup.observe(document.documentElement, { childList: true, subtree: true });

const presets = Object.freeze({
  confirm: [{ opacity: .72, transform: 'translateY(2px) scale(.985)' }, { opacity: 1, transform: 'none' }],
  reward: [{ opacity: .55, transform: 'translateY(8px) scale(.97)' }, { opacity: 1, transform: 'none' }],
  milestone: [{ opacity: .45, transform: 'translateY(12px) scale(.96)' }, { opacity: 1, transform: 'none' }],
  encounter: [{ opacity: .35, transform: 'translateY(10px) scale(.985)' }, { opacity: 1, transform: 'none' }],
  glow: [{ opacity: .7, transform: 'scale(.99)' }, { opacity: 1, transform: 'scale(1)' }, { opacity: .86, transform: 'scale(1)' }, { opacity: 1, transform: 'scale(1)' }]
});

function play(target, kind = 'confirm', eventId) {
  const el = typeof target === 'string' ? document.querySelector(target) : target;
  if (!el || !el.isConnected || typeof el.animate !== 'function') return null;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return null;
  if (el.closest('[hidden], [aria-hidden="true"]') || el.getClientRects().length === 0) return null;
  const key = eventId == null ? null : String(eventId);
  let keys = seen.get(el);
  if (!keys) seen.set(el, keys = new Set());
  if (key && keys.has(key)) return null;
  if (key) {
    keys.add(key);
    if (keys.size > 40) keys.delete(keys.values().next().value);
  }
  active.get(el)?.cancel();
  const motion = el.animate(presets[kind] || presets.confirm, {
    duration: kind === 'milestone' || kind === 'encounter' ? 520 : 300,
    easing: 'cubic-bezier(.2,.75,.25,1)', fill: 'both'
  });
  active.set(el, motion);
  running.add(el);
  const cleanup = () => {
    if (active.get(el) === motion) active.delete(el);
    running.delete(el);
    motion.onfinish = null;
    motion.oncancel = null;
    try { motion.cancel(); } catch (_) {}
  };
  motion.onfinish = cleanup;
  motion.oncancel = cleanup;
  return { cancel: cleanup, animation: motion };
}

function cancelWithin(root) {
  if (!root) return;
  for (const el of [...running]) if (root === el || root.contains?.(el)) active.get(el)?.cancel();
}

function cancelAll() {
  for (const el of [...running]) active.get(el)?.cancel();
}

window.FOLMotion = Object.freeze({ play, cancelWithin, cancelAll });
