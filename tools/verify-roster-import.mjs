// node tools/verify-roster-import.mjs   (npm run verify:roster-library)
//
// Import to the character library (#404) at the runner. An exported character joins the roster unless
// it is already here (Sir's rule, 2026-12-01). Requires:
//   - in the campaign it was exported from, the character is refused: it is already on the roster;
//   - in another installation (an empty save folder), it joins: its files land on the roster byte for
//     byte, CHARLIST.TXT gets its name as the game's Remove writes it, the game's own Add list shows it,
//     and Add puts it in the party;
//   - importing it there a second time is refused;
//   - a character in a saved party is refused, naming the slot; a file that is no character is refused;
//   - the import is taken at the party menu only: leaving the Add list, the game writes its list from its
//     own copy (and opening it reads the file again), so an import there would be lost.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startGame } from "./acceptance/harness.mjs";

const exportOf = (entry) => JSON.stringify({ format: "por-character", version: 1, name: entry.name, file: entry.file,
  ...(entry.savedAt ? { savedAt: entry.savedAt, release: entry.version } : {}), files: entry.files });
const imports = (game) => game.reported().split("\n").filter((line) => line.startsWith("POR_ROSTER_IMPORT"));
async function toAddList(game) {
  await game.send(":presentation enhanced");
  for (let i = 0; i < 12 && !/Add Character to Party/.test(game.text()); i++) await game.press("enter");
  await game.press("a", /Add a character: Add Exit/);
}

// 1. Export a character the game itself removed to the roster.
let exported;
let game = await startGame({ pregen: true });
try {
  await toAddList(game);
  await game.press("a");
  await game.press("e");
  await game.press("r");
  for (let i = 0; i < 4 && !/Add Character to Party/.test(game.text()); i++) {
    if (/Remove|Yes|No/.test(game.menu())) await game.press(/Yes/.test(game.menu()) ? "y" : "r");
    else await game.press("enter");
  }
  await game.press("a", /Add a character: Add Exit/);
  const written = game.frame.rosterLibrary.find((entry) => entry.savedAt);
  assert.ok(written, "the removed character is on the roster");
  exported = written;
  // At the Add list nothing is taken: leaving it, the game writes its list from its own copy.
  await game.send(`:roster-import ${exportOf(exported)}`);
  assert.deepEqual(imports(game), [], "nothing is imported at the Add list");
  await game.press("e", /Add Character to Party/);
  await game.send(`:roster-import ${exportOf(exported)}`);
  assert.deepEqual(imports(game), [`POR_ROSTER_IMPORT refused ${exported.file}`], "here, it is already on the roster");
  console.log(`ok   ${exported.name} is refused where it came from: already on the roster`);
} finally {
  game.close();
}

// 2. Another installation: it joins, once.
const elsewhere = mkdtempSync(join(tmpdir(), "por-roster-import-"));
game = await startGame({ pregen: false, saves: elsewhere });
try {
  await game.send(":presentation enhanced");
  for (let i = 0; i < 12 && !/Add Character to Party/.test(game.text()); i++) await game.press("enter");
  // With an empty roster the game's Add opens no list, so the party menu takes an import too.
  await game.press("a", undefined, "", { mayChangeNothing: true });
  assert.match(game.text(), /Choose a function/, "an empty roster: Add lists nobody");
  assert.ok(Array.isArray(game.frame.rosterLibrary), "the party menu shows the library");
  await game.send(":roster-import {}");
  await game.send(`:roster-import ${exportOf(exported)}`);
  assert.deepEqual(imports(game), [`POR_ROSTER_IMPORT added ${exported.file}`], imports(game).join("; "));
  const roster = JSON.parse(readFileSync(join(elsewhere, "roster.json"), "utf8"));
  for (const [name, data] of Object.entries(exported.files)) assert.equal(roster.files[`SAVE\\${name}`], data, `${name} byte for byte`);
  assert.match(Buffer.from(roster.files["SAVE\\CHARLIST.TXT"], "base64").toString("latin1"), new RegExp(`(^|\\r\\n)${exported.file}\\r\\n$`));
  assert.ok(game.frame.rosterLibrary.some((entry) => entry.file === exported.file), "the library lists it at once");
  await game.press("a", /Add a character: Add Exit/);
  await game.press("e", /Add Character to Party/);
  assert.match(Buffer.from(JSON.parse(readFileSync(join(elsewhere, "roster.json"), "utf8")).files["SAVE\\CHARLIST.TXT"], "base64").toString("latin1"),
    new RegExp(`(^|\\r\\n)${exported.file}\\r\\n$`), "the game's own rewrite of its list keeps it");
  await game.press("a", /Add a character: Add Exit/);
  assert.match(game.text(), new RegExp(`^\\s*${exported.file}\\b`), `the game's own Add list shows it by its list name: ${game.text()}`);
  console.log(`ok   in another installation ${exported.name} joins the roster with its files, and the game lists it`);
  await game.press("e", /Add Character to Party/);
  await game.send(`:roster-import ${exportOf(exported)}`);
  assert.equal(imports(game).at(-1), `POR_ROSTER_IMPORT refused ${exported.file}`, "a second import is refused");
  await game.press("a", /Add a character: Add Exit/);
  await game.press("a");
  assert.match(game.text(), new RegExp(`\\* ${exported.file}\\b`), "Add marks it as added");
  await game.press("e", /Add Character to Party/);
  assert.ok(game.party().some(({ name }) => name === exported.name), `Add puts it in the party: ${game.text()}`);
  console.log(`ok   a second import is refused, and the game's Add puts ${exported.name} in the party`);
} finally {
  game.close();
  rmSync(elsewhere, { recursive: true, force: true });
}

// 3. A character in a saved party is refused, by slot.
const withParty = mkdtempSync(join(tmpdir(), "por-roster-import-party-"));
cpSync("qa/fixtures/guide-party-new-phlan/A.json", join(withParty, "A.json"));
const save = JSON.parse(readFileSync(join(withParty, "A.json"), "utf8"));
const record = Buffer.from(save.party[Object.keys(save.party).filter((name) => name.endsWith(".SAV")).sort()[0]], "base64");
const name = record.subarray(1, 1 + record[0]).toString("latin1").trim();
const stem = name.split(" ")[0].slice(0, 8);
game = await startGame({ pregen: false, saves: withParty });
try {
  await game.send(":presentation enhanced");
  for (let i = 0; i < 12 && !/Add Character to Party/.test(game.text()); i++) await game.press("enter");
  await game.send(`:roster-import ${exportOf({ name, file: stem, files: { [`${stem}.CHA`]: record.subarray(0, 0x11c).toString("base64") } })}`);
  assert.deepEqual(imports(game), [`POR_ROSTER_IMPORT refused ${stem}`], `${name}, in slot A's party, is refused: ${JSON.stringify(imports(game))}`);
  console.log(`ok   ${name}, in the party saved in slot A, is refused`);
} finally {
  game.close();
  rmSync(withParty, { recursive: true, force: true });
}
console.log("Verified importing characters to the roster without duplicates.");
