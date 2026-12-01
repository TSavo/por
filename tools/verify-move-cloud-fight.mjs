// node tools/verify-move-cloud-fight.mjs   (npm run verify:move-preview)
//
// Clouds in the combat movement preview (#408) in a real fight, at the runner: from the spell-aim
// fixture with every member holding Stinking Cloud, the first caster casts it at the nearest enemy
// with the game's own Aim and Target. At the next party member's Move, the preview marks the cloud's
// squares it can reach, and they are squares the cast covered.
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { makeSpellAimFixture } from "./acceptance/spell-info-fixture.mjs";
import { loadParty } from "./acceptance/party.mjs";

const folder = makeSpellAimFixture(34);
const game = await loadParty({ seconds: 600 }, folder, "B");
try {
  await game.send(":presentation enhanced");
  await game.press("up");
  if (/Locked/.test(game.menu())) await game.press("b");
  await game.startFight("enter");
  let covered, caster, clouds;
  for (let turn = 0; turn < 40 && !clouds; turn++) {
    const menu = game.menu();
    if (/^Aim:/.test(menu)) {
      covered = game.frame.spellPreview.cells.map((cell) => `${cell}`);
      caster = game.combatant?.()?.name;
      await game.press("t");
    } else if (/Choose Spell: Cast/.test(menu)) {
      await game.selectLine(/^Stinking Cloud$/);
      await game.press("enter");
    } else if (/Move View Aim/.test(menu) && game.fighting()) {
      if (!covered) { await game.press("c"); continue; }
      await game.press("m");
      const preview = game.frame.movePreview;
      if (preview?.clouds?.length) clouds = preview.clouds.map((cell) => `${cell}`);
      else { await game.press("escape", undefined, "", { mayChangeNothing: true }); await game.press("d"); if (/Guard/.test(game.menu())) await game.press("g"); }
    } else if (/Continue Battle/.test(menu)) break;
    else await game.press("enter", undefined, "", { mayChangeNothing: true });
  }
  assert.ok(covered, "a party member cast Stinking Cloud with the game's own Aim");
  assert.ok(clouds, "a later party member's Move marks cloud squares");
  for (const cell of clouds) assert.ok(covered.includes(cell), `${cell} is a square the cast covered (${covered.join(" ")})`);
  console.log(`ok   after ${caster ?? "a caster"}'s Stinking Cloud, Move marks ${clouds.length} cloud squares, all from the cast`);
} finally {
  game.close();
  rmSync(folder, { recursive: true, force: true });
}
