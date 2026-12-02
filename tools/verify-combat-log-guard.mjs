// node tools/verify-combat-log-guard.mjs   (part of npm run verify:combat-log)
//
// The combat log (#512) keeps "NAME Guarding". The game prints Guarding on the bottom line as a turn ends
// on guard and goes straight on to the next combatant, with no pause, so the log takes it as the word is
// drawn. From the spell-aim fixture's fight: each party member's first turn is Done, Guard (a member who
// cannot guard delays). Every member who guarded is in the log as "NAME Guarding", once per guard.
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { makeSpellAimFixture } from "./acceptance/spell-info-fixture.mjs";
import { loadParty } from "./acceptance/party.mjs";

const folder = makeSpellAimFixture(21);
const game = await loadParty({ seconds: 600 }, folder, "B");
const guarded = [];
let log = [];
try {
  await game.send(":presentation enhanced");
  await game.press("up");
  if (/Locked/.test(game.menu())) await game.press("b");
  await game.startFight("enter");
  const turned = new Set();
  for (let presses = 0; presses < 40 && turned.size < 6; presses++) {
    const menu = game.menu(), who = game.combatant()?.name;
    log = game.frame.combatLog ?? log;
    if (/Quick Done\s*$/.test(menu)) {
      if (turned.has(who)) break;
      turned.add(who);
      await game.press("d");
      if (/^Guard Delay/.test(game.menu())) { guarded.push(who); await game.press("g"); }
      else await game.press("d");
    } else if (/Continue Battle/.test(menu)) break;
    else await game.press("enter", undefined, "", { mayChangeNothing: true });
  }
  log = game.frame.combatLog ?? log;
} finally { game.close(); rmSync(folder, { recursive: true, force: true }); }
assert.ok(guarded.length >= 3, `members guarded: ${guarded}`);
const guards = log.filter(([, text]) => / Guarding$/.test(text)).map(([, text]) => text);
for (const who of guarded) assert.equal(guards.filter((text) => text === `${who} Guarding`).length, 1, `${who} Guarding is logged once: ${JSON.stringify(log)}`);
console.log(`ok   guarded: ${guarded.join(", ")}; logged: ${guards.join("; ")}`);
console.log("Verified Guarding in the combat log.");
