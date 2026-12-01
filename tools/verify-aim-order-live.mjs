// node tools/verify-aim-order-live.mjs   (npm run verify:aim-order-live)
//
// Aim at enemies first (#518) in a fight played by hand, from the spell-aim fixture. Enhanced, Aim
// opens on the nearest enemy and Next steps through the enemies alone. With the Settings row off it
// opens on the combatant itself, as the original does. Attacking that same enemy, the first way
// (Aim, Target) and the original way (Aim, Next until it, Target), draws the same dice with the same
// results and leaves the same screen.
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { makeSpellAimFixture } from "./acceptance/spell-info-fixture.mjs";
import { loadParty } from "./acceptance/party.mjs";
import { aimMenu, combatMenu } from "./acceptance/harness.mjs";

async function fight(enemiesFirst) {
  const folder = makeSpellAimFixture(21);
  const game = await loadParty({ seconds: 600, env: { POR_TRACE_DICE: "1" } }, folder, "B");
  try {
    await game.send(enemiesFirst ? ":presentation enhanced" : ":options aim-enemies|:presentation enhanced");
    await game.press("up");
    if (/Locked/.test(game.menu())) await game.press("b");
    await game.startFight("enter");
    await game.settle({ until: combatMenu });
    game.expect(combatMenu, "A party member's turn.");
    const self = game.combatant().name;
    await game.press("a", aimMenu, "A opens Aim.");
    const cycle = [];
    for (let presses = 0; presses < 40; presses++) {
      const shown = game.combatant();
      if (cycle.length && JSON.stringify(shown) === JSON.stringify(cycle[0].shown)) break;
      cycle.push({ shown, target: /\bTarget\b/.test(game.menu()) });
      await game.press("n", aimMenu, "N aims at the next combatant.");
    }
    await game.press("e", combatMenu, "E leaves Aim.");
    return { game, self, cycle, folder };
  } catch (error) { game.close(); rmSync(folder, { recursive: true, force: true }); throw error; }
}

const on = await fight(true);
const off = await fight(false);
try {
  console.log(`Enhanced, Aim for ${on.self}: ${on.cycle.map(({ shown }) => `${shown.name} (${shown.range})`).join(", ")}`);
  console.log(`Original order: ${off.cycle.map(({ shown }) => `${shown.name} (${shown.range})`).join(", ")}`);
  assert.equal(off.cycle[0].shown.range, 0, "the original Aim opens on the combatant itself");
  const enemyNames = new Set(off.cycle.filter(({ shown }) => shown.range > 0).map(({ shown }) => shown.name));
  assert.ok(on.cycle[0].shown.range > 0 && on.cycle[0].shown.name !== on.self, "Enhanced Aim opens on someone else");
  assert.ok(on.cycle.length < off.cycle.length, "Next steps through fewer combatants: the enemies");
  for (const { shown } of on.cycle) assert.ok(enemyNames.has(shown.name), `${shown.name} is in the game's own list`);
  // Turn by turn in step, both games alike, until a combatant's first enemy is in reach: then the same
  // enemy is attacked both ways, and the dice and screens must match.
  let compared = false;
  for (let turn = 0; turn < 16 && !compared; turn++) {
    for (const { game } of [on, off]) await game.settle({ until: combatMenu });
    if (!combatMenu.test(on.game.menu())) break;
    assert.deepEqual(on.game.frame.text, off.game.frame.text, "the games are still in step");
    const before = [(await on.game.dice()).length, (await off.game.dice()).length];
    await on.game.press("a", aimMenu);
    const first = on.game.combatant();
    await off.game.press("a", aimMenu);
    let place = 0;
    for (; place < 40 && JSON.stringify(off.game.combatant()) !== JSON.stringify(first); place++) await off.game.press("n", aimMenu);
    assert.ok(place > 0 && place < 40, `${first.name} is in the game's own list, after the combatant itself`);
    if (/\bTarget\b/.test(on.game.menu())) {
      await on.game.press("t"); await off.game.press("t");
      const drawn = [(await on.game.dice()).slice(before[0]), (await off.game.dice()).slice(before[1])];
      assert.ok(drawn[0].length > 0, "the attack drew dice");
      assert.deepEqual(drawn[0], drawn[1], "the same dice, with the same results");
      assert.deepEqual(on.game.frame.text, off.game.frame.text, "the same screen after the attack");
      console.log(`Attacking ${first.name} at range ${first.range} drew the same ${drawn[0].length} dice either way and left the same screen.`);
      compared = true;
    } else for (const { game } of [on, off]) {
      await game.press("e", combatMenu);
      await game.press("d");
      if (/Guard/.test(game.menu())) await game.press("g");
    }
  }
  assert.ok(compared, "an enemy came in reach to compare the attack");
  console.log("Verified Aim at enemies first in a fight, and the original order with the row off.");
} finally {
  for (const { game, folder } of [on, off]) { game.close(); rmSync(folder, { recursive: true, force: true }); }
}
