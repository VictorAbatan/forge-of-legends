"use strict";

const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8").replace(/\r\n/g, "\n");
function extractObject(source, start, end) {
  const a = source.indexOf(start), b = source.indexOf(end, a);
  if (a < 0 || b < 0) throw new Error(`Could not find source block: ${start}`);
  const value = source.slice(a + start.length, b).trim().replace(/;$/, "");
  return vm.runInNewContext(`(${value})`);
}
function serverModule(file, exportName) {
  return read(file).replace(/^export function /, "function ") + `\nmodule.exports = { ${exportName} };\n`;
}

const bosses = extractObject(read("js/bosses.js"), "export const BOSS_LIST = ", ";\n\n// Active Firestore bosses");
const skills = extractObject(read("js/dashboard.js"), "const SKILL_DATA = ", ";\n\n// Skills per class");
const battleSkills = extractObject(read("js/dashboard.js"), "const BATTLE_SKILLS = ", ";\nwindow.SKILL_DATA");
fs.writeFileSync(path.join(root, "functions/raidData.json"), `${JSON.stringify({ bosses, skills, battleSkills }, null, 2)}\n`);
fs.writeFileSync(path.join(root, "functions/raidMechanics.js"), serverModule("js/raidMechanics.js", "createRaidMechanics"));
fs.writeFileSync(path.join(root, "functions/raidTurnActions.js"), serverModule("js/raidTurnActions.js", "createRaidTurnActions"));
console.log(`Generated server raid modules (${bosses.length} bosses, ${Object.keys(skills).length} skills).`);
