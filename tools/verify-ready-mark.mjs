// node tools/verify-ready-mark.mjs   (npm run verify:ready-mark)
//
// Characters ready to train (#522) at the runner, from qa/fixtures/walk-grishnak-inn (slot H), where
// AELAR has 2,225 experience and the fighter table's level 2 is 2,001. In Enhanced the frame names the
// members the trainer would train now, the same test the View sheet's "ready to train" uses, and the page
// colours those names on the party list, apart from the highlighted one. Classic frames name nobody. Only the
// page's colours change: the frame's text is the game's own.
import assert from "node:assert/strict";
import { loadParty } from "./acceptance/party.mjs";
import { readyCells } from "./ready-mark.mjs";

const game = await loadParty({ seconds: 400 }, "qa/fixtures/walk-grishnak-inn/after", "H");
try {
  const classic = game.frame;
  assert.equal(classic.readyToTrain, undefined, "Classic (no presentation told): nobody is marked");
  await game.send(":presentation enhanced");
  // The next prompt is the first one the runner reads in Enhanced.
  await game.press("v", /VIEW:/i);
  await game.press("e");
  const ready = game.frame.readyToTrain ?? [];
  assert.ok(ready.includes("AELAR"), `AELAR is ready to train: ${JSON.stringify(ready)}`);
  // On the View sheet the same members read "ready to train".
  const names = game.party().map(({ name }) => name);
  for (let index = 0; index < names.length; index++) {
    await game.press("v", /VIEW:/i);
    const shown = names.find((name) => new RegExp(`^\\s*${name}\\b`, "m").test(game.text()));
    const line = game.frame.characterProgress?.classes?.some(({ ready }) => ready);
    assert.equal(Boolean(line), ready.includes(shown), `${shown}: the party list mark and the sheet agree`);
    await game.press("e");
    await game.press("end");
  }
  // The cells the page colours: the ready names on the party list, never the highlighted member's.
  for (let presses = 0; presses < names.length; presses++) {
    const cells = readyCells(game.frame.text, ready);
    const highlighted = game.frame.text.filter(([, , colour]) => colour === 15).map(([cell]) => cell);
    assert.ok(!highlighted.some((cell) => cells.has(cell)), "the highlight is the game's own");
    const marked = [...cells].map((cell) => String.fromCharCode(game.frame.text.find(([at]) => at === cell)[1])).join("");
    if (cells.size) console.log(`Party list: ${marked} drawn in magenta`);
    await game.press("end");
  }
  console.log(`Ready to train: ${ready.join(", ")}; the sheet agrees for all ${names.length} members.`);
} finally {
  game.close();
}
