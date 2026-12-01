import type { Cpu } from "../src/cpu/machine.js";
import { code, data, segment as unit, type Where } from "../src/runtime/bindings.js";
import { loadedSlices } from "../src/runtime/overlay.js";

/**
 * Repeated spells shown once with a count (#523), Enhanced. The game builds a spell list (slice 22 059c:
 * the memorized slots, the ones being memorized, the known spells, an item's, a scroll's) as rows of
 * 0x2e bytes from data.activeSpellList (text at +0, a heading when +0x29 is set, next far at +0x2a), the
 * spell ids beside it at data.activeSpellIds and, for a scroll, each row's item at data.activeSpellItems.
 * The selector (slice 22 008a) shows the rows, returns the chosen row's spell id (and for a scroll its
 * item), then frees the rows with the game's list routine (data.freeChoices, called at 0279). Here, as the selector starts, a spell listed again is taken out of
 * the rows (its first row reads "Bless (x3)", a heading left with no spell under it goes too) and the ids
 * and items are closed up to match; just before the game frees the rows, every row, text, id and item is
 * put back as the game built them, so the game frees exactly what it made. The chosen spell is the
 * game's own id: casting spends one copy, as from the first of the repeated rows.
 * Idea: Talonius / Brazen Crows ("Bless (x3)" on spell lists).
 */
let enabled = false;
export function setSpellCounts(on: boolean): void { enabled = on; }

interface Far { offset: number; segment: number }
interface Saved { links: [Far, Far][]; texts: [Far, number[]][]; ids: number[]; items: number[] }
const rowNext = 0x2a, rowHeading = 0x29, rowText = 0;
/** The display's width for a row's text: the selector's list runs from column 5 to 38. */
const width = 33;
const idSlots = 21;

const read = (cpu: Cpu, at: Far, field: number) => ({ offset: cpu.read16(at.segment, (at.offset + field) & 0xffff), segment: cpu.read16(at.segment, (at.offset + field + 2) & 0xffff) });
const isNull = (at: Far) => !at.offset && !at.segment;

/** Merge repeated spells in the built list; what to put back. Undefined when nothing repeats. */
export function mergeSpellRows(cpu: Cpu): Saved | undefined {
  const head = read(cpu, { offset: data.activeSpellList, segment: unit.data }, 0);
  const rows: { at: Far; heading: boolean; id?: number; item?: number[] }[] = [];
  let spell = 0;
  for (let at = head, guard = 0; !isNull(at) && guard < 128; at = read(cpu, at, rowNext), guard++) {
    const heading = cpu.read8(at.segment, (at.offset + rowHeading) & 0xffff) !== 0;
    if (heading) rows.push({ at, heading });
    else {
      const item = [0, 1, 2, 3].map((b) => cpu.read8(unit.data, data.activeSpellItems + spell * 4 + b));
      rows.push({ at, heading, id: cpu.read8(unit.data, data.activeSpellIds + spell), item });
      spell++;
    }
  }
  const counts = new Map<number, number>();
  for (const { id } of rows) if (id !== undefined) counts.set(id, (counts.get(id) ?? 0) + 1);
  if (![...counts.values()].some((count) => count > 1) || spell > idSlots) return;
  const seen = new Set<number>();
  let kept = rows.filter(({ id }) => id === undefined || !seen.has(id) && Boolean(seen.add(id)));
  // A heading with no spell left under it goes too.
  kept = kept.filter((row, index) => !row.heading || (kept[index + 1] !== undefined && !kept[index + 1]!.heading));
  const saved: Saved = {
    links: rows.map(({ at }) => [at, read(cpu, at, rowNext)]), texts: [],
    ids: Array.from({ length: idSlots }, (_, i) => cpu.read8(unit.data, data.activeSpellIds + i)),
    items: Array.from({ length: idSlots * 4 }, (_, i) => cpu.read8(unit.data, data.activeSpellItems + i)),
  };
  // The first row is always kept: the list's head does not move.
  kept.forEach(({ at }, index) => {
    const next = kept[index + 1]?.at ?? { offset: 0, segment: 0 };
    cpu.write16(at.segment, (at.offset + rowNext) & 0xffff, next.offset);
    cpu.write16(at.segment, (at.offset + rowNext + 2) & 0xffff, next.segment);
  });
  let index = 0;
  for (const row of kept) {
    if (row.id === undefined) continue;
    cpu.write8(unit.data, data.activeSpellIds + index, row.id);
    row.item!.forEach((value, b) => cpu.write8(unit.data, data.activeSpellItems + index * 4 + b, value));
    index++;
    const count = counts.get(row.id)!;
    if (count < 2) continue;
    const length = cpu.read8(row.at.segment, row.at.offset);
    const text = Array.from({ length }, (_, i) => cpu.read8(row.at.segment, (row.at.offset + 1 + i) & 0xffff));
    saved.texts.push([row.at, [length, ...text]]);
    const suffix = ` (x${count})`;
    const name = String.fromCharCode(...text).trimEnd().slice(0, width - suffix.length);
    const shown = name + suffix;
    cpu.write8(row.at.segment, (row.at.offset + rowText) & 0xffff, shown.length);
    [...shown].forEach((char, i) => cpu.write8(row.at.segment, (row.at.offset + 1 + i) & 0xffff, char.charCodeAt(0)));
  }
  for (let i = index; i < spell; i++) cpu.write8(unit.data, data.activeSpellIds + i, 0);
  return saved;
}

/** Put the rows, texts, ids and items back as the game built them. */
export function restoreSpellRows(cpu: Cpu, saved: Saved): void {
  for (const [at, next] of saved.links) {
    cpu.write16(at.segment, (at.offset + rowNext) & 0xffff, next.offset);
    cpu.write16(at.segment, (at.offset + rowNext + 2) & 0xffff, next.segment);
  }
  for (const [at, bytes] of saved.texts) bytes.forEach((value, i) => cpu.write8(at.segment, (at.offset + i) & 0xffff, value));
  saved.ids.forEach((value, i) => cpu.write8(unit.data, data.activeSpellIds + i, value));
  saved.items.forEach((value, i) => cpu.write8(unit.data, data.activeSpellItems + i, value));
}

export function installSpellCounts(cpu: Cpu): void {
  const where = code.spellSelector as Where & { slice: number };
  const slice = loadedSlices.find(({ index }) => index === where.slice);
  if (!slice) return;
  const pending: Saved[] = [];
  const wrap = (original: (m: Cpu) => void) => Object.assign((m: Cpu) => {
    const saved = m === cpu && enabled ? mergeSpellRows(m) : undefined;
    if (!saved) return original(m);
    pending.push(saved);
    try { original(m); } finally {
      // Normally put back just before the game frees the rows; never left merged.
      if (pending.at(-1) === saved) restoreSpellRows(m, pending.pop()!);
    }
  }, { spellCounts: true });
  for (const table of new Set([slice.procs, slice.near])) {
    const original = table.get(where.at);
    if (original && !(original as { spellCounts?: boolean }).spellCounts) table.set(where.at, wrap(original));
  }
  // The game frees the rows with its list routine (data's far pointer to the list as the argument): put
  // them back first. Wrapped in that routine's own slice, as later observers do not chain.
  const free = code.freeChoices as Where & { slice: number };
  const freeSlice = loadedSlices.find(({ index }) => index === free.slice);
  if (!freeSlice) return;
  const freeing = (original: (m: Cpu) => void) => Object.assign((m: Cpu) => {
    if (m === cpu && pending.length && m.read16(m.ss, (m.sp + 4) & 0xffff) === data.activeSpellList &&
        m.read16(m.ss, (m.sp + 6) & 0xffff) === unit.data) restoreSpellRows(m, pending.pop()!);
    original(m);
  }, { spellCounts: true });
  for (const table of new Set([freeSlice.procs, freeSlice.near])) {
    const original = table.get(free.at);
    if (original && !(original as { spellCounts?: boolean }).spellCounts) table.set(free.at, freeing(original));
  }
}
