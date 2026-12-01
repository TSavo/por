import type { Cpu } from "../src/cpu/machine.js";
import { code, data, segment } from "../src/runtime/bindings.js";
import { nativeFrame } from "./native-stack.js";
import type { Character } from "./original-call.js";

/** The item the native Items list has selected, and whose list it is (#386, #406). */
export function selectedInventoryItem(cpu: Cpu): { who: Character; item: Character } | undefined {
  const frame = nativeFrame(cpu, code.inventorySelector);
  if (frame === undefined) return;
  const who = { offset: cpu.read16(cpu.ss, frame - 0x3f), segment: cpu.read16(cpu.ss, frame - 0x3d) };
  let offset = cpu.read16(who.segment, who.offset + 0xc8), itemSegment = cpu.read16(who.segment, who.offset + 0xca);
  const selectedIndex = cpu.read16(cpu.ss, frame - 0x37);
  if (selectedIndex > 64) return;
  for (let index = 0; index < selectedIndex && (offset || itemSegment); index++) {
    const next = cpu.read16(itemSegment, offset + 0x2a);
    itemSegment = cpu.read16(itemSegment, offset + 0x2c);
    offset = next;
  }
  if (!offset && !itemSegment) return;
  return { who, item: { segment: itemSegment, offset } };
}

export type Dice = [count: number, size: number, bonus: number];
export interface EquipmentInformation {
  name: string;
  kind: "weapon" | "shield" | "armor" | "ammunition";
  /** Hands the item takes (kind table byte 1). */
  hands: number;
  /** Damage from the kind table: against man-sized and smaller (bytes 9-11), and larger (bytes 2-4). */
  damage?: { small: Dice; large: Dice };
  /** Missile range in squares (byte 12) and shots a round (byte 5, in half attacks). */
  range?: number;
  rate?: number;
  /** Armor class the armor sets on its own (10 less byte 6's protection over 50), or a shield's step. */
  armorClass?: number;
  shield?: number;
  /** Encumbrance of a single item (+0x37); stacks leave it out. */
  weight?: number;
  /** Whether this character's classes may use the weapon (byte 13 against the character's mask). */
  usable?: boolean;
  /** A bonus the game has revealed: only once identification has cleared every hidden bit (+0x35). */
  identifiedBonus?: number;
}

/**
 * The base rules of the selected weapon, shield or armor (#406), from the game's own kind table and the
 * native armor rule (START.EXE 0e22 in 1.3). Nothing hidden: an unidentified item shows only what any
 * item of its kind has.
 */
export function selectedEquipmentInformation(cpu: Cpu, menu: string): EquipmentInformation | undefined {
  if (!/^READYUSETRADE/.test(menu)) return;
  const selected = selectedInventoryItem(cpu);
  if (!selected) return;
  const { who, item } = selected;
  const field = (at: number) => cpu.read8(item.segment, (item.offset + at) & 0xffff);
  const kindId = field(0x2e), row = data.itemKinds + kindId * 16;
  const table = (at: number) => cpu.read8(segment.data, row + at);
  const signed = (value: number) => (value << 24) >> 24;
  const category = table(0);
  const dice = (at: number): Dice => [table(at), table(at + 1), signed(table(at + 2))];
  const name = Array.from({ length: Math.min(40, field(0)) }, (_, index) => String.fromCharCode(field(index + 1)))
    .join("").replace(/^\s*(?:Yes|No)\s+/, "").trim();
  const protection = table(6) > 0x7f ? table(6) & 0x7f : 0;
  const quantity = field(0x39);
  const weight = quantity ? undefined : cpu.read16(item.segment, (item.offset + 0x37) & 0xffff);
  const bonus = field(0x35) === 0 && signed(field(0x32)) !== 0 ? signed(field(0x32)) : undefined;
  const common = { name, hands: table(1), ...(weight !== undefined ? { weight } : {}), ...(bonus !== undefined ? { identifiedBonus: bonus } : {}) };
  if (category === 0 || (category === 10 && table(2))) {
    const mask = cpu.read8(who.segment, (who.offset + 0xb0) & 0xffff) | (cpu.read8(who.segment, (who.offset + 0x9a) & 0xffff) ? 0x40 : 0);
    return {
      ...common, kind: category === 0 ? "weapon" : "ammunition",
      damage: { small: dice(9), large: dice(2) },
      ...(table(12) ? { range: table(12), rate: table(5) / 2 } : {}),
      ...(category === 0 ? { usable: (table(13) & mask) !== 0 } : {}),
    };
  }
  if (category === 1 && protection) return { ...common, kind: "shield", shield: protection };
  if (category === 2 && protection >= 50) return { ...common, kind: "armor", armorClass: 10 - (protection - 50) };
}
