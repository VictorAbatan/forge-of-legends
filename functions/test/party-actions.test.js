"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

test("party creation uses the server action and stores its returned party state", async () => {
  const { createPartyActions } = await import("../../js/partyActions.js");
  const originalWindow = global.window;
  const originalDocument = global.document;
  const state = { party:null, id:null, unsub:null, picFile:null };
  const calls = [];
  global.window = { showToast:(...args) => calls.push(["toast", ...args]), showBossSelect:() => calls.push(["showBossSelect"]), _raidState:"init" };
  global.document = { getElementById:() => null };
  try {
    const actions = createPartyActions({
      state, db:{}, doc:() => ({}), updateDoc:async () => {}, deleteDoc:async () => {},
      collection:() => ({}), getDocs:async () => ({ forEach() {} }),
      arrayUnion:value => value, arrayRemove:value => value,
      getUid:() => "u1", getCharData:() => ({ uid:"u1", name:"Player" }),
      gameAction:async action => {
        assert.equal(action, "partyCreate");
        return { party:{ id:"party-1", code:"ABC123", members:[] }, gold:95000 };
      },
      subscribeParty:id => calls.push(["subscribe", id]), inkConfirm:async () => true,
    });
    await actions.createParty();
    assert.equal(state.id, "party-1");
    assert.equal(state.party.code, "ABC123");
    assert.equal(global.window._raidState, "party");
    assert.ok(calls.some(call => call[0] === "subscribe" && call[1] === "party-1"));
  } finally {
    global.window = originalWindow;
    global.document = originalDocument;
  }
});

test("party UI resolves the current player and renders leader controls", async () => {
  const { createPartyUi } = await import("../../js/partyUI.js");
  const originalWindow = global.window;
  const originalDocument = global.document;
  const ui = { innerHTML:"" };
  global.window = { kickMember:async () => {}, showToast:() => {} };
  global.document = { getElementById:id => id === "party-ui" ? ui : null };
  try {
    const actions = createPartyUi({
      state:{ id:"party-1", picFile:null, party:{ id:"party-1", leader:"u1", name:"Test Party", code:"ABC123", members:[{ uid:"u1", name:"Player", rank:"Wanderer", level:2 }] } },
      getUid:() => "u1", getCharData:() => ({ uid:"u1" }), displayLevel:level => level,
      db:{}, doc:() => ({}), updateDoc:async () => {}, collection:() => ({}), getDocs:async () => ({}),
      arrayUnion:value => value, subscribeParty:() => {}, storage:{},
    });
    actions.renderPartyUI();
    assert.match(ui.innerHTML, /party-leader-controls/);
    assert.match(ui.innerHTML, /Test Party/);
  } finally {
    global.window = originalWindow;
    global.document = originalDocument;
  }
});
