// Autosaves (#402 stage 3), at the runner, with Autosave on: loading slot A and walking from the inn into
// the Slums keeps one autosave among A's copies, at the first exploring prompt in the Slums, and none
// on the way (New Phlan is where the party loaded). The slot's own save is untouched. Restore puts the
// autosave in A, and loading A then puts the party in the Slums, where the autosave was made. Starting a
// fight keeps one more, from the prompt before it, and it loads back to that prompt.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exploring, startGame } from "./acceptance/harness.mjs";
import { guidePartyFixture, innToSlums } from "./acceptance/party.mjs";
import { campMenu } from "./acceptance/party-care.mjs";
import { makeSpellAimFixture } from "./acceptance/spell-info-fixture.mjs";

const saves = mkdtempSync(join(tmpdir(), "por-autosave-"));
for (const file of readdirSync(guidePartyFixture).filter((name) => name.endsWith(".json"))) cpSync(join(guidePartyFixture, file), join(saves, file));
const slotA = () => JSON.parse(readFileSync(join(saves, "A.json"), "utf8"));
const original = slotA();
const reports = (game) => game.reported().split("\n").filter((line) => line.startsWith("POR_AUTOSAVE") && !line.startsWith("POR_AUTOSAVE_STATE"));
// Each autosave leaves the live game's memory (dice, clock, dispatch state) and registers as they were.
const states = (game) => game.reported().split("\n").filter((line) => line.startsWith("POR_AUTOSAVE_STATE"));

let game = await startGame({ seconds: 500, pregen: false, saves, env: { POR_AUTOSAVE: "on", POR_TRACE_AUTOSAVE: "1" } });
let slums;
try {
  await game.send(":presentation enhanced");
  await game.press("l", /Load Which Game: [A-J]/);
  await game.press("a", exploring);
  await innToSlums(game);
  for (let presses = 0; presses < 8 && !exploring.test(game.text()); presses++) await game.press("enter", undefined, "", { mayChangeNothing: true });
  assert.match(game.text(), exploring, "the party is exploring the Slums");
  await new Promise((resolve) => setTimeout(resolve, 300));
  const made = reports(game);
  assert.equal(made.length, 1, `one autosave, at the Slums' first prompt, none in New Phlan on the way: ${made.join("; ")}`);
  assert.match(made[0], /^POR_AUTOSAVE kept A block \d+$/);
  assert.deepEqual(states(game), ["POR_AUTOSAVE_STATE unchanged"], "the autosave left the live game as it was");
  // Where the game holds the party: Encamp and Exit redraw the view (the arrival prompt still shows the
  // square the party stepped from).
  await game.press("e", campMenu);
  await game.press("e", exploring);
  slums = game.text();
  const record = slotA();
  assert.equal(record.data, original.data, "the slot's own save is untouched");
  assert.equal(record.copies?.length, 1);
  assert.equal(record.copies[0].auto, true, "the copy is marked as an autosave");
  assert.equal(record.copies[0].place?.area, 20, "its place is the Slums (area 20), not the district the party left");
  console.log(`verified one autosave on entering the Slums (${made[0]}), the slot's save untouched`);
} finally {
  game.close();
}

game = await startGame({ seconds: 300, pregen: false, saves });
try {
  await game.press("l", /Load Which Game: [A-J]/);
  assert.equal(await game.send(":restore-copy A 0"), true, "Restore on the autosave");
  await game.press("a", exploring, "slot A loads");
  // The square, facing, time and party; the Slums' arrival text was on screen only as it was made.
  const where = (text) => text.replace(/ YOU HAVE ENTERED[^]*?(?= Area Cast)/, "");
  assert.equal(where(game.text()), where(slums), "the party is where the autosave was made");
  console.log("verified Restore puts the autosave in the slot and it loads where it was made");
} finally {
  game.close();
  rmSync(saves, { recursive: true, force: true });
}

// Before a fight: the Slums fixture's slot B stands before a set fight. Starting it keeps one autosave,
// made from the prompt before the step that began it, and that autosave loads back to that prompt.
const fight = makeSpellAimFixture(21);
game = await startGame({ seconds: 500, pregen: false, saves: fight, env: { POR_AUTOSAVE: "on", POR_TRACE_AUTOSAVE: "1" } });
let before;
try {
  await game.send(":presentation enhanced");
  await game.press("l", /Load Which Game: [A-J]/);
  await game.press("b", exploring);
  before = game.text();
  await game.press("up");
  if (/Locked/.test(game.menu())) await game.press("b");
  await game.startFight("enter");
  await new Promise((resolve) => setTimeout(resolve, 300));
  const made = reports(game);
  assert.deepEqual(made.map((line) => line.replace(/block \d+/, "block N")), ["POR_AUTOSAVE kept B block N before a fight"], "one autosave as the fight starts");
  for (let turn = 0; turn < 3 && game.fighting(); turn++) await game.press(/Move/.test(game.menu()) ? "g" : "enter", undefined, "", { mayChangeNothing: true });
  assert.equal(reports(game).length, 1, "and no more while it goes on");
  assert.deepEqual(states(game), ["POR_AUTOSAVE_STATE unchanged"], "the fight's autosave left the live game as it was");
  console.log(`verified one autosave as a fight starts (${made[0]})`);
} finally {
  game.close();
}
game = await startGame({ seconds: 300, pregen: false, saves: fight });
try {
  await game.press("l", /Load Which Game: [A-J]/);
  const record = JSON.parse(readFileSync(join(fight, "B.json"), "utf8"));
  assert.equal(record.copies.find((copy) => copy.auto)?.fight, true, "marked as made before a fight");
  assert.equal(await game.send(`:restore-copy B ${record.copies.findIndex((copy) => copy.auto)}`), true);
  await game.press("b", exploring, "slot B loads");
  assert.equal(game.text(), before, "the party is back at the prompt before the fight");
  console.log("verified the fight's autosave loads back to the prompt before it");
} finally {
  game.close();
  rmSync(fight, { recursive: true, force: true });
}
console.log("done");
