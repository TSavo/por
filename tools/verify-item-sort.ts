// Sort (#406): readied first, then weapons, ammunition, shields, armor and the rest by the kind table's
// category, stable within a group; only the list's links move, never an item or its bytes.
import assert from "node:assert/strict";
import { Cpu } from "../src/cpu/machine.js";
import { code, data, far, isAt, isFar, loadTranslation, segment } from "../src/runtime/bindings.js";
import { attachDos } from "../src/runtime/dos.js";
import { farCall, farCallObservers } from "../src/runtime/far.js";
import { installImage } from "../src/runtime/overlay.js";
import { gameFiles, gameProgram, readGameFile, requireBrowserGameRoot, usePortPaths } from "./gamedata.js";
import { canSortItems, inventoryItems, sortItems } from "./item-sort.js";
import type { Character } from "./original-call.js";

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
// Run the program to its title, so the kind table is the game's own.
const reachedTitle = new Error("title");
farCallObservers.set(cpu, (seg, off) => {
  if (isAt(cpu, cpu.ip, code.titlePublisher) && isFar(seg, off, far.showPicture)) throw reachedTitle;
});
assert.throws(() => farCall(cpu, boot.cs, boot.ip), (error) => error === reachedTitle);
farCallObservers.delete(cpu);

const category = (kind: number) => cpu.read8(segment.data, data.itemKinds + kind * 16);
const kindOf = (wanted: number) => {
  const kind = [...Array(128).keys()].find((id) => category(id) === wanted && cpu.read8(segment.data, data.itemKinds + id * 16 + 1));
  return kind ?? [...Array(128).keys()].find((id) => category(id) === wanted)!;
};
const weapon = kindOf(0), shield = kindOf(1), armor = kindOf(2), ammunition = kindOf(10);
const other = [...Array(128).keys()].find((id) => ![0, 1, 2, 10].includes(category(id)) && category(id) < 0x40)!;
assert.ok([weapon, shield, armor, ammunition, other].every((kind) => kind !== undefined), "the kind table has every category");

const who: Character = { segment: 0x9300, offset: 0 };
/** A character holding items of these kinds in this order, each 63 bytes apart, tagged by +0x39. */
function holding(items: { kind: number; ready?: boolean }[]): Character[] {
  cpu.mem.fill(0, cpu.linear(who.segment, 0), cpu.linear(who.segment, 0) + 0x2000);
  const nodes = items.map((_, index) => ({ segment: who.segment, offset: 0x400 + index * 63 }));
  let link = 0xc8;
  items.forEach(({ kind, ready }, index) => {
    const node = nodes[index]!;
    cpu.write8(node.segment, node.offset + 0x2e, kind);
    cpu.write8(node.segment, node.offset + 0x34, ready ? 1 : 0);
    cpu.write8(node.segment, node.offset + 0x39, index + 1);
    cpu.write8(node.segment, node.offset + 0x32, index * 3);
    cpu.write16(who.segment, link, node.offset);
    cpu.write16(who.segment, link + 2, node.segment);
    link = node.offset + 0x2a;
  });
  return nodes;
}
const tags = () => inventoryItems(cpu, who).map((item) => cpu.read8(item.segment, item.offset + 0x39));
const bytes = () => Buffer.from(cpu.mem.subarray(cpu.linear(who.segment, 0x400), cpu.linear(who.segment, 0x400 + 63 * 8)));
const withoutLinks = (buffer: Buffer) => { const copy = Buffer.from(buffer); for (let i = 0; i < 8; i++) copy.fill(0, i * 63 + 0x2a, i * 63 + 0x2e); return copy; };

holding([{ kind: other }, { kind: armor }, { kind: weapon }, { kind: ammunition }, { kind: shield, ready: true },
  { kind: weapon, ready: true }, { kind: other }, { kind: weapon }]);
const before = bytes();
assert.equal(canSortItems(cpu, who), true);
assert.equal(sortItems(cpu, who), 8);
// Readied (5, 6 in their order), weapons (3, 8), ammunition (4), armor (2), then the rest (1, 7).
assert.deepEqual(tags(), [5, 6, 3, 8, 4, 2, 1, 7]);
assert.deepEqual(withoutLinks(bytes()), withoutLinks(before), "no item's own bytes changed");
assert.equal(canSortItems(cpu, who), false, "a sorted list offers no Sort");
assert.equal(sortItems(cpu, who), 0, "sorting again moves nothing");
assert.deepEqual(tags(), [5, 6, 3, 8, 4, 2, 1, 7]);
// Hidden bonuses (+0x32 differs by item) and curses never decide a place: equal kinds keep their order.
holding([{ kind: weapon }, { kind: weapon }, { kind: weapon }]);
cpu.write8(who.segment, 0x400 + 0x36, 1);
assert.equal(canSortItems(cpu, who), false);
// An empty list, and a single item, have nothing to sort.
holding([]);
assert.equal(canSortItems(cpu, who), false);
holding([{ kind: armor }]);
assert.equal(sortItems(cpu, who), 0);
console.log(`Item sort in ${version}: readied, then weapons, ammunition, shields, armor and the rest, stable, links only.`);
