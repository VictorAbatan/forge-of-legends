export function createRaidView({ getRaidState, getUid, getParty, clearBattleStatus, showRaidResult }) {
function _showBossRaidArena() {
  const s = getRaidState();
  if (!s) return;

  // Switch to arena view
  document.getElementById('boss-raid-ui').style.display  = 'none';
  document.getElementById('raid-result').style.display   = 'none'; // clear any previous raid result
  document.getElementById('raid-turn-actions').style.display = 'none';
  document.getElementById('raid-waiting-msg').style.display  = 'none';
  const logEl = document.getElementById('raid-log');
  if (logEl) logEl.innerHTML = ''; clearBattleStatus();
  const arenaEl = document.getElementById('boss-raid-arena');
  arenaEl.style.display = 'block';

  // Boss display
  document.getElementById('raid-boss-arena-name').textContent = s.boss.name;
  const abilityNames = (s.boss.abilities || []).map(a => typeof a === 'object' && a !== null ? (a.name || '—') : String(a));
  document.getElementById('raid-boss-abilities-hint').textContent = `Abilities: ${abilityNames.join(' · ')}`;

  // Boss avatar — use deity-uploaded image if available, else icon/emoji
  const bossAvatarEl = document.getElementById('raid-boss-emoji-avatar');
  if (bossAvatarEl) {
    if (s.boss.imageUrl) {
      bossAvatarEl.innerHTML = `<img src="${s.boss.imageUrl}" alt="${s.boss.name}" style="width:72px;height:72px;border-radius:12px;object-fit:cover;border:2px solid var(--gold);box-shadow:0 0 12px rgba(212,175,55,0.35)"/>`;
    } else {
      bossAvatarEl.innerHTML = `<span style="font-size:3.2rem">${s.boss.icon || '👹'}</span>`;
    }
  }

  _refreshRaidUI();
}

function _refreshRaidUI() {
  const s = getRaidState();
  if (!s) return;

  // Boss HP bar
  const bossHpPct = Math.max(0, (s.boss.hp / s.boss.maxHp) * 100);
  document.getElementById('raid-boss-hp-text').textContent = `${s.boss.hp} / ${s.boss.maxHp}`;
  document.getElementById('raid-boss-hp-fill').style.width = bossHpPct + '%';

  // Party rows
  const rowsEl = document.getElementById('raid-party-rows');
  if (rowsEl) {
    rowsEl.innerHTML = s.party.map((p, i) => {
      const hpPct = Math.max(0, (p.hp / p.maxHp) * 100);
      const isDead = p.status === 'defeated';
      const isTurn = i === s.currentTurnIdx && s.status === 'active';
      const av = p.avatarUrl?.startsWith('http')
        ? `<img src="${p.avatarUrl}" style="width:28px;height:28px;border-radius:50%;object-fit:cover"/>`
        : `<span style="font-size:1rem">${p.avatarUrl||'⚔️'}</span>`;
      const manaPct = Math.max(0, ((p.mana ?? p.maxMana ?? 50) / (p.maxMana || p.manaMax || 50)) * 100);
      const manaVal  = p.mana ?? p.maxMana ?? 50;
      return `<div class="raid-combat-member${isDead?' raid-member-dead':''}${isTurn?' raid-member-turn':''}">
        <div class="raid-combat-avatar">${av}</div>
        <div style="flex:1">
          <div style="font-size:0.78rem;color:var(--text)">${p.name}${i===0?' 👑':''}${isDead?' 💀':''}</div>
          <div class="battle-bar" style="height:5px;margin-top:3px"><div class="battle-bar-fill hp-fill" style="width:${hpPct}%"></div></div>
          <div class="battle-bar" style="height:4px;margin-top:2px;background:rgba(91,159,224,0.12)"><div class="battle-bar-fill" style="width:${manaPct}%;background:#5b9fe0;transition:width 0.4s"></div></div>
        </div>
        <div style="display:flex;flex-direction:column;align-items:flex-end;gap:2px">
          <span style="font-family:var(--font-mono);font-size:0.58rem;color:${isDead?'var(--ash)':'#5dbe85'}">${isDead?'OUT':`${p.hp}/${p.maxHp}`}</span>
          ${!isDead?`<span style="font-family:var(--font-mono);font-size:0.52rem;color:#5b9fe0">${manaVal}MP</span>`:''}
        </div>
      </div>`;
    }).join('');
  }

  // Log
  const logEl = document.getElementById('raid-log');
  if (logEl) {
    logEl.innerHTML = s.log.slice(-20).map(l => `<div class="battle-log-entry">${l}</div>`).join('');
    logEl.scrollTop = logEl.scrollHeight;
  }

  // My turn?
  const myIdx = s.myIdx ?? s.party.findIndex(p => p.uid === getUid());
  const isMyTurn = s.currentTurnIdx === myIdx && s.status === 'active';
  const iAmAlive = s.party[myIdx]?.status !== 'defeated';

  document.getElementById('raid-turn-actions').style.display = (isMyTurn && iAmAlive) ? 'flex' : 'none';
  document.getElementById('raid-waiting-msg').style.display  = (!isMyTurn && iAmAlive && s.status === 'active') ? 'block' : 'none';

  // Force-end button — leader only, always visible during active raid
  let forceEndBtn = document.getElementById('raid-force-end-btn');
  if (!forceEndBtn) {
    forceEndBtn = document.createElement('button');
    forceEndBtn.id = 'raid-force-end-btn';
    forceEndBtn.className = 'btn-secondary';
    forceEndBtn.style.cssText = 'margin-top:12px;font-size:0.78rem;opacity:0.7;width:auto;padding:6px 14px;color:var(--ash-light)';
    forceEndBtn.textContent = '⛔ Force End Raid';
    forceEndBtn.onclick = async function() {
      const message = 'Force-end this raid for all party members?';
      const confirmed = window.FOLScroll?.confirm
        ? await window.FOLScroll.confirm({ title: 'END RAID', message })
        : confirm(message);
      if (confirmed) window.forceEndRaid();
    };
    const waitingEl = document.getElementById('raid-waiting-msg');
    if (waitingEl && waitingEl.parentNode) waitingEl.parentNode.insertBefore(forceEndBtn, waitingEl.nextSibling);
  }
  if (getParty() && getParty().leader === getUid()) {
    forceEndBtn.style.display = 'inline-block';
  } else {
    forceEndBtn.style.display = 'none';
  }

  // Result
  if (s.status !== 'active') {
    showRaidResult();
  }
}


  return { showBossRaidArena:_showBossRaidArena, refreshRaidUI:_refreshRaidUI };
}
