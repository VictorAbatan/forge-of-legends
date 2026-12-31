// Copies the chat duel skill catalogue into the Cloud Functions runtime.
// Run: node tools/gen-duel-skills.cjs
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'js/duel.js'), 'utf8').replace(/\r\n/g, '\n');
const marker = 'const SKILL_DATA = ';
const start = source.indexOf(marker);
if (start < 0) throw new Error('SKILL_DATA was not found in js/duel.js');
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
  else if (ch === '}' && --depth === 0) { end = i + 1; break; }
}
if (end < 0) throw new Error('Could not parse SKILL_DATA in js/duel.js');
const object = source.slice(open, end);
const output = `"use strict";
// GENERATED from js/duel.js by tools/gen-duel-skills.cjs.
module.exports = ${object};
`;
fs.writeFileSync(path.join(root, 'functions/duelSkills.js'), output);
