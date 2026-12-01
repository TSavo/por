import assert from "node:assert/strict";
import { Cpu } from "../src/cpu/machine.js";
import { code, data, loadTranslation, segment } from "../src/runtime/bindings.js";
import { installImage } from "../src/runtime/overlay.js";
import { installClassRules, offerEnhancedClasses } from "./class-rules.js";
import { fixAvailable } from "./fix-command.js";
import { gameProgram, readGameFile, requireBrowserGameRoot } from "./gamedata.js";
import { callOriginal } from "./original-call.js";

const root = requireBrowserGameRoot();
const overlays = readGameFile(root, "GAME.OVR");
await loadTranslation(overlays);
const cpu = new Cpu();
installImage(cpu, gameProgram(root), overlays);
cpu.ds = segment.data;
cpu.ss = 0x8000;
cpu.sp = 0xfffe;
const races = cpu.linear(segment.data, data.raceClasses);
const originalRows = cpu.mem.slice(races, races + 8 * 12);
installClassRules(cpu);
for (const enhanced of [true, false]) {
  offerEnhancedClasses(cpu, enhanced);
  assert.deepEqual(cpu.mem.subarray(races, races + originalRows.length), originalRows,
    "Class creation must preserve every native race row, including the half-orc adjacent to the half-elf.");
}

const record = 0x7000;
function recompute(kind: number, level: number, cleric = 0) {
  const address = cpu.linear(record, 0);
  cpu.mem.fill(0, address, address + 0x11d);
  cpu.write8(record, 0x2e, kind === 10 ? 4 : 7);
  cpu.write8(record, 0x2f, kind);
  cpu.write8(record, 0x96 + (kind === 10 ? 4 : kind), level);
  if (kind === 10) cpu.write8(record, 0x96, cleric);
  callOriginal(cpu, code.recomputeCharacter, [record, 0]);
  return [...cpu.mem.subarray(address + 0xb2, address + 0xb9)];

}

for (let level = 1; level <= 8; level++) {
  assert.deepEqual(recompute(4, level), Array(7).fill(0), `Ranger spell slots at level ${level}`);
}

// A wounded single-member party isolates Fix eligibility from every other caster.
cpu.write16(segment.data, data.combatRoster, 0);
cpu.write16(segment.data, data.combatRoster + 2, record);
function canFix() {
  cpu.write8(record, 0x32, 10);
  cpu.write8(record, 0x11b, 9);
  return fixAvailable(cpu);
}
recompute(4, 8);
assert.equal(canFix(), false);
const clericSlots = recompute(0, 2);
assert.ok(clericSlots.some(slots => slots > 0));
assert.deepEqual(recompute(10, 1, 2), clericSlots);
assert.equal(canFix(), true, "A cleric/ranger can supply the party's sole Fix caster.");
console.log("Native race tables survive both presentations. Only the cleric/ranger receives cleric spell slots and supplies Fix.");
