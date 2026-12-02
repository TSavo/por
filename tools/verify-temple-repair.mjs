// node tools/verify-temple-repair.mjs   (npm run verify:temple-repair)
//
// Temple Repair (#526). qa/fixtures/sokal-six-fighters slot H: Brin, Fenn and the Theurgist are dead,
// others hurt. The party walks to the Temple of Tyr (the campaign's own route), sells Enna's jewels and
// pools its money. In Enhanced the temple menu's frame names each member's needs by the temple's own
// tests and prices; Repair buys them through the temple's own Heal with a player's keys, skipping what
// the money does not reach. Afterwards every purchase is paid at the temple's price and done, nobody it
// bought for still needs it, and Classic shows nothing.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { loadParty } from "./acceptance/party.mjs";
import { nextRepair, repair, repairQuote, templeMenu } from "./temple-repair.mjs";

const fixture = fileURLToPath(new URL("../qa/fixtures/sokal-six-fighters/", import.meta.url));
const game = await loadParty({ seconds: 900 }, fixture, "H");
const pool = async () => {
  await game.press("t", /Select type of coin Exit\s*$/);
  const coins = Object.fromEntries([...game.text().matchAll(/\b(Copper|Silver|Electrum|Gold|Platinum) (\d+)/g)].map(([, coin, count]) => [coin, +count]));
  await game.press("e", templeMenu);
  return coins;
};
try {
  // The slot was saved in City Hall: the guard sends the party out, and the campaign's route goes on to
  // the Temple of Tyr's door at (11,2) and in.
  for (const key of ["up", "y", "up", "up", "right", ...Array(6).fill("up"), "left", "up", "right", "up", "right", "up"]) await game.press(key);
  game.expect(/DO YOU SEEK HEALING\?' Yes No\s*$/, "The Temple of Tyr asks.");
  await game.press("y", templeMenu);
  assert.equal(game.frame.templeCare, undefined, "Classic: nothing added");
  await game.send(":presentation enhanced|home");
  await game.settle({ until: templeMenu });
  // Enna's jewels are sold to the temple and the money pooled, as the campaign does.
  for (let presses = 0; presses < 8 && game.frame.templeCare?.members[game.frame.templeCare.actor]?.name !== "ENNA"; presses++) await game.press("end");
  await game.press("a");
  for (let sold = 0; sold < 3; sold++) { await game.press("j"); await game.press("s"); }
  await game.press("p", templeMenu);
  const care = game.frame.templeCare;
  assert.ok(care, "Enhanced: the temple menu carries the party's needs");
  console.log(care.members.map(({ name, needs, wounds }) => `${name}: ${needs.map(({ name: service }) => service).join(", ") || "-"}, ${wounds} hp`).join("\n"));
  console.log("Quote:", repairQuote(care));
  assert.deepEqual(care.members.filter(({ needs }) => needs.some(({ name }) => name === "Raise Dead")).map(({ name }) => name).sort(), ["BRIN", "FENN", "THEURGIST"]);
  const before = await pool();
  const result = await repair({ press: (key) => game.press(key), care: () => game.frame.templeCare, screen: () => game.text() });
  const after = await pool();
  console.log("Bought:", result.bought.map(({ member, name }) => `${care.members[member].name} ${name}`).join(", "));
  console.log("Refused:", result.refused.map(({ member, name }) => `${care.members[member].name} ${name}`).join(", ") || "-");
  console.log("Pool:", JSON.stringify(before), "->", JSON.stringify(after), result.stopped ?? "");
  assert.ok(result.done, result.stopped);
  const worth = ({ Copper = 0, Silver = 0, Electrum = 0, Gold = 0, Platinum = 0 }) => Copper / 200 + Silver / 20 + Electrum / 2 + Gold + Platinum * 5;
  const paid = result.bought.reduce((sum, { price }) => sum + price, 0);
  assert.equal(Math.round(worth(before) - worth(after)), paid, "the pool paid exactly the temple's prices for what was done");
  const left = game.frame.templeCare;
  for (const [member, { name, needs, wounds }] of left.members.entries()) {
    const refused = result.refused.filter((step) => step.member === member);
    assert.ok(needs.every(({ row }) => refused.some((step) => step.row === row)), `${name}: every service bought is done`);
    if (!refused.length) assert.equal(wounds, 0, `${name}: healed to full`);
  }
  assert.equal(nextRepair(left, new Set(result.refused.map(({ member, row }) => `${member}:${row}`))), undefined, "nothing more to buy");
  console.log("Verified temple Repair: the temple's own tests, prices and Heal.");
} finally {
  game.close();
}
