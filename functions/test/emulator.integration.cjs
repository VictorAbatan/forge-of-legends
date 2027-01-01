"use strict";
const assert = require("node:assert/strict");
const { initializeApp, deleteApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const { calcXpMax } = require("../progression");

async function main() {
  const project = "demo-fol-local";
  const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST;
  const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  const loopback = /^(127\.0\.0\.1|localhost|\[::1\]):\d+$/;
  assert.match(firestoreHost || "", loopback, "Firestore emulator must be local");
  assert.match(authHost || "", loopback, "Auth emulator must be local");
  assert.equal(process.env.GCLOUD_PROJECT, project, "Use the demo project only");
  const app = initializeApp({ projectId: project }, "local-integration");
  try {
    const db = getFirestore(app);
    const signup = await fetch("http://" + authHost + "/identitytoolkit.googleapis.com/v1/accounts:signUp?key=local-test", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "player-" + Date.now() + "@example.test", password: "local-test-password", returnSecureToken: true }),
    });
    const user = await signup.json();
    assert.ok(signup.ok && user.idToken, JSON.stringify(user));
    const call = async (name, data, token = user.idToken) => {
      const response = await fetch("http://127.0.0.1:5001/" + project + "/europe-west1/" + name, {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ data }),
      });
      const body = await response.json();
      assert.ok(response.ok && !body.error, name + ": " + JSON.stringify(body));
      return body.result;
    };
    const ref = db.collection("characters").doc(user.localId);
    await ref.set({ uid: user.localId, name: "Local Hero", rank: "Wanderer", level: 1, charClass:"Warrior",
      xp: 99, xpMax: 100, hpMax: 110, manaMax: 55, hp: 110, mana: 55, stats:{str:200,int:10,def:2000,dex:10},
      statPoints: 20, gold: 2000, race: "Human", deity: "Veil", inventory: [] });
    const started = await call("startBattle", { grade:"D", zoneName:"Gremlin Hollows", mode:"manual" });
    assert.equal(started.status, "active");
    assert.equal(started.monster.hp, started.monster.maxHp);
    const staleTurn = await fetch("http://127.0.0.1:5001/" + project + "/europe-west1/battleTurn", {
      method:"POST", headers:{"Content-Type":"application/json",Authorization:"Bearer "+user.idToken},
      body:JSON.stringify({data:{action:"melee",expectedTurn:started.turn + 1}}),
    });
    assert.equal(staleTurn.ok, false, "battle actions must match the current server turn");
    const forgedBattleWrite = await fetch("http://" + firestoreHost + "/v1/projects/" + project + "/databases/(default)/documents/battles/" + user.localId + "?updateMask.fieldPaths=status", {
      method:"PATCH", headers:{"Content-Type":"application/json",Authorization:"Bearer "+user.idToken},
      body:JSON.stringify({fields:{status:{stringValue:"victory"}}}),
    });
    assert.equal(forgedBattleWrite.status, 403, "players cannot modify server-owned battles");
    await ref.update({ faction: "The Iron Covenant" });
    const chatUrl = "http://" + firestoreHost + "/v1/projects/" + project + "/databases/(default)/documents/faction_chats";
    const chatHeaders = { "Content-Type": "application/json", Authorization: "Bearer " + user.idToken };
    const postFactionMessage = (faction, sender) => fetch(chatUrl, {
      method: "POST", headers: chatHeaders,
      body: JSON.stringify({ fields: {
        faction: { stringValue: faction }, sender: { stringValue: sender },
        text: { stringValue: "Hello faction" }, uid: { stringValue: user.localId },
        timestamp: { timestampValue: new Date().toISOString() },
      } }),
    });
    assert.equal((await postFactionMessage("The Veil of Dusk", "Local Hero")).status, 403,
      "players cannot post to a different faction");
    assert.equal((await postFactionMessage("The Iron Covenant", "Impersonated Hero")).status, 403,
      "players cannot impersonate another sender name");
    assert.ok((await postFactionMessage("The Iron Covenant", "Local Hero")).ok,
      "faction members can post as their own character");
    const locationChatUrl = "http://" + firestoreHost + "/v1/projects/" + project
      + "/databases/(default)/documents/chats/audit-town/messages";
    const validChatMessage = await fetch(locationChatUrl, {
      method: "POST", headers: chatHeaders,
      body: JSON.stringify({ fields: {
        uid: { stringValue: user.localId }, charName: { stringValue: "Local Hero" },
        text: { stringValue: "Hello from the audit" }, timestamp: { timestampValue: new Date().toISOString() },
      } }),
    });
    assert.ok(validChatMessage.ok, "players can post their own location messages");
    const validChatDoc = await validChatMessage.json();
    const chatMessageId = validChatDoc.name.split("/").pop();
    const forgedIdentity = await fetch(locationChatUrl + "/" + chatMessageId + "?updateMask.fieldPaths=uid", {
      method: "PATCH", headers: chatHeaders,
      body: JSON.stringify({ fields: { uid: { stringValue: "someone-else" } } }),
    });
    assert.equal(forgedIdentity.status, 403, "a message owner cannot change its author UID");
    const fakeSystemMessage = await fetch(locationChatUrl, {
      method: "POST", headers: chatHeaders,
      body: JSON.stringify({ fields: {
        uid: { stringValue: "system" }, charName: { stringValue: "SYSTEM" },
        text: { stringValue: "Forged system message" }, timestamp: { timestampValue: new Date().toISOString() },
      } }),
    });
    assert.equal(fakeSystemMessage.status, 403, "players cannot post as system");
    await db.collection("chatDuels").doc("rule-duel").set({
      serverOwned: true, participants: [user.localId], challengerId: user.localId, targetId: "other-player",
    });
    const duelCard = await fetch(locationChatUrl, {
      method: "POST", headers: chatHeaders,
      body: JSON.stringify({ fields: {
        uid: { stringValue: user.localId }, charName: { stringValue: "Duel" }, text: { stringValue: "Duel card" },
        isDuelCard: { booleanValue: true }, isLiveDuelCard: { booleanValue: true }, duelId: { stringValue: "rule-duel" },
        timestamp: { timestampValue: new Date().toISOString() },
      } }),
    });
    assert.ok(duelCard.ok, "duel participants can post a live duel card");
    const duelCardId = (await duelCard.json()).name.split("/").pop();
    const patchDuelCard = await fetch(locationChatUrl + "/" + duelCardId + "?updateMask.fieldPaths=text", {
      method: "PATCH", headers: chatHeaders,
      body: JSON.stringify({ fields: { text: { stringValue: "Updated duel card" } } }),
    });
    assert.ok(patchDuelCard.ok, "a duel participant can update their duel card text");
    await db.collection("chatDuels").doc("rule-duel").delete();

    await db.collection("npcs").doc("audit-town").collection("list").doc("npc-mira").set({
      name: "Mira", avatar: "🧙", autoResponses: [{ trigger: "dragon", reply: "The old dragon sleeps below the hill." }],
    });
    const npcTriggerRef = db.collection("chats").doc("audit-town").collection("messages").doc("npc-trigger");
    await npcTriggerRef.set({ uid: user.localId, charName: "Local Hero", text: "@Mira tell me about the dragon", timestamp: new Date() });
    const npcReply = await call("npcAutoReply", { locationId: "audit-town", messageId: "npc-trigger" });
    assert.equal(npcReply.replied, true);
    assert.equal((await call("npcAutoReply", { locationId: "audit-town", messageId: "npc-trigger" })).duplicate, true);
    assert.equal((await db.collection("chats").doc("audit-town").collection("messages").where("isAutoReply", "==", true).get()).size, 1,
      "retries cannot duplicate an NPC auto-reply");
    const fakeNpcReply = await fetch(locationChatUrl, {
      method: "POST", headers: chatHeaders,
      body: JSON.stringify({ fields: {
        uid: { stringValue: "npc_npc-mira" }, charName: { stringValue: "Mira" },
        text: { stringValue: "Forged NPC reply" }, isNpc: { booleanValue: true }, isAutoReply: { booleanValue: true },
        timestamp: { timestampValue: new Date().toISOString() },
      } }),
    });
    assert.equal(fakeNpcReply.status, 403, "players cannot write NPC replies directly");
    console.log("PASS chat author integrity and server-owned NPC auto-replies");
    await db.collection("faction_chats").doc("other-faction-message").set({
      faction: "The Veil of Dusk", sender: "Other Hero", text: "Private message", uid: "other", timestamp: new Date(),
    });
    const crossFactionRead = await fetch(chatUrl + "/other-faction-message", { headers: chatHeaders });
    assert.equal(crossFactionRead.status, 403, "players cannot read another faction's chat");
    await ref.update({
      faction: "The Iron Covenant",
      factionLeaveInfo: { task: "Deliver 3 iron ingots", taskCompleted: false, assignedBy: "Faction Leader" },
      gold: 5000,
    });
    const completedFactionTask = await call("itemAction", { action: "completeFactionLeaveTask" });
    assert.equal(completedFactionTask.factionLeaveInfo.taskCompleted, true);
    await call("itemAction", { action: "leaveFaction", name: "The Iron Covenant" });
    const factionExit = (await ref.get()).data();
    assert.equal(factionExit.faction, null);
    assert.equal(factionExit.factionLeaveInfo.task, undefined, "leaving clears the active task but keeps cooldown state");
    assert.ok(factionExit.factionLeaveInfo.cooldownUntil > Date.now());
    await ref.update({ faction: "The Iron Covenant" });
    await db.collection("factionLeaders").doc("local-faction-leader").set({
      faction: "The Iron Covenant", leaderName: "Local Hero",
    });
    const factionTargetRef = db.collection("characters").doc("local-faction-member");
    await factionTargetRef.set({ uid: "local-faction-member", name: "Faction Member", faction: "The Iron Covenant" });
    await call("itemAction", {
      action: "assignLeaveTask", memberUid: "local-faction-member", task: "Deliver 3 iron ingots",
    });
    assert.equal((await factionTargetRef.get()).data().factionLeaveInfo.assignedBy, "Local Hero");
    const duplicateLeaderRef = db.collection("characters").doc("duplicate-faction-leader");
    await duplicateLeaderRef.set({ uid: "duplicate-faction-leader", name: "Local Hero", faction: "The Iron Covenant" });
    await assert.rejects(call("itemAction", {
      action: "assignLeaveTask", memberUid: "local-faction-member", task: "Another task",
    }), /Only the faction leader/);
    await duplicateLeaderRef.delete();
    await factionTargetRef.delete();
    await db.collection("factionLeaders").doc("local-faction-leader").delete();
    await ref.update({ faction: null });
    console.log("PASS faction chat and leave task flows");
    const kill = await call("battleTurn", { action:"melee", expectedTurn:started.turn });
    let char = (await ref.get()).data();
    const serverQuestProgress = (await db.collection("dailyQuests").doc(user.localId).get()).data();
    assert.equal(serverQuestProgress.progress.hunter, 1);
    assert.equal(serverQuestProgress.progress.slayer, 1);
    assert.equal(kill.status, "victory");
    assert.equal(kill.rewards.px.newLevel, 2);
    assert.equal(char.level, 2);
    assert.equal(char.statPoints, 23);
    assert.equal(char.hpMax, 120);
    assert.ok(char.gold > 2000);
    assert.ok(Number.isFinite(char.lastActive));
    console.log("PASS server-owned battle and kill rewards");
    const directClaim = await fetch("http://127.0.0.1:5001/" + project + "/europe-west1/claimKill", {
      method:"POST", headers:{"Content-Type":"application/json",Authorization:"Bearer "+user.idToken},
      body:JSON.stringify({data:{grade:"S",source:"manual",hp:110,mana:55}}),
    });
    assert.equal(directClaim.ok, false, "direct kill reward claims are retired");

    const beforeBuy = char.gold;
    await call("buyFromShop", { itemName: "Minor HP Potion", qty: 1 });
    char = (await ref.get()).data();
    assert.equal(char.gold, beforeBuy - 500);
    assert.equal(char.inventory.find(i => i.name === "Minor HP Potion").qty, 1);
    console.log("PASS shop purchase and inventory");

    await call("startBattle", { grade:"D", zoneName:"Gremlin Hollows", mode:"manual" });
    const potion = await call("useBattlePotion", { name:"Minor HP Potion" });
    assert.equal(potion.playerHp, 120);
    assert.equal((await ref.get()).data().inventory.some(i => i.name === "Minor HP Potion"), false);
    const stopped = await call("stopBattle", {});
    assert.equal(stopped.stopped, true);
    assert.equal((await db.collection("battles").doc(user.localId).get()).data().status, "stopped");
    console.log("PASS atomic battle potion and stop");

    await db.collection("dailyQuests").doc(user.localId).set({
      date: new Date().toISOString().slice(0, 10), progress: { hunter: 20 },
    });
    const forgedQuestWrite = await fetch("http://" + firestoreHost + "/v1/projects/" + project + "/databases/(default)/documents/dailyQuests/" + user.localId + "?updateMask.fieldPaths=progress", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + user.idToken },
      body: JSON.stringify({ fields: { progress: { mapValue: { fields: { hunter: { integerValue: "20" } } } } } }),
    });
    assert.equal(forgedQuestWrite.status, 403, "players cannot edit server-owned daily quest progress");
    await call("claimDailyQuest", { questKey: "hunter" });
    const questChar = (await ref.get()).data();
    assert.equal(questChar.gold, char.gold + 50);
    console.log("PASS daily quest payout");

    const storyQuestId = "integration-story-quest";
    const storySubmissionRef = db.collection("questSubmissions").doc("integration-story-submission");
    await db.collection("storyQuests").doc(storyQuestId).set({
      title: "Integration reward test", completionType: "repeatable", completedBy: [],
      reward: { gold: 125, exp: 0, items: [] },
    });
    await storySubmissionRef.set({
      uid: user.localId, questId: storyQuestId, playerName: "Local Hero", status: "approved", rewarded: false,
    });
    const beforeStoryReward = (await ref.get()).data().gold;
    await call("claimQuestSubmissionReward", { kind: "story", questId: storyQuestId });
    const afterStoryReward = (await ref.get()).data().gold;
    assert.equal(afterStoryReward, beforeStoryReward + 125);
    await storySubmissionRef.update({ rewarded: false }); // emulate a deity's legacy recovery action
    await assert.rejects(call("claimQuestSubmissionReward", { kind: "story", questId: storyQuestId }), /already been paid/);
    assert.equal((await ref.get()).data().gold, afterStoryReward, "a recorded reward cannot be paid a second time");
    questChar.gold = afterStoryReward;
    await storySubmissionRef.delete();
    await db.collection("storyQuests").doc(storyQuestId).delete();
    console.log("PASS quest reward receipt prevents repeat payout");

    const buyerSignup = await fetch("http://" + authHost + "/identitytoolkit.googleapis.com/v1/accounts:signUp?key=local-test", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "buyer-" + Date.now() + "@example.test", password: "local-test-password", returnSecureToken: true }),
    });
    const buyer = await buyerSignup.json();
    assert.ok(buyerSignup.ok && buyer.idToken, JSON.stringify(buyer));
    const buyerRef = db.collection("characters").doc(buyer.localId);
    await buyerRef.set({ uid: buyer.localId, name: "Local Buyer", gold: 1000, inventory: [] });
    await ref.update({ inventory: [{ name: "Iron", type: "material", qty: 3 }] });
    const sellerGold = questChar.gold;
    const listing = await call("createListing", { listings: [{ name: "Iron", qty: 2, pricePerUnit: 75, marketClass: "Resources" }] });
    const listingId = listing.listingIds[0];
    await call("buyListing", { listingId, qty: 1 }, buyer.idToken);
    let sellerChar = (await ref.get()).data();
    let buyerChar = (await buyerRef.get()).data();
    assert.equal(sellerChar.gold, sellerGold + 75);
    assert.equal(buyerChar.gold, 925);
    assert.equal(sellerChar.gold + buyerChar.gold, sellerGold + 1000);
    assert.equal(buyerChar.inventory.find(i => i.name === "Iron").qty, 1);
    await call("cancelListing", { listingId });
    sellerChar = (await ref.get()).data();
    assert.equal(sellerChar.inventory.find(i => i.name === "Iron").qty, 2);
    const sale = await call("itemAction", { action: "sellMaterial", name: "Iron", qty: 1 });
    sellerChar = (await ref.get()).data();
    assert.equal(sellerChar.gold, sellerGold + 75 + sale.gold);
    assert.equal(sellerChar.inventory.find(i => i.name === "Iron").qty, 1);
    console.log("PASS player market transfer, cancellation and NPC sale");

    const tradeStartGold = sellerChar.gold;
    const buyerStartGold = (await buyerRef.get()).data().gold;
    const trade = await call("tradeAction", { action: "create", targetUid: buyer.localId,
      targetName: "Local Buyer", chatTab: "general", chatLocationId: "global" });
    const tradeId = trade.tradeId;
    await call("tradeAction", { action: "accept", tradeId }, buyer.idToken);
    await call("tradeAction", { action: "offerAdd", tradeId, name: "Iron", qty: 1 });
    await call("tradeAction", { action: "offerGold", tradeId, amount: 25 }, buyer.idToken);
    await call("tradeAction", { action: "lock", tradeId });
    const completed = await call("tradeAction", { action: "lock", tradeId }, buyer.idToken);
    assert.equal(completed.completed, true);
    await call("tradeAction", { action: "settle", tradeId });
    await call("tradeAction", { action: "settle", tradeId }, buyer.idToken);
    const tradedSeller = (await ref.get()).data();
    const tradedBuyer = (await buyerRef.get()).data();
    assert.equal(tradedSeller.gold, tradeStartGold + 25);
    assert.equal(tradedBuyer.gold, buyerStartGold - 25);
    assert.equal(tradedBuyer.inventory.find(i => i.name === "Iron").qty, 2);
    console.log("PASS chat trade escrow and settlement");

    const max = calcXpMax(0, 100);
    await ref.set({ rank: "Wanderer", level: 100, xp: max, xpMax: max, pendingRankXp: 150,
      hpMax: 1100, manaMax: 550, statPoints: 10,
      inventory: [{ name: "Ink of Time", qty: 1 }, { name: "Eye of All-knowing", qty: 1 }] }, { merge: true });
    await call("itemAction", { action: "ascend" });
    char = (await ref.get()).data();
    assert.equal(char.rank, "Follower");
    assert.equal(char.level, 102);
    assert.equal(char.statPoints, 38);
    assert.equal(char.pendingRankXp, 0);
    assert.deepEqual(char.inventory, []);
    console.log("PASS ascension, carried XP and ingredients");

    const guildName = "Audit Guild " + Date.now();
    const guildStartGold = char.gold;
    const creates = await Promise.allSettled([
      call("createGuild", { name: guildName, description: "integration test" }),
      call("createGuild", { name: guildName, description: "integration test" }),
    ]);
    const created = creates.filter(result => result.status === "fulfilled");
    assert.equal(created.length, 1, "concurrent guild creation succeeds exactly once");
    const guildId = created[0].value.guildId;
    const guildRef = db.collection("guilds").doc(guildId);
    char = (await ref.get()).data();
    assert.equal(char.gold, guildStartGold - 500);
    assert.equal(char.guildId, guildId);
    assert.equal((await db.collection("guilds").where("leaderId", "==", user.localId).get()).size, 1);

    await call("joinGuild", { guildId }, buyer.idToken);
    let guild = (await guildRef.get()).data();
    let member = (await buyerRef.get()).data();
    assert.equal(guild.memberCount, 2);
    assert.equal(member.guildId, guildId);
    await call("promoteGuildMember", { targetUid: buyer.localId, newRank: "Officer" });
    guild = (await guildRef.get()).data();
    member = (await buyerRef.get()).data();
    assert.equal(guild.members.find(entry => entry.uid === buyer.localId).rank, "Officer");
    assert.equal(member.guildRank, "Officer");

    await call("leaveGuild", {}, buyer.idToken);
    guild = (await guildRef.get()).data();
    member = (await buyerRef.get()).data();
    assert.equal(guild.memberCount, 1);
    assert.equal(member.guildId, null);
    await call("leaveGuild", {});
    char = (await ref.get()).data();
    assert.equal(char.guildId, null);
    assert.equal((await guildRef.get()).exists, false);
    console.log("PASS atomic guild creation, membership, promotion and cleanup");

    await ref.update({ gold: 10000 });
    const createdParty = await call("gameAction", { action: "partyCreate" });
    const partyId = createdParty.party.id;
    const partyRef = db.collection("parties").doc(partyId);
    await call("gameAction", { action: "partyJoin", code: createdParty.party.code }, buyer.idToken);
    let party = (await partyRef.get()).data();
    assert.deepEqual(party.memberUids, [user.localId, buyer.localId]);
    assert.deepEqual(party.members.map(entry => entry.uid), [user.localId, buyer.localId]);

    const forgedPartyEdit = await fetch("http://" + firestoreHost + "/v1/projects/" + project
      + "/databases/(default)/documents/parties/" + partyId + "?updateMask.fieldPaths=members", {
      method: "PATCH", headers: { "Content-Type": "application/json", Authorization: "Bearer " + buyer.idToken },
      body: JSON.stringify({ fields: { members: { arrayValue: { values: [] } } } }),
    });
    assert.equal(forgedPartyEdit.status, 403, "clients cannot directly change party membership");

    await call("gameAction", { action: "partyKick", partyId, targetUid: buyer.localId });
    party = (await partyRef.get()).data();
    assert.deepEqual(party.memberUids, [user.localId]);
    assert.deepEqual(party.members.map(entry => entry.uid), [user.localId]);
    await call("gameAction", { action: "partyLeave", partyId });
    assert.equal((await partyRef.get()).exists, false, "last leader leaving removes the empty party");
    console.log("PASS server-owned party join, kick, leave and client write denial");
  } finally { await deleteApp(app); }
}
main().catch(err => { console.error(err); process.exitCode = 1; });
