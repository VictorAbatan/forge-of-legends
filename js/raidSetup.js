export function createRaidSetup({ partyState, getUid, getCharData, bossList, canSoloBoss, isValidParty, getRankIdx, gameAction, raidAction, updateDoc, doc, db, showPartyLoader }) {
  const _partyState = partyState;
  const BOSS_LIST = bossList;
  const _gameAction = gameAction;
window.goSolo = function() {
  _partyState.id = null; _partyState.party = null;
  if (_partyState.unsub) _partyState.unsub();
  showPartyLoader('solo');
  setTimeout(() => { window._raidState = 'solo-boss'; window.showBossSelect(); window.showToast('Solo mode selected.', 'info'); }, 900);
};

// Show boss selection UI (with party info)
window.showBossSelect = function() {
  const ui = document.getElementById('boss-raid-ui');
  if (!ui) return;

  if (!window._raidState || window._raidState === 'init') {
    ui.innerHTML = `
      <div class="raid-setup-card">
        <div class="raid-setup-title">⚔️ Boss Raid</div>
        <p class="raid-setup-desc">Gather your party and face a mighty boss. Higher stakes, greater glory.</p>
        <div class="raid-setup-options">
          <button class="raid-option-btn raid-option-primary" onclick="window.createParty().then(()=>{window._raidState='party';window.showBossSelect();})">
            <span class="raid-option-icon">🛡️</span>
            <span class="raid-option-label">Create a Party</span>
            <span class="raid-option-sub">You become leader · 5,000 gold</span>
          </button>
          <button class="raid-option-btn" onclick="window.showJoinPartyModal()">
            <span class="raid-option-icon">🤝</span>
            <span class="raid-option-label">Join Party</span>
            <span class="raid-option-sub">Enter a party code</span>
          </button>
          <button class="raid-option-btn" onclick="window.enterParty()">
            <span class="raid-option-icon">🚪</span>
            <span class="raid-option-label">Enter My Party</span>
            <span class="raid-option-sub">Rejoin existing party</span>
          </button>
          <button class="raid-option-btn" onclick="window.goSolo()">
            <span class="raid-option-icon">💀</span>
            <span class="raid-option-label">Go Solo</span>
            <span class="raid-option-sub">Follower+ · 20,000 gold</span>
          </button>
        </div>
      </div>`;
    ui.style.display = 'block';
    return;
  }

  if (window._raidState === 'party' || window._raidState === 'join' || window._raidState === 'enter') {
    ui.innerHTML = `
      <div class="party-page">
        <div class="party-page-back">
          <button class="btn-secondary party-back-btn" onclick="window._raidState='init';window.showBossSelect()">← Back</button>
        </div>
        <div id="party-ui"></div>
        <div id="party-start-raid-slot"></div>
      </div>`;
    window.renderPartyUI();
    ui.style.display = 'block';
    return;
  }

  if (window._raidState === 'choose-boss' || window._raidState === 'solo-boss') {
    let html = `<div class="raid-setup-card">
      <button class="btn-secondary" style="align-self:flex-start;margin-bottom:16px;width:auto;padding:6px 16px" onclick="window._raidState='party';window.showBossSelect()">← Back</button>
      <div class="raid-setup-title">Choose a Boss</div>
      <div class="boss-select-grid">`;
    BOSS_LIST.forEach(boss => {
      const isLeader = _partyState.party?.leader === getUid();
      const bossImgHtml = boss.imageUrl
        ? `<img class="boss-img" src="${boss.imageUrl}" alt="${boss.name}" loading="lazy"/>`
        : `<div class="boss-select-emoji">${boss.icon || "👹"}</div>`;
      const abilityNames = boss.abilities.map(a => typeof a === 'object' ? (a.name || '—') : String(a));
      html += `<div class="boss-select-card">
        ${bossImgHtml}
        <div class="boss-select-body">
          <div class="boss-select-name">${boss.name}</div>
          <div class="boss-select-desc">${boss.desc}</div>
          <div class="boss-select-abilities"><b>Abilities:</b><ul>${abilityNames.map(a=>`<li>${a}</li>`).join('')}</ul></div>
        </div>
        <div class="boss-select-footer">
          <button class="btn-primary" style="width:100%" onclick="${isLeader ? `window.tryStartBossRaid('${boss.id}')` : ''}" ${!isLeader ? 'disabled' : ''}>⚔️ Fight</button>
        </div>
      </div>`;
    });
    html += `</div>
      <p style="margin-top:18px;font-size:0.85rem;color:var(--text-dim);text-align:center">Party required: 3+ players · Solo requires Follower+ rank and 20,000 gold</p>
    </div>`;
    ui.innerHTML = html;
    ui.style.display = 'block';
    return;
  }
};

// Try to start boss raid (enforce requirements)
window.tryStartBossRaid = function(bossId) {
  console.log('[FIGHT BUTTON] tryStartBossRaid called');
  const boss = BOSS_LIST.find(b => b.id === bossId);
  console.debug('[FIGHT BUTTON DEBUG] Clicked Fight:', { bossId, boss, party:_partyState.party, partyId:_partyState.id });
  if (!boss) return window.showToast('Boss not found', 'error');
  const char = getCharData();
  let party = (_partyState.party && Array.isArray(_partyState.party.members)) ? _partyState.party.members : [char];
  // Only leader can start the raid
  if (_partyState.party && _partyState.party.leader !== getUid()) {
    return window.showToast('Only the party leader can start the raid.', 'error');
  }
  if (isValidParty(party)) {
    showPartyLoader('raid');
    raidAction('start', { partyId:_partyState.id, bossId:boss.id }).catch(e => {
      console.error('[FIGHT BUTTON DEBUG] Server raid start failed:', e);
      window.showToast(e?.message || 'Could not start raid.', 'error');
      window.showBossSelect();
    });
    return;
  }
  if (canSoloBoss(char)) {
    showPartyLoader('raid');
    // Fee is checked against the SERVER balance and charged with increment().
    _gameAction('fee', { kind: 'soloRaid' }).then((r0) => ({ local: { gold: r0.gold } })).then((r) => {
      char.gold = r.local.gold;
      if (getCharData()) getCharData().gold = r.local.gold;
      window.showToast('20,000 gold paid for solo raid.', 'info');
      setTimeout(() => window.startBossRaid([char], boss), 800);
    }).catch((e) => { window.showToast(e?.userAbort ? e.message : 'Failed to deduct gold. Try again.', 'error'); window.showBossSelect(); });
    return;
  }
  if (getRankIdx(char.rank) < 1) { window.showToast('Solo boss raids require Follower rank or higher.', 'error'); return; }
  if ((char.gold || 0) < 20000) { window.showToast('Not enough gold for solo boss raid (20,000 required).', 'error'); return; }
  window.showToast('You need a party of 3+ or meet solo requirements.', 'error');
};

  return { goSolo: window.goSolo, showBossSelect: window.showBossSelect, tryStartBossRaid: window.tryStartBossRaid };
}
