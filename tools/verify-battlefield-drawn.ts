// npx tsx tools/verify-battlefield-drawn.ts   (part of npm run verify:battlefield)
//
// The whole battlefield (#517) shows the combatants the game itself draws. The game's icon routine (slice
// 31 071a) draws a combatant only when its size in the combat locations is not 0, and has no other test
// (no invisibility test). On a hand-built arena: a size-1 kobold, a size-2 giant and a size-0 combatant;
// the overview lists the first two at their sizes and leaves out the third.
import assert from "node:assert/strict";
import { Cpu } from "../src/cpu/machine.js";
import { data, loadTranslation, segment } from "../src/runtime/bindings.js";
import { installImage } from "../src/runtime/overlay.js";
import { battlefieldOverview } from "./battlefield-overview.js";
import { gameProgram, readGameFile, requireBrowserGameRoot } from "./gamedata.js";

const root = requireBrowserGameRoot();
const overlays = readGameFile(root, "GAME.OVR");
await loadTranslation(overlays);
const cpu = new Cpu();
installImage(cpu, gameProgram(root), overlays);
cpu.ds = segment.data;
const arena = 0x6000;
cpu.write8(segment.data, data.gameState, 5);
cpu.write16(segment.data, data.combatArena, 0);
cpu.write16(segment.data, data.combatArena + 2, arena);
cpu.mem.fill(5, cpu.linear(arena, 7), cpu.linear(arena, 7) + 1250);
for (let row = 1; row <= 72; row++) { cpu.write16(segment.data, data.combatCreatures + row * 4, 0); cpu.write16(segment.data, data.combatCreatures + row * 4 + 2, 0); }
const place = (row: number, x: number, y: number, size: number) => {
  const record = 0x7000 + row * 0x20;
  cpu.write16(segment.data, data.combatCreatures + row * 4 + 2, record);
  cpu.write8(segment.data, data.combatLocations + row * 4, x);
  cpu.write8(segment.data, data.combatLocations + row * 4 + 1, y);
  cpu.write8(segment.data, data.combatLocations + row * 4 + 3, size);
  cpu.write8(record, 0x10c, 0); cpu.write8(record, 0x10e, 1);
};
place(1, 10, 5, 1);
place(2, 14, 6, 2);
place(3, 18, 7, 0);
const view = battlefieldOverview(cpu);
assert.ok(view, "a fight has an overview");
assert.deepEqual(view.combatants.map(([x, y, size]) => [x, y, size]), [[10, 5, 1], [14, 6, 2]], "the size-0 combatant is left out");
console.log("ok   the overview lists the combatants the game draws: sizes 1 and 2, not 0");
