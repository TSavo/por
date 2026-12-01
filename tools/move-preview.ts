import { Cpu } from "../src/cpu/machine.js";
import { code, data, segment } from "../src/runtime/bindings.js";
import { withFarStatePreserved } from "../src/runtime/far.js";
import { nativeFrame } from "./native-stack.js";
import { callOriginal } from "./original-call.js";

/**
 * Where the combatant whose Move this is could still step this turn (#408, read-only reachability).
 * The game's own Move loop (slice 8 09df in 1.3, 09c3 in the first release) takes one step at a time:
 * - the step probe (slice 31 0cb9 / slice 32 0cb9) reports a combatant in the way (that key attacks
 *   instead) and the costliest terrain under the footprint there (0 is the edge: that key flees);
 * - the step is refused when that terrain's cost (data.terrainCost) is more than the moves left;
 * - the step itself (slice 13 0712) costs 2 half-moves, 3 on a diagonal, and when it costs more than
 *   is left the turn's moves are gone and the combatant stays put.
 * The search asks the native probe from each square, in a copy of memory, so the live game, its dice
 * and its turn are untouched. Of routes that leave the same moves, it keeps the one that draws the
 * fewest free attacks: a step draws one from each enemy next to the combatant before it and not after
 * it, by the game's own adjacency list (the one slice 13 08b2 compares). What a free attack does,
 * clouds, and anything else a step may set off are not predicted.
 */
export interface MovePreviewView {
  cells: [number, number][];
  /** For each cell, the square the cheapest route steps from to reach it (so a route can be walked back). */
  via: [number, number][];
  viewportOrigin: [number, number];
  moves: number;
  from: [number, number];
}

const width = 50, height = 25;

export function currentMovePreview(cpu: Cpu): MovePreviewView | undefined {
  if (cpu.read8(segment.data, data.gameState) !== 5) return;
  const loop = nativeFrame(cpu, code.combatMoveLoop);
  if (loop === undefined) return;
  const actor = { offset: cpu.read16(cpu.ss, loop + 0xa), segment: cpu.read16(cpu.ss, loop + 0xc) };
  const combat = { offset: cpu.read16(actor.segment, (actor.offset + 0x108) & 0xffff), segment: cpu.read16(actor.segment, (actor.offset + 0x10a) & 0xffff) };
  const moves = cpu.read8(combat.segment, (combat.offset + 6) & 0xffff);
  let index = 0;
  for (let row = 1; row <= 72 && !index; row++) {
    if (cpu.read16(segment.data, data.combatCreatures + row * 4) === actor.offset &&
        cpu.read16(segment.data, data.combatCreatures + row * 4 + 2) === actor.segment) index = row;
  }
  const arenaOffset = cpu.read16(segment.data, data.combatArena), arenaSegment = cpu.read16(segment.data, data.combatArena + 2);
  if (!index || (!arenaOffset && !arenaSegment)) return;
  const viewportOrigin: [number, number] = [cpu.read8(arenaSegment, arenaOffset + 2), cpu.read8(arenaSegment, arenaOffset + 3)];
  const location = data.combatLocations + index * 4;
  const start: [number, number] = [cpu.read8(segment.data, location), cpu.read8(segment.data, location + 1)];
  return { ...reachable(cpu, actor, location, start, moves), viewportOrigin, moves, from: start };
}

function reachable(cpu: Cpu, actor: { segment: number; offset: number }, location: number, start: [number, number], moves: number): { cells: [number, number][]; via: [number, number][] } {
  const query = new Cpu();
  query.mem.set(cpu.mem);
  for (const key of ["ax", "bx", "cx", "dx", "si", "di", "bp", "sp", "cs", "ds", "ss", "es", "ip"] as const) query[key] = cpu[key];
  query.stepBudget = 5_000_000;
  // Two bytes the probe fills, well below the live stack.
  const scratch = (query.sp - 0x400) & 0xffff;
  query.sp = (scratch - 0x10) & 0xffff;
  const signed = (value: number) => (value << 24) >> 24;
  const place = (x: number, y: number) => { query.write8(segment.data, location, x); query.write8(segment.data, location + 1, y); };
  // The enemies next to the combatant standing on (x, y), by the game's own list.
  const adjacent = new Map<number, number[]>();
  const enemiesAt = (x: number, y: number) => {
    const key = y * width + x;
    let found = adjacent.get(key);
    if (!found) {
      place(x, y);
      const count = callOriginal(query, code.adjacentEnemies, [actor.segment, actor.offset, 1]) & 0xff;
      found = Array.from({ length: Math.min(count, 32) }, (_, index) => query.read8(segment.data, data.adjacentEnemies + index + 1));
      adjacent.set(key, found);
    }
    return found;
  };
  // Per square: the most moves left, then the fewest free attacks drawn on the way.
  const best = new Map<number, { left: number; drawn: number }>([[start[1] * width + start[0], { left: moves, drawn: 0 }]]);
  const better = (a: { left: number; drawn: number }, b?: { left: number; drawn: number }) =>
    !b || a.left > b.left || a.left === b.left && a.drawn < b.drawn;
  const parent = new Map<number, number>();
  const queue: [number, number, number, number][] = [[start[0], start[1], moves, 0]];
  withFarStatePreserved(() => {
    while (queue.length) {
      queue.sort((a, b) => b[2] - a[2] || a[3] - b[3]);
      const [x, y, left, drawn] = queue.shift()!;
      const known = best.get(y * width + x)!;
      if (known.left !== left || known.drawn !== drawn || left < 2) continue;
      const before = enemiesAt(x, y);
      for (let direction = 0; direction < 8; direction++) {
        const step = direction & 1 ? 3 : 2;
        if (step > left) continue;
        place(x, y);
        callOriginal(query, code.combatStepProbe, [actor.segment, actor.offset, direction, query.ss, scratch, query.ss, scratch + 1]);
        const occupant = query.read8(query.ss, scratch), terrain = query.read8(query.ss, scratch + 1);
        if (occupant || !terrain || query.read8(segment.data, data.terrainCost + terrain * 4) > left) continue;
        const nx = x + signed(query.read8(segment.data, data.stepDeltaX + direction));
        const ny = y + signed(query.read8(segment.data, data.stepDeltaY + direction));
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const after = enemiesAt(nx, ny);
        const reached = { left: left - step, drawn: drawn + before.filter((enemy) => !after.includes(enemy)).length };
        const key = ny * width + nx;
        if (!better(reached, best.get(key))) continue;
        best.set(key, reached);
        parent.set(key, y * width + x);
        queue.push([nx, ny, reached.left, reached.drawn]);
      }
    }
  });
  const square = (key: number): [number, number] => [key % width, Math.floor(key / width)];
  const keys = [...best.keys()].filter((key) => key !== start[1] * width + start[0]).sort((a, b) => a - b);
  return { cells: keys.map(square), via: keys.map((key) => square(parent.get(key)!)) };
}
