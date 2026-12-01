// node tools/verify-spell-counts.mjs   (npm run verify:spell-counts)
//
// Repeated spells shown once with a count (#523), from the spell-aim fixture with every member a level 6
// magic-user holding Detect Magic three times, Sleep twice, Magic Missile and Invisibility. Enhanced, the
// Camp Cast list reads "Detect Magic (x3)" and "Sleep (x2)"; with the feature off (POR_SPELL_COUNTS=off)
// the game's own rows. Casting Detect Magic from the merged row spends one copy: the list then reads
// "(x2)", where the original shows two rows. In a fight, casting Sleep from the merged row and from the
// game's first Sleep row draws the same dice and leaves the same screen.
import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { makeSpellAimFixture } from "./acceptance/spell-info-fixture.mjs";
import { loadParty } from "./acceptance/party.mjs";
import { aimMenu, combatMenu } from "./acceptance/harness.mjs";

const memorized = [11, 21, 11, 11, 15, 30, 21];
const listOf = (text) => /Spells in Memory(.*)Choose Spell/.exec(text.replace(/\s+/g, " "))?.[1].trim();

async function run(counts) {
  const folder = makeSpellAimFixture(21);
  const save = JSON.parse(readFileSync(`${folder}/B.json`, "utf8"));
  for (const key of Object.keys(save.party).filter((k) => k.endsWith(".SAV"))) {
    const b = Buffer.from(save.party[key], "base64");
    b.fill(0, 0x17, 0x2c);
    memorized.forEach((id, i) => { b[0x17 + i] = id; b[0x32 + id] = 1; });
    save.party[key] = b.toString("base64");
  }
  writeFileSync(`${folder}/B.json`, JSON.stringify(save));
  const game = await loadParty({ seconds: 600, env: { POR_BOOT_STEPS: "2000000000", POR_TRACE_DICE: "1", POR_SPELL_COUNTS: counts ? "on" : "off" } }, folder, "B");
  try {
    await game.send(":presentation enhanced");
    await game.press("e", /Camp:/);
    await game.press("m");
    await game.press("c", /Choose Spell/);
    const before = listOf(game.text());
    // The highlight starts on the first spell row: Detect Magic.
    await game.press("c");
    for (let presses = 0; presses < 6 && !/Choose Spell/.test(game.menu()); presses++) await game.press(/Cast Memorize/.test(game.menu()) ? "c" : "enter");
    if (!/Choose Spell/.test(game.menu())) await game.press("c", /Choose Spell/);
    const after = listOf(game.text());
    for (let presses = 0; presses < 4 && !/Camp:/.test(game.menu()); presses++) await game.press("e");
    for (let presses = 0; presses < 2 && /Camp:/.test(game.menu()); presses++) await game.press("e");
    await game.press("up");
    if (/Locked/.test(game.menu())) await game.press("b");
    await game.startFight("enter");
    await game.settle({ until: combatMenu });
    const dice = (await game.dice()).length;
    await game.press("c", /Choose Spell/);
    const combatList = listOf(game.text()) ?? game.text();
    const chosen = await game.selectLine(/^Sleep/);
    await game.press("c");
    if (!aimMenu.test(game.menu())) game.fail(`Casting ${chosen} from ${combatList} did not aim`);
    await game.press("t");
    await game.settle({ until: combatMenu });
    return { before, after, combatList, drawn: (await game.dice()).slice(dice), screen: game.frame.text };
  } finally {
    game.close();
    rmSync(folder, { recursive: true, force: true });
  }
}

const on = await run(true);
const off = await run(false);
console.log(`Enhanced: ${on.before}\n  after casting Detect Magic: ${on.after}`);
console.log(`Original: ${off.before}\n  after casting Detect Magic: ${off.after}`);
assert.match(on.before, /Detect Magic \(x3\).*Sleep \(x2\)/);
assert.equal((off.before.match(/Detect Magic/g) ?? []).length, 3, "the game's own list has three rows");
assert.match(on.after, /Detect Magic \(x2\)/, "casting spends one copy");
assert.equal((off.after.match(/Detect Magic/g) ?? []).length, 2, "as the original does");
assert.ok(on.drawn.length > 0, "casting Sleep drew dice");
assert.deepEqual(on.drawn, off.drawn, "Sleep from the merged row draws the same dice as from the game's row");
assert.deepEqual(on.screen, off.screen, "and leaves the same screen");
console.log(`In a fight, Sleep from "Sleep (x2)" and from the game's first Sleep row drew the same ${on.drawn.length} dice.`);
console.log("Verified repeated spells shown once with a count.");
