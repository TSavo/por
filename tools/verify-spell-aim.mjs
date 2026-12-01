import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { makeSpellAimFixture } from "./acceptance/spell-info-fixture.mjs";
import { loadParty } from "./acceptance/party.mjs";

for (const [spellId, spellName] of [[21, "Sleep"], [34, "Stinking Cloud"], [47, "Fireball"], [51, "Lightning Bolt"]]) {
const folder = makeSpellAimFixture(spellId);
const game = await loadParty({ seconds: 600 }, folder, "B");
try {
  await game.send(":presentation enhanced");
  await game.press("up");
  if (/Locked/.test(game.menu())) await game.press("b");
  await game.startFight("enter");
  let observed = false;
  for (let turn = 0; turn < 20; turn++) {
    if (/^Aim:/.test(game.menu())) {
      observed = true;
      assert.equal(game.frame.spellPreview?.spell.id, spellId);
      assert.ok(game.frame.spellPreview.cells.length);
      assert.ok(game.frame.spellPreview.targets.length);
      await game.press("m");
      assert.equal(game.frame.spellPreview?.spell.id, spellId);
      await game.press("right");
      assert.ok(game.frame.spellPreview.cells.length);
      console.log(`${spellName}: actual targeting and manual cursor show native affected cells and creature counts.`);
      break;
    }
    if (/Cast/.test(game.menu()) && game.fighting()) await game.press("c");
    else if (/Choose Spell: Cast/.test(game.menu())) {
      await game.selectLine(new RegExp(`^${spellName}$`));
      await game.press("enter");
    } else if (game.fighting()) {
      await game.press("d");
      if (/Guard/.test(game.menu())) await game.press("g");
    } else if (/Guard/.test(game.menu())) await game.press("g");
    else if (/Continue Battle/.test(game.menu())) break;
    else await game.press("enter", undefined, "", { mayChangeNothing: true });
  }
  assert.equal(observed, true, "The replay must reach native spell targeting.");
} finally {
  game.close();
  rmSync(folder, { recursive: true, force: true });
}
}
