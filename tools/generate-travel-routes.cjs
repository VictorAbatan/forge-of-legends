"use strict";

// The map remains the authoring source for continent, settlement and zone routes.
// This script extracts only the fields needed by the browser map and Functions.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const mapSource = fs.readFileSync(path.join(root, "js/map.js"), "utf8").replace(/\r\n/g, "\n");
const start = mapSource.indexOf("const CONTINENTS = {");
const endMarker = "\n};\n\n// Populate vorthak.explore";
const end = mapSource.indexOf(endMarker, start);
if (start < 0 || end < 0) throw new Error("Could not find CONTINENTS in js/map.js");
const literal = mapSource.slice(start + "const CONTINENTS = ".length, end + 2);
const continents = vm.runInNewContext(`(${literal})`);
continents.vorthak.explore = continents.vorthak.subRegions.flatMap((sr) => sr.zones);

const data = {
  continents: Object.entries(continents).map(([id, c]) => ({
    id, name: c.name, label: c.label, capital: c.capital, capitalId: c.capitalId,
    cost: c.travelCost, seconds: c.travelTime,
    settlements: (c.settlements || []).map(({ id: routeId, label, travelCost, travelTime }) => ({
      id: routeId, label, cost: travelCost, seconds: travelTime,
    })),
    explore: (c.explore || []).map(({ id: routeId, label, travelCost, travelTime }) => ({
      id: routeId, label, cost: travelCost, seconds: travelTime,
    })),
  })),
  pubs: [
    { id: "frosty_flagon", label: "The Frosty Flagon", dest: "The Frosty Flagon — Frostspire", location: "Frostspire", continentId: "frostveil", cost: 10, seconds: 10 },
    { id: "sunken_cask", label: "The Sunken Cask", dest: "The Sunken Cask — Solmere", location: "Solmere", continentId: "verdantis", cost: 10, seconds: 10 },
  ],
};

const serialized = `${JSON.stringify(data, null, 2)}\n`;
fs.writeFileSync(path.join(root, "travelRoutes.json"), serialized);
fs.writeFileSync(path.join(root, "functions/travelRoutes.json"), serialized);
console.log(`Wrote ${data.continents.length} continents and ${data.pubs.length} pub routes.`);
