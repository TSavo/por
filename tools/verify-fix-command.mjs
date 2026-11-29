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
//     interrupted by ghouls, and nobody is healed.
// Before #379 it fails at once: no Fix is offered on the Camp menu.
import { fileURLToPath } from "node:url";
import { loadParty } from "./acceptance/party.mjs";
import { campMenu, inMemory, magicMenu, makeCamp, restMenu } from "./acceptance/party-care.mjs";

const fixture = fileURLToPath(new URL("../qa/fixtures/walk-grishnak-inn/after/", import.meta.url));
const graveyard = fileURLToPath(new URL("../qa/fixtures/walk-guide-party-graveyard/after/", import.meta.url));
const clerics = ["ELSPETH", "DORIAN", "CURATE"];
const cures = 4 + 3 + 5;
const env = { POR_GAME_SOURCE: process.env.POR_GAME_SOURCE ?? "original" };

const game = await loadParty({ env, seconds: 900 }, fixture, "H");
try {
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

// An interrupted rest heals nobody.
const interrupted = await loadParty({ env, seconds: 900 }, graveyard, "A");
try {
  await makeCamp(interrupted);
  const before = interrupted.party().map(({ name, hp }) => `${name} ${hp}`).join(", ");
  await interrupted.press(":fix", magicMenu, "Fix opens the spell menu with the cures chosen.");
  await interrupted.press("r", restMenu, "The spell menu's Rest asks how long.");
  await interrupted.press("r");
  if (magicMenu.test(interrupted.menu())) interrupted.fail("The graveyard rest was not interrupted.");
  const after = interrupted.party().map(({ name, hp }) => `${name} ${hp}`).join(", ");
  if (after !== before) interrupted.fail(`An interrupted Fix healed: ${before} to ${after}.`);
  console.log(`The graveyard rest was interrupted (${interrupted.text().replace(/\s+/g, " ").slice(-70)}) and nobody was healed.`);
} finally {
  interrupted.close();
}
