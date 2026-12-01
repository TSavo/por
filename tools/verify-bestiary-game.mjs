import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, rmSync } from "node:fs";
import { saveGame, loadParty } from "./acceptance/party.mjs";
import { exploring } from "./acceptance/harness.mjs";
import { makeCamp } from "./acceptance/party-care.mjs";
import { makeRangerCheckpoint } from "./acceptance/ranger-fixture.mjs";
const dir = makeRangerCheckpoint("slums-set-portraits/feeding-B.json", "B",
  [{ level: 8, xp: 150001 }, { level: 8, xp: 150001 }, { level: 8, xp: 150001 }]);
const game = await loadParty({ seconds: 600 }, dir, "B");
try {
  assert.ok(game.frame.bestiary, "The game must expose its party bestiary.");
  assert.deepEqual(game.frame.bestiary.entries, []);
  await game.press("up");
  if (/Locked\. Bash Pick Exit/.test(game.menu())) await game.press("b");
  game.expect(/feeding kobolds/i);
  await game.startFight("enter");
  const result = await game.fight();
  const entries = game.frame.bestiary.entries;
  console.log(result, entries);
  assert.ok(entries.some(entry => /KOBOLD/.test(entry.name)));
  for (const entry of entries) {
    assert.equal(entry.sightings, 1);
    assert.equal(entry.lore, undefined);
    assert.equal(entry.observations.every(value => typeof value === "string"), true);
  }
  assert.ok(entries.some(entry => entry.observations.includes("Seen making a weapon attack.")));
  assert.equal(game.frame.bestiary.catalog, undefined);
  await game.send("j");
  assert.ok(game.frame.journal);
  assert.deepEqual(game.frame.bestiary.entries, entries);
  await game.send("j");
  for (let n = 0; !exploring.test(game.menu()); n++) {
    assert.ok(n < 12, game.menu());
    if (/Exit/.test(game.menu())) await game.press("e");
    else if (/claim your treasure/i.test(game.text())) await game.press("n");
    else await game.press("enter");
  }
  await makeCamp(game);
  await saveGame(game, "I");
  const again = await loadParty({ seconds: 300 }, game.saves, "I");
  try { assert.deepEqual(again.frame.bestiary.entries, entries); } finally { again.close(); }
  const original = await loadParty({ seconds: 300 }, game.saves, "B");
  try { assert.deepEqual(original.frame.bestiary.entries, []); } finally { original.close(); }
  const file = game.saves + "/I.json";
  const relocated = JSON.parse(readFileSync(file, "utf8"));
  const location = Buffer.from(relocated.data, "base64");
  location[0x3201] = 3; location[0x3202] = 4; location[0x3203] = 4;
  relocated.data = location.toString("base64");
  writeFileSync(file, JSON.stringify(relocated));
  if (process.env.POR_BESTIARY_KEEP) {
    mkdirSync(process.env.POR_BESTIARY_KEEP, { recursive: true });
    copyFileSync(file, process.env.POR_BESTIARY_KEEP + "/I.json");
  }
  const teller = await loadParty({ seconds: 300 }, game.saves, "I");
  try {
    await teller.press("up");
    if (/Press.*continue/i.test(teller.menu())) await teller.press("enter");
    console.log("TELLER", teller.text(), teller.frame.bestiary);
    assert.equal(teller.frame.bestiary.loreAvailable, true);
    await teller.send("j");
    const selected = teller.frame.bestiary.entries[0];
    await teller.send(":bestiary-buy " + selected.id);
    assert.ok(teller.frame.bestiary.entries[0].lore);
    const gold = save => Object.entries(save.party).filter(([name]) => name.endsWith(".SAV"))
      .reduce((sum, [, value]) => sum + Buffer.from(value, "base64").readUInt16LE(0x8e), 0);
    await teller.send("j");
    await teller.press("l");
    for (let n = 0; !exploring.test(teller.menu()); n++) {
      assert.ok(n < 6, teller.menu());
      await teller.press("enter");
    }
    await makeCamp(teller);
    await saveGame(teller, "J");
    const paid = JSON.parse(readFileSync(teller.saves + "/J.json", "utf8"));
    assert.equal(gold(relocated) - gold(paid), 20, "native party records lose exactly the quoted gold");
    const paidAgain = await loadParty({ seconds: 300 }, teller.saves, "J");
    try { assert.ok(paidAgain.frame.bestiary.entries.find(entry => entry.id === selected.id).lore); }
    finally { paidAgain.close(); }
  } finally { teller.close(); }
  console.log("Native kobold combat populates observed bestiary entries visible in the journal.");
} finally { game.close(); rmSync(dir, { recursive: true, force: true }); }
