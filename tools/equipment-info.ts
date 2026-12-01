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
  /** At a shop's Buy list: who buys, and what that character has readied of the same kind. */
  buyer?: string;
  readied?: EquipmentInformation;
  /** At a shop's Buy list: the buyer's readied items that take hands, by the kind table (#407). */
  handsInUse?: { name: string; hands: number }[];
}

/** At a shop's Buy list: who buys (the game's actor) and the highlighted row, counted from 0 (#407). */
export function shopBuyState(cpu: Cpu): { buyer: string; index: number } | undefined {
  const frame = nativeFrame(cpu, code.shopBuy);
  if (frame === undefined) return;
  const who = { offset: cpu.read16(segment.data, data.actor), segment: cpu.read16(segment.data, data.actor + 2) };
  const index = cpu.read16(cpu.ss, frame - 0x15);
  if (index > 64 || !who.segment) return;
  const buyer = Array.from({ length: Math.min(15, cpu.read8(who.segment, who.offset)) },
    (_, at) => String.fromCharCode(cpu.read8(who.segment, (who.offset + at + 1) & 0xffff))).join("").trim();
  return { buyer, index };
}

/** The stock item a shop's Buy list highlights, and the buyer (the game's actor), #407. */
export function selectedStockItem(cpu: Cpu): { who: Character; item: Character } | undefined {
  const frame = nativeFrame(cpu, code.shopBuy);
  if (frame === undefined) return;
  const who = { offset: cpu.read16(segment.data, data.actor), segment: cpu.read16(segment.data, data.actor + 2) };
  let offset = cpu.read16(cpu.ss, frame - 0x13), itemSegment = cpu.read16(cpu.ss, frame - 0x11);
  const index = cpu.read16(cpu.ss, frame - 0x15);
  if (index > 64 || !who.segment) return;
  for (let row = 0; row < index && (offset || itemSegment); row++) {
    const next = cpu.read16(itemSegment, offset + 0x2a);
    itemSegment = cpu.read16(itemSegment, offset + 0x2c);
    offset = next;
  }
  if (!offset && !itemSegment) return;
  return { who, item: { segment: itemSegment, offset } };
}

/**
 * The base rules of the selected weapon, shield or armor (#406): at Items, the highlighted item; at a
 * shop's Buy list, the highlighted stock, for the buyer, beside what the buyer has readied of its kind
 * (#407). Nothing hidden: an unidentified item shows only what any item of its kind has.
 */
export function selectedEquipmentInformation(cpu: Cpu, menu: string): EquipmentInformation | undefined {
  if (/^READYUSETRADE/.test(menu)) {
    const selected = selectedInventoryItem(cpu);
    return selected && equipmentInformation(cpu, selected.who, selected.item);
  }
  if (!/^ITEMS:BUY/.test(menu)) return;
  const selected = selectedStockItem(cpu);
  if (!selected) return;
  const info = equipmentInformation(cpu, selected.who, selected.item);
  if (!info) return;
  const readied = readiedLike(cpu, selected.who, info.kind);
  const hands = info.kind === "weapon" || info.kind === "shield" ? readiedInHands(cpu, selected.who) : [];
  const buyer = Array.from({ length: Math.min(15, cpu.read8(selected.who.segment, selected.who.offset)) },
    (_, index) => String.fromCharCode(cpu.read8(selected.who.segment, (selected.who.offset + index + 1) & 0xffff))).join("").trim();
  // A stock record's name is its list row, price and all.
  return { ...info, name: info.name.replace(/\s+\d+$/, ""), buyer, ...(readied ? { readied } : {}), ...(hands.length ? { handsInUse: hands } : {}) };
}

/** The character's readied items that take hands (kind table byte 1), in its list's order. */
function readiedInHands(cpu: Cpu, who: Character): { name: string; hands: number }[] {
  const held: { name: string; hands: number }[] = [];
  let link = { segment: who.segment, offset: who.offset + 0xc8 };
  for (let count = 0; count < 64; count++) {
    const offset = cpu.read16(link.segment, link.offset & 0xffff), seg = cpu.read16(link.segment, (link.offset + 2) & 0xffff);
    if (!offset && !seg) break;
    const item = { segment: seg, offset };
    if (cpu.read8(seg, (offset + 0x34) & 0xffff)) {
      const info = equipmentInformation(cpu, who, item);
      const hands = cpu.read8(segment.data, data.itemKinds + cpu.read8(seg, (offset + 0x2e) & 0xffff) * 16 + 1);
      if (hands) held.push({ name: info?.name ?? itemName(cpu, item), hands });
    }
    link = { segment: seg, offset: offset + 0x2a };
  }
  return held;
}

function itemName(cpu: Cpu, item: Character): string {
  return Array.from({ length: Math.min(40, cpu.read8(item.segment, item.offset)) }, (_, index) =>
    String.fromCharCode(cpu.read8(item.segment, (item.offset + index + 1) & 0xffff))).join("").replace(/^\s*(?:Yes|No)\s+/, "").trim();
}

/** What the character has readied of the same kind: a weapon (melee before missile), a shield, armor. */
function readiedLike(cpu: Cpu, who: Character, kind: EquipmentInformation["kind"]): EquipmentInformation | undefined {
  let link = { segment: who.segment, offset: who.offset + 0xc8 };
  for (let count = 0; count < 64; count++) {
    const offset = cpu.read16(link.segment, link.offset & 0xffff), seg = cpu.read16(link.segment, (link.offset + 2) & 0xffff);
    if (!offset && !seg) return;
    const item = { segment: seg, offset };
    if (cpu.read8(seg, (offset + 0x34) & 0xffff)) {
      const info = equipmentInformation(cpu, who, item);
      if (info?.kind === kind) return info;
    }
    link = { segment: seg, offset: offset + 0x2a };
  }
}

/** The rules of one item, from the game's own kind table and the native armor rule (START.EXE 0e22 in 1.3). */
function equipmentInformation(cpu: Cpu, who: Character, item: Character): EquipmentInformation | undefined {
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
