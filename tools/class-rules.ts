import { installRangerDamage } from "./ranger-damage.js";
import type { Cpu } from "../src/cpu/machine.js";
import { code, codeSegment, data, segment as unit, type Where } from "../src/runtime/bindings.js";
import { loadedSlices } from "../src/runtime/overlay.js";
import { callOriginal, partyMembers } from "./original-call.js";

/**
 * Classes POR's data names but does not offer: the paladin (#380) and ranger (#381). Their
 * rules come from Curse of the Azure Bonds (Simeon Pilgrim's coab: Classes/Gbl.cs, engine/ovr018.cs,
 * ovr026.cs), put into POR's own tables and rules:
 *
 * - The tables (minimums, experience, saves) are the character's rules, so they are in place in both
 *   presentations: a paladin made in Enhanced stays one after F10. Only the offer at creation, the race's
 *   class list, follows the presentation (`offerEnhancedClasses`).
 * - Where the rules give fighters something by reading the fighter level (+0x98), a class that fights
 *   as a fighter counts with its own level (`fighterLevelChecks`).
 * - 3/2 attacks: the recompute (slice 23 0000) gives them to fighters above level 6; a fighting class
 *   gets them at its own threshold.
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

export const ranger: AddedClass = {
  id: 4, name: "Ranger", races: [4, 7],
  minimums: [13, 13, 14, 0, 14, 0],
  experience: [2251, 4501, 10001, 20001, 40001, 90001, 150001],
  savesBetterThanFighter: 0,
  extraAttacksFrom: 8,
  permanentAffects: [],
  immuneTo: [],
};

// 10 is the composite ID on the sheet. Training, saves, and attack calculations read
// the two component level bytes, cleric (0) and ranger (4).
const clericRanger = 10;
const halfElf = 4;
// Training adds eligible bits, so cleric (2) and ranger must have disjoint bits.
// Otherwise 2 + the original ranger's 10 becomes 12, which even loses cleric.
const rangerTrainingBit = 0x80;
export const addedClasses: AddedClass[] = [paladin, ranger];
const enhancedCreation = new WeakMap<Cpu, boolean>();
type Picker = { classic: number[]; enhanced: number[]; shown: number[]; open: boolean; refresh: boolean };
const pickers = new WeakMap<Cpu, Picker>();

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
  if (classes.some(added => added.id === ranger.id)) {
    cpu.write8(ds, data.classTrainingBits + ranger.id, rangerTrainingBit);
    ranger.minimums.forEach((value, index) => cpu.write8(ds, data.classMinimums + clericRanger * 6 + index, value));
    for (const id of [ranger.id, clericRanger]) {
      // LG, NG and CG, in the engine's alignment order.
      [3, 0, 3, 6].forEach((value, index) => cpu.write8(ds, data.classAlignments + id * 10 + index, value));
    }
  }
  installClassReads(cpu, classes);
  extraAttacks(classes);
  installRangerDamage(cpu);
  installInnateEffects(cpu, classes);
}

/** Supply the rules at native reads. Outside those particular instructions every byte is the game's own. */
function installClassReads(cpu: Cpu, classes: AddedClass[]): void {
  type ReadRule = (address: number) => number | undefined;
  const rules = new Map<number, { site: Where; read: ReadRule }[]>();
  const onRead = (site: Where, read: ReadRule) => rules.set(site.at, [...rules.get(site.at) ?? [], { site, read }]);
  const byte = (segment: number, offset: number) => cpu.mem[cpu.linear(segment, offset)]!;
  const word = (segment: number, offset: number) => byte(segment, offset) | byte(segment, offset + 1) << 8;

  for (const site of code.fighterLevelChecks) onRead(site, address => {
    const base = address - record.levels - fighter;
    return Math.max(cpu.mem[address]!, ...classes.map(added => cpu.mem[base + record.levels + added.id]!));
  });

  // The half-elf list already fills its DS row. Let the native allocator size the
  // on-screen list from the presentation without changing the bytes of any race.
  const [count, label, selection] = code.pickClassReads;
  onRead(count!, address => {
    pickers.delete(cpu);
    const race = (address - cpu.linear(unit.data, data.raceClasses)) / 12;
    pickClassRaces.set(cpu, race);
    const added = classes.filter(kind => kind.races.includes(race)).map(kind => kind.id);
    if (!added.length) return;
    if (race === halfElf && added.includes(ranger.id)) added.push(clericRanger);
    const classic = [...cpu.mem.slice(address + 1, address + 1 + cpu.mem[address]!)];
    const enhanced = [...new Set([...classic, ...added])].sort((a, b) => a - b);
    const shown = enhancedCreation.get(cpu) ? enhanced : classic;
    pickers.set(cpu, { classic, enhanced, shown, open: true, refresh: false });
    return shown.length;
  });
  for (const site of [label!, selection!]) onRead(site, () => pickers.get(cpu)?.shown[cpu.cx - 1]);
  onRead(code.classPickerResult, address => {
    const picker = pickers.get(cpu);
    if (!picker || address !== cpu.linear(cpu.ss, cpu.bp - 0x16)) return;
    if (picker.refresh) {
      picker.refresh = false;
      rebuildPicker(cpu, picker);
      // Take the existing same-menu retry branch after the selector returned.
      cpu.mem[address] = 1;
    } else if ([0, 13].includes(cpu.mem[address]!)) {
      picker.open = false;
    }
    return cpu.mem[address];
  });

  const hasRanger = classes.some(added => added.id === ranger.id);
  if (hasRanger) {
    for (const site of code.trainerMasks) onRead(site, address => {
      // A ranger may train with either a cleric or fighter instructor. Translate
      // those bits on the hall side; the ranger's own eligibility stays separate.
      if (address !== cpu.linear(cpu.es, cpu.di + 0x550)) return;
      const hall = cpu.mem[address]!;
      return (hall & ~rangerTrainingBit) | ((hall & 0x0a) ? rangerTrainingBit : 0);
    });
    for (const site of code.itemClassChecks) onRead(site, address => {
      // Add the same rights as a paladin at the actual test. Works for imported
      // DOS characters, too, without rewriting a saved or exported class mask.
      if (byte(cpu.es, cpu.di + record.levels + ranger.id)) return cpu.mem[address]! | 0x40;
    });
    onRead(code.hitDiceCount, () => {
      if (cpu.di !== ranger.id) return;
      const offset = word(cpu.ss, cpu.bp + 8), segment = word(cpu.ss, cpu.bp + 10);
      return byte(segment, offset + record.levels + ranger.id) === 1 ? 2 : 1;
    });
  }
  onRead(code.constitutionAdjustment, address => {
    // The native routine loops the component levels (so a cleric/ranger still
    // gets the cleric adjustment once). It caps the table at +2, then tests
    // the raw class ID for fighter only. Extend that bonus per fighting die.
    const component = byte(cpu.ss, cpu.bp - 3);
    const offset = word(cpu.ss, cpu.bp + 6), segment = word(cpu.ss, cpu.bp + 8);
    if (hasRanger && byte(segment, offset + 0x2f) === clericRanger &&
        word(cpu.ss, cpu.bp + 2) === code.trainingConReturn.at) {
      const trainerFrame = word(cpu.ss, cpu.bp);
      const trained = byte(cpu.ss, trainerFrame - 0x0c);
      if (!(trained & byte(unit.data, data.classTrainingBits + component))) return 0;
    }
    if (!classes.some(added => added.id === component)) return;
    const con = cpu.di;
    const base = cpu.mem[address]! << 24 >> 24;
    const bonus = base + Number(con >= 17) + Number(con >= 18);
    const twoDice = component === ranger.id && byte(segment, offset + record.levels + ranger.id) === 1;
    return (bonus * (twoDice ? 2 : 1)) & 0xff;
  });

  const previous = cpu.onMemoryRead;
  cpu.onMemoryRead = address => {
    const here = rules.get(cpu.ip);
    if (here) for (const rule of here) {
      if (cpu.cs === codeSegment(rule.site)) {
        const value = rule.read(address);
        if (value !== undefined) return value;
      }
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

/** The live class list can change under F10; other menus need no runner input. */
export const classPickerOpen = (cpu: Cpu): boolean => pickers.get(cpu)?.open ?? false;
/** The race whose classes Pick Class last listed (#524). */
const pickClassRaces = new WeakMap<Cpu, number>();
export const pickClassRace = (cpu: Cpu): number | undefined => pickClassRaces.get(cpu);

export function offerEnhancedClasses(cpu: Cpu, offer: boolean): boolean {
  enhancedCreation.set(cpu, offer);
  const picker = pickers.get(cpu);
  if (!picker?.open || picker.shown === (offer ? picker.enhanced : picker.classic)) return false;
  picker.refresh = true;
  return true;
}

/** Between native selector calls, replace its heap list using its own allocator.
 * Pick Class retains the race/sex/character being created and re-enters the list
 * normally. Keep a surviving class highlighted; otherwise select the first. */
function rebuildPicker(cpu: Cpu, picker: Picker): void {
  const { bp, ss } = cpu;
  const head = bp - 0x0c;
  const index = cpu.read16(ss, bp - 0x12) - 1;
  const previous = picker.shown[index];
  picker.shown = enhancedCreation.get(cpu) ? picker.enhanced : picker.classic;
  const selected = Math.max(0, picker.shown.indexOf(previous!)) + 1;

  let offset = cpu.read16(ss, head), segment = cpu.read16(ss, head + 2);
  const title = Array.from({ length: 1 + cpu.read8(segment, offset) }, (_, i) => cpu.read8(segment, offset + i));
  callOriginal(cpu, code.freeChoices, [ss, head]);
  callOriginal(cpu, code.allocateChoices, [picker.shown.length + 1, ss, head]);
  offset = cpu.read16(ss, head);
  segment = cpu.read16(ss, head + 2);
  title.forEach((value, i) => cpu.write8(segment, offset + i, value));
  cpu.write8(segment, offset + 0x29, 1);
  for (const [i, id] of picker.shown.entries()) {
    const next = cpu.read16(segment, offset + 0x2a);
    segment = cpu.read16(segment, offset + 0x2c);
    offset = next;
    const name = data.classNames + id * 27;
    const length = cpu.read8(unit.data, name);
    cpu.write8(segment, offset, 2 + length);
    cpu.write8(segment, offset + 1, 32);
    cpu.write8(segment, offset + 2, 32);
    for (let j = 1; j <= length; j++) cpu.write8(segment, offset + 2 + j, cpu.read8(unit.data, name + j));
    if (i + 1 === selected) {
      cpu.write16(ss, bp - 0x10, offset);
      cpu.write16(ss, bp - 0x0e, segment);
    }
  }
  cpu.write16(ss, bp - 0x12, selected);
  cpu.write8(ss, bp - 0x1c, picker.shown.length);
  cpu.write8(ss, bp - 0x23, 1);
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
  const joiningRanger = (file.data[0x9a] ?? 0) > 0;
  let rangers = 0;
  for (const member of partyMembers(cpu)) {
    const read = (offset: number) => cpu.read8(member.segment, (member.offset + offset) & 0xffff);
    if (recordName(read) === candidate) continue;
    if (read(0x9a)) rangers++;
    if (joining.paladin && evil.has(read(alignment))) return "Paladins do not join with evil scum.";
    if (joining.evil && paladinLevel(read)) return `${recordName(read)} will tolerate no evil!`;
  }
  if (joiningRanger && rangers >= 3) return "Too many rangers in party.";
  return undefined;
}
