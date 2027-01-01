// ═══════════════════════════════════════════════════
//  CHAT TRADE SYSTEM — trade.js
//
//  Trades use REAL escrow and are SERVER-AUTHORITATIVE. This file only draws the
//  UI and asks the `tradeAction` Cloud Function (functions/trades.js) to do things;
//  it never writes a trade or moves items/gold itself, and Firestore rules deny
//  direct client writes to /trades. Flow:
//
//   1. LOCK   — confirming moves your offered items + gold into escrow on the trade
//               doc; if the other side is already locked, that same server
//               transaction completes the trade (so it can only complete once).
//   2. CLAIM  — after completion each side claims the OTHER side's escrow exactly
//               once. Offline? You settle on your next login (_recoverTrades).
//   3. CANCEL / EDIT — your locked escrow is returned the same way.
//
//  Whole item objects move (id, enchant level, grade…), and an equipped slot is
//  cleared if its item leaves. The old design stored both players' final inventories
//  on the trade doc and each client overwrote its own character with that stale
//  snapshot (on every modal render and every completed card mount) — that path is gone.
// ═══════════════════════════════════════════════════

import { db, app } from "../firebase/firebase.js";
import { chatMessagesPath } from "./chatRoute.js";
import {
  doc, getDoc, getDocFromServer, addDoc,
  collection, onSnapshot, serverTimestamp,
  query, where, getDocs
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-functions.js";

// ── Module state ───────────────────────────────────
let _uid            = null;
let _charData       = null;
let _chatTab        = null;
let _chatLocationId = null;
let _isDeity        = false;  // latched true once a deity logs in

// Live listener unsub for the open trade modal
let _tradeUnsub     = null;
let _currentTradeId = null;

// ── Resolvers (mirror duel.js pattern) ────────────
function _getUid()      { return _uid      || window._uid      || null; }
function _getCharData() { return window._charData || _charData || null; }

// ── NPC context helpers ────────────────────────────
// Returns { npcId, locationId } if the current charData is an NPC identity,
// or null if it's a real player.
function _getNpcContext() {
  const cd = _getCharData();
  if (!cd?.isDeity) return null;
  // The active NPC id is stored on window by deity-dashboard when speaking as NPC
  const npcId    = window._activeSpeakAsNpcId || null;
  const locId    = window._activeSpeakAsLocId || _chatLocationId || null;
  if (!npcId || !locId) return null;
  return { npcId, locationId: locId };
}

// Reads an NPC's Firestore doc and returns its data (inventory, gold, etc.)
async function _getNpcDocData(npcId, locationId) {
  try {
    const snap = await getDocFromServer(doc(db, 'npcs', locationId, 'list', npcId));
    return snap.exists() ? snap.data() : null;
  } catch (e) {
    console.warn('[Trade] Could not read NPC doc:', e);
    return null;
  }
}

// Writes inventory/gold back to an NPC doc

// ── NPC helpers (mirror duel.js) ─────────────────
function _npcLocId(chatTab, chatLocationId) {
  if (chatTab === 'general' || (!chatLocationId && !chatTab)) return 'global';
  return chatLocationId || '';
}
function _findNpcInCache(npcId) {
  const locationCache = window._deityNpcs       || [];
  const generalCache  = window._dchatGeneralNpcs || [];
  return locationCache.find(n => n.id === npcId) || generalCache.find(n => n.id === npcId) || null;
}

// ── Init ───────────────────────────────────────────
export function initTradeSystem(uid, charData) {
  _uid      = uid;
  _charData = charData;
  if (charData?.isDeity) _isDeity = true;
  _listenForIncomingTradeRequests();
  if (_isDeity) _listenForNpcTrades();
  // Finish any trade settlement that was interrupted (closed tab, went offline):
  // return cancelled-trade escrow / claim completed-trade goods.
  _recoverTrades().catch(e => console.warn('[Trade] recovery sweep failed:', e));
}

export function updateTradeCharData(charData) {
  _charData = charData;
}

export function updateTradeContext(tab, locationId) {
  _chatTab        = tab        || 'rp';
  _chatLocationId = locationId || '';
}

// ── Initiate a trade from the player popup ─────────
export async function initiateTrade(targetUid, targetName, context = null) {
  const uid      = _getUid();
  const charData = _getCharData();
  if (!uid || !charData) throw new Error('Not logged in.');
  _uid = uid; _charData = charData;

  const tab   = context?.tab || _chatTab || 'rp';
  const locId = context?.locationId || _chatLocationId || '';

  if (!locId && tab !== 'general') {
    throw new Error('Open the chat panel first before trading.');
  }

  // Resolve NPC context — if a deity is speaking as an NPC, the server stamps the NPC's
  // identity on the trade so it reads/writes the NPC's doc instead of characters/{uid}
  const npcCtx = _getNpcContext();

  // The SERVER creates the trade doc (items start empty, both sides unconfirmed) and
  // takes the player's name from the character doc, not from this request.
  const created = await _tradeCall('create', {
    targetUid, targetName,
    chatTab: tab, chatLocationId: locId,
    ...(npcCtx ? { initiatorNpc: { npcId: npcCtx.npcId, locationId: npcCtx.locationId } } : {}),
  });
  const tradeRef = { id: created.tradeId };
  targetName = created.targetName || targetName;

  // Post trade card in chat so everyone can spectate
  await _postTradeCard(tradeRef.id, tab, locId, charData.name, targetName, {
    initiatorId:       uid,
    initiatorName:     created.initiatorName || charData.name,
    initiatorItems:    [],
    initiatorGold:     0,
    initiatorConfirmed: false,
    targetId:          targetUid,
    targetName,
    targetItems:       [],
    targetGold:        0,
    targetConfirmed:   false,
    status:            'pending',
    chatTab:           tab,
    chatLocationId:    locId,
  });

  // Notify target
  try {
    await addDoc(collection(db, 'notifications'), {
      uid:       targetUid,
      type:      'trade-request',
      title:     '🔄 Trade Request!',
      message:   `${charData.name} wants to trade with you!`,
      tradeId:   tradeRef.id,
      read:      false,
      createdAt: serverTimestamp(),
      fromUid:   uid,
      fromName:  charData.name,
    });
  } catch (e) { console.warn('[Trade] Notification failed:', e); }

  // Open the trade modal for the initiator immediately
  _openTradeModal(tradeRef.id);

  window.showToast?.(`🔄 Trade request sent to ${targetName}!`, '');
}

// ── Accept a trade request ─────────────────────────
export async function acceptTradeRequest(tradeId) {
  const uid = _getUid();
  if (!uid) return;
  _uid = uid; _charData = _getCharData();

  const tradeRef = doc(db, 'trades', tradeId);
  const snap     = await getDocFromServer(tradeRef);
  if (!snap.exists()) { window.showToast?.('Trade not found.', 'error'); return; }
  const trade = snap.data();

  if (trade.targetId !== uid)      { window.showToast?.('This trade is not for you.', 'error'); return; }
  if (trade.status !== 'pending')  { window.showToast?.('Trade already handled.', 'error'); return; }

  await _tradeCall('accept', { tradeId });
  document.getElementById('trade-request-toast')?.remove();

  _openTradeModal(tradeId);
  window.showToast?.('🔄 Trade accepted! Add your items and confirm.', '');
}

// ── Decline a trade request ────────────────────────
export async function declineTradeRequest(tradeId) {
  const uid = _getUid();
  if (!uid) return;

  const tradeRef = doc(db, 'trades', tradeId);
  const snap     = await getDocFromServer(tradeRef);
  if (!snap.exists()) return;
  const trade = snap.data();

  await _tradeCall('cancel', { tradeId, reason: 'declined' });
  document.getElementById('trade-request-toast')?.remove();

  const tab   = trade.chatTab        || _chatTab   || 'rp';
  const locId = trade.chatLocationId || _chatLocationId || '';
  await _postSystemMsg(tab, locId,
    `❌ ${trade.targetName} declined ${trade.initiatorName}'s trade request.`);
  // Live mountTradeCard onSnapshot handles updating the card to cancelled state

  window.showToast?.('Trade declined.', '');
}

// ── Cancel an active trade (either side) ──────────
export async function cancelTrade(tradeId) {
  const uid = _getUid();
  if (!uid) return;

  const tradeRef = doc(db, 'trades', tradeId);
  const snap = await getDocFromServer(tradeRef);
  if (!snap.exists()) return;
  const trade = snap.data();

  const isParticipant = trade.initiatorId === uid || trade.targetId === uid ||
    (trade.targetId?.startsWith('npc_') && (_isDeity || (window._charData?.isDeity)));
  if (!isParticipant && !window._charData?.isDeity) {
    window.showToast?.('Not your trade.', 'error'); return;
  }

  // Mark cancelled (atomically, only if still open), then take back OUR escrow.
  // The other side's client returns theirs the moment it sees the cancellation
  // (or on its next login).
  const didCancel = (await _tradeCall('cancel', { tradeId, reason: 'cancelled' })).cancelled;
  await _settleMyShare(tradeId);

  if (didCancel) {
    const cancellerName = uid === trade.initiatorId ? trade.initiatorName : trade.targetName;
    const tab   = trade.chatTab        || _chatTab        || 'rp';
    const locId = trade.chatLocationId || _chatLocationId || '';
    await _postSystemMsg(tab, locId, `❌ ${cancellerName} cancelled the trade.`, 'cancelled');
  }
  // Live mountTradeCard onSnapshot handles updating the card to cancelled state

  _closeTradeModal();
  window.showToast?.('Trade cancelled. Any items and gold you had locked were returned.', '');
}

// ── Add an item to your trade offer ───────────────
// qty defaults to 1. Called from the modal's item picker.
export async function addTradeItem(tradeId, itemName, qty) {
  const uid      = _getUid();
  const charData = _getCharData();
  if (!uid || !charData) return;

  qty = parseInt(qty) || 1;

  const tradeRef = doc(db, 'trades', tradeId);
  const snap     = await getDocFromServer(tradeRef);
  if (!snap.exists()) return;
  const trade = snap.data();

  if (trade.status !== 'active') { window.showToast?.('Trade is not active.', 'error'); return; }

  // Don't allow changes after confirming
  const isInitiator = trade.initiatorId === uid;
  if (isInitiator && trade.initiatorConfirmed) {
    window.showToast?.('Unconfirm first to change your offer.', 'error'); return;
  }
  if (!isInitiator && trade.targetConfirmed) {
    window.showToast?.('Unconfirm first to change your offer.', 'error'); return;
  }

  // Verify player actually has enough of this item (inventory + equipped)
  // For NPC initiators, check the NPC's inventory from Firestore
  let allItems;
  if (isInitiator && trade.initiatorNpcId) {
    const npcDoc = await _getNpcDocData(trade.initiatorNpcId, trade.initiatorNpcLoc);
    allItems = (npcDoc?.inventory || []).map(i => ({ name: i.name, qty: i.qty ?? 1, icon: i.icon || '' }));
  } else if (!isInitiator && trade.targetNpcId) {
    const npcDoc = await _getNpcDocData(trade.targetNpcId, trade.targetNpcLoc);
    allItems = (npcDoc?.inventory || []).map(i => ({ name: i.name, qty: i.qty ?? 1, icon: i.icon || '' }));
  } else {
    // Use window._charData for live inventory (module charData may be stale)
    allItems = _getTradableItems(window._charData || charData);
  }
  // Flexible name match: strip +N enchant so "Abjuration +3" matches the offered slot
  const baseLookup = (itemName || '').replace(/\s*\+\d+$/, '').trim().toLowerCase();
  const owned = allItems.find(i =>
    i.name === itemName ||
    (i.name || '').replace(/\s*\+\d+$/, '').trim().toLowerCase() === baseLookup
  );
  if (!owned || owned.qty < qty) {
    window.showToast?.(`You don't have ${qty}× ${itemName}.`, 'error'); return;
  }

  // The server re-checks ownership against the real inventory and refuses changes
  // once either side has locked (no bait-and-switch).
  await _tradeCall('offerAdd', { tradeId, name: itemName, qty });
}

// ── Remove an item from your trade offer ──────────
export async function removeTradeItem(tradeId, itemName) {
  const uid = _getUid();
  if (!uid) return;
  await _tradeCall('offerRemove', { tradeId, name: itemName });
}

// ── Add/remove gold from your offer ───────────────
export async function setTradeGold(tradeId, amount) {
  const uid      = _getUid();
  const charData = _getCharData();
  if (!uid || !charData) return;

  amount = Math.max(0, parseInt(amount) || 0);
  const liveData = window._charData || charData;
  if (amount > (liveData.gold || 0)) {
    window.showToast?.(`You only have ${liveData.gold || 0} gold.`, 'error'); return;
  }

  await _tradeCall('offerGold', { tradeId, amount });
}

// ═══════════════════════════════════════════════════
//  SERVER CALLS  (all trade logic lives in functions/trades.js)
// ═══════════════════════════════════════════════════
const _tradeFn = httpsCallable(getFunctions(app, "europe-west1"), "tradeAction");

async function _tradeCall(action, data = {}) {
  try {
    const res = await _tradeFn({ action, ...data });
    return res.data;
  } catch (e) {
    const code = String(e?.code || '');
    let msg = e?.message || 'Trade failed.';
    // Server-side rule violations arrive as readable messages. Anything that looks like a
    // transport/platform failure (function not deployed, unreachable) gets a friendly text.
    if (/internal|unavailable|deadline|unknown/.test(code) || /^(NOT_FOUND|INTERNAL|UNAVAILABLE|internal)$/.test(msg)) {
      msg = 'Trading is temporarily unavailable. Please try again shortly.';
    }
    const err = new Error(msg);
    err.tradeAbort = true;
    throw err;
  }
}

// Which side of this trade is THIS client acting for? Used only to decide, from the
// trade snapshot, whether there is anything left to settle — the server decides for real.
function _mySide(trade) {
  const uid   = _getUid();
  const deity = _isDeity || _getCharData()?.isDeity;
  if (trade.initiatorId === uid) return 'initiator';
  if (trade.targetId === uid)    return 'target';
  if (String(trade.targetId || '').startsWith('npc_') && deity) return 'target';
  return null;
}
function _settleKey(trade, side) {
  return trade[side + 'NpcId'] ? 'npc' : trade[side + 'Id'];
}

// Pull the freshly written numbers back into the UI (character doc or NPC cache).
async function _refreshLocal(trade, side) {
  try {
    if (trade && side && trade[side + 'NpcId']) {
      const npc    = await _getNpcDocData(trade[side + 'NpcId'], trade[side + 'NpcLoc']);
      const cached = _findNpcInCache(trade[side + 'NpcId']);
      if (npc && cached) Object.assign(cached, npc);
    } else {
      await window.refreshCharData?.();
      window._refreshInvDisplay?.();
    }
  } catch (e) { console.warn('[Trade] local refresh failed:', e); }
}

// ── Confirm your side of the trade (LOCK) ─────────
export async function confirmTrade(tradeId) {
  const uid = _getUid();
  if (!uid) return;

  const out = await _tradeCall('lock', { tradeId });   // throws a user-facing error if invalid
  await _refreshLocal(out.trade, out.side);

  if (out.completed) {
    // This call completed the trade, so this client announces it.
    const trade = out.trade;
    const tab   = trade.chatTab        || _chatTab        || 'rp';
    const locId = trade.chatLocationId || _chatLocationId || '';
    const initSummary = _buildTradeSummary(trade.initiatorItems, trade.initiatorGold);
    const targSummary = _buildTradeSummary(trade.targetItems,    trade.targetGold);
    await _settleMyShare(tradeId);               // claim what the other side locked
    await _postSystemMsg(tab, locId,
      `🤝 Trade complete! ${trade.initiatorName} gave ${initSummary} — ${trade.targetName} gave ${targSummary}.`, 'complete')
      .catch(e => console.warn('[Trade] Could not post completion:', e));
    _closeTradeModal();
    window.showToast?.('🤝 Trade complete!', '');
  } else {
    window.showToast?.('✅ Confirmed! Your items are locked until the trade completes or you edit your offer.', '');
  }
}

// ── Unconfirm your side (Edit Offer): unlock = take my escrow back ─────
export async function unconfirmTrade(tradeId) {
  const uid = _getUid();
  if (!uid) return;
  const out = await _tradeCall('unlock', { tradeId });
  if (out.unlocked) await _refreshLocal(out.trade, out.side);
}

// ── SETTLE: claim the goods that belong to me, exactly once ──────────────
//   complete → the OTHER side's escrow;  cancelled → my OWN escrow back
// Safe to call any number of times: the server only acts while my key is still in
// trade.settleFor, and removes it in the same transaction.
async function _settleMyShare(tradeId) {
  const out = await _tradeCall('settle', { tradeId });
  if (out.settled) await _refreshLocal(out.trade, out.side);
  return !!out.settled;
}

// Called from the modal/card snapshot handlers: only calls the server when this client
// genuinely has unsettled goods (so old completed cards cost nothing).
const _settling = new Set();
function _maybeSettle(trade, tradeId) {
  if (!trade?.escrow) return;
  if (trade.status !== 'complete' && trade.status !== 'cancelled') return;
  const side = _mySide(trade);
  if (!side) return;
  if (!(trade.settleFor || []).includes(_settleKey(trade, side))) return;
  if (_settling.has(tradeId)) return;
  _settling.add(tradeId);
  _settleMyShare(tradeId)
    .catch(e => console.warn('[Trade] settlement failed (will retry on next load):', e))
    .finally(() => _settling.delete(tradeId));
}

// Login sweep: settle anything still pending for this player (or, for a deity, their NPCs).
async function _recoverTrades() {
  const uid = _getUid();
  if (!uid) return;
  const keys = [uid];
  if (_isDeity || _getCharData()?.isDeity) keys.push('npc');
  for (const k of keys) {
    const snap = await getDocs(query(collection(db, 'trades'), where('settleFor', 'array-contains', k)));
    for (const d of snap.docs) {
      await _settleMyShare(d.id).catch(e => console.warn('[Trade] recovery failed for', d.id, e));
    }
  }
}

function _getIcon(name) {
  // Prefer the full getItemIcon function exposed by dashboard.js (handles fuzzy matching,
  // base-name stripping, etc.). Fall back to the raw ITEM_ICONS dict, then the box emoji.
  if (window.getItemIcon) return window.getItemIcon(name);
  const icons = window.ITEM_ICONS || {};
  // Strip enchant suffix for lookup
  const base = (name || '').replace(/\s*\+\d+$/, '').trim();
  return icons[name] || icons[base] || '📦';
}

function _buildTradeSummary(items, gold) {
  const parts = (items || []).map(i => `${i.qty}× ${i.name}`);
  if (gold && gold > 0) parts.push(`${gold} gold`);
  return parts.length ? parts.join(', ') : 'nothing';
}

// ── Chat message helpers ───────────────────────────
function _msgRef(tab, locId) {
  const path = chatMessagesPath(tab, locId);
  if (path) return collection(db, ...path);
  console.warn('[Trade] _msgRef: no locId — message dropped.');
  return null;
}

async function _postTradeCard(tradeId, tab, locId, initiatorName, targetName, snapshot) {
  const ref = _msgRef(tab, locId);
  if (!ref) return null;
  return addDoc(ref, {
    uid:          'system',
    charName:     '🔄 TRADE',
    isTradeCard:  true,
    tradeId,
    tradeSnapshot: snapshot,
    initiatorName,
    targetName,
    text:         `🔄 ${initiatorName} wants to trade with ${targetName}`,
    timestamp:    serverTimestamp(),
  });
}

async function _patchTradeCard(tradeId, tab, locId, snapshot) {
  // Post a new static card reflecting the current state
  const ref = _msgRef(tab, locId);
  if (!ref) return;
  await addDoc(ref, {
    uid:           'system',
    charName:      '🔄 TRADE',
    isTradeCard:   true,
    tradeId,
    tradeSnapshot: snapshot,
    initiatorName: snapshot.initiatorName,
    targetName:    snapshot.targetName,
    text:          `🔄 Trade between ${snapshot.initiatorName} and ${snapshot.targetName}`,
    timestamp:     serverTimestamp(),
  });
}

async function _postSystemMsg(tab, locId, text, subType = '') {
  const ref = _msgRef(tab, locId);
  if (!ref) return;
  const payload = {
    uid:      'system',
    charName: '🔄 TRADE',
    isSystem: true,
    systemType: 'trade',
    text,
    timestamp: serverTimestamp(),
  };
  if (subType) payload.tradeSubType = subType;
  await addDoc(ref, payload);
}

// ── Listen for incoming trade requests ────────────
let _tradeRequestListenerUid   = null;
let _tradeRequestListenerUnsub = null;
function _listenForIncomingTradeRequests() {
  const uid = _getUid();
  if (!uid) return;
  // Guard: only one listener per uid — prevents stacking if initTradeSystem
  // is called multiple times (e.g. deity re-seeding charData).
  if (_tradeRequestListenerUid === uid && _tradeRequestListenerUnsub) return;
  if (_tradeRequestListenerUnsub) { _tradeRequestListenerUnsub(); _tradeRequestListenerUnsub = null; }
  _tradeRequestListenerUid = uid;

  const listenStartMs = Date.now();
  const freshSince = new Date(listenStartMs - 5000);
  // Only MY pending requests — this used to listen to the whole trades collection,
  // so every player downloaded every trade ever made (reads + privacy + slowness).
  _tradeRequestListenerUnsub = onSnapshot(
    query(collection(db, 'trades'), where('targetId', '==', uid), where('status', '==', 'pending'), where('createdAt', '>=', freshSince)),
    (snap) => {
      snap.docChanges().forEach(ch => {
        if (ch.type !== 'added') return;
        const d = ch.doc.data();
        if (d.targetId !== uid || d.status !== 'pending') return;
        // Skip historical docs replayed on init (stale pending trades).
        const createdMs = d.createdAt?.toMillis?.() ?? null;
        if (createdMs !== null && createdMs < listenStartMs - 5000) return;
        _showTradeToast(ch.doc.id, d.initiatorName);
      });
    }
  );
}

// ── Listen for trades targeting any of this deity's NPCs ──────────────────
// Mirrors duel.js _listenForNpcChallenges. Called from initTradeSystem when
// charData.isDeity is true. targetId = "npc_<npcId>" in these trade docs.
let _npcTradeListenerUnsub = null;
function _listenForNpcTrades() {
  if (_npcTradeListenerUnsub) { _npcTradeListenerUnsub(); _npcTradeListenerUnsub = null; }
  const listenStartMs = Date.now();
  const freshSince = new Date(listenStartMs - 5000);
  _npcTradeListenerUnsub = onSnapshot(
    query(collection(db, 'trades'), where('targetIsNpc', '==', true), where('status', '==', 'pending'), where('createdAt', '>=', freshSince)),
    (snap) => {
      snap.docChanges().forEach(ch => {
        if (ch.type !== 'added') return;
        const d = ch.doc.data();
        if (!d.targetId?.startsWith('npc_') || d.status !== 'pending') return;
        const createdMs = d.createdAt?.toMillis?.() ?? null;
        if (createdMs !== null && createdMs < listenStartMs - 5000) return;
        _showNpcTradeToast(ch.doc.id, d.initiatorName, d.targetName, d.targetId);
      });
    }
  );
}

function _showNpcTradeToast(tradeId, initiatorName, npcName, npcUid) {
  const toastId = `trade-npc-toast-${tradeId}`;
  document.getElementById(toastId)?.remove();
  const t = document.createElement('div');
  t.id        = toastId;
  t.className = 'trade-request-toast';
  t.innerHTML = `
    <div class="trt-glow"></div>
    <div class="trt-icon">🔄</div>
    <div class="trt-body">
      <div class="trt-title">NPC TRADE REQUEST</div>
      <div class="trt-msg"><b>${initiatorName}</b> wants to trade with <b>${npcName}</b>!</div>
      <div class="trt-hint">Accept or decline on behalf of the NPC</div>
      <div class="trt-btns">
        <button class="trade-btn trade-btn-accept"  onclick="window.acceptNpcTrade('${tradeId}','${npcUid}')">✅ ACCEPT</button>
        <button class="trade-btn trade-btn-decline" onclick="window.declineTradeRequest('${tradeId}');document.getElementById('${toastId}')?.remove()">✕ DECLINE</button>
      </div>
    </div>
    <button class="trt-close" onclick="this.closest('.trade-request-toast').remove()">✕</button>`;
  document.body.appendChild(t);
  requestAnimationFrame(() => requestAnimationFrame(() => t.classList.add('visible')));
}

// ── Accept a trade on behalf of an NPC (deity only) ───────────────────────
export async function acceptNpcTrade(tradeId, npcUid) {
  const uid      = _getUid();
  const charData = _getCharData();
  if (!uid || !charData?.isDeity) {
    window.showToast?.('Only a deity can accept on behalf of an NPC.', 'error'); return;
  }

  const tradeRef = doc(db, 'trades', tradeId);
  const snap     = await getDocFromServer(tradeRef);
  if (!snap.exists()) { window.showToast?.('Trade not found.', 'error'); return; }
  const trade = snap.data();

  if (trade.status !== 'pending')            { window.showToast?.('Trade already handled.', 'error'); return; }
  if (!trade.targetId?.startsWith('npc_'))   { window.showToast?.('Target is not an NPC.', 'error'); return; }

  const resolvedNpcId = (npcUid || trade.targetId).replace('npc_', '');
  // Resolve NPC location from cache or trade context
  let npcData = _findNpcInCache(resolvedNpcId);
  if (!npcData) {
    try {
      const fetchLocId = _npcLocId(trade.chatTab, trade.chatLocationId || _chatLocationId || '');
      const npcSnap    = await getDoc(doc(db, 'npcs', fetchLocId, 'list', resolvedNpcId));
      if (npcSnap.exists()) npcData = { id: resolvedNpcId, ...npcSnap.data() };
    } catch (e) { console.warn('[Trade] acceptNpcTrade: could not fetch NPC', e); }
  }
  const npcLocId = npcData?.locationId || _npcLocId(trade.chatTab, trade.chatLocationId || _chatLocationId || '');

  // Stamp the NPC's identity onto the trade doc and mark active so both sides can add items
  await _tradeCall('accept', { tradeId, npcId: resolvedNpcId, npcLoc: npcLocId });

  // Remove the toast
  document.getElementById(`trade-npc-toast-${tradeId}`)?.remove();

  // Set active NPC identity so the trade modal shows the NPC's name/items
  window._activeSpeakAsNpcId = resolvedNpcId;
  window._activeSpeakAsLocId = npcLocId;

  _openTradeModal(tradeId);
  window.showToast?.(`🔄 Trade accepted for ${trade.targetName}! Add items and confirm.`, '');
}

function _showTradeToast(tradeId, initiatorName) {
  document.getElementById('trade-request-toast')?.remove();
  const t = document.createElement('div');
  t.id        = 'trade-request-toast';
  t.className = 'trade-request-toast';
  t.innerHTML = `
    <div class="trt-glow"></div>
    <div class="trt-icon">🔄</div>
    <div class="trt-body">
      <div class="trt-title">TRADE REQUEST</div>
      <div class="trt-msg"><b>${initiatorName}</b> wants to trade with you!</div>
      <div class="trt-hint">Tap to open the trade window</div>
      <div class="trt-btns">
        <button class="trade-btn trade-btn-accept"  onclick="window.acceptTradeRequest('${tradeId}')">✅ ACCEPT</button>
        <button class="trade-btn trade-btn-decline" onclick="window.declineTradeRequest('${tradeId}')">✕ DECLINE</button>
      </div>
    </div>
    <button class="trt-close" onclick="this.closest('.trade-request-toast').remove()">✕</button>`;
  document.body.appendChild(t);
  requestAnimationFrame(() => requestAnimationFrame(() => t.classList.add('visible')));
}

// ── Trade modal ───────────────────────────────────
function _openTradeModal(tradeId) {
  _currentTradeId = tradeId;
  let modal = document.getElementById('trade-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id        = 'trade-modal';
    modal.className = 'trade-modal-overlay';
    modal.innerHTML = `
      <div class="trade-modal" onclick="event.stopPropagation()">
        <div class="trade-modal-header">
          <span class="trade-modal-title">🔄 TRADE</span>
          <span class="trade-modal-participants" id="trade-modal-participants"></span>
          <button class="trade-modal-close" onclick="window.cancelTrade(window._currentTradeId)">✕ Cancel</button>
        </div>
        <div class="trade-modal-body">
          <!-- Left: my side -->
          <div class="trade-side" id="trade-side-mine">
            <div class="trade-side-label" id="trade-label-mine">Your Offer</div>
            <div class="trade-offer-zone" id="trade-offer-mine"></div>
            <div class="trade-gold-row">
              <span class="trade-gold-label">💰 Gold</span>
              <input class="trade-gold-input" id="trade-gold-input" type="number" min="0" placeholder="0"
                onchange="window.setTradeGold(window._currentTradeId, this.value)"/>
            </div>
            <button class="trade-add-btn" id="trade-add-btn" onclick="window.openTradeItemPicker()">+ Add Item</button>
            <button class="trade-confirm-btn" id="trade-confirm-btn" onclick="window.confirmTrade(window._currentTradeId)">✅ Confirm Offer</button>
            <button class="trade-unconfirm-btn" id="trade-unconfirm-btn" style="display:none" onclick="window.unconfirmTrade(window._currentTradeId)">✏️ Edit Offer</button>
          </div>

          <div class="trade-divider">
            <div class="trade-divider-line"></div>
            <div class="trade-vs-badge">⇌</div>
            <div class="trade-divider-line"></div>
          </div>

          <!-- Right: their side -->
          <div class="trade-side" id="trade-side-theirs">
            <div class="trade-side-label" id="trade-label-theirs">Their Offer</div>
            <div class="trade-offer-zone" id="trade-offer-theirs"></div>
            <div class="trade-gold-row">
              <span class="trade-gold-label">💰 Gold</span>
              <span class="trade-gold-value" id="trade-gold-theirs">0</span>
            </div>
          </div>
        </div>
        <div class="trade-status-bar" id="trade-status-bar">Waiting for both players to confirm...</div>
        <div class="trade-spectator-note" id="trade-spectator-note" style="display:none">👁 You are spectating this trade</div>
      </div>

      <!-- Item picker panel -->
      <div class="trade-item-picker" id="trade-item-picker" style="display:none" onclick="event.stopPropagation()">
        <div class="trade-picker-header">
          <span>Select an Item to Offer</span>
          <button onclick="window.closeTradeItemPicker()">✕</button>
        </div>
        <div class="trade-picker-search">
          <input type="text" id="trade-picker-search-input" placeholder="Search items..." oninput="window._filterTradeItems(this.value)"/>
        </div>
        <div class="trade-picker-grid" id="trade-picker-grid"></div>
      </div>`;
    document.body.appendChild(modal);
  }

  modal.style.display = 'flex';
  window._currentTradeId = tradeId;

  // Start live listener
  if (_tradeUnsub) _tradeUnsub();
  _tradeUnsub = onSnapshot(doc(db, 'trades', tradeId), (snap) => {
    if (!snap.exists()) { _closeTradeModal(); return; }
    _renderTradeModal(snap.data(), tradeId);
  });
}

function _closeTradeModal() {
  if (_tradeUnsub) { _tradeUnsub(); _tradeUnsub = null; }
  _currentTradeId = null;
  document.getElementById('trade-modal')?.remove();
}

function _renderTradeModal(trade, tradeId) {
  const uid = _getUid();
  const isInitiator  = trade.initiatorId === uid;
  // isTarget is true if: real uid match, OR deity is controlling the target NPC
  const isTarget     = trade.targetId === uid ||
    (trade.targetId?.startsWith('npc_') && (_isDeity || _getCharData()?.isDeity));
  const isParticipant = isInitiator || isTarget;
  const isSpectator  = !isParticipant;

  const myItems     = isInitiator ? trade.initiatorItems : trade.targetItems;
  const myGold      = isInitiator ? trade.initiatorGold  : trade.targetGold;
  const myConfirmed = isInitiator ? trade.initiatorConfirmed : trade.targetConfirmed;
  const theirItems  = isInitiator ? trade.targetItems   : trade.initiatorItems;
  const theirGold   = isInitiator ? trade.targetGold    : trade.initiatorGold;
  const theirConf   = isInitiator ? trade.targetConfirmed : trade.initiatorConfirmed;
  const myName      = isInitiator ? trade.initiatorName : trade.targetName;
  const theirName   = isInitiator ? trade.targetName    : trade.initiatorName;

  // Participants label
  const parts = document.getElementById('trade-modal-participants');
  if (parts) parts.textContent = `${trade.initiatorName} ⇌ ${trade.targetName}`;

  // My offer zone
  const mineZone = document.getElementById('trade-offer-mine');
  if (mineZone) {
    if (!myItems || myItems.length === 0) {
      mineZone.innerHTML = `<div class="trade-offer-empty">No items offered yet</div>`;
    } else {
      mineZone.innerHTML = myItems.map(item => `
        <div class="trade-offer-item">
          <span class="trade-item-icon">${item.icon || _getIcon(item.name)}</span>
          <span class="trade-item-name">${item.name}</span>
          <span class="trade-item-qty">×${item.qty}</span>
          ${!myConfirmed && isParticipant ? `<button class="trade-remove-item" onclick="window.removeTradeItem('${tradeId}','${item.name}')">✕</button>` : ''}
        </div>`).join('');
    }
  }

  // Gold input
  const goldInput = document.getElementById('trade-gold-input');
  if (goldInput) goldInput.value = myGold || '';

  // Their offer zone
  const theirZone = document.getElementById('trade-offer-theirs');
  if (theirZone) {
    if (!theirItems || theirItems.length === 0) {
      theirZone.innerHTML = `<div class="trade-offer-empty">No items offered yet</div>`;
    } else {
      theirZone.innerHTML = theirItems.map(item => `
        <div class="trade-offer-item">
          <span class="trade-item-icon">${item.icon || _getIcon(item.name)}</span>
          <span class="trade-item-name">${item.name}</span>
          <span class="trade-item-qty">×${item.qty}</span>
        </div>`).join('');
    }
  }

  // Their gold
  const goldTheirs = document.getElementById('trade-gold-theirs');
  if (goldTheirs) goldTheirs.textContent = theirGold || 0;

  // Labels — show confirmed tick
  const labelMine = document.getElementById('trade-label-mine');
  if (labelMine) {
    labelMine.textContent = isSpectator
      ? trade.initiatorName
      : (myConfirmed ? '🔒 Your Offer (Confirmed — items locked)' : 'Your Offer');
  }
  const labelTheirs = document.getElementById('trade-label-theirs');
  if (labelTheirs) {
    labelTheirs.textContent = isSpectator
      ? trade.targetName
      : (theirConf ? `🔒 ${theirName}'s Offer (Confirmed)` : `${theirName}'s Offer`);
  }

  // Confirm / unconfirm buttons
  const confirmBtn   = document.getElementById('trade-confirm-btn');
  const unconfirmBtn = document.getElementById('trade-unconfirm-btn');
  const addBtn       = document.getElementById('trade-add-btn');
  if (confirmBtn)   confirmBtn.style.display   = (!myConfirmed && isParticipant && trade.status === 'active') ? '' : 'none';
  if (unconfirmBtn) unconfirmBtn.style.display = (myConfirmed  && isParticipant && trade.status === 'active') ? '' : 'none';
  if (addBtn)       addBtn.style.display       = (!myConfirmed && isParticipant && trade.status === 'active') ? '' : 'none';
  if (goldInput)    goldInput.disabled         = (myConfirmed  || !isParticipant || trade.status !== 'active');

  // Status bar
  const statusBar = document.getElementById('trade-status-bar');
  if (statusBar) {
    if (trade.status === 'complete') {
      statusBar.textContent = '🤝 Trade complete!';
      statusBar.className   = 'trade-status-bar trade-status-complete';
    } else if (trade.status === 'cancelled') {
      statusBar.textContent = '❌ Trade cancelled.';
      statusBar.className   = 'trade-status-bar trade-status-cancelled';
    } else if (trade.status === 'pending') {
      statusBar.textContent = `⏳ Waiting for ${trade.targetName} to accept...`;
      statusBar.className   = 'trade-status-bar';
    } else {
      const iConf = trade.initiatorConfirmed;
      const tConf = trade.targetConfirmed;
      if (iConf && tConf) {
        statusBar.textContent = '⚡ Both confirmed — completing trade...';
        statusBar.className   = 'trade-status-bar trade-status-ready';
      } else if (iConf) {
        statusBar.textContent = `✅ ${trade.initiatorName} confirmed — waiting for ${trade.targetName}...`;
        statusBar.className   = 'trade-status-bar trade-status-one';
      } else if (tConf) {
        statusBar.textContent = `✅ ${trade.targetName} confirmed — waiting for ${trade.initiatorName}...`;
        statusBar.className   = 'trade-status-bar trade-status-one';
      } else {
        statusBar.textContent = 'Add items and confirm when ready.';
        statusBar.className   = 'trade-status-bar';
      }
    }
  }

  // Spectator note
  const spectNote = document.getElementById('trade-spectator-note');
  if (spectNote) spectNote.style.display = isSpectator ? '' : 'none';

  // Complete or cancelled: claim / get back my escrowed goods. Idempotent — it only
  // acts while this client still has unsettled goods on the trade doc. (This used to
  // overwrite the character's inventory and gold with a stale snapshot on EVERY render.)
  _maybeSettle(trade, tradeId);

  // Auto-close modal after complete/cancel with a short delay
  if (trade.status === 'complete' || trade.status === 'cancelled') {
    setTimeout(() => _closeTradeModal(), 2500);
  }
}

// ── Build full tradeable item list from charData ─────
function _getTradableItems(charData) {
  // Always prefer the live window._charData so the picker shows the current inventory
  // (the module-level _charData is only updated at initTradeSystem time and can be stale).
  const cd = window._charData || charData || {};
  const items = [];
  // Regular inventory
  for (const i of (cd.inventory || [])) {
    if (i.name) items.push({ name: i.name, qty: i.qty ?? 1, icon: i.icon || _getIcon(i.name) });
  }
  // Equipped items: only add if NOT already in inventory (inventory filter excludes equipped items
  // on the dashboard side, so equipped items won't double-count here).
  const eq = cd.equipment || {};
  if (eq.weapon) {
    const wBase = eq.weapon.replace(/\s*\+\d+$/, '').trim();
    const existing = items.find(i => i.name.replace(/\s*\+\d+$/, '').trim() === wBase);
    if (!existing) items.push({ name: eq.weapon, qty: 1, icon: _getIcon(eq.weapon), equipped: true });
    // If it IS in inventory, mark it as equipped so UI can show (E) badge without double-counting qty
    else existing.equipped = true;
  }
  if (eq.armor) {
    const aBase = eq.armor.replace(/\s*\+\d+$/, '').trim();
    const existing = items.find(i => i.name.replace(/\s*\+\d+$/, '').trim() === aBase);
    if (!existing) items.push({ name: eq.armor, qty: 1, icon: _getIcon(eq.armor), equipped: true });
    else existing.equipped = true;
  }
  return items;
}

// ── Item picker ───────────────────────────────────
export function openTradeItemPicker() {
  const picker = document.getElementById('trade-item-picker');
  if (!picker) return;
  // 'flex', not 'block': the picker is a flex column (header / search / scrolling grid). Forcing
  // 'block' made the grid grow past the modal and be clipped, so the list could not be scrolled.
  picker.style.display = 'flex';
  // Start every opening with an empty search box, so the box and the list always agree.
  const _sbox = document.getElementById('trade-picker-search-input');
  if (_sbox) _sbox.value = '';

  const npcCtx = _getNpcContext();
  if (npcCtx) {
    // Async: fetch NPC inventory from Firestore, then render
    _getNpcDocData(npcCtx.npcId, npcCtx.locationId).then(npcDoc => {
      const items = (npcDoc?.inventory || []).map(i => ({ name: i.name, qty: i.qty ?? 1, icon: i.icon || _getIcon(i.name) }));
      _renderTradePickerItems(items, '');
    });
  } else {
    const charData = _getCharData();
    if (!charData) return;
    _renderTradePickerItems(_getTradableItems(charData), '');
  }
}

window._filterTradeItems = function(query) {
  const npcCtx = _getNpcContext();
  if (npcCtx) {
    _getNpcDocData(npcCtx.npcId, npcCtx.locationId).then(npcDoc => {
      const items = (npcDoc?.inventory || []).map(i => ({ name: i.name, qty: i.qty ?? 1, icon: i.icon || _getIcon(i.name) }));
      _renderTradePickerItems(items, query.toLowerCase());
    });
  } else {
    const charData = _getCharData();
    if (!charData) return;
    _renderTradePickerItems(_getTradableItems(charData), query.toLowerCase());
  }
};

function _renderTradePickerItems(items, filter) {
  const grid = document.getElementById('trade-picker-grid');
  if (!grid) return;
  const _byName = (i) => String(i.name || '').replace(/\s*\+\d+$/, '').trim();
  const filtered = (filter ? items.filter(i => i.name.toLowerCase().includes(filter)) : items.slice())
    .sort((a, b) => _byName(a).localeCompare(_byName(b), undefined, { sensitivity: 'base', numeric: true }));   // A-Z
  if (!filtered.length) {
    grid.innerHTML = `<div class="trade-picker-empty">No items found.</div>`;
    return;
  }
  grid.innerHTML = filtered.map(item => `
    <div class="trade-picker-item" onclick="window._pickTradeItem('${item.name.replace(/'/g, "\'")}')">
      <div class="trade-picker-icon">${item.icon || _getIcon(item.name)}</div>
      <div class="trade-picker-name">${item.name}${item.equipped ? ' <span style="color:#c9a84c;font-size:0.6rem">(E)</span>' : ''}</div>
      <div class="trade-picker-qty">×${item.qty}</div>
    </div>`).join('');
}

window._pickTradeItem = function(itemName) {
  // Show qty input
  const grid = document.getElementById('trade-picker-grid');
  if (!grid) return;
  const charData = _getCharData();
  // Use full tradable list so equipped items are included
  const allItems = _getTradableItems(charData || {});
  const owned = allItems.find(i => i.name === itemName);
  const max = owned?.qty ?? 1;

  grid.innerHTML = `
    <div class="trade-picker-qty-prompt">
      <div style="font-size:1.4rem">${_getIcon(itemName)}</div>
      <div style="font-weight:600;margin:6px 0">${itemName}</div>
      <div style="color:var(--text-dim);font-size:0.8rem;margin-bottom:10px">You own: ${max}</div>
      <div style="display:flex;align-items:center;gap:8px;justify-content:center">
        <button class="trade-qty-btn" onclick="this.nextElementSibling.value=Math.max(1,+this.nextElementSibling.value-1)">−</button>
        <input id="trade-pick-qty" type="number" class="trade-gold-input" value="1" min="1" max="${max}" style="width:60px;text-align:center"/>
        <button class="trade-qty-btn" onclick="this.previousElementSibling.value=Math.min(${max},+this.previousElementSibling.value+1)">+</button>
      </div>
      <div style="display:flex;gap:10px;margin-top:14px;justify-content:center">
        <button class="trade-confirm-btn" style="padding:6px 20px" onclick="
          const qty = parseInt(document.getElementById('trade-pick-qty').value)||1;
          window.addTradeItem(window._currentTradeId,'${itemName}',qty);
          window.closeTradeItemPicker();">Add to Offer</button>
        <button class="trade-unconfirm-btn" style="padding:6px 16px" onclick="window.openTradeItemPicker()">← Back</button>
      </div>
    </div>`;
};

// ── Render trade card in chat (called by dashboard.js) ──
export function renderTradeCard(trade, tradeId, el) {
  if (!el || !trade) return;
  const uid = _getUid();
  const isParticipant = trade.initiatorId === uid || trade.targetId === uid ||
    (trade.targetId?.startsWith('npc_') && (_isDeity || (window._charData?.isDeity)));

  const statusLabel = {
    pending:   '⏳ Pending',
    active:    '🔄 In Progress',
    complete:  '🤝 Complete',
    cancelled: '❌ Cancelled',
  }[trade.status] || '🔄 Trade';
  const safeStatus = ['pending', 'active', 'complete', 'cancelled'].includes(trade.status) ? trade.status : 'pending';

  const initItems  = (trade.initiatorItems  || []);
  const targItems  = (trade.targetItems     || []);

  function renderItemList(items, gold) {
    const parts = (Array.isArray(items) ? items : []).slice(0, 30).map(item => {
      const i = item && typeof item === 'object' ? item : {};
      const name = String(i.name || 'Item');
      return `
      <div class="tc-item">
        <span>${_tradeEscapeHtml(i.icon || _getIcon(name))}</span>
        <span>${_tradeEscapeHtml(name)}</span>
        <span class="tc-qty">×${_tradeNumber(i.qty)}</span>
      </div>`;
    }).join('');
    const safeGold = _tradeNumber(gold);
    const goldPart = safeGold ? `<div class="tc-item"><span>💰</span><span>${safeGold} Gold</span></div>` : '';
    return (parts + goldPart) || `<div class="tc-empty">Nothing offered</div>`;
  }

  const iConf = trade.initiatorConfirmed ? '✅' : '⬜';
  const tConf = trade.targetConfirmed    ? '✅' : '⬜';

  el.innerHTML = `
<div class="trade-card ${safeStatus}">
  <div class="trade-card-header">
    <div class="trade-card-title">🔄 TRADE</div>
    <div class="trade-card-status">${statusLabel}</div>
  </div>
  <div class="trade-card-body">
    <div class="trade-card-side">
      <div class="trade-card-player">${iConf} ${_tradeEscapeHtml(trade.initiatorName || 'Player')}</div>
      <div class="trade-card-items">${renderItemList(initItems, trade.initiatorGold)}</div>
    </div>
    <div class="trade-card-vs">⇌</div>
    <div class="trade-card-side">
      <div class="trade-card-player">${tConf} ${_tradeEscapeHtml(trade.targetName || 'Player')}</div>
      <div class="trade-card-items">${renderItemList(targItems, trade.targetGold)}</div>
    </div>
  </div>
  ${(safeStatus === 'active' || safeStatus === 'pending') && isParticipant ? `
  <div class="trade-card-footer">
    <button class="trade-card-open-btn" onclick="window._openTradeModal(${_tradeJsArg(tradeId)})">Open Trade Window</button>
  </div>` : ''}
</div>`;
}

function _tradeEscapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[char]);
}
function _tradeJsArg(value) {
  return _tradeEscapeHtml(JSON.stringify(String(value ?? '')));
}
function _tradeNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0;
}

// ── Global bindings ────────────────────────────────
window.initTradeSystem      = initTradeSystem;
window.updateTradeCharData  = updateTradeCharData;   // called by dashboard._refreshInvDisplay to keep charData live
window.acceptNpcTrade        = (id, npcUid) => acceptNpcTrade(id, npcUid).catch(e => window.showToast?.(e.message, 'error'));
window.updateTradeContext   = updateTradeContext;
window.initiateTrade        = initiateTrade;
window.acceptTradeRequest   = async (id) => acceptTradeRequest(id).catch(e => window.showToast?.(e.message, 'error'));
window.declineTradeRequest  = async (id) => declineTradeRequest(id).catch(e => window.showToast?.(e.message, 'error'));
window.cancelTrade          = (id) => cancelTrade(id).catch(e => window.showToast?.(e.message, 'error'));
window.addTradeItem         = (id, name, qty) => addTradeItem(id, name, qty).catch(e => window.showToast?.(e.message, 'error'));
window.removeTradeItem      = (id, name) => removeTradeItem(id, name).catch(e => window.showToast?.(e.message, 'error'));
window.setTradeGold         = (id, amt) => setTradeGold(id, amt).catch(e => window.showToast?.(e.message, 'error'));
window.confirmTrade         = (id) => confirmTrade(id).catch(e => window.showToast?.(e.message, 'error'));
window.unconfirmTrade       = (id) => unconfirmTrade(id).catch(e => window.showToast?.(e.message, 'error'));
window.openTradeItemPicker  = openTradeItemPicker;
window.closeTradeItemPicker = () => { const p = document.getElementById('trade-item-picker'); if (p) p.style.display = 'none'; };
window.renderTradeCard      = renderTradeCard;
window._openTradeModal      = _openTradeModal;
// Live-mount a trade card — all viewers (traders + spectators) see real-time updates.
const _tradeCardUnsubs = new Map();

window.mountTradeCard = (tradeId, el, snapshot) => {
  if (!el) return;
  if (_tradeCardUnsubs.has(tradeId)) {
    _tradeCardUnsubs.get(tradeId)();
    _tradeCardUnsubs.delete(tradeId);
  }
  // Chat carries a deliberately shareable snapshot for spectators. Only the
  // participants (and deity operators handling NPC trades) may subscribe to
  // the private backing trade document.
  if (!snapshot || typeof snapshot !== 'object') {
    el.innerHTML = '<div class="trade-card trade-card-unavailable">Trade details are unavailable.</div>';
    return;
  }
  renderTradeCard(snapshot, tradeId, el);
  const uid = _getUid();
  const isParticipant = snapshot.initiatorId === uid || snapshot.targetId === uid;
  const isNpcOperator = snapshot.targetId?.startsWith('npc_') && (_isDeity || window._charData?.isDeity);
  if (!isParticipant && !isNpcOperator) return;

  // Attach a live listener — updates whenever the trade doc changes
  const unsub = onSnapshot(doc(db, 'trades', tradeId), (snap) => {
    if (!snap.exists()) return;
    const trade = snap.data();
    renderTradeCard(trade, tradeId, el);
    if (trade.status === 'complete') {
      // Settle only if this client still has unclaimed goods. Completed cards from old
      // chat history mount constantly; the old code re-applied each trade's stored
      // inventory snapshot to the player's character every time one mounted.
      _maybeSettle(trade, tradeId);
      unsub();
      _tradeCardUnsubs.delete(tradeId);
    } else if (trade.status === 'cancelled') {
      _maybeSettle(trade, tradeId);
      unsub();
      _tradeCardUnsubs.delete(tradeId);
    }
  });
  _tradeCardUnsubs.set(tradeId, unsub);
};

window.unmountTradeCards = () => {
  for (const unsub of _tradeCardUnsubs.values()) unsub();
  _tradeCardUnsubs.clear();
};
