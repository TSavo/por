import type { Cpu } from "../src/cpu/machine.js";
import { code, data, segment as unit } from "../src/runtime/bindings.js";
import { raceClosed } from "./character-progress.js";
import { nativeFrame } from "./native-stack.js";
import { pickClassRace } from "./class-rules.js";

/**
 * Races at character creation (#524), Enhanced: each race's ability ranges and its class level limits,
 * from the game's own tables. Creation holds every rolled ability inside the race's range (slice 16 13c8
 * on, data.raceAbilities); the trainer stops a race's fighters and half-elf clerics at the levels
 * `raceClosed` (ovl16 2a5e-2b6b) says, fighters by Strength; every class stops where its experience
 * table ends. Reading only. Idea: Talonius / Brazen Crows (racial modifiers and level limits at creation).
 */
export interface RaceInfo {
  race: number;
  name: string;
  /** STR range for a man and a woman, with the exceptional maximum (0 for none), then INT, WIS, DEX, CON, CHA. */
  strength: { male: [number, number, number]; female: [number, number, number] };
  abilities: [number, number][];
  /** The highest level of each class the race may take, with Strength 16, 17 and 18 where it matters. */
  limits: { name: string; levels: number[] }[];
}
export interface CreationInfo { races: RaceInfo[]; race?: number }

const raceNames = ["", "Dwarf", "Elf", "Gnome", "Half-Elf", "Halfling", "Half-Orc", "Human"];
const classNames = ["Cleric", "Druid", "Fighter", "Paladin", "Ranger", "Magic-User", "Thief", "Monk"];

/** The highest level the class's experience table offers (13 at most). */
function classTop(cpu: Cpu, classId: number): number {
  let top = 1;
  for (let level = 2; level < 14; level++) {
    const low = cpu.read16(unit.data, data.classExperience + classId * 0x38 + level * 4);
    const high = cpu.read16(unit.data, data.classExperience + classId * 0x38 + level * 4 + 2);
    const value = (high << 16 | low) | 0;
    if (value <= 0) break;
    top = level;
  }
  return top;
}

export function raceInfo(cpu: Cpu, race: number): RaceInfo {
  const byte = (index: number) => cpu.read8(unit.data, data.raceAbilities + race * 16 + index);
  const abilities = [0, 1, 2, 3, 4].map((ability) => [byte(6 + ability * 2), byte(7 + ability * 2)] as [number, number]);
  // The race's classes as Pick Class lists them: single classes only (ids below 8).
  const count = cpu.read8(unit.data, data.raceClasses + race * 12);
  const offered = new Set<number>();
  for (let i = 0; i < count; i++) {
    const id = cpu.read8(unit.data, data.raceClasses + race * 12 + 1 + i);
    if (id < 8) offered.add(id);
  }
  const limits = [...offered].sort((a, b) => a - b).map((classId) => {
    const top = classTop(cpu, classId);
    const levels = [16, 17, 18].map((strength) => {
      for (let level = 1; level < top; level++) if (raceClosed(race, classId, level, strength)) return level;
      return top;
    });
    return { name: classNames[classId]!, levels };
  });
  return {
    race, name: raceNames[race] ?? `Race ${race}`, abilities, limits,
    strength: { male: [byte(0), byte(2), byte(4)], female: [byte(1), byte(3), byte(5)] },
  };
}

/** While a character is made: every race the game offers, and the new character's race once chosen. */
export function creationInfo(cpu: Cpu): CreationInfo | undefined {
  const frame = nativeFrame(cpu, code.createCharacter);
  if (frame === undefined) return;
  const races = [1, 2, 3, 4, 5, 7].map((race) => raceInfo(cpu, race));
  // The race Pick Class lists the classes of, as it reads the race's row of the class table.
  const race = pickClassRace(cpu);
  return { races, race: race || undefined };
}
