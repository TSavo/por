// npx tsx tools/verify-ai-routing.ts   (npm run verify:ai-routing; POR_GAMEDATA names the game)
//
// Routing for computer-run combatants (#403) on a hand-built arena, asking the game's own step probe:
// a U-shaped wall between a combatant and its target, a closed room, a crowd in the way, and a gap too
// narrow for a large creature. The game's own direction (slice 13 263d / 261b) walks into the wall;
// the route goes around it, every step legal, and asking leaves the game's memory untouched.
import assert from "node:assert/strict";
import { Cpu } from "../src/cpu/machine.js";
import { code, data, loadTranslation, segment } from "../src/runtime/bindings.js";
import { installImage } from "../src/runtime/overlay.js";
import { installAiRouting, routeDecision, routeDirection, routePlan, setAiRouting } from "./ai-routing.js";
import { loadedSlices } from "../src/runtime/overlay.js";
import { gameProgram, readGameFile, requireBrowserGameRoot } from "./gamedata.js";
import { callOriginal } from "./original-call.js";

const root = requireBrowserGameRoot();
const overlays = readGameFile(root, "GAME.OVR");
const version = await loadTranslation(overlays);
const cpu = new Cpu();
installImage(cpu, gameProgram(root), overlays);
cpu.ss = 0x8000; cpu.sp = 0xfffe; cpu.ds = segment.data;
const arena = 0x6000, floor = 5, wall = 1, cloud = 0x1e;
const dx = [0, 1, 1, 1, 0, -1, -1, -1], dy = [-1, -1, 0, 1, 1, 1, 0, -1];
const who = (row: number) => ({ segment: 0x7000 + row * 0x20, offset: 0 });

function scene(map: string[], sizes: Record<string, number> = {}) {
  cpu.write8(segment.data, data.gameState, 5);
  cpu.write16(segment.data, data.combatArena, 0);
  cpu.write16(segment.data, data.combatArena + 2, arena);
  cpu.mem.fill(floor, cpu.linear(arena, 7), cpu.linear(arena, 7) + 1250);
  cpu.mem.fill(0, cpu.linear(segment.data, data.combatOccupancy), cpu.linear(segment.data, data.combatOccupancy) + 1250);
  for (let row = 1; row <= 72; row++) {
    cpu.write16(segment.data, data.combatCreatures + row * 4, 0);
    cpu.write16(segment.data, data.combatCreatures + row * 4 + 2, 0);
  }
  let next = 3;
  const rows: Record<string, number> = {};
  // A wall row that reaches the map's edge goes on to the arena's edge.
  map.forEach((line, y) => {
    if (line.startsWith("#")) for (let x = 0; x < 10; x++) cpu.write8(arena, 7 + (y + 5) * 50 + x, wall);
    if (line.endsWith("#")) for (let x = 10 + line.length; x < 50; x++) cpu.write8(arena, 7 + (y + 5) * 50 + x, wall);
  });
  map.forEach((line, y) => [...line].forEach((cell, x) => {
    if (cell === "#") cpu.write8(arena, 7 + (y + 5) * 50 + x + 10, wall);
    if (cell === "~") cpu.write8(arena, 7 + (y + 5) * 50 + x + 10, cloud);
    if (cell === "." || cell === "~") return;
    if (cell === "#") return;
    const row = cell === "A" ? 1 : cell === "T" ? 2 : next++;
    rows[cell] = row;
    const { segment: record } = who(row);
    cpu.write16(segment.data, data.combatCreatures + row * 4, 0);
    cpu.write16(segment.data, data.combatCreatures + row * 4 + 2, record);
    cpu.write8(segment.data, data.combatLocations + row * 4, x + 10);
    cpu.write8(segment.data, data.combatLocations + row * 4 + 1, y + 5);
    cpu.write8(segment.data, data.combatLocations + row * 4 + 3, sizes[cell] ?? 1);
    // T and other capitals but A are the actor's enemies (team 0); lower case are its allies.
    cpu.write16(record, 0x7f, 0); cpu.write16(record, 0x81, 0);
    cpu.write8(record, 0x10e, cell !== "A" && cell === cell.toUpperCase() ? 0 : 1);
    cpu.write8(segment.data, data.combatOccupancy + (y + 5) * 50 + x + 10, row);
  }));
  return rows;
}
const at = (row: number) => [cpu.read8(segment.data, data.combatLocations + row * 4), cpu.read8(segment.data, data.combatLocations + row * 4 + 1)];
const greedy = () => callOriginal(cpu, code.aiFacing, [who(1).segment, who(1).offset, who(2).segment, who(2).offset]) & 0xff;
const wallAt = (x: number, y: number) => cpu.read8(arena, 7 + y * 50 + x) === wall;
const cloudAt = (x: number, y: number) => cpu.read8(arena, 7 + y * 50 + x) === cloud;

/** Walk the actor along the route until it stands next to the target; the squares it crossed. */
function walk(limit = 40): [number, number][] {
  const crossed: [number, number][] = [];
  for (let step = 0; step < limit; step++) {
    const before = cpu.mem.slice();
    const direction = routeDirection(cpu, who(1), who(2));
    assert.deepEqual(cpu.mem, before, "asking for a route leaves the game's memory untouched");
    if (direction === undefined) return crossed;
    const [x, y] = at(1);
    const square: [number, number] = [x! + dx[direction]!, y! + dy[direction]!];
    assert.ok(!wallAt(...square), `step ${step} walks into a wall at ${square}`);
    cpu.write8(segment.data, data.combatLocations + 4, square[0]);
    cpu.write8(segment.data, data.combatLocations + 5, square[1]);
    crossed.push(square);
  }
  throw new Error("the route never arrives");
}
const adjacent = () => { const [ax, ay] = at(1), [tx, ty] = at(2); return Math.max(Math.abs(ax! - tx!), Math.abs(ay! - ty!)) === 1; };

// A U-shaped wall opening away from the target: straight ahead is the wall's floor.
scene([
  ".....T.....",
  "...........",
  "...........",
  "...#####...",
  "...#...#...",
  "...#.A.#...",
  "...#...#...",
  "...........",
]);
assert.equal(greedy(), 0, "the game's own direction is straight at the target, into the wall");
assert.notEqual(routeDirection(cpu, who(1), who(2)), 0, "the route does not walk into the wall");
const around = walk();
assert.ok(adjacent(), "the route arrives next to the target");
assert.ok(around.length <= 9, `the route is short: ${around.length} steps`);
console.log(`${version}: U-shaped wall: the game's own way walks into it; the route goes around in ${around.length} steps`);

// A closed room: no route, and the game's own direction stands.
scene([
  ".......",
  ".#####.",
  ".#.A.#.",
  ".#####.",
  ".......",
  "...T...",
]);
assert.equal(routeDirection(cpu, who(1), who(2)), undefined, "no route out of a closed room");
console.log(`${version}: closed room: no route, the game's own direction stands`);

// A crowd in the way: occupied squares are walked around, not through.
scene([
  "...T...",
  ".......",
  ".bcdef.",
  "...A...",
]);
const crowd = walk();
assert.ok(adjacent(), "the route arrives next to the target past the crowd");
for (const row of [3, 4, 5, 6, 7]) assert.ok(!crowd.some(([x, y]) => x === at(row)[0] && y === at(row)[1]), "never through another combatant");
console.log(`${version}: crowd: around the others in ${crowd.length} steps`);

// A large creature does not squeeze through a gap only a small one fits.
const narrow = [
  "..........",
  "....T.....",
  "..........",
  "####.#####",
  "..........",
  "....A.....",
];
scene(narrow);
const small = walk();
assert.ok(small.some(([x, y]) => x === 14 && y === 8), "a small combatant takes the gap");
scene(narrow, { A: 4 });
const large = routeDirection(cpu, who(1), who(2));
assert.equal(large, undefined, "a large creature finds no route through a one-square gap");
console.log(`${version}: one-square gap: a small combatant takes it, a large one finds no route`);
// The locked target is sealed off: the route heads for the nearest enemy that can be reached, past an ally.
const sealed = scene([
  "#####.......",
  "#.T.#.......",
  "#####.......",
  ".......b....",
  "..A.........",
  "............",
  "...........E",
]);
const retarget = walk();
const [ex, ey] = at(sealed.E!), [ax, ay] = at(1);
assert.equal(Math.max(Math.abs(ax! - ex!), Math.abs(ay! - ey!)), 1, `the route reaches the enemy E instead: ${retarget}`);
console.log(`${version}: locked target sealed off: the route goes to the reachable enemy in ${retarget.length} steps, not to the nearer ally`);
// A large actor whose locked target is sealed off searches the whole arena. That used to exhaust the
// shared step budget and stop the game (#589). The search must finish and still find the reachable enemy.
scene([
  "#####.......",
  "#.T.#.......",
  "#####.......",
  ".......b....",
  "..A.........",
  "............",
  "...........E",
], { A: 4 });
const beforeLarge = cpu.mem.slice();
const largeDirection = routeDirection(cpu, who(1), who(2));
assert.deepEqual(cpu.mem, beforeLarge, "a large actor's whole-arena search leaves the game's memory untouched");
assert.notEqual(largeDirection, undefined, "a large actor still finds a route when the locked target is sealed off");
console.log(`${version}: large actor, locked target sealed off: the whole-arena search finishes`);
// A Stinking Cloud between them (terrain 0x1e): the route goes around it, unless the combatant has an
// effect the game's own step lets through clouds (0x20, the first the AI step tests).
const clouded = [
  "....T.....",
  "..........",
  "~~~~~~~~..",
  "..........",
  "....A.....",
];
scene(clouded);
const aroundCloud = walk();
assert.ok(!aroundCloud.some((square) => cloudAt(...square)), `the route stays out of the cloud: ${aroundCloud}`);
assert.ok(adjacent(), "and still arrives");
scene(clouded);
const effect = 0x7f00;
cpu.write8(effect, 0, 0x20); cpu.write16(effect, 5, 0); cpu.write16(effect, 7, 0);
cpu.write16(who(1).segment, 0x7f, 0); cpu.write16(who(1).segment, 0x81, effect);
const throughCloud = walk();
assert.ok(throughCloud.some((square) => cloudAt(...square)), "a protected combatant walks straight through");
assert.ok(throughCloud.length < aroundCloud.length, "which is shorter");
console.log(`${version}: cloud: around it in ${aroundCloud.length} steps; protected, through it in ${throughCloud.length}`);
// Allies alone close the way (a one-square-wide passage): the combatant steps up behind them, then waits.
const passage = [
  "######.#####",
  "######.#####",
  "######T#####",
  "######.#####",
  "######b#####",
  "######.#####",
  "######.#####",
  "######A#####",
  "............",
];
scene(passage);
assert.deepEqual(routeDecision(cpu, who(1), who(2)), { direction: 0 }, "two squares behind the ally: step up");
const queued = walk(3);
assert.equal(queued.length, 2, `it steps up behind the ally and stops: ${queued}`);
assert.deepEqual(routeDecision(cpu, who(1), who(2)), { wait: true }, "right behind the ally: wait");
console.log(`${version}: allies close the passage: up behind them in ${queued.length} steps, then it waits`);

// Costly terrain: the game's table (data.terrainCost) gives every combat terrain 1 or 255 (impassable), so a
// step costs 2 half-moves, 3 on a diagonal, wherever it is taken; the route weighs exactly that.
const terrainCosts = new Set(Array.from({ length: 66 }, (_, terrain) => cpu.read8(segment.data, data.terrainCost + terrain * 4)));
assert.deepEqual([...terrainCosts].sort((a, b) => a - b), [1, 255], "combat terrain costs 1 or is impassable");
// A diagonal costs 3 half-moves: to stand next to T, three squares east and one south, one diagonal and
// two straight steps (7), not three diagonals.
scene([
  "A.....",
  "......",
  "....T.",
]);
assert.equal(routePlan(cpu, who(1), who(2))?.cost, 7, "one diagonal (3) and two straight steps (2 each)");
const diagonal = walk();
assert.equal(diagonal.length, 3, `three steps: ${diagonal}`);
console.log(`${version}: terrain costs 1 or is impassable; a route of one diagonal and two straight steps costs 7 half-moves`);
// A corpse: in a real fight the game takes a downed or dead combatant off the map (combatOccupancy) at once
// (seen on the spell-aim fight: statuses 4, 5 and 6 with no square), so its square is open floor here too.
const corridor = [
  "######.#####",
  "######T#####",
  "######.#####",
  "######.#####",
  "######.#####",
  "######A#####",
];
scene(corridor);
const corpse = { segment: 0x7600, offset: 0 };
cpu.write16(segment.data, data.combatCreatures + 40 * 4, corpse.offset);
cpu.write16(segment.data, data.combatCreatures + 40 * 4 + 2, corpse.segment);
cpu.write8(corpse.segment, 0x10c, 6); cpu.write8(corpse.segment, 0x10e, 0);
cpu.write8(segment.data, data.combatLocations + 40 * 4, 16); cpu.write8(segment.data, data.combatLocations + 40 * 4 + 1, 8);
const overCorpse = walk();
assert.ok(overCorpse.some(([x, y]) => x === 16 && y === 8), `the route crosses the corpse's square: ${overCorpse}`);
console.log(`${version}: a corpse is off the map, as the game leaves it: the route crosses its square`);

// The game's own step is wrapped: waiting sets the moves left to none before it runs, so it takes the
// game's own way out of moves; otherwise the moves are untouched.
const stepSlice = loadedSlices.find(({ index }) => index === (code.aiStep as { slice: number }).slice)!;
const realStep = stepSlice.near.get(code.aiStep.at)!;
let movesSeen = -1;
const combat = { segment: 0x7e00, offset: 0 };
stepSlice.near.set(code.aiStep.at, (m) => { movesSeen = m.read8(combat.segment, combat.offset + 6); m.retf(4); });
installAiRouting(cpu);
setAiRouting(true);
const step = (moves: number) => {
  cpu.write16(who(1).segment, 0x108, combat.offset); cpu.write16(who(1).segment, 0x10a, combat.segment);
  cpu.write16(combat.segment, 0xa, who(2).offset); cpu.write16(combat.segment, 0xc, who(2).segment);
  cpu.write8(combat.segment, 0x14, 0); cpu.write8(combat.segment, 6, moves);
  const sp = cpu.sp;
  cpu.sp -= 8;
  cpu.write16(cpu.ss, cpu.sp, 0x1234); cpu.write16(cpu.ss, cpu.sp + 2, 0x5678);
  cpu.write16(cpu.ss, cpu.sp + 4, who(1).offset); cpu.write16(cpu.ss, cpu.sp + 6, who(1).segment);
  stepSlice.near.get(code.aiStep.at)!(cpu);
  assert.equal(cpu.sp, sp, "the step returns as the game's own does");
  return movesSeen;
};
scene(passage); walk(3);
assert.equal(step(12), 0, "right behind the ally the step runs with no moves left");
scene(passage);
assert.equal(step(12), 12, "with a free square ahead the moves are untouched");
// Hasted (more moves) or slowed (fewer): the route is the same each step, and the moves are the game's.
scene(passage);
assert.equal(step(24), 24, "a hasted combatant's moves are untouched");
scene(passage); walk(3);
assert.equal(step(1), 1, "with less than a step's moves the game's own step runs, even behind the ally");
setAiRouting(false);
scene(passage); walk(3);
assert.equal(step(12), 12, "Classic: the game's own step");
stepSlice.near.set(code.aiStep.at, realStep);
console.log(`${version}: the game's own step waits with its moves set to none; Classic is unchanged`);
// Fleeing, or no locked target (combat +0x14 set): the AI step does not ask the way, and the direction
// question from anywhere but the AI step (as flight and the game's other callers ask it) is the game's own.
setAiRouting(true);
scene([
  ".....T.....",
  "...........",
  "...#####...",
  "...#.A.#...",
]);
const own = greedy();
const facing = loadedSlices.find(({ index }) => index === (code.aiFacing as { slice: number }).slice)!.procs.get(code.aiFacing.at)!;
assert.equal((facing as { routing?: boolean }).routing, true, "the direction question is wrapped");
assert.equal(callOriginal(cpu, code.aiFacing, [who(1).segment, who(1).offset, who(2).segment, who(2).offset]) & 0xff, own,
  "asked from elsewhere than the AI step, the answer is the game's own");
setAiRouting(false);
console.log(`${version}: hasted and slowed moves are the game's; a fleeing or unlocked combatant's direction is the game's own`);
console.log("Verified routing for computer-run combatants against the game's own step probe.");
