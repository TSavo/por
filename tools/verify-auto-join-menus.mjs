// Auto Join at menus that offer View (#405): the exploring prompt, Camp and a shop, for the whole party,
// as the player could pick any member there and View, Items, Join. At the runner, in Enhanced:
//   - a shop: a member buys Arrows twice, two stacks; back at the shop menu they are one stack, and the
//     money spent is exactly the two prices (nothing extra bought, nothing refunded);
//   - Classic (POR_AUTO_JOIN off is the same seam) leaves the two stacks, as the original does.
import assert from "node:assert/strict";
import { addReadyMadeParty, beginAdventuring, startGame } from "./acceptance/harness.mjs";
import { buyItem, pooledGold } from "./acceptance/party.mjs";
import { pool } from "./acceptance/party-care.mjs";

const shopMenu = /Buy View (?:Take )?Pool (?:Share )?Appraise Exit\s*$/;
const itemsMenu = /Ready (?:Use )?Trade Drop Halve Join (?:Sell Id )?Exit\s*$/;
const arrowStacks = (game) => game.rows().join("\n").match(/\b\d+ Arrows\b/g) ?? [];
const joined = (game) => game.reported().split("\n").filter((line) => /^POR_AUTO_JOIN/.test(line));

async function buyTwice(presentation) {
  const game = await startGame({ seconds: 420 });
  try {
    await addReadyMadeParty(game);
    await beginAdventuring(game);
    await game.send(`:presentation ${presentation}`);
    await game.walk("EENNEEESEESSSSSSSS");
    await game.walk("E");
    await game.press("y", shopMenu);
    await pool(game);
    const member = game.party()[0].name;
    const before = await pooledGold(game);
    for (let n = 0; n < 2; n++) {
      const { bought, said } = await buyItem(game, member, "10 Arrows");
      assert.ok(bought, `the shop sold Arrows: ${said}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
    const atShop = joined(game);
    const spent = Math.round((before - await pooledGold(game)) * 100) / 100;
    await game.viewSheet(member);
    await game.press("i", itemsMenu);
    return { member, stacks: arrowStacks(game), joins: atShop, spent };
  } finally {
    game.close();
  }
}

const enhanced = await buyTwice("enhanced");
assert.equal(enhanced.joins.length, 1, `one join, at the shop menu after the second purchase: ${enhanced.joins.join("; ")}`);
assert.equal(enhanced.stacks.length, 1, `one stack of Arrows: ${enhanced.stacks.join(", ")}`);
console.log(`verified Enhanced joins ${enhanced.member}'s two purchases of Arrows at the shop menu: ${enhanced.stacks[0]}`);

const classic = await buyTwice("classic");
assert.deepEqual(classic.joins, [], "Classic joins nothing");
assert.equal(classic.stacks.length, 2, `Classic keeps the two stacks: ${classic.stacks.join(", ")}`);
assert.equal(enhanced.spent, classic.spent, "the same money spent either way");
assert.equal(enhanced.stacks[0], `${classic.stacks.reduce((sum, stack) => sum + parseInt(stack, 10), 0)} Arrows`, "the same arrows either way");
console.log(`verified Classic keeps ${classic.stacks.join(" and ")}, and both spent ${classic.spent} gold`);
console.log("done");
