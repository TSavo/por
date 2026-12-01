import type { Cpu } from "../src/cpu/machine.js";
import { code, data, segment } from "../src/runtime/bindings.js";
import { callOriginal, type Character } from "./original-call.js";
import { weaponSets } from "./weapon-sets.js";

/** Item record fields the native Join compares (slice 19 189d in 1.3, 18a2 in the first release). */
const quantity = 0x39, next = 0x2a, ready = 0x34;
const nativeBytes = [0x2e, 0x2f, 0x30, 0x31, 0x32, 0x33, 0x36];
/**
 * The native Join compares +3c, +3d and +3e of the other item with itself, so it would join stacks that
 * differ there. Auto Join only joins a group whose members also agree on those (#405): never charges or
 * other properties the original comparison skips by mistake.
 */
const strictBytes = [0x3c, 0x3d, 0x3e];

const byte = (m: Cpu, item: Character, at: number) => m.read8(item.segment, (item.offset + at) & 0xffff);
const same = (a: Character, b: Character) => a.segment === b.segment && a.offset === b.offset;

function inventory(m: Cpu, who: Character): Character[] {
  const found: Character[] = [];
  let link = { segment: who.segment, offset: who.offset + 0xc8 };
  for (;;) {
    const offset = m.read16(link.segment, link.offset & 0xffff), seg = m.read16(link.segment, (link.offset + 2) & 0xffff);
    if (!offset && !seg) return found;
    if (found.length >= 64) throw new Error("Invalid character inventory links");
    found.push({ segment: seg, offset });
    link = { segment: seg, offset: offset + next };
  }
}

/** Exactly the native Join's test for another stack joining `selected`. */
function nativeMatch(m: Cpu, selected: Character, other: Character): boolean {
  return !same(selected, other) && byte(m, other, quantity) > 0 &&
    nativeBytes.every((at) => byte(m, other, at) === byte(m, selected, at)) &&
    m.read16(other.segment, (other.offset + 0x37) & 0xffff) === m.read16(selected.segment, (selected.offset + 0x37) & 0xffff) &&
    byte(m, other, 0x3c) < 2;
}

/**
 * The stack Auto Join would select for the native Join, or none. Every stack the native Join would take
 * must also match on the bytes it skips, and at most one of them may be readied; the readied one is
 * selected, so the ready state survives the join.
 */
function nextJoin(m: Cpu, items: Character[]): Character | undefined {
  for (const item of items) {
    if (byte(m, item, quantity) === 0) continue;
    const group = [item, ...items.filter((other) => nativeMatch(m, item, other))];
    const total = group.reduce((sum, member) => sum + byte(m, member, quantity), 0);
    if (group.length <= Math.ceil(total / 255)) continue;
    if (group.some((member) => strictBytes.some((at) => byte(m, member, at) !== byte(m, item, at)))) continue;
    const readied = group.filter((member) => byte(m, member, ready));
    if (readied.length > 1) continue;
    const selected = readied[0] ?? item;
    // The native Join takes every match of the selected stack, so the group must be the same from there.
    if (items.filter((other) => nativeMatch(m, selected, other)).length !== group.length - 1) continue;
    return selected;
  }
}

/**
 * Join a character's identical stacks with the game's own Join (#405), as the player could at Items.
 * Totals, weight and properties are unchanged; overflow past 255 stays in a separate stack, as native.
 * Returns how many native Joins ran.
 */
export function autoJoin(m: Cpu, who: Character): number {
  const actor = [m.read16(segment.data, data.actor), m.read16(segment.data, data.actor + 2)];
  m.write16(segment.data, data.actor, who.offset);
  m.write16(segment.data, data.actor + 2, who.segment);
  let joins = 0;
  try {
    for (let pass = 0; pass < 32; pass++) {
      const items = inventory(m, who);
      const selected = nextJoin(m, items);
      if (!selected) break;
      const before = items.length;
      callOriginal(m, code.joinItems, [selected.segment, selected.offset]);
      joins++;
      // A full group (all at 255 after joining) leaves the list as it was: stop rather than loop.
      if (inventory(m, who).length === before) break;
    }
    if (joins) {
      callOriginal(m, code.rebuildEquipment, [who.segment, who.offset]);
      weaponSets(m).compact(m, who);
    }
  } finally {
    m.write16(segment.data, data.actor, actor[0]!);
    m.write16(segment.data, data.actor + 2, actor[1]!);
  }
  return joins;
}
