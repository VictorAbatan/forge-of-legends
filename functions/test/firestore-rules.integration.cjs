"use strict";
const assert = require("node:assert/strict");

const project = process.env.GCLOUD_PROJECT;
const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST;
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const loopback = /^(127\.0\.0\.1|localhost|\[::1\]):\d+$/;
assert.equal(project, "demo-fol-local", "Use the demo project only");
assert.match(firestoreHost || "", loopback, "Firestore emulator must be local");
assert.match(authHost || "", loopback, "Auth emulator must be local");

function fields(data) {
  const value = v => {
    if (v === null) return { nullValue: null };
    if (typeof v === "string") return { stringValue: v };
    if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
    if (typeof v === "boolean") return { booleanValue: v };
    if (Array.isArray(v)) return { arrayValue: { values: v.map(value) } };
    if (typeof v === "object") return { mapValue: { fields: fields(v) } };
    throw new TypeError("Unsupported Firestore value");
  };
  return Object.fromEntries(Object.entries(data).map(([k, v]) => [k, value(v)]));
}

async function createUser() {
  const response = await fetch(`http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=local-test`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: `rules-${Date.now()}-${Math.random()}@example.test`, password: "local-test-password", returnSecureToken: true }),
  });
  const user = await response.json();
  assert.ok(response.ok && user.idToken, JSON.stringify(user));
  return user;
}

function freshCharacter(uid) {
  return {
    uid, name: "Local Hero", sex: "Female", age: "30", bio: "",
    race: "Human", raceAttr: "+10% EXP from battles", charClass: "Warrior", classRole: "Melee Damage",
    deity: "Veil", deityTitle: "God of Knowledge", blessing: "Seeker's Mind", blessingDesc: "+3% EXP gained from all activities",
    kingdom: "Frostspire — Gladys Kingdom", continent: "Northern Continent", region: "Frostveil", location: "Frostspire — Gladys Kingdom",
    rank: "Wanderer", level: 1, xp: 0, xpMax: 100, hp: 110, hpMax: 110, mana: 55, manaMax: 55,
    stats: { str: 10, int: 10, def: 10, dex: 10 }, statPoints: 20, gold: 2000,
    titles: ["Wanderer"], faithLevel: 0, reputation: 0, profession: null, professionXp: 0,
    party: null, faction: null, companion: null, inventory: [], equipment: { weapon: null, armor: null },
  };
}

async function createCharacter(user, overrides = {}) {
  const data = { ...freshCharacter(user.localId), ...overrides };
  const name = `projects/${project}/databases/(default)/documents/characters/${user.localId}`;
  const response = await fetch(`http://${firestoreHost}/v1/projects/${project}/databases/(default)/documents:commit`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${user.idToken}` },
    body: JSON.stringify({ writes: [{
      update: { name, fields: fields(data) },
      updateTransforms: [{ fieldPath: "createdAt", setToServerValue: "REQUEST_TIME" }],
      currentDocument: { exists: false },
    }] }),
  });
  return response;
}

async function updateCharacter(user, uid, changes) {
  const name = `projects/${project}/databases/(default)/documents/characters/${uid}`;
  return fetch(`http://${firestoreHost}/v1/projects/${project}/databases/(default)/documents:commit`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${user.idToken}` },
    body: JSON.stringify({ writes: [{
      update: { name, fields: fields(changes) },
      updateMask: { fieldPaths: Object.keys(changes) },
    }] }),
  });
}

async function readDocument(user, collectionName, uid) {
  return fetch(`http://${firestoreHost}/v1/projects/${project}/databases/(default)/documents/${collectionName}/${uid}`, {
    headers: { Authorization: `Bearer ${user.idToken}` },
  });
}

async function seedDocumentAsAdmin(collectionName, docId, data) {
  const name = `projects/${project}/databases/(default)/documents/${collectionName}/${docId}`;
  return fetch(`http://${firestoreHost}/v1/projects/${project}/databases/(default)/documents:commit`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer owner" },
    body: JSON.stringify({ writes: [{ update: { name, fields: fields(data) } }] }),
  });
}

async function queryCollection(user, collectionName, fieldPath, value) {
  const where = fieldPath ? {
    where: { fieldFilter: { field: { fieldPath }, op: "EQUAL", value: { stringValue: value } } },
  } : {};
  return fetch(`http://${firestoreHost}/v1/projects/${project}/databases/(default)/documents:runQuery`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${user.idToken}` },
    body: JSON.stringify({ structuredQuery: { from: [{ collectionId: collectionName }], ...where } }),
  });
}

async function createPublicProfileAsClient(user, uid) {
  const name = `projects/${project}/databases/(default)/documents/characterProfiles/${uid}`;
  return fetch(`http://${firestoreHost}/v1/projects/${project}/databases/(default)/documents:commit`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${user.idToken}` },
    body: JSON.stringify({ writes: [{ update: { name, fields: fields({ uid, name: "Forged" }) }, currentDocument: { exists: false } }] }),
  });
}

async function main() {
  const validUser = await createUser();
  const valid = await createCharacter(validUser);
  assert.ok(valid.ok, `valid character creation was rejected: ${await valid.text()}`);
  assert.equal((await readDocument(validUser, "characters", validUser.localId)).status, 200, "players can still read their own full character");
  const otherUser = await createUser();
  const otherCharacter = await createCharacter(otherUser);
  assert.ok(otherCharacter.ok, `second valid character creation was rejected: ${await otherCharacter.text()}`);
  assert.equal((await readDocument(validUser, "characters", otherUser.localId)).status, 403, "players cannot read another player's private character");

  const outsider = await createUser();
  const tradeSeed = await seedDocumentAsAdmin("trades", "rules-trade", {
    initiatorId: validUser.localId, targetId: otherUser.localId,
    settleFor: [validUser.localId, otherUser.localId], status: "pending",
    initiatorItems: [{ name: "Private test offer", qty: 1 }], initiatorGold: 42,
  });
  assert.ok(tradeSeed.ok, `could not seed trade fixture: ${await tradeSeed.text()}`);
  assert.equal((await readDocument(validUser, "trades", "rules-trade")).status, 200, "trade participants can read their trade");
  assert.equal((await readDocument(outsider, "trades", "rules-trade")).status, 403, "other players cannot read private trade offers");
  assert.equal((await queryCollection(outsider, "trades")).status, 403, "players cannot list the trades collection");
  assert.equal((await queryCollection(validUser, "trades", "initiatorId", validUser.localId)).status, 200, "participants can query their own trades");

  const duelSeed = await seedDocumentAsAdmin("chatDuels", "rules-duel", {
    challengerId: validUser.localId, targetId: otherUser.localId,
    participants: [validUser.localId, otherUser.localId], status: "active",
    challengerHp: 100, targetHp: 80, challengerSkills: ["Test skill"],
  });
  assert.ok(duelSeed.ok, `could not seed duel fixture: ${await duelSeed.text()}`);
  assert.equal((await readDocument(validUser, "chatDuels", "rules-duel")).status, 200, "duel participants can read their duel");
  assert.equal((await readDocument(outsider, "chatDuels", "rules-duel")).status, 403, "other players cannot read private duel state");
  assert.equal((await queryCollection(outsider, "chatDuels")).status, 403, "players cannot list all chat duels");
  assert.equal((await queryCollection(validUser, "chatDuels", "challengerId", validUser.localId)).status, 200, "participants can query their own duels");

  assert.equal((await createPublicProfileAsClient(validUser, validUser.localId)).status, 403, "players cannot forge public profile projections");
  assert.equal((await readDocument(validUser, "characterProfiles", validUser.localId)).status, 404, "signed-in players may read the public-profile collection");

  const hpIncrease = await updateCharacter(validUser, validUser.localId, { hp: 111 });
  assert.equal(hpIncrease.status, 403, "players cannot refill HP through direct character writes");
  const manaIncrease = await updateCharacter(validUser, validUser.localId, { mana: 56 });
  assert.equal(manaIncrease.status, 403, "players cannot refill mana through direct character writes");
  const lastActiveWrite = await updateCharacter(validUser, validUser.localId, { lastActive: 1 });
  assert.equal(lastActiveWrite.status, 403, "players cannot forge the passive recovery clock");
  const hpDecrease = await updateCharacter(validUser, validUser.localId, { hp: 100 });
  assert.equal(hpDecrease.status, 403, "clients cannot edit vitals in either direction");

  const attacks = [
    ["starting equipment", { equipment: { weapon: "Godslayer", armor: null } }],
    ["starting faction", { faction: "The Iron Covenant" }],
    ["starting party", { party: "forged-party-id" }],
    ["unlisted race", { race: "Titan" }],
    ["unlisted class", { charClass: "Archmage" }],
    ["unlisted deity", { deity: "Root" }],
    ["forged starting location", { kingdom: "Maw of Eternity", continent: "Eastern Continent", region: "Maw", location: "Maw of Eternity" }],
    ["forged title", { titles: ["Eternal"] }],
  ];
  for (const [label, overrides] of attacks) {
    const user = await createUser();
    const response = await createCharacter(user, overrides);
    assert.equal(response.status, 403, `${label} should be rejected; got ${response.status}: ${await response.text()}`);
  }
  process.stdout.write(`Firestore rules passed: own character readable, private trade and duel records participant-only, public profiles server-only, client vital edits and forged recovery time rejected; ${attacks.length} forged starting states rejected.\n`);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
