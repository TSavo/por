import type { Cpu } from "../src/cpu/machine.js";
import { data, eclGlobalOffset } from "../src/runtime/bindings.js";

/**
 * Reclaimed places (#401, milestone R1 of docs/design/phlan-restoration.md). The council's commission
 * table holds one ECL global per commission from 0x4aa6: the area's own script writes 254 when the
 * objective falls, and the clerk writes 255 once it is reported. A place is reclaimed once the city
 * knows, so only 255 counts. Each entry is the commission whose field trigger lies in those areas
 * (docs/design/phlan-restoration-flags.txt); the castle's falls in the maze (7) and frees all of it.
 * Presentation only: the page marks these places on the Atlas and the Region map.
 */
export const reclaimingCommissions: Readonly<Record<number, readonly number[]>> = {
  0x4abb: [20], // the Slums, cleared after 25 fights
  0x4aa7: [21], // Sokal Keep
  0x4ab2: [14], // Kovel Mansion
  0x4ab1: [10], // Valhingen Graveyard
  0x4ab9: [9], // Stojanow Gate
  0x4aba: [3, 4, 5, 6, 7], // Valjevo Castle
  0x4abd: [24], // the Temple of Bane, cleansed with Dirten
  0x4ab5: [16], // Lizardman Keep
  0x4ab6: [13], // the kobold caves
};

const reported = 255;

/** The areas whose reclaiming commission the clerk has accepted, in area order. */
export function reclaimedAreas(cpu: Cpu, dataSegment: number): number[] {
  const base = cpu.read16(dataSegment, data.eclGlobals);
  const segment = cpu.read16(dataSegment, data.eclGlobals + 2);
  if ((base | segment) === 0) return [];
  const areas: number[] = [];
  for (const [address, places] of Object.entries(reclaimingCommissions)) {
    if (cpu.read16(segment, (base + eclGlobalOffset(Number(address))) & 0xffff) === reported) areas.push(...places);
  }
  return areas.sort((a, b) => a - b);
}
