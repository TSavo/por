// npx tsx tools/verify-character-progress.ts: the trainer's race limits (#398), case by case as
// ovl16 2a5e-2b6b tests them (1.0; 1.3 is the same code at 2a75). Race 1-5 fighters and race 4
// clerics stop at these levels; strength is the record's byte at +0x10 (17, 18, or lower).
import { deepStrictEqual } from "node:assert/strict";
import { raceClosed } from "./character-progress.js";

const closedLevels = (race: number, classId: number, strength: number) =>
  Array.from({ length: 13 }, (_, level) => level + 1).filter((level) => raceClosed(race, classId, level, strength));
const fighter = 2, cleric = 0;
deepStrictEqual([16, 17, 18].map((s) => closedLevels(1, fighter, s)), [[7], [8], []]);
deepStrictEqual([16, 17, 18].map((s) => closedLevels(2, fighter, s)), [[5, 7], [6, 7], [7]]);
deepStrictEqual([16, 17, 18].map((s) => closedLevels(3, fighter, s)), [[5, 6], [5, 6], [6]]);
deepStrictEqual([16, 17, 18].map((s) => closedLevels(4, fighter, s)), [[6, 8], [7, 8], [8]]);
deepStrictEqual([16, 17, 18].map((s) => closedLevels(5, fighter, s)), [[4, 6], [5, 6], [6]]);
deepStrictEqual(closedLevels(4, cleric, 10), [5]);
for (const race of [0, 6, 7]) deepStrictEqual(closedLevels(race, fighter, 16), []);
for (const classId of [1, 3, 4, 5, 6, 7]) for (const race of [1, 2, 3, 4, 5]) deepStrictEqual(closedLevels(race, classId, 16), []);
console.log("verified the trainer's race limits by class, level and strength");

// Effects (#398): a record's effect list in memory, read back by the names in the game's spell table.
// Uses the shipped game (game/) unless POR_GAMEDATA names original files.
{
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { Cpu } = await import("../src/cpu/machine.js");
  const { loadTranslation } = await import("../src/runtime/bindings.js");
  const { overlayFile, programImage } = await import("../src/runtime/game-data.js");
  const { installImage, installProgram } = await import("../src/runtime/overlay.js");
  const { characterProgress } = await import("./character-progress.js");
  const cpu = new Cpu();
  let boot;
  if (process.env.POR_GAMEDATA) {
    const read = (name: string) => readFileSync(join(process.env.POR_GAMEDATA!, name));
    const overlays = read("GAME.OVR");
    await loadTranslation(overlays);
    boot = installProgram(cpu, read("START.EXE"), overlays);
  } else {
    const read = (name: string) => readFileSync(join("game", name));
    const program = JSON.parse(read("program.json").toString());
    const overlays = overlayFile(program, read);
    await loadTranslation(overlays);
    boot = installImage(cpu, programImage(program, read), overlays);
  }
  cpu.ss = boot.ss;
  cpu.sp = boot.sp;
  const member = { segment: 0x8000, offset: 0 };
  for (let i = 0; i < 0x11d; i++) cpu.write8(member.segment, i, 0);
  deepStrictEqual(characterProgress(cpu, member).effects, undefined, "No effects, no line");
  // Nodes laid out as Add Effect (code.addAffect) makes them: type, time (word), data, flag, next (far),
  // the list's head a far pointer at +0x7f. Bless (effect 1) for 6, Protection From Evil (effect 8)
  // lasting (time 0), and the paladin's daily timer (0x8c), which no spell names.
  const nodes = [[8, 0], [1, 6], [0x8c, 1440]];
  let link = 0x7f;
  nodes.forEach(([type, time], index) => {
    const at = 0x200 + index * 9;
    cpu.write16(member.segment, link, at);
    cpu.write16(member.segment, link + 2, member.segment);
    cpu.write8(member.segment, at, type!);
    cpu.write16(member.segment, at + 1, time!);
    link = at + 5;
  });
  deepStrictEqual(characterProgress(cpu, member).effects,
    [{ name: "Protection From Evil", lasting: true }, { name: "Bless", lasting: false, minutes: 6 }],
    "Named effects, newest first; the unnamed timer is left out");
  console.log("verified the sheet's effects are the record's list, named by the game's spell table");
  deepStrictEqual(characterProgress(cpu, member).drained, undefined, "Nothing drained, no count");
  cpu.write8(member.segment, 0x74, 2);
  deepStrictEqual(characterProgress(cpu, member).drained, 2, "The drain's own count");
  cpu.write8(member.segment, 0x74, 0xff);
  deepStrictEqual(characterProgress(cpu, member).drained, undefined, "A blank 0xff record is no drain");
  console.log("verified the sheet's drained levels are the record's own count (+0x74), blanks left out");
}
