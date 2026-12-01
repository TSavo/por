// Run with node --import tsx tools/verify-class-hit-dice.mjs, using POR_GAME_SOURCE and POR_GAMEDATA.
// Inspect the actual dice passed to Roll Dice and the adjustment the native HP routine returns.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Cpu } from "../src/cpu/machine.ts";
import { code, data, gameVersion, loadTranslation, segment as unit } from "../src/runtime/bindings.ts";
import { overlayFile, programImage } from "../src/runtime/game-data.ts";
import { installImage, installProgram, overlayCallObservers } from "../src/runtime/overlay.ts";
import { installClassRules } from "./class-rules.ts";
import { callOriginal } from "./original-call.ts";

const cpu = new Cpu();
let boot;
if (process.env.POR_GAME_SOURCE === "port") {
  const read = name => readFileSync(join("game", name));
  const program = JSON.parse(read("program.json").toString());
  const overlays = overlayFile(program, read);
  await loadTranslation(overlays);
  boot = installImage(cpu, programImage(program, read), overlays);
} else {
  const read = name => readFileSync(join(process.env.POR_GAMEDATA, name));
  const overlays = read("GAME.OVR");
  await loadTranslation(overlays);
  boot = installProgram(cpu, read("START.EXE"), overlays);
}
cpu.ss = boot.ss;
cpu.sp = boot.sp;
const segment = 0x8000;
const args = [segment, 0];
const firstRelease = gameVersion() === "1.0";
const conBonus = { slice: 16, at: firstRelease ? 0x3f01 : 0x3f31 };
const hitDice = { slice: 16, at: firstRelease ? 0x4209 : 0x4235 };
const roll = code.rollDice;
const dice = [];
overlayCallObservers.set(cpu, call => {
  if (call.sliceIndex === roll.slice && call.procedure === roll.at) {
    dice.push([cpu.read16(cpu.ss, cpu.sp + 6) & 255, cpu.read16(cpu.ss, cpu.sp + 4) & 255]);
  }
});

function check(classId, level, con, expectedBonus, expectedDice) {
  cpu.write8(segment, 0x2f, classId);
  cpu.write8(segment, 0x14, con);
  for (let i = 0; i < 8; i++) cpu.write8(segment, 0x96 + i, 0);
  if (classId === 10) cpu.write8(segment, 0x96, level);
  cpu.write8(segment, 0x96 + (classId === 10 ? 4 : classId), level);
  const actual = callOriginal(cpu, conBonus, args) & 255;
  assert.equal(actual, expectedBonus, `class ${classId}, level ${level}, CON ${con} adjustment`);
  dice.length = 0;
  callOriginal(cpu, hitDice, [...args, 255]);
  assert.deepEqual(dice, expectedDice, `class ${classId}, level ${level}, native dice`);
}

// Stock POR does not distinguish a trained ranger's dice or give a ranger fighter CON.
check(4, 2, 18, 2, [[2, 8]]);
installClassRules(cpu);
check(4, 1, 14, 0, [[2, 8]]);
check(4, 1, 17, 6, [[2, 8]]);
check(4, 1, 18, 8, [[2, 8]]);
check(4, 2, 18, 4, [[1, 8]]);
check(10, 1, 18, 10, [[1, 8], [2, 8]]);
check(10, 2, 18, 6, [[1, 8], [1, 8]]);
check(3, 1, 17, 3, [[1, 10]]);
check(3, 1, 18, 4, [[1, 10]]);
check(2, 1, 18, 4, [[1, 10]]);
check(0, 1, 18, 2, [[1, 8]]);
// Modify's Max HP calculation reads the current actor's Constitution. Its job
// is to set the limits for a newly created character in the character editor.
cpu.write16(unit.data, data.actor, 0);
cpu.write16(unit.data, data.actor + 2, segment);
const maxHp = { slice: 16, at: firstRelease ? 0x405d : 0x408c };
function setup(classId, level) {
  cpu.mem.fill(0, cpu.linear(segment, 0), cpu.linear(segment, 0x120));
  cpu.write8(segment, 0x2f, classId);
  cpu.write8(segment, 0x14, 18);
  cpu.write8(segment, 0x2e, classId === 10 ? 4 : 7);
  if (classId === 10) cpu.write8(segment, 0x96, level);
  cpu.write8(segment, 0x96 + (classId === 10 ? 4 : classId), level);
}
for (const [classId, expected] of [[2, 14], [3, 14], [4, 24], [10, 17], [0, 10]]) {
  setup(classId, 1);
  assert.equal(callOriginal(cpu, maxHp, args) & 255, expected, `Max HP at CON 18 for class ${classId}`);
}

for (const [id, targets] of [
  [3, [2751, 5501, 12001, 24001, 45001, 95001, 175001]],
  [4, [2251, 4501, 10001, 20001, 40001, 90001, 150001]],
]) {
  for (const [index, required] of [...targets, -1].entries()) {
    const at = data.classExperience + 56 * id + 4 * (index + 2);
    const target = cpu.read16(unit.data, at) | cpu.read16(unit.data, at + 2) << 16;
    assert.equal(target, required, `class ${id}, XP entry for level ${index + 2}`);
  }
}

function combatStats(id, level) {
  setup(id, level);
  callOriginal(cpu, code.recomputeCharacter, args);
  return {
    toHit: cpu.read8(segment, 0x2d),
    saves: Array.from({ length: 5 }, (_, i) => cpu.read8(segment, 0x6d + i)),
    halfAttacks: cpu.read8(segment, 0xa1),
  };
}
for (let level = 1; level <= 8; level++) {
  const fighter = combatStats(2, level);
  const cleric = combatStats(0, level);
  for (const id of [3, 4, 10]) {
    const stats = combatStats(id, level);
    assert.equal(stats.toHit, id === 10 ? Math.max(fighter.toHit, cleric.toHit) : fighter.toHit);
    const saves = fighter.saves.map((target, i) => {
      if (id === 3) return target - 2;
      if (id === 10) return Math.min(target, cleric.saves[i]);
      return target;
    });
    assert.deepEqual(stats.saves, saves, `class ${id} level ${level}, five saving throws`);
    assert.equal(stats.halfAttacks, level >= (id === 3 ? 7 : 8) ? 3 : 2,
      `class ${id} level ${level}, attacks per two rounds`);
  }
}
console.log(`Passed native HP rolls, CON, Max HP, XP rows, derived attack and save checks for ${process.env.POR_GAME_SOURCE}, version ${gameVersion()}.`);
