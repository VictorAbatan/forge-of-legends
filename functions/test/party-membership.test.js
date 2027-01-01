"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createPartyMembershipHandlers } = require("../partyMembership");

class HttpsError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

function fixture(seed = {}) {
  const docs = new Map(Object.entries(seed));
  const ref = (collection, id) => ({ collection, id, key: `${collection}/${id}` });
  function query(collection, filters = [], max = Infinity) {
    return {
      collection, filters, max,
      where(field, op, value) { return query(collection, [...filters, [field, op, value]], max); },
      limit(count) { return query(collection, filters, count); },
    };
  }
  const db = {
    collection(name) {
      return {
        doc(id) { return ref(name, id); },
        where(field, op, value) { return query(name, [[field, op, value]]); },
      };
    },
    async runTransaction(callback) {
      const writes = [];
      const tx = {
        async get(target) {
          if (target.filters) {
            const matches = [...docs.entries()].filter(([key, data]) => key.startsWith(`${target.collection}/`)
              && target.filters.every(([field, op, value]) => op === "==" ? data[field] === value
                : op === "array-contains" ? Array.isArray(data[field]) && data[field].includes(value) : false))
              .slice(0, target.max)
              .map(([key, data]) => {
                const id = key.slice(target.collection.length + 1);
                const documentRef = ref(target.collection, id);
                return { id, ref: documentRef, exists: true, data: () => structuredClone(data) };
              });
            return { docs: matches, size: matches.length };
          }
          const data = docs.get(target.key);
          return { id: target.id, ref: target, exists: !!data, data: () => structuredClone(data) };
        },
        update(target, values) { writes.push(() => docs.set(target.key, { ...docs.get(target.key), ...structuredClone(values) })); },
        delete(target) { writes.push(() => docs.delete(target.key)); },
      };
      const result = await callback(tx);
      writes.forEach((write) => write());
      return result;
    },
  };
  return { db, docs, handlers: createPartyMembershipHandlers({ db, HttpsError }) };
}

const char = { name: "Member", avatarUrl: "avatar", rank: "Wanderer", level: 4 };
const party = {
  code: "ABC123", leader: "leader", memberUids: ["leader"],
  members: [{ uid: "leader", name: "Leader" }], raid: null,
};

test("party join uses saved character data and rejects duplicate party membership", async () => {
  const f = fixture({ "characters/member": char, "parties/p1": party });
  const joined = await f.handlers.join("member", { code: "abc123" });
  assert.deepEqual(joined, { partyId: "p1", joined: true });
  const saved = f.docs.get("parties/p1");
  assert.deepEqual(saved.memberUids, ["leader", "member"]);
  assert.deepEqual(saved.members[1], { uid: "member", name: "Member", avatar: "avatar", rank: "Wanderer", level: 4 });
  assert.deepEqual(await f.handlers.join("member", { code: "ABC123" }), { partyId: "p1", alreadyJoined: true });
});

test("only the leader can kick, and leader leave transfers leadership atomically", async () => {
  const f = fixture({
    "characters/member": char,
    "parties/p1": { ...party, memberUids: ["leader", "member"], members: [...party.members, { uid: "member", name: "Member" }] },
  });
  await assert.rejects(f.handlers.kick("member", { partyId: "p1", targetUid: "leader" }), /Only the party leader/);
  const result = await f.handlers.leave("leader", { partyId: "p1", newLeaderUid: "member" });
  assert.deepEqual(result, { left: true, newLeaderUid: "member" });
  assert.equal(f.docs.get("parties/p1").leader, "member");
  assert.deepEqual(f.docs.get("parties/p1").memberUids, ["member"]);
});

test("a leader leaving an empty party deletes the party document", async () => {
  const f = fixture({ "parties/p1": party });
  assert.deepEqual(await f.handlers.leave("leader", { partyId: "p1" }), { left: true, deleted: true });
  assert.equal(f.docs.has("parties/p1"), false);
});

test("party membership cannot change while a raid is active", async () => {
  const f = fixture({ "parties/p1": { ...party, raid: { active: true } } });
  await assert.rejects(f.handlers.leave("leader", { partyId: "p1" }), /active raid/);
});
