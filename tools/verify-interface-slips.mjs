// node tools/verify-interface-slips.mjs   (npm run verify:interface-slips)
//
// The original's interface slips (#535), each reproduced in the port first, then fixed in Enhanced only.
// 1. Escape at an appraised gem's "You can : Sell Keep" sells it. From qa/fixtures/sokal-reinforcement-
//    armorer (slot D, at the New Phlan armorer) with two gems each: in Classic, Escape adds the gem's
//    price to the money, as S does; in Enhanced, Escape keeps it (the gem becomes an item, the money is
//    unchanged), and S still sells.
// 2. Stack names: the game draws "5 Dart +1s" (spell-aim fixture, five darts +1 each); Enhanced draws
//    "5 Darts +1" over the same cells (tools/translate-text.mjs stackNameRuns), the item untouched.
// Checked and not in the port: Delete and the function keys never reach the game (the runner takes only
// letters, digits and named keys); a letter at "press <enter>/<return> to continue" does nothing there.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeSpellAimFixture } from "./acceptance/spell-info-fixture.mjs";
import { loadParty } from "./acceptance/party.mjs";
import { translateScreen } from "./translate-text.mjs";

const pass = (what) => console.log(`ok   ${what}`);

async function appraise(presentation, answer) {
  const folder = mkdtempSync(join(tmpdir(), "por-slips-"));
  const saved = JSON.parse(readFileSync(new URL("../qa/fixtures/sokal-reinforcement-armorer/D.json", import.meta.url)));
  for (const key of Object.keys(saved.party).filter((name) => name.endsWith(".SAV"))) {
    const record = Buffer.from(saved.party[key], "base64");
    record.writeUInt16LE(2, 0x92);
    saved.party[key] = record.toString("base64");
  }
  writeFileSync(join(folder, "D.json"), JSON.stringify(saved));
  const game = await loadParty({ seconds: 900 }, folder, "D");
  try {
    await game.send(`:presentation ${presentation}`);
    // Out of the armorer's doorway and back in: the shop asks.
    for (const key of ["right", "right", "up", "left", "left", "up"]) await game.press(key);
    await game.press("y", /Buy View Pool Appraise Exit\s*$/);
    await game.press("a", /Appraise : Gems Jewelry Exit\s*$/);
    await game.press("g", /You can : Sell Keep\s*$/);
    await game.press(answer);
    await game.press("e");
    await game.press("v");
    const platinum = Number(/Platinum (\d+)/.exec(game.text())?.[1]);
    await game.press("i");
    const gemItem = /\bGem\b/.test(game.text().replace(/Gems \d+/, ""));
    return { platinum, gemItem };
  } finally { game.close(); rmSync(folder, { recursive: true, force: true }); }
}

const classicEscape = await appraise("classic", "escape");
const classicSell = await appraise("classic", "s");
assert.deepEqual(classicEscape, classicSell, "Classic: Escape sells, as S does");
assert.ok(!classicEscape.gemItem);
pass(`Classic: Escape at Sell Keep sold the gem (platinum ${classicEscape.platinum})`);
const enhancedEscape = await appraise("enhanced", "escape");
const enhancedKeep = await appraise("enhanced", "k");
const enhancedSell = await appraise("enhanced", "s");
assert.deepEqual(enhancedEscape, enhancedKeep, "Enhanced: Escape keeps, as K does");
assert.ok(enhancedEscape.gemItem && enhancedEscape.platinum < enhancedSell.platinum);
assert.deepEqual(enhancedSell, classicSell, "Enhanced: S still sells, for the same money");
pass(`Enhanced: Escape kept the gem (platinum ${enhancedEscape.platinum}); S still sells (${enhancedSell.platinum})`);

const folder = makeSpellAimFixture();
const saved = JSON.parse(readFileSync(join(folder, "B.json")));
const rows = JSON.parse(readFileSync(new URL("../game/content/items.json", import.meta.url))).records.flatMap((record) => record.rows)
  .map((hex) => Buffer.from(hex, "hex")).filter((row) => row.length === 63);
const dart = Buffer.from(rows.find((row) => row[0x2e] === 9));
dart[0x30] = 0xa2; dart[0x32] = 1; dart[0x39] = 5; dart[0x34] = 0;
for (const key of Object.keys(saved.party).filter((name) => name.endsWith(".SAV"))) saved.party[key.replace(/\.SAV$/, ".ITM")] = dart.toString("base64");
writeFileSync(join(folder, "B.json"), JSON.stringify(saved));
const game = await loadParty({ seconds: 600 }, folder, "B");
try {
  await game.send(":presentation enhanced");
  await game.press("v");
  await game.press("i");
  assert.match(game.text(), /5 Dart \+1s/, "the game's own name");
  const drawn = translateScreen(game.frame.text, undefined, { stackNames: true }).runs.map((run) => run.text);
  assert.ok(drawn.includes("5 Darts +1"), `Enhanced draws ${drawn}`);
  pass("the game names the stack \"5 Dart +1s\"; Enhanced draws \"5 Darts +1\" on the same cells");
} finally { game.close(); rmSync(folder, { recursive: true, force: true }); }
console.log("Verified the interface slips.");
