"use strict";

const routes = require("./travelRoutes.json");

function normalize(value) {
  return String(value || "").toLowerCase().replace(/[—–-]/g, " ").replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}

function matchesLocation(location, aliases) {
  const loc = normalize(location);
  return !!loc && aliases.some((alias) => normalize(alias) === loc || loc.includes(normalize(alias)));
}

function continentLabel(continent) { return String(continent.label || continent.name).split("·")[0].trim(); }
function matchesContinent(value, continent) {
  return [continent.name, continent.id, continentLabel(continent)].some((alias) => normalize(alias) === normalize(value));
}

function continentForLocation(location) {
  const pub = routes.pubs.find((entry) => matchesLocation(location, [entry.location, entry.dest, entry.label]));
  if (pub) return routes.continents.find((c) => c.id === pub.continentId) || null;
  for (const continent of routes.continents) {
    const aliases = [continent.name, continent.id, continent.capitalId, continent.capital,
      ...(continent.settlements || []).flatMap((r) => [r.id, r.label]),
      ...(continent.explore || []).flatMap((r) => [r.id, r.label])];
    if (matchesLocation(location, aliases)) return continent;
  }
  return null;
}

function resolveTravelRoute(character, destination, requestedContinent) {
  const dest = String(destination || "").trim();
  if (!dest) return null;
  const targetKey = normalize(dest);
  const targetContinent = routes.continents.find((c) =>
    [c.name, c.id, c.capitalId, c.capital].some((alias) => normalize(alias) === targetKey));
  // `location` tracks the character's current position; `kingdom` is kept as
  // a compatibility fallback for older character records.
  const origin = character?.location || character?.kingdom || "";
  const originContinent = continentForLocation(origin);

  if (targetContinent) {
    if (requestedContinent && !matchesContinent(requestedContinent, targetContinent)) return null;
    if (matchesLocation(origin, [targetContinent.id, targetContinent.name, targetContinent.capitalId, targetContinent.capital])) return null;
    const sameContinent = originContinent?.id === targetContinent.id;
    return { dest, continent: continentLabel(targetContinent), cost: sameContinent ? 20 : targetContinent.cost, seconds: sameContinent ? 30 : targetContinent.seconds };
  }

  for (const pub of routes.pubs) {
    if (normalize(pub.dest) !== targetKey && normalize(pub.label) !== targetKey) continue;
    const continent = routes.continents.find((c) => c.id === pub.continentId);
    if (!continent || originContinent?.id !== continent.id || !matchesLocation(origin, [pub.location])) return null;
    if (requestedContinent && !matchesContinent(requestedContinent, continent)) return null;
    return { dest: pub.dest, continent: continentLabel(continent), cost: pub.cost, seconds: pub.seconds };
  }

  for (const continent of routes.continents) {
    for (const route of continent.settlements || []) {
      if (normalize(route.id) !== targetKey && normalize(route.label) !== targetKey) continue;
      if (matchesLocation(origin, [route.id, route.label])) return null;
      if (originContinent?.id !== continent.id || !continent.capitalId || !matchesLocation(origin, [continent.capitalId, continent.capital])) return null;
      if (requestedContinent && !matchesContinent(requestedContinent, continent)) return null;
      return { dest: route.label, continent: continentLabel(continent), cost: route.cost, seconds: route.seconds };
    }
    for (const route of continent.explore || []) {
      if (normalize(route.id) !== targetKey && normalize(route.label) !== targetKey) continue;
      if (matchesLocation(origin, [route.id, route.label])) return null;
      if (originContinent?.id !== continent.id) return null;
      if (requestedContinent && !matchesContinent(requestedContinent, continent)) return null;
      return { dest: route.label, continent: continentLabel(continent), cost: route.cost, seconds: route.seconds };
    }
  }
  return null;
}

module.exports = { resolveTravelRoute, continentForLocation, normalize };
