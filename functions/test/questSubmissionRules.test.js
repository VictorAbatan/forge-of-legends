"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { oneTimeQuestClaimBlock } = require("../questSubmissionRules");

test("open quests can be claimed repeatedly", () => {
  assert.equal(oneTimeQuestClaimBlock({ completionType: "open", completedBy: [{ uid: "other" }] }, "player", []), null);
});

test("one-time quest reservation by another player blocks a claim", () => {
  assert.match(oneTimeQuestClaimBlock({ completionType: "one_time", completedBy: [{ uid: "other" }] }, "player", []), /another player/);
});

test("already-paid one-time quest submissions block a second payout", () => {
  const quest = { completionType: "one_time", completedBy: [{ uid: "player" }] };
  const submissions = [{ id: "old", status: "approved", rewarded: true }, { id: "new", status: "approved", rewarded: false }];
  assert.match(oneTimeQuestClaimBlock(quest, "player", submissions), /already claimed/);
});

test("first approved one-time reward remains claimable", () => {
  const quest = { completionType: "one_time", completedBy: [{ uid: "player" }] };
  assert.equal(oneTimeQuestClaimBlock(quest, "player", [{ id: "first", status: "approved", rewarded: false }]), null);
});
