"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { publicCharacterProfile } = require("../publicCharacterProfile");

test("public profile projection includes only identity and public roster fields", () => {
  const profile = publicCharacterProfile({
    name: "Hero", rank: "Follower", level: 12, faction: "Wardens", bio: "A short history",
    race: "Elf", charClass: "Arcanist", avatarUrl: "https://example.test/avatar.png",
    achievements: ["first-win", 9], factionLeaveInfo: { task: "Complete a quest", taskCompleted: false, privateNote: "secret" },
    gold: 999999, inventory: [{ name: "Rare item" }], hp: 1, mana: 2, stances: [{ secret: true }],
  }, "player-1");
  assert.deepEqual(profile, {
    uid: "player-1", name: "Hero", rank: "Follower", level: 12, faction: "Wardens",
    bio: "A short history", race: "Elf", charClass: "Arcanist", avatarUrl: "https://example.test/avatar.png",
    achievements: ["first-win"], factionLeaveInfo: { task: "Complete a quest", taskCompleted: false },
  });
  for (const privateField of ["gold", "inventory", "hp", "mana", "stances"]) {
    assert.equal(Object.hasOwn(profile, privateField), false);
  }
});

test("public profile projection bounds user-controlled text and arrays", () => {
  const profile = publicCharacterProfile({
    name: "N".repeat(100), bio: "B".repeat(2500), achievements: Array(150).fill("badge"),
    factionLeaveInfo: { task: "T".repeat(700), taskCompleted: true },
  }, "player-2");
  assert.equal(profile.name.length, 80);
  assert.equal(profile.bio.length, 2000);
  assert.equal(profile.achievements.length, 100);
  assert.equal(profile.factionLeaveInfo.task.length, 500);
});
