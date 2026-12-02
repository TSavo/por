import type { Cpu } from "../src/cpu/machine.js";
import { data, segment } from "../src/runtime/bindings.js";
import { arenaHeight, arenaWidth } from "./combat-step-query.js";

/**
 * The whole battlefield (#517), read from the game's own combat map and combatant table, for the
 * Enhanced overview. Only what the game itself shows anyone who scrolls the battlefield: the arena's
 * terrain (the map at the arena record + 7, 50 by 25 squares, whose cost the game's table gives) and
 * the combatants it places on it (`data.combatLocations`). Nothing is changed.
 *
 * `map` is one character a square: " " beyond the arena's edge (terrain 0), "#" a square no one can
 * enter (a cost of 16 or more half-moves, the walls), "~" a Stinking Cloud (terrain 0x1e), "." floor.
 * Each combatant: its square, its size, the party's or not, down (unconscious, dying, dead or stoned),
 * and whether it is the one whose turn it is.
 */
export interface BattlefieldView {
  map: string;
  width: number;
  height: number;
  combatants: [x: number, y: number, size: number, party: 0 | 1, down: 0 | 1, current: 0 | 1][];
  viewportOrigin: [number, number];
}

const cloudTerrain = 0x1e;
const status = 0x10c, team = 0x10e;
/** Statuses the game draws as fallen: unconscious, dying, dead, stoned. Gone (2, 8) are not drawn. */
const downStatuses = new Set([4, 5, 6, 7]);
const goneStatuses = new Set([2, 8]);

export function battlefieldOverview(cpu: Cpu): BattlefieldView | undefined {
  if (cpu.read8(segment.data, data.gameState) !== 5) return;
  const arenaOffset = cpu.read16(segment.data, data.combatArena), arenaSegment = cpu.read16(segment.data, data.combatArena + 2);
  if (!arenaOffset && !arenaSegment) return;
  let map = "";
  for (let y = 0; y < arenaHeight; y++) for (let x = 0; x < arenaWidth; x++) {
    const terrain = cpu.read8(arenaSegment, (arenaOffset + 7 + y * arenaWidth + x) & 0xffff);
    const cost = cpu.read8(segment.data, data.terrainCost + terrain * 4);
    map += terrain === 0 ? " " : terrain === cloudTerrain ? "~" : cost >= 16 ? "#" : ".";
  }
  const actor = { offset: cpu.read16(segment.data, data.actor), segment: cpu.read16(segment.data, data.actor + 2) };
  const combatants: BattlefieldView["combatants"] = [];
  for (let row = 1; row <= 72; row++) {
    const offset = cpu.read16(segment.data, data.combatCreatures + row * 4), seg = cpu.read16(segment.data, data.combatCreatures + row * 4 + 2);
    if (!offset && !seg) continue;
    const condition = cpu.read8(seg, (offset + status) & 0xffff);
    if (goneStatuses.has(condition)) continue;
    const location = data.combatLocations + row * 4;
    const x = cpu.read8(segment.data, location), y = cpu.read8(segment.data, location + 1);
    if (x >= arenaWidth || y >= arenaHeight) continue;
    // The game draws a combatant only when its size is not 0 (slice 31 071a, the icon routine's test); it
    // has no other test, so an invisible creature the game draws is drawn here too, and no more.
    const size = cpu.read8(segment.data, location + 3);
    if (!size) continue;
    combatants.push([x, y, size, cpu.read8(seg, (offset + team) & 0xffff) === 0 ? 1 : 0,
      downStatuses.has(condition) ? 1 : 0, offset === actor.offset && seg === actor.segment ? 1 : 0]);
  }
  return { map, width: arenaWidth, height: arenaHeight, combatants,
    viewportOrigin: [cpu.read8(arenaSegment, (arenaOffset + 2) & 0xffff), cpu.read8(arenaSegment, (arenaOffset + 3) & 0xffff)] };
}
