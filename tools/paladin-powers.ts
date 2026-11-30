import type { Cpu } from "../src/cpu/machine.js";
import { code, data, segment as unit } from "../src/runtime/bindings.js";
import { affectTypes, paladin } from "./class-rules.js";
import { callOriginal, partyMembers, type Character } from "./original-call.js";

/**
 * A paladin's Heal (lay on hands) and Cure (cure disease) from the View menu, as Curse of the Azure Bonds
 * has them (Simeon Pilgrim's coab, engine/ovr020.cs: CanCastHeal, PaladinHeal, CanCastCureDiseases,
 * PaladinCureDisease; ovr013.cs PaladinCastCureRefresh), Enhanced only (#380):
 *
 * - Heal: 2 hit points a paladin level on one member, once a day, out of combat, by a paladin who is
 *   well. The day is CotAB's own timer: an effect (paladinDailyHealCast, 0x8c) of 1,440 minutes the
 *   game counts down and takes off by itself.
 * - Cure: takes the diseases (0x22, 0x2c) off one member, (level - 1) / 5 + 1 times a week. The week is
 *   an effect (paladinDailyCureRefresh, 0x8d) of 10,080 minutes whose data byte counts the cures made.
 *
 * Both timers are effects on the paladin's list, so they are kept with the character in a save and go
 * on counting in Classic, without a new field. They are added without their table call (flag 0), so the
 * game never looks up a handler for them.
 */

const record = { name: 0, levels: 0x96, status: 0x10c, hitPoints: 0x11b };
const healTimer = 0x8c;
const cureTimer = 0x8d;
const diseases = [0x22, 0x2c];
const day = 1440;
const week = 10080;

const byte = (cpu: Cpu, member: Character, field: number) => cpu.read8(member.segment, (member.offset + field) & 0xffff);
const level = (cpu: Cpu, member: Character) => byte(cpu, member, record.levels + paladin.id);
const okay = (cpu: Cpu, member: Character) => byte(cpu, member, record.status) === 0 && byte(cpu, member, record.hitPoints) > 0;

export function memberName(cpu: Cpu, member: Character): string {
  const length = byte(cpu, member, record.name);
  return Array.from({ length }, (_, index) => String.fromCharCode(byte(cpu, member, 1 + index))).join("").trim();
}

/** The affect node of `type` on a character's list, or undefined. */
function findAffect(cpu: Cpu, member: Character, type: number): Character | undefined {
  let segment = member.segment, at = (member.offset + 0x7f) & 0xffff;
  for (let count = 0; count < 64; count++) {
    const offset = cpu.read16(segment, at), next = cpu.read16(segment, (at + 2) & 0xffff);
    if (!offset && !next) return undefined;
    segment = next;
    if (cpu.read8(segment, offset) === type) return { segment, offset };
    at = (offset + 5) & 0xffff;
  }
  return undefined;
}

/** The current character, the one View shows. */
function current(cpu: Cpu): Character {
  return { offset: cpu.read16(unit.data, data.actor), segment: cpu.read16(unit.data, data.actor + 2) };
}

export interface PaladinPowers { heal: boolean; cure: boolean; curesLeft: number; party: string[] }

/** What the current character may do now, when it is a paladin who is well and the party is not fighting. */
export function paladinPowers(cpu: Cpu): PaladinPowers | undefined {
  if (cpu.read8(unit.data, data.gameState) === 5) return undefined;
  const actor = current(cpu);
  if (!actor.segment || !level(cpu, actor) || !okay(cpu, actor)) return undefined;
  const timer = findAffect(cpu, actor, cureTimer);
  const curesLeft = Math.max(0, Math.floor((level(cpu, actor) - 1) / 5) + 1 - (timer ? cpu.read8(timer.segment, timer.offset + 3) : 0));
  return {
    heal: !findAffect(cpu, actor, healTimer),
    cure: curesLeft > 0,
    curesLeft,
    party: partyMembers(cpu).map(member => memberName(cpu, member)),
  };
}

/** Heal, on party member `target` (0 is the first). Returns what the game would say. */
export function layOnHands(cpu: Cpu, target: number): string | undefined {
  const powers = paladinPowers(cpu);
  const member = partyMembers(cpu)[target];
  if (!powers?.heal || !member) return undefined;
  const actor = current(cpu);
  const before = byte(cpu, member, record.hitPoints);
  const healed = callOriginal(cpu, code.healCharacter, [member.segment, member.offset, 2 * level(cpu, actor), 0]) & 0xff;
  callOriginal(cpu, code.addAffect, [actor.segment, actor.offset, healTimer, day, 0, 0]);
  const name = memberName(cpu, member);
  return healed && byte(cpu, member, record.hitPoints) > before ? `${name} feels better.` : `${name} is unaffected.`;
}

/** Cure, on party member `target`. Returns what the game would say. */
export function cureDisease(cpu: Cpu, target: number): string | undefined {
  const powers = paladinPowers(cpu);
  const member = partyMembers(cpu)[target];
  if (!powers?.cure || !member) return undefined;
  const actor = current(cpu);
  const name = memberName(cpu, member);
  const sick = affectTypes(cpu, member).filter(type => diseases.includes(type));
  if (!sick.length) return `${name} is not diseased.`;
  for (const type of new Set(sick)) callOriginal(cpu, code.removeAffect, [member.segment, member.offset, type, 0, 0]);
  const timer = findAffect(cpu, actor, cureTimer);
  if (timer) cpu.write8(timer.segment, timer.offset + 3, cpu.read8(timer.segment, timer.offset + 3) + 1);
  else callOriginal(cpu, code.addAffect, [actor.segment, actor.offset, cureTimer, week, 1, 0]);
  return `${name} is cured of disease.`;
}
