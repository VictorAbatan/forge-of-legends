"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { guildPromotionDenial } = require("../guildRules");

const guild = { id: "g1", leaderId: "leader", members: [
  { uid: "leader", rank: "Leader" }, { uid: "officer", rank: "Officer" }, { uid: "member", rank: "Member" },
] };

test("leader can manage member roles and transfer leadership", () => {
  const base = { actorUid: "leader", actor: { guildId: "g1", guildRank: "Leader" }, guild, targetUid: "member", target: { guildId: "g1", guildRank: "Member" } };
  assert.equal(guildPromotionDenial({ ...base, newRank: "Officer" }), null);
  assert.equal(guildPromotionDenial({ ...base, newRank: "Leader" }), null);
});

test("officers cannot change leader or officer roles", () => {
  const actor = { guildId: "g1", guildRank: "Officer" };
  assert.match(guildPromotionDenial({ actorUid: "officer", actor, guild, targetUid: "leader", target: { guildId: "g1", guildRank: "Leader" }, newRank: "Member" }), /leader role/);
  assert.match(guildPromotionDenial({ actorUid: "officer", actor, guild, targetUid: "officer", target: actor, newRank: "Leader" }), /recorded guild leader/);
});

test("guild role changes reject stale cross-guild character relationships", () => {
  const denial = guildPromotionDenial({
    actorUid: "leader", actor: { guildId: "g1", guildRank: "Leader" }, guild,
    targetUid: "member", target: { guildId: "g2", guildRank: "Member" }, newRank: "Officer",
  });
  assert.match(denial, /no longer in your guild/);
});

test("a character claiming leader rank must match the guild's recorded leader", () => {
  const inconsistentGuild = { ...guild, members: guild.members.map(member =>
    member.uid === "officer" ? { ...member, rank: "Leader" } : member) };
  const denial = guildPromotionDenial({
    actorUid: "officer", actor: { guildId: "g1", guildRank: "Leader" }, guild: inconsistentGuild,
    targetUid: "member", target: { guildId: "g1", guildRank: "Member" }, newRank: "Officer",
  });
  assert.match(denial, /recorded guild leader/);
});
