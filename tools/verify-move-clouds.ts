// npx tsx tools/verify-move-clouds.ts   (npm run verify:move-preview; POR_GAMEDATA names the game)
//
// Clouds in the combat movement preview (#408), on a hand-built arena with the game's own step probe:
// a square of Stinking Cloud (terrain 0x1e) next to the combatant is reachable and marked as a cloud;
// of two routes that leave the same moves, the one that keeps out of the cloud is taken; a square only
// a cloud reaches cheapest still goes through it; and asking leaves the game's memory untouched.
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
const arena = 0x6000, floor = 5, cloud = 0x1e;
const actor = { segment: 0x7020, offset: 0 };

// The actor at (10,5); `~` is cloud, `.` floor, in a 3 by 2 corner of an open arena.
cpu.write8(segment.data, data.gameState, 5);
cpu.write16(segment.data, data.combatArena, 0);
cpu.write16(segment.data, data.combatArena + 2, arena);
cpu.mem.fill(floor, cpu.linear(arena, 7), cpu.linear(arena, 7) + 1250);
cpu.mem.fill(0, cpu.linear(segment.data, data.combatOccupancy), cpu.linear(segment.data, data.combatOccupancy) + 1250);
for (let row = 1; row <= 72; row++) {
  cpu.write16(segment.data, data.combatCreatures + row * 4, 0);
  cpu.write16(segment.data, data.combatCreatures + row * 4 + 2, 0);
}
cpu.write8(arena, 7 + 5 * 50 + 11, cloud);
cpu.write16(segment.data, data.combatCreatures + 4, actor.offset);
cpu.write16(segment.data, data.combatCreatures + 6, actor.segment);
cpu.write8(segment.data, data.combatLocations + 4, 10);
cpu.write8(segment.data, data.combatLocations + 5, 5);
cpu.write8(segment.data, data.combatLocations + 7, 1);
cpu.write16(actor.segment, 0x7f, 0); cpu.write16(actor.segment, 0x81, 0);
cpu.write8(actor.segment, 0x10e, 1);
cpu.write8(segment.data, data.combatOccupancy + 5 * 50 + 10, 1);

const before = cpu.mem.slice();
const reach = withFarStatePreserved(() => reachable(cpu, actor, 1, [10, 5], 12));
assert.deepEqual(cpu.mem, before, "asking leaves the game's memory untouched");
const key = ([x, y]: [number, number]) => `${x},${y}`;
const via = new Map(reach.cells.map((cell, index) => [key(cell), key(reach.via[index]!)]));
assert.ok(via.has("11,5"), "the cloud's square is reachable");
assert.deepEqual(reach.clouds.map(key), ["11,5"], "and it is the one square marked as a cloud");
// (12,6): east then south-east through the cloud, or south-east then east past it: the same 5 half-moves.
assert.equal(via.get("12,6"), "11,6", "of two routes that leave the same moves, the one out of the cloud");
// (12,5): two steps east through the cloud (4 half-moves) beats going round it (6).
assert.equal(via.get("12,5"), "11,5", "a square the cloud reaches cheapest is still reached through it");
console.log(`verified clouds in the move preview on ${version}: marked, kept out of where the moves allow`);
