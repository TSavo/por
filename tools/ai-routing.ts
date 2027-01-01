import { StepBudgetExceeded, type Cpu } from "../src/cpu/machine.js";
import { code, codeSegment, data, segment, type Where } from "../src/runtime/bindings.js";
import { withFarStatePreserved } from "../src/runtime/far.js";
import { loadedSlices } from "../src/runtime/overlay.js";
import { arenaHeight, arenaWidth, combatIndex, combatSquare, stepQuery, type Combatant } from "./combat-step-query.js";

/**
 * Routing for computer-run combatants (#403), Enhanced only. The game's own AI step (slice 9 07f2 in
 * 1.3, 07e8 in the first release) heads straight for its locked target: it asks slice 13 263d (261b)
 * for the direction toward it, then tries that direction and its neighbours (the table at ds:0x2ae),
 * and after turning back twice it gives up its target. Behind a wall it walks into the wall, turns,
 * and wastes the turn. Here only that question is answered differently: the direction of the first
 * step of the cheapest legal route to a square next to the target, found with the game's own step
 * probe (footprint, occupants, the edge) and step costs (2 half-moves, 3 on a diagonal) in a copy of
 * memory, so no dice are drawn and nothing in the live game moves. The step itself, its cost, free
 * attacks, attacks and the turn are the game's own. When only allies close every route, the combatant
 * steps up behind them and then waits (its moves end, the game's own way). With no route at all (a
 * closed room) the game's own direction stands. Monsters and Quick party members alike; Classic is the original.
 * Idea: Talonius / Brazen Crows (RouteToEnemy, AiMoveStep).
 */
let enabled = false;
/** The page's presentation: Enhanced turns AI routing on, Classic off. */
export function setAiRouting(on: boolean): void { enabled = on; }

/**
 * Terrain 0x1e is a cloud: Stinking Cloud writes it into the arena (slice 22 1ea9). The AI step will not
 * enter it (slice 9 0675) unless the combatant has one of these effects, so a route goes around it too.
 */
export const cloud = 0x1e, cloudProtection = [0x20, 0x1e, 0x6f, 0x7d];
const impassable = 0xff;

export function installAiRouting(cpu: Cpu): void {
  const where = code.aiFacing as Where & { slice: number };
  const slice = loadedSlices.find(({ index }) => index === where.slice);
  const original = slice?.procs.get(where.at);
  if (!slice || !original || (original as { routing?: boolean }).routing) return;
  const wrapped = Object.assign((m: Cpu) => {
    if (m !== cpu || !enabled || !fromAiStep(m)) return original(m);
    const target = { offset: m.read16(m.ss, (m.sp + 4) & 0xffff), segment: m.read16(m.ss, (m.sp + 6) & 0xffff) };
    const actor = { offset: m.read16(m.ss, (m.sp + 8) & 0xffff), segment: m.read16(m.ss, (m.sp + 10) & 0xffff) };
    const direction = stepping && same(stepping.actor, actor) ? stepping.decision?.direction : routeDirection(m, actor, target);
    if (direction === undefined) return original(m);
    // The game's own neighbour order with the chosen direction first (table row 1: straight, then left, ...).
    const combat = { offset: m.read16(actor.segment, (actor.offset + 0x108) & 0xffff), segment: m.read16(actor.segment, (actor.offset + 0x10a) & 0xffff) };
    m.write8(combat.segment, (combat.offset + 0x15) & 0xffff, 1);
    m.ax = (m.ax & 0xff00) | direction;
    m.retf(8);
  }, { routing: true });
  slice.procs = new Map(slice.procs);
  slice.procs.set(where.at, wrapped);
  installAllyWait(cpu);
}

/** The decision for the step running now, so the way is searched once a step. */
let stepping: { actor: Combatant; decision?: Decision } | undefined;
let stepCpu: Cpu | undefined;
const same = (a: Combatant, b: Combatant) => a.offset === b.offset && a.segment === b.segment;

/**
 * The AI step is a near call inside slice 9, so it is wrapped in the slice's own table (shared by every
 * CPU; it acts for the one installed last). When allies stand in the only way, the moves left are set
 * to none before the step runs: the step then takes the game's own path for a combatant out of moves.
 */
function installAllyWait(cpu: Cpu): void {
  stepCpu = cpu;
  const where = code.aiStep as Where & { slice: number };
  const slice = loadedSlices.find(({ index }) => index === where.slice);
  const original = slice?.near.get(where.at);
  if (!slice || !original || (original as { routing?: boolean }).routing) return;
  slice.near.set(where.at, Object.assign((m: Cpu) => {
    if (m !== stepCpu || !enabled) return original(m);
    const actor = { offset: m.read16(m.ss, (m.sp + 4) & 0xffff), segment: m.read16(m.ss, (m.sp + 6) & 0xffff) };
    const combat = farAt(m, actor, 0x108);
    const target = farAt(m, combat, 0xa);
    // Only a step toward a locked target with moves left asks the way (combat +0x14 clear).
    if (m.read8(combat.segment, (combat.offset + 0x14) & 0xffff) || m.read8(combat.segment, (combat.offset + 6) & 0xffff) < 2 || !target.segment) return original(m);
    const decision = routeDecision(m, actor, target);
    if (decision?.wait) {
      if (process.env.POR_TRACE_ROUTE) console.error(`POR_AI_WAIT ${JSON.stringify({ at: combatSquare(m, combatIndex(m, actor)!) })}`);
      m.write8(combat.segment, (combat.offset + 6) & 0xffff, 0);
    }
    stepping = { actor, decision };
    try { original(m); } finally { stepping = undefined; }
  }, { routing: true }));
}

const farAt = (m: Cpu, record: Combatant, at: number): Combatant =>
  ({ offset: m.read16(record.segment, (record.offset + at) & 0xffff), segment: m.read16(record.segment, (record.offset + at + 2) & 0xffff) });

/** Whether this call is the AI step's question "which way to the target?" (its return address). */
function fromAiStep(m: Cpu): boolean {
  const site = code.aiStepFacingReturn;
  return m.read16(m.ss, m.sp) === site.at && m.read16(m.ss, (m.sp + 2) & 0xffff) === codeSegment(site);
}

/**
 * The first step of the cheapest legal route from `actor` to a square next to `target`. When no route
 * reaches the locked target, the first step toward the nearest enemy one does reach, as the game's
 * own adjacency list counts enemies (START.EXE 2f57: the other team, by +0x10e). None: undefined.
 */
export function routeDirection(cpu: Cpu, actor: Combatant, target: Combatant): number | undefined {
  return routeDecision(cpu, actor, target)?.direction;
}

export interface Decision { direction?: number; wait?: boolean }

/**
 * The way, as routeDirection gives it, or when allies alone close every way: the first step of the
 * cheapest way through them (each ally's square costs more) when that square is free, else wait.
 * A search whose question to the game runs out of its step budget (stepQuery) finds no route: the game's
 * own direction stands, as for a closed room, instead of the budget error stopping the game. The search
 * runs on a copy, so the live game is untouched.
 */
export function routeDecision(cpu: Cpu, actor: Combatant, target: Combatant): Decision | undefined {
  try {
    return searchedDecision(cpu, actor, target);
  } catch (error) {
    if (error instanceof StepBudgetExceeded) return;
    throw error;
  }
}

function searchedDecision(cpu: Cpu, actor: Combatant, target: Combatant): Decision | undefined {
  if (cpu.read8(segment.data, data.gameState) !== 5) return;
  const row = combatIndex(cpu, actor), goal = combatIndex(cpu, target);
  if (!row || !goal) return;
  const enemyTeam = cpu.read8(actor.segment, (actor.offset + team) & 0xffff) === 0 ? 1 : 0;
  const enemy = (other: number) => {
    const offset = cpu.read16(segment.data, data.combatCreatures + other * 4), segment_ = cpu.read16(segment.data, data.combatCreatures + other * 4 + 2);
    return (offset || segment_) && cpu.read8(segment_, (offset + team) & 0xffff) === enemyTeam;
  };
  const locked = (occupant: number) => occupant === goal;
  const route = search(cpu, actor, row, locked) ?? search(cpu, actor, row, enemy);
  if (!route) {
    const ally = (other: number) => !enemy(other);
    const through = search(cpu, actor, row, locked, ally) ?? search(cpu, actor, row, enemy, ally);
    if (through?.direction === undefined) return;
    if (process.env.POR_TRACE_ROUTE) console.error(`POR_AI_ROUTE ${JSON.stringify({ actor: row, from: through.from, to: combatSquare(cpu, through.reaches), behindAllies: true, direction: through.direction, wait: through.blocked })}`);
    return through.blocked ? { wait: true } : { direction: through.direction };
  }
  if (route.direction === undefined) return;
  if (process.env.POR_TRACE_ROUTE === "1" || process.env.POR_TRACE_ROUTE === "2") {
    console.error(`POR_AI_ROUTE ${JSON.stringify({ actor: row, from: route.from, to: combatSquare(cpu, route.reaches), locked: route.reaches === goal, direction: route.direction, cost: route.cost })}`);
  }
  if (process.env.POR_TRACE_ROUTE === "2") traceMap(cpu, actor, row, route.from, combatSquare(cpu, route.reaches));
  return { direction: route.direction };
}

/** The cheapest route to a square next to `target` and what it costs in half-moves (#403's checks). */
export function routePlan(cpu: Cpu, actor: Combatant, target: Combatant): { direction?: number; cost: number } | undefined {
  const row = combatIndex(cpu, actor), goal = combatIndex(cpu, target);
  if (!row || !goal) return;
  const route = search(cpu, actor, row, (occupant) => occupant === goal);
  return route && { direction: route.direction, cost: route.cost };
}

const team = 0x10e;
/** Extra half-moves for a square an ally stands on, so the way past the fewest allies is chosen. */
const allyCost = 4;

/**
 * Cheapest first (2 half-moves, 3 on a diagonal) until a step would meet a combatant `wanted` accepts.
 * Undefined when none is reached; a route with no direction when the combatant is already next to one.
 */
function search(cpu: Cpu, actor: Combatant, row: number, wanted: (occupant: number) => unknown, passable?: (occupant: number) => unknown) {
  const start = combatSquare(cpu, row);
  const { probe, cost, hasEffect } = stepQuery(cpu, actor, row);
  const key = (x: number, y: number) => y * arenaWidth + x;
  const spent = new Map<number, number>([[key(...start), 0]]);
  const first = new Map<number, number>();
  // Whether the first step of the way to a square goes onto an ally (only with `passable`).
  const blocked = new Map<number, boolean>();
  const queue: [number, number, number][] = [[start[0], start[1], 0]];
  const found = withFarStatePreserved(() => {
    const clouded = !cloudProtection.some(hasEffect);
    while (queue.length) {
      // Cheapest first; ties in the order squares were reached, so the route is the same every time.
      let next = 0;
      for (let index = 1; index < queue.length; index++) if (queue[index]![2] < queue[next]![2]) next = index;
      const [x, y, paid] = queue.splice(next, 1)[0]!;
      if (spent.get(key(x, y)) !== paid) continue;
      const steps: [number, number, number, number][] = [];
      for (let direction = 0; direction < 8; direction++) {
        const { occupant, terrain, to: [nx, ny] } = probe(x, y, direction);
        if (occupant && wanted(occupant)) return { at: key(x, y), reaches: occupant };
        if (occupant && !passable?.(occupant) || !terrain || terrain === cloud && clouded || cost(terrain) >= impassable) continue;
        if (nx < 0 || ny < 0 || nx >= arenaWidth || ny >= arenaHeight) continue;
        steps.push([nx, ny, direction, occupant]);
      }
      for (const [nx, ny, direction, occupant] of steps) {
        const reached = paid + (direction & 1 ? 3 : 2) + (occupant ? allyCost : 0);
        const known = spent.get(key(nx, ny));
        if (known !== undefined && known <= reached) continue;
        spent.set(key(nx, ny), reached);
        first.set(key(nx, ny), paid === 0 ? direction : first.get(key(x, y))!);
        blocked.set(key(nx, ny), paid === 0 ? Boolean(occupant) : blocked.get(key(x, y))!);
        queue.push([nx, ny, reached]);
      }
    }
  });
  if (!found) return;
  // Already next to it: no step to suggest (the game attacks rather than steps).
  return { from: start, reaches: found.reaches, direction: first.get(found.at), blocked: blocked.get(found.at) ?? false, cost: spent.get(found.at)! };
}

function traceMap(cpu: Cpu, actor: Combatant, row: number, start: [number, number], goal: [number, number]): void {
  const { probe, cost } = stepQuery(cpu, actor, row);
  const lines: string[] = [];
  withFarStatePreserved(() => {
    for (let y = Math.min(start[1], goal[1]) - 5; y <= Math.max(start[1], goal[1]) + 5; y++) {
      let line = "";
      for (let x = Math.min(start[0], goal[0]) - 8; x <= Math.max(start[0], goal[0]) + 8; x++) {
        const { occupant, terrain } = probe(x, y + 1, 0);
        line += x === start[0] && y === start[1] ? "A" : x === goal[0] && y === goal[1] ? "T" : occupant ? "o" : !terrain || cost(terrain) >= impassable ? "#" : terrain === cloud ? "~" : ".";
      }
      lines.push(line);
    }
  });
  for (const line of lines) console.error(`POR_AI_MAP ${line}`);
}
