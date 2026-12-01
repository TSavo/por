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
  current: readonly number[], plan: readonly number[], available: readonly PreparationSpell[],
  capacity: Readonly<Record<string, number>>,
): number[] {
  const next = Array.from(current);
  const definitions = new Map(available.map(spell => [spell.id, spell.pool]));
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
    if (!identity.length || identity.length > 256 || !Array.isArray(plan) || plan.length > 21) continue;
    if (!plan.every(id => Number.isInteger(id) && id > 0 && id < 128)) continue;
    plans[identity] = [...plan];
  }
  return plans;
}
