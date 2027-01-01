// ═══════════════════════════════════════════════════════════════
//  FORGE OF LEGENDS — server-side trade engine
//  functions/trades.js
//
//  EVERY change to a trade goes through the `tradeAction` callable (wired up in
//  index.js), running as the admin SDK. Firestore rules deny direct client writes
//  to /trades, so a tampered browser can no longer forge escrow, confirmations,
//  settlement lists or completion. The user's identity comes from the auth token,
//  never from the request body.
//
//  Escrow model (same as the client version it replaces):
//    lock    — confirming moves the caller's offered items + gold OUT of their
//              inventory into escrow on the trade doc, in one transaction. If the
//              other side is already locked, the same transaction completes the
//              trade (so it can only ever complete once).
//    settle  — each side claims the OTHER side's escrow (complete) or takes its own
//              back (cancelled), exactly once, tracked by trade.settleFor.
//    unlock  — "Edit Offer": escrow returns to the owner.
//
//  Whole item objects move (id, enchant level, grade…), and an equipped slot is
//  cleared if its item leaves.
//
//  The logic is a factory over injected db/FieldValue/HttpsError so it can be unit
//  tested without Firebase.
// ═══════════════════════════════════════════════════════════════

const MAX_OFFER_LINES = 24;
const MAX_QTY         = 99999;
const MAX_GOLD        = 1e9;

function createTradeHandlers({ db, FieldValue, HttpsError }) {
  const fail = (code, msg) => new HttpsError(code, msg);
  const baseName = (n) => String(n || '').replace(/\s*\+\d+$/, '').trim().toLowerCase();
  const isPosInt = (n, max) => Number.isInteger(n) && n >= 1 && n <= max;
  const tradeRefOf = (id) => db.collection('trades').doc(id);

  async function isDeity(uid) {
    const s = await db.collection('users').doc(uid).get();
    return s.exists && s.data().role === 'deity';
  }

  // Which side of this trade is `uid`? ('initiator' | 'target' | null)
  function sideOf(trade, uid, deity) {
    if (trade.initiatorId === uid) return 'initiator';
    if (trade.targetId === uid)    return 'target';
    if (String(trade.targetId || '').startsWith('npc_') && deity) return 'target';
    return null;
  }
  // The doc holding a side's inventory/gold: a character, or an NPC doc (deity-run).
  function storeRef(trade, side) {
    const npcId = trade[side + 'NpcId'];
    if (npcId) return db.collection('npcs').doc(trade[side + 'NpcLoc']).collection('list').doc(npcId);
    return db.collection('characters').doc(trade[side + 'Id']);
  }
  const settleKey = (trade, side) => (trade[side + 'NpcId'] ? 'npc' : trade[side + 'Id']);

  // Plain, JSON-safe view of a trade for the client (no timestamps / escrow).
  function publicTrade(t) {
    const keep = ['initiatorId','initiatorName','initiatorItems','initiatorGold','initiatorConfirmed',
                  'initiatorNpcId','initiatorNpcLoc','targetId','targetName','targetItems','targetGold',
                  'targetConfirmed','targetNpcId','targetNpcLoc','status','chatTab','chatLocationId'];
    const out = {};
    for (const k of keep) if (t[k] !== undefined) out[k] = t[k];
    return out;
  }

  // ── Item helpers (work on COPIES; the caller writes the result) ──────────
  const isEquippedEntry = (item, eq) =>
    !!(item.iid && eq && (item.iid === eq.weaponIid || item.iid === eq.armorIid));

  // Remove `qty` of `name`. Non-equipped copies first. Returns the new inventory and
  // the REAL item objects taken (id, enchant, grade, type… preserved).
  function takeItems(inv, equipment, name, qty) {
    const out   = inv.map(i => ({ ...i }));
    const exact = out.filter(i => i.name === name);
    const pool  = exact.length ? exact : out.filter(i => baseName(i.name) === baseName(name));
    pool.sort((a, b) => Number(isEquippedEntry(a, equipment)) - Number(isEquippedEntry(b, equipment)));
    let need = qty; const taken = [];
    for (const entry of pool) {
      if (need <= 0) break;
      const have = entry.qty ?? 1;
      const t = Math.min(have, need);
      taken.push({ ...entry, qty: t });
      entry.qty = have - t;
      need -= t;
    }
    if (need > 0) throw fail('failed-precondition', `You no longer have ${qty}× ${name}.`);
    return { inv: out.filter(i => (i.qty ?? 1) > 0), taken };
  }
  // If the equipped weapon/armor left the inventory, clear the slot too.
  function clearMissingEquipment(inv, equipment) {
    const upd = {};
    for (const [slot, idField] of [['weapon', 'weaponIid'], ['armor', 'armorIid']]) {
      const nm = equipment && equipment[slot];
      if (!nm) continue;
      const iid = equipment[idField];
      const stillOwned = iid ? inv.some(i => i.iid === iid)
                             : inv.some(i => baseName(i.name) === baseName(nm));
      if (!stillOwned) { upd[`equipment.${slot}`] = ''; upd[`equipment.${idField}`] = ''; }
    }
    return upd;
  }
  const makeIid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  // Add real item objects to a copy of the inventory (stack when identical).
  function mergeItems(inv, items) {
    const out = (inv || []).map(i => ({ ...i }));
    for (const it of (items || [])) {
      if (it.iid) {                                   // unique piece: never merged, never duplicated
        if (!out.some(x => x.iid === it.iid)) out.push({ ...it });
        continue;
      }
      const ex = out.find(x => !x.iid && x.name === it.name && (x.enchantLevel || 0) === (it.enchantLevel || 0));
      if (ex) ex.qty = (ex.qty ?? 1) + (it.qty ?? 1);
      else {
        const ni = { ...it };
        if (ni.type === 'equipment' || ni.type === 'weapon' || ni.type === 'armor') ni.iid = makeIid();
        out.push(ni);
      }
    }
    return out;
  }

  // Run `fn(tx, tradeRef, trade)` in a transaction on the trade doc.
  async function tradeTx(tradeId, fn) {
    if (!tradeId || typeof tradeId !== 'string') throw fail('invalid-argument', 'Missing trade id.');
    const ref = tradeRefOf(tradeId);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw fail('not-found', 'Trade not found.');
      return fn(tx, ref, snap.data());
    });
  }

  // ── create ─────────────────────────────────────────────
  async function create(uid, deity, d) {
    const targetUid = d.targetUid;
    if (!targetUid || typeof targetUid !== 'string' || targetUid.length > 128) throw fail('invalid-argument', 'Invalid trade target.');
    if (targetUid === uid) throw fail('invalid-argument', "You can't trade with yourself.");

    const meSnap = await db.collection('characters').doc(uid).get();
    if (!meSnap.exists) throw fail('not-found', 'Character not found.');
    const me = meSnap.data();

    let targetName = String(d.targetName || '').slice(0, 60);
    const targetIsNpc = targetUid.startsWith('npc_');
    if (!targetIsNpc) {
      const tSnap = await db.collection('characters').doc(targetUid).get();
      if (!tSnap.exists) throw fail('not-found', 'That player was not found.');
      targetName = tSnap.data().name || targetName;      // name comes from the server, not the client
    }   // (players may trade with NPCs; a deity answers for them)

    const npc = d.initiatorNpc;
    if (npc && !deity) throw fail('permission-denied', 'Only a deity can trade as an NPC.');

    const tab   = ['rp', 'general'].includes(d.chatTab) ? d.chatTab : 'rp';
    const locId = String(d.chatLocationId || '').slice(0, 80);

    const doc = {
      initiatorId: uid, initiatorName: me.name || 'Player',
      initiatorItems: [], initiatorGold: 0, initiatorConfirmed: false,
      ...(npc && npc.npcId ? { initiatorNpcId: String(npc.npcId).slice(0, 80), initiatorNpcLoc: String(npc.locationId || '').slice(0, 80) } : {}),
      targetId: targetUid, targetName,
      targetItems: [], targetGold: 0, targetConfirmed: false,
      status: 'pending', targetIsNpc, settleFor: [],
      chatTab: tab, chatLocationId: locId,
      createdAt: FieldValue.serverTimestamp(),
    };
    const ref = await db.collection('trades').add(doc);
    return { tradeId: ref.id, trade: publicTrade(doc), initiatorName: doc.initiatorName, targetName };
  }

  // ── accept (player target, or a deity answering for an NPC) ──
  async function accept(uid, deity, d) {
    return tradeTx(d.tradeId, async (tx, ref, trade) => {
      if (trade.status !== 'pending') throw fail('failed-precondition', 'Trade already handled.');
      const upd = { status: 'active' };
      if (String(trade.targetId).startsWith('npc_')) {
        if (!deity) throw fail('permission-denied', 'Only a deity can accept on behalf of an NPC.');
        const npcId = String(d.npcId || String(trade.targetId).replace('npc_', '')).slice(0, 80);
        upd.targetNpcId  = npcId;
        upd.targetNpcLoc = String(d.npcLoc || trade.chatLocationId || 'global').slice(0, 80);
      } else if (trade.targetId !== uid) {
        throw fail('permission-denied', 'This trade is not for you.');
      }
      tx.update(ref, upd);
      return { trade: publicTrade({ ...trade, ...upd }) };
    });
  }

  // ── offer edits (items / gold) ─────────────────────────
  async function editOffer(uid, deity, d, mutate) {
    return tradeTx(d.tradeId, async (tx, ref, trade) => {
      if (trade.status !== 'active') throw fail('failed-precondition', 'Trade is not active.');
      const side = sideOf(trade, uid, deity);
      if (!side) throw fail('permission-denied', 'Not your trade.');
      if (trade[side + 'Confirmed']) throw fail('failed-precondition', 'Unconfirm first to change your offer.');
      const other = side === 'initiator' ? 'target' : 'initiator';
      // The other side already locked their goods against the offer they saw; changing
      // ours now would be a bait-and-switch.
      if (trade[other + 'Confirmed']) {
        throw fail('failed-precondition', 'The other player has already confirmed. Ask them to press Edit Offer first, or cancel the trade.');
      }
      const sSnap = await tx.get(storeRef(trade, side));
      if (!sSnap.exists) throw fail('not-found', 'Could not read your inventory.');
      const upd = mutate(trade, side, sSnap.data());
      tx.update(ref, upd);
      return { ok: true };
    });
  }
  const offerAdd = (uid, deity, d) => {
    const name = String(d.name || '').slice(0, 100);
    if (!name) throw fail('invalid-argument', 'Missing item name.');
    if (!isPosInt(d.qty, MAX_QTY)) throw fail('invalid-argument', 'Invalid quantity.');
    return editOffer(uid, deity, d, (trade, side, store) => {
      const inv = store.inventory || [];
      const exact = inv.filter(i => i.name === name);
      const pool  = exact.length ? exact : inv.filter(i => baseName(i.name) === baseName(name));
      const owned = pool.reduce((s, i) => s + (i.qty ?? 1), 0);
      const items = [...(trade[side + 'Items'] || [])];
      const already = items.reduce((s, i) => i.name === name ? s + i.qty : s, 0);
      if (already + d.qty > owned) throw fail('failed-precondition', `You only have ${owned}× ${name} total.`);
      const ex = items.find(i => i.name === name);
      if (ex) ex.qty += d.qty;
      else {
        if (items.length >= MAX_OFFER_LINES) throw fail('failed-precondition', 'Too many different items in one trade.');
        items.push({ name, qty: d.qty, icon: (pool[0] && pool[0].icon) || '📦' });
      }
      return { [side + 'Items']: items };
    });
  };
  const offerRemove = (uid, deity, d) => {
    const name = String(d.name || '');
    return editOffer(uid, deity, d, (trade, side) => ({
      [side + 'Items']: (trade[side + 'Items'] || []).filter(i => i.name !== name),
    }));
  };
  const offerGold = (uid, deity, d) => {
    const amount = d.amount;
    if (!Number.isInteger(amount) || amount < 0 || amount > MAX_GOLD) throw fail('invalid-argument', 'Invalid gold amount.');
    return editOffer(uid, deity, d, (trade, side, store) => {
      if ((store.gold || 0) < amount) throw fail('failed-precondition', 'Not enough gold.');
      return { [side + 'Gold']: amount };
    });
  };

  // ── lock (Confirm): escrow my offer; completes the trade if the other side is locked ──
  async function lock(uid, deity, d) {
    return tradeTx(d.tradeId, async (tx, ref, trade) => {
      if (trade.status !== 'active') throw fail('failed-precondition', 'Trade is not active.');
      const side = sideOf(trade, uid, deity);
      if (!side) throw fail('permission-denied', 'Not your trade.');
      if (trade[side + 'Confirmed']) throw fail('failed-precondition', 'You already confirmed.');

      const sRef  = storeRef(trade, side);
      const sSnap = await tx.get(sRef);
      if (!sSnap.exists) throw fail('not-found', 'Could not read your inventory.');
      const store = sSnap.data();

      const gold = trade[side + 'Gold'] || 0;
      if ((store.gold || 0) < gold) throw fail('failed-precondition', 'Not enough gold.');

      let inv = store.inventory || [];
      const taken = [];
      for (const offered of (trade[side + 'Items'] || [])) {
        const r = takeItems(inv, store.equipment, offered.name, offered.qty);
        inv = r.inv; taken.push(...r.taken);
      }

      const other = side === 'initiator' ? 'target' : 'initiator';
      const otherLocked = !!(trade[other + 'Confirmed'] && trade.escrow && trade.escrow[other]);

      const tradeUpd = { [side + 'Confirmed']: true, [`escrow.${side}`]: { items: taken, gold } };
      if (otherLocked) {
        Object.assign(tradeUpd, {
          status: 'complete',
          completedAt: FieldValue.serverTimestamp(),
          settleFor: [settleKey(trade, 'initiator'), settleKey(trade, 'target')],
        });
      }
      tx.update(sRef, {
        inventory: inv,
        ...(gold ? { gold: FieldValue.increment(-gold) } : {}),
        ...clearMissingEquipment(inv, store.equipment),
      });
      tx.update(ref, tradeUpd);
      return { side, completed: otherLocked, trade: publicTrade(trade) };
    });
  }

  // ── unlock (Edit Offer): take my escrow back ───────────
  async function unlock(uid, deity, d) {
    return tradeTx(d.tradeId, async (tx, ref, trade) => {
      if (trade.status !== 'active') return { unlocked: false };
      const side = sideOf(trade, uid, deity);
      if (!side || !trade[side + 'Confirmed']) return { unlocked: false };
      const escrow = trade.escrow && trade.escrow[side];
      if (escrow) {
        const sRef  = storeRef(trade, side);
        const sSnap = await tx.get(sRef);
        if (!sSnap.exists) throw fail('not-found', 'Could not read your inventory.');
        const store = sSnap.data();
        tx.update(sRef, {
          inventory: mergeItems(store.inventory, escrow.items),
          ...(escrow.gold ? { gold: FieldValue.increment(escrow.gold) } : {}),
        });
      }
      tx.update(ref, { [side + 'Confirmed']: false, [`escrow.${side}`]: FieldValue.delete() });
      return { unlocked: true, side, trade: publicTrade(trade) };
    });
  }

  // ── cancel / decline ───────────────────────────────────
  async function cancel(uid, deity, d) {
    return tradeTx(d.tradeId, async (tx, ref, trade) => {
      const side = sideOf(trade, uid, deity);
      if (!side && !deity) throw fail('permission-denied', 'Not your trade.');
      if (trade.status !== 'pending' && trade.status !== 'active') return { cancelled: false, trade: publicTrade(trade) };
      const settleFor = ['initiator', 'target']
        .filter(sd => trade.escrow && trade.escrow[sd])
        .map(sd => settleKey(trade, sd));
      tx.update(ref, { status: 'cancelled', cancelledBy: uid, cancelReason: d.reason === 'declined' ? 'declined' : 'cancelled', settleFor });
      return { cancelled: true, trade: publicTrade(trade) };
    });
  }

  // ── settle: claim what is mine, exactly once ───────────
  //   complete → the OTHER side's escrow;  cancelled → my OWN escrow back
  async function settle(uid, deity, d) {
    return tradeTx(d.tradeId, async (tx, ref, trade) => {
      if (!trade.escrow) return { settled: false };              // legacy / never escrowed
      const side = sideOf(trade, uid, deity);
      if (!side) return { settled: false };
      const key = settleKey(trade, side);
      if (!(trade.settleFor || []).includes(key)) return { settled: false };
      const other = side === 'initiator' ? 'target' : 'initiator';
      let give;
      if (trade.status === 'complete')       give = trade.escrow[other];
      else if (trade.status === 'cancelled') give = trade.escrow[side];
      else return { settled: false };

      const sRef  = storeRef(trade, side);
      const sSnap = await tx.get(sRef);
      if (!sSnap.exists) throw fail('not-found', 'Could not read your inventory.');
      const store = sSnap.data();
      const upd = {};
      if (give && give.items && give.items.length) upd.inventory = mergeItems(store.inventory, give.items);
      if (give && give.gold) upd.gold = FieldValue.increment(give.gold);
      if (Object.keys(upd).length) tx.update(sRef, upd);
      tx.update(ref, { settleFor: FieldValue.arrayRemove(key) });
      return { settled: true, side, trade: publicTrade(trade) };
    });
  }

  // Login recovery runs through Admin SDK queries so clients never need broad
  // read access to the private trades collection just to find pending escrow.
  async function recover(uid, deity) {
    const keys = [uid];
    if (deity) keys.push('npc');
    let recovered = 0;
    for (const key of keys) {
      let cursor = null;
      while (true) {
        let query = db.collection('trades')
          .where('settleFor', 'array-contains', key)
          .orderBy('__name__')
          .limit(100);
        if (cursor) query = query.startAfter(cursor);
        const page = await query.get();
        if (page.empty) break;
        for (const tradeDoc of page.docs) {
          const result = await settle(uid, deity, { tradeId: tradeDoc.id });
          if (result.settled) recovered++;
        }
        cursor = page.docs[page.docs.length - 1];
        if (page.size < 100) break;
      }
    }
    return { recovered };
  }

  // ── dispatcher ─────────────────────────────────────────
  async function handle(uid, data) {
    const d = data || {};
    const deity = await isDeity(uid);              // one cheap read; also gates NPC trades
    switch (d.action) {
      case 'create':      return create(uid, deity, d);
      case 'accept':      return accept(uid, deity, d);
      case 'offerAdd':    return offerAdd(uid, deity, d);
      case 'offerRemove': return offerRemove(uid, deity, d);
      case 'offerGold':   return offerGold(uid, deity, d);
      case 'lock':        return lock(uid, deity, d);
      case 'unlock':      return unlock(uid, deity, d);
      case 'cancel':      return cancel(uid, deity, d);
      case 'settle':      return settle(uid, deity, d);
      case 'recover':     return recover(uid, deity);
      default: throw fail('invalid-argument', 'Unknown trade action.');
    }
  }

  return { handle };
}

module.exports = { createTradeHandlers };
