import type { Cpu } from "../src/cpu/machine.js";
import { code, codeSegment, data, segment as unit, type Where } from "../src/runtime/bindings.js";
import { loadedSlices } from "../src/runtime/overlay.js";
import { callOriginal, partyMembers } from "./original-call.js";

/**
 * Classes POR's data names but does not offer: the paladin (#380) now, the ranger (#381) next. Their
 * rules come from Curse of the Azure Bonds (Simeon Pilgrim's coab: Classes/Gbl.cs, engine/ovr018.cs,
 * ovr026.cs), put into POR's own tables and rules:
 *
 * - The tables (minimums, experience, saves) are the character's rules, so they are in place in both
 *   presentations: a paladin made in Enhanced stays one after F10. Only the offer at creation, the race's
 *   class list, follows the presentation (`offerEnhancedClasses`).
 * - Where the rules give fighters something by reading the fighter level (+0x98), a class that fights
 *   as a fighter counts with its own level (`fighterLevelChecks`).
 * - 3/2 attacks: the recompute (slice 23 0000) gives them to fighters above level 6; a fighting class
 *   gets them from its own level 7.
 */

/** A class this module adds, with the CotAB rules POR's tables lack. */
export interface AddedClass {
  id: number;
  name: string;
  /** The races offered it: race number (7 is human). */
  races: number[];
  /** STR, INT, WIS, DEX, CON, CHA. */
  minimums: number[];
  /** Experience to reach levels 2 and up; the level after the last is closed. */
  experience: number[];
  /** Saving throws as the fighter's, less this. */
  savesBetterThanFighter: number;
  /** The level from which it attacks 3 times in 2 rounds. */
  extraAttacksFrom: number;
  /** Effects (type numbers) the class always has, with no end: CotAB gives a paladin these at creation. */
  permanentAffects: number[];
  /** Effects (type numbers) that never take hold on the class: a paladin's diseases. */
  immuneTo: number[];
}

const fighter = 2;
/** Record offsets, the same in both builds. */
const record = { levels: 0x96, attacks: 0xa1 };

export const paladin: AddedClass = {
  id: 3, name: "Paladin", races: [7],
  // PHB and CotAB (class_stats_min): STR 12, INT 9, WIS 13, CON 9, CHA 17. POR's row had STR 13, WIS 12.
  minimums: [12, 9, 13, 0, 9, 17],
  // CotAB exp_table; POR closes fighters after level 8, and paladins with them (#380).
  experience: [2751, 5501, 12001, 24001, 45001, 95001, 175001],
  savesBetterThanFighter: 2,
  extraAttacksFrom: 7,
  // Protection from Evil: the effect the cleric's and magic-user's spells name (spell table byte 10).
  permanentAffects: [8],
  // PHB: "immune to all forms of disease"; CotAB's types cause_disease_1 and _2 (Classes/Affect.cs).
  immuneTo: [0x22, 0x2c],
};

export const addedClasses: AddedClass[] = [paladin];

const raceRow = (race: number) => data.raceClasses + race * 12;
let originalRaceRows: Map<number, number[]> | undefined;

/** Put the added classes' rules into the game's tables, and count them as fighters where the rules ask. */
export function installClassRules(cpu: Cpu, classes = addedClasses): void {
  const ds = unit.data;
  for (const added of classes) {
    added.minimums.forEach((value, index) => cpu.write8(ds, data.classMinimums + added.id * 6 + index, value));
    const xp = (level: number) => data.classExperience + added.id * 56 + level * 4;
    for (let level = 0; level < 14; level++) {
      const value = level < 2 ? 0 : level - 2 < added.experience.length ? added.experience[level - 2]! : level - 2 === added.experience.length ? -1 : 0;
      cpu.write16(ds, xp(level), value & 0xffff);
      cpu.write16(ds, xp(level) + 2, (value >>> 16) & 0xffff);
    }
    for (let index = 0; index < 45; index++) {
      const save = cpu.read8(ds, data.classSaves + fighter * 45 + index);
      cpu.write8(ds, data.classSaves + added.id * 45 + index, Math.max(1, save - added.savesBetterThanFighter));
    }
  }
  countAsFighter(cpu, classes);
  extraAttacks(classes);
  installInnateEffects(cpu, classes);
}

/**
 * At each read of the fighter level listed in `fighterLevelChecks`, answer with the highest level the
 * character has in the fighter or a class that fights as one.
 */
function countAsFighter(cpu: Cpu, classes: AddedClass[]): void {
  const sites = code.fighterLevelChecks as Where[];
  const byAt = new Map<number, Where[]>();
  for (const site of sites) byAt.set(site.at, [...byAt.get(site.at) ?? [], site]);
  const previous = cpu.onMemoryRead;
  cpu.onMemoryRead = (address) => {
    const here = byAt.get(cpu.ip);
    if (here && here.some(site => cpu.cs === codeSegment(site))) {
      const base = address - (record.levels + fighter);
      let level = cpu.mem[address] ?? 0;
      for (const added of classes) level = Math.max(level, cpu.mem[base + record.levels + added.id] ?? 0);
      return level;
    }
    return previous?.(address);
  };
}

/** After the recompute, a fighting class gets 3/2 attacks from its own level. */
function extraAttacks(classes: AddedClass[]): void {
  const where = code.recomputeCharacter as { slice: number; at: number };
  const slice = loadedSlices.find(({ index }) => index === where.slice);
  const recompute = slice?.procs.get(where.at);
  if (!slice || !recompute || (recompute as { classRules?: boolean }).classRules) return;
  const wrapped = (m: Cpu) => {
    const offset = m.read16(m.ss, m.sp + 4), segment = m.read16(m.ss, m.sp + 6);
    recompute(m);
    for (const added of classes) {
      const level = m.read8(segment, (offset + record.levels + added.id) & 0xffff);
      if (level >= added.extraAttacksFrom && m.read8(segment, (offset + record.attacks) & 0xffff) < 3) {
        m.write8(segment, (offset + record.attacks) & 0xffff, 3);
      }
    }
  };
  (wrapped as { classRules?: boolean }).classRules = true;
  slice.procs.set(where.at, wrapped);
}

/**
 * Offer the added classes at Pick Class (Enhanced), or put the race lists back as the game has them
 * (Classic).
 */
export function offerEnhancedClasses(cpu: Cpu, offer: boolean, classes = addedClasses): void {
  const ds = unit.data;
  originalRaceRows ??= new Map();
  for (const race of new Set(classes.flatMap(added => added.races))) {
    const at = raceRow(race);
    if (!originalRaceRows.has(race)) originalRaceRows.set(race, Array.from({ length: 12 }, (_, index) => cpu.read8(ds, at + index)));
    const original = originalRaceRows.get(race)!;
    const ids = original.slice(1, 1 + original[0]!);
    if (offer) for (const added of classes) if (added.races.includes(race) && !ids.includes(added.id)) ids.push(added.id);
    ids.sort((a, b) => a - b);
    if (ids.length > 11) throw new Error(`Race ${race} would have more classes than its row holds`);
    const row = [ids.length, ...ids, ...Array(11 - ids.length).fill(0)];
    row.forEach((value, index) => cpu.write8(ds, at + index, value));
  }
}

/** Record: the effect list (far pointer); an effect node's type and next. */
const affects = { list: 0x7f, type: 0, next: 5 };

// The translated near-call and overlay entry tables are shared by CPUs. Only a CPU booted with
// class rules participates, including when the same process later boots a Classic comparison.
const installedEffects = new WeakMap<Cpu, AddedClass[]>();
const wrappedEffects = new WeakSet<(m: Cpu) => void>();

function installInnateEffects(cpu: Cpu, classes: AddedClass[]): void {
  installedEffects.set(cpu, classes);
  type Hook = (m: Cpu, installed: AddedClass[], run: (m: Cpu) => void) => void;
  function wrap(where: { slice: number; at: number }, hook: Hook) {
    const procedures = loadedSlices.find(({ index }) => index === where.slice)?.procs;
    const run = procedures?.get(where.at);
    if (!procedures || !run || wrappedEffects.has(run)) return;
    const wrapped = (m: Cpu) => {
      const installed = installedEffects.get(m);
      if (installed) hook(m, installed, run);
      else run(m);
    };
    wrappedEffects.add(wrapped);
    procedures.set(where.at, wrapped);
  }
  const member = (m: Cpu, depth: number) =>
    ({ offset: m.read16(m.ss, m.sp + depth), segment: m.read16(m.ss, m.sp + depth + 2) });
  const hasRule = (m: Cpu, depth: number, type: number, list: "immuneTo" | "permanentAffects", installed: AddedClass[]) => {
    const target = member(m, depth);
    return installed.some(kind => kind[list].includes(type) && m.read8(target.segment, target.offset + record.levels + kind.id));
  };
  // Phase 9 is the spell/ability resistance check. Returning zero in the game's incoming effect byte
  // produces its own "unaffected" outcome, before it adds the effect or reports a successful spell.
  wrap(code.checkAffects, (m, installed, run) => {
    const resisted = m.read8(m.ss, m.sp + 8) === 9 &&
      hasRule(m, 4, m.read8(unit.data, data.incomingAffect), "immuneTo", installed);
    run(m);
    if (resisted) m.write8(unit.data, data.incomingAffect, 0);
  });
  wrap(code.addAffect, (m, installed, run) => {
    const type = m.read8(m.ss, m.sp + 10);
    if (hasRule(m, 12, type, "immuneTo", installed)) m.retf(12);
    else run(m);
  });
  // Expiring disease is an active handler in POR. It renews itself and can drain Strength and HP
  // before another keypress, including while decoding an older character's already diseased save.
  wrap(code.dispatchAffect, (m, installed, run) => {
    const type = m.read8(m.ss, m.sp + 14);
    if (hasRule(m, 10, type, "immuneTo", installed)) m.retf(12);
    else run(m);
  });
  // Native dispels can remove a spell on an earlier initiative in the same round. Restore the
  // innate effect when combat consults it, even if the next player prompt is still turns away.
  wrap(code.activeAffect, (m, installed, run) => {
    const type = m.read8(m.ss, m.sp + 4);
    if (hasRule(m, 6, type, "permanentAffects", installed)) ensurePermanentEffect(m, member(m, 6), type);
    run(m);
  });
}

/** The effect types on a character's list. */
function affectNodes(cpu: Cpu, member: { segment: number; offset: number }) {
  const nodes: { type: number; segment: number; offset: number }[] = [];
  let segment = member.segment, at = (member.offset + affects.list) & 0xffff;
  for (let count = 0; count < 64; count++) {
    const offset = cpu.read16(segment, at), next = cpu.read16(segment, (at + 2) & 0xffff);
    if (!offset && !next) break;
    segment = next;
    nodes.push({ type: cpu.read8(segment, offset + affects.type), segment, offset });
    at = (offset + affects.next) & 0xffff;
  }
  return nodes;
}

export function affectTypes(cpu: Cpu, member: { segment: number; offset: number }): number[] {
  return affectNodes(cpu, member).map(node => node.type);
}

/** Use the game's own cure context and cleanup for both a paladin's Cure and immunity on import. */
export function cureNativeDisease(cpu: Cpu, member: { segment: number; offset: number }): boolean {
  const ds = unit.data;
  const previousOffset = cpu.read16(ds, data.spellTarget);
  const previousSegment = cpu.read16(ds, data.spellTarget + 2);
  const previousCure = cpu.read8(ds, data.curingDisease);
  let cured: boolean;
  try {
    cpu.write16(ds, data.spellTarget, member.offset);
    cpu.write16(ds, data.spellTarget + 2, member.segment);
    cured = !!(callOriginal(cpu, code.cureDisease, []) & 0xff);
    // Imported characters can carry the recurring disease alone. The spell normally clears it
    // with its accompanying weaken effect. Suppress recurrence during removal just as the spell does.
    cpu.write8(ds, data.curingDisease, 1);
    while (affectTypes(cpu, member).includes(0x2c)) {
      callOriginal(cpu, code.removeAffect, [member.segment, member.offset, 0x2c, 0, 0]);
      cured = true;
    }
  } finally {
    cpu.write16(ds, data.spellTarget, previousOffset);
    cpu.write16(ds, data.spellTarget + 2, previousSegment);
    cpu.write8(ds, data.curingDisease, previousCure);
  }
  return cured;
}

function ensurePermanentEffect(cpu: Cpu, member: { segment: number; offset: number }, type: number): number {
  const found = affectNodes(cpu, member).find(node => node.type === type);
  if (!found) {
    callOriginal(cpu, code.addAffect, [member.segment, member.offset, type, 0, 0, 0]);
    return 1;
  }
  if (!cpu.read16(found.segment, found.offset + 1)) return 0;
  cpu.write16(found.segment, found.offset + 1, 0);
  return 1;
}

/**
 * Give each member of an added class the effects the class always has, with no end (time 0, as CotAB
 * gives its paladins Protection from Evil), and take off the ones it is immune to, through the game's
 * own effect routines. Returns how many were added or taken off.
 */
export function keepClassAffects(cpu: Cpu, classes = addedClasses): number {
  let added = 0;
  for (const member of partyMembers(cpu)) {
    for (const kind of classes) {
      if (!cpu.read8(member.segment, (member.offset + record.levels + kind.id) & 0xffff)) continue;
      const has = affectTypes(cpu, member);
      // Disease is the immunity on imported records. Its end handler also owns weakening and
      // helplessness, so use the native cure context even though new exposure is already blocked.
      if (kind.immuneTo.some(type => has.includes(type)) && cureNativeDisease(cpu, member)) added++;
      for (const type of kind.permanentAffects) {
        added += ensurePermanentEffect(cpu, member, type);
      }
    }
  }
  return added;
}

/** The character files the game can add from (the roster and the save slots), set by the runner. */
let characterFiles: () => readonly { name: string; data: Uint8Array }[] = () => [];
export function useCharacterFiles(files: () => readonly { name: string; data: Uint8Array }[]): void {
  characterFiles = files;
}

/** Record: name (Pascal string), alignment (0 LG … 8 CE; 2, 5 and 8 are evil). */
const evil = new Set([2, 5, 8]);
const alignment = 0xa0;
const recordName = (bytes: (index: number) => number) =>
  Array.from({ length: bytes(0) }, (_, index) => String.fromCharCode(bytes(1 + index))).join("").trim();

/**
 * CotAB's party rule for paladins (ovr018.cs): a paladin will not join a party with an evil member, and
 * an evil character will not join a party with a paladin. `candidate` is the name Add would take.
 * Returns CotAB's refusal, or undefined when the rule allows it (or the file is not found).
 */
export function alignmentRefusal(cpu: Cpu, candidate: string, classes = addedClasses): string | undefined {
  const file = characterFiles().find(({ name, data }) => /\.(SAV|CHA)$/i.test(name) && data.length > 0x11b &&
    recordName((index) => data[index] ?? 0) === candidate);
  if (!file) return undefined;
  const paladinLevel = (read: (offset: number) => number) => classes.some(added => added.id === paladin.id && read(record.levels + added.id) > 0);
  const joining = { paladin: paladinLevel((offset) => file.data[offset] ?? 0), evil: evil.has(file.data[alignment] ?? 0) };
  for (const member of partyMembers(cpu)) {
    const read = (offset: number) => cpu.read8(member.segment, (member.offset + offset) & 0xffff);
    if (recordName(read) === candidate) continue;
    if (joining.paladin && evil.has(read(alignment))) return "Paladins do not join with evil scum.";
    if (joining.evil && paladinLevel(read)) return `${recordName(read)} will tolerate no evil!`;
  }
  return undefined;
}
