import type { Cpu } from "../src/cpu/machine.js";
import { data, segment } from "../src/runtime/bindings.js";
import type { Character } from "./original-call.js";

export interface SpellInfo {
  id: number;
  name: string;
  castingClass: number;
  level: number;
  rangeFixed: number;
  rangePerLevel: number;
  durationFixed: number;
  durationPerLevel: number;
  area: number;
  target: number;
  savingThrow: boolean;
  saveColumn: number;
  effect: number;
  when: number;
  castingTime: number;
}

/** Read the active game's own spell tables. No reconstruction of the rules from a later game. */
export function spellInfo(cpu: Cpu, id: number): SpellInfo | undefined {
  if (!Number.isInteger(id) || id < 1 || id > 67) return;
  const at = data.spellTable + id * 16;
  const field = (index: number) => cpu.read8(segment.data, at + index);
  const nameAt = data.spellNames + id * 41;
  const name = id <= 56 ? Array.from({ length: Math.min(40, cpu.read8(segment.data, nameAt)) },
    (_, index) => String.fromCharCode(cpu.read8(segment.data, nameAt + index + 1))).join("") : `Item spell ${id}`;
  return { id, name, castingClass: field(0), level: field(1), rangeFixed: field(2), rangePerLevel: field(3),
    durationFixed: field(4), durationPerLevel: field(5), area: field(6), target: field(7),
    savingThrow: field(8) !== 0, saveColumn: field(9), effect: field(10), when: field(11), castingTime: field(12) };
}

export function spellCatalog(cpu: Cpu): SpellInfo[] {
  return Array.from({ length: 56 }, (_, index) => spellInfo(cpu, index + 1)!);
}

/** Native spellsKnown and slots are the same record fields in both DOS builds. */
export function knownSpells(cpu: Cpu, member: Character): SpellInfo[] {
  return spellCatalog(cpu).filter(spell => cpu.read8(member.segment, (member.offset + 0x32 + spell.id) & 0xffff) !== 0);
}

export function spellSlots(cpu: Cpu, member: Character, spell: Pick<SpellInfo, "castingClass" | "level">): number {
  if (spell.castingClass > 1 || spell.level < 1 || spell.level > 3) return 0;
  return cpu.read8(member.segment, (member.offset + 0xb2 + spell.castingClass * 3 + spell.level - 1) & 0xffff);
}

export function spellCasterLevel(cpu: Cpu, member: Character, spell: SpellInfo, fromItem = false): number {
  if (fromItem) return spell.castingClass === 2 ? 12 : 6;
  if (spell.castingClass === 2) return 12;
  return cpu.read8(member.segment, (member.offset + (spell.castingClass === 0 ? 0x96 : 0x9b)) & 0xffff);
}

export function spellRange(spell: SpellInfo, casterLevel: number): number {
  const range = (spell.rangeFixed + spell.rangePerLevel * casterLevel) & 255;
  return range === 255 || range === 0 && spell.area !== 0 ? 1 : range;
}

export interface SpellInformationView {
  spell: SpellInfo;
  casterLevel: number;
  range: number;
}

/** A native white-highlighted spell row is authoritative about the current choice. */
export function selectedSpellInformation(cpu: Cpu, glyphs: readonly (readonly number[])[], menu: string): SpellInformationView | undefined {
  if (!/^(?:(?:CHOOSESPELL:)?(?:MEMORIZE|CAST|SCRIBE)|SPELLS:)/.test(menu)) return;
  const member = { offset: cpu.read16(segment.data, data.actor), segment: cpu.read16(segment.data, data.actor + 2) };
  const rows = new Map<number, Map<number, number>>();
  const highlighted = new Set<number>();
  for (const [cell, char, color] of glyphs) {
    if (cell! >= 920 || cell! < 80) continue;
    const row = Math.floor(cell! / 40);
    const columns = rows.get(row) ?? new Map<number, number>();
    columns.set(cell! % 40, char!);
    rows.set(row, columns);
    if (color === 15 && char! > 32) highlighted.add(row);
  }
  const matches = [...highlighted].flatMap(row => {
    const columns = rows.get(row)!;
    const text = Array.from({ length: 40 }, (_, x) => String.fromCharCode(columns.get(x) ?? 32)).join("")
      .trim().replace(/^\*\s*/, "").replace(/\s*\([xX]\d+\)$/, "").toUpperCase();
    return spellCatalog(cpu).filter(spell => spell.name.toUpperCase() === text);
  });
  const available = knownSpells(cpu, member);
  const selected = matches.find(spell => available.some(known => known.id === spell.id)) ?? matches[0];
  if (!selected) return;
  const casterLevel = spellCasterLevel(cpu, member, selected);
  return { spell: selected, casterLevel, range: spellRange(selected, casterLevel) };
}
