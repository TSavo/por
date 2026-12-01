// npx tsx tools/verify-reclaimed-places.ts   (npm run verify:reclaimed-places; POR_GAMEDATA names the game)
//
// Reclaimed places (#401, R1): a place counts once its commission is reported at the clerk (255), not
// when the objective falls (254) or before. Each commission's areas are where the original script
// writes its 254 (docs/design/phlan-restoration-flags.txt, from both releases' ECL).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Cpu } from "../src/cpu/machine.js";
import { data, eclGlobalOffset, loadTranslation, segment } from "../src/runtime/bindings.js";
import { installImage } from "../src/runtime/overlay.js";
import { gameProgram, readGameFile, requireBrowserGameRoot } from "./gamedata.js";
import { reclaimedAreas, reclaimingCommissions } from "./reclaimed-places.js";

const root = requireBrowserGameRoot();
const overlays = readGameFile(root, "GAME.OVR");
const version = await loadTranslation(overlays);
const cpu = new Cpu();
installImage(cpu, gameProgram(root), overlays);
const globals = 0x6000;
assert.deepEqual(reclaimedAreas(cpu, segment.data), [], "no globals yet: nothing");
cpu.write16(segment.data, data.eclGlobals, 0);
cpu.write16(segment.data, data.eclGlobals + 2, globals);
const set = (address: number, value: number) => cpu.write16(globals, eclGlobalOffset(address), value);
for (const address of Object.keys(reclaimingCommissions)) set(Number(address), 0);
assert.deepEqual(reclaimedAreas(cpu, segment.data), [], "a new campaign has reclaimed nothing");
set(0x4abb, 24);
assert.deepEqual(reclaimedAreas(cpu, segment.data), [], "the Slums' fight count is not a reclaiming");
set(0x4abb, 254);
assert.deepEqual(reclaimedAreas(cpu, segment.data), [], "cleared but not reported: the city does not know yet");
set(0x4abb, 255);
assert.deepEqual(reclaimedAreas(cpu, segment.data), [20], "reported: the Slums are reclaimed");
set(0x4aba, 255);
set(0x4aa7, 255);
assert.deepEqual(reclaimedAreas(cpu, segment.data), [3, 4, 5, 6, 7, 20, 21], "the castle's quarters, the Slums and Sokal Keep");
console.log(`${version}: only a reported commission reclaims its places`);

// Each commission's places include the area whose script writes its 254, as the audit found.
const audit = readFileSync(new URL("../docs/design/phlan-restoration-flags.txt", import.meta.url), "utf8");
for (const [address, areas] of Object.entries(reclaimingCommissions)) {
  const global = `0x${Number(address).toString(16)}`;
  const section = audit.split("## ").find((part) => part.split("\n")[0]!.includes(` ${global} `));
  assert.ok(section, `${global} is in the audit`);
  const writers = [...section.matchAll(/ECL\d#(\d+)\s.*write .*SAVE\s+byte 254, mem /g)].map((match) => Number(match[1]));
  assert.ok(writers.length && writers.every((area) => areas.includes(area)), `${global}: written in ${writers}, mapped to ${areas}`);
}
console.log(`${version}: every reclaiming commission maps to the areas whose scripts complete it`);
