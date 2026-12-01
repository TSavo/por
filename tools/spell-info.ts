import { spellDescriptions } from "./spell-descriptions.js";
import { nativeFrame } from "./native-stack.js";
import type { Cpu } from "../src/cpu/machine.js";
import { code, data, segment } from "../src/runtime/bindings.js";
import type { Character } from "./original-call.js";

export interface SpellInfo {
  id: number;
  name: string;
  description: string;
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
  const itemNames = ["Potion of Speed", "Keoghtom’s Ointment", "Giant Strength", "Javelin of Lightning", "Wand of Paralyzation", "Potion of Healing", "Dust of Disappearance", "Fireball", "Wand of Magic Missiles", "No spell effect", "Manual of Bodily Health"];
  const name = id <= 56 ? Array.from({ length: Math.min(40, cpu.read8(segment.data, nameAt)) },
    (_, index) => String.fromCharCode(cpu.read8(segment.data, nameAt + index + 1))).join("") : itemNames[id-57]!;
  return { id, name, description: spellDescriptions[id-1]!, castingClass: field(0), level: field(1), rangeFixed: field(2), rangePerLevel: field(3),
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
  combat: boolean;
  fromItem?: boolean;
  rangeCasterLevel?: number;
  itemName?: string;
  itemSpells?: SpellInfo[];
}

/** A native white-highlighted spell row is authoritative about the current choice. */
export function selectedSpellInformation(cpu: Cpu, glyphs: readonly (readonly number[])[], menu: string): SpellInformationView | undefined {
  if (/^READYUSETRADE/.test(menu)) return selectedItemSpellInformation(cpu);
  if (!/^(?:(?:CHOOSESPELL:)?(?:MEMORIZE|CAST|SCRIBE)|SPELLS:)/.test(menu)) return;
  const member = { offset: cpu.read16(segment.data, data.actor), segment: cpu.read16(segment.data, data.actor + 2) };
  const selector = nativeFrame(cpu,code.spellSelector);
  if (selector === undefined) return;
  const indexOffset = cpu.read16(cpu.ss,selector+6), indexSegment = cpu.read16(cpu.ss,selector+8);
  const selectedIndex = cpu.read16(indexSegment,indexOffset);
  if (selectedIndex > 64) return;
  let offset = cpu.read16(segment.data,data.activeSpellList), recordSegment = cpu.read16(segment.data,data.activeSpellList+2);
  let spellIndex = 0;
  for (let row=0; row<selectedIndex; row++) {
    if (!offset && !recordSegment) return;
    if (cpu.read8(recordSegment,offset+0x29) === 0) spellIndex++;
    const next=cpu.read16(recordSegment,offset+0x2a);
    recordSegment=cpu.read16(recordSegment,offset+0x2c);
    offset=next;
  }
  const selected = spellInfo(cpu,cpu.read8(segment.data,data.activeSpellIds+spellIndex));
  if (!selected) return;
  const spellMenu = nativeFrame(cpu,code.spellMenu);
  const menuType = spellMenu === undefined ? 0 : cpu.read8(cpu.ss,spellMenu+0x10);
  const fromItem = menuType === 2 || menuType === 3;
  const casterLevel = spellCasterLevel(cpu,member,selected,fromItem);
  const rangeCasterLevel = fromItem ? 6 : casterLevel;
  return { spell:selected, casterLevel, range:spellRange(selected,rangeCasterLevel), rangeCasterLevel, fromItem,
    combat:cpu.read8(segment.data,data.gameState) === 5 };
}

/** Only describe properties whose identification mask has been cleared by the game. */
export function selectedItemSpellInformation(cpu: Cpu): SpellInformationView | undefined {
  const frame = nativeFrame(cpu, code.inventorySelector);
  if (frame === undefined) return;
  const actorOffset = cpu.read16(cpu.ss,frame-0x3f), actorSegment = cpu.read16(cpu.ss,frame-0x3d);
  let offset = cpu.read16(actorSegment,actorOffset+0xc8), itemSegment = cpu.read16(actorSegment,actorOffset+0xca);
  const selectedIndex = cpu.read16(cpu.ss,frame-0x37);
  if (selectedIndex > 64) return;
  for (let index=0; index<selectedIndex && (offset || itemSegment); index++) {
    const next = cpu.read16(itemSegment,offset+0x2a);
    itemSegment = cpu.read16(itemSegment,offset+0x2c);
    offset = next;
  }
  if (!offset && !itemSegment || cpu.read8(itemSegment,offset+0x35) !== 0) return;
  const kind = cpu.read8(itemSegment,offset+0x2e);
  const slot = cpu.read8(segment.data,data.itemSlotKinds+kind*16);
  const scroll = slot > 10 && slot < 14;
  let ids: number[];
  if (scroll) ids = [0,1,2].map(index=>cpu.read8(itemSegment,offset+0x3c+index)&127);
  else {
    const effect = cpu.read8(itemSegment,offset+0x3d);
    if (!effect || cpu.read8(itemSegment,offset+0x3e) >= 128) return;
    ids=[effect>56?effect-23:effect];
  }
  const spells = ids.map(id=>spellInfo(cpu,id)).filter((spell):spell is SpellInfo => spell !== undefined);
  if (!spells.length) return;
  const itemName = Array.from({length:Math.min(40,cpu.read8(itemSegment,offset))},
    (_,index)=>String.fromCharCode(cpu.read8(itemSegment,offset+index+1))).join("").replace(/^\s*(?:Yes|No)\s+/, "").trim();
  const spell = spells[0]!;
  return { spell, casterLevel:spell.castingClass===2?12:6, range:spellRange(spell,6), itemName, itemSpells:spells, fromItem:true, rangeCasterLevel:6, combat: cpu.read8(segment.data,data.gameState) === 5 };
}
