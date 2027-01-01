"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

test("faction mission notifications use bounded cursor batches", async () => {
  const { notifyFactionMembers } = await import("../../js/factionMissionNotifications.js");
  const pages = [
    Array.from({ length: 300 }, (_, i) => ({ id: `member-${i}` })),
    Array.from({ length: 17 }, (_, i) => ({ id: `member-${i + 300}` })),
  ];
  const queries = [];
  const commits = [];
  let pageIndex = 0;
  const api = {
    db: {}, collection: (_, name) => name, doc: collection => ({ collection, id: Math.random() }),
    where: (...args) => ({ kind: "where", args }), startAfter: doc => ({ kind: "startAfter", doc }),
    limit: count => ({ kind: "limit", count }), query: (...args) => args,
    getDocs: async query => {
      queries.push(query);
      const docs = pages[pageIndex++] || [];
      return { docs, empty: docs.length === 0 };
    },
    writeBatch: () => {
      const writes = [];
      return { set: (ref, data) => writes.push({ ref, data }), commit: async () => commits.push(writes) };
    },
    serverTimestamp: () => "server-time",
  };

  const total = await notifyFactionMembers(api, "Dawn", { from: "Leader", message: "Quest", read: false });
  assert.equal(total, 317);
  assert.deepEqual(commits.map(batch => batch.length), [300, 17]);
  assert.ok(queries.every(query => query.some(part => part?.kind === "limit" && part.count === 300)));
  assert.equal(queries[1].some(part => part?.kind === "startAfter" && part.doc === pages[0][299]), true);
  assert.equal(commits.flat().every(write => write.data.uid && write.data.timestamp === "server-time"), true);
});
