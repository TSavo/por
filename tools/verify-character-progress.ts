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
