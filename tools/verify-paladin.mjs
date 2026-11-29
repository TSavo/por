// npm run verify:paladin
//
// The paladin (#380, tools/class-rules.ts). From the GOG 1.3 files (POR_GAMEDATA) or the shipped game
// (POR_GAME_SOURCE=port), a new game with no party:
//   - Classic (the runner not told otherwise): Pick Class for a human lists no Paladin;
//   - Enhanced (":presentation enhanced"): it lists Paladin, after which Pick Alignment offers Lawful
//     Good only, and the roll meets CotAB's minimums (STR 12, INT 9, WIS 13, CON 9, CHA 17) with hit
//     points no more than a d10 and the Constitution bonus;
//   - Modify's Max brings the paladin's Strength to 18(00) (18/100), as a fighter's (the fighter's 18/xx rule
//     counts the paladin, #380).
import { addToParty, fullSheet, modifyToMaximum } from "./acceptance/party.mjs";
import { startGame } from "./acceptance/harness.mjs";

const env = { POR_GAME_SOURCE: process.env.POR_GAME_SOURCE ?? "original" };
const humanClasses = async (game) => {
  game.expect(/Create New Character/, "The first menu offers Create New Character.");
  await game.press("c");
  await game.selectLine(/^Human$/);
  await game.press("enter");
  await game.selectLine(/^Male$/);
  await game.press("enter");
  return game.rows().map((row) => row.trim()).filter(Boolean);
};

const classic = await startGame({ pregen: false, env, seconds: 300 });
try {
  const offered = await humanClasses(classic);
  if (offered.includes("Paladin")) classic.fail(`Classic offers a human Paladin: ${offered.join(", ")}.`);
  console.log(`Classic offers a human: ${offered.filter((row) => /^(Cleric|Fighter|Magic-User|Thief|Paladin)$/.test(row)).join(", ")}.`);
} finally {
  classic.close();
}

const game = await startGame({ pregen: false, env, seconds: 600 });
try {
  if (!await game.send(":presentation enhanced")) game.fail("The runner refused :presentation enhanced.");
  const offered = await humanClasses(game);
  if (!offered.includes("Paladin")) game.fail(`Enhanced offers a human no Paladin: ${offered.join(", ")}.`);
  console.log(`Enhanced offers a human: ${offered.filter((row) => /^(Cleric|Fighter|Magic-User|Thief|Paladin)$/.test(row)).join(", ")}.`);
  await game.selectLine(/^Paladin$/);
  await game.press("enter");
  const alignments = game.rows().map((row) => row.trim()).filter((row) => /^(Lawful|Neutral|Chaotic|True)/.test(row));
  if (alignments.join() !== "Lawful Good") game.fail(`A paladin is offered ${alignments.join(", ")}, not Lawful Good alone.`);
  await game.selectLine(/^Lawful Good$/);
  await game.press("enter", /Keep this character\? Yes No\s*$/, "After the alignment the game shows the roll.");
  const rolled = fullSheet(game.frame);
  if (rolled?.classes !== "Paladin") game.fail(`The rolled character's class is ${rolled?.classes}.`);
  await game.press("y", /Character name:/, "Yes keeps the roll.");
  for (const letter of "GALAHAD") await game.press(letter);
  await game.press("enter", /Head Body Keep\s*$/, "The portrait follows the name.");
  await game.press("k", /Parts color-1 color-2 Size Exit\s*$/, "Keep takes the portrait.");
  await game.press("e", /Is this icon ok\? Yes No\s*$/, "Exit leaves the icon.");
  await game.press("y", /Create New Character/, "Yes ends the creation.");
  const score = (field) => parseInt(String(rolled[field]), 10);
  for (const [field, minimum] of [["STR", 12], ["INT", 9], ["WIS", 13], ["CON", 9], ["CHA", 17]]) {
    if (score(field) < minimum) game.fail(`The paladin's ${field} is ${rolled[field]}, under ${minimum}.`);
  }
  const constitutionBonus = Math.max(0, Math.min(2, score("CON") - 14));
  if (+rolled.hp < 1 || +rolled.hp > 10 + constitutionBonus) game.fail(`The paladin has ${rolled.hp} hit points, more than a d10 and ${constitutionBonus}.`);
  console.log(`Rolled: ${["STR", "INT", "WIS", "DEX", "CON", "CHA"].map((field) => `${field} ${rolled[field]}`).join(", ")}, HP ${rolled.hp}.`);
  await addToParty(game, ["GALAHAD"]);
  const maxed = await modifyToMaximum(game, "GALAHAD", ["STR"]);
  if (String(maxed.STR) !== "18(00)") game.fail(`Max brings the paladin's Strength to ${maxed.STR}, not 18(00), the game's 18/100.`);
  console.log(`Max brings the paladin's Strength to ${maxed.STR}.`);
} finally {
  game.close();
}
