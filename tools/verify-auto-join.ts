// Auto Join (#405): identical stacks join through the game's own Join, keeping totals, the readied
// stack and overflow past 255; stacks that differ, or that the native comparison would mix, stay apart.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Cpu } from "../src/cpu/machine.js";
import { code, data, far, isAt, isFar, loadTranslation, segment } from "../src/runtime/bindings.js";
import { attachDos } from "../src/runtime/dos.js";
import { farCall, farCallObservers } from "../src/runtime/far.js";
import { installImage } from "../src/runtime/overlay.js";
import { autoJoin } from "./auto-join.js";
import { gameFiles, gameProgram, readGameFile, requireBrowserGameRoot, usePortPaths } from "./gamedata.js";
import { callOriginal, type Character } from "./original-call.js";
import { weaponSets } from "./weapon-sets.js";

const root = requireBrowserGameRoot();
const overlays = readGameFile(root, "GAME.OVR");
const version = await loadTranslation(overlays);
const cpu = new Cpu();
const boot = installImage(cpu, gameProgram(root), overlays);
attachDos(cpu, usePortPaths(gameFiles(root)));
cpu.ss = boot.ss;
cpu.sp = boot.sp || 0xfffe;
cpu.ds = 0x2000;
cpu.es = 0x9ff0;
cpu.write16(cpu.es, 2, 0x9ff0);
cpu.stepBudget = 50_000_000;
// Let Turbo Pascal set up its heap, so the native Join can free the stacks it takes.
const reachedTitle = new Error("title");
farCallObservers.set(cpu, (seg, off) => {
  if (isAt(cpu, cpu.ip, code.titlePublisher) && isFar(seg, off, far.showPicture)) throw reachedTitle;
});
assert.throws(() => farCall(cpu, boot.cs, boot.ip), (error) => error === reachedTitle);
farCallObservers.delete(cpu);

const fixture = JSON.parse(readFileSync("qa/fixtures/guide-party-slums-first-training/H.json", "utf8"));
const record = Buffer.from(fixture.party["SAVE\\CHRDATH1.SAV"], "base64");
const template = Buffer.from(fixture.party["SAVE\\CHRDATH1.ITM"], "base64").subarray(0, 63);
const who: Character = { segment: 0x9300, offset: 0 };

/** The game's own GetMem (Turbo Pascal: 0af8:023f in 1.3, 05bb:0329 in the first release), so the native Join can free what it takes. */
function getMem(size: number): Character {
  const sp = cpu.sp, result = { segment: 0x9300, offset: 0x1ff0 };
  // The first release's GetMem fills a pointer variable, the later one returns the pointer in DX:AX.
  if (version !== "1.3") { cpu.push(result.segment); cpu.push(result.offset); }
  cpu.push(size);
  cpu.push(cpu.cs);
  cpu.push(cpu.ip);
  if (version === "1.3") farCall(cpu, 0xaf8, 0x23f);
  else farCall(cpu, 0x5bb, 0x329);
  assert.equal(cpu.sp, sp);
  return version === "1.3" ? { segment: cpu.dx, offset: cpu.ax }
    : { segment: cpu.read16(result.segment, result.offset + 2), offset: cpu.read16(result.segment, result.offset) };
}

interface Stack { count: number; ready?: boolean; magic?: number; charges?: number }
/** A character holding these stacks of one kind (a fresh copy of the fixture's first item each). */
function holding(stacks: Stack[]): Character[] {
  cpu.mem.fill(0, cpu.linear(who.segment, 0), cpu.linear(who.segment, 0) + 0x2000);
  cpu.mem.set(record, cpu.linear(who.segment, 0));
  cpu.write16(who.segment, 0x7f, 0);
  cpu.write16(who.segment, 0x81, 0);
  const items = stacks.map(() => getMem(63));
  stacks.forEach((stack, i) => {
    const item = items[i]!;
    cpu.mem.set(template, cpu.linear(item.segment, item.offset));
    const write8 = (at: number, value: number) => cpu.write8(item.segment, item.offset + at, value);
    write8(0x39, stack.count);
    write8(0x34, stack.ready ? 1 : 0);
    write8(0x36, 0);
    write8(0x3c, 0);
    write8(0x2f, stack.magic ?? 0);
    write8(0x3d, stack.charges ?? 0);
    const next = items[i + 1];
    cpu.write16(item.segment, item.offset + 0x2a, next?.offset ?? 0);
    cpu.write16(item.segment, item.offset + 0x2c, next?.segment ?? 0);
  });
  cpu.write16(who.segment, 0xc8, items[0]?.offset ?? 0);
  cpu.write16(who.segment, 0xca, items[0]?.segment ?? 0);
  cpu.write8(who.segment, 0xc7, items.length);
  cpu.write16(segment.data, data.actor, 0);
  cpu.write16(segment.data, data.actor + 2, who.segment);
  callOriginal(cpu, code.rebuildEquipment, [who.segment, 0]);
  return items;
}
function held(): { count: number; ready: boolean; at: number }[] {
  const found = [];
  let link = { segment: who.segment, offset: 0xc8 };
  for (;;) {
    const offset = cpu.read16(link.segment, link.offset), seg = cpu.read16(link.segment, link.offset + 2);
    if (!seg && !offset) return found;
    found.push({ count: cpu.read8(seg, offset + 0x39), ready: cpu.read8(seg, offset + 0x34) !== 0, at: seg });
    link = { segment: seg, offset: offset + 0x2a };
  }
}

// Three stacks of 100, the middle one readied: the readied stack takes 155 and stays readied; 45 remain apart.
holding([{ count: 100 }, { count: 100, ready: true }, { count: 100 }]);
assert.equal(autoJoin(cpu, who), 1);
assert.deepEqual(held().map(({ count, ready }) => [count, ready]), [[255, true], [45, false]]);
assert.equal(cpu.read8(who.segment, 0xc7), 2, "the item count follows the list");
assert.equal(autoJoin(cpu, who), 0, "a joined list stays as it is");

// Small stacks join into one; the actor pointer is put back.
cpu.write16(segment.data, data.actor + 2, 0x1234);
holding([{ count: 3 }, { count: 4 }, { count: 5 }]);
cpu.write16(segment.data, data.actor + 2, 0x1234);
assert.equal(autoJoin(cpu, who), 1);
assert.deepEqual(held().map(({ count }) => count), [12]);
assert.equal(cpu.read16(segment.data, data.actor + 2), 0x1234, "the game's own actor is restored");

// Different magic, different charges, two readied stacks and single items stay apart.
for (const [stacks, why] of [
  [[{ count: 5 }, { count: 5, magic: 1 }], "different magic"],
  [[{ count: 5 }, { count: 5, charges: 3 }], "different charges (the native compare skips them)"],
  [[{ count: 5, ready: true }, { count: 5, ready: true }], "two readied stacks"],
  [[{ count: 0 }, { count: 0 }], "items that are not stacks"],
  [[{ count: 255 }, { count: 10 }], "an already full stack"],
] as [Stack[], string][]) {
  holding(stacks);
  const before = held();
  assert.equal(autoJoin(cpu, who), 0, why);
  assert.deepEqual(held(), before, why);
}

// A weapon designation of the stack that joined points at the one that remains.
const items = holding([{ count: 6 }, { count: 6 }]);
const store = weaponSets(cpu);
const later = store.choices(cpu, who).filter((choice) => choice.segment === items[1]!.segment && choice.offset === items[1]!.offset);
assert.ok(later.length, "the fixture item is a weapon");
{
  assert.ok(store.designate(cpu, who, later[0]!.id, later[0]!.mode));
  autoJoin(cpu, who);
  assert.equal(store.selected(cpu, who)[later[0]!.mode], later[0]!.id.replace(/:\d+$/, ":0"));
}
console.log(`Auto Join in ${version}: native joins keep totals, the readied stack and overflow; mismatched stacks stay apart.`);
