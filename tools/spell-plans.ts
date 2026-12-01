import type { Cpu } from "../src/cpu/machine.js";
import { knownSpells, spellSlots } from "./spell-info.js";
import { partyMembers, type Character } from "./original-call.js";

/** A usual preparation plan contains spell IDs, including duplicate copies. */
export type SpellPlans = Record<string, number[]>;
export interface PreparationSpell {
  id: number;
  /** A native slot pool, shared by spells of the same casting class and level. */
  pool: string;
}

/**
 * Queue missing planned copies in free slots. Ready and pending spells both occupy slots.
 * Preserve the existing entries and their order so an interrupted native rest retains its progress.
 * Only spells currently legal for this caster occur in available.
 */
export function replenishSpellPlan(
  current: readonly number[],
  plan: readonly number[],
  available: readonly PreparationSpell[],
  capacity: Readonly<Record<string, number>>,
): number[] {
  const next = Array.from(current);
  const definitions = new Map(available.map((spell) => [spell.id, spell.pool]));
  const used = new Map<string, number>();
  const present = new Map<number, number>();
  for (const value of current) {
    const id = value & 0x7f;
    if (!id) continue;
    present.set(id, (present.get(id) ?? 0) + 1);
    const pool = definitions.get(id);
    if (pool !== undefined) used.set(pool, (used.get(pool) ?? 0) + 1);
  }
  const desired = new Map<number, number>();
  for (const id of plan) {
    const pool = definitions.get(id);
    if (pool === undefined) continue;
    const wanted = (desired.get(id) ?? 0) + 1;
    desired.set(id, wanted);
    if (wanted <= (present.get(id) ?? 0)) continue;
    if ((used.get(pool) ?? 0) >= (capacity[pool] ?? 0)) continue;
    const free = next.indexOf(0);
    if (free < 0) break;
    next[free] = id | 0x80;
    present.set(id, (present.get(id) ?? 0) + 1);
    used.set(pool, (used.get(pool) ?? 0) + 1);
  }
  return next;
}

/** Validate save metadata without accepting prototype properties or unbounded plans. */
export function readSpellPlans(value: unknown): SpellPlans {
  const plans: SpellPlans = Object.create(null);
  if (!value || typeof value !== "object" || Array.isArray(value)) return plans;
  for (const [identity, plan] of Object.entries(value)) {
    if (
      !identity.length ||
      identity.length > 256 ||
      !Array.isArray(plan) ||
      plan.length > 21
    )
      continue;
    if (!plan.every((id) => Number.isInteger(id) && id > 0 && id < 128))
      continue;
    plans[identity] = [...plan];
  }
  return plans;
}

export interface SpellPreparationView {
  character: string;
  spells: {
    id: number;
    name: string;
    pool: string;
    ready: number;
    queued: number;
    usual: number;
  }[];
  slots: Record<string, { capacity: number; occupied: number }>;
}

function identity(cpu: Cpu, member: Character): string {
  const read = (at: number) =>
    cpu.read8(member.segment, (member.offset + at) & 0xffff);
  const name = Array.from({ length: Math.min(15, read(0)) }, (_, i) =>
    String.fromCharCode(read(i + 1)),
  ).join("");
  return JSON.stringify([name, read(0x2e), read(0x9e)]);
}

function rosterIdentity(record: Uint8Array): string | undefined {
  if (record.length < 0x11c || record[0]! > 15) return;
  const name = Array.from(record.subarray(1, 1 + record[0]!))
    .map((value) => String.fromCharCode(value))
    .join("");
  return JSON.stringify([name, record[0x2e], record[0x9e]]);
}

export function openSpellPlans(cpu: Cpu) {
  const existing = stores.get(cpu);
  if (existing) return existing;
  let plans: SpellPlans = Object.create(null);
  let persist: ((identity: string) => void) | undefined;
  const values = (member: Character) =>
    Array.from({ length: 21 }, (_, i) =>
      cpu.read8(member.segment, (member.offset + 0x17 + i) & 0xffff),
    );
  const legal = (member: Character) =>
    knownSpells(cpu, member)
      .filter((spell) => spellSlots(cpu, member, spell) > 0)
      .map((spell) => ({
        ...spell,
        pool: spell.castingClass + ":" + spell.level,
      }));
  const book = {
    onChange: (changed: (identity: string) => void) => {
      persist = changed;
    },
    snapshot: (): SpellPlans => readSpellPlans(plans),
    restore: (saved: unknown) => {
      plans = readSpellPlans(saved);
    },
    adoptRosterRecord(record: Uint8Array, saved: unknown): void {
      const key = rosterIdentity(record);
      if (key === undefined) return;
      const stored = readSpellPlans(saved)[key];
      if (plans[key] === undefined && stored) plans[key] = [...stored];
    },
    publishRosterRecord(record: Uint8Array): void {
      const key = rosterIdentity(record);
      if (key === undefined) return;
      plans[key] ??= [];
      persist?.(key);
    },
    view(member: Character): SpellPreparationView {
      const current = values(member);
      const plan = plans[identity(cpu, member)] ?? [];
      const slots: SpellPreparationView["slots"] = {};
      const spells = legal(member).map((spell) => {
        slots[spell.pool] ??= {
          capacity: spellSlots(cpu, member, spell),
          occupied: 0,
        };
        const matching = current.filter((value) => (value & 0x7f) === spell.id);
        slots[spell.pool]!.occupied += matching.length;
        return {
          id: spell.id,
          name: spell.name,
          pool: spell.pool,
          ready: matching.filter((value) => !(value & 0x80)).length,
          queued: matching.filter((value) => value & 0x80).length,
          usual: plan.filter((id) => id === spell.id).length,
        };
      });
      return { character: JSON.parse(identity(cpu, member))[0], spells, slots };
    },
    remember(member: Character): void {
      const allowed = new Set(legal(member).map((spell) => spell.id));
      plans[identity(cpu, member)] = values(member)
        .map((value) => value & 0x7f)
        .filter((id) => allowed.has(id));
      persist?.(identity(cpu, member));
    },
    change(member: Character, id: number, increment: boolean): boolean {
      const spell = legal(member).find((spell) => spell.id === id);
      if (!spell) return false;
      const plan = [...(plans[identity(cpu, member)] ?? [])];
      if (increment) {
        const pool = new Set(
          legal(member)
            .filter((other) => other.pool === spell.pool)
            .map((other) => other.id),
        );
        if (
          plan.length >= 21 ||
          plan.filter((other) => pool.has(other)).length >=
            spellSlots(cpu, member, spell)
        )
          return false;
        plan.push(id);
      } else {
        const index = plan.lastIndexOf(id);
        if (index < 0) return false;
        plan.splice(index, 1);
      }
      plans[identity(cpu, member)] = plan;
      persist?.(identity(cpu, member));
      return true;
    },
    replenish(target?: Character): number {
      let added = 0;
      for (const member of target ? [target] : partyMembers(cpu)) {
        const current = values(member),
          spells = legal(member);
        const capacity = Object.fromEntries(
          spells.map((spell) => [spell.pool, spellSlots(cpu, member, spell)]),
        );
        const next = replenishSpellPlan(
          current,
          plans[identity(cpu, member)] ?? [],
          spells,
          capacity,
        );
        next.forEach((value, i) => {
          if (value !== current[i]) {
            cpu.write8(
              member.segment,
              (member.offset + 0x17 + i) & 0xffff,
              value,
            );
            added++;
          }
        });
      }
      return added;
    },
  };
  stores.set(cpu, book);
  return book;
}
type SpellPlanStore = {
  onChange(changed: (identity: string) => void): void;
  adoptRosterRecord(record: Uint8Array, saved: unknown): void;
  publishRosterRecord(record: Uint8Array): void;
  snapshot(): SpellPlans;
  restore(value: unknown): void;
  view(member: Character): SpellPreparationView;
  remember(member: Character): void;
  change(member: Character, id: number, increment: boolean): boolean;
  replenish(target?: Character): number;
};
const stores = new WeakMap<Cpu, SpellPlanStore>();
