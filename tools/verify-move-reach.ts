// npx tsx tools/verify-move-reach.ts   (npm run verify:move-preview; POR_GAMEDATA names the game)
//
// The combat movement preview's reach (#408) on hand-built arenas, with the game's own step probe:
// a diagonal costs 3 half-moves and a straight step 2; walls and other combatants' squares are never
// reached, and a square behind a wall is reached around it; more moves (haste) reach further and fewer
// (slow) less, with none below a step's cost; a 2 by 2 creature does not pass a one-square gap that a
// man-sized one does. Asking never changes the game's memory.
import assert from "node:assert/strict";
import { Cpu } from "../src/cpu/machine.js";
import { data, loadTranslation, segment } from "../src/runtime/bindings.js";
import { installImage } from "../src/runtime/overlay.js";
import { withFarStatePreserved } from "../src/runtime/far.js";
import { gameProgram, readGameFile, requireBrowserGameRoot } from "./gamedata.js";
import { reachable } from "./move-preview.js";

const root = requireBrowserGameRoot();
const overlays = readGameFile(root, "GAME.OVR");
const version = await loadTranslation(overlays);
const cpu = new Cpu();
installImage(cpu, gameProgram(root), overlays);
cpu.ss = 0x8000; cpu.sp = 0xfffe; cpu.ds = segment.data;
const arena = 0x6000, floor = 5, wall = 1;
const record = (row: number) => ({ segment: 0x7000 + row * 0x20, offset: 0 });

/** An arena from a map at (10,5): `#` wall, `.` floor, `A` the actor, capitals its enemies. Where A stands. */
function scene(map: string[], actorSize = 1): [number, number] {
  cpu.write8(segment.data, data.gameState, 5);
  cpu.write16(segment.data, data.combatArena, 0);
  cpu.write16(segment.data, data.combatArena + 2, arena);
  cpu.mem.fill(floor, cpu.linear(arena, 7), cpu.linear(arena, 7) + 1250);
  cpu.mem.fill(0, cpu.linear(segment.data, data.combatOccupancy), cpu.linear(segment.data, data.combatOccupancy) + 1250);
  for (let row = 1; row <= 72; row++) {
    cpu.write16(segment.data, data.combatCreatures + row * 4, 0);
    cpu.write16(segment.data, data.combatCreatures + row * 4 + 2, 0);
  }
  let next = 2, start: [number, number] = [0, 0];
  map.forEach((line, y) => {
    if (line.startsWith("#")) for (let x = 0; x < 10; x++) cpu.write8(arena, 7 + (y + 5) * 50 + x, wall);
    if (line.endsWith("#")) for (let x = 10 + line.length; x < 50; x++) cpu.write8(arena, 7 + (y + 5) * 50 + x, wall);
  });
  map.forEach((line, y) => [...line].forEach((cell, x) => {
    if (cell === "#") cpu.write8(arena, 7 + (y + 5) * 50 + x + 10, wall);
    if (cell === "." || cell === "#") return;
    const row = cell === "A" ? 1 : next++;
    if (cell === "A") start = [x + 10, y + 5];
    const { segment: who } = record(row);
    cpu.write16(segment.data, data.combatCreatures + row * 4, 0);
    cpu.write16(segment.data, data.combatCreatures + row * 4 + 2, who);
    cpu.write8(segment.data, data.combatLocations + row * 4, x + 10);
    cpu.write8(segment.data, data.combatLocations + row * 4 + 1, y + 5);
    cpu.write8(segment.data, data.combatLocations + row * 4 + 3, cell === "A" ? actorSize : 1);
    cpu.write16(who, 0x7f, 0); cpu.write16(who, 0x81, 0);
    cpu.write8(who, 0x10e, cell === "A" ? 1 : 0);
    cpu.write8(segment.data, data.combatOccupancy + (y + 5) * 50 + x + 10, row);
  }));
  return start;
}
/** The squares reached with `moves` half-moves, as "x,y" relative to the actor; memory is untouched. */
function reach(start: [number, number], moves: number): Set<string> {
  const before = cpu.mem.slice();
  const result = withFarStatePreserved(() => reachable(cpu, record(1), 1, start, moves));
  assert.deepEqual(cpu.mem, before, "asking leaves the game's memory untouched");
  return new Set(result.cells.map(([x, y]) => `${x - start[0]},${y - start[1]}`));
}

const open = scene(["....", ".A..", "...."]);
assert.ok(reach(open, 2).has("1,0") && !reach(open, 2).has("1,1"), "2 half-moves: a straight step, not a diagonal");
assert.ok(reach(open, 3).has("1,1"), "3 half-moves: a diagonal");
assert.ok(reach(open, 5).has("2,1") && !reach(open, 5).has("2,2"), "5: a straight and a diagonal, not two diagonals");
console.log(`${version}: a straight step costs 2 half-moves and a diagonal 3`);

const walled = scene([".#...", "A#...", ".#...", "....."]);
const aroundWall = reach(walled, 12);
assert.ok(!aroundWall.has("1,-1") && !aroundWall.has("1,0") && !aroundWall.has("1,1"), "no wall square");
assert.ok(aroundWall.has("2,0"), "the square behind the wall is reached around it");
assert.ok(!reach(walled, 6).has("2,0"), "but not with too few moves to go around");
console.log(`${version}: walls are never reached; the square behind one is reached around it`);

const crowded = scene(["A.B.."]);
assert.ok(!reach(crowded, 12).has("2,0"), "another combatant's square is never reached");
console.log(`${version}: another combatant's square is never reached`);

const field = scene([".......", ".......", "...A...", ".......", "......."]);
const counts = [1, 6, 12, 24].map((moves) => reach(field, moves).size);
assert.equal(counts[0], 0, "less than a step's cost reaches nothing");
assert.ok(counts[1] < counts[2] && counts[2] < counts[3], `slowed reaches less, hasted more: ${counts.join(", ")}`);
console.log(`${version}: 1, 6, 12 and 24 half-moves reach ${counts.join(", ")} squares`);

const gap = ["......", "##.###", "......", "..A..."];
const small = reach(scene(gap, 1), 12), large = reach(scene(gap, 4), 12);
assert.ok(small.has("0,-3"), "a man-sized combatant passes the one-square gap");
assert.ok(!large.has("0,-3") && !large.has("0,-2"), "a 2 by 2 creature does not");
console.log(`${version}: a 2 by 2 creature does not pass a one-square gap a man-sized one does`);
console.log("Verified the movement preview's reach against the game's own step rules.");
