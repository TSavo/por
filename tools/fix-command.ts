import type { Cpu } from "../src/cpu/machine.js";
import { code, data, segment as unit } from "../src/runtime/bindings.js";
import { callOriginal, partyMembers, type Character } from "./original-call.js";

/**
 * Fix (#379): the Camp command of the later Gold Box games, for Enhanced. One cycle heals the party with
 * the clerics' Cure Light Wounds the way Curse of the Azure Bonds does (FixTeam in Simeon Pilgrim's coab,
 * engine/ovr016.cs): every cleric who is well memorizes Cure Light Wounds in each first-level cleric
 * place, the party rests the time that takes, and when the rest ran to its end the cures (1d8 each) go to
 * the party from the top of the list down, nobody above their maximum. The clerics' spells are then as
 * they were.
 *
 * Nothing here keeps its own rules. The time is the game's: the spell menu's Rest (GAME.OVR slice 15,
 * 1.3 077a) asks each character how long their chosen spells take to memorize (slice 15 0000: 4 hours,
 * 6 with a spell above second level, and 15 minutes a spell level) and sets the longest. The rest is
 * the game's own, with its random encounters, its "rudely interrupted" and its natural healing, and it
 * memorizes the chosen spells as it goes (slice 20 0926). The dice and the healing are the routines Cure
 * Light Wounds uses (slice 22 106b: 1d8 through `rollDice`, then `healCharacter`).
 *
 * The host only chooses the spells: `prepareFix` saves each character's spell list and leaves in it the
 * spells already in memory and, for each cleric, Cure Light Wounds chosen once for each first-level
 * place. The page then presses the spell menu's Rest twice, as a player would. `finishFix` hands out the
 * cures when every chosen cure was memorized (the rest ran its course) and puts the saved lists back.
 */

export const fixCommand = ":fix";

/** Character record, the same in both builds. */
const record = {
  /** 21 spell bytes: a spell number in memory, or with 0x80 chosen to memorize. */
  spells: 0x17,
  /** The memorize clock the spell menu's Rest sets (slice 15 0000) and the rest counts down (slice 20). */
  memorizeClock: 0x2c,
  maximumHitPoints: 0x32,
  /** First-level cleric places, Wisdom bonus included (slice 23 0000 and 01af). */
  clericFirstLevel: 0xb2,
  /** The first of the character's items, a far pointer; each item's next is at `item.next`. */
  items: 0xc8,
  next: 0x104,
  /** 0 is Okay; 4 dying, 5 unconscious, 6 dead (the damage routine, START.EXE 2dc8). */
  status: 0x10c,
  hitPoints: 0x11b,
};
/** Item record: the next item, and a scroll's three spells (with 0x80, chosen to scribe), slice 20 09e7. */
const item = { next: 0x2a, scrollSpells: 0x3c };
const spellCount = 21;
const cureLightWounds = 3;
const chosen = 0x80;

interface Scroll extends Character { spells: number[] }
interface Saved extends Character { spells: number[]; clock: number; cures: number[]; scrolls: Scroll[] }

let pending: Saved[] | undefined;


function itemsOf(cpu: Cpu, member: Character): Character[] {
  const items: Character[] = [];
  let at: Character = { segment: member.segment, offset: member.offset + record.items };
  for (let count = 0; ; count++) {
    const offset = cpu.read16(at.segment, at.offset & 0xffff);
    const segment = cpu.read16(at.segment, (at.offset + 2) & 0xffff);
    if (!segment && !offset) break;
    if (count === 64) throw new Error("Original item list exceeds its capacity");
    items.push({ segment, offset });
    at = { segment, offset: offset + item.next };
  }
  return items;
}

const byte = (cpu: Cpu, member: Character, field: number) => cpu.read8(member.segment, (member.offset + field) & 0xffff);
const okay = (cpu: Cpu, member: Character) => byte(cpu, member, record.status) === 0 && byte(cpu, member, record.hitPoints) > 0;
const wounded = (cpu: Cpu, member: Character) => okay(cpu, member) &&
  byte(cpu, member, record.hitPoints) < byte(cpu, member, record.maximumHitPoints);
const caster = (cpu: Cpu, member: Character) => okay(cpu, member) && byte(cpu, member, record.clericFirstLevel) > 0;

const nameOf = (cpu: Cpu, member: Character) => Array.from({ length: Math.min(15, byte(cpu, member, 0)) },
  (_, index) => String.fromCharCode(byte(cpu, member, index + 1))).join("").trim();

/**
 * Why a Fix would do nothing (#527), from the same tests `fixAvailable` makes: nobody who is well is
 * hurt (saying who is down, whom a cure in camp cannot reach), or nobody who is well can cast a
 * first-level cleric spell (no cleric, a cleric who is down, or one with no first-level place, as after
 * a level drain). Undefined when Fix is offered. Nothing here is hidden: the party list and the sheets
 * show all of it. Idea: Talonius / Brazen Crows (Fix explains itself); Amber Folio (Encamp Fix report).
 */
export function fixReason(cpu: Cpu): string | undefined {
  if (pending) return;
  const members = partyMembers(cpu);
  if (!members.some(member => wounded(cpu, member))) {
    const down = members.filter(member => !okay(cpu, member) && byte(cpu, member, record.status) !== 6 && byte(cpu, member, record.status) < 7);
    return down.length ? `Nobody awake is hurt. Fix cannot reach ${down.map(member => nameOf(cpu, member)).join(", ")}.` : "Nobody is hurt.";
  }
  if (members.some(member => caster(cpu, member))) return;
  const clerics = members.filter(member => byte(cpu, member, record.clericFirstLevel) > 0);
  if (clerics.length) return `No cleric is well enough to cast: ${clerics.map(member => nameOf(cpu, member)).join(", ")}.`;
  const drained = members.filter(member => okay(cpu, member) && isCleric(cpu, member));
  return drained.length ? `${drained.map(member => nameOf(cpu, member)).join(", ")} has no first-level cleric spell to memorize.` : "Nobody in the party can cast cleric spells.";
}

/** A cleric by the record's levels (+0x96 onward, cleric first, as character-progress reads them). */
const isCleric = (cpu: Cpu, member: Character) => { const level = byte(cpu, member, 0x96); return level > 0 && level < 128; };

/** What the last Fix did, in words, for the report on the Camp menu (#527). */
let report: string | undefined;
export function fixReport(): string | undefined { return report; }
export function clearFixReport(): void { report = undefined; }

/** True when a Fix would do something: someone who is well is hurt, and someone who is well can cure. */
export function fixAvailable(cpu: Cpu): boolean {
  if (pending) return false;
  const members = partyMembers(cpu);
  return members.some(member => wounded(cpu, member)) && members.some(member => caster(cpu, member));
}

/** True while a Fix's rest is under way: chosen cures to hand out, and spell lists to put back. */
export function fixPending(): boolean {
  return pending !== undefined;
}

/** Choose the cures for one Fix. Returns how many were chosen; 0 leaves everything as it was. */
export function prepareFix(cpu: Cpu): number {
  if (pending || !fixAvailable(cpu)) return 0;
  const saved: Saved[] = [];
  let total = 0;
  for (const member of partyMembers(cpu)) {
    const at = (index: number) => (member.offset + record.spells + index) & 0xffff;
    const spells = Array.from({ length: spellCount }, (_, index) => cpu.read8(member.segment, at(index)));
    // Spells chosen earlier and not yet memorized wait: this rest memorizes only the cures.
    const kept = spells.map(spell => spell & chosen ? 0 : spell);
    const cures: number[] = [];
    if (caster(cpu, member)) {
      const wanted = byte(cpu, member, record.clericFirstLevel);
      for (let index = 0; index < spellCount && cures.length < wanted; index++) {
        if (kept[index] === 0) { kept[index] = cureLightWounds | chosen; cures.push(index); }
      }
    }
    // The spell menu's Rest also scribes the scroll spells chosen for it (slice 20 09e7); those wait too.
    const scrolls: Scroll[] = [];
    for (const scroll of itemsOf(cpu, member)) {
      if (!(callOriginal(cpu, code.isScroll, [scroll.segment, scroll.offset]) & 0xff)) continue;
      const spells = [0, 1, 2].map(index => byte(cpu, scroll, item.scrollSpells + index));
      if (!spells.some(spell => spell > chosen)) continue;
      scrolls.push({ ...scroll, spells });
      spells.forEach((spell, index) => cpu.write8(scroll.segment, (scroll.offset + item.scrollSpells + index) & 0xffff, spell > chosen ? spell & ~chosen : spell));
    }
    saved.push({ ...member, spells, clock: byte(cpu, member, record.memorizeClock), cures, scrolls });
    kept.forEach((spell, index) => cpu.write8(member.segment, at(index), spell));
    total += cures.length;
  }
  pending = saved;
  return total;
}


export interface FixResult { cures: number; healed: number; rested: boolean }

/**
 * After the Fix's rest: when every chosen cure was memorized, roll the cures and heal the party top
 * first; in any case put each spell list back as it was. Returns what was done.
 */
export function finishFix(cpu: Cpu): FixResult | undefined {
  const saved = pending;
  if (!saved) return undefined;
  pending = undefined;
  let cures = 0;
  let rested = true;
  for (const member of saved) {
    if (!member.cures.length) continue;
    cures += member.cures.length;
    // The rest sorts each list once it has memorized a spell (slice 15 0824), so the cures are counted,
    // not looked for where they were put: every one is in memory, and none is still waiting.
    const spells = Array.from({ length: spellCount }, (_, index) =>
      cpu.read8(member.segment, (member.offset + record.spells + index) & 0xffff));
    const inMemory = spells.filter(spell => spell === cureLightWounds).length;
    const before = member.spells.filter(spell => spell === cureLightWounds).length;
    if (spells.includes(cureLightWounds | chosen) || inMemory !== before + member.cures.length) rested = false;
  }
  // The casters must still be well when the cures are cast.
  const casters = saved.filter(member => member.cures.length && caster(cpu, member));
  let healed = 0;
  const gains: string[] = [];
  if (rested && cures) {
    let pool = 0;
    for (const member of casters) for (const _ of member.cures) pool += callOriginal(cpu, code.rollDice, [1, 8]) & 0xff;
    for (const member of partyMembers(cpu)) {
      if (!pool || !wounded(cpu, member)) continue;
      const amount = Math.min(pool, byte(cpu, member, record.maximumHitPoints) - byte(cpu, member, record.hitPoints));
      const before = byte(cpu, member, record.hitPoints);
      if (callOriginal(cpu, code.healCharacter, [member.segment, member.offset, amount, 0]) & 0xff) {
        const gained = byte(cpu, member, record.hitPoints) - before;
        pool -= gained;
        healed += gained;
        if (gained) gains.push(`${nameOf(cpu, member)} +${gained}`);
      }
    }
  }
  // Show the hit points, as the rest does after its own healing.
  if (healed) callOriginal(cpu, code.drawPartyList, [cpu.read16(unit.data, data.actor + 2), cpu.read16(unit.data, data.actor)]);
  // Put back only into characters and scrolls still in the party.
  const members = partyMembers(cpu);
  const same = (a: Character, b: Character) => a.segment === b.segment && a.offset === b.offset;
  for (const member of saved) {
    if (!members.some(other => same(other, member))) continue;
    member.spells.forEach((spell, index) => cpu.write8(member.segment, (member.offset + record.spells + index) & 0xffff, spell));
    cpu.write8(member.segment, (member.offset + record.memorizeClock) & 0xffff, member.clock);
    const items = itemsOf(cpu, member);
    for (const scroll of member.scrolls) {
      if (!items.some(other => same(other, scroll))) continue;
      scroll.spells.forEach((spell, index) => cpu.write8(scroll.segment, (scroll.offset + item.scrollSpells + index) & 0xffff, spell));
    }
  }
  const names = casters.map(member => nameOf(cpu, member)).join(", ");
  report = !cures ? undefined : !rested ? "Fix: the rest was interrupted, so no cures were cast." :
    !casters.length ? "Fix: no cleric was well enough to cast when the rest ended." :
    `Fix: ${names} cast ${cures} Cure Light Wounds, healing ${healed}: ${gains.join(", ") || "nobody needed it by then"}.`;
  return { cures, healed, rested };
}
