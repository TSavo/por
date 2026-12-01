// Quick-mode bandaging (#403) at the runner: from the spell-aim fixture with every member on Quick and
// one of them dying (status 5, 0 hit points). In Classic the computer's turns for the party never
// bandage (the original's behavior); in Enhanced the first party turn bandages the dying member with
// the game's own Bandage ("is bandaged") and that member is no longer dying.
import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { makeSpellAimFixture } from "./acceptance/spell-info-fixture.mjs";
import { loadParty } from "./acceptance/party.mjs";

process.env.POR_TRACE_BANDAGE = "1";
function fixture() {
  const folder = makeSpellAimFixture(21);
  const save = JSON.parse(readFileSync(`${folder}/B.json`, "utf8"));
  const members = Object.keys(save.party).filter((key) => key.endsWith(".SAV")).sort();
  for (const [index, key] of members.entries()) {
    const record = Buffer.from(save.party[key], "base64");
    record[0x10f] = 1;
    if (index === 1) { record[0x10c] = 5; record[0x11b] = 0; }
    save.party[key] = record.toString("base64");
  }
  writeFileSync(`${folder}/B.json`, JSON.stringify(save));
  const dying = Buffer.from(save.party[members[1]], "base64");
  return { folder, name: dying.subarray(1, 1 + dying[0]).toString("latin1") };
}

async function fight(presentation) {
  const { folder, name } = fixture();
  const game = await loadParty({ seconds: 600 }, folder, "B");
  try {
    if (presentation) await game.send(`:presentation ${presentation}`);
    await game.press("up");
    if (/Locked/.test(game.menu())) await game.press("b");
    await game.startFight("enter");
    let bandaged = false;
    for (let presses = 0; presses < 40 && !bandaged && game.fighting?.() !== false; presses++) {
      bandaged = /POR_QUICK_BANDAGE/.test(game.reported()) || game.printed.some((text) => /is bandaged/i.test(text));
      if (bandaged) break;
      if (/Continue Battle/.test(game.menu()) || game.fightEnded?.()) break;
      await game.press("enter", undefined, "", { mayChangeNothing: true });
    }
    return { name, bandaged: /POR_QUICK_BANDAGE/.test(game.reported()), reported: game.reported() };
  } finally {
    game.close();
    rmSync(folder, { recursive: true, force: true });
  }
}

const classic = await fight();
assert.equal(classic.bandaged, false, "Classic leaves the computer's party turns as the original");
console.log(`Classic: no Quick member bandages ${classic.name}`);
const enhanced = await fight("enhanced");
assert.equal(enhanced.bandaged, true, `Enhanced: a Quick member bandages ${enhanced.name}\n${enhanced.reported.slice(-2000)}`);
console.log(`Enhanced: a Quick member bandaged ${enhanced.name} with the game's own Bandage`);
