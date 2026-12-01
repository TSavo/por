// node tools/verify-quick-save.mjs   (npm run verify:quick-save)
//
// Quick save and quick load (#513) at the runner, from qa/fixtures/walk-grishnak-inn/after (slot H):
//   - at the exploring prompt :quick-save runs the game's own Save in a copy of memory into the quick
//     save (quick.json), and slot H's file is untouched;
//   - in a fight, or at any other prompt, it saves nothing and the message line says why;
//   - after walking on, a new game started with :quick-load at "Load Saved Game" and the game's own
//     Load of H puts the party back where the quick save was made, and a quick save made there at once
//     is the first one byte for byte (party files, and the game file up to the game's text buffers: area,
//     position, time and flags).
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exploring, startGame } from "./acceptance/harness.mjs";

const saves = mkdtempSync(join(tmpdir(), "por-quick-save-"));
cpSync(new URL("../qa/fixtures/walk-grishnak-inn/after/H.json", import.meta.url), join(saves, "H.json"));
const slotH = readFileSync(join(saves, "H.json"), "utf8");
const quickFile = () => JSON.parse(readFileSync(join(saves, "quick.json"), "utf8"));
const where = (game) => JSON.stringify(game.frame.exploration);
/** Where the game file's text buffers begin (the last menus printed), in 1.3's save block. */
const textBuffers = 0x32e0;
const record = (quick) => ({ data: quick.data, party: quick.party, name: quick.name });

async function open() {
  const game = await startGame({ seconds: 500, pregen: false, saves });
  await game.send(":presentation enhanced");
  return game;
}

let saved, first;
let game = await open();
try {
  await game.press("l", /Load Which Game: [A-J]/);
  await game.press("h", exploring);
  // Not at another prompt: Camp's menu is not where the quick save is.
  await game.press("e", /Camp:/);
  await game.send(":quick-save");
  assert.equal(game.notices?.at(-1), "Quick save: only where the party could encamp and save, outside a fight.");
  assert.throws(() => readFileSync(join(saves, "quick.json")), "nothing saved at the Camp menu");
  await game.press("e", exploring);
  saved = where(game);
  await game.send(":quick-save");
  assert.equal(game.notices?.at(-1), "Quick saved.", game.reported().split("\n").filter((line) => /QUICK/.test(line)).join("\n"));
  first = record(quickFile());
  assert.equal(readFileSync(join(saves, "H.json"), "utf8"), slotH, "slot H is untouched");
  console.log(`ok   quick saved at ${saved}; slot H untouched; refused at the Camp menu with the reason`);
  await game.walk("N");
  assert.notEqual(where(game), saved, "the party walked on");
} finally {
  game.close();
}

game = await open();
try {
  game.expect(/Load Saved Game/, "the first menu");
  await game.send(":quick-load");
  assert.equal(game.frame.quickLoadLetter, "H", "the quick save loads under H");
  await game.press("l", /Load Which Game: [A-J]/);
  await game.press("h", exploring);
  assert.equal(where(game), saved, "back where the quick save was made");
  await game.send(":quick-save");
  const again = record(quickFile());
  // The game file ends in the game's own text buffers (the last menus it printed, "Camp: 5 camping" in
  // the fixture's H): those follow what was on screen. Everything before them is the game's state.
  const state = (quick) => Buffer.from(quick.data, "base64").subarray(0, textBuffers);
  assert.deepEqual(again.party, first.party, "the party's files are the same, byte for byte");
  assert.ok(state(again).equals(state(first)), "the game's state is the same, byte for byte");
  assert.equal(again.name, first.name);
  assert.equal(readFileSync(join(saves, "H.json"), "utf8"), slotH, "slot H is still untouched");
  console.log(`ok   quick load put the party back at ${saved}; saving again gives the same party and game-state bytes`);
} finally {
  game.close();
  rmSync(saves, { recursive: true, force: true });
}
console.log("Verified quick save and quick load.");
