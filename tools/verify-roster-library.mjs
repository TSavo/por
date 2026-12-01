// node tools/verify-roster-library.mjs   (npm run verify:roster-library)
//
// The roster library (#404, first part) at the runner. At the game's own Add list, Enhanced sends the
// roster's characters: name, race, levels and their native files byte for byte, exactly the roster
// files the game itself reads. Classic sends nothing. Removing a character from the party writes it to
// the roster; the library then says when, and which release wrote it. Nothing is written by looking.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { startGame } from "./acceptance/harness.mjs";

const game = await startGame({ pregen: true });
try {
  await game.press("a", /Add a character: Add Exit/);
  assert.equal(game.frame.rosterLibrary, undefined, "Classic: no library");
  await game.press("e");
  await game.send(":presentation enhanced");
  await game.press("a", /Add a character: Add Exit/);
  const library = game.frame.rosterLibrary;
  assert.ok(library?.length >= 6, `Enhanced: the roster is listed: ${JSON.stringify(library?.map((entry) => entry.name))}`);
  const listed = game.text().split(" Add a character")[0].replace(/\*/g, "").trim().split(/\s+/);
  assert.deepEqual(library.map((entry) => entry.name.split(" ")[0]), listed, "in the game's own order");
  for (const entry of library) {
    const record = Buffer.from(entry.files[`${entry.file}.CHA`], "base64");
    assert.equal(record.subarray(1, 1 + record[0]).toString("latin1").trim(), entry.name, "the name is the record's own");
    assert.equal(entry.race, record[0x2e]);
    assert.deepEqual(entry.levels, [...record.subarray(0x96, 0x9e)]);
    assert.equal(entry.savedAt, undefined, "the ready-made roster was not written here");
  }
  console.log(`ok   Enhanced lists the ${library.length} roster characters with their native files`);
  const before = JSON.stringify(readdirSync(game.saves).sort());
  await game.press("e");
  assert.equal(JSON.stringify(readdirSync(game.saves).sort()), before, "looking writes nothing");
  // Add the first character, then Remove it: the game writes it to the roster.
  await game.press("a", /Add a character: Add Exit/);
  await game.press("a");
  await game.press("e");
  const menu = game.text();
  assert.match(menu, /Remove Character/i, menu);
  await game.press("r");
  for (let i = 0; i < 4 && !/Add Character to Party/.test(game.text()); i++) {
    if (/Remove|Yes|No/.test(game.menu())) await game.press(/Yes/.test(game.menu()) ? "y" : "r");
    else await game.press("enter");
  }
  await game.press("a", /Add a character: Add Exit/);
  const written = game.frame.rosterLibrary.filter((entry) => entry.savedAt);
  assert.equal(written.length, 1, `the removed character carries when it was written: ${JSON.stringify(game.frame.rosterLibrary.map(({ name, savedAt, version }) => [name, savedAt, version]))}`);
  assert.match(written[0].version, /^1\.[03]$/);
  const roster = JSON.parse(readFileSync(join(game.saves, "roster.json"), "utf8"));
  assert.equal(roster.provenance[`SAVE\\${written[0].file}.CHA`].savedAt, written[0].savedAt, "and it is kept with the roster");
  assert.equal(roster.files[`SAVE\\${written[0].file}.CHA`], written[0].files[`${written[0].file}.CHA`], "the library's bytes are the roster's");
  console.log(`ok   ${written[0].name}, removed to the roster, shows when (${new Date(written[0].savedAt).toISOString()}) and by ${written[0].version}`);
} finally {
  game.close();
}
console.log("Verified the roster library against the game's own roster files.");
