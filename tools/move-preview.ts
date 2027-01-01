import { StepBudgetExceeded, type Cpu } from "../src/cpu/machine.js";
import { code, data, segment } from "../src/runtime/bindings.js";
import { withFarStatePreserved } from "../src/runtime/far.js";
import { nativeFrame } from "./native-stack.js";
import { callOriginal } from "./original-call.js";
import { cloud, cloudProtection } from "./ai-routing.js";
import { arenaHeight, arenaWidth, combatIndex, combatSquare, stepQuery, type Combatant } from "./combat-step-query.js";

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
 * it, by the game's own adjacency list (the one slice 13 08b2 compares). A cloud (terrain 0x1e, which
 * Stinking Cloud writes and anyone can see) is marked, and routes that leave the same moves keep out of
 * clouds first, unless the combatant has an effect the game lets cross them (as for its own AI step).
 * What a free attack does, what a cloud does, and anything else a step may set off are not predicted.
 */
export interface MovePreviewView {
  cells: [number, number][];
  /** For each cell, the square the cheapest route steps from to reach it (so a route can be walked back). */
  via: [number, number][];
  /** Reachable squares in a cloud the combatant is not protected from. */
  clouds: [number, number][];
  viewportOrigin: [number, number];
  moves: number;
  from: [number, number];
}

export function currentMovePreview(cpu: Cpu): MovePreviewView | undefined {
  if (cpu.read8(segment.data, data.gameState) !== 5) return;
  const loop = nativeFrame(cpu, code.combatMoveLoop);
  if (loop === undefined) return;
  const actor = { offset: cpu.read16(cpu.ss, loop + 0xa), segment: cpu.read16(cpu.ss, loop + 0xc) };
  const combat = { offset: cpu.read16(actor.segment, (actor.offset + 0x108) & 0xffff), segment: cpu.read16(actor.segment, (actor.offset + 0x10a) & 0xffff) };
  const moves = cpu.read8(combat.segment, (combat.offset + 6) & 0xffff);
  const index = combatIndex(cpu, actor);
  const arenaOffset = cpu.read16(segment.data, data.combatArena), arenaSegment = cpu.read16(segment.data, data.combatArena + 2);
  if (!index || (!arenaOffset && !arenaSegment)) return;
  const viewportOrigin: [number, number] = [cpu.read8(arenaSegment, arenaOffset + 2), cpu.read8(arenaSegment, arenaOffset + 3)];
  const start = combatSquare(cpu, index);
  // A question that runs out of its step budget leaves the Move without a preview rather than stopping
  // the game: the preview only shows what the game's own Move allows, and the copy leaves it untouched.
  try {
    return { ...reachable(cpu, actor, index, start, moves), viewportOrigin, moves, from: start };
  } catch (error) {
    if (error instanceof StepBudgetExceeded) return;
    throw error;
  }
}

type Reach = { cells: [number, number][]; via: [number, number][]; clouds: [number, number][] };
/** The search behind the preview, from the combatant in `row` standing on `start` with `moves` half-moves. */
export function reachable(cpu: Cpu, actor: Combatant, row: number, start: [number, number], moves: number): Reach {
  const { query, place, fresh, probe, cost, hasEffect } = stepQuery(cpu, actor, row);
  const width = arenaWidth, height = arenaHeight;
  // The enemies next to the combatant standing on (x, y), by the game's own list.
  const adjacent = new Map<number, number[]>();
  const enemiesAt = (x: number, y: number) => {
    const key = y * width + x;
    let found = adjacent.get(key);
    if (!found) {
      place(x, y);
      fresh();
      const count = callOriginal(query, code.adjacentEnemies, [actor.segment, actor.offset, 1]) & 0xff;
      found = Array.from({ length: Math.min(count, 32) }, (_, index) => query.read8(segment.data, data.adjacentEnemies + index + 1));
      adjacent.set(key, found);
    }
    return found;
  };
  // Per square: the most moves left, then the fewest cloud squares entered, then the fewest free attacks.
  type Score = { left: number; fog: number; drawn: number };
  const best = new Map<number, Score>([[start[1] * width + start[0], { left: moves, fog: 0, drawn: 0 }]]);
  const better = (a: Score, b?: Score) =>
    !b || a.left > b.left || a.left === b.left && (a.fog < b.fog || a.fog === b.fog && a.drawn < b.drawn);
  const parent = new Map<number, number>();
  const clouded = new Set<number>();
  const queue: [number, number, Score][] = [[start[0], start[1], best.get(start[1] * width + start[0])!]];
  withFarStatePreserved(() => {
    const exposed = !cloudProtection.some(hasEffect);
    while (queue.length) {
      queue.sort((a, b) => b[2].left - a[2].left || a[2].fog - b[2].fog || a[2].drawn - b[2].drawn);
      const [x, y, score] = queue.shift()!;
      const { left, fog, drawn } = score;
      if (best.get(y * width + x) !== score || left < 2) continue;
      const before = enemiesAt(x, y);
      for (let direction = 0; direction < 8; direction++) {
        const step = direction & 1 ? 3 : 2;
        if (step > left) continue;
        const { occupant, terrain, to: [nx, ny] } = probe(x, y, direction);
        if (occupant || !terrain || cost(terrain) > left) continue;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const after = enemiesAt(nx, ny);
        const key = ny * width + nx;
        const foggy = exposed && terrain === cloud;
        if (foggy) clouded.add(key);
        const reached = { left: left - step, fog: fog + (foggy ? 1 : 0), drawn: drawn + before.filter((enemy) => !after.includes(enemy)).length };
        if (!better(reached, best.get(key))) continue;
        best.set(key, reached);
        parent.set(key, y * width + x);
        queue.push([nx, ny, reached]);
      }
    }
  });
  const square = (key: number): [number, number] => [key % width, Math.floor(key / width)];
  const keys = [...best.keys()].filter((key) => key !== start[1] * width + start[0]).sort((a, b) => a - b);
  return { cells: keys.map(square), via: keys.map((key) => square(parent.get(key)!)), clouds: keys.filter((key) => clouded.has(key)).map(square) };
}
