import type { Cpu } from "../src/cpu/machine.js";
import { data, segment as unit } from "../src/runtime/bindings.js";
import { partyMembers, type Character } from "./original-call.js";

/**
 * Temple Repair (#526): what each member needs from the services a temple's Heal list already sells,
 * by the temple's own tests and prices (slice 4 in 1.3, the same in the first release):
 *   row 0 Cure Blindness, 1000, for effect 0x21; row 1 Cure Disease, 1000, for an effect in the
 *   game's disease table; rows 2 to 4 Cure Light, Serious and Critical Wounds, 100, 350 and 600, which
 *   the temple sells without a test; row 5 (1000) for effect 0x37; row 6 Raise Dead, 5500, for status
 *   6 or 1; row 7 Remove Curse, 3500, here only for the curse effect 0x24 (a cursed item is not shown,
 *   as nothing on the sheet says so); row 8 Stone to Flesh, 2000, for status 7.
 * Wounds are healed with Cure Light Wounds, the cheapest a hit point, one at a time until the member is
 * well: its 1d8 is rolled by the game, so the count is an estimate. The services are bought one by one
 * through the temple's own Heal, so prices, rolls and money are the game's.
 * Idea: Talonius / Brazen Crows (temple Repair).
 */
export interface TempleNeed { row: number; name: string; price: number }
export interface TempleMember { name: string; needs: TempleNeed[]; wounds: number }
export interface TempleCare { actor: number; members: TempleMember[]; total: number; wounds: number }

const prices = [1000, 1000, 100, 350, 600, 1000, 5500, 3500, 2000];
/** The order a member's services are bought in: back to life first, then the rest, then wounds. */
const order = [8, 6, 0, 1, 5, 7];
export const lightWoundsRow = 2;

const byte = (cpu: Cpu, who: Character, at: number) => cpu.read8(who.segment, (who.offset + at) & 0xffff);
function text(cpu: Cpu, segment: number, offset: number, limit = 40): string {
  return Array.from({ length: Math.min(limit, cpu.read8(segment, offset)) }, (_, i) => String.fromCharCode(cpu.read8(segment, (offset + 1 + i) & 0xffff))).join("").trim();
}

export function effectTypes(cpu: Cpu, who: Character): Set<number> {
  const found = new Set<number>();
  let at = { offset: cpu.read16(who.segment, (who.offset + 0x7f) & 0xffff), segment: cpu.read16(who.segment, (who.offset + 0x81) & 0xffff) };
  for (let guard = 0; (at.offset || at.segment) && guard < 64; guard++) {
    found.add(cpu.read8(at.segment, at.offset));
    at = { offset: cpu.read16(at.segment, (at.offset + 5) & 0xffff), segment: cpu.read16(at.segment, (at.offset + 7) & 0xffff) };
  }
  return found;
}

export function serviceName(cpu: Cpu, row: number): string {
  return text(cpu, unit.data, data.templeServices + (row + 1) * 0x29);
}

export function memberNeeds(cpu: Cpu, who: Character): TempleMember {
  const effects = effectTypes(cpu, who);
  const status = byte(cpu, who, 0x10c);
  const diseases = Array.from({ length: 6 }, (_, i) => cpu.read8(unit.data, data.diseaseEffects + 1 + i));
  const needed: { [row: number]: boolean } = {
    0: effects.has(0x21), 1: diseases.some((type) => effects.has(type)), 5: effects.has(0x37),
    6: status === 6 || status === 1, 7: effects.has(0x24), 8: status === 7,
  };
  const needs = order.filter((row) => needed[row]).map((row) => ({ row, name: serviceName(cpu, row), price: prices[row]! }));
  // Okay, running, unconscious or dying members can be cured; dead or stoned ones once raised or unstoned.
  const living = [0, 3, 4, 5].includes(status) || needed[6] || needed[8];
  // Raised or unstoned, a member stands with the hit points the game gives; until then, count from what the record holds.
  const wounds = living ? Math.max(0, byte(cpu, who, 0x32) - (needed[6] || needed[8] ? 1 : byte(cpu, who, 0x11b))) : 0;
  return { name: text(cpu, who.segment, who.offset, 15), needs, wounds };
}

export function templeCare(cpu: Cpu): TempleCare {
  const party = partyMembers(cpu);
  const actor = { offset: cpu.read16(unit.data, data.actor), segment: cpu.read16(unit.data, data.actor + 2) };
  const members = party.map((who) => memberNeeds(cpu, who));
  return {
    actor: party.findIndex((who) => who.offset === actor.offset && who.segment === actor.segment),
    members,
    total: members.reduce((sum, { needs }) => sum + needs.reduce((all, { price }) => all + price, 0), 0),
    wounds: members.reduce((sum, { wounds }) => sum + wounds, 0),
  };
}
