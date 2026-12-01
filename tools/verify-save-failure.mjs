// node tools/verify-save-failure.mjs   (npm run verify:save-catalog)
//
// A save the store cannot write (#402): slot E's record cannot be replaced (here a folder stands where
// E.json would go, as a full or read-only disk refuses a write). Saving to E from Camp reports the
// failure and tells the player on the status line, the game goes on at its own prompt, slot H is
// untouched, and a save to another slot then works.
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exploring, startGame } from "./acceptance/harness.mjs";
import { campMenu } from "./acceptance/party-care.mjs";

const saves = mkdtempSync(join(tmpdir(), "por-save-failure-"));
cpSync("qa/fixtures/walk-grishnak-inn/after/H.json", join(saves, "H.json"));
mkdirSync(join(saves, "E.json"));
const slotH = readFileSync(join(saves, "H.json"), "utf8");
const game = await startGame({ seconds: 400, pregen: false, saves });
try {
  await game.press("l", /Load Which Game: [A-J]/);
  await game.press("h", exploring);
  await game.press("e", campMenu);
  await game.press("s", /Save Which Game/);
  await game.press("e", /Quit TO DOS Yes No/i);
  await new Promise((resolve) => setTimeout(resolve, 300));
  const failed = game.reported().split("\n").filter((line) => line.startsWith("POR_SAVE_FAILED"));
  assert.equal(failed.length, 1, `the failed write is reported: ${failed.join("; ")}`);
  assert.match(failed[0], /^POR_SAVE_FAILED E /);
  assert.ok(statSync(join(saves, "E.json")).isDirectory(), "nothing was written in E's place");
  await game.press("n", campMenu, "the game goes on at its own prompt");
  assert.equal(readFileSync(join(saves, "H.json"), "utf8"), slotH, "slot H is untouched");
  console.log(`verified a save that cannot be written is reported (${failed[0]}) and the game goes on`);
  await game.press("s", /Save Which Game/);
  await game.press("d", /Quit TO DOS Yes No/i);
  await game.press("n", campMenu);
  assert.ok(JSON.parse(readFileSync(join(saves, "D.json"), "utf8")).data, "a save to another slot works");
  console.log("verified a save to another slot then works");
} finally {
  game.close();
  rmSync(saves, { recursive: true, force: true });
}
console.log("done");
