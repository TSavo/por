import type { Cpu } from "../src/cpu/machine.js";
import { data, segment } from "../src/runtime/bindings.js";
import type { Character } from "./original-call.js";

/**
 * Sort (#406): a character's items in a documented order, by what anyone can see of them: readied
 * first, then by the kind's equipment category in the game's own kind table (weapons, ammunition,
 * shields, armor, then everything else by category). Items of one group keep the order they had, so
 * sorting twice changes nothing. Bonuses, curses and identification never decide a place.
 *
 * Only the list's links move (the head at +0xc8, each item's next at +0x2a): every item stays where it
 * is in memory, with all its bytes, so the readied pointers, quantities and charges are untouched.
 */
const next = 0x2a, ready = 0x34, kind = 0x2e;
const rankOf: { [category: number]: number } = { 0: 0, 10: 1, 1: 2, 2: 3 };

export function inventoryItems(m: Cpu, who: Character): Character[] {
  const found: Character[] = [];
  let link = { segment: who.segment, offset: (who.offset + 0xc8) & 0xffff };
  for (;;) {
    const offset = m.read16(link.segment, link.offset), seg = m.read16(link.segment, (link.offset + 2) & 0xffff);
    if (!offset && !seg) return found;
    if (found.length >= 64) throw new Error("Invalid character inventory links");
    found.push({ segment: seg, offset });
    link = { segment: seg, offset: (offset + next) & 0xffff };
  }
}

/** The group an item sorts into: readied, then the category's rank, then other categories by number. */
export function sortGroup(m: Cpu, item: Character): number {
  if (m.read8(item.segment, (item.offset + ready) & 0xffff)) return 0;
  const category = m.read8(segment.data, data.itemKinds + m.read8(item.segment, (item.offset + kind) & 0xffff) * 16);
  return 1 + (rankOf[category] ?? 4 + category);
}

export function sortedItems(m: Cpu, who: Character): Character[] {
  const items = inventoryItems(m, who);
  return items.map((item, index) => ({ item, index, group: sortGroup(m, item) }))
    .sort((a, b) => a.group - b.group || a.index - b.index).map(({ item }) => item);
}

/** Whether Sort would change the order: the command is offered only then. */
export function canSortItems(m: Cpu, who: Character): boolean {
  const items = inventoryItems(m, who), sorted = sortedItems(m, who);
  return sorted.some((item, index) => item.offset !== items[index]!.offset || item.segment !== items[index]!.segment);
}

/** Relink the list in sorted order. Returns how many items it holds, or 0 when nothing moved. */
export function sortItems(m: Cpu, who: Character): number {
  if (!canSortItems(m, who)) return 0;
  const sorted = sortedItems(m, who);
  let link = { segment: who.segment, offset: (who.offset + 0xc8) & 0xffff };
  for (const item of sorted) {
    m.write16(link.segment, link.offset, item.offset);
    m.write16(link.segment, (link.offset + 2) & 0xffff, item.segment);
    link = { segment: item.segment, offset: (item.offset + next) & 0xffff };
  }
  m.write16(link.segment, link.offset, 0);
  m.write16(link.segment, (link.offset + 2) & 0xffff, 0);
  return sorted.length;
}
