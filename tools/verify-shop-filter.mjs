// node tools/verify-shop-filter.mjs   (npm run verify:shop-filter)
//
// The Buy list filter (#525). A new party walks to New Phlan's silver shop. In Enhanced, each kind
// (Melee, Ranged, Armor, Ammo, Misc) and Usable show only the stock rows that match, in the game's own
// order and at the game's own prices; the next buyer's Usable list is that buyer's. Buying an item with
// a filter on and the same item with it off spends the same money and gives the same item. Classic, or
// no filter, is the game's whole list.
import assert from "node:assert/strict";
import { addReadyMadeParty, beginAdventuring, exploring, startGame } from "./acceptance/harness.mjs";

const shopMenu = /Buy View (?:Take )?Pool (?:Share )?Appraise Exit\s*$/;
const buyMenu = /Items: Buy (?:Next |Prev )*Exit\s*$/;
const game = await startGame({ seconds: 600 });
/** The stock rows on screen: a name and a price. */
const stockRows = () => game.rows().map((row) => /^\s*(\S.*?\S)\s+(\d+)\s*$/.exec(row)).filter(Boolean).map(([, name, price]) => `${name} ${price}`);
/** Every row of the Buy list, page by page (Next), back at the first page. */
async function wholeList() {
  const rows = [...stockRows()];
  for (let pages = 0; pages < 8 && /Next/.test(game.menu()); pages++) {
    await game.press("n", buyMenu);
    rows.push(...stockRows().filter((row) => !rows.includes(row)));
  }
  return rows;
}
async function openBuy(words) {
  if (buyMenu.test(game.menu())) await game.press("e", shopMenu);
  await game.send(`:presentation enhanced|:options ${words}|b`);
  await game.settle({ until: buyMenu });
  return { rows: await wholeList(), filter: game.frame.shopBuy?.filter };
}
try {
  await addReadyMadeParty(game);
  await beginAdventuring(game);
  await game.walk("EENNEEESEESSSSSSSSSEEENN");
  await game.walk("NE");
  const mark = game.printed.length;
  await game.walk("S");
  assert.ok(game.printed.slice(mark).some((said) => /SILVER ITEMS/.test(said)), "The silver shop greets the party.");
  await game.press("y", shopMenu);
  const all = await openBuy("");
  assert.deepEqual([all.filter.shown, all.filter.total, all.rows.length], [all.rows.length, all.rows.length, all.filter.total], "no filter: the whole list");
  const kinds = {};
  for (const kind of ["melee", "ranged", "armor", "ammo", "misc"]) {
    const shown = await openBuy(`shop-${kind}`);
    const usable = await openBuy(`shop-${kind},shop-usable`);
    for (const [label, list] of [[kind, shown], [`usable ${kind}`, usable]]) {
      if (list.filter.empty) assert.deepEqual(list.rows, all.rows, `${label}: nothing matches, so the whole list`);
      else {
        assert.equal(list.rows.length, list.filter.shown, `${label}: the rows shown are the filter's`);
        assert.deepEqual(list.rows, all.rows.filter((row) => list.rows.includes(row)), `${label}: the game's rows, prices and order`);
      }
    }
    kinds[kind] = shown.filter.empty ? [] : shown.rows;
    if (!usable.filter.empty) assert.ok(usable.rows.every((row) => kinds[kind].includes(row)), `usable ${kind} is among ${kind}`);
    console.log(`${kind}: ${kinds[kind].join(", ") || "none (the whole list, and the line says so)"}; usable: ${usable.filter.empty ? "none" : usable.rows.join(", ")}`);
  }
  assert.deepEqual(Object.values(kinds).flat().sort(), [...all.rows].sort(), "every row is in exactly one kind");
  // The next buyer (the shop menu's own roster choice): Usable is that buyer's.
  const first = game.frame.shopBuy.buyer;
  const firstUsable = await openBuy("shop-melee,shop-usable");
  await game.press("e", shopMenu);
  await game.press("end", shopMenu);
  const nextUsable = await openBuy("shop-melee,shop-usable");
  assert.notEqual(game.frame.shopBuy.buyer, first, "the next buyer");
  console.log(`usable melee: ${first} ${firstUsable.filter.shown}, ${game.frame.shopBuy.buyer} ${nextUsable.filter.shown}`);
  // The same purchase with a filter and without: the party pools its money (the dagger is more than
  // one purse) and buys; both times the pool, as Take shows it, loses the same coins.
  const pool = async () => {
    await game.press("t", /Select type of coin Exit\s*$/);
    const coins = Object.fromEntries([...game.text().matchAll(/\b(Copper|Silver|Electrum|Gold|Platinum) (\d+)/g)].map(([, coin, count]) => [coin, +count]));
    await game.press("e", shopMenu);
    return coins;
  };
  const buyDagger = async (words) => {
    await openBuy(words);
    await game.selectLine(/Silver Dagger/);
    await game.press("b", buyMenu);
    await game.press("e", shopMenu);
    return pool();
  };
  await game.press("e", shopMenu);
  await game.press("p", shopMenu);
  // The game makes change from what is in the pool, so a first dagger, bought plainly, leaves the pool in
  // whole coins; then one with the filter and one without from the same kind of pool.
  const start = await pool();
  const before = await buyDagger("");
  const filtered = await buyDagger("shop-melee");
  const plain = await buyDagger("");
  const spent = (from, to) => Object.fromEntries(Object.keys({ ...from, ...to }).map((coin) => [coin, (from[coin] ?? 0) - (to[coin] ?? 0)]));
  console.log(`the pool ${JSON.stringify(start)}, ${JSON.stringify(before)}, then ${JSON.stringify(filtered)} (dagger with the filter), then ${JSON.stringify(plain)} (without)`);
  assert.ok(Object.values(spent(before, filtered)).some(Boolean), "the filtered dagger was bought");
  assert.deepEqual(spent(before, filtered), spent(filtered, plain), "the same coins with the filter and without");
  // Classic: the game's own list, whatever the page asks.
  if (buyMenu.test(game.menu())) await game.press("e", shopMenu);
  await game.send(":presentation classic|:options shop-armor|b");
  await game.settle({ until: buyMenu });
  assert.deepEqual(await wholeList(), all.rows, "Classic: the whole list");
  assert.equal(game.frame.shopBuy, undefined, "Classic: no buyer or filter line");
  console.log("Verified the Buy list filter: the game's rows, prices and purchase.");
} finally {
  game.close();
}
