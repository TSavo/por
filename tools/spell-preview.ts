import { Cpu } from "../src/cpu/machine.js";
import { code, data, segment } from "../src/runtime/bindings.js";
import { callOriginal } from "./original-call.js";

export interface AreaPreviewTarget { index: number; x: number; y: number; size: number; ally: boolean; name: string }

/** Query the game's exact target builder in an isolated memory image. Its terrain walk,
 * footprint tests and native distance/facing sort run without touching the live actor or RNG.
 * The returned list describes creatures in the area, before saves and immunity. */
export function nativeAreaPreview(cpu: Cpu, x: number, y: number, radius: number): AreaPreviewTarget[] {
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x >= 50 || y < 0 || y >= 25 ||
      !Number.isInteger(radius) || radius < 0 || radius > 7) return [];
  const query = new Cpu();
  query.mem.set(cpu.mem);
  for (const key of ["ax", "bx", "cx", "dx", "si", "di", "bp", "sp", "cs", "ds", "ss", "es", "ip"] as const) query[key] = cpu[key];
  query.stepBudget = 1_000_000;
  const arenaOffset = query.read16(segment.data, data.combatArena);
  const arenaSegment = query.read16(segment.data, data.combatArena + 2);
  if (!arenaSegment && !arenaOffset) return [];
  callOriginal(query, code.spellAreaTargets, [x, y, radius, 255, 1, arenaSegment, arenaOffset]);
  const actorOffset = query.read16(segment.data, data.actor);
  const actorSegment = query.read16(segment.data, data.actor + 2);
  const team = query.read8(actorSegment, actorOffset + 0x10e);
  const result: AreaPreviewTarget[] = [];
  for (let row = 1; row <= Math.min(72, query.read8(segment.data, data.areaTargetCount)); row++) {
    const index = query.read8(segment.data, data.areaTargetRows + row * 3);
    const offset = query.read16(segment.data, data.combatCreatures + index * 4);
    const recordSegment = query.read16(segment.data, data.combatCreatures + index * 4 + 2);
    const name = Array.from({ length: Math.min(15, query.read8(recordSegment, offset)) },
      (_, column) => String.fromCharCode(query.read8(recordSegment, offset + column + 1))).join("");
    result.push({ index, x: query.read8(segment.data, data.combatLocations + index * 4),
      y: query.read8(segment.data, data.combatLocations + index * 4 + 1),
      size: query.read8(segment.data, data.combatLocations + index * 4 + 3),
      ally: query.read8(recordSegment, offset + 0x10e) === team, name });
  }
  return result;
}
