// Ready a paladin's equipment, then use it in the Training Hall arena after a presentation switch.
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { fullSheet, loadParty, selectMember } from "./acceptance/party.mjs";

const fixture = fileURLToPath(new URL("../qa/fixtures/paladin-at-gate/", import.meta.url));
const game = await loadParty({ seconds: 600 }, fixture, "H");
try {
  await game.send(":presentation enhanced");
  await game.viewSheet("ELSPETH");
  assert.equal(fullSheet(game.frame)?.hp, 17);
  const target = game.frame.paladinPowers.party.indexOf("ELSPETH");
  await game.send(`:lay-on-hands ${target}`);
  assert.equal(fullSheet(game.frame)?.hp, 19, "self-Heal updates HP on the open character sheet");
  await game.press("i", /Ready Use Trade Drop Halve Join Exit/);
  for (const name of ["Flail", "Scale Mail"]) {
    const item = await game.selectItem(new RegExp(`^${name}$`));
    assert.equal(item.ready, true);
    await game.press("r");
    assert.equal(game.items().find(entry => entry.name === item.name)?.ready, false);
    await game.press("r");
    assert.equal(game.items().find(entry => entry.name === item.name)?.ready, true);
  }
  await game.press("e");
  await game.press("e");
  await game.send(":presentation classic");
  await game.walk("EN");
  await game.press("y", /Heal View Pool Appraise Exit/);
  await game.press("e");
  await game.walk("SENNEEEENE");
  if (/Press.*continue/i.test(game.menu())) await game.press("enter");
  await game.press("y", /WHO WILL DUEL/i);
  await selectMember(game, "ELSPETH");
  await game.press("enter");
  assert.equal(game.combatant()?.weapon, "Flail");
  assert.equal(game.combatant()?.name, "ELSPETH");
  assert.equal(game.frame.paladinPowers, undefined);
  await game.press("q");
  if (/Continue Battle/i.test(game.menu())) await game.press("n");
  if (/experience points/i.test(game.text()) && !/duel/i.test(game.text())) await game.press("enter");
  game.expect(/(?:won|lost) the duel/i);
  console.log(`ELSPETH readied Scale Mail and Flail, entered the arena with the flail in Classic, and finished the duel: ${game.text()}`);
} finally {
  game.close();
}
