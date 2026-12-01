import type { Cpu } from "../src/cpu/machine.js";
import { code, data, segment, type Where } from "../src/runtime/bindings.js";
import { exeByImage, farCallObservers } from "../src/runtime/far.js";
import { loadedSlices } from "../src/runtime/overlay.js";
import type { Character } from "./original-call.js";
import { weaponCharacterKey } from "./weapon-sets.js";

/**
 * What each character has done in this campaign (#399, first part). Counted only from the game's own
 * damage routine (START.EXE 2dc8 in 1.3, slice 25 2266 in the first release), once per call:
 * - damage is the amount the game applies and reports ("hitting for 4 points of damage"), all of it:
 *   a blow past zero counts in full, as the report says, and a creature fighting on at zero (the wild
 *   boar that "stands up and grins") still takes the damage the report names;
 * - damage taken: damage to a party member, from anything (blows, spells, traps, effects);
 * - damage dealt: damage to a combatant of the other side while it was this character's turn in a
 *   battle (blows, and spells, area spells included, for every target);
 * - kills: a combatant of the other side that was Okay (status 0) before the blow and not after it
 *   (unconscious, dying or dead), on this character's turn. Hitting one already down is no kill.
 * Harm to one's own side, or done on the target's own turn (an effect running out), is never "dealt".
 *
 * Healing is counted around the game's own heal routine (slice 24 175d), as the hit points it added:
 * - healing received ("mended"): hit points a party member regained, natural healing at Rest included;
 * - healing given ("healed"): hit points this character restored with a spell or item, to anyone,
 *   itself included (the actor when the routine runs). Natural healing at Rest (called from slice 20)
 *   is no one's gift.
 *
 * Spells cast are counted where the game's casting routine (slice 22 0c20 in 1.3, 0c14 in the first
 * release) calls the spell's own effect, after its target was chosen: a spell from the caster's
 * memory, not a wand's or scroll's (the routine's item flag), once per cast however many it affects.
 * A cast given up at the aim, or refused, calls no effect and is not counted.
 *
 * Items looted: treasure items a character took with the treasure menu's Take Items (slice 5 0c06),
 * counted as the items that left the treasure list while that character was the one taking. A Take the
 * game refuses (too heavy, too many items) leaves the item and counts nothing. Money is not counted:
 * coins of five kinds, pooled and shared, have no single total the game keeps.
 */
export interface CharacterRecord { kills: number; dealt: number; taken: number; healed: number; mended: number; cast: number; looted: number }
export type StatisticsData = { [character: string]: CharacterRecord };

/** The Rest's natural healing calls the heal routine from slice 20 (1.3 08ab). */
const restSlice = 20;
const hitPoints = 0x11b, status = 0x10c, team = 0x10e;
const isCharacterKey = (key: string) => { try { const value = JSON.parse(key); return Array.isArray(value) && value.length === 3; } catch { return false; } };

export class CharacterStatistics {
  private counts: StatisticsData = {};
  snapshot(): StatisticsData { return structuredClone(this.counts); }
  /** A slot's counts exactly; a slot from before #399 (or none) starts every character from zero. */
  restore(raw?: unknown): void {
    this.counts = {};
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
    for (const [key, value] of Object.entries(raw)) {
      if (!isCharacterKey(key) || !value || typeof value !== "object") continue;
      const { kills, dealt, taken, healed, mended, cast, looted } = value as { [field: string]: unknown };
      const count = (n: unknown) => Number.isSafeInteger(n) && (n as number) >= 0 ? n as number : 0;
      this.counts[key] = { kills: count(kills), dealt: count(dealt), taken: count(taken), healed: count(healed), mended: count(mended), cast: count(cast), looted: count(looted) };
    }
  }
  /**
   * The roster (#399): a character file the game wrote to the roster takes this campaign's record
   * with it; one the game read from the roster brings its record, unless this campaign already
   * keeps one for that character. Characters are told apart as everywhere else: name, race, age.
   */
  recordOfRosterFile(file: Uint8Array): { key: string; record: CharacterRecord } | undefined {
    const key = rosterKey(file);
    const record = key === undefined ? undefined : this.counts[key];
    return key === undefined || !record ? undefined : { key, record: { ...record } };
  }
  adoptRosterFile(file: Uint8Array, saved: unknown): void {
    const key = rosterKey(file);
    if (key === undefined || this.counts[key] || !saved || typeof saved !== "object") return;
    const roster = new CharacterStatistics();
    roster.restore(saved);
    if (roster.counts[key]) this.counts[key] = roster.counts[key]!;
  }
  of(m: Cpu, who: Character): CharacterRecord {
    const saved = this.counts[weaponCharacterKey(m, who)];
    return { ...blank(), ...saved };
  }
  /** One call of the native damage routine, from the target's state before and after it. */
  damaged(m: Cpu, attacker: Character | undefined, target: Character, before: { hp: number; up: boolean; damage?: number; status?: number }): void {
    const field = (who: Character, at: number) => m.read8(who.segment, (who.offset + at) & 0xffff);
    const lost = before.damage ?? Math.max(0, before.hp - field(target, hitPoints));
    const down = before.up && field(target, status) !== 0;
    const counted: string[] = [];
    if (field(target, team) === 0 && lost) { this.add(m, target, "taken", lost); counted.push("taken"); }
    const credited = attacker && m.read8(segment.data, data.gameState) === 5 &&
      !(attacker.segment === target.segment && attacker.offset === target.offset) &&
      field(attacker, team) === 0 && field(target, team) !== 0;
    if (credited && lost) { this.add(m, attacker, "dealt", lost); counted.push("dealt"); }
    if (credited && down) { this.add(m, attacker, "kills", 1); counted.push("kill"); }
    if (process.env.POR_TRACE_STATISTICS === "1") {
      console.error(`POR_STATISTICS ${JSON.stringify({ attacker: attacker && nameOf(m, attacker), target: nameOf(m, target), damage: before.damage, hp: [before.hp, field(target, hitPoints)], status: [before.status, field(target, status)], lost, down, counted })}`);
    }
  }
  /** One call of the native heal routine: `natural` when the Rest's own healing called it. */
  healedBy(m: Cpu, healer: Character | undefined, target: Character, before: number, natural: boolean): void {
    const gained = Math.max(0, m.read8(target.segment, (target.offset + hitPoints) & 0xffff) - before);
    if (!gained) return;
    if (m.read8(target.segment, (target.offset + team) & 0xffff) === 0) this.add(m, target, "mended", gained);
    if (!natural && healer && m.read8(healer.segment, (healer.offset + team) & 0xffff) === 0) this.add(m, healer, "healed", gained);
    if (process.env.POR_TRACE_STATISTICS === "1") {
      console.error(`POR_STATISTICS ${JSON.stringify({ healer: healer && nameOf(m, healer), target: nameOf(m, target), gained, natural })}`);
    }
  }
  /** The casting routine called a remembered spell's effect for this caster. */
  castBy(m: Cpu, caster: Character, spell: number): void {
    if (m.read8(caster.segment, (caster.offset + team) & 0xffff) !== 0) return;
    this.add(m, caster, "cast", 1);
    if (process.env.POR_TRACE_STATISTICS === "1") console.error(`POR_STATISTICS ${JSON.stringify({ caster: nameOf(m, caster), spell })}`);
  }
  /** Take Items ended with `items` fewer treasure items, all given to `taker`. */
  tookLoot(m: Cpu, taker: Character, items: number): void {
    if (items <= 0 || m.read8(taker.segment, (taker.offset + team) & 0xffff) !== 0) return;
    this.add(m, taker, "looted", items);
    if (process.env.POR_TRACE_STATISTICS === "1") console.error(`POR_STATISTICS ${JSON.stringify({ looter: nameOf(m, taker), items })}`);
  }
  private add(m: Cpu, who: Character, field: keyof CharacterRecord, amount: number) {
    const key = weaponCharacterKey(m, who);
    const record = (this.counts[key] ??= blank());
    record[field] += amount;
  }
}

/** The key `weaponCharacterKey` gives the same character in memory, from its roster file's bytes. */
function rosterKey(file: Uint8Array): string | undefined {
  if (file.length < 0x11c || file[0]! > 15) return;
  const name = String.fromCharCode(...file.subarray(1, 1 + file[0]!)).trim();
  return JSON.stringify([name, file[0x2e], file[0x9e]]);
}

const blank = (): CharacterRecord => ({ kills: 0, dealt: 0, taken: 0, healed: 0, mended: 0, cast: 0, looted: 0 });

function nameOf(m: Cpu, who: Character): string {
  return Array.from({ length: Math.min(15, m.read8(who.segment, who.offset)) },
    (_, index) => String.fromCharCode(m.read8(who.segment, (who.offset + index + 1) & 0xffff))).join("").trim();
}

const stores = new WeakMap<Cpu, CharacterStatistics>();
export function characterStatistics(cpu: Cpu): CharacterStatistics {
  let store = stores.get(cpu);
  if (!store) stores.set(cpu, store = new CharacterStatistics());
  return store;
}

let paused = false;
/** Run `work` (a developer's win, which calls the damage routine for every hostile) without counting it. */
export function withoutStatistics<T>(work: () => T): T {
  const was = paused;
  paused = true;
  try { return work(); } finally { paused = was; }
}

/** Count around the game's own damage routine: it runs unchanged, and nothing is written to the game. */
export function installCharacterStatistics(cpu: Cpu): void {
  const replace = (where: Where, wrap: (original: (m: Cpu) => void) => (m: Cpu) => void) => {
    if ("segment" in where) {
      const original = exeByImage.get(where.at);
      if (original && !(original as { statistics?: boolean }).statistics) exeByImage.set(where.at, marked(wrap(original)));
      return;
    }
    const slice = loadedSlices.find(({ index }) => index === where.slice);
    const original = slice?.procs.get(where.at);
    if (slice && original && !(original as { statistics?: boolean }).statistics) {
      slice.procs = new Map(slice.procs);
      slice.procs.set(where.at, marked(wrap(original)));
    }
  };
  const marked = (fn: (m: Cpu) => void) => Object.assign(fn, { statistics: true });
  replace(code.damageCombatant as Where, (original) => (m) => {
    // Pascal far call: return address, then the damage byte, then the target's far pointer.
    const target = { offset: m.read16(m.ss, (m.sp + 6) & 0xffff), segment: m.read16(m.ss, (m.sp + 8) & 0xffff) };
    const actor = { offset: m.read16(segment.data, data.actor), segment: m.read16(segment.data, data.actor + 2) };
    const hp = m.read8(target.segment, (target.offset + hitPoints) & 0xffff), damage = m.read8(m.ss, (m.sp + 4) & 0xffff);
    const statusBefore = m.read8(target.segment, (target.offset + status) & 0xffff), up = statusBefore === 0;
    original(m);
    if (m !== cpu || paused) return;
    characterStatistics(m).damaged(m, actor.segment ? actor : undefined, target, { hp, up, damage, status: statusBefore });
  });
  replace(code.healCharacter as Where, (original) => (m) => {
    // Pascal far call: return address, a flag word, the amount, then the record's far pointer.
    const target = { offset: m.read16(m.ss, (m.sp + 8) & 0xffff), segment: m.read16(m.ss, (m.sp + 10) & 0xffff) };
    const caller = m.read16(m.ss, (m.sp + 2) & 0xffff);
    const actor = { offset: m.read16(segment.data, data.actor), segment: m.read16(segment.data, data.actor + 2) };
    const before = m.read8(target.segment, (target.offset + hitPoints) & 0xffff);
    original(m);
    if (m !== cpu || paused) return;
    const natural = caller === loadedSlices.find(({ index }) => index === restSlice)?.loadPara;
    characterStatistics(m).healedBy(m, actor.segment ? actor : undefined, target, before, natural);
  });
  replace(code.castingSpell as Where, (original) => (m) => {
    if (m !== cpu) return original(m);
    // Pascal far call: return address (4 bytes), then the spell byte at bp+0xe is sp+0xc on entry.
    const spell = m.read8(m.ss, (m.sp + 0xc) & 0xffff);
    const caster = { offset: m.read16(segment.data, data.actor), segment: m.read16(segment.data, data.actor + 2) };
    const effect = { offset: m.read16(segment.data, data.spellEffects + spell * 4), segment: m.read16(segment.data, data.spellEffects + spell * 4 + 2) };
    const before = farCallObservers.get(m);
    farCallObservers.set(m, (seg, off) => {
      before?.(seg, off);
      if (seg !== effect.segment || off !== effect.offset || m.read8(segment.data, data.castSpell) !== spell) return;
      if (paused || !caster.segment || m.read8(segment.data, data.usingSpellItem)) return;
      characterStatistics(m).castBy(m, caster, spell);
    });
    try { original(m); } finally {
      if (before) farCallObservers.set(m, before); else farCallObservers.delete(m);
    }
  });
  // Take Items is reached by near calls inside its slice, so it is wrapped in the slice's own table,
  // which outlives this CPU: the wrapper counts for the CPU installed last.
  lootCpu = cpu;
  const take = code.takeTreasureItems as Where & { slice: number };
  const slice = loadedSlices.find(({ index }) => index === take.slice);
  const takeItems = slice?.procs.get(take.at);
  if (slice && takeItems && !(takeItems as { statistics?: boolean }).statistics) {
    slice.procs.set(take.at, marked((m: Cpu) => {
      if (m !== lootCpu || paused) return takeItems(m);
      const taker = { offset: m.read16(segment.data, data.actor), segment: m.read16(segment.data, data.actor + 2) };
      const before = treasureCount(m);
      takeItems(m);
      if (taker.segment) characterStatistics(m).tookLoot(m, taker, before - treasureCount(m));
    }));
  }
}

let lootCpu: Cpu | undefined;

function treasureCount(m: Cpu): number {
  let count = 0, offset = m.read16(segment.data, data.treasureItems), seg = m.read16(segment.data, data.treasureItems + 2);
  while ((offset || seg) && count < 255) {
    count++;
    [offset, seg] = [m.read16(seg, (offset + 0x2a) & 0xffff), m.read16(seg, (offset + 0x2c) & 0xffff)];
  }
  return count;
}
