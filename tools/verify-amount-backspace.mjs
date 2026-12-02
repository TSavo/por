// node tools/verify-amount-backspace.mjs   (part of npm run verify:interface-slips)
//
// The original's slip (#535): Backspace in an amount leaves the erased digit on screen. From
// qa/fixtures/sokal-reinforcement-armorer (slot D), Alda trades platinum to Brin: 3, 5, Backspace.
// Classic shows "35" (the original), Enhanced shows "3"; both trade 3, so the rule is the game's.
// A second case types 1, 2, Backspace, Backspace, 7 and must trade 7 with "7" on screen in both.
import assert from "node:assert/strict";
import { loadParty } from "./acceptance/party.mjs";

const fixture = new URL("../qa/fixtures/sokal-reinforcement-armorer", import.meta.url).pathname;
const prompt = () => /How much Platinum will you trade\? ?(\d*)\s*$/;
const platinum = (text) => Number(/Platinum (\d+)/.exec(text)?.[1]);

async function trade(presentation, keys) {
  const game = await loadParty({ seconds: 600 }, fixture, "D");
  try {
    await game.send(`:presentation ${presentation}`);
    await game.press("v", /View:Items Trade Drop Exit\s*$/);
    await game.press("t", /Trade to\? Select Exit\s*$/);
    await game.press("end");
    await game.press("s", /Select type of coin Exit\s*$/);
    await game.press("end"); // Jewelry, then Platinum (the sheet draws many rows white, so no selectLine)
    await game.press("enter", prompt());
    const shown = [];
    for (const key of keys) {
      await game.press(key, prompt(), "", { mayChangeNothing: key === "backspace" });
      shown.push(prompt().exec(game.text())[1]);
    }
    await game.press("enter", /Select type of coin Exit\s*$/);
    for (const key of ["e", "e", "e"]) await game.press(key);
    await game.press("end");
    await game.press("v", /View:Items/);
    return { shown, brin: platinum(game.text()) };
  } finally { game.close(); }
}

for (const [keys, classicShows, enhancedShows, traded] of [
  [["3", "5", "backspace"], ["3", "35", "35"], ["3", "35", "3"], 3],
  [["1", "2", "backspace", "backspace", "7"], ["1", "12", "12", "1", "7"], ["1", "12", "1", "", "7"], 7],
]) {
  const classic = await trade("classic", keys);
  const enhanced = await trade("enhanced", keys);
  assert.deepEqual(classic.shown, classicShows, "Classic shows the original's screen");
  assert.deepEqual(enhanced.shown, enhancedShows, "Enhanced blanks the erased digits");
  assert.equal(enhanced.brin, classic.brin, "the same platinum changes hands");
  assert.equal(classic.brin, 39 + traded);
  console.log(`ok   ${keys.join(" ")}: Classic shows ${classicShows.at(-1) || "nothing"}, Enhanced ${enhancedShows.at(-1) || "nothing"}; both trade ${traded}`);
}
console.log("Verified Backspace in amounts.");
