// npm run verify:ranger with POR_GAME_SOURCE=port, or original and POR_GAMEDATA.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync, rmSync } from "node:fs";
import { makeRangerCheckpoint, makeRangerTrainingFixture } from "./acceptance/ranger-fixture.mjs";
import { makeCamp, train } from "./acceptance/party-care.mjs";
import { startGame } from "./acceptance/harness.mjs";
import { addToParty, createCharacter, fullSheet, loadParty, modifyToMaximum, saveGame } from "./acceptance/party.mjs";

const env = { POR_GAME_SOURCE: process.env.POR_GAME_SOURCE ?? "port" };
const expectedAlignments = ["Lawful Good", "Neutral Good", "Chaotic Good"];
const characters = [
  { name: "ROWAN", race: "Human", classes: "Ranger", alignment: "Lawful Good" },
  { name: "ASTER", race: "Half-Elf", classes: "Ranger", alignment: "Neutral Good" },
  { name: "HOLLY", race: "Half-Elf", classes: "Cleric/Ranger", alignment: "Chaotic Good" },
];

async function choose(game, name) {
  await game.selectLine(new RegExp(`^${name}$`));
  await game.press("enter");
}

async function checkMenu(character, enhanced) {
  const game = await startGame({ pregen: false, env });
  try {
    if (enhanced) await game.send(":presentation enhanced");
    await game.press("c");
    await choose(game, character.race);
    await choose(game, "Male");
    const offered = game.rows().map(row => row.trim());
    const want = enhanced ? (character.race === "Human" ? ["Ranger"] : ["Ranger", "Cleric/Ranger"]) : [];
    assert.deepEqual(offered.filter(name => name.includes("Ranger")).sort(), want.sort(),
      `${character.race}, ${enhanced ? "Enhanced" : "Classic"}: ${offered.filter(Boolean).join(", ")}`);
    const classes = offered.filter(row => /^(Cleric|Fighter|Magic-User|Thief|Paladin|Ranger)(?:\/(?:Cleric|Fighter|Magic-User|Thief|Ranger))*$/.test(row));
    if (enhanced) {
      await choose(game, character.classes);
      const alignments = game.rows().map(row => row.trim()).filter(row => /^(Lawful|Neutral|Chaotic|True) /.test(row));
      assert.deepEqual(alignments, expectedAlignments);
    }
    return classes;
  } finally {
    game.close();
  }
}

test("Enhanced and Classic class lists and allowed alignments", async () => {
  const classic = new Map();
  for (const character of characters.slice(0, 2)) {
    classic.set(character.race, await checkMenu(character, false));
  }
  for (const character of characters) {
    const enhanced = await checkMenu(character, true);
    assert.deepEqual(enhanced.filter(kind => kind !== "Paladin" && !kind.includes("Ranger")),
      classic.get(character.race), `All original ${character.race} class choices remain in order`);
  }
});

test("create all three characters and keep their class rules in Classic", async () => {
  const game = await startGame({ pregen: false, env, seconds: 800 });
  try {
    await game.send(":presentation enhanced");
    for (const character of characters) {
      const sheet = await createCharacter(game, { ...character, gender: "Male" });
      assert.equal(sheet.level, character.classes.includes("/") ? "1/1" : "1");
      for (const [stat, minimum] of Object.entries({ STR: 13, INT: 13, WIS: 14, CON: 14 })) {
        assert.ok(Number.parseInt(sheet[stat], 10) >= minimum, `${character.name} ${stat}: ${sheet[stat]}`);
      }
    }
    await addToParty(game, characters.map(({ name }) => name));
    await game.send(":presentation classic");
    for (const character of characters) {
      const sheet = await modifyToMaximum(game, character.name, ["STR", "CON", "HP"]);
      const human = character.race === "Human";
      assert.equal(sheet.STR, human ? "18(00)" : "18(90)");
      assert.equal(sheet.CON, "18");
      // A ranger has two d8 hit dice, each with the fighter's +4 CON bonus.
      assert.equal(sheet.hp, character.classes === "Ranger" ? 24 : 17);
      console.log(`${sheet.name} ${sheet.race} ${sheet.classes} ${sheet.level}: STR ${sheet.STR}, CON ${sheet.CON}, HP ${sheet.hp}.`);
    }
  } finally {
    game.close();
  }
});

async function rangerCheckpoint(folder, slot, run) {
  try {
    const game = await loadParty({ env: { ...env, POR_TRACE_CLASS_RULES: "1" }, seconds: 800 }, folder, slot);
    try {
      await game.send(":presentation enhanced");
      await game.send(":presentation classic");
      await run(game);
    } finally {
      game.close();
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

async function visitClericTrainer(game) {
  await game.walk("EN");
  await game.press("y");
  await game.press("e");
  await game.walk("SENNEEEENNW");
  await game.press("y", /Train Character/);
}

test("ready fighter weapons and armor and train at the New Phlan hall", async () => {
  await rangerCheckpoint(makeRangerTrainingFixture(), "H", async game => {
    await game.viewSheet("AELAR");
    await game.press("i");
    const gear = game.items();
    for (const pattern of [/Sword/i, /Mail|Armor/i]) {
      const item = gear.find(entry => pattern.test(entry.name));
      assert.ok(item, `The fixture must have ${pattern}: ${JSON.stringify(gear)}`);
      await game.selectItem(new RegExp(`^${item.name}$`));
      if (game.items().find(entry => entry.name === item.name).ready) await game.press("r");
      assert.ok(!game.items().find(entry => entry.name === item.name).ready);
      await game.press("r");
      assert.ok(game.items().find(entry => entry.name === item.name).ready, `Ready ${item.name}`);
    }
    await game.press("e");
    await game.press("e");
    await visitClericTrainer(game);
    assert.match((await train(game, "AELAR")).text ?? "", /level 8 Ranger/i);
    const cap = await train(game, "BRENNAN");
    assert.match(cap.refused ?? "", /^Not Enough Experience\.?$/);
    const multi = await train(game, "CAELUM");
    assert.ok(multi.trained, JSON.stringify(multi));
    console.log(`At the level cap the trainer says: ${cap.refused}.`);
    await game.press("b");
    await game.viewSheet("CAELUM");
    const sheet = fullSheet(game.frame);
    assert.equal(sheet.classes, "Cleric/Ranger");
    assert.equal(sheet.level, "2/2");
    await game.press("e");
    await makeCamp(game);
    await saveGame(game, "I");
    const saved = JSON.parse(readFileSync(`${game.saves}/I.json`, "utf8"));
    const record = Buffer.from(saved.party["SAVE\\CHRDATI1.SAV"], "base64");
    assert.equal(record[0x9a], 8, "Trained ranger level");
    assert.equal(record[0xa1], 3, "Three half-attacks at level 8");
    assert.deepEqual([...record.subarray(0x6d, 0x72)], [10, 11, 12, 12, 13], "Level 8 fighter saves");
  });
});

test("each ranger training threshold opens at exactly the required experience", async () => {
  const names = ["AELAR", "BRENNAN", "CAELUM"];
  const thresholds = [2251, 4501, 10001, 20001, 40001, 90001, 150001];
  const cases = thresholds.flatMap((xp, i) => [
    { level: i + 1, xp: xp - 1, shouldTrain: false },
    { level: i + 1, xp, shouldTrain: true },
  ]);
  for (let i = 0; i < cases.length; i += names.length) {
    const trainees = cases.slice(i, i + names.length);
    const folder = makeRangerCheckpoint("guide-party-slums-first-training/H.json", "H", trainees);
    await rangerCheckpoint(folder, "H", async game => {
      await visitClericTrainer(game);
      for (const [index, { level, xp, shouldTrain }] of trainees.entries()) {
        const result = await train(game, names[index]);
        assert.equal(Boolean(result.trained), shouldTrain, `Level ${level} at ${xp} XP: ${JSON.stringify(result)}`);
        if (shouldTrain) assert.match(result.text, new RegExp(`level ${level + 1} Ranger`, "i"));
        else assert.ok(result.refused);
      }
    });
  }
});

test("a cleric/ranger qualifies for the cleric level before the ranger level", async () => {
  const folder = makeRangerCheckpoint("guide-party-slums-first-training/H.json", "H",
    [{ level: 1, cleric: 1, race: 4, xp: 2250 }]);
  await rangerCheckpoint(folder, "H", async game => {
    await visitClericTrainer(game);
    const advanced = await train(game, "AELAR");
    assert.ok(advanced.trained, JSON.stringify(advanced));
    await game.press("b");
    await game.viewSheet("AELAR");
    assert.equal(fullSheet(game.frame).level, "2/1");
  });
});

test("ranger weapon hits in the Slums feeding-kobolds encounter", async () => {
  await rangerCheckpoint(makeRangerCheckpoint("slums-set-portraits/feeding-B.json", "B",
    [{ level: 8, xp: 150001 }, { level: 8, xp: 150001 }, { level: 8, xp: 150001 }]), "B",
    async game => {
      await game.press("up");
      if (/Locked\. Bash Pick Exit/.test(game.menu())) await game.press("b");
      game.expect(/feeding kobolds/i);
      await game.startFight("enter");
      await game.fight();
      const hits = game.reported().split("\n").filter(line => line.startsWith("POR_RANGER_DAMAGE "))
        .map(line => JSON.parse(line.substring("POR_RANGER_DAMAGE ".length)));
      assert.ok(hits.length, "The ranger never dealt bonus damage to a kobold.");
      for (const hit of hits) {
        assert.match(hit.target, /KOBOLD/i);
        assert.equal(hit.level, 8);
        assert.equal(hit.adjusted, hit.base + hit.level);
      }
      console.log(`${hits.length} ranger weapon hits against kobolds received +8 damage.`);
    });
});
