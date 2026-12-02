// node tools/verify-typed-answers.mjs   (npm run verify:typed-answers)
//
// Typed-answer reminders (#528). qa/fixtures/slums-potion-booth-attack slot G: the party has taken Ohlo's
// errand ("SPEAK MY NAME, OHLO", journal entry commission-ohlo) and walks to the Rope Guild booth. At
// Speak, the game asks "WHAT DO YOU SAY?" and waits for a typed word. With the setting on (Enhanced),
// the frame carries OHLO and how the party was told it; with it off, in Classic, or from a copy of the
// save whose journal lacks Ohlo's errand, it carries nothing. Typing the word goes through the game's
// own check: the merchant hands over the package either way.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadParty } from "./acceptance/party.mjs";

const fixture = fileURLToPath(new URL("../qa/fixtures/slums-potion-booth-attack/", import.meta.url));
async function atBooth(saves, words) {
  const game = await loadParty({ seconds: 600 }, saves, "G");
  await game.walk("EENEES");
  await game.face("E");
  await game.press("up");
  await game.send(`${words === undefined ? ":presentation classic" : ":presentation enhanced"}|:options ${words ?? ""}|s`);
  await game.settle({ until: /WHAT DO YOU SAY\?/ });
  return game;
}
async function answer(game) {
  for (const letter of "ohlo") await game.press(letter, undefined, "", { mayChangeNothing: true });
  await game.press("enter");
  for (let presses = 0; presses < 4 && !game.printed.some((said) => /RETURNS WITH A PACKAGE/.test(said)); presses++) await game.press("enter", undefined, "", { mayChangeNothing: true });
  assert.ok(game.printed.some((said) => /RETURNS WITH A PACKAGE/.test(said)), "the game's own check took the word");
}

for (const [label, words, expected] of [["Classic", undefined, undefined], ["Enhanced, setting off", "", undefined],
  ["Enhanced, setting on", "typed-answers", [{ word: "OHLO", told: "Ohlo told you to speak his name" }]]]) {
  const game = await atBooth(fixture, words);
  try {
    assert.deepEqual(game.frame.typedAnswers, expected, label);
    console.log(`${label}: ${JSON.stringify(game.frame.typedAnswers ?? null)}`);
    await answer(game);
  } finally { game.close(); }
}

// Never early: the same save with Ohlo's errand taken out of its journal shows nothing.
const copy = mkdtempSync(join(tmpdir(), "por-typed-answers-"));
try {
  cpSync(fixture, copy, { recursive: true });
  const save = JSON.parse(readFileSync(join(copy, "G.json"), "utf8"));
  save.leads = save.leads.filter(({ id }) => id !== "commission-ohlo");
  writeFileSync(join(copy, "G.json"), JSON.stringify(save));
  const game = await atBooth(copy, "typed-answers");
  try {
    assert.equal(game.frame.typedAnswers, undefined, "not told: no reminder");
    console.log("Not told (journal without Ohlo's errand): null");
  } finally { game.close(); }
} finally { rmSync(copy, { recursive: true, force: true }); }
console.log("Verified typed-answer reminders.");
