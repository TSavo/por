import { Cpu } from "../src/cpu/machine.js";
import { code, data, segment as unit } from "../src/runtime/bindings.js";
import { withFarStatePreserved } from "../src/runtime/far.js";
import { callOriginal, type Character } from "./original-call.js";

/**
 * Saving throws and attacks per round for the View sheet (#521). The saving throw (slice 24 0d63, 0d61
 * in the first release) rolls d20, adds the record's +0x101 and its caller's bonus, lets the record's
 * effects add theirs (slice 24 02fa, event 0xc, for the kind in data.saveKind), and saves when the
 * record's +0x6d + kind is no more than the total; a 1 always fails and a 20 always saves. The sheet
 * shows the roll that saves with no caller's bonus: the record's number less +0x101 and the effects'
 * bonus, which the game's own effect routine works out in a copy of memory, so nothing is rolled or
 * written. Attacks are the record's +0xa1, in half attacks a round (2 is one, 3 is three in two rounds),
 * as the recompute (slice 23 0000) writes them.
 * Idea: Talonius / Brazen Crows (saving throws viewable; Att/Rd under Damage).
 */
export interface CharacterSaves {
  /** The d20 roll that saves, kinds 0 to 4: paralysis, poison or death; petrification or polymorph; rod, staff or wand; breath; spell. 2 to 20. */
  saves: number[];
  /** Half attacks a round. */
  halfAttacks: number;
}

export function characterSaves(cpu: Cpu, member: Character): CharacterSaves {
  const byte = (field: number) => cpu.read8(member.segment, (member.offset + field) & 0xffff);
  const recordBonus = byte(0x101) << 24 >> 24;
  const saves = Array.from({ length: 5 }, (_, kind) => {
    const needed = byte(0x6d + kind) - recordBonus - effectsBonus(cpu, member, kind);
    return Math.min(20, Math.max(2, needed));
  });
  return { saves, halfAttacks: byte(0xa1) };
}

/** What the record's effects add to a saving throw of this kind, from the game's own routine in a copy. */
export function effectsBonus(cpu: Cpu, member: Character, kind: number): number {
  const query = new Cpu();
  query.mem.set(cpu.mem);
  for (const key of ["ax", "bx", "cx", "dx", "si", "di", "bp", "sp", "cs", "ds", "ss", "es", "ip"] as const) query[key] = cpu[key];
  query.stepBudget = 1_000_000;
  query.onIntr = () => {};
  const start = 100;
  query.write8(unit.data, data.saveRoll, start);
  query.write8(unit.data, data.saveKind, kind);
  withFarStatePreserved(() => callOriginal(query, code.saveEffects, [0xc, member.segment, member.offset]));
  return ((query.read8(unit.data, data.saveRoll) - start) << 24) >> 24;
}
