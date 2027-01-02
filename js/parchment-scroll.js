// Shared presentation layer for the game's existing modal systems. It never
// owns game state or callbacks; it decorates visible modal surfaces in place.
const SURFACES = [
  '.confirm-modal-box', '.sell-modal-box', '.avatar-modal-box', '.travel-modal-box',
  '.crafting-modal-content', '.equip-modal-box', '.deity-modal-box', '.reject-modal-box',
  '.ink-confirm-overlay > div', '#fq-submit-modal > div', '.profile-picture-panel',
  '#encounter-popup > div', '#stance-select-modal > div', '#raid-result', '.battle-result',
  '#auto-summary-overlay > div', '#member-actions-modal > div', '.trade-modal-overlay > .trade-modal',
  '.duel-skill-panel', '.fol-scroll-overlay > .fol-scroll-surface'
];
const OVERLAYS = [
  '.confirm-modal', '.sell-modal', '.avatar-modal', '.travel-modal', '.crafting-modal',
  '.equip-modal', '.deity-modal', '.ink-confirm-overlay', '#fq-submit-modal',
  '.profile-picture-modal', '#encounter-popup', '#stance-select-modal', '#raid-result', '.battle-result',
  '#auto-summary-overlay', '#member-actions-modal', '.trade-modal-overlay', '.duel-skill-overlay', '.fol-scroll-overlay'
].join(',');
const surfaceSelector = SURFACES.join(',');
const states = new Map();
let scanQueued = false;

function rootFor(surface) {
  if (surface.matches(OVERLAYS)) return surface;
  return surface.closest(OVERLAYS) || surface.parentElement || surface;
}

function decorate(surface) {
  if (surface.dataset.folScrollReady === 'true') return;
  surface.dataset.folScrollReady = 'true';
  surface.classList.add('fol-scroll-surface');
  const compact = surface.matches('.confirm-modal-box,.travel-modal-box,.avatar-modal-box');
  const large = surface.matches('#raid-result,.battle-result,#auto-summary-overlay > div');
  surface.dataset.folScrollSize ||= compact ? 'compact' : large ? 'large' : 'standard';
  const top = document.createElement('span');
  top.className = 'fol-scroll-roller fol-scroll-roller--top';
  top.setAttribute('aria-hidden', 'true');
  const bottom = document.createElement('span');
  bottom.className = 'fol-scroll-roller fol-scroll-roller--bottom';
  bottom.setAttribute('aria-hidden', 'true');
  surface.prepend(top);
  surface.append(bottom);
}

function isVisible(root) {
  if (!root?.isConnected || !root.getClientRects().length) return false;
  for (let node = root; node && node.nodeType === 1; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden' || node.hasAttribute('hidden')) return false;
  }
  return true;
}

function playOpen(root, surfaces, state) {
  state.open = true;
  state.closing = false;
  state.display = root.style.display && root.style.display !== 'none' ? root.style.display : getComputedStyle(root).display;
  state.focus = document.activeElement;
  root.setAttribute('role', root.getAttribute('role') || 'dialog');
  root.setAttribute('aria-modal', 'true');
  const labelledTitle = root.querySelector('.fol-scroll-title[id]');
  if (labelledTitle) root.setAttribute('aria-labelledby', labelledTitle.id);
  surfaces.forEach(surface => {
    surface.classList.remove('is-closing');
    surface.classList.add('is-opening');
    surface.addEventListener('animationend', event => {
      if (event.target === surface && event.animationName === 'fol-scroll-unfurl') surface.classList.remove('is-opening');
    }, { once: true });
  });
}

function playClose(root, surfaces, state) {
  if (state.closing) return;
  state.closing = true;
  if (state.timer) clearTimeout(state.timer);
  // A style-based close is held for the short reverse roll. Existing close
  // callbacks and business actions still run immediately and only once.
  if (root.style.display === 'none') root.style.display = state.display || 'flex';
  surfaces.forEach(surface => {
    surface.classList.remove('is-opening');
    surface.classList.add('is-closing');
  });
  state.timer = setTimeout(() => {
    if (root.isConnected && state.closing) root.style.display = 'none';
    surfaces.forEach(surface => surface.classList.remove('is-closing'));
    state.open = false;
    state.closing = false;
    state.timer = null;
    root.removeAttribute('aria-modal');
    const focus = state.focus;
    if (focus?.isConnected && typeof focus.focus === 'function') focus.focus({ preventScroll: true });
    state.onClosed?.();
    state.onClosed = null;
  }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 20 : 360);
}

function scan() {
  scanQueued = false;
  const grouped = new Map();
  document.querySelectorAll(surfaceSelector).forEach(surface => {
    decorate(surface);
    const root = rootFor(surface);
    if (!grouped.has(root)) grouped.set(root, []);
    grouped.get(root).push(surface);
  });
  grouped.forEach((surfaces, root) => {
    let state = states.get(root);
    if (!state) { state = { open: false, closing: false, display: 'flex', timer: null, focus: null }; states.set(root, state); }
    if (state.closing) return;
    const visible = isVisible(root);
    if (visible && !state.open) playOpen(root, surfaces, state);
    else if (!visible && state.open) playClose(root, surfaces, state);
  });
  for (const [root, state] of states) {
    if (root.isConnected) continue;
    if (state.timer) clearTimeout(state.timer);
    state.focus = null;
    states.delete(root);
  }
}

function scheduleScan() {
  if (scanQueued) return;
  scanQueued = true;
  requestAnimationFrame(scan);
}

const observer = new MutationObserver(scheduleScan);
if (document.documentElement) observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'hidden'] });
scheduleScan();

function show(options = {}) {
  const { title = 'A message from the Forge', message = '', content = null, icon = '', size = 'standard', actions = [], onDismiss = null } = options;
  let actionSelected = false;
  const overlay = document.createElement('div');
  overlay.className = 'fol-scroll-overlay';
  overlay.style.cssText = 'position:fixed;inset:0;z-index:12050;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(8,6,8,.72);backdrop-filter:blur(3px)';
  const surface = document.createElement('section');
  surface.className = 'fol-scroll-surface';
  surface.dataset.folScrollSize = ['compact', 'standard', 'large'].includes(size) ? size : 'standard';
  surface.setAttribute('role', 'group');
  const titleId = `fol-scroll-title-${Date.now()}-${Math.random().toString(36).slice(2,7)}`;
  surface.setAttribute('aria-labelledby', titleId);
  if (icon) {
    const emblem = document.createElement('div');
    emblem.className = 'fol-scroll-emblem';
    emblem.setAttribute('aria-hidden', 'true');
    emblem.textContent = icon;
    surface.append(emblem);
  }
  const heading = document.createElement('h2');
  heading.id = titleId;
  heading.className = 'fol-scroll-title';
  heading.textContent = title;
  surface.append(heading);
  if (content instanceof Node) surface.append(content);
  else if (message !== '') {
    const paragraph = document.createElement('p');
    paragraph.className = 'fol-scroll-message';
    paragraph.textContent = String(message);
    surface.append(paragraph);
  }
  if (actions.length) {
    const row = document.createElement('div');
    row.className = 'fol-scroll-actions';
    actions.forEach(action => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = action.label || 'Continue';
      button.className = action.className || 'btn-primary';
      button.addEventListener('click', async event => {
        button.disabled = true;
        try {
          const result = await action.onClick?.(event);
          if (result !== false && action.close !== false) { actionSelected = true; close(); }
          else button.disabled = false;
        } catch (error) {
          button.disabled = false;
          window.showToast?.(error?.message || 'That action could not be completed.', 'error');
        }
      });
      row.append(button);
    });
    surface.append(row);
  } else {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'fol-scroll-dismiss';
    button.textContent = 'CLOSE';
    button.addEventListener('click', close);
    surface.append(button);
  }
  overlay.append(surface);
  document.body.append(overlay);
  decorate(surface);
  scan();
  requestAnimationFrame(() => surface.querySelector('button')?.focus({ preventScroll: true }));

  function close() {
    const state = states.get(overlay);
    if (!actionSelected) onDismiss?.();
    if (!state || !state.open) { overlay.remove(); return; }
    state.onClosed = () => overlay.remove();
    playClose(overlay, [surface], state);
  }
  overlay.addEventListener('click', event => { if (event.target === overlay) close(); });
  const onKey = event => {
    if (event.key !== 'Escape' || [...document.querySelectorAll('.fol-scroll-overlay')].at(-1) !== overlay) return;
    event.preventDefault();
    close();
  };
  overlay.addEventListener('keydown', onKey);
  return Object.freeze({ element: overlay, close });
}

function confirm(options = {}) {
  return new Promise(resolve => {
    let settled = false;
    const finish = value => { if (!settled) { settled = true; resolve(value); } };
    show({
      title: options.title || 'CONFIRM YOUR CHOICE',
      message: options.message || 'Continue with this action?',
      icon: options.icon || '✦',
      size: options.size || 'compact',
      onDismiss: () => finish(false),
      actions: [
        { label: options.cancelLabel || 'CANCEL', className: 'btn-secondary', onClick: () => finish(false) },
        { label: options.confirmLabel || 'CONFIRM', className: options.confirmClass || 'btn-primary', onClick: () => finish(true) }
      ]
    });
  });
}

function prompt(options = {}) {
  return new Promise(resolve => {
    let settled = false;
    const finish = value => { if (!settled) { settled = true; resolve(value); } };
    const field = document.createElement('input');
    field.type = 'text';
    field.value = options.value || '';
    field.placeholder = options.placeholder || '';
    field.maxLength = options.maxLength || 240;
    field.setAttribute('aria-label', options.label || 'Your response');
    const wrap = document.createElement('div');
    const label = document.createElement('label');
    label.textContent = options.label || 'Your response';
    label.append(field);
    wrap.append(label);
    show({
      title: options.title || 'WRITE YOUR MESSAGE',
      message: options.message || '',
      content: wrap,
      icon: options.icon || '✎',
      size: options.size || 'standard',
      onDismiss: () => finish(null),
      actions: [
        { label: options.cancelLabel || 'CANCEL', className: 'btn-secondary', onClick: () => finish(null) },
        { label: options.submitLabel || 'SUBMIT', className: 'btn-primary', onClick: () => { const value = field.value.trim(); if (options.required !== false && !value) { field.focus(); return false; } finish(value); } }
      ]
    });
    requestAnimationFrame(() => field.focus({ preventScroll: true }));
  });
}

window.FOLScroll = Object.freeze({
  refresh: scheduleScan,
  show,
  confirm,
  prompt,
  close: root => { const state = states.get(typeof root === 'string' ? document.querySelector(root) : root); if (state) playClose(typeof root === 'string' ? document.querySelector(root) : root, [...document.querySelectorAll(surfaceSelector)].filter(surface => rootFor(surface) === (typeof root === 'string' ? document.querySelector(root) : root)), state); }
});
