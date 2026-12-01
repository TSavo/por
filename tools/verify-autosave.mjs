// Autosaves (#402 stage 3), at the runner, with Autosave on: loading slot A and walking from the inn into
// the Slums keeps one autosave among A's copies, at the first exploring prompt in the Slums, and none
// on the way (New Phlan is where the party loaded). The slot's own save is untouched. Restore puts the
// autosave in A, and loading A then puts the party in the Slums, where the autosave was made.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exploring, startGame } from "./acceptance/harness.mjs";
import { guidePartyFixture, innToSlums } from "./acceptance/party.mjs";
import { campMenu } from "./acceptance/party-care.mjs";

const saves = mkdtempSync(join(tmpdir(), "por-autosave-"));
for (const file of readdirSync(guidePartyFixture).filter((name) => name.endsWith(".json"))) cpSync(join(guidePartyFixture, file), join(saves, file));
const slotA = () => JSON.parse(readFileSync(join(saves, "A.json"), "utf8"));
const original = slotA();
const reports = (game) => game.reported().split("\n").filter((line) => line.startsWith("POR_AUTOSAVE"));

let game = await startGame({ seconds: 500, pregen: false, saves, env: { POR_AUTOSAVE: "on" } });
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
  // Where the game holds the party: Encamp and Exit redraw the view (the arrival prompt still shows the
  // square the party stepped from).
  await game.press("e", campMenu);
  await game.press("e", exploring);
  slums = game.text();
  const record = slotA();
  assert.equal(record.data, original.data, "the slot's own save is untouched");
  assert.equal(record.copies?.length, 1);
  assert.equal(record.copies[0].auto, true, "the copy is marked as an autosave");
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
console.log("done");
