// node tools/verify-thrown-return.mjs   (npm run verify:thrown-return)
//
// Return thrown weapons (#534). From the spell-aim fixture (slums, a kobold fight) with each member's
// weapon replaced by one readied Hand Axe +1: each member's first turn throws it (Aim, Target), Quick
// finishes the fight. At the treasure the frame lists each thrower and the row of its axe; the game's own
// Take and Ready (tools/thrown-return.mjs) give each axe back to its thrower and ready it. Afterwards the
// treasure holds no axe, every thrower carries its own, readied, and the rest of the treasure is as it was.
// With the Settings row off, the frame lists nothing. The game drops thrown javelins itself; those never
// reach the treasure and are not listed.
import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeSpellAimFixture } from "./acceptance/spell-info-fixture.mjs";
import { loadParty } from "./acceptance/party.mjs";
import { returnThrown, treasureMenu } from "./thrown-return.mjs";

function axeFixture() {
  const folder = makeSpellAimFixture();
  const saved = JSON.parse(readFileSync(join(folder, "B.json")));
  const rows = JSON.parse(readFileSync(new URL("../game/content/items.json", import.meta.url))).records.flatMap((record) => record.rows);
  const axe = rows.map((hex) => Buffer.from(hex, "hex")).find((row) => row.length === 63 && row[0x2e] === 2);
  for (const key of Object.keys(saved.party).filter((name) => name.endsWith(".SAV"))) {
    const character = Buffer.from(saved.party[key], "base64");
    character[0x2f] = 2; character.fill(0, 0x96, 0x9e); character[0x98] = 6; character.fill(0, 0x17, 0x2c); character[0xc7] = 1;
    const item = Buffer.from(axe);
    item[0x34] = 1; item[0x35] = 0; item[0x3c] = 0; item[0x3d] = 0; item[0x3e] = 0; item[0x39] = 1;
    saved.party[key] = character.toString("base64");
    saved.party[key.replace(/\.SAV$/, ".ITM")] = item.toString("base64");
  }
  writeFileSync(join(folder, "B.json"), JSON.stringify(saved));
  return folder;
}

async function fight(on) {
  const folder = axeFixture();
  const game = await loadParty({ seconds: 900 }, folder, "B");
  const throwers = [];
  try {
    await game.send(on ? ":presentation enhanced" : ":options return-thrown|:presentation enhanced");
    await game.press("up");
    if (/Locked/.test(game.menu())) await game.press("b");
    await game.startFight("enter");
    const turned = new Set();
    await game.win({ turn: async (g) => {
      const who = g.combatant()?.name;
      if (turned.has(who)) { await g.press("q"); return; }
      turned.add(who);
      const target = await g.aim((c) => c.name === "KOBOLD" && c.range > 1, (c) => c.name === "KOBOLD" && c.range > 1);
      if (target) throwers.push(who); else await g.press("q");
    } });
    for (let presses = 0; presses < 5 && !treasureMenu.test(game.text()); presses++) await game.press("enter");
    return { game, folder, throwers };
  } catch (error) { game.close(); rmSync(folder, { recursive: true, force: true }); throw error; }
}

async function lootNames(game) {
  await game.press("t"); await game.press("i");
  const text = game.text();
  await game.press("e"); await game.press("e");
  return text;
}

const on = await fight(true);
try {
  const listed = on.game.frame.thrownReturns;
  assert.ok(listed?.returns.length, "the frame lists the thrown axes");
  console.log(`Threw (range over 1): ${on.throwers.join(", ")}; listed: ${listed.returns.map(({ name, row }) => `${name} row ${row}`).join(", ")}`);
  // Quick may throw for a member too: every member who threw by hand is listed.
  for (const name of on.throwers) assert.ok(listed.returns.some((entry) => entry.name === name), `${name} is listed`);
  const before = await lootNames(on.game);
  const axesBefore = (before.match(/Hand Axe/g) ?? []).length;
  const result = await returnThrown({
    press: (key) => on.game.press(key, undefined, "", { mayChangeNothing: true }),
    view: () => on.game.frame.thrownReturns, screen: () => on.game.text(),
  });
  console.log(JSON.stringify(result));
  assert.equal(result.stopped, undefined, result.stopped);
  assert.equal(result.taken.length, listed.returns.length);
  const after = await lootNames(on.game);
  assert.equal((after.match(/Hand Axe/g) ?? []).length, axesBefore - result.taken.length, "the axes left the treasure");
  assert.equal(after.replace(/\s*Hand Axe \+1/g, ""), before.replace(/\s*Hand Axe \+1/g, ""), "the rest of the treasure is as it was");
  assert.equal(on.game.frame.thrownReturns, undefined, "nothing left to do");
  for (const name of new Set(listed.returns.map((entry) => entry.name))) {
    for (let presses = 0; presses < 12 && !new RegExp(`^\\s*${name}\\b`).test(on.game.text()); presses++) {
      await on.game.press("v");
      if (new RegExp(`^\\s*${name}\\b`).test(on.game.text())) break;
      await on.game.press("e"); await on.game.press("end");
    }
    // Readied where the game's Ready test lets this member wield it; carried either way.
    if (result.readied.includes(name)) assert.match(on.game.text(), /Weapon Hand Axe \+1/, `${name} has the axe readied`);
    await on.game.press("i");
    assert.match(on.game.text(), /Hand Axe/, `${name} carries the axe`);
    await on.game.press("e"); await on.game.press("e");
  }
  console.log(`Taken back and readied: ${result.readied.join(", ")}`);
} finally { on.game.close(); rmSync(on.folder, { recursive: true, force: true }); }

const off = await fight(false);
try {
  assert.equal(off.game.frame.thrownReturns, undefined, "with the row off, nothing is listed");
  console.log("Setting off: nothing listed.");
} finally { off.game.close(); rmSync(off.folder, { recursive: true, force: true }); }
console.log("Verified returning thrown weapons.");
