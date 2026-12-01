import type { Cpu } from "../src/cpu/machine.js";
import { code, codeSegment, data, segment } from "../src/runtime/bindings.js";
import type { Character } from "./original-call.js";
import { partyMembers } from "./original-call.js";

export interface BeastEntry {
  id: string;
  name: string;
  sightings: number;
  observations: string[];
  lore?: { attacks: string[] };
}
export interface BestiarySave { version: 1; entries: BeastEntry[]; catalog?: Record<string, { attacks: string[] }> }
export interface BestiaryView extends BestiarySave { loreAvailable: boolean; price: number }
const price = 20;
const books = new WeakMap<Cpu, Bestiary>();

const nameOf = (cpu: Cpu, member: Character) => {
  const size = Math.min(15, cpu.read8(member.segment, member.offset));
  return Array.from({ length: size }, (_, i) => String.fromCharCode(cpu.read8(member.segment, member.offset + i + 1))).join("").trim();
};

/** One book per running game. Knowledge is always limited to actual monster records encountered. */
export class Bestiary {
  private entries = new Map<string, BeastEntry>();
  private records = new Map<string, { attacks: string[] }>();
  private seenBattle = new Set<string>();
  private battle = false;
  private teller = false;

  constructor(private cpu: Cpu) {}
  snapshot(): BestiarySave {
    return { version: 1, catalog: Object.fromEntries(this.records), entries: [...this.entries.values()].map(entry => ({
      ...entry, observations: [...entry.observations], lore: entry.lore && { ...entry.lore, attacks: [...entry.lore.attacks] },
    })) };
  }
  restore(value: unknown): void {
    this.teller = false;
    this.battle = false;
    this.entries.clear();
    this.records.clear();
    this.seenBattle.clear();
    const saved = value as Partial<BestiarySave> | undefined;
    if (saved?.version !== 1 || !Array.isArray(saved.entries)) return;
    for (const [name, lore] of Object.entries(saved.catalog ?? {})) {
      if (Array.isArray(lore?.attacks) && lore.attacks.every(x => typeof x === "string")) this.records.set(name, { attacks: [...lore.attacks] });
    }
    for (const entry of saved.entries) {
      if (!entry || typeof entry.name !== "string" || entry.id !== entry.name || !Number.isInteger(entry.sightings) ||
          entry.sightings < 1 || !Array.isArray(entry.observations) || !entry.observations.every(x => typeof x === "string")) continue;
      this.entries.set(entry.id, { id: entry.id, name: entry.name, sightings: entry.sightings,
        observations: [...new Set(entry.observations)],
        lore: entry.lore && Array.isArray(entry.lore.attacks) &&
          entry.lore.attacks.every(x => typeof x === "string") ? { ...entry.lore, attacks: [...entry.lore.attacks] } : undefined });
    }
  }
  view(): BestiaryView { const { catalog, ...known } = this.snapshot(); return { ...known, loreAvailable: this.teller, price }; }
  /** Called at visible frames and pauses, never from speculative aim evaluation. */
  observe(text: string, fighting: boolean): void {
    this.teller = /I WILL TELL YOUR FORTUNE/i.test(text.replace(/\s+/g, " "));
    if (!fighting) { this.battle = false; return; }
    if (!this.battle) this.seenBattle.clear();
    this.battle = true;
    const actor = { offset: this.cpu.read16(segment.data, data.actor), segment: this.cpu.read16(segment.data, data.actor + 2) };
    const acting = this.sight(actor);
    // The native target panel can still show the previous actor or an aimed-at
    // target. Associate its AC only with the creature named on that same panel.
    const rows = Array.from({ length: 25 }, (_, i) => text.slice(i * 40, i * 40 + 40));
    const hpRow = rows.find(row => /^\s{20,}Hitpoints \d+\s*$/.test(row));
    const column = hpRow?.search(/\S/) ?? -1;
    const panel = column < 0 ? [] : rows.slice(0, 24).map(row => row.slice(column).trim()).filter(Boolean);
    const hpIndex = panel.findIndex(line => /^Hitpoints \d+$/.test(line));
    const shownAc = /^AC (-?\d+)$/.exec(panel[hpIndex + 1] ?? "");
    if (acting && hpIndex > 0 && panel[hpIndex - 1] === acting.name && shownAc) {
      const observation = "Seen armor class " + shownAc[1] + " on its combat panel.";
      if (!acting.observations.includes(observation)) acting.observations.push(observation);
    }
    let offset = this.cpu.read16(segment.data, data.combatRoster);
    let seg = this.cpu.read16(segment.data, data.combatRoster + 2);
    const seen = new Set<number>();
    while ((offset || seg) && seen.size < 128) {
      const address = this.cpu.linear(seg, offset);
      if (seen.has(address)) break;
      seen.add(address);
      this.sight({ segment: seg, offset });
      const next = this.cpu.read16(seg, offset + 0x104);
      seg = this.cpu.read16(seg, offset + 0x106);
      offset = next;
    }
  }
  sight(member: Character): BeastEntry | undefined {
    const cpu = this.cpu;
    if (!member.segment || cpu.read8(member.segment, member.offset + 0x2e) !== 0) return;
    const name = nameOf(cpu, member);
    if (!name) return;
    let entry = this.entries.get(name);
    if (!entry) { entry = { id: name, name, sightings: 0, observations: [] }; this.entries.set(name, entry); }
    if (!this.seenBattle.has(name)) { entry.sightings++; this.seenBattle.add(name); }
    const attacks: string[] = [];
    for (let slot = 0; slot < 2; slot++) {
      const count = cpu.read8(member.segment, member.offset + 0x115 + slot);
      const sides = cpu.read8(member.segment, member.offset + 0x117 + slot);
      const bonus = cpu.read8(member.segment, member.offset + 0x119 + slot) << 24 >> 24;
      if (count && sides) attacks.push(count + "d" + sides + (bonus ? (bonus > 0 ? "+" : "") + bonus : ""));
    }
    this.records.set(name, { attacks });
    return entry;
  }
  weaponAttack(member: Character): void {
    const entry = this.sight(member);
    if (entry && !entry.observations.includes("Seen making a weapon attack.")) entry.observations.push("Seen making a weapon attack.");
  }
  /** Validate everything before deducting. Confirm is a separate explicit player action. */
  buy(id: string): string {
    if (!this.teller) return "Lore can be purchased while speaking to the fortune teller.";
    const entry = this.entries.get(id), lore = this.records.get(id);
    if (!entry || !lore) return "Encounter this creature before asking about it.";
    if (entry.lore) return "You already know this lore.";
    const party = partyMembers(this.cpu);
    const total = party.reduce((sum, who) => sum + this.cpu.read16(who.segment, who.offset + 0x8e), 0);
    if (total < price) return "The party needs 20 gold pieces.";
    let owed = price;
    for (const who of party) {
      const gold = this.cpu.read16(who.segment, who.offset + 0x8e), paid = Math.min(owed, gold);
      this.cpu.write16(who.segment, who.offset + 0x8e, gold - paid);
      owed -= paid;
    }
    entry.lore = { ...lore, attacks: [...lore.attacks] };
    return "The fortune teller shares the creature's lore.";
  }
}

export function openBestiary(cpu: Cpu): Bestiary {
  const existing = books.get(cpu);
  if (existing) return existing;
  const book = new Bestiary(cpu);
  books.set(cpu, book);
  const previous = cpu.onMemoryWrite;
  cpu.onMemoryWrite = (address, value) => {
    if (address === cpu.linear(segment.data, data.weaponDamage) &&
        cpu.ip === code.weaponDamageStore.at && cpu.cs === codeSegment(code.weaponDamageStore)) {
      book.weaponAttack({ offset: cpu.read16(cpu.ss, cpu.bp + 12), segment: cpu.read16(cpu.ss, cpu.bp + 14) });
      book.sight({ offset: cpu.read16(cpu.ss, cpu.bp + 8), segment: cpu.read16(cpu.ss, cpu.bp + 10) });
    }
    return previous?.(address, value) ?? false;
  };
  return book;
}
