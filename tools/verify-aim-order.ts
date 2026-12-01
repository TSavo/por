// npx tsx tools/verify-aim-order.ts   (npm run verify:aim-order; POR_GAMEDATA names the game)
//
// Aim at enemies first (#518) on hand-built arenas: the game's own target list (slice 13 32e6, the list
// Aim's Next and Prev step through) is built, then reordered. An attack's list holds the enemies alone,
// nearest first, starting at the combatant's own target; a helpful spell's list holds the party; with
// nobody on that side the game's list stands; and the rows are the game's own rows, in the game's own
// order within each side. Off, the list is the game's.
import assert from "node:assert/strict";
import { Cpu } from "../src/cpu/machine.js";
import { code, data, loadTranslation, segment } from "../src/runtime/bindings.js";
import { installImage } from "../src/runtime/overlay.js";
import { withFarStatePreserved } from "../src/runtime/far.js";
import { callOriginal } from "./original-call.js";
import { gameProgram, readGameFile, requireBrowserGameRoot } from "./gamedata.js";
import { orderAimList } from "./aim-order.js";

const root = requireBrowserGameRoot();
const overlays = readGameFile(root, "GAME.OVR");
const version = await loadTranslation(overlays);
const cpu = new Cpu();
installImage(cpu, gameProgram(root), overlays);
cpu.ss = 0x8000; cpu.sp = 0xfffe; cpu.ds = segment.data;
const arena = 0x6000, floor = 5, frame = 0xf000;
const record = (row: number) => ({ segment: 0x7000 + row * 0x20, offset: 0 });
const combat = (row: number) => ({ segment: 0x7900 + row * 0x10, offset: 0 });

/** An arena from a map at (10,5): `A` the actor, lowercase its party, capitals enemies. Rows by letter. */
function scene(map: string[]): Map<string, number> {
  cpu.write8(segment.data, data.gameState, 5);
  cpu.write16(segment.data, data.combatArena, 0);
  cpu.write16(segment.data, data.combatArena + 2, arena);
  cpu.mem.fill(floor, cpu.linear(arena, 7), cpu.linear(arena, 7) + 1250);
  cpu.mem.fill(0, cpu.linear(segment.data, data.combatOccupancy), cpu.linear(segment.data, data.combatOccupancy) + 1250);
  for (let row = 1; row <= 72; row++) {
    cpu.write16(segment.data, data.combatCreatures + row * 4, 0);
    cpu.write16(segment.data, data.combatCreatures + row * 4 + 2, 0);
  }
  const rows = new Map<string, number>();
  let count = 0;
  let next = 2;
  map.forEach((line, y) => [...line].forEach((cell, x) => {
    if (cell === ".") return;
    const row = cell === "A" ? 1 : next++;
    count++;
    rows.set(cell, row);
    const who = record(row);
    cpu.write16(segment.data, data.combatCreatures + row * 4, who.offset);
    cpu.write16(segment.data, data.combatCreatures + row * 4 + 2, who.segment);
    cpu.write8(segment.data, data.combatLocations + row * 4, x + 10);
    cpu.write8(segment.data, data.combatLocations + row * 4 + 1, y + 5);
    cpu.write8(segment.data, data.combatLocations + row * 4 + 3, 1);
    cpu.mem.fill(0, cpu.linear(who.segment, 0), cpu.linear(who.segment, 0) + 0x120);
    cpu.write8(who.segment, 0x10e, cell === cell.toUpperCase() && cell !== "A" ? 1 : 0);
    cpu.write16(who.segment, 0x108, combat(row).offset);
    cpu.write16(who.segment, 0x10a, combat(row).segment);
    cpu.mem.fill(0, cpu.linear(combat(row).segment, 0), cpu.linear(combat(row).segment, 0) + 0x40);
    cpu.write8(segment.data, data.combatOccupancy + (y + 5) * 50 + x + 10, row);
  }));
  // Row 0's size byte holds how many combatants there are.
  cpu.write8(segment.data, data.combatLocations + 3, count);
  return rows;
}
/** The game's own list for the actor, as rows: Next and Prev's order. */
function nativeList(): number[] {
  const actor = record(1);
  withFarStatePreserved(() => callOriginal(cpu, code.aimTargetList, [actor.segment, actor.offset, frame]));
  return listed();
}
const listed = () => Array.from({ length: cpu.read8(cpu.ss, frame - 0xda) }, (_, i) => cpu.read8(cpu.ss, frame - 0xd8 + i * 3));
const letters = (rows: Map<string, number>, list: number[]) => list.map((row) => [...rows].find(([, r]) => r === row)?.[0]).join("");

const map = ["...B....", ".a.A..C.", "......b.", "D......."];
const rows = scene(map);
const original = nativeList();
console.log(`${version}: the game's own list: ${letters(rows, original)}`);
assert.ok(original.length >= 5, "the game lists every combatant it can aim at");

orderAimList(cpu, frame, record(1), "other");
const enemies = letters(rows, listed());
assert.equal(enemies, letters(rows, original.filter((row) => /[A-Z]/.test(letters(rows, [row])) && row !== 1)),
  "an attack steps through the enemies alone, in the game's own order");
console.log(`${version}: an attack's Next and Prev: ${enemies}`);

nativeList();
orderAimList(cpu, frame, record(1), "own");
const party = letters(rows, listed());
assert.ok(party.length && [...party].every((letter) => /[a-zA]/.test(letter) && !/[B-Z]/.test(letter)), "a helpful spell steps through the party");
console.log(`${version}: a helpful spell's Next and Prev: ${party}`);

// The combatant's own target comes first, and Next goes on from it in the game's order.
const target = record(rows.get("C")!);
cpu.write16(combat(1).segment, 0xa, target.offset);
cpu.write16(combat(1).segment, 0xc, target.segment);
nativeList();
orderAimList(cpu, frame, record(1), "other");
const fromTarget = letters(rows, listed());
assert.equal(fromTarget[0], "C", "the combatant's own target first");
assert.equal([...fromTarget].sort().join(""), [...enemies].sort().join(""), "the same enemies");
console.log(`${version}: with C targeted: ${fromTarget}`);

// Nobody on the other side: the game's list stands.
const alone = scene(["a.A..b"]);
const before = nativeList();
assert.equal(orderAimList(cpu, frame, record(1), "other"), false);
assert.deepEqual(listed(), before, "no enemies: the game's own list");
console.log(`${version}: with no enemy the list is the game's: ${letters(alone, before)}`);
console.log("Verified Aim's enemies-first order against the game's own target list.");
