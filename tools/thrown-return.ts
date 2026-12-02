import type { Cpu } from "../src/cpu/machine.js";
import { data, segment as unit } from "../src/runtime/bindings.js";
import { inventoryItems } from "./item-sort.js";
import { partyMembers, type Character } from "./original-call.js";

/**
 * Return thrown weapons (#534), Enhanced: after a won fight, a single weapon a member threw (a hand axe,
 * a hammer, a spear, a dagger) is in the treasure, and the page takes it back for that member with the
 * game's own Take, then readies it with the game's own Ready when the member has no weapon ready. Stacks
 * (arrows, darts, javelins of two) are never touched, and the game itself drops a thrown javelin.
 *
 * As the fight starts, each member's single weapons are noted, all 63 bytes of each. At the treasure
 * menu, a noted weapon the member no longer carries that lies in the treasure with the same bytes (its
 * list link and readied mark aside) is that member's. Nothing is moved here: the page presses the keys
 * (tools/thrown-return.mjs), so weight, slots and the treasure list are what a Take by hand leaves.
 * Idea: Talonius's Brazen Crows (Retrieve Thrown).
 */
const next = 0x2a, kind = 0x2e, ready = 0x34, quantity = 0x39, size = 63;

/** `owed`: the weapon was seen in the treasure, so once carried again it was taken back. */
export interface NotedWeapon { member: number; bytes: number[]; owed?: boolean }
export interface ThrownReturn { member: number; name: string; row: number }
/** A taken-back weapon to ready: the member's row in its own item list. */
export interface ThrownReady { member: number; name: string; row: number }
export interface ThrownReturns { actor: number; returns: ThrownReturn[]; ready: ThrownReady[] }

const bytesOf = (cpu: Cpu, item: Character) => Array.from({ length: size }, (_, i) => cpu.read8(item.segment, (item.offset + i) & 0xffff));
/**
 * Bytes that say what the item is, from its kind on: the name text before it is the game's last drawn
 * label ("1 Hand Axe +1" in the treasure), and the list link, the readied mark and a single item's count
 * (0 or 1) are where it lies, not what it is.
 */
const same = (a: number[], b: number[]) => a.every((byte, i) => i < kind || i === ready || i === ready + 1 ||
  (i === quantity ? Math.max(byte, 1) === Math.max(b[i]!, 1) : byte === b[i]));
const isWeapon = (cpu: Cpu, bytes: number[]) => cpu.read8(unit.data, data.itemKinds + bytes[kind]! * 16) === 0;
function name(cpu: Cpu, who: Character): string {
  return Array.from({ length: Math.min(15, cpu.read8(who.segment, who.offset)) }, (_, i) => String.fromCharCode(cpu.read8(who.segment, (who.offset + 1 + i) & 0xffff))).join("").trim();
}

/**
 * The members' single weapons, noted before a fight. Never throws: where the list is not the party's
 * alone (a fight's list, with its monsters), nothing is noted and the feature stays out of the way.
 */
export function noteWeapons(cpu: Cpu): NotedWeapon[] {
  try { return notedNow(cpu); } catch { return []; }
}

function notedNow(cpu: Cpu): NotedWeapon[] {
  return partyMembers(cpu).flatMap((who, member) => inventoryItems(cpu, who).map((item) => bytesOf(cpu, item))
    .filter((bytes) => bytes[quantity]! <= 1 && isWeapon(cpu, bytes)).map((bytes) => ({ member, bytes })));
}

export function treasureItems(cpu: Cpu): Character[] {
  const found: Character[] = [];
  let at = { offset: cpu.read16(unit.data, data.treasureItems), segment: cpu.read16(unit.data, data.treasureItems + 2) };
  while ((at.offset || at.segment) && found.length < 128) {
    found.push(at);
    at = { offset: cpu.read16(at.segment, (at.offset + next) & 0xffff), segment: cpu.read16(at.segment, (at.offset + next + 2) & 0xffff) };
  }
  return found;
}

/**
 * What to take back, for whom, and the treasure row it is on; then the taken-back weapons to ready, for a
 * member with no weapon ready. Undefined when there is nothing to do.
 */
export function thrownReturns(cpu: Cpu, noted: NotedWeapon[]): ThrownReturns | undefined {
  try { return returnsNow(cpu, noted); } catch { return undefined; }
}

function returnsNow(cpu: Cpu, noted: NotedWeapon[]): ThrownReturns | undefined {
  const party = partyMembers(cpu);
  const loot = treasureItems(cpu).map((item) => bytesOf(cpu, item));
  const carried = party.map((who) => inventoryItems(cpu, who));
  const carriedBytes = carried.map((items) => items.map((item) => bytesOf(cpu, item)));
  const usedLoot = new Set<number>(), usedCarried = new Set<string>();
  const returns: ThrownReturn[] = [], toReady: ThrownReady[] = [];
  const hasReadyWeapon = (member: number) => carried[member]!.some((item, row) =>
    cpu.read8(item.segment, (item.offset + ready) & 0xffff) && isWeapon(cpu, carriedBytes[member]![row]!));
  for (const weapon of noted) {
    const who = party[weapon.member];
    if (!who) continue;
    // Still carried (or carried again): that copy is accounted for.
    const row = carriedBytes[weapon.member]!.findIndex((bytes, index) => !usedCarried.has(`${weapon.member}:${index}`) && same(weapon.bytes, bytes));
    if (row >= 0) {
      usedCarried.add(`${weapon.member}:${row}`);
      const item = carried[weapon.member]![row]!;
      // The game's own Ready test (slice 19 162a in 1.3): the kind's classes, byte 13, against the record's +0xb0.
      const classMay = (cpu.read8(unit.data, data.itemKinds + weapon.bytes[kind]! * 16 + 13) & cpu.read8(who.segment, (who.offset + 0xb0) & 0xffff)) !== 0;
      if (weapon.owed && classMay && !cpu.read8(item.segment, (item.offset + ready) & 0xffff) && !hasReadyWeapon(weapon.member) &&
        !toReady.some((entry) => entry.member === weapon.member)) toReady.push({ member: weapon.member, name: name(cpu, who), row });
      continue;
    }
    const at = loot.findIndex((bytes, index) => !usedLoot.has(index) && same(weapon.bytes, bytes));
    if (at < 0) continue;
    usedLoot.add(at);
    weapon.owed = true;
    returns.push({ member: weapon.member, name: name(cpu, who), row: at });
  }
  if (!returns.length && !toReady.length) return undefined;
  const actor = { offset: cpu.read16(unit.data, data.actor), segment: cpu.read16(unit.data, data.actor + 2) };
  return { actor: party.findIndex((who) => who.offset === actor.offset && who.segment === actor.segment), returns, ready: toReady };
}

