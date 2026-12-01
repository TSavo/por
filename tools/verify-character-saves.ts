// npx tsx tools/verify-character-saves.ts   (npm run verify:character-saves; POR_GAMEDATA names the game)
//
// Saving throws on the sheet (#521) against the game's own saving throw (slice 24 0d63), for every
// member of qa/fixtures/walk-grishnak-inn (slot H, seven characters with their innate effects) and a few
// edge cases: for each of the five kinds, the d20 roll the sheet shows is the least roll with which the
// game's routine saves, the d20 forced in a copy. Showing the numbers writes nothing and rolls nothing.
// Attacks a round are the record's half attacks.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Cpu } from "../src/cpu/machine.js";
import { code, far, loadTranslation, segment } from "../src/runtime/bindings.js";
import { installImage } from "../src/runtime/overlay.js";
import { farKey, farTable, gameProgress, withFarStatePreserved } from "../src/runtime/far.js";
import { callOriginal } from "./original-call.js";
import { gameProgram, readGameFile, requireBrowserGameRoot } from "./gamedata.js";
import { characterSaves } from "./character-saves.js";

const root = requireBrowserGameRoot();
const overlays = readGameFile(root, "GAME.OVR");
const version = await loadTranslation(overlays);
const cpu = new Cpu();
installImage(cpu, gameProgram(root), overlays);
cpu.ss = 0x8000; cpu.sp = 0xfffe; cpu.ds = segment.data;
const save = JSON.parse(readFileSync(new URL("../qa/fixtures/walk-grishnak-inn/after/H.json", import.meta.url), "utf8"));
const file = (name: string) => save.party[`SAVE\\${name}`] && Buffer.from(save.party[`SAVE\\${name}`], "base64");

/** The least d20 roll with which the game's own saving throw succeeds, with no bonus from its caller. */
function nativeNeeds(member: { segment: number; offset: number }, kind: number): number {
  const [randomSegment, randomAt] = far.random;
  const key = farKey(randomSegment!, randomAt!);
  const original = farTable.get(key);
  try {
    for (let roll = 1; roll <= 20; roll++) {
      const query = new Cpu();
      query.mem.set(cpu.mem);
      for (const r of ["sp", "ss", "ds", "cs", "ip", "bp"] as const) query[r] = cpu[r];
      // Random(20) + 1 is the d20: answer roll - 1.
      farTable.set(key, (m) => { m.ax = roll - 1; m.retf(2); });
      const saved = withFarStatePreserved(() => callOriginal(query, code.savingThrow, [member.segment, member.offset, kind, 0])) & 0xff;
      if (saved) return roll;
    }
    return 21;
  } finally {
    if (original) farTable.set(key, original); else farTable.delete(key);
  }
}

function check(name: string, member: { segment: number; offset: number }) {
  const before = cpu.mem.slice(), dice = gameProgress.dice;
  const shown = characterSaves(cpu, member);
  assert.deepEqual(cpu.mem, before, "showing the saves writes nothing");
  assert.equal(gameProgress.dice, dice, "and rolls nothing");
  const native = [0, 1, 2, 3, 4].map((kind) => nativeNeeds(member, kind));
  assert.deepEqual(shown.saves, native, `${name}: the sheet's rolls are the game's`);
  return `${name} ${shown.saves.join("/")} attacks ${shown.halfAttacks / 2}`;
}

const lines: string[] = [];
for (let index = 1; index <= 7; index++) {
  const record = file(`CHRDATH${index}.SAV`)!;
  const member = { segment: 0x7000 + index * 0x40, offset: 0 };
  cpu.mem.set(record, cpu.linear(member.segment, 0));
  // The effects list: the slot's .SPC nodes (type, time, data, flag, next), the innate effects.
  const effects = file(`CHRDATH${index}.SPC`);
  if (effects) {
    const node = { segment: 0x7020 + index * 0x40, offset: 0 };
    cpu.mem.set(effects, cpu.linear(node.segment, 0));
    cpu.write16(node.segment, 5, 0); cpu.write16(node.segment, 7, 0);
    cpu.write16(member.segment, 0x7f, node.offset); cpu.write16(member.segment, 0x81, node.segment);
  } else { cpu.write16(member.segment, 0x7f, 0); cpu.write16(member.segment, 0x81, 0); }
  const name = record.subarray(1, 1 + record[0]!).toString();
  lines.push(check(name, member));
}
console.log(`${version}: ${lines.join("; ")}`);

// Edge cases: a record bonus (+0x101) of 3, a save number of 1 (a 1 still fails) and of 25 (a 20 still saves).
const edge = { segment: 0x7000 + 1 * 0x40, offset: 0 };
cpu.write8(edge.segment, 0x101, 3);
cpu.write8(edge.segment, 0x6d, 1);
cpu.write8(edge.segment, 0x6e, 25);
console.log(`${version}: edge cases ${check("bonus 3, save 1 and 25", edge)}`);
cpu.write8(edge.segment, 0xa1, 3);
assert.equal(characterSaves(cpu, edge).halfAttacks, 3, "3 half attacks: 3/2 a round");
console.log("Verified the sheet's saving throws against the game's own saving throw.");
