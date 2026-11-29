// npm run verify:fix-command
//
// Fix (#379, tools/fix-command.ts): on the Camp menu, one Fix rests the time the clerics need to
// memorize Cure Light Wounds in every first-level place and, when the rest runs to its end, heals the
// party with 1d8 a cure, from the top of the list down, nobody above their maximum. The clerics' spells
// in memory are the same afterwards.
//
// The saved game qa/fixtures/walk-grishnak-inn/after (slot H) is a party in an inn, hurt, with three
// clerics who are well (ELSPETH, 4 first-level places, DORIAN 3 and the CURATE 5). This loads it from
// the GOG 1.3 files (POR_GAMEDATA) or the shipped game (POR_GAME_SOURCE=port), and requires:
//   - Fix is offered on the Camp menu only, the spell menu's Rest sets at least 4:15 per the game's own
//     memorize times, the rest runs, and the hit points go up by no more than 8 a cure, nobody above
//     their maximum, the top of the list first;
//   - each cleric's spells in memory, as Magic, Cast lists them, are the same before and after;
//   - in the graveyard (qa/fixtures/walk-guide-party-graveyard/after, slot A) the Fix rest is
//     interrupted by ghouls, nobody is healed, and once the fight is over the clerics' spells in memory
//     and free places are as they were (spells chosen but not memorized are let go by the Camp menu
//     itself, with Fix or without).
// Before #379 it fails at once: no Fix is offered on the Camp menu.
import { fileURLToPath } from "node:url";
import { exploring } from "./acceptance/harness.mjs";
import { loadParty } from "./acceptance/party.mjs";
import { campMenu, chooseSpells, cureLightWounds, inMemory, magicMenu, makeCamp, restMenu } from "./acceptance/party-care.mjs";

const fixture = fileURLToPath(new URL("../qa/fixtures/walk-grishnak-inn/after/", import.meta.url));
const graveyard = fileURLToPath(new URL("../qa/fixtures/walk-guide-party-graveyard/after/", import.meta.url));
const clerics = ["ELSPETH", "DORIAN", "CURATE"];
const cures = 4 + 3 + 5;
/** In camp: what Magic, Memorize says `caster` can still memorize ("Cleric Spells: 3"), which counts the spells already chosen. */
async function freePlaces(game, caster) {
  await game.press("end");
  await game.highlight(caster);
  await game.press("m", magicMenu, "Magic opens the spell menu.");
  await game.press("m");
  const free = [...game.text().matchAll(/([A-Za-z-]+) Spells: (\d+)/g)].map(([, kind, count]) => `${kind} ${count}`).join(", ");
  for (let presses = 0; !campMenu.test(game.menu()); presses++) {
    if (presses >= 4) game.fail("Leaving Memorize did not come back to the Camp menu.");
    await game.press(/Yes No\s*$/.test(game.menu()) ? "n" : "e");
  }
  return free;
}

/** In camp: the time the spell menu's Rest sets, which is what the chosen spells still waiting take. */
async function chosenRestTime(game) {
  await game.press("m", magicMenu, "Magic opens the spell menu.");
  await game.press("r", restMenu, "The spell menu's Rest asks how long.");
  const time = /Rest Time: (\d\d:\d\d:\d\d)/.exec(game.text())?.[1];
  await game.press("e", magicMenu, "Exit leaves the Rest menu without resting.");
  await game.press("e", campMenu, "Exit leaves the spell menu.");
  return time;
}

const env = { POR_GAME_SOURCE: process.env.POR_GAME_SOURCE ?? "original" };

const game = process.env.POR_FIX_ONLY === "interrupted" ? undefined : await loadParty({ env, seconds: 900 }, fixture, "H");
if (game) try {
  if (game.frame.fixAvailable) game.fail("Fix is offered while the party explores.");
  await makeCamp(game);
  if (!game.frame.fixAvailable) game.fail("A hurt party with three clerics is not offered Fix on the Camp menu.");
  const before = game.party();
  const memory = {};
  for (const cleric of clerics) memory[cleric] = await inMemory(game, cleric);
  console.log(`Before: ${before.map(({ name, hp, hurt }) => `${name} ${hp}${hurt ? "*" : ""}`).join(", ")}`);

  await game.press(":fix", magicMenu, "Fix opens the spell menu with the cures chosen.");
  await game.press("r", restMenu, "The spell menu's Rest asks how long, with the time the cures need set.");
  const time = /Rest Time: (\d\d):(\d\d):(\d\d)/.exec(game.text());
  const minutes = time ? (+time[1] * 24 + +time[2]) * 60 + +time[3] : 0;
  // The longest caster: the CURATE's five cures take 4 hours and 5 times 15 minutes.
  if (minutes !== 240 + 15 * 5) game.fail(`The rest is set to ${time?.[0]}, not the 5:15 five cures take.`);
  await game.press("r");
  const rested = magicMenu.test(game.menu());
  if (!rested) game.fail(`The rest did not run to its end: ${game.menu()}`);
  await game.press("e", campMenu, "Exit leaves the spell menu.");

  const after = game.party();
  console.log(game.reported().split("\n").filter(line => line.startsWith("POR_FIX")).join("\n"));
  console.log(`After:  ${after.map(({ name, hp, hurt }) => `${name} ${hp}${hurt ? "*" : ""}`).join(", ")}`);
  const gained = after.reduce((sum, member, index) => sum + member.hp - before[index].hp, 0);
  // The rest heals one point a day by itself; 5:15 is less than a day.
  if (gained < 1 || gained > 8 * cures) game.fail(`The party gained ${gained} hit points from ${cures} cures.`);
  // Top first: nobody below a member still hurt was healed more than nothing unless all above are whole.
  const firstHurt = after.findIndex(member => member.hurt);
  if (firstHurt >= 0 && after.slice(firstHurt + 1).some((member, index) => member.hp > before[firstHurt + 1 + index].hp)) {
    game.fail("A member lower in the list was healed while one above is still hurt.");
  }
  for (const cleric of clerics) {
    const now = await inMemory(game, cleric);
    if (JSON.stringify(now) !== JSON.stringify(memory[cleric])) {
      game.fail(`${cleric}'s spells in memory changed: ${memory[cleric].join(", ")} to ${now.join(", ")}.`);
    }
  }
  console.log(`Fix healed ${gained} hit points with ${cures} cures after a ${time[0]} rest; the clerics' memory is unchanged.`);
} finally {
  game.close();
}


// An interrupted rest heals nobody, and once the fight it led to is over the clerics' spells in memory
// are what they were before the Fix.
const interrupted = await loadParty({ env, seconds: 1500 }, graveyard, "A");
try {
  if (!await interrupted.send(":idspispopd")) interrupted.fail("The session refused the combat unlock.");
  await makeCamp(interrupted);
  const casters = ["DORIAN", "CURATE"];
  const memory = {};
  for (const cleric of casters) memory[cleric] = [...await inMemory(interrupted, cleric), `free: ${await freePlaces(interrupted, cleric)}`];
  // The CURATE has three free places: choose cures there first, so spells are waiting when Fix starts.
  if (!await chooseSpells(interrupted, "CURATE", cureLightWounds)) interrupted.fail("The CURATE could choose nothing to memorize.");
  await interrupted.press("e", campMenu, "Exit leaves the spell menu.");
  const waiting = await chosenRestTime(interrupted);
  if (waiting === "00:00:00") interrupted.fail("No spells are waiting to be memorized before the Fix.");
  const before = interrupted.party().map(({ name, hp }) => `${name} ${hp}`).join(", ");
  await interrupted.press(":fix", magicMenu, "Fix opens the spell menu with the cures chosen.");
  await interrupted.press("r", restMenu, "The spell menu's Rest asks how long.");
  await interrupted.press("r");
  if (magicMenu.test(interrupted.menu())) interrupted.fail("The graveyard rest was not interrupted.");
  const after = interrupted.party().map(({ name, hp }) => `${name} ${hp}`).join(", ");
  if (after !== before) interrupted.fail(`An interrupted Fix healed: ${before} to ${after}.`);
  console.log(`The graveyard rest was interrupted (${interrupted.text().replace(/\s+/g, " ").slice(-70)}) and nobody was healed.`);
  // Fight it out with the developer's win, take nothing, and come back to the map.
  interrupted.byHand = true;
  let wins = 0;
  for (let steps = 0; !exploring.test(interrupted.text()); steps++) {
    if (steps >= 400) interrupted.fail(`The interrupted fight did not lead back to the map: ${interrupted.menu()}`);
    const menu = interrupted.menu();
    if (interrupted.frame.developerVictoryAvailable) { wins++; await interrupted.send(":win-combat"); }
    else if (!interrupted.frame.awaitsKey) await interrupted.send(":travel-poll");
    else if (/Continue Battle:Yes No\s*$/.test(menu)) await interrupted.press("n", undefined, "", { mayChangeNothing: true });
    else if (/Yes No\s*$/.test(menu)) await interrupted.press("y", undefined, "", { mayChangeNothing: true });
    else if (/Exit\s*$/.test(menu)) await interrupted.press("e", undefined, "", { mayChangeNothing: true });
    else await interrupted.press("enter", undefined, "", { mayChangeNothing: true });
  }
  await makeCamp(interrupted);
  for (const cleric of casters) {
    const now = [...await inMemory(interrupted, cleric), `free: ${await freePlaces(interrupted, cleric)}`];
    if (JSON.stringify(now) !== JSON.stringify(memory[cleric])) {
      interrupted.fail(`After the interrupted Fix and its fight ${cleric}'s spells in memory are ${now.join(", ") || "none"}, not ${memory[cleric].join(", ") || "none"}.`);
    }
  }
  // The Camp menu itself lets go of spells chosen and not memorized, when camp is made and when it is
  // broken (slice 15 1eca and 1fb3, through 0214): after the fight nothing waits, as without Fix.
  const stillWaiting = await chosenRestTime(interrupted);
  if (stillWaiting !== "00:00:00") interrupted.fail(`After the fight spells still wait to be memorized (${stillWaiting}).`);
  console.log(`After the fight (${wins} developer's wins) nothing waits to be memorized (${waiting} before the Fix), and the clerics' memory and free places are as before: ${casters.map(c => `${c}: ${memory[c].join(", ")}`).join("; ")}.`);
} finally {
  interrupted.close();
}
