import { signInWithEmailAndPassword } from 'firebase/auth';
import { collection, doc, getDocFromServer, onSnapshot, query, orderBy, updateDoc } from 'firebase/firestore';
import { auth, db } from './live-firebase.js';
import * as duel from '../../../js/duel.js';
import * as trade from '../../../js/trade.js';

const role = new URL(location.href).searchParams.get('role');
const other = role === 'A' ? 'B' : 'A';
const notices = [];
window.showToast = (message, type) => notices.push({ message, type });
window.getItemIcon = () => '📦';
window.SKILL_TREES = {
  Warrior: { basic: [{ name: 'Cleave' }], intermediate: [{ name: 'War Stomp' }], advanced: [] },
  Guardian: { basic: [{ name: 'Shield Bash' }], intermediate: [{ name: 'Stone Skin' }], advanced: [] },
};

async function main() {
  const { user } = await signInWithEmailAndPassword(auth, role + '@example.test', 'local-test-password');
  const peer = await fetch('/identity?role=' + other).then(r => r.json());
  const snap = await getDocFromServer(doc(db, 'characters', user.uid));
  window._uid = user.uid;
  window._charData = snap.data();
  window.refreshCharData = async () => {
    window._charData = (await getDocFromServer(doc(db, 'characters', user.uid))).data();
  };
  duel.initDuelSystem(user.uid, window._charData);
  trade.initTradeSystem(user.uid, window._charData);
  const chat = document.getElementById('chat');
  let cards = new Map();
  // Exercise the same card renderers used by both chat streams.
  const watch = (tab, path) => onSnapshot(query(collection(db, ...path), orderBy('timestamp')), result => {
    for (const change of result.docChanges()) {
      if (change.type !== 'added') continue;
      const message = change.doc.data();
      const el = document.createElement('div');
      el.dataset.tab = tab;
      chat.appendChild(el);
      if (message.isDuelCard) {
        cards.set(message.duelId, el);
        duel.mountDuelCard(message.duelId, el, message.duelSnapshot);
      } else if (message.isTradeCard) {
        trade.renderTradeCard(message.tradeSnapshot, message.tradeId, el);
      } else el.textContent = message.text || '';
    }
  });
  watch('general', ['general-chat', 'global', 'messages']);
  watch('rp', ['chats', 'test-town', 'messages']);
  await fetch('/ready?role=' + role, { method: 'POST' });
  const actions = {
    startDuel: async args => duel.initiateChatDuel(peer.uid, peer.name, args.tab, args.location),
    acceptDuel: async args => duel.acceptDuelChallenge(args.id),
    tamperDuel: async args => {
      try { await updateDoc(doc(db, 'chatDuels', args.id), { targetHp: 0 }); return false; }
      catch { return true; }
    },
    declineDuel: async args => duel.declineDuelChallenge(args.id),
    turn: async args => duel.doDuelTurn(args.id, args.action, args.skill),
    forfeit: async args => duel.forfeitChatDuel(args.id),
    startTrade: async args => trade.initiateTrade(peer.uid, peer.name, { tab: args.tab, locationId: args.location }),
    acceptTrade: async args => trade.acceptTradeRequest(args.id),
    add: async args => trade.addTradeItem(args.id, args.name, args.qty),
    gold: async args => trade.setTradeGold(args.id, args.amount),
    confirm: async args => trade.confirmTrade(args.id),
    cancel: async args => trade.cancelTrade(args.id),
    refresh: async () => window.refreshCharData(),
    inspect: async () => ({ cards: [...cards.keys()], text: chat.textContent, notices }),
  };
  for (;;) {
    const cmd = await fetch('/next?role=' + role).then(r => r.json());
    if (!cmd) { await new Promise(r => setTimeout(r, 100)); continue; }
    try {
      const value = await actions[cmd.action](cmd.args || {});
      await fetch('/result', { method: 'POST', body: JSON.stringify({ id: cmd.id, value, notices: notices.splice(0) }) });
    } catch (e) {
      await fetch('/result', { method: 'POST', body: JSON.stringify({ id: cmd.id, error: e.message }) });
    }
  }
}
main().catch(e => fetch('/failure?role=' + role, { method: 'POST', body: String(e.stack || e) }));
