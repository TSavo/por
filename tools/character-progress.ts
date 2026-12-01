import type { Cpu } from "../src/cpu/machine.js";
import { data, segment as unit } from "../src/runtime/bindings.js";
import type { Character } from "./original-call.js";
import { spellInfo } from "./spell-info.js";

/**
 * Character More Info, first part (#398): each class's next level and whether the character could
 * train for it now, by the trainer's own rule (ovl16 2997 in 1.0, 29ae in 1.3; the two builds run the
 * same test). For each class with a level, the trainer:
 *
 * - closes some levels by race (record +0x2e) and strength (record +0x10): fighters of races 1-5 and
 *   clerics of race 4 stop where `raceClosed` says (2a5e-2b6b);
 * - reads the experience for the next level from the class's table, 14 dwords a class (2b78);
 * - lets the class train when that is above zero and the character's experience (record +0xac, one
 *   total for every class) has reached it, or when the game's free-training flag is set (2b9a-2bde).
 *
 * The trainer also wants 1,000 gold, a character who is well, and a school that teaches the class;
 * those belong to the visit, not the character, and are left to the trainer. Reading only.
 */

const record = { strength: 0x10, race: 0x2e, drainedLevels: 0x74, thiefSkills: 0x77, levels: 0x96, thiefLevel: 0x9c, experience: 0xac };
const classNames = ["Cleric", "Druid", "Fighter", "Paladin", "Ranger", "Magic-User", "Thief", "Monk"];
const cleric = 0, fighter = 2;

export interface ClassProgress {
  name: string;
  level: number;
  /** Experience for the next level, when the class has one. */
  next?: number;
  /** The trainer would train this class now (fee, health and school aside). */
  ready: boolean;
  /** Why there is no next level: the race's limit, or the class's own table. */
  closed?: "race" | "class";
}
export interface CharacterProgress {
  experience: number;
  classes: ClassProgress[];
  /**
   * A thief's skills, in percent, as the game keeps them on the record (+0x77 to +0x7e) and tests
   * them (ovl14 0544 Open Locks, ovl03 1624 Find Traps): Pick Pockets, Open Locks, Find/Remove
   * Traps, Move Silently, Hide in Shadows, Hear Noise, Climb Walls, Read Languages. ovl23 0333
   * writes them from the thief level, race and dexterity tables when the thief's level changes.
   */
  thiefSkills?: number[];
  /**
   * A cleric's Turn Undead against undead types 1-10 (skeleton to vampire), as the combat routine
   * (ovl13 116a) reads it: the d20 score needed to turn; 0 or less destroys; 99 cannot.
   */
  turnUndead?: number[];
  /**
   * The character's active effects that a spell or item of this game names (spell table byte 10):
   * the record's list at +0x7f, nodes of type, time (word), data, flag, next (far). A time of 0 never
   * runs out; otherwise it counts the game's minutes left (slice 20 proc 0000 advances time in units
   * of 1, 10, 60 and 1440 minutes by the table at ds:0x363a and takes them off each node's time).
   * Effects no spell names (the game's own markers and timers) are left out.
   */
  effects?: { name: string; lasting: boolean; minutes?: number }[];
  /**
   * Levels lost to energy drain, as the game counts them on the record (+0x74): the drain (ovl12 2122)
   * adds one per level taken; training (ovl16 2f48) and the restoring spell (slice 22 2c43) take one off.
   */
  drained?: number;
  /** The d20 roll that saves for each of the five kinds, and half attacks a round (#521, tools/character-saves.ts). */
  saves?: number[];
  halfAttacks?: number;
}

/** The trainer's race limits, as ovl16 2a5e-2b6b tests them. */
export function raceClosed(race: number, classId: number, level: number, strength: number): boolean {
  if (classId === cleric) return race === 4 && level === 5;
  if (classId !== fighter) return false;
  switch (race) {
    case 1: return level === 8 && strength === 17 || level === 7 && strength < 17;
    case 2: return level === 7 || level === 6 && strength === 17 || level === 5 && strength < 17;
    case 3: return level === 6 || level === 5 && strength < 18;
    case 4: return level === 8 || level === 7 && strength === 17 || level === 6 && strength < 17;
    case 5: return level === 6 || level === 5 && strength === 17 || level === 4 && strength < 17;
    default: return false;
  }
}

const signed32 = (cpu: Cpu, segment: number, offset: number) =>
  (cpu.read16(segment, offset) | cpu.read16(segment, (offset + 2) & 0xffff) << 16);

export function characterProgress(cpu: Cpu, member: Character): CharacterProgress {
  const at = (field: number) => (member.offset + field) & 0xffff;
  const experience = signed32(cpu, member.segment, at(record.experience));
  const progress: CharacterProgress = { experience: experience >>> 0, classes: classProgress(cpu, member) };
  return moreProgress(cpu, member, progress);
}

/** Each class's level and next level, by the trainer's own test. */
export function classProgress(cpu: Cpu, member: Character): ClassProgress[] {
  const at = (field: number) => (member.offset + field) & 0xffff;
  const byte = (field: number) => cpu.read8(member.segment, at(field));
  const experience = signed32(cpu, member.segment, at(record.experience));
  const free = cpu.read8(unit.data, data.freeTraining) !== 0;
  const classes: ClassProgress[] = [];
  for (let classId = 0; classId < classNames.length; classId++) {
    const level = byte(record.levels + classId);
    if (level <= 0 || level > 127) continue;
    const name = classNames[classId]!;
    if (raceClosed(byte(record.race), classId, level, byte(record.strength))) {
      classes.push({ name, level, ready: false, closed: "race" });
      continue;
    }
    const next = level + 1 < 14 ? signed32(cpu, unit.data, data.classExperience + classId * 0x38 + (level + 1) * 4) : 0;
    if (next <= 0) classes.push({ name, level, ready: false, closed: "class" });
    else classes.push({ name, level, next, ready: free || experience >= next });
  }
  return classes;
}

/** True when the trainer would train one of the character's classes now (fee, health and school aside). */
export function readyToTrain(cpu: Cpu, member: Character): boolean {
  return classProgress(cpu, member).some(({ ready }) => ready);
}

function moreProgress(cpu: Cpu, member: Character, progress: CharacterProgress): CharacterProgress {
  const at = (field: number) => (member.offset + field) & 0xffff;
  const byte = (field: number) => cpu.read8(member.segment, at(field));
  const clericLevel = byte(record.levels + cleric);
  if (clericLevel > 0 && clericLevel < 128) {
    const column = clericLevel <= 8 ? clericLevel : clericLevel <= 13 ? 9 : 10;
    progress.turnUndead = Array.from({ length: 10 }, (_, index) =>
      cpu.read8(unit.data, data.turnUndead + (index + 1) * 10 + column) << 24 >> 24);
  }
  const effects = activeEffects(cpu, member);
  if (effects.length) progress.effects = effects;
  // A drain can take at most the 13 levels the class tables hold. The Curate's record ships with
  // 0xff in both drain bytes, a blank, not 255 levels taken.
  const drained = byte(record.drainedLevels);
  if (drained && drained <= 13) progress.drained = drained;
  if (byte(record.thiefLevel) > 0) progress.thiefSkills = Array.from({ length: 8 }, (_, skill) => byte(record.thiefSkills + skill));
  return progress;
}

/** Effect type to the first spell or item (ids 1-67) whose table names it. */
function effectNames(cpu: Cpu): Map<number, string> {
  const names = new Map<number, string>();
  for (let id = 1; id <= 67; id++) {
    const spell = spellInfo(cpu, id);
    if (spell && spell.effect && spell.name.trim() && !names.has(spell.effect)) names.set(spell.effect, spell.name.trim());
  }
  return names;
}

function activeEffects(cpu: Cpu, member: Character): { name: string; lasting: boolean; minutes?: number }[] {
  const names = effectNames(cpu);
  const found = new Map<string, number>(); // minutes left; 0 never runs out
  let segment = member.segment, at = (member.offset + 0x7f) & 0xffff;
  for (let count = 0; count < 64; count++) {
    const offset = cpu.read16(segment, at), next = cpu.read16(segment, (at + 2) & 0xffff);
    if (!offset && !next) break;
    segment = next;
    const name = names.get(cpu.read8(segment, offset));
    const time = cpu.read16(segment, (offset + 1) & 0xffff);
    if (name) {
      const before = found.get(name);
      found.set(name, before === undefined ? time : before === 0 || time === 0 ? 0 : Math.max(before, time));
    }
    at = (offset + 5) & 0xffff;
  }
  return [...found].map(([name, time]) => time === 0 ? { name, lasting: true } : { name, lasting: false, minutes: time });
}
