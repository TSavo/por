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
import { fileURLToPath } from "node:url";
import { addToParty, createCharacter, fullSheet, modifyToMaximum } from "./acceptance/party.mjs";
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
  const constitutionBonus = Math.max(0, Math.min(4, score("CON") - 14));
  if (+rolled.hp < 1 || +rolled.hp > 10 + constitutionBonus) game.fail(`The paladin has ${rolled.hp} hit points, more than a d10 and ${constitutionBonus}.`);
  console.log(`Rolled: ${["STR", "INT", "WIS", "DEX", "CON", "CHA"].map((field) => `${field} ${rolled[field]}`).join(", ")}, HP ${rolled.hp}.`);
  await addToParty(game, ["GALAHAD"]);
  const maxed = await modifyToMaximum(game, "GALAHAD", ["STR", "CON", "HP"]);
  if (String(maxed.STR) !== "18(00)") game.fail(`Max brings the paladin's Strength to ${maxed.STR}, not 18(00), the game's 18/100.`);
  if (maxed.CON !== "18" || maxed.hp !== 14) game.fail(`A human paladin at maximum has CON ${maxed.CON} and ${maxed.hp} HP; expected CON 18 and 14 HP.`);
  console.log(`Max brings the paladin's Strength to ${maxed.STR}.`);
} finally {
  game.close();
}

// Training (qa/fixtures/paladin-at-gate, slot H) at the clerics' hall (the paladin's trainer bits are
// fighter or cleric): ELSPETH, a level 7 paladin with 175,001 experience, trains to 8; AELAR, a level 8
// paladin with 999,999, does not train: CotAB's table, closed after level 8 as POR closes the fighter.
if (process.env.POR_PALADIN_TRAINING !== "off") {
  const { loadParty } = await import("./acceptance/party.mjs");
  const { train } = await import("./acceptance/party-care.mjs");
  const fixture = fileURLToPath(new URL("../qa/fixtures/paladin-at-gate/", import.meta.url));
  const trainee = await loadParty({ env: { ...env, POR_TRACE_CLASS_RULES: "1" }, seconds: 1200 }, fixture, "H");
  try {
    // Protection from Evil, with no end, on each paladin from the first prompt after the load.
    const affects = () => trainee.reported().split("\n").filter((line) => line.startsWith("POR_PALADIN_AFFECTS ")).at(-1)?.slice(20) ?? "";
    // AELAR, a paladin, was saved with a disease (0x2c = 44): immunity takes it off at the first prompt.
    if (affects().split(/[;,]/).includes("44")) trainee.fail(`A paladin still has a disease: effects "${affects()}".`);
    if (!affects() || !affects().split(";").every((one) => one.split(",").includes("8"))) trainee.fail(`The loaded paladin's effects are "${affects()}", without Protection from Evil (8).`);
    console.log(`The loaded paladins have Protection from Evil and no disease (effects ${affects()}; AELAR was saved with disease 44).`);
    const level = async () => {
      await trainee.viewSheet("ELSPETH");
      const sheet = fullSheet(trainee.frame);
      await trainee.press("e", undefined, "", { mayChangeNothing: true });
      return sheet;
    };
    const before = await level();
    if (String(before.classes) !== "Paladin" || String(before.level) !== "7") trainee.fail(`ELSPETH is ${before.classes} ${before.level}, not a level 7 Paladin.`);
    // From the gate past the Temple of Sune's door, as the Slums walk goes (tools/acceptance/slums.mjs).
    await trainee.walk("EN");
    await trainee.press("y", /Heal View Pool Appraise Exit\s*$/, "YES opens the temple menu.");
    await trainee.press("e", /Area Cast View Encamp Search Look\s*$/, "Exit leaves the temple.");
    await trainee.walk("SENNEEEENN");
    await trainee.walk("W");
    trainee.expect(/'WE TRAIN ONLY CLERICS HERE\. DO YOU WANT TO TRAIN\?' Yes No\s*$/, "The trainer at (5,0) trains clerics and asks.");
    await trainee.press("y", /Train Character/, "YES opens the trainer's party menu.");
    const eighth = await train(trainee, "ELSPETH");
    const ninth = await train(trainee, "AELAR");
    if (!eighth.trained || !/level 8 Paladin/.test(eighth.text)) trainee.fail(`ELSPETH did not train to level 8: ${JSON.stringify(eighth)}.`);
    if (ninth.trained) trainee.fail(`A level 8 paladin trained further: ${ninth.text}`);
    await trainee.press("b", undefined, "", { mayChangeNothing: true });
    const after = await level();
    if (String(after.level) !== "8") trainee.fail(`After training ELSPETH is level ${after.level}, not 8.`);
    // The game's recompute after training: 3/2 attacks (+0xa1 = 3) and the fighter's level-8 saves
    // (10, 11, 12, 12, 13) less 2, for each paladin (ELSPETH 8 and AELAR 8 alike).
    const rules = trainee.reported().split("\n").filter((line) => line.startsWith("POR_PALADIN_RULES ")).at(-1)?.slice(18) ?? "";
    const elspeth = rules.split(";").find((one) => one.startsWith("ELSPETH="))?.slice(8);
    if (elspeth !== "8:3:8,9,10,10,11") trainee.fail(`After training to 8 the paladin's level:attacks:saves are ${rules}, not 8:3:8,9,10,10,11.`);
    console.log(`After training, the level 8 paladin's level:attacks:saves are ${elspeth}.`);
    console.log(`The paladin trained from 7 to 8 at the clerics' hall; a level 8 paladin with 999,999 experience: ${ninth.refused}.`);
  } finally {
    trainee.close();
  }
}

// Heal and Cure (qa/fixtures/paladin-at-gate, slot H): on ELSPETH's sheet (View) the runner offers
// Heal and Cure; Heal gives CAELUM (8 of 9) his point ("feels better") and is then gone for the day;
// Cure on someone well says "is not diseased". Both timers are effects on the paladin, so a save in
// slot I and a load of it keep the day's Heal used; the DOS export of slot I still writes its files,
// and the original program's own code (POR_CLASS_RULES=off) loads it.
if (process.env.POR_PALADIN_POWERS !== "off") {
  const { cpSync, mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { execFileSync } = await import("node:child_process");
  const { loadParty, saveGame } = await import("./acceptance/party.mjs");
  const { makeCamp } = await import("./acceptance/party-care.mjs");
  const fixture = fileURLToPath(new URL("../qa/fixtures/paladin-at-gate/", import.meta.url));
  const kept = mkdtempSync(join(tmpdir(), "por-paladin-powers-"));
  const viewElspeth = async (game) => {
    await game.viewSheet("ELSPETH");
    if (!game.frame.paladinPowers) game.fail(`ELSPETH's sheet offers no Heal or Cure: ${game.menu()}`);
    return game.frame.paladinPowers;
  };
  try {
    const game = await loadParty({ env, seconds: 900 }, fixture, "H");
    try {
      const powers = await viewElspeth(game);
      const caelum = powers.party.indexOf("CAELUM");
      if (!powers.heal || !powers.cure || caelum < 0) game.fail(`The paladin's powers are ${JSON.stringify(powers)}.`);
      await game.send(`:lay-on-hands ${caelum}`);
      const said = game.frame.paladinMessage;
      if (said !== "CAELUM feels better.") game.fail(`Heal on CAELUM said ${JSON.stringify(said)}.`);
      if (game.frame.paladinPowers?.heal) game.fail("Heal is still offered after the day's Heal.");
      await game.send(`:cure-disease ${caelum}`);
      if (game.frame.paladinMessage !== "CAELUM is cured of disease.") game.fail(`Cure on a diseased CAELUM said ${JSON.stringify(game.frame.paladinMessage)}.`);
      const left = game.frame.paladinPowers?.curesLeft;
      if (left !== 1) game.fail(`The level 7 paladin has ${left} weekly cures left after one Cure.`);
      await game.send(`:cure-disease ${caelum}`);
      if (game.frame.paladinMessage !== "CAELUM is not diseased.") game.fail(`Cure on a cured CAELUM said ${JSON.stringify(game.frame.paladinMessage)}.`);
      console.log(`Heal: "${said}"; Heal then gone for the day; Cure: "CAELUM is cured of disease." (cures left ${left} of 2), then "CAELUM is not diseased.".`);
      await game.press("e", undefined, "", { mayChangeNothing: true });
      await makeCamp(game);
      await saveGame(game, "I");
      cpSync(game.saves, kept, { recursive: true });
    } finally {
      game.close();
    }
    const again = await loadParty({ env, seconds: 900 }, kept, "I");
    try {
      const powers = await viewElspeth(again);
      if (powers.heal) again.fail("After a save and a load the day's Heal is offered again.");
      if (powers.curesLeft !== 1) again.fail(`After reloading, the paladin has ${powers.curesLeft} weekly cures left, expected one.`);
      console.log("After reloading slot I, the daily Heal stays used and one weekly Cure remains.");
    } finally {
      again.close();
    }
    const exported = execFileSync(process.execPath, ["--import", "tsx", "tools/export-dos-save.ts", kept, "I"], { encoding: "utf8" });
    console.log(`DOS export of slot I: ${exported.trim().split("\n").at(-1)}`);
    const original = await loadParty({ env: { ...env, POR_CLASS_RULES: "off" }, seconds: 900 }, kept, "I");
    try {
      console.log(`The original program's code loads slot I: ${original.menu()}`);
    } finally {
      original.close();
    }
  } finally {
    rmSync(kept, { recursive: true, force: true });
  }
}

// The party rule (qa/fixtures/paladin-roster: ELSPETH a paladin, FINN Chaotic Evil): with ELSPETH in
// the party, Add refuses FINN ("ELSPETH will tolerate no evil!") and takes BRENNAN; with FINN in the
// party, Add refuses ELSPETH ("Paladins do not join with evil scum."). CotAB's ovr018.cs.
if (process.env.POR_PALADIN_PARTY !== "off") {
  const { cpSync, mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const roster = fileURLToPath(new URL("../qa/fixtures/paladin-roster/roster.json", import.meta.url));
  const tryAdd = async (game, name, key = "a") => {
    await game.selectLine(new RegExp(`^${name}$`));
    const before = game.reported().length;
    await game.press(key, undefined, "", { mayChangeNothing: true });
    const rule = game.reported().slice(before).split("\n").find((line) => line.startsWith("POR_PARTY_RULE "))?.slice(15);
    if (rule && game.frame.partyRefusal !== rule) game.fail("Add refused the character without sending its reason to the player.");
    return { added: game.rows().some((row) => row.trim() === `* ${name}`), rule };
  };
  for (const [first, second, expected] of [["ELSPETH", "FINN", "ELSPETH will tolerate no evil!"], ["FINN", "ELSPETH", "Paladins do not join with evil scum."]]) {
    const saves = mkdtempSync(join(tmpdir(), "por-paladin-party-"));
    cpSync(roster, join(saves, "roster.json"));
    const game = await startGame({ pregen: false, saves, env, seconds: 600 });
    try {
      for (let presses = 0; !/Add Character to Party/.test(game.text()) && presses < 12; presses++) await game.press("enter", undefined, "", { mayChangeNothing: true });
      if (first === "FINN") {
        await game.send(":presentation enhanced");
        await createCharacter(game, { name: "ROWE", gender: "Female", race: "Human", classes: "Paladin", alignment: "Lawful Good" });
      }
      await game.press("a", /Add a character: Add Exit\s*$/, "A opens the list of characters to add.");
      const one = await tryAdd(game, first);
      if (!one.added) game.fail(`${first} was not added to an empty party.`);
      const two = await tryAdd(game, second, first === "ELSPETH" ? "A" : "key a");
      if (two.added || two.rule !== expected) game.fail(`Adding ${second} beside ${first}: added ${two.added}, rule ${JSON.stringify(two.rule)}.`);
      if (first === "ELSPETH") {
        const three = await tryAdd(game, "BRENNAN");
        if (!three.added) game.fail("BRENNAN (Lawful Good) was not added beside the paladin.");
      }
      if (first === "FINN") {
        const newlyCreated = await tryAdd(game, "ROWE");
        if (newlyCreated.added || newlyCreated.rule !== expected) game.fail("A paladin created during this session joined an evil party.");
      }
      console.log(`With ${first} in the party, Add refuses ${second}: "${two.rule}".`);
    } finally {
      game.close();
      rmSync(saves, { recursive: true, force: true });
    }
  }
}

await import("./verify-paladin-duel.mjs");
