// node tools/verify-combat-log.mjs   (npm run verify:combat-log)
//
// The combat log (#512) at the runner, from the spell-aim fixture's fight with the whole party on Quick.
// The same fight with the log kept (POR_COMBAT_LOG on) and not kept (off) goes exactly the same way:
// the same screen where the fight ends. Keeping the log reads the
// screen and counts the combat loop's rounds; it changes nothing. The log has the fight's reports in
// order, numbered by round from 1.
import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { makeSpellAimFixture } from "./acceptance/spell-info-fixture.mjs";
import { loadParty } from "./acceptance/party.mjs";

async function fight(log) {
  process.env.POR_COMBAT_LOG = log;
  const folder = makeSpellAimFixture(21);
  const save = JSON.parse(readFileSync(`${folder}/B.json`, "utf8"));
  for (const key of Object.keys(save.party).filter((key) => key.endsWith(".SAV"))) {
    const record = Buffer.from(save.party[key], "base64");
    record[0x10f] = 1;
    save.party[key] = record.toString("base64");
  }
  writeFileSync(`${folder}/B.json`, JSON.stringify(save));
  const game = await loadParty({ seconds: 600 }, folder, "B");
  const screens = [];
  let entries = [];
  try {
    await game.send(":presentation enhanced");
    await game.press("up");
    if (/Locked/.test(game.menu())) await game.press("b");
    await game.startFight("enter");
    // With every member on Quick the whole fight runs to the game's own Continue Battle question.
    screens.push(JSON.stringify(game.frame.text));
    entries = game.frame.combatLog ?? entries;
    for (let presses = 0; presses < 25; presses++) {
      if (/Continue Battle/.test(game.menu())) break;
      await game.press("enter", undefined, "", { mayChangeNothing: true });
      screens.push(JSON.stringify(game.frame.text));
      entries = game.frame.combatLog ?? entries;
    }
    return { screens, entries };
  } finally {
    game.close();
    rmSync(folder, { recursive: true, force: true });
  }
}

const kept = await fight("on");
const not = await fight("off");
assert.ok(kept.entries.length >= 10, `the log kept the fight's reports: ${JSON.stringify(kept.entries)}`);
assert.equal(not.entries.length, 0, "off: no log");
assert.deepEqual(kept.screens, not.screens, "the fight is the same, screen by screen, with the log kept or not");
assert.equal(kept.entries[0][0], 1, "the first report is in round 1");
for (let index = 1; index < kept.entries.length; index++) {
  const [round] = kept.entries[index], [previous] = kept.entries[index - 1];
  assert.ok(round === previous || round === previous + 1, `rounds go 1, 2, 3 in order: ${previous} then ${round}`);
}
const rounds = kept.entries.at(-1)[0];
console.log(`The log kept ${kept.entries.length} reports over ${rounds} rounds; the fight ended on the same screen without it.`);
console.log(kept.entries.slice(0, 4).map(([round, text]) => `  Round ${round}: ${text}`).join("\n"));
