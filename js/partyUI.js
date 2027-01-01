export function createPartyUi({ state, getUid, getCharData, displayLevel, db, doc, updateDoc, collection, query, where, limit, getDocs, gameAction, subscribeParty, storage }) {
  const _partyState = state;
  const _displayLevel = displayLevel;
window.renderPartyUI = function() {
  const ui = document.getElementById('party-ui');
  if (!ui) return;
  if (!_partyState.id && !_partyState.party) { ui.innerHTML = ''; return; }
  if (_partyState.id && !_partyState.party) {
    ui.innerHTML = `<div class="party-loading-inline"><div class="party-loading-spinner"></div><div class="party-loading-msg" style="font-size:0.9rem">Loading party...</div></div>`;
    return;
  }

  const isLeader = _partyState.party.leader === getUid();
  const partyName = (_partyState.party.name || 'Unnamed Party').replace(/&/g,'&amp;').replace(/</g,'&lt;');

  // ── Header ─────────────────────────────────────────
  let html = `<div class="party-header">`;

  // Banner / profile pic
  html += `<div class="party-banner">`;
  if (_partyState.party.profilePic) {
    html += `<img src="${_partyState.party.profilePic}" class="party-banner-img" alt="Party banner">`;
  } else {
    html += `<div class="party-banner-placeholder">⚔️</div>`;
  }
  html += `</div>`;

  // Party name + code
  html += `<div class="party-identity">
    <div class="party-name">${partyName}</div>
    <div class="party-code-row">
      <span class="party-code-label">Party Code</span>
      <span class="party-code">${_partyState.party.code}</span>
      <button class="party-copy-btn" onclick="navigator.clipboard.writeText('${_partyState.party.code}');window.showToast('Code copied!','success')">Copy</button>
    </div>
  </div>`;
  html += `</div>`; // end party-header

  // ── Leader controls ────────────────────────────────
  if (isLeader) {
    html += `<div class="party-leader-controls">
      <div class="party-control-row">
        <input id="party-name-input" type="text" maxlength="32" placeholder="Party name..." 
          value="${_partyState.party.name ? _partyState.party.name.replace(/&/g,'&amp;').replace(/</g,'&lt;') : ''}"
          class="field-input party-name-input">
        <button class="btn-secondary party-ctrl-btn" id="btn-set-party-name">Set Name</button>
      </div>
      <div class="party-control-row">
        <input type="file" id="party-pic-file" accept="image/*" style="display:none">
        <label for="party-pic-file" class="btn-secondary party-ctrl-btn" style="cursor:pointer">Upload Picture</label>
        <span id="party-pic-filename" style="font-size:0.75rem;color:var(--text-dim);font-style:italic;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:120px"></span>
        <button class="btn-secondary party-ctrl-btn" id="btn-set-party-pic">Set Picture</button>
        <img id="party-pic-preview" src="" style="display:none;width:40px;height:40px;border-radius:50%;object-fit:cover;border:2px solid var(--gold);flex-shrink:0">
      </div>
    </div>`;
  }

  // ── Members grid ───────────────────────────────────
  html += `<div class="party-section-label">Party Members (${_partyState.party.members.length})</div>`;
  html += `<div class="party-members-grid">`;
  _partyState.party.members.forEach(m => {
    const isThisLeader = m.uid === _partyState.party.leader;
    html += `<div class="party-member-card ${isThisLeader ? 'party-member-leader' : ''}">
      <img src="${m.avatar||''}" class="party-member-avatar" onerror="this.src=''">
      <div class="party-member-info">
        <div class="party-member-name">${m.name}${isThisLeader ? ' <span class="party-leader-badge">Leader</span>' : ''}</div>
        <div class="party-member-rank">${m.rank||'Wanderer'} · Lv.${_displayLevel(m.level||1)}</div>
      </div>
      ${isLeader && m.uid !== getUid() ? `<button class="party-kick-btn" onclick="window.kickMember('${m.uid}')">Kick</button>` : ''}
    </div>`;
  });
  html += `</div>`;

  // ── Danger zone ────────────────────────────────────
  html += `<div class="party-actions">`;
  if (isLeader) {
    html += `<button class="btn-secondary party-danger-btn" onclick="window.deleteParty()">🗑️ Delete Party</button>`;
  }
  html += `<button class="btn-secondary party-leave-btn" onclick="window.leaveParty()">🚪 Leave Party</button>`;
  html += `</div>`;

  ui.innerHTML = html;
  // Party name and picture upload logic
  if (_partyState.party.leader === getCharData().uid) {
    // Party name logic
    const nameInput = document.getElementById('party-name-input');
    const setNameBtn = document.getElementById('btn-set-party-name');
    if (nameInput && setNameBtn) {
      setNameBtn.onclick = async function() {
        const newName = nameInput.value.trim();
        if (!newName) return window.showToast('Party name cannot be empty.', 'error');
        if (newName.length > 32) return window.showToast('Party name too long.', 'error');
        try {
          await updateDoc(doc(db, 'parties', _partyState.id), { name: newName });
          window.showToast('Party name updated!', 'success');
        } catch (e) {
          window.showToast('Failed to update party name.', 'error');
        }
      };
    }
    // Party picture upload logic
    const fileInput = document.getElementById('party-pic-file');
    const setBtn = document.getElementById('btn-set-party-pic');
    const fileNameSpan = document.getElementById('party-pic-filename');
    const previewImg = document.getElementById('party-pic-preview');
    let selectedFile = null;
    // Restore any previously selected file across re-renders
    if (_partyState.picFile && previewImg && fileNameSpan) {
      const reader = new FileReader();
      reader.onload = ev => { previewImg.src = ev.target.result; previewImg.style.display = 'inline-block'; };
      reader.readAsDataURL(_partyState.picFile);
      fileNameSpan.textContent = _partyState.picFile.name;
    }
    if (fileInput && setBtn) {
      fileInput.addEventListener('change', function() {
        if (fileInput.files && fileInput.files[0]) {
          _partyState.picFile = fileInput.files[0];
          selectedFile = _partyState.picFile;
          if (fileNameSpan) fileNameSpan.textContent = _partyState.picFile.name;
          const reader = new FileReader();
          reader.onload = ev => {
            if (previewImg) { previewImg.src = ev.target.result; previewImg.style.display = 'inline-block'; }
          };
          reader.readAsDataURL(_partyState.picFile);
        } else {
          _partyState.picFile = null;
          selectedFile = null;
          if (fileNameSpan) fileNameSpan.textContent = '';
          if (previewImg) { previewImg.src = ''; previewImg.style.display = 'none'; }
        }
      });
      setBtn.onclick = async function() {
        if (!_partyState.picFile) return window.showToast('Please select an image file.', 'error');
        const orig = setBtn.textContent;
        setBtn.disabled = true; setBtn.textContent = 'Uploading...';
        try {
          const { ref: storageRef, uploadBytes, getDownloadURL } = await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-storage.js");
          const filePath = `party-pics/${_partyState.id}_${Date.now()}_${_partyState.picFile.name}`;
          const fileRef = storageRef(storage, filePath);
          window.showToast('Uploading image...', 'info');
          await uploadBytes(fileRef, _partyState.picFile);
          const url = await getDownloadURL(fileRef);
          await window.setPartyProfilePic(url);
          _partyState.picFile = null;
          selectedFile = null;
          window.showToast('Party picture updated!', 'success');
          window.renderPartyUI();
        } catch (e) {
          console.error('[PartyPicUpload] Upload failed:', e);
          window.showToast('Upload failed.', 'error');
        } finally {
          setBtn.disabled = false; setBtn.textContent = orig;
        }
      };
    }
  }

  // Re-render Start Raid button on every Firestore snapshot
  const _raidSlot = document.getElementById('party-start-raid-slot');
  if (_raidSlot) {
    const _iAmLeader = _partyState.party && (_partyState.party.leader === getUid() || _partyState.party.leader === getCharData()?.uid);
    _raidSlot.innerHTML = _iAmLeader
      ? `<div class="party-start-raid-wrap" style="display:flex;flex-direction:column;gap:10px;align-items:stretch">
           <button class="btn-secondary" style="font-size:0.85rem;width:100%" onclick="window._openPartyArrangeModal()">🔀 Arrange Member Order</button>
           <button class="btn-primary party-start-raid-btn" onclick="window._raidState='choose-boss';window.showBossSelect()">⚔️ Choose Boss & Start Raid</button>
         </div>`
      : '';
  }
};

// ── Party Member Arrangement Modal ───────────────────────────────────────────
// Leader drags/reorders members before starting — sets the turn order in the raid.
window._openPartyArrangeModal = function() {
  if (!_partyState.party || !_partyState.party.members) return;
  document.getElementById('party-arrange-modal')?.remove();

  // Start from saved memberOrder if exists, else use current member array
  const savedOrder = _partyState.party.memberOrder || _partyState.party.members.map(m => m.uid);
  // Build sorted member array based on saved order
  let ordered = savedOrder.map(uid => _partyState.party.members.find(m => m.uid === uid)).filter(Boolean);
  // Append any members not yet in savedOrder (e.g. just joined)
  _partyState.party.members.forEach(m => { if (!ordered.find(o => o.uid === m.uid)) ordered.push(m); });

  const overlay = document.createElement('div');
  overlay.id = 'party-arrange-modal';
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.78);z-index:10000;display:flex;align-items:center;justify-content:center;';

  function buildList() {
    return ordered.map((m, i) => {
      const isLeader = m.uid === _partyState.party.leader;
      const av = m.avatar?.startsWith('http')
        ? `<img src="${m.avatar}" style="width:32px;height:32px;border-radius:50%;object-fit:cover;border:1.5px solid var(--border);flex-shrink:0;">`
        : `<span style="font-size:1.3rem">${m.avatar || '⚔️'}</span>`;
      return `<div class="_arrange-row" data-uid="${m.uid}"
        style="display:flex;align-items:center;gap:12px;padding:10px 14px;background:rgba(255,255,255,0.04);
        border:1.5px solid var(--border);border-radius:10px;cursor:grab;user-select:none;
        ${isLeader ? 'border-color:var(--gold);' : ''}">
        <span style="font-size:1.1rem;color:var(--ash);min-width:20px;text-align:center">${i + 1}</span>
        ${av}
        <div style="flex:1">
          <div style="font-size:0.9rem;font-weight:600;color:var(--text)">${m.name}${isLeader ? ' <span style="font-size:0.65rem;color:var(--gold);font-weight:700;letter-spacing:0.08em">LEADER</span>' : ''}</div>
          <div style="font-size:0.72rem;color:var(--ash)">${m.rank || 'Wanderer'} · Lv.${_displayLevel(m.level || 1)}</div>
        </div>
        <div style="display:flex;flex-direction:column;gap:3px">
          <button onclick="window._arrangeMoveUp(${i})" style="background:rgba(255,255,255,0.06);border:1px solid var(--border);border-radius:5px;padding:2px 8px;cursor:pointer;color:var(--text-dim);font-size:0.8rem" ${i === 0 ? 'disabled' : ''}>▲</button>
          <button onclick="window._arrangeMoveDown(${i})" style="background:rgba(255,255,255,0.06);border:1px solid var(--border);border-radius:5px;padding:2px 8px;cursor:pointer;color:var(--text-dim);font-size:0.8rem" ${i === ordered.length - 1 ? 'disabled' : ''}>▼</button>
        </div>
      </div>`;
    }).join('');
  }

  overlay.innerHTML = `
    <div style="background:var(--ink2);border:1.5px solid var(--border);border-radius:18px;padding:28px 24px;max-width:400px;width:92%;box-shadow:0 8px 40px #0008;">
      <div style="font-family:var(--font-display);font-size:0.78rem;letter-spacing:0.12em;color:var(--gold);margin-bottom:4px;">ARRANGE PARTY ORDER</div>
      <div style="font-size:0.82rem;color:var(--text-dim);margin-bottom:16px;line-height:1.5;">Position 1 acts first in the raid. Use ▲ ▼ to reorder.</div>
      <div id="_arrange-list" style="display:flex;flex-direction:column;gap:8px;margin-bottom:20px;">${buildList()}</div>
      <div style="display:flex;gap:10px;">
        <button id="_arrange-confirm" class="btn-primary" style="flex:1">✅ Confirm Order</button>
        <button class="btn-secondary" style="flex:1" onclick="document.getElementById('party-arrange-modal').remove()">Cancel</button>
      </div>
    </div>`;

  document.body.appendChild(overlay);
  overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });

  window._arrangeMoveUp = function(idx) {
    if (idx <= 0) return;
    [ordered[idx - 1], ordered[idx]] = [ordered[idx], ordered[idx - 1]];
    document.getElementById('_arrange-list').innerHTML = buildList();
  };
  window._arrangeMoveDown = function(idx) {
    if (idx >= ordered.length - 1) return;
    [ordered[idx], ordered[idx + 1]] = [ordered[idx + 1], ordered[idx]];
    document.getElementById('_arrange-list').innerHTML = buildList();
  };

  document.getElementById('_arrange-confirm').onclick = async function() {
    this.disabled = true; this.textContent = 'Saving...';
    try {
      const newOrder = ordered.map(m => m.uid);
      await updateDoc(doc(db, 'parties', _partyState.id), { memberOrder: newOrder });
      window.showToast('Party order saved!', 'success');
      overlay.remove();
    } catch(e) {
      this.disabled = false; this.textContent = '✅ Confirm Order';
      window.showToast('Failed to save order. Try again.', 'error');
    }
  };
};

window.showJoinPartyModal = function() {
  // Remove any existing modal
  document.getElementById('party-join-modal')?.remove();
  const modal = document.createElement('div');
  modal.id = 'party-join-modal';
  modal.style = 'position:fixed;z-index:10000;top:0;left:0;width:100vw;height:100vh;background:rgba(0,0,0,0.55);display:flex;align-items:center;justify-content:center;';
  modal.innerHTML = `
    <div style="background:var(--ink2);border-radius:14px;box-shadow:0 4px 32px #0008;max-width:370px;width:95vw;padding:32px 24px 24px 24px;display:flex;flex-direction:column;align-items:center;">
      <h3 style="margin-bottom:18px;color:var(--gold)">Join a Party</h3>
      <input id="party-code-input" type="text" maxlength="8" placeholder="Enter party code" style="padding:10px 16px;font-size:1.1em;border-radius:8px;border:2px solid var(--gold);background:var(--ink1);color:var(--gold);font-weight:600;width:180px;text-align:center;letter-spacing:2px;outline:none;box-shadow:0 1px 4px #0002;margin-bottom:16px;" autofocus>
      <div id="party-join-error" style="color:#e05555;font-size:0.95em;margin-bottom:10px;min-height:22px"></div>
      <div style="display:flex;gap:18px;justify-content:center;width:100%">
        <button class="btn-primary" id="btn-party-code-next" style="padding:8px 22px;font-size:1.05em;">Next</button>
        <button class="btn-secondary" id="btn-party-code-cancel" style="padding:8px 22px;font-size:1.05em;">Cancel</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
  document.getElementById('party-code-input').focus();
  document.getElementById('btn-party-code-cancel').onclick = () => modal.remove();
  document.getElementById('btn-party-code-next').onclick = async () => {
    const code = document.getElementById('party-code-input').value.trim().toUpperCase();
    const errorDiv = document.getElementById('party-join-error');
    if (!code) { errorDiv.textContent = 'Enter a party code.'; return; }
    // Fetch party by code
    errorDiv.textContent = 'Searching...';
    const snap = await getDocs(query(collection(db, 'parties'), where('code', '==', code), limit(2)));
    if (snap.empty) { errorDiv.textContent = 'Party not found.'; return; }
    if (snap.size > 1) { errorDiv.textContent = 'This party code is duplicated. Ask the leader to create a new party.'; return; }
    const partyDoc = snap.docs[0];
    const found = { ...partyDoc.data(), id: partyDoc.id };
    if (found.raid?.active) { errorDiv.textContent = 'This party is in an active raid. Try again after it ends.'; return; }
    // Show preview
    let leaderName = 'Unknown';
    if (found.members && found.leader) {
      const leader = found.members.find(m => m.uid === found.leader);
      if (leader) leaderName = leader.name;
    }
    modal.querySelector('div').innerHTML = `
      <h3 style="margin-bottom:18px;color:var(--gold)">Join Party?</h3>
      <div style="display:flex;flex-direction:column;align-items:center;gap:10px;margin-bottom:18px;">
        ${found.profilePic ? `<img src="${found.profilePic}" style="width:64px;height:64px;border-radius:50%;object-fit:cover;border:2px solid var(--gold);margin-bottom:8px;">` : ''}
        <div style="font-size:1.15em;font-weight:700;color:var(--gold)">${found.name ? found.name.replace(/</g,'&lt;').replace(/>/g,'&gt;') : '(No Name)'}</div>
        <div style="font-size:1em;color:var(--ash);margin-bottom:2px;">Leader: <span style="color:var(--gold)">${leaderName}</span></div>
        <div style="font-size:0.98em;color:var(--ash);margin-bottom:2px;">Code: <span style="font-family:monospace;letter-spacing:2px;">${found.code}</span></div>
      </div>
      <div id="party-join-error" style="color:#e05555;font-size:0.95em;margin-bottom:10px;min-height:22px"></div>
      <div style="display:flex;gap:18px;justify-content:center;width:100%">
        <button class="btn-primary" id="btn-party-code-join" style="padding:8px 22px;font-size:1.05em;">Join</button>
        <button class="btn-secondary" id="btn-party-code-cancel" style="padding:8px 22px;font-size:1.05em;">Cancel</button>
      </div>
    `;
    document.getElementById('btn-party-code-cancel').onclick = () => modal.remove();
    document.getElementById('btn-party-code-join').onclick = async () => {
      // Actually join
      try {
        console.debug('[JOIN DEBUG] Attempting to join party:', found);
        console.debug('[JOIN DEBUG] Current user:', getCharData());
        if (_partyState.id) {
          document.getElementById('party-join-error').textContent = 'Already in a party.';
          console.warn('[JOIN DEBUG] Already in a party:', _partyState.id);
          return;
        }
        const joined = await gameAction('partyJoin', { code: found.code });
        _partyState.id = joined.partyId;
        subscribeParty(_partyState.id);
        modal.remove();
        window.showToast('Joined party!', 'success');
        window._raidState = 'party';
        // Do NOT call showBossSelect here; let subscribeParty's Firestore snapshot update trigger UI rendering with up-to-date _partyState.party
      } catch(e) {
        document.getElementById('party-join-error').textContent = 'Failed to join party.';
        console.error('[JOIN DEBUG] Failed to join party:', e);
        if (e && e.message) {
          document.getElementById('party-join-error').textContent += ' ' + e.message;
        }
      }
    };
  };
  document.getElementById('party-code-input').onkeydown = (e) => { if (e.key === 'Enter') document.getElementById('btn-party-code-next').click(); };
};


  return { renderPartyUI: window.renderPartyUI, openPartyArrangeModal: window._openPartyArrangeModal, showJoinPartyModal: window.showJoinPartyModal };
}
