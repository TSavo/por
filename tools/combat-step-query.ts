import { Cpu } from "../src/cpu/machine.js";
import { code, data, segment } from "../src/runtime/bindings.js";
import { callOriginal } from "./original-call.js";

/** A far pointer to a combatant's character record. */
export interface Combatant { segment: number; offset: number }

/** Steps one question to the game's own code may take in a copy (`stepQuery`). */
const questionBudget = 5_000_000;

/** Steps the last `stepQuery` copy ran, for the campaign sweep. */
export let lastQuerySteps = 0;
/** The most steps any one `stepQuery` copy has run since the last reset. */
export let peakQuerySteps = 0;
/** The most steps any one question to the game ran since the last reset. */
export let peakQuestionSteps = 0;
export function resetQuerySteps(): void { lastQuerySteps = 0; peakQuerySteps = 0; peakQuestionSteps = 0; }
function noteQuestion(query: Cpu, before: number): void {
  const spent = query.steps - before;
  lastQuerySteps = query.steps;
  if (query.steps > peakQuerySteps) peakQuerySteps = query.steps;
  if (spent > peakQuestionSteps) peakQuestionSteps = spent;
}

/** The combat arena's size in squares, as the move searches use it. */
export const arenaWidth = 50, arenaHeight = 25;

/** The combatant's row in the combat list (`data.combatCreatures`, from 1), or 0. */
export function combatIndex(cpu: Cpu, who: Combatant): number {
  for (let row = 1; row <= 72; row++) {
    if (cpu.read16(segment.data, data.combatCreatures + row * 4) === who.offset &&
        cpu.read16(segment.data, data.combatCreatures + row * 4 + 2) === who.segment) return row;
  }
  return 0;
}

/** Where the combatant in `row` of the combat list stands. */
export function combatSquare(cpu: Cpu, row: number): [number, number] {
  const location = data.combatLocations + row * 4;
  return [cpu.read8(segment.data, location), cpu.read8(segment.data, location + 1)];
}

/**
 * Asks the game's own step probe (slice 31 0cb9 / slice 32 0cb9) what a step from any square meets, in a
 * copy of memory: the live game, its dice and its turn are untouched. Moving the combatant for a
 * question only moves it in the copy. Run the questions inside `withFarStatePreserved`.
 */
export function stepQuery(cpu: Cpu, actor: Combatant, row: number) {
  const query = new Cpu();
  lastQuerySteps = 0;
  query.mem.set(cpu.mem);
  for (const key of ["ax", "bx", "cx", "dx", "si", "di", "bp", "sp", "cs", "ds", "ss", "es", "ip"] as const) query[key] = cpu[key];
  // The budget is for one question: a tight loop in the copy trips it instead of hanging. A search asks
  // thousands of questions (8 from every square it reaches), so each one gets the whole budget again;
  // a shared budget ran out on a whole-arena search by a large creature and stopped the game.
  const fresh = () => { query.stepBudget = query.steps + questionBudget; };
  fresh();
  // Bytes the probe and the effect test fill, well below the live stack.
  const scratch = (query.sp - 0x400) & 0xffff;
  query.sp = (scratch - 0x10) & 0xffff;
  const location = data.combatLocations + row * 4;
  const signed = (value: number) => (value << 24) >> 24;
  const place = (x: number, y: number) => { query.write8(segment.data, location, x); query.write8(segment.data, location + 1, y); };
  return {
    query,
    place,
    /** A whole budget for the next question asked of `query` directly. */
    fresh,
    /** One step from (x, y): the combatant in the way (its row, or 0), the costliest terrain there (0: the edge), where it lands. */
    probe(x: number, y: number, direction: number) {
      place(x, y);
      fresh();
      const before = query.steps;
      callOriginal(query, code.combatStepProbe, [actor.segment, actor.offset, direction, query.ss, scratch, query.ss, scratch + 1]);
      noteQuestion(query, before);
      return {
        occupant: query.read8(query.ss, scratch),
        terrain: query.read8(query.ss, scratch + 1),
        to: [x + signed(query.read8(segment.data, data.stepDeltaX + direction)), y + signed(query.read8(segment.data, data.stepDeltaY + direction))] as [number, number],
      };
    },
    /** Whether the combatant has `effect`, by the game's own test (the record it finds goes to scratch). */
    hasEffect: (effect: number) => {
      fresh();
      const before = query.steps;
      const held = !!(callOriginal(query, code.hasEffect, [actor.segment, actor.offset, effect, query.ss, scratch + 2]) & 0xff);
      noteQuestion(query, before);
      return held;
    },
    /** What the terrain costs to enter, by the game's table (`data.terrainCost`). */
    cost: (terrain: number) => query.read8(segment.data, data.terrainCost + terrain * 4),
  };
}
