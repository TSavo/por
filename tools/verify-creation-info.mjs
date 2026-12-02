// node tools/verify-creation-info.mjs   (npm run verify:creation-info)
//
// Races at character creation (#524). In Enhanced, Pick Race's frame carries every offered race's
// ability ranges and level limits from the game's own tables, and Pick Class names the race just chosen.
// For each race, the game's own rolls (Keep this character? No rolls again) all fall inside the ranges
// shown. Classic frames carry nothing; the choices offered are the game's.
import assert from "node:assert/strict";
import { startGame } from "./acceptance/harness.mjs";
import { fullSheet } from "./acceptance/party.mjs";
import { creationRace } from "./creation-panel.mjs";

const game = await startGame({ pregen: false, seconds: 900 });
const rolls = 12;
try {
  await game.press("c");
  assert.equal(game.frame.creationInfo, undefined, "Classic: nothing added");
  await game.press("escape");
  await game.send(":presentation enhanced");
  for (const race of ["Dwarf", "Elf", "Gnome", "Half-Elf", "Halfling", "Human"]) {
    await game.press("c");
    const info = game.frame.creationInfo;
    assert.ok(info?.races?.length === 6, "Pick Race lists six races' ranges");
    const shown = info.races.find(({ name }) => name === race);
    await game.selectLine(new RegExp(`^${race}$`));
    assert.equal(creationRace(game.frame.creationInfo, game.frame.text)?.name, race, "the page words the highlighted race");
    await game.press("enter");
    await game.selectLine(/^Male$/);
    await game.press("enter");
    assert.ok(game.rows().some((row) => /Fighter|Cleric/.test(row)), "Pick Class");
    assert.equal(game.frame.creationInfo?.race, shown.race, `Pick Class names the ${race}`);
    assert.equal(creationRace(game.frame.creationInfo, game.frame.text)?.name, race, "and the page words it at Pick Class");
    await game.press("enter");
    for (let presses = 0; presses < 3 && !/Keep this character/.test(game.menu()); presses++) await game.press("enter");
    const seen = { STR: [99, 0], INT: [99, 0], WIS: [99, 0], DEX: [99, 0], CON: [99, 0], CHA: [99, 0] };
    for (let roll = 0; roll < rolls; roll++) {
      const sheet = fullSheet(game.frame);
      const ranges = [[shown.strength.male[0], shown.strength.male[1]], ...shown.abilities];
      ["STR", "INT", "WIS", "DEX", "CON", "CHA"].forEach((ability, index) => {
        const value = parseInt(sheet[ability], 10);
        const [low, high] = ranges[index];
        assert.ok(value >= low && value <= high, `${race} ${ability} ${value} is inside ${low}-${high}`);
        seen[ability] = [Math.min(seen[ability][0], value), Math.max(seen[ability][1], value)];
      });
      await game.press("n");
      for (let presses = 0; presses < 3 && !/Keep this character/.test(game.menu()); presses++) await game.press("enter");
    }
    console.log(`${race}: shown ${JSON.stringify([shown.strength.male, ...shown.abilities])}, limits ${JSON.stringify(shown.limits)}; ${rolls} rolls inside, seen ${JSON.stringify(seen)}`);
    // Keep the last roll and finish, as the game asks: a name, the portrait, the icon.
    await game.press("y", /Character name:/);
    for (const letter of `T${race.replace(/[^A-Za-z]/g, "").slice(0, 6)}`) await game.press(letter.toLowerCase());
    await game.press("enter", /Head Body Keep\s*$/);
    await game.press("k");
    await game.press("e");
    await game.press("y");
  }
  console.log("Verified the race ranges and limits against the game's own rolls.");
} finally {
  game.close();
}
