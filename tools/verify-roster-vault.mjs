// node tools/verify-roster-vault.mjs   (npm run verify:roster-library)
//
// The roster as the party's vault (#400, Sir's choice, 2026-12-01): the original's own storage, with
// Enhanced only showing what a stored character carries. At the runner, with the game's own menus:
// a new campaign's party is saved in camp (slot A); BROTHER SEAN is removed at the training hall, and
// the roster holds his items and his record (money included) exactly as slot A had them; the library
// lists what he carries; in another campaign, Add brings him back, and a save there (slot B) holds the
// same item bytes and money. Nothing is created or lost on the way.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addReadyMadeParty, beginAdventuring, exploring, startGame } from "./acceptance/harness.mjs";
import { breakCamp, makeCamp } from "./acceptance/party-care.mjs";

const who = "BROTHER SEAN";
const saves = mkdtempSync(join(tmpdir(), "por-roster-vault-"));
const nameOf = (bytes) => bytes.subarray(1, 1 + bytes[0]).toString("latin1").trim();
/** His record and items in a saved slot's party. */
function inSlot(letter) {
  const party = JSON.parse(readFileSync(join(saves, `${letter}.json`), "utf8")).party;
  const record = Object.keys(party).find((key) => key.endsWith(".SAV") && nameOf(Buffer.from(party[key], "base64")) === who);
  assert.ok(record, `${who} is in slot ${letter}'s party`);
  const items = party[record.replace(/\.SAV$/, ".ITM")];
  return { record: Buffer.from(party[record], "base64"), items: items ? Buffer.from(items, "base64") : Buffer.alloc(0) };
}
/** The items' own bytes: each record without its link to the next (+0x2a, a far pointer into memory). */
const properties = (items) => { const copy = Buffer.from(items); for (let at = 0; at + 63 <= copy.length; at += 63) copy.fill(0, at + 0x2a, at + 0x2e); return copy; };
/** The record's bytes that differ, as offsets (none: the record, money and all, is the same). */
const differ = (a, b) => Array.from({ length: Math.min(a.length, b.length) }, (_, at) => at).filter((at) => a[at] !== b[at]).map((at) => `${at.toString(16)}:${b[at]}>${a[at]}`);
async function saveInCamp(game, letter) {
  await makeCamp(game);
  await game.press("s", /Save Which Game/);
  await game.press(letter, /Quit TO DOS Yes No/i);
  await game.press("n");
  await breakCamp(game);
}

let before;
let game = await startGame({ saves, seconds: 400 });
try {
  await game.send(":presentation enhanced");
  await addReadyMadeParty(game);
  await beginAdventuring(game);
  await saveInCamp(game, "a");
  before = inSlot("A");
  assert.ok(before.items.length > 0 && before.items.length % 63 === 0, `${who} carries items: ${before.items.length} bytes`);
  // The training hall, past the Temple of Sune (as tools/verify-record-roster.mjs walks there).
  await game.walk("EN");
  await game.press("n", exploring, "No leaves the party where it stood");
  await game.walk("ENNEEEENN");
  await game.walk("E");
  await game.press("y", /Train Character/);
  await game.press("end");
  await game.highlight(who);
  await game.press("r");
  for (let presses = 0; presses < 6 && game.party().some(({ name }) => name === who); presses++) {
    await game.press(/\bYes\b/.test(game.menu()) ? "y" : "enter");
  }
  assert.ok(!game.party().some(({ name }) => name === who), `${who} left the party`);
  const roster = JSON.parse(readFileSync(join(saves, "roster.json"), "utf8")).files;
  const stem = Object.keys(roster).find((key) => key.endsWith(".CHA") && nameOf(Buffer.from(roster[key], "base64")) === who);
  assert.ok(stem, `${who} is on the roster`);
  const stored = { record: Buffer.from(roster[stem], "base64"), items: Buffer.from(roster[stem.replace(/\.CHA$/, ".ITM")] ?? "", "base64") };
  assert.deepEqual(properties(stored.items), properties(before.items), "the roster holds his items byte for byte");
  assert.deepEqual(differ(stored.record, before.record), [], "the roster holds his record, money included, byte for byte");
  console.log(`ok   removed at the training hall, ${who}'s ${before.items.length / 63} items and money are on the roster unchanged`);
} finally {
  game.close();
}

// Another campaign: Add brings him and his things back.
for (const file of ["A.json", "B.json"]) rmSync(join(saves, file), { force: true });
game = await startGame({ saves, pregen: false, seconds: 400 });
try {
  await game.send(":presentation enhanced");
  game.expect(/Add Character to Party/);
  await game.press("a", /Add a character: Add Exit/);
  const listed = game.frame.rosterLibrary?.find((entry) => entry.name === who);
  assert.ok(listed, "the library lists him");
  await game.press("a");
  await game.press("e");
  await beginAdventuring(game);
  game.expect(exploring);
  await saveInCamp(game, "b");
  const after = inSlot("B");
  assert.deepEqual(properties(after.items), properties(before.items), "slot B holds his items byte for byte, but for their links in memory");
  // Joining a party, the game rewrites its memory links (+0xc8 the items, +0x104 another far pointer) and
  // +0xbf; every other byte of the record, money included, is as it was.
  const changed = differ(after.record, before.record);
  console.log(`     record bytes rewritten on joining: ${changed.join(" ") || "none"}`);
  assert.ok(changed.every((entry) => ["bf", "c8", "c9", "ca", "cb", "104", "105", "106", "107"].includes(entry.split(":")[0])), `only links and +0xbf change: ${changed.join(" ")}`);
  console.log(`ok   added in a new campaign, ${who} carries the same ${after.items.length / 63} items and money`);
} finally {
  game.close();
  rmSync(saves, { recursive: true, force: true });
}
console.log("Verified the roster keeps a stored character's items and money exactly.");
