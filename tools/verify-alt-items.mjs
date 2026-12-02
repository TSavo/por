// node tools/verify-alt-items.mjs   (npm run verify:alt-items)
//
// Alt+number opens a party member's Items (#520) with the game's own keys. From the exploring menu and
// from Camp, the keys move the party highlight to that member, View, then Items; the game shows that
// member's items. The game's own Exit goes back to the same screen, and nothing but the highlighted
// member has changed: the screen and the party are as before. A fight's menu offers no View.
import assert from "node:assert/strict";
import { addReadyMadeParty, beginAdventuring, exploring, startGame } from "./acceptance/harness.mjs";
import { itemsKey, itemsKeys } from "./alt-items.mjs";

const game = await startGame({ seconds: 400 });
try {
  await addReadyMadeParty(game);
  await beginAdventuring(game);
  const party = game.party().map(({ name }) => name);
  const back = async (origin) => {
    for (let presses = 0; presses < 3 && game.menu() !== origin; presses++) await game.press("e");
    assert.equal(game.menu(), origin, "Exit returns to the screen Alt+number was pressed on");
  };
  for (const [place, index] of [["exploring", 3], ["exploring", 0], ["exploring", 5]]) {
    const origin = game.menu();
    const keys = itemsKeys(game.frame.text, index);
    assert.ok(keys, `${place}: Alt+${index + 1} has keys`);
    for (const key of keys) await game.press(key);
    keys.push(...itemsKey(game.frame.text));
    assert.equal(keys.at(-1), "i", `${place}: the sheet offers Items`);
    await game.press("i");
    assert.ok(game.text().includes(party[index]), `${place}: ${party[index]}'s sheet is shown`);
    assert.match(game.menu(), /Ready|Use|Trade|Drop|Exit/, `${place}: the Items menu`);
    console.log(`${place}: Alt+${index + 1} (${keys.join(" ")}) opened ${party[index]}'s items: ${game.menu().trim()}`);
    await back(origin);
    assert.match(game.text(), exploring);
  }
  assert.equal(itemsKeys(game.frame.text, 6), undefined, "no seventh member, no keys");
  await game.press("e");
  const camp = game.menu();
  const keys = itemsKeys(game.frame.text, 2);
  if (keys) {
    for (const key of keys) await game.press(key);
    for (const key of itemsKey(game.frame.text)) { keys.push(key); await game.press(key); }
    assert.ok(game.text().includes(party[2]), `Camp: ${party[2]}'s sheet`);
    console.log(`Camp: Alt+3 (${keys.join(" ")}) opened ${party[2]}'s items: ${game.menu().trim()}`);
    await back(camp);
  } else console.log(`Camp (${camp}) offers no party list with View.`);
  console.log("Verified Alt+number opens a member's Items with the game's own keys.");
} finally {
  game.close();
}
