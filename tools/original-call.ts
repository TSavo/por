import type { Cpu } from "../src/cpu/machine.js";
import { codeSegment, data, procedure, segment as unit } from "../src/runtime/bindings.js";

/** A far pointer to a record in the game's memory: a character, an item. */
export interface Character { segment: number; offset: number }

/** The party, in order: the list at `data.combatRoster`, linked through each record's +0x104. */
export function partyMembers(cpu: Cpu): Character[] {
  const members: Character[] = [];
  let segment = unit.data;
  let link = data.combatRoster;
  for (let count = 0; ; count++) {
    const offset = cpu.read16(segment, link);
    segment = cpu.read16(segment, link + 2);
    if (!segment && !offset) break;
    if (count === 12) throw new Error("Original party list exceeds its capacity");
    members.push({ segment, offset });
    link = offset + 0x104;
  }
  return members;
}

/** Call a translated procedure the way a far call from the game would, keeping the host's registers. */
export function callOriginal(cpu: Cpu, where: Parameters<typeof procedure>[0], args: number[]): number {
  const target = codeSegment(where);
  if (target === undefined) throw new Error(`Original procedure ${JSON.stringify(where)} is not loaded`);
  const { ax, bx, cx, dx, si, di, bp, sp, cs, ds, es, ss, ip, cf, zf, sf, of, pf, df } = cpu;
  try {
    const run = procedure(where);
    cpu.cs = target;
    cpu.ds = unit.data;
    for (const arg of args) cpu.push(arg);
    cpu.push(cs);
    cpu.push(ip);
    run(cpu);
    if (cpu.sp !== sp) throw new Error(`Original procedure ${JSON.stringify(where)} did not restore the stack`);
    return cpu.ax;
  } finally {
    Object.assign(cpu, { ax, bx, cx, dx, si, di, bp, sp, cs, ds, es, ss, ip, cf, zf, sf, of, pf, df });
  }
}
