"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { resolveTravelRoute, continentForLocation } = require("../travelRoutes");

test("cross-continent capital travel uses the canonical fare and duration", () => {
  assert.deepEqual(resolveTravelRoute({ kingdom: "Frostspire — Gladys Kingdom" }, "Solmere — Elaria Kingdom", "Western Continent"), {
    dest: "Solmere — Elaria Kingdom", continent: "Western Continent", cost: 100, seconds: 60,
  });
});

test("same-continent capital travel is 20 coins and 30 seconds", () => {
  const route = resolveTravelRoute({ location: "Sunpetal Village" }, "Solmere — Elaria Kingdom", "Western Continent");
  assert.equal(route.cost, 20);
  assert.equal(route.seconds, 30);
});

test("settlement fare comes from the route table even when the client requests free travel", () => {
  const route = resolveTravelRoute({ kingdom: "Frostspire — Gladys Kingdom" }, "Paleglow Town", "Northern Continent");
  assert.equal(route.cost, 30);
  assert.equal(route.seconds, 10);
});

test("free explore routes require being in the same continent", () => {
  const local = resolveTravelRoute({ location: "Whitecrest Village" }, "Wisteria Forest", "Northern Continent");
  assert.equal(local.cost, 0);
  assert.equal(local.seconds, 10);
  assert.equal(resolveTravelRoute({ location: "Solmere" }, "Wisteria Forest", "Northern Continent"), null);
});

test("pub route is allowed only from its capital", () => {
  const allowed = resolveTravelRoute({ location: "Frostspire" }, "The Frosty Flagon — Frostspire", "Northern Continent");
  assert.equal(allowed.cost, 10);
  assert.equal(allowed.seconds, 10);
  assert.equal(resolveTravelRoute({ location: "Whitecrest Village" }, "The Frosty Flagon — Frostspire", "Northern Continent"), null);

  const western = resolveTravelRoute({ location: "Solmere" }, "The Sunken Cask — Solmere", "Western Continent");
  assert.equal(western.dest, "The Sunken Cask — Solmere");
  assert.equal(resolveTravelRoute({ location: "Frostspire" }, "The Sunken Cask — Solmere", "Western Continent"), null);
});

test("mismatched destination continent and unknown destinations are refused", () => {
  assert.equal(resolveTravelRoute({ location: "Frostspire" }, "Solmere — Elaria Kingdom", "Northern Continent"), null);
  assert.equal(resolveTravelRoute({ location: "Frostspire" }, "Nowhere", "Northern Continent"), null);
});

test("pub locations resolve to their continent", () => {
  assert.equal(continentForLocation("The Sunken Cask — Solmere").id, "verdantis");
});

test("current location takes precedence over a stale capital kingdom after entering a pub", () => {
  const route = resolveTravelRoute({
    kingdom: "Frostspire — Gladys Kingdom",
    location: "The Frosty Flagon — Frostspire",
  }, "Solmere — Elaria Kingdom", "Western Continent");
  assert.equal(route.dest, "Solmere — Elaria Kingdom");
  assert.equal(route.continent, "Western Continent");
});
