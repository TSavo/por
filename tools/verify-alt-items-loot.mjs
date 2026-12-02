// node tools/verify-alt-items-loot.mjs   (npm run verify:alt-items-loot)
//
// Alt+number at the treasure (#520). After a won fight (the thrown-axe fixture), the treasure menu's
// party list takes the same keys: Home or End to the member, View. A member who carries something gets
// the game's own Items next; an empty-handed member's View ("Trade Drop Exit") has no Items, so nothing
// more is sent. Exit returns to the treasure menu each time, as it was.
import assert from "node:assert/strict";
import { axeFixture } from "./acceptance/thrown-axe-fixture.mjs";
import { loadParty } from "./acceptance/party.mjs";
import { itemsKey, itemsKeys } from "./alt-items.mjs";
import { treasureMenu } from "./thrown-return.mjs";

const game = await loadParty({ seconds: 900 }, axeFixture(), "B");
try {
  await game.send(":presentation enhanced");
  await game.press("up");
  if (/Locked/.test(game.menu())) await game.press("b");
  await game.startFight("enter");
  await game.win({});
  for (let presses = 0; presses < 5 && !treasureMenu.test(game.text()); presses++) await game.press("enter");
  assert.match(game.text(), treasureMenu, "the treasure is up");
  const origin = game.menu();
  const party = game.party().map(({ name }) => name);
  let withItems = 0, without = 0;
  for (let index = 0; index < party.length; index++) {
    const keys = itemsKeys(game.frame.text, index);
    assert.ok(keys, `treasure: Alt+${index + 1} has keys`);
    for (const key of keys) await game.press(key);
    assert.ok(game.text().includes(party[index]), `treasure: ${party[index]}'s sheet is shown`);
    const more = itemsKey(game.frame.text);
    if (more.length) {
      withItems++;
      await game.press("i");
      assert.match(game.menu(), /Ready|Use|Trade|Drop|Exit/, `${party[index]}'s Items menu`);
    } else {
      without++;
      assert.doesNotMatch(game.menu(), /\bItems\b/, `${party[index]}'s View offers no Items`);
    }
    console.log(`treasure: Alt+${index + 1} (${[...keys, ...more].join(" ")}) -> ${game.menu().trim()}`);
    for (let presses = 0; presses < 3 && game.menu() !== origin; presses++) await game.press("e");
    assert.equal(game.menu(), origin, "Exit returns to the treasure menu");
  }
  console.log(`members with items: ${withItems}, empty-handed: ${without}`);
  console.log("Verified Alt+number at the treasure sends Items only where the game offers it.");
} finally {
  game.close();
}
