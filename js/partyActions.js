// Party membership actions and leader/member controls.
export function createPartyActions({ state, db, doc, updateDoc, deleteDoc, collection, getDocs, arrayUnion, arrayRemove, getUid, getCharData, gameAction, subscribeParty, inkConfirm }) {
  const _partyState = state;
window.setPartyProfilePic = async function(url) {
  if (!_partyState.id || !_partyState.party || _partyState.party.leader !== getCharData().uid) return window.showToast('Only leader can set party picture.');
  await updateDoc(doc(db, 'parties', _partyState.id), { profilePic: url });
  window.showToast('Party picture updated!', 'success');
};

// ── Party / Raid loading overlay ─────────────────────
const _PARTY_LOAD = {
  create:  { icon:'🛡️', msg:'Creating Party...',    sub:'Setting up your banner in the realm' },
  join:    { icon:'🤝', msg:'Joining Party...',      sub:'Crossing the realm to find your allies' },
  enter:   { icon:'🚪', msg:'Entering Party...',     sub:'Locating your party' },
  solo:    { icon:'💀', msg:'Entering Solo Raid...',  sub:'Preparing the battlefield' },
  raid:    { icon:'⚔️', msg:'Starting Raid...',      sub:'Summoning the boss' },
  party:   { icon:'⏳', msg:'Loading Party...',      sub:'Fetching party data from the realm' },
};
function _showPartyLoader(type) {
  const ui = document.getElementById('boss-raid-ui');
  if (!ui) return;
  const { icon, msg, sub } = _PARTY_LOAD[type] || _PARTY_LOAD.party;
  ui.style.display = 'block';
  ui.innerHTML = `
    <div class="party-loading-overlay">
      <div class="party-loading-icon">${icon}</div>
      <div class="party-loading-spinner"></div>
      <div class="party-loading-msg">${msg}</div>
      <div class="party-loading-sub">${sub}</div>
    </div>`;
}

window.createParty = async function() {
  if (_partyState.id) return window.showToast('Already in a party.', 'error');
  _showPartyLoader('create');
  try {
    // The server charges the 5,000 gold fee and creates the party document in ONE
    // transaction (so there is no "fee taken but party failed" case to refund).
    const _pr = await gameAction('partyCreate');
    const code = _pr.party.code;
    getCharData().gold = _pr.gold;
    _partyState.id = _pr.party.id;
    _partyState.party = { ..._pr.party, createdAt: new Date() };
    subscribeParty(_partyState.id);
    window.showToast('Party created! Share code: ' + code, 'success');
    window._raidState = 'party';
    window.showBossSelect();
  } catch(e) {
    window.showToast(e?.userAbort ? e.message : 'Failed to create party. Try again.', 'error');
    window._raidState = 'init'; window.showBossSelect();
  }
};

window.joinParty = async function(code) {
  if (_partyState.id) return window.showToast('Already in a party.', 'error');
  _showPartyLoader('join');
  try {
    const q = collection(db, 'parties');
    let found = null;
    const snap = await getDocs(q);
    snap.forEach(docSnap => { const d = docSnap.data(); if (d.code === code) found = d; });
    if (!found) { window.showToast('Party not found.', 'error'); window._raidState = 'init'; window.showBossSelect(); return; }
    await updateDoc(doc(db, 'parties', found.id), {
      memberUids: arrayUnion(getUid()),
      members: arrayUnion({ uid: getUid(), name: getCharData().name, avatar: getCharData().avatarUrl, rank: getCharData().rank || 'Wanderer', level: getCharData().level || 1 })
    });
    _partyState.id = found.id;
    subscribeParty(_partyState.id);
    window.showToast('Joined party!', 'success');
    window._raidState = 'party'; window.showBossSelect();
  } catch(e) {
    window.showToast('Failed to join party. Try again.', 'error');
    window._raidState = 'init'; window.showBossSelect();
  }
};

window.enterParty = async function() {
  if (_partyState.id && _partyState.party) { window._raidState = 'party'; window.showBossSelect(); window.showToast('Entered party.', 'info'); return; }
  _showPartyLoader('enter');
  try {
    const snap = await getDocs(collection(db, 'parties'));
    let found = null;
    snap.forEach(docSnap => { const d = docSnap.data(); if (d.members && d.members.some(m => m.uid === getUid())) found = d; });
    if (!found) { window.showToast('Not in a party.', 'error'); window._raidState = 'init'; window.showBossSelect(); return; }
    _partyState.id = found.id;
    subscribeParty(_partyState.id);
    window._raidState = 'party'; window.showBossSelect();
    window.showToast('Entered party.', 'info');
  } catch(e) {
    window.showToast('Failed to enter party. Try again.', 'error');
    window._raidState = 'init'; window.showBossSelect();
  }
};

window.leaveParty = async function() {
  if (!_partyState.id || !_partyState.party) return;

  const isLeader = _partyState.party.leader === getCharData().uid;
  const otherMembers = (_partyState.party.members || []).filter(m => m.uid !== getCharData().uid);

  // If leader and there are other members, show transfer picker first
  if (isLeader && otherMembers.length > 0) {
    const chosen = await _pickNewLeader(otherMembers);
    if (chosen === null) return; // cancelled

    const partyDoc = doc(db, 'parties', _partyState.id);
    const selfMember = (_partyState.party.members || []).find(m => m.uid === getCharData().uid) || { uid: getCharData().uid, name: getCharData().name, avatar: getCharData().avatarUrl, rank: getCharData().rank || 'Wanderer', level: getCharData().level || 1 };
    await updateDoc(partyDoc, {
      leader: chosen.uid,
      memberUids: arrayRemove(getCharData().uid),
      members: arrayRemove(selfMember),
    });
    _partyState.id = null; _partyState.party = null;
    if (_partyState.unsub) _partyState.unsub();
    window.showToast(`Left party. ${chosen.name} is the new leader.`, 'info');
    window.renderPartyUI();
    return;
  }

  // Non-leader, or leader leaving an empty party — simple confirm
  const confirmed = await inkConfirm('Leave the party?');
  if (!confirmed) return;

  const partyDoc = doc(db, 'parties', _partyState.id);
  const selfMember = (_partyState.party.members || []).find(m => m.uid === getCharData().uid) || { uid: getCharData().uid, name: getCharData().name, avatar: getCharData().avatarUrl, rank: getCharData().rank || 'Wanderer', level: getCharData().level || 1 };
  await updateDoc(partyDoc, {
    memberUids: arrayRemove(getCharData().uid),
    members: arrayRemove(selfMember),
  });
  _partyState.id = null; _partyState.party = null;
  if (_partyState.unsub) _partyState.unsub();
  window.showToast('Left party.', 'info');
  window.renderPartyUI();
};

// Shows a modal letting the leader pick who inherits leadership
function _pickNewLeader(members) {
  return new Promise((resolve) => {
    document.getElementById('_pick-leader-modal')?.remove();

    const overlay = document.createElement('div');
    overlay.id = '_pick-leader-modal';
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.78);z-index:10000;display:flex;align-items:center;justify-content:center;';

    const memberBtns = members.map(m => {
      const av = m.avatar?.startsWith('http')
        ? `<img src="${m.avatar}" style="width:36px;height:36px;border-radius:50%;object-fit:cover;border:1.5px solid var(--border);flex-shrink:0;">`
        : `<span style="font-size:1.4rem;">${m.avatar || '👤'}</span>`;
      return `<button class="_pick-leader-btn" data-uid="${m.uid}" data-name="${m.name}"
        style="display:flex;align-items:center;gap:12px;width:100%;padding:10px 14px;background:rgba(255,255,255,0.04);border:1.5px solid var(--border);border-radius:10px;cursor:pointer;color:var(--text);font-size:0.95rem;transition:background 0.15s;text-align:left;">
        ${av}
        <span>${m.name}</span>
      </button>`;
    }).join('');

    overlay.innerHTML = `
      <div style="background:var(--ink2);border:1.5px solid var(--border);border-radius:18px;padding:30px 28px;max-width:360px;width:90%;box-shadow:0 8px 40px #0008;">
        <div style="font-family:var(--font-display);font-size:0.8rem;letter-spacing:0.12em;color:var(--gold);margin-bottom:6px;">LEAVING PARTY</div>
        <div style="font-size:1rem;color:var(--text);margin-bottom:18px;line-height:1.5;">You are the leader. Choose who takes over before you leave:</div>
        <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:20px;">${memberBtns}</div>
        <button id="_pick-leader-cancel" style="width:100%;padding:9px;background:transparent;border:1px solid var(--border);border-radius:8px;color:var(--text-dim);cursor:pointer;font-size:0.85rem;">Cancel</button>
      </div>`;

    document.body.appendChild(overlay);

    overlay.querySelectorAll('._pick-leader-btn').forEach(btn => {
      btn.onmouseenter = () => btn.style.background = 'rgba(201,168,76,0.08)';
      btn.onmouseleave = () => btn.style.background = 'rgba(255,255,255,0.04)';
      btn.onclick = () => {
        overlay.remove();
        resolve({ uid: btn.dataset.uid, name: btn.dataset.name });
      };
    });

    document.getElementById('_pick-leader-cancel').onclick = () => { overlay.remove(); resolve(null); };
    overlay.addEventListener('click', e => { if (e.target === overlay) { overlay.remove(); resolve(null); } });
  });
}

window.deleteParty = async function() {
  if (!_partyState.id || !_partyState.party || _partyState.party.leader !== getCharData().uid) return window.showToast('Only leader can delete.');
  await deleteDoc(doc(db, 'parties', _partyState.id));
  _partyState.id = null; _partyState.party = null;
  if (_partyState.unsub) _partyState.unsub();
  window.showToast('Party deleted.', 'info');
  window.renderPartyUI();
};

window.kickMember = async function(uid) {
  if (!_partyState.id || !_partyState.party || _partyState.party.leader !== getCharData().uid) return window.showToast('Only leader can kick.');
  const partyDoc = doc(db, 'parties', _partyState.id);
  const member = _partyState.party.members.find(m => m.uid === uid);
  if (!member) return;
  await updateDoc(partyDoc, {
    memberUids: arrayRemove(uid),
    members: arrayRemove(member)
  });
  window.showToast('Member kicked.', 'info');
};


  return {
    setPartyProfilePic: window.setPartyProfilePic,
    createParty: window.createParty,
    joinParty: window.joinParty,
    enterParty: window.enterParty,
    leaveParty: window.leaveParty,
    deleteParty: window.deleteParty,
    kickMember: window.kickMember,
    showPartyLoader: _showPartyLoader,
  };
}
