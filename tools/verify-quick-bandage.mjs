// Quick-mode bandaging (#403) at the runner: from the spell-aim fixture with every member on Quick and
// one of them dying (status 5, 0 hit points), or dead (status 6), whom the native Bandage never takes. In Classic the computer's turns for the party never
// bandage (the original's behavior); in Enhanced the first party turn bandages the dying member with
// the game's own Bandage ("is bandaged") and that member is no longer dying.
import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { makeSpellAimFixture } from "./acceptance/spell-info-fixture.mjs";
import { loadParty } from "./acceptance/party.mjs";

process.env.POR_TRACE_BANDAGE = "2";
function fixture(status = 5) {
  const folder = makeSpellAimFixture(21);
  const save = JSON.parse(readFileSync(`${folder}/B.json`, "utf8"));
  const members = Object.keys(save.party).filter((key) => key.endsWith(".SAV")).sort();
  for (const [index, key] of members.entries()) {
    const record = Buffer.from(save.party[key], "base64");
    record[0x10f] = 1;
    if (index === 1) { record[0x10c] = status; record[0x11b] = 0; }
    save.party[key] = record.toString("base64");
  }
  writeFileSync(`${folder}/B.json`, JSON.stringify(save));
  const dying = Buffer.from(save.party[members[1]], "base64");
  return { folder, name: dying.subarray(1, 1 + dying[0]).toString("latin1") };
}

async function fight(presentation, status) {
  const { folder, name } = fixture(status);
  const game = await loadParty({ seconds: 600 }, folder, "B");
  try {
    if (presentation) await game.send(`:presentation ${presentation}`);
    await game.press("up");
    if (/Locked/.test(game.menu())) await game.press("b");
    await game.startFight("enter");
    let bandaged = false;
    for (let presses = 0; presses < 40 && (!bandaged || status === 6) && game.fighting?.() !== false; presses++) {
      bandaged = /POR_QUICK_BANDAGE/.test(game.reported()) || game.printed.some((text) => /is bandaged/i.test(text));
      if (bandaged && status !== 6) break;
      if (/Continue Battle/.test(game.menu()) || game.fightEnded?.()) break;
      await game.press("enter", undefined, "", { mayChangeNothing: true });
    }
    const named = [...game.reported().matchAll(/POR_QUICK_BANDAGE (?:[0-9a-f]+:[0-9a-f]+ ?)?(.*)/g)].map((line) => line[1].trim()).join(", ");
    return { name, bandaged: /POR_QUICK_BANDAGE/.test(game.reported()), named, reported: game.reported() };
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
assert.equal(enhanced.named.split(", ")[0], enhanced.name, `the first bandaged is the dying ${enhanced.name}: ${enhanced.named}`);
console.log(`Enhanced: a Quick member bandaged ${enhanced.name} with the game's own Bandage`);
// A dead member (status 6) is never bandaged while dead. The game's own damage routine (START.EXE 2e3c)
// can make a dead body dying again when a blow takes it less than 10 below zero; only then may it be.
const dead = await fight("enhanced", 6);
let deadStatus = 6, whileDead = 0, afterDying = 0;
for (const line of dead.reported.split("\n")) {
  const seen = new RegExp(`POR_BANDAGE_STATUS .*${dead.name}=(\\d+)/`).exec(line);
  if (seen) deadStatus = Number(seen[1]);
  if (/POR_QUICK_BANDAGE /.test(line) && line.trim().endsWith(dead.name)) deadStatus === 5 ? afterDying++ : whileDead++;
}
assert.equal(whileDead, 0, `Enhanced: dead ${dead.name} is never bandaged while dead`);
console.log(`Enhanced: dead ${dead.name} is not bandaged while dead${afterDying ? ` (bandaged ${afterDying} time(s) only after a blow made the body dying, the game's own damage rule)` : ""}`);
