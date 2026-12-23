// Regenerates functions/combatStats.js from the browser's js/combat-stats.js, so the server
// calculates max HP / max mana / healing EXACTLY the way the client does.
// Usage (from the project root):  node tools/gen-combat-stats.js js/combat-stats.js functions/combatStats.js
const fs = require("fs");
const [src, out] = process.argv.slice(2);
if (!src || !out) { console.error("usage: node gen-combat-stats.js <js/combat-stats.js> <functions/combatStats.js>"); process.exit(1); }
let code = fs.readFileSync(src, "utf8").replace(/\r\n/g, "\n");
const names = [];
code = code.replace(/^export (const|function) (\w+)/gm, (_, kind, name) => { names.push(name); return `${kind} ${name}`; });
const header =
`"use strict";
// GENERATED FILE — do not edit by hand.
// Source: js/combat-stats.js   Regenerate: node tools/gen-combat-stats.js js/combat-stats.js functions/combatStats.js
// (CommonJS twin of the browser module, so Cloud Functions use the very same equipment tables and formulas.)
`;
fs.writeFileSync(out, header + code + `\nmodule.exports = { ${names.join(", ")} };\n`);
console.log("wrote", out, "with", names.length, "exports");