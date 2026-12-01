import assert from "node:assert/strict";
import {
  readFileSync,
  writeFileSync,
  mkdtempSync,
  rmSync,
  cpSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadParty, saveGame, selectMember } from "./acceptance/party.mjs";
import { makeCamp } from "./acceptance/party-care.mjs";
const dir = mkdtempSync(join(tmpdir(), "por-weapon-check-"));
const save = JSON.parse(
  readFileSync("qa/fixtures/guide-party-slums-first-training/H.json", "utf8"),
);
const record = Buffer.from(save.party["SAVE\\CHRDATH5.SAV"], "base64");
record[0x2e] = 7;
record[0x2f] = 4;
record.fill(0, 0x96, 0x9e);
record[0x9a] = 8;
record[0xb0] = 0x80;
save.party["SAVE\\CHRDATH5.SAV"] = record.toString("base64");
if (process.env.POR_WEAPON_LAST_ARROW) {
  const arrows = Buffer.from(save.party["SAVE\\CHRDATH5.ITM"], "base64");
  arrows[3 * 63 + 0x39] = 1;
  save.party["SAVE\\CHRDATH5.ITM"] = arrows.toString("base64");
}
writeFileSync(join(dir, "H.json"), JSON.stringify(save));
let game;
try {
  game = await loadParty({ seconds: 600 }, dir, "H");
  await game.send(":presentation enhanced");
  await game.viewSheet("DORIAN");
  const list = game.frame.weaponControls?.choices;
  assert.ok(list?.length >= 2, "View supplies both melee and missile choices");
  const melee = list.findIndex((item) => item.name.includes("Long Sword")),
    bow = list.findIndex((item) => item.name.includes("Short Bow"));
  assert.ok(melee >= 0 && bow >= 0);
  await game.send(":weapon " + melee);
  await game.send(":weapon " + bow);
  assert.equal(
    game.frame.weaponControls.choices.filter((item) => item.selected).length,
    2,
  );
  await game.press("i");
  await game.selectItem(/Arrow/);
  await game.press("r");
  await game.press("e");
  await game.press("e");
  await makeCamp(game);
  await saveGame(game, "I");
  cpSync(game.saves, dir, { recursive: true });
  game.close();
  game = await loadParty({ seconds: 600 }, dir, "I");
  await game.send(":presentation enhanced");
  await game.viewSheet("DORIAN");
  assert.equal(
    game.frame.weaponControls.choices.filter((item) => item.selected).length,
    2,
    "selections survive load",
  );
  await game.press("e");
  await game.walk("EN");
  await game.press("y");
  await game.press("e");
  await game.walk("SENNEEEENE");
  if (/Press.*continue/i.test(game.menu())) await game.press("enter");
  await game.press("y", /WHO WILL DUEL/i);
  await selectMember(game, "DORIAN");
  await game.press("enter");

  assert.ok(game.frame.weaponControls?.missile);
  await game.send(":fire");

  game.expect(/Aim/i);
  assert.equal(game.combatant().weapon, "Short Bow");
  await game.press("e");
  assert.equal(
    game.combatant().name,
    "DORIAN",
    "cancelling Fire leaves the actor turn active",
  );
  assert.equal(game.combatant().ac, 4, "two-handed bow excludes shield AC");
  await game.send(":melee");
  await game.press("e");
  assert.equal(game.combatant().weapon, "Long Sword");
  const targets = await game.combatants();
  await game.send(":fire");
  await game.press("e");
  const enemies = targets.filter((target) => target.name !== "DORIAN");
  assert.ok(enemies.length);
  const hit = await game.aim((target) => target.name === enemies[0].name);
  assert.ok(hit, "native bow can reach the duelist four squares away");

  await game.press("v");
  await game.press("i");

  if (process.env.POR_WEAPON_LAST_ARROW) {
    assert.ok(
      !game.items().some((item) => /Arrow/.test(item.name)),
      "last arrow is consumed",
    );
    await game.press("e");
    await game.press("e");
    await game.send(":fire");
    const reachable = await game.target((target) => target.name === "ROLF");
    assert.equal(
      reachable,
      undefined,
      "no ranged shot is offered without ammunition",
    );
  } else
    assert.ok(
      game.items().some((item) => /^19 Arrows/.test(item.name)),
      "one native shot consumes exactly one arrow",
    );

  console.log(
    "Native ranged action, cancellation, equipment, ammunition and full-restart designations passed.",
  );
} finally {
  game?.close();
  rmSync(dir, { recursive: true, force: true });
}
