"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

test("chat mention listener updates the nav badge from Firestore", async () => {
  const { createChatMentionSystem } = await import("../../js/chatMentions.js");
  const badge = { textContent:"", style:{ display:"none" } };
  const originalDocument = global.document;
  global.document = { getElementById: id => id === "nav-mention-badge" ? badge : null };
  let nextSnapshot;
  let unsubscribed = 0;
  try {
    const mentions = createChatMentionSystem({
      db:{}, doc:(_db, collectionName, uid) => ({ collectionName, uid }),
      setDoc:async () => {}, serverTimestamp:() => 1,
      onSnapshot:(_ref, callback) => { nextSnapshot = callback; return () => unsubscribed++; },
      getUid:() => "player-1", getCharData:() => ({ name:"Player" }),
    });
    mentions.listen();
    nextSnapshot({ exists:() => true, data:() => ({ count:4 }) });
    assert.equal(badge.textContent, 4);
    assert.equal(badge.style.display, "");
    mentions.listen();
    assert.equal(unsubscribed, 1);
    nextSnapshot({ exists:() => false, data:() => null });
    assert.equal(badge.style.display, "none");
  } finally {
    global.document = originalDocument;
  }
});
