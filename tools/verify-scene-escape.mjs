// node tools/verify-scene-escape.mjs   (part of npm run verify:interface-slips)
//
// The original's slip (#535): Escape in a scene's list of choices (script VERTICAL MENU) picks the
// highlighted choice. From qa/fixtures/podal-auction (slot I), the auction's "Make a bid / Wait for
// winner / Try to leave" with Wait for winner highlighted: in Classic, Escape waits for the winner, as
// Enter does; in Enhanced, Escape leaves the list up, and Enter then makes the same choice.
import assert from "node:assert/strict";
import { loadParty } from "./acceptance/party.mjs";

const fixture = new URL("../qa/fixtures/podal-auction", import.meta.url).pathname;
const list = /MAKE A BID[\s\S]*WAIT FOR WINNER[\s\S]*TRY TO LEAVE\s*$/;

async function auction(presentation, keys) {
  const game = await loadParty({ seconds: 600 }, fixture, "I");
  try {
    await game.send(`:presentation ${presentation}`);
    await game.press("up");
    for (let presses = 0; !list.test(game.text()); presses++) {
      assert.ok(presses < 8, "the auction's list of choices comes up");
      await game.press("enter");
    }
    await game.press("end", /WAIT FOR WINNER/);
    const shown = [];
    for (const key of keys) {
      await game.press(key, undefined, "", { mayChangeNothing: key === "escape" });
      shown.push(list.test(game.text()) ? "list" : game.text().trim().split(/\s+/).slice(-12, -5).join(" "));
    }
    return shown;
  } finally { game.close(); }
}

const classicEscape = await auction("classic", ["escape"]);
const classicEnter = await auction("classic", ["enter"]);
assert.deepEqual(classicEscape, classicEnter, "Classic: Escape chooses the highlighted line, as Enter does");
assert.notEqual(classicEscape[0], "list");
console.log(`ok   Classic: Escape chose Wait for winner ("${classicEscape[0]}")`);
const enhanced = await auction("enhanced", ["escape", "enter"]);
assert.equal(enhanced[0], "list", "Enhanced: Escape leaves the list up");
assert.equal(enhanced[1], classicEnter[0], "Enhanced: Enter then makes the same choice");
console.log("ok   Enhanced: Escape left the list up; Enter then chose Wait for winner");
console.log("Verified Escape in a scene's list of choices.");
