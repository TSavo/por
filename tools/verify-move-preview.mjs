// Combat movement preview (#408), at the runner, in a real fight from the spell-aim fixture: at a party
// member's Move, the frame lists the squares the native step rules let it reach this turn, and every
// step the game then takes lands on one of them. Opening Move and walking never consult the preview.
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { makeSpellAimFixture } from "./acceptance/spell-info-fixture.mjs";
import { loadParty } from "./acceptance/party.mjs";

const folder = makeSpellAimFixture(21);
const game = await loadParty({ seconds: 600 }, folder, "B");
const directions = ["up", "pageup", "right", "pagedown", "down", "end", "left", "home"];
try {
  await game.send(":presentation enhanced");
  await game.press("up");
  if (/Locked/.test(game.menu())) await game.press("b");
  await game.startFight("enter");
  let observed = false;
  for (let turn = 0; turn < 30 && !observed; turn++) {
    const preview = game.frame.movePreview;
    if (preview) {
      observed = true;
      assert.ok(preview.cells.length > 0, "a combatant with moves left can reach some square");
      const reachable = new Set(preview.cells.map(([x, y]) => `${x},${y}`));
      console.log(`Move: ${preview.cells.length} squares reachable with ${preview.moves} half-moves`);
      // Walk: each step the game takes must land on a previewed square.
      let steps = 0;
      for (let attempt = 0; attempt < 16 && game.frame.movePreview; attempt++) {
        const before = game.frame.movePreview;
        const key = directions[attempt % 8];
        await game.press(key, undefined, "", { mayChangeNothing: true });
        const after = game.frame.movePreview;
        if (!after) break;
        const moved = after.from[0] !== before.from[0] || after.from[1] !== before.from[1];
        if (moved) {
          steps++;
          assert.ok(reachable.has(`${after.from[0]},${after.from[1]}`), `the step to ${after.from} was previewed`);
          assert.ok(before.cells.some(([x, y]) => x === after.from[0] && y === after.from[1]), "and previewed from the square before it");
          const diagonal = after.from[0] !== before.from[0] && after.from[1] !== before.from[1];
          assert.equal(after.moves, before.moves - (diagonal ? 3 : 2), "a step costs 2 half-moves, 3 on a diagonal");
          // What is still reachable lies inside what was reachable at the start.
          assert.ok(after.cells.every(([x, y]) => reachable.has(`${x},${y}`) || x === preview.from[0] && y === preview.from[1]));
        }
      }
      console.log(`Walked ${steps} steps inside the preview`);
      break;
    }
    if (game.fighting() && /Move/.test(game.menu())) await game.press("m");
    else if (game.fighting()) await game.press("d");
    else if (/Guard/.test(game.menu())) await game.press("g");
    else if (/Continue Battle/.test(game.menu())) break;
    else await game.press("enter", undefined, "", { mayChangeNothing: true });
  }
  assert.equal(observed, true, "The fight must reach a party member's Move.");
} finally {
  game.close();
  rmSync(folder, { recursive: true, force: true });
}
