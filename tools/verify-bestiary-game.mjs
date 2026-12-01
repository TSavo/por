import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { loadParty } from "./acceptance/party.mjs";
import { makeRangerCheckpoint } from "./acceptance/ranger-fixture.mjs";
const dir = makeRangerCheckpoint("slums-set-portraits/feeding-B.json", "B",
  [{ level: 8, xp: 150001 }, { level: 8, xp: 150001 }, { level: 8, xp: 150001 }]);
const game = await loadParty({ seconds: 600 }, dir, "B");
try {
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
  console.log("Native kobold combat populates observed bestiary entries visible in the journal.");
} finally { game.close(); rmSync(dir, { recursive: true, force: true }); }
