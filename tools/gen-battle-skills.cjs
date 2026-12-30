// Copies the canonical browser skill catalogue to the Cloud Functions runtime.
// Run: node tools/gen-battle-skills.cjs
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'js/dashboard.js'), 'utf8').replace(/\r\n/g, '\n');
const marker = 'const SKILL_DATA = ';
const start = source.indexOf(marker);
if (start < 0) throw new Error('SKILL_DATA was not found in js/dashboard.js');
const open = source.indexOf('{', start + marker.length);
let depth = 0, quote = null, escaped = false, end = -1;
for (let i = open; i < source.length; i++) {
  const ch = source[i];
  if (quote) {
    if (escaped) escaped = false;
    else if (ch === '\\') escaped = true;
    else if (ch === quote) quote = null;
    continue;
  }
  if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
  if (ch === '{') depth++;
  if (ch === '}' && --depth === 0) { end = i + 1; break; }
}
if (end < 0) throw new Error('Could not parse SKILL_DATA object');
const object = source.slice(open, end);
function extractObject(marker) {
  const at = source.indexOf(marker);
  const brace = source.indexOf('{', at + marker.length);
  if (at < 0 || brace < 0) throw new Error(`Could not find ${marker}`);
  let level = 0, q = null, esc = false;
  for (let i = brace; i < source.length; i++) {
    const ch = source[i];
    if (q) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { q = ch; continue; }
    if (ch === '{') level++;
    else if (ch === '}' && --level === 0) return source.slice(brace, i + 1);
  }
  throw new Error(`Unclosed ${marker}`);
}
const classSkills = extractObject('const BATTLE_SKILLS = ');
const skillTrees = Function(`return (${extractObject('const SKILL_TREES = ')})`)();
const SKILL_TIERS = Object.fromEntries(Object.entries(skillTrees).map(([name, tree]) => [name, {
  basic:(tree.basic || []).map(skill => skill.name),
  intermediate:(tree.intermediate || []).map(skill => skill.name),
  advanced:(tree.advanced || []).map(skill => skill.name),
}]));
const oldGeneratedPath = path.join(root, 'functions/battleSkills.js');
const oldGenerated = fs.existsSync(oldGeneratedPath) ? fs.readFileSync(oldGeneratedPath, 'utf8') : '';
const browserModulePath = path.join(root, 'js/battle-engine.js');
const browserModule = fs.existsSync(browserModulePath) ? fs.readFileSync(browserModulePath, 'utf8').replace(/\r\n/g, '\n') : '';
let applySkill;
if (browserModule.includes('export function applySkill(')) {
  const start = browserModule.indexOf('export function applySkill(');
  const end = browserModule.lastIndexOf('\n}');
  if (end < start) throw new Error('Could not parse browser applySkill');
  applySkill = browserModule.slice(start, end + 2).replace('export function applySkill(', 'function applySkill(');
} else if (oldGenerated.includes('function applySkill(')) {
  const start = oldGenerated.indexOf('function applySkill(');
  const end = oldGenerated.indexOf('\n}\nmodule.exports', start);
  if (end < 0) throw new Error('Could not parse existing generated applySkill');
  applySkill = oldGenerated.slice(start, end + 2);
} else {
  const skillStart = source.indexOf('function _applySkill(', end);
  const skillEnd = source.indexOf('\n}\n \nlet _currentBattle', skillStart);
  if (skillStart < 0 || skillEnd < 0) throw new Error('Could not locate _applySkill implementation');
  applySkill = source.slice(skillStart, skillEnd + 2)
    .replace('function _applySkill(', 'function applySkill(')
    .replace('stats, b) {', 'stats, b, char) {')
    .replaceAll('window._charData', 'char')
    .replaceAll('_charData', 'char')
    .replaceAll('_calcCritChance(', 'calcCritChance(')
    .replaceAll('_rollCrit(', 'rollCrit(')
    .replaceAll('_spawnDmgFloat(', 'void (');
}
const output = `'use strict';
// GENERATED from js/dashboard.js by tools/gen-battle-skills.cjs.
const { calcCritChance, healingReceivedMult } = require('./combatStats');
const SKILL_DATA = ${object};
const BATTLE_SKILLS = ${classSkills};
const SKILL_TIERS = ${JSON.stringify(SKILL_TIERS)};
function rollCrit(chance) { const isCrit = Math.random() < chance; return { isCrit, mult: isCrit ? 1.5 : 1.0 }; }
${applySkill}
module.exports = { SKILL_DATA, BATTLE_SKILLS, SKILL_TIERS, applySkill };
`;
fs.writeFileSync(path.join(root, 'functions/battleSkills.js'), output);
const browserOutput = `// GENERATED from js/dashboard.js and js/battle-engine.js by tools/gen-battle-skills.cjs.
import { calcCritChance, healingReceivedMult } from './combat-stats.js?v=1';
export const SKILL_DATA = ${object};
export const BATTLE_SKILLS = ${classSkills};
export const SKILL_TIERS = ${JSON.stringify(SKILL_TIERS)};
function rollCrit(chance) { const isCrit = Math.random() < chance; return { isCrit, mult: isCrit ? 1.5 : 1.0 }; }
${applySkill.replace('function applySkill(', 'export function applySkill(')}
`;
fs.writeFileSync(path.join(root, 'js/battle-engine.js'), browserOutput);
