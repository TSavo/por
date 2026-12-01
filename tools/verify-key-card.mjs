// node tools/verify-key-card.mjs   (npm run verify:key-card)
//
// The key card (#516) cannot drift from the page: every key tools/play.js binds (event.key, its lower
// case, event.code) must be listed in some table of tools/key-card.mjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { keyCard } from "./key-card.mjs";

const page = readFileSync(new URL("./play.js", import.meta.url), "utf8");
const bound = new Set();
for (const [, key] of page.matchAll(/event\.key(?:\.toLowerCase\(\))? [!=]== "([^"]+)"/g)) bound.add(key);
for (const [, letter] of page.matchAll(/event\.code === "Key([A-Z])"/g)) bound.add(letter);
const names = { " ": "Space", ArrowLeft: "Left", ArrowRight: "Right", ArrowUp: "Up", ArrowDown: "Down" };
const listed = new Set(keyCard.flatMap(({ keys }) => keys.flatMap(([key]) => key.split(/[\s/+]+/))).map((key) => key.toLowerCase()));
// A modifier on its own is no binding.
bound.delete("Shift");
const missing = [...bound].map((key) => names[key] ?? key).filter((key) => !listed.has(key.toLowerCase()));
assert.deepEqual(missing, [], `keys bound in tools/play.js with no line in tools/key-card.mjs: ${missing.join(", ")}`);
console.log(`Every one of the ${bound.size} keys tools/play.js binds has a line in the key card.`);
